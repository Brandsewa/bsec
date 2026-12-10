/**
 * Storefront form submissions on real PostgreSQL: a short reference, several dropdown choices, the store alert, and the
 * rule that a visitor cannot point the email at an address the store never saved.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { createRuntime, type Runtime } from "../src/runtime.ts";
import { provisionTenant } from "../src/saas/provisioning.ts";
import { submitContactForm } from "../src/storefront/forms.ts";
import type { NotifyInput } from "../src/notifications/dispatcher.ts";

let env: TestDb;
let rt: Runtime;
let tenantId: string;
const jobs: NotifyInput[] = [];

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 4 });
  rt = { ...rt, _jobs: { isRunning: () => true, stop: async () => {}, send: async (_q: string, data: object) => (jobs.push(data as NotifyInput), "job") } };
  const platform = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 3 });
  const rand = Math.random().toString(36).slice(2, 7);
  tenantId = (
    await provisionTenant(platform, {
      storeName: "Form Store",
      slug: `form-store-${rand}`,
      owner: { email: `owner-${rand}@form.test`, name: "Owner", password: `Pw-${rand}-long-enough-1` },
      planCode: "starter",
      source: "platform_admin",
    })
  ).tenantId;
  await withTenant(rt._db.db, tenantId, async (tx) => {
    const [page] = await tx.insert(schema.pages).values({ tenantId, title: "Business", slug: `business-${rand}` }).returning({ id: schema.pages.id });
    await tx.insert(schema.pageVersions).values({ tenantId, pageId: page!.id, document: { blocks: [{ id: "b1", type: "ContactForm", version: 1, props: { recipientEmail: "Sales@Form.test" } }] } });
  });
  await platform.close();
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await env?.stop();
});

const rows = (email: string) =>
  withTenant(rt._db.db, tenantId, (tx) => tx.select().from(schema.formSubmissions).where(and(eq(schema.formSubmissions.tenantId, tenantId), eq(schema.formSubmissions.email, email))));

describe("contact form submissions (real DB)", () => {
  it("keeps a short reference and every chosen option, and alerts the store with the form's saved address", async () => {
    await submitContactForm(rt, tenantId, { name: "Asha", email: "asha@buyer.test", choice: "Hotel, Resort", choiceLabel: "Business Type", message: "Hello", recipientEmail: "Sales@Form.test" });
    const [row] = await rows("asha@buyer.test");
    expect(row?.reference).toMatch(/^[0-9A-F]{8}$/);
    expect(row?.choice).toBe("Hotel, Resort");
    expect(row?.recipientEmail).toBe("sales@form.test");
    const job = jobs.at(-1);
    expect(job?.eventKey).toBe("store_form_submission");
    expect(job?.legacyExtraEmails).toEqual(["sales@form.test"]);
    expect(job?.emailLines).toContain("Business Type: Hotel, Resort");
  });

  it("ignores an address the store never saved", async () => {
    await submitContactForm(rt, tenantId, { name: "Bot", email: "bot@buyer.test", message: "spam", recipientEmail: "victim@elsewhere.test" });
    const [row] = await rows("bot@buyer.test");
    expect(row?.recipientEmail).toBeNull();
    expect(jobs.at(-1)?.legacyExtraEmails).toBeUndefined();
  });
});
