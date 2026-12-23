// Run: node --test scripts/code-map.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createCodeMap } from "./code-map.mjs";

const FILES = {
  "packages/db/src/queues.ts": `export const QUEUE_NAMES = { PAID: "order.paid", SWEEP: "sweep" } as const;`,
  "packages/domain/src/cache-invalidation.ts": `
    declare function tenantTag(t: string, kind: string): string;
    export function invalidateCache(change: { type: string }) {
      switch (change.type) {
        case "settings_saved":
        case "seo_saved": { return [tenantTag("t", "store-shell"), tenantTag("t", "seo")]; }
      }
    }`,
  "packages/domain/src/grant.ts": `export function grant(id: string) { return id; }`,
  "packages/domain/src/jobs.ts": `
    import { QUEUE_NAMES } from "../../db/src/queues.ts";
    import { grant } from "./grant.ts";
    export async function startJobs(boss: any) {
      await boss.work(QUEUE_NAMES.PAID, async (job: any) => grant(job.id));
      await boss.work(QUEUE_NAMES.SWEEP, async () => { const { grant: g } = await import("./grant.ts"); g("x"); });
      await boss.schedule(QUEUE_NAMES.SWEEP, "* * * * *");
    }`,
  "packages/domain/src/pay.ts": `
    import { QUEUE_NAMES } from "../../db/src/queues.ts";
    export async function markPaid(jobs: any, id: string) { await jobs.send(QUEUE_NAMES.PAID, { id }); }`,
  "packages/domain/src/settings.ts": `
    import { invalidateCache } from "./cache-invalidation.ts";
    export function saveSettings() { invalidateCache({ type: "seo_saved" }); }
    export function loop(n: number): number { return n ? loop(n - 1) : 0; }`,
  "apps/web/src/server/api.ts": `
    import { markPaid } from "../../../../packages/domain/src/pay.ts";
    import { saveSettings } from "../../../../packages/domain/src/settings.ts";
    declare const os: any;
    export const router = {
      pay: os.admin.orders.pay.use(1).handler(() => markPaid(null, "1")),
      save: os.admin.settings.save.handler(() => saveSettings()),
    };`,
  "apps/admin/src/routes/order.tsx": `declare const orpc: any; export const Order = () => orpc.admin.orders.pay.mutationOptions();`,
  "apps/web/src/app/settings/page.tsx": `
    import { saveSettings } from "../../../../../packages/domain/src/settings.ts";
    export default function Page() { saveSettings(); return null; }`,
  "packages/domain/test/grant.test.ts": `import { grant } from "../src/grant.ts"; grant("t");`,
};

const root = mkdtempSync(join(tmpdir(), "code-map-"));
for (const [file, text] of Object.entries(FILES)) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}
const map = createCodeMap(root);
const one = (name) => {
  const hits = map.find(name);
  assert.equal(hits.length, 1, `one declaration of ${name}`);
  return hits[0];
};

test("callers names job handlers, follows dynamic imports and leaves tests out", () => {
  const list = map.callers(one("grant"));
  assert.equal(list.length, 2);
  assert.ok(list.some((l) => l.startsWith("job order.paid  packages/domain/src/jobs.ts:")));
  assert.ok(list.some((l) => l.startsWith("job sweep  packages/domain/src/jobs.ts:")));
});

test("impact crosses the queue to the sender, its procedure and the screen", () => {
  const r = map.impact(one("grant"));
  assert.ok(r.steps.some((s) => s.startsWith("job order.paid <- queued by markPaid")));
  assert.ok(r.steps.some((s) => s.startsWith("job sweep <- scheduled by startJobs")));
  assert.ok(r.entries.has("job order.paid"));
  const procedure = [...r.entries.get("procedure admin.orders.pay")];
  assert.ok(procedure.some((d) => d.startsWith("screen apps/admin/src/routes/order.tsx:")));
  assert.equal(r.truncated, false);
});

test("impact reports cache tags, including a fall-through case, and Next pages", () => {
  const r = map.impact(one("saveSettings"));
  assert.deepEqual(r.cache.get("seo_saved"), { from: "saveSettings", tags: ["store-shell", "seo"] });
  assert.ok(r.entries.has("apps/web/src/app/settings/page.tsx"));
  assert.ok(r.entries.has("procedure admin.settings.save"));
});

test("recursion and unused names give an empty answer, not a loop", () => {
  assert.deepEqual(map.impact(one("loop")).steps, []);
  assert.deepEqual(map.find("nothingByThisName"), []);
});
