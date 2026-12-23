#!/usr/bin/env node
/**
 * Answers "who calls this?" and "what can a change to this reach?" with the repo's own TypeScript.
 *
 *   node scripts/code-map.mjs callers <name> [--file <part of path>]
 *   node scripts/code-map.mjs impact  <name> [--file <part of path>] [--depth <n>]
 *
 * Nothing is stored: every run reads the current source, so the answer is never stale.
 *
 * Besides direct references, `impact` follows links that are joined by a name, not by a call:
 *   - oRPC procedure (`os.admin.orders.refund.handler`) -> screens that use `orpc.admin.orders.refund`
 *   - pg-boss handler (`work(QUEUE_NAMES.X, ...)`)      -> code that sends to or schedules that queue
 *   - `invalidateCache(..., { type })`                  -> the cache tag kinds that type clears
 *
 * What it cannot see: queue names or cache change types held in a variable, plain `fetch("/api/...")`
 * calls, SQL, and tests (left out on purpose). An empty answer is not proof that nothing depends on it.
 * It uses the JavaScript language service, which TypeScript 7 no longer ships.
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const SKIP_DIRS = new Set(["node_modules", "dist", ".next", ".turbo", "test", "__tests__"]);
const MAX_NODES = 300;
const posix = (p) => p.replace(/\\/g, "/");

function sourceFiles(root) {
  const files = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) walk(p);
      } else if (/\.tsx?$/.test(e.name) && !/\.(test|spec)\.|\.d\.ts$/.test(e.name)) files.push(posix(p));
    }
  };
  for (const top of ["apps", "packages"]) {
    if (!existsSync(join(root, top))) continue;
    for (const pkg of readdirSync(join(root, top))) {
      const src = join(root, top, pkg, "src");
      if (existsSync(src)) walk(src);
    }
  }
  return files;
}

/** `a.b.c` for a property access chain, or undefined when it is not a plain chain. */
function chain(node) {
  const parts = [];
  while (ts.isPropertyAccessExpression(node) || ts.isCallExpression(node)) {
    if (ts.isPropertyAccessExpression(node)) parts.unshift(node.name.text);
    node = node.expression;
  }
  return ts.isIdentifier(node) ? [node.text, ...parts] : undefined;
}

export function createCodeMap(root) {
  root = posix(realpathSync(resolve(root)));
  const files = sourceFiles(root);
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    allowImportingTsExtensions: true,
    noEmit: true,
    skipLibCheck: true,
  };
  const service = ts.createLanguageService({
    getScriptFileNames: () => files,
    getScriptVersion: () => "1",
    getScriptSnapshot: (f) => (existsSync(f) ? ts.ScriptSnapshot.fromString(readFileSync(f, "utf8")) : undefined),
    getCurrentDirectory: () => root,
    getCompilationSettings: () => options,
    getDefaultLibFileName: ts.getDefaultLibFilePath,
    fileExists: ts.sys.fileExists,
    readFile: ts.sys.readFile,
    readDirectory: ts.sys.readDirectory,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
    realpath: ts.sys.realpath,
  });
  const program = service.getProgram();
  const sources = files.map((f) => program.getSourceFile(f)).filter(Boolean);
  const rel = (f) => posix(relative(root, f));
  const lineOf = (sf, pos) => sf.getLineAndCharacterOfPosition(pos).line + 1;

  // QUEUE_NAMES.KEY -> "queue.name", so a literal and the constant mean the same queue.
  const queueNames = new Map();
  for (const sf of sources) {
    (function visit(n) {
      if (ts.isVariableDeclaration(n) && n.name.getText(sf) === "QUEUE_NAMES" && n.initializer) {
        let init = n.initializer;
        while (ts.isAsExpression(init) || ts.isSatisfiesExpression(init)) init = init.expression;
        if (ts.isObjectLiteralExpression(init))
          for (const p of init.properties)
            if (ts.isPropertyAssignment(p) && ts.isStringLiteralLike(p.initializer)) queueNames.set(p.name.getText(sf), p.initializer.text);
      }
      ts.forEachChild(n, visit);
    })(sf);
  }
  const queueOf = (arg) => {
    if (!arg) return undefined;
    if (ts.isStringLiteralLike(arg)) return arg.text;
    const c = ts.isPropertyAccessExpression(arg) ? chain(arg) : undefined;
    return c?.[0] === "QUEUE_NAMES" ? queueNames.get(c[1]) : undefined;
  };
  const calleeName = (call) =>
    ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : ts.isIdentifier(call.expression) ? call.expression.text : "";

  const isFunctionLike = (init) => init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init));
  /** Name node of a declaration we treat as "a function you can ask about". */
  const declaredName = (n) => {
    if ((ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)) && n.name && ts.isIdentifier(n.name)) return n.name;
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && ts.isSourceFile(n.parent.parent.parent)) return n.name;
    return undefined;
  };

  function find(name, fileHint) {
    const hits = [];
    for (const sf of sources) {
      if (fileHint && !rel(sf.fileName).includes(posix(fileHint))) continue;
      (function visit(n) {
        const id = declaredName(n);
        // Overloads and ambient signatures have no body; one entry per implementation is enough.
        const real = ts.isVariableDeclaration(n) ? isFunctionLike(n.initializer) || n.initializer : n.body;
        if (id?.text === name && real) hits.push({ name, file: sf.fileName, pos: id.getStart(sf), line: lineOf(sf, id.getStart(sf)) });
        ts.forEachChild(n, visit);
      })(sf);
    }
    return hits;
  }

  /** Where a reference lives: job handler, API procedure, or the outermost named function. */
  function context(sf, pos) {
    const path = [];
    (function at(n) {
      if (pos < n.getStart(sf) || pos >= n.getEnd()) return;
      path.push(n);
      ts.forEachChild(n, at);
    })(sf);
    let owner;
    for (const n of path) {
      if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) return undefined; // not a use
      if (!owner) {
        const id = declaredName(n);
        if (id) owner = { name: id.text, file: sf.fileName, pos: id.getStart(sf) };
      }
    }
    let queue;
    let procedure;
    for (const n of path) {
      if (!ts.isCallExpression(n)) continue;
      const callee = calleeName(n);
      if (callee === "work") queue ??= queueOf(n.arguments[0]);
      if (callee === "handler") {
        const c = chain(n.expression);
        if (c?.[0] === "os") procedure ??= c.slice(1, c.indexOf("use") > 0 ? c.indexOf("use") : c.indexOf("handler")).join(".");
      }
    }
    return { owner, queue, procedure, line: lineOf(sf, pos), file: rel(sf.fileName) };
  }

  function uses(target) {
    const out = [];
    for (const group of service.findReferences(target.file, target.pos) ?? []) {
      for (const r of group.references) {
        const sf = program.getSourceFile(r.fileName);
        if (!sf || (r.fileName === target.file && r.textSpan.start === target.pos)) continue;
        const c = context(sf, r.textSpan.start);
        if (c) out.push(c);
      }
    }
    return out;
  }

  let senderIndex;
  function senders(queue) {
    if (!senderIndex) {
      senderIndex = new Map();
      for (const sf of sources) {
        (function visit(n) {
          if (ts.isCallExpression(n) && /^(send|sendAfter|schedule|insert|enqueue)/.test(calleeName(n))) {
            const q = queueOf(n.arguments[0]);
            const c = q && context(sf, n.getStart(sf));
            if (c) {
              if (!senderIndex.has(q)) senderIndex.set(q, []);
              senderIndex.get(q).push({ ...c, scheduled: calleeName(n) === "schedule" });
            }
          }
          ts.forEachChild(n, visit);
        })(sf);
      }
    }
    return senderIndex.get(queue) ?? [];
  }

  let tagIndex;
  /** Cache change type -> tag kinds, read from the switch in cache-invalidation.ts. */
  function tagsFor(type) {
    if (!tagIndex) {
      tagIndex = new Map();
      for (const sf of sources.filter((s) => s.fileName.endsWith("/cache-invalidation.ts"))) {
        (function visit(n) {
          if (ts.isCaseBlock(n)) {
            let pending = [];
            for (const clause of n.clauses) {
              if (ts.isCaseClause(clause) && ts.isStringLiteralLike(clause.expression)) pending.push(clause.expression.text);
              if (!clause.statements.length) continue; // falls through to the next case
              const kinds = [...clause.getText(sf).matchAll(/tenantTag\([^,()]+,\s*"([^"]+)"/g)].map((m) => m[1]);
              for (const t of pending) tagIndex.set(t, [...new Set(kinds)]);
              pending = [];
            }
          }
          ts.forEachChild(n, visit);
        })(sf);
      }
    }
    return tagIndex.get(type);
  }

  function invalidations(target) {
    const sf = program.getSourceFile(target.file);
    let decl;
    (function at(n) {
      if (declaredName(n)?.getStart(sf) === target.pos) decl = n;
      else ts.forEachChild(n, at);
    })(sf);
    const types = [];
    if (!decl) return types;
    (function visit(n) {
      if (ts.isCallExpression(n) && calleeName(n) === "invalidateCache") {
        const change = n.arguments.find((a) => ts.isObjectLiteralExpression(a));
        const prop = change?.properties.find((p) => p.name?.getText(sf) === "type");
        types.push(prop && ts.isPropertyAssignment(prop) && ts.isStringLiteralLike(prop.initializer) ? prop.initializer.text : "(not a literal)");
      }
      ts.forEachChild(n, visit);
    })(decl);
    return [...new Set(types)];
  }

  let screenSources;
  function screens(procedure) {
    screenSources ??= sources.filter((s) => /\/apps\/[^/]+\/src\//.test(s.fileName) && !s.fileName.includes("/src/server/"));
    const re = new RegExp(`\\b(orpc|client|api|rpc)\\.${procedure.replace(/\./g, "\\??\\.\\s*")}\\b`, "g");
    const out = [];
    for (const sf of screenSources) for (const m of sf.text.matchAll(re)) out.push(`${rel(sf.fileName)}:${lineOf(sf, m.index)}`);
    return out;
  }

  const NEXT_ENTRY = /^apps\/[^/]+\/src\/(app\/(.*\/)?(page|route|layout)\.tsx?|middleware\.ts)$/;

  function callers(target) {
    const seen = new Map();
    for (const u of uses(target)) {
      const where = u.queue ? `job ${u.queue}` : u.procedure ? `procedure ${u.procedure}` : (u.owner?.name ?? "(top level)");
      seen.set(`${where}  ${u.file}:${u.line}`, u);
    }
    return [...seen.keys()];
  }

  function impact(target, maxDepth = 8) {
    const result = { steps: [], entries: new Map(), cache: new Map(), truncated: false };
    const visited = new Set([`${target.file}#${target.pos}`]);
    const jobs = new Set();
    const queue = [{ node: target, depth: 0 }];
    const entry = (key, detail) => {
      if (!result.entries.has(key)) result.entries.set(key, new Set());
      if (detail) result.entries.get(key).add(detail);
    };
    const noteCache = (node) => {
      for (const type of invalidations(node)) result.cache.set(type, { from: node.name, tags: tagsFor(type) });
    };
    // Record one place that depends on `from`, and keep climbing when it is not an entry point.
    // `listed` means the caller of follow() already wrote the step for this place.
    const follow = (u, from, depth, listed = false) => {
      const step = (text) => listed || result.steps.push(text);
      if (u.queue) {
        entry(`job ${u.queue}`, `${u.file}:${u.line}`);
        step(`${from} <- job ${u.queue}  ${u.file}:${u.line}`);
        if (!jobs.has(u.queue)) {
          jobs.add(u.queue);
          for (const s of senders(u.queue)) {
            result.steps.push(`job ${u.queue} <- ${s.scheduled ? "scheduled by" : "queued by"} ${s.owner?.name ?? "(top level)"}  ${s.file}:${s.line}`);
            // A schedule is only the timer's registration, not a caller worth climbing.
            if (!s.scheduled) follow({ ...s, queue: s.queue === u.queue ? undefined : s.queue }, `job ${u.queue}`, depth, true);
          }
        }
        return;
      }
      if (u.procedure) {
        entry(`procedure ${u.procedure}`, `${u.file}:${u.line}`);
        for (const s of screens(u.procedure)) entry(`procedure ${u.procedure}`, `screen ${s}`);
        step(`${from} <- procedure ${u.procedure}  ${u.file}:${u.line}`);
        return;
      }
      const name = u.owner?.name ?? "(top level)";
      step(`${from} <- ${name}  ${u.file}:${u.line}`);
      if (NEXT_ENTRY.test(u.file)) return entry(u.file);
      if (!u.owner) return entry(`${u.file} (top level)`);
      const key = `${u.owner.file}#${u.owner.pos}`;
      if (visited.has(key)) return;
      if (visited.size >= MAX_NODES || depth >= maxDepth) {
        result.truncated = true;
        return;
      }
      visited.add(key);
      noteCache(u.owner);
      queue.push({ node: u.owner, depth });
    };
    noteCache(target);
    while (queue.length) {
      const { node, depth } = queue.shift();
      for (const u of uses(node)) {
        // Recursion inside the same function says nothing new.
        if (u.owner && u.owner.file === node.file && u.owner.pos === node.pos) continue;
        follow(u, node.name, depth + 1);
      }
    }
    result.steps = [...new Set(result.steps)];
    return result;
  }

  return { fileCount: files.length, find, callers, impact, rel };
}

function main(argv) {
  const [command, name, ...rest] = argv;
  const flag = (f) => (rest.includes(f) ? rest[rest.indexOf(f) + 1] : undefined);
  if (!["callers", "impact"].includes(command) || !name) {
    console.error("Usage: node scripts/code-map.mjs <callers|impact> <name> [--file <part of path>] [--depth <n>]");
    return 2;
  }
  const map = createCodeMap(join(fileURLToPath(import.meta.url), "../.."));
  const targets = map.find(name, flag("--file"));
  if (!targets.length) {
    console.error(`No function or top-level constant named "${name}" in apps/*/src or packages/*/src.`);
    return 1;
  }
  if (targets.length > 1) console.log(`${targets.length} declarations are named "${name}"; narrow with --file.`);
  for (const t of targets) {
    console.log(`\n${t.name}  ${map.rel(t.file)}:${t.line}`);
    if (command === "callers") {
      const list = map.callers(t);
      console.log(list.length ? list.map((l) => `  ${l}`).join("\n") : "  no references found");
      continue;
    }
    const r = map.impact(t, Number(flag("--depth") ?? 8));
    if (!r.steps.length) console.log("  no references found");
    if (r.entries.size) {
      console.log("\nEntry points reached");
      for (const [key, details] of r.entries) {
        console.log(`  ${key}`);
        for (const d of details) console.log(`      ${d}`);
      }
    }
    if (r.cache.size) {
      console.log("\nCache cleared along the way");
      for (const [type, c] of r.cache) console.log(`  ${type} (in ${c.from}) -> ${c.tags?.join(", ") ?? "tags not resolved"}`);
    }
    if (r.steps.length) console.log(`\nChain (what depends on what)\n${r.steps.map((s) => `  ${s}`).join("\n")}`);
    if (r.truncated) console.log(`\nStopped early (depth or ${MAX_NODES} functions): the list is incomplete.`);
  }
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) process.exitCode = main(process.argv.slice(2));
