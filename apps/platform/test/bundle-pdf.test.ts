import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bundleNode } from "@bs/config/bundle-node";

const dir = mkdtempSync(join(tmpdir(), "bs-bundle-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** The image has only the bundle: a PDF that renders from source can still fail there (fonts were missing until 2026-12-24). */
describe("the packaged API", () => {
  it("renders an invoice PDF without node_modules", async () => {
    const entry = join(dir, "entry.ts");
    const source = resolve(import.meta.dirname, "../../../packages/domain/src/saas/invoice-pdf.ts").replaceAll("\\", "/");
    writeFileSync(
      entry,
      `import { renderPlatformInvoicePdf } from ${JSON.stringify(source)};
       const pdf = await renderPlatformInvoicePdf({ number: "T/1", issuedAt: new Date(0), paidAt: new Date(0), amountPaise: 1000, taxPaise: 153, planName: "Growth", interval: "monthly",
         seller: { legalName: "Seller", address: null, state: null, gstin: null, sac: null, gstRateBps: 1800 }, buyer: { name: "Buyer", address: null, state: null, gstin: null, email: null } });
       console.log(pdf.subarray(0, 5).toString());
       process.exit(0);`,
    );
    const outfile = join(dir, "out", "main.js");
    await bundleNode({ entry, outfile });
    expect(execFileSync(process.execPath, [outfile], { encoding: "utf8" })).toContain("%PDF-");
  }, 60_000);
});
