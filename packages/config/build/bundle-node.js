import { readFile } from "node:fs/promises";
import { build } from "esbuild";

/**
 * pdfkit loads its built-in fonts with `createRequire(import.meta.url)("#standard-fonts/...")`, which esbuild cannot see. The image
 * has no node_modules, so every PDF failed with "Cannot find module '#standard-fonts/Helvetica'". A plain `require` is inlined.
 */
const inlinePdfFonts = {
  name: "inline-pdf-fonts",
  setup(b) {
    b.onLoad({ filter: /pdfkit[\\/]js[\\/]pdfkit\.node\.mjs$/ }, async ({ path }) => {
      const source = await readFile(path, "utf8");
      const contents = source.replaceAll("require$1('#standard-fonts/", "require('#standard-fonts/");
      if (contents === source) throw new Error("pdfkit changed how it loads its fonts: update packages/config/build/bundle-node.js");
      return { contents, loader: "js" };
    });
  },
};

/**
 * Bundles a Node service (platform, worker) into one ESM file: dist/main.js.
 * Everything is inlined, so the runtime image needs no node_modules (except native modules listed as external).
 */
export async function bundleNode({ entry = "src/main.ts", outfile = "dist/main.js" } = {}) {
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: "node",
    target: "node26",
    format: "esm",
    sourcemap: true,
    legalComments: "none",
    // pg's optional native binding is never installed. sharp is a native module: it cannot be inlined, so the
    // worker image installs it next to the bundle (infra/docker/worker.Dockerfile) and loads it lazily.
    external: ["pg-native", "sharp"],
    plugins: [inlinePdfFonts],
    // CJS dependencies inside an ESM bundle still call require()/__dirname.
    banner: {
      js: [
        'import { createRequire as __bsCreateRequire } from "node:module";',
        'import { fileURLToPath as __bsFileURLToPath } from "node:url";',
        'import { dirname as __bsDirname } from "node:path";',
        "const require = __bsCreateRequire(import.meta.url);",
        "const __filename = __bsFileURLToPath(import.meta.url);",
        "const __dirname = __bsDirname(__filename);",
      ].join("\n"),
    },
  });
}
