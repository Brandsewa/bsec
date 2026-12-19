/**
 * Saved forms on real PostgreSQL (docs/FORMS-LIBRARY-PLAN.md): the rules come from the saved form, not the browser; subscribe
 * forms add a consented customer; lead forms give the download; deleting a form keeps its submissions; stores cannot see each
 * other's forms.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { defaultSavedFormConfig } from "@bs/contracts";
import { createRuntime, type Runtime } from "../src/runtime.ts";
import { provisionTenant } from "../src/saas/provisioning.ts";
import { createSavedForm, deleteSavedForm, duplicateSavedForm, getSavedForm, listSavedForms, updateSavedForm } from "../src/admin/forms.ts";
import { submitSavedForm } from "../src/storefront/saved-forms.ts";
import { resolveBlockData } from "../src/themes/block-data.ts";
import type { TenantContext } from "../src/context.ts";
import type { NotifyInput } from "../src/notifications/dispatcher.ts";

let env: TestDb;
let rt: Runtime;
let ctxA: TenantContext;
let ctxB: TenantContext;
const jobs: NotifyInput[] = [];

const ownerCtx = (tenantId: string): TenantContext => ({ tenantId, storeStatus: "live", actor: { type: "staff", userId: "00000000-0000-4000-8000-000000000001" }, roles: ["store_owner"], permissions: ["leads.read", "content.write", "customers.read"], requestId: "t" });

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 4 });
  rt = { ...rt, _jobs: { isRunning: () => true, stop: async () => {}, send: async (_q: string, data: object) => (jobs.push(data as NotifyInput), "job") } };
  const platform = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 3 });
  const make = async (label: string) => {
    const rand = Math.random().toString(36).slice(2, 7);
    return (
      await provisionTenant(platform, {
        storeName: `Form ${label}`,
        slug: `sf-${label}-${rand}`,
        owner: { email: `owner-${rand}@sf.test`, name: "Owner", password: `Pw-${rand}-long-enough-1` },
        planCode: "starter",
        source: "platform_admin",
      })
    ).tenantId;
  };
  ctxA = ownerCtx(await make("a"));
  ctxB = ownerCtx(await make("b"));
  await platform.close();
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await env?.stop();
});

const submissions = (tenantId: string, email: string) =>
  withTenant(rt._db.db, tenantId, (tx) => tx.select().from(schema.formSubmissions).where(and(eq(schema.formSubmissions.tenantId, tenantId), eq(schema.formSubmissions.email, email))));

describe("saved forms (real DB)", () => {
  it("creates with kind defaults, makes handles unique, and keeps stores apart", async () => {
    const a1 = await createSavedForm(rt, ctxA, { name: "Newsletter", kind: "subscribe" });
    const a2 = await createSavedForm(rt, ctxA, { name: "Newsletter", kind: "subscribe" });
    expect(a1.handle).toBe("newsletter");
    expect(a2.handle).toBe("newsletter-2");
    const detail = await getSavedForm(rt, ctxA, { id: a1.id });
    expect(detail.config.subscribe).toBe(true);
    expect(detail.config.fields.name.show).toBe(false);
    expect((await listSavedForms(rt, ctxB)).length).toBe(0);
    await expect(getSavedForm(rt, ctxB, { id: a1.id })).rejects.toThrow(/Not Found/);
  });

  it("enforces the saved field rules, not the browser's", async () => {
    const f = await createSavedForm(rt, ctxA, { name: "Contact us", kind: "contact" });
    const cfg = defaultSavedFormConfig("contact");
    cfg.fields.phone = { show: true, required: true, label: "Phone number" };
    cfg.fields.dropdown = { show: true, label: "Topic", multiple: false, options: ["Sales", "Support"] };
    cfg.recipientEmail = "Sales@Store.test";
    await updateSavedForm(rt, ctxA, { id: f.id, config: cfg });
    const base = { handle: f.handle, name: "Asha", email: "asha@buyer.test", message: "Hello", choice: "Sales", phone: "98765 43210" };
    await expect(submitSavedForm(rt, ctxA.tenantId, { ...base, phone: "" })).rejects.toThrow(/phone/i);
    await expect(submitSavedForm(rt, ctxA.tenantId, { ...base, choice: "Free money" })).rejects.toThrow(/list/i);
    await expect(submitSavedForm(rt, ctxA.tenantId, { ...base, email: "nope" })).rejects.toThrow(/email/i);
    const ok = await submitSavedForm(rt, ctxA.tenantId, base);
    expect(ok.success).toBe(true);
    const [row] = await submissions(ctxA.tenantId, "asha@buyer.test");
    expect(row?.formId).toBe(f.id);
    expect(row?.formName).toBe("Contact us");
    expect(row?.recipientEmail).toBe("sales@store.test");
    expect(jobs.at(-1)?.legacyExtraEmails).toEqual(["sales@store.test"]);
  });

  it("drops bots quietly and refuses unknown, off or other-store forms", async () => {
    const f = await createSavedForm(rt, ctxA, { name: "Bot trap", kind: "contact" });
    const before = (await submissions(ctxA.tenantId, "bot@x.test")).length;
    await submitSavedForm(rt, ctxA.tenantId, { handle: f.handle, name: "Bot", email: "bot@x.test", message: "spam", honeypot: "gotcha" });
    expect((await submissions(ctxA.tenantId, "bot@x.test")).length).toBe(before);
    await expect(submitSavedForm(rt, ctxA.tenantId, { handle: "does-not-exist", email: "a@b.test" })).rejects.toThrow(/Not Found/);
    await expect(submitSavedForm(rt, ctxB.tenantId, { handle: f.handle, name: "A", email: "a@b.test", message: "m" })).rejects.toThrow(/Not Found/);
    await updateSavedForm(rt, ctxA, { id: f.id, status: "off" });
    await expect(submitSavedForm(rt, ctxA.tenantId, { handle: f.handle, name: "A", email: "a@b.test", message: "m" })).rejects.toThrow(/Not Found/);
  });

  it("a subscribe form saves the answer and adds a consented customer", async () => {
    const f = await createSavedForm(rt, ctxA, { name: "Footer signup", kind: "subscribe" });
    const res = await submitSavedForm(rt, ctxA.tenantId, { handle: f.handle, email: "Fan@Buyer.test" });
    expect(res.successMessage).toMatch(/subscrib/i);
    const [row] = await submissions(ctxA.tenantId, "fan@buyer.test");
    expect(row?.name).toBe("");
    const customer = await withTenant(rt._db.db, ctxA.tenantId, (tx) => tx.select().from(schema.customers).where(and(eq(schema.customers.tenantId, ctxA.tenantId), eq(schema.customers.email, "fan@buyer.test"))));
    expect(customer[0]?.marketingState).toBe("subscribed");
  });

  it("a lead form returns the saved download and only a file of this store", async () => {
    const f = await createSavedForm(rt, ctxA, { name: "Free guide", kind: "lead" });
    const media = await withTenant(rt._db.db, ctxA.tenantId, async (tx) => {
      const [m] = await tx.insert(schema.media).values({ tenantId: ctxA.tenantId, storageKey: `t/${ctxA.tenantId}/guide.pdf`, filename: "guide.pdf", mime: "application/pdf", bytes: 1234, kind: "document" }).returning({ id: schema.media.id });
      return m!;
    });
    const cfg = defaultSavedFormConfig("lead");
    cfg.download = { mediaId: media.id, buttonLabel: "Get the guide" };
    await updateSavedForm(rt, ctxA, { id: f.id, config: cfg });
    process.env["MEDIA_PUBLIC_URL"] = "https://media.example.test";
    const res = await submitSavedForm(rt, ctxA.tenantId, { handle: f.handle, name: "Lee", email: "lee@buyer.test" });
    expect(res.download?.label).toBe("Get the guide");
    expect(res.download?.url).toContain("guide.pdf");
    // A media id from another store is refused at save time.
    await expect(updateSavedForm(rt, ctxB, { id: (await createSavedForm(rt, ctxB, { name: "B lead", kind: "lead" })).id, config: cfg })).rejects.toThrow(/media library/);
  });

  it("deleting a form keeps its submissions; duplicates start switched off; the block sees only active forms", async () => {
    const f = await createSavedForm(rt, ctxA, { name: "Short lived", kind: "contact" });
    await submitSavedForm(rt, ctxA.tenantId, { handle: f.handle, name: "Kai", email: "kai@buyer.test", message: "hi" });
    const copy = await duplicateSavedForm(rt, ctxA, { id: f.id });
    expect((await getSavedForm(rt, ctxA, { id: copy.id })).status).toBe("off");
    const blocks = [{ id: "blk1", type: "Form", version: 1, props: { formHandle: f.handle } }, { id: "blk2", type: "Form", version: 1, props: { formHandle: copy.handle } }] as never;
    const data = await resolveBlockData(rt, ctxA, blocks);
    expect(data["blk1"]).toMatchObject({ kind: "form", form: { handle: f.handle } });
    expect(data["blk2"]).toMatchObject({ kind: "form", form: null });
    expect(JSON.stringify(data["blk1"])).not.toContain("recipientEmail");
    await deleteSavedForm(rt, ctxA, { id: f.id });
    const [row] = await submissions(ctxA.tenantId, "kai@buyer.test");
    expect(row?.formId).toBeNull();
    expect(row?.formName).toBe("Short lived");
  });
});
