#!/usr/bin/env node
/**
 * Publishes copies of the technical documents to Agent Hub (docs/PROJECT-DOCS-PLAN.md section 8).
 * The repository is the master: the copies are never edited in the hub.
 *
 *   node scripts/hub-publish.mjs build <folder>   write the copies that would be published
 *   node scripts/hub-publish.mjs publish          send new and changed copies with `ahub`
 *
 * `publish` uses the sign-in that `ahub` already has. Set AHUB_AGENT to pick an agent and AHUB_BIN for another binary.
 * Server addresses, internal ids, IP addresses, e-mail addresses and local paths are removed first, and a copy that
 * still holds one is not sent. Zero dependencies.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const REPO_URL = "https://github.com/Brandsewa/bsec/blob/main/";

// ---------- what goes where ----------

// Hub documents that already exist keep their address, so links to them keep working.
const FIXED = {
  "docs/ARCHITECTURE.md": ["BUILD", "architecture"],
  "docs/02-architecture/tenancy-and-security.md": ["BUILD", "tenancy"],
  "docs/03-engineering/design-system.md": ["BUILD", "design-system"],
  "docs/01-product/feature-register.md": ["PLAN", "what-is-live"],
  "docs/QA-WORKFLOW.md": ["BQA", "audit-workflow"],
  "docs/00-start-here/local-development.md": ["BQA", "test-install"],
  "docs/04-operations/deploy.md": ["BOPS", "deploy"],
  "docs/04-operations/rollback.md": ["BOPS", "rollback"],
  "docs/04-operations/incidents.md": ["BOPS", "incidents"],
  "docs/04-operations/backup-restore.md": ["BOPS", "backup-restore"],
};

// First match wins. Change records, the archive, finished plans and generated files are not copied.
const RULES = [
  [/^docs\/0[0-2]-[^/]+\/(?!README)[^/]+\.md$/, (p) => [p.includes("01-product") ? "PLAN" : "BUILD", name(p)]],
  [/^docs\/02-architecture\/modules\/[^/]+\.md$/, (p) => ["BUILD", `module-${name(p)}`]],
  [/^docs\/03-engineering\/(?!README)[^/]+\.md$/, (p) => ["BUILD", name(p)]],
  [/^docs\/04-operations\/(?!README)[^/]+\.md$/, (p) => ["BOPS", name(p)]],
  [/^docs\/05-security-legal\/(?!README)[^/]+\.md$/, (p) => ["BOPS", name(p)]],
  [/^docs\/06-process\/(?!README)[^/]+\.md$/, (p) => ["PLAN", name(p)]],
  [/^docs\/adr\/\d{3}-[^/]+\.md$/, (p) => ["BUILD", `adr-${name(p)}`]],
  [/^infra\/runbooks\/[^/]+\.md$/, (p) => ["BOPS", `runbook-${name(p)}`]],
  [/^infra\/(backups\/PGBACKREST|coolify\/RUNBOOK)\.md$/, (p) => ["BOPS", `runbook-${p.includes("coolify") ? "coolify" : "pgbackrest"}`]],
  [/^(AGENTS|CONTRIBUTING|DEPLOYMENT)\.md$/, (p) => ["BUILD", name(p)]],
  [/^docs\/ISSUE-LOG\.md$/, () => ["PLAN", "issue-log"]],
];

const name = (p) => basename(p, ".md").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function target(path) {
  if (FIXED[path]) return FIXED[path];
  const rule = RULES.find(([re]) => re.test(path));
  return rule ? rule[1](path) : null;
}

// ---------- what is removed ----------

const REDACTIONS = [
  [/\b(?:server|pns)\.brandsewa\.(?:com|in)\b/g, "<server>"],
  [/\b[0-9a-f]{32}(?=\.r2\.cloudflarestorage)/g, "<account>"],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, "<id>"],
  // Coolify resource ids: 24 lowercase letters and digits, with both.
  [/\b(?=[a-z0-9]{24}\b)(?=[a-z]*[0-9])(?=[0-9]*[a-z])[a-z0-9]{24}\b/g, "<id>"],
  [/\b(?!127\.|0\.0\.0\.0)(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?\b/g, "<ip>"],
  [/\b[A-Za-z0-9._%+-]+@(?!example\.|ci\.example|bcom\.si)[A-Za-z0-9-]+\.(?:com|in|net|org)\b/g, "<email>"],
  [/\b[A-Z]:[\\/](?:Users|dev)[\\/][^\s`)|"]*/g, "<local path>"],
];
// A copy holding one of these is not sent at all: nothing here should ever be in a document.
const SECRETS = /\b(?:sk_live_|rk_live_|whsec_)[A-Za-z0-9]{8,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|postgres(?:ql)?:\/\/[^\s:]+:[^\s<.@]{8,}@/;

export function redact(text) {
  return REDACTIONS.reduce((out, [re, to]) => out.replace(re, to), text);
}

export function leaks(text) {
  const found = REDACTIONS.filter(([re]) => new RegExp(re.source).test(text)).map(([, to]) => to);
  if (SECRETS.test(text)) found.push("a secret");
  return found;
}

/** Relative links only work inside the repository, so they are pointed at GitHub. */
export function absoluteLinks(text, path) {
  return text.replace(/\]\((?!https?:|#|mailto:)([^)\s]+)\)/g, (_, link) => `](${REPO_URL}${posix.join(posix.dirname(path), link)})`);
}

// ---------- copies ----------

const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

function copies() {
  const out = [];
  const slugs = new Map();
  for (const path of git("ls-files", "--", "*.md").split("\n")) {
    const to = target(path);
    if (!to) continue;
    const text = readFileSync(join(root, path), "utf8").replace(/\r\n/g, "\n");
    if (text.startsWith("<!-- moved -->")) continue;
    const [space, slug] = to;
    const key = `${space}/${slug}`;
    if (slugs.has(key)) throw new Error(`${path} and ${slugs.get(key)} would both publish to ${key}`);
    slugs.set(key, path);
    // A tool-managed block (Turborepo writes one at the top of AGENTS.md) has its own heading: not the title.
    const own = text.replace(/<!-- BEGIN:[\s\S]*?<!-- END:[^>]*-->/g, "");
    const title = (own.match(/^# (.+)$/m)?.[1] ?? slug).replace(/[*_`]/g, "").slice(0, 120);
    const commit = git("log", "-1", "--format=%h", "--", path);
    const stamp = `> **Copy** of \`${path}\` at commit \`${commit}\`. The repository is the master: edit there, not here. Links open on GitHub \`main\`.`;
    const body = `${stamp}\n\n${redact(absoluteLinks(text, path)).trim()}\n`;
    out.push({ path, space, slug, title: redact(title), body, leaks: leaks(body) });
  }
  return out;
}

function ahub(args) {
  const agent = process.env.AHUB_AGENT ? ["--as", process.env.AHUB_AGENT] : [];
  try {
    return { ok: true, out: execFileSync(process.env.AHUB_BIN ?? "ahub", [...agent, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) };
  } catch (error) {
    return { ok: false, out: `${error.stderr ?? error.message}`.trim() };
  }
}

function publish() {
  const check = ahub(["whoami"]);
  if (!check.ok) throw new Error(`ahub is not signed in: ${check.out}`);
  const folder = mkdtempSync(join(tmpdir(), "hub-publish-"));
  const count = { created: 0, updated: 0, unchanged: 0, failed: 0 };
  try {
    for (const c of copies()) {
      const key = `${c.space}/${c.slug}`;
      const fail = (why) => {
        count.failed++;
        console.log(`FAILED ${key} (${c.path}): ${why}`);
      };
      if (c.leaks.length) {
        fail(`still holds ${c.leaks.join(", ")}`);
        continue;
      }
      const current = ahub(["doc", "get", key, "--json"]);
      let rev = 0;
      if (current.ok) {
        const parsed = JSON.parse(current.out);
        const doc = parsed.doc ?? parsed;
        rev = doc.rev;
        if (doc.body?.trim() === c.body.trim() && doc.title === c.title) {
          count.unchanged++;
          continue;
        }
      } else if (!/not.?found|404/i.test(current.out)) {
        fail(current.out);
        continue;
      }
      const file = join(folder, "copy.md");
      writeFileSync(file, c.body);
      const put = ahub(["doc", "put", key, "--rev", String(rev), "--title", c.title, "-F", file]);
      if (put.ok) count[rev ? "updated" : "created"]++;
      else fail(put.out);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  console.log(`${count.created} created, ${count.updated} updated, ${count.unchanged} unchanged, ${count.failed} failed.`);
  if (count.failed) process.exitCode = 1;
}

function build(folder) {
  const all = copies();
  for (const c of all) {
    mkdirSync(join(folder, c.space), { recursive: true });
    writeFileSync(join(folder, c.space, `${c.slug}.md`), c.body);
    if (c.leaks.length) console.log(`${c.path}: still holds ${c.leaks.join(", ")}`);
  }
  writeFileSync(join(folder, "index.tsv"), `space\tslug\tsource\ttitle\n${all.map((c) => `${c.space}\t${c.slug}\t${c.path}\t${c.title}`).join("\n")}\n`);
  console.log(`${all.length} copies in ${folder}; largest ${Math.max(...all.map((c) => c.body.length))} characters.`);
  if (all.some((c) => c.leaks.length)) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, folder] = process.argv.slice(2);
  if (command === "build" && folder) build(folder);
  else if (command === "publish") publish();
  else {
    console.log("Usage: node scripts/hub-publish.mjs build <folder> | publish");
    process.exitCode = 2;
  }
}
