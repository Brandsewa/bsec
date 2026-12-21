/**
 * Saved forms on real PostgreSQL (docs/FORMS-LIBRARY-PLAN.md): the rules come from the saved form, not the browser; subscribe
 * forms add a consented customer; lead forms give the download; deleting a form keeps its submissions; stores cannot see each
 * other's forms.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { defaultSavedFormConfig, normalizeSavedFormConfig, type FormFieldElement } from "@bs/contracts";
import { createRuntime, type Runtime } from "../src/runtime.ts";
import { provisionTenant } from "../src/saas/provisioning.ts";
import { createSavedForm, deleteSavedForms, duplicateSavedForm, getSavedForm, listSavedForms, setSavedFormsArchived, updateSavedForm } from "../src/admin/forms.ts";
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

const byKind = (cfg: ReturnType<typeof defaultSavedFormConfig>, kind: string) => cfg.elements.find((e): e is FormFieldElement => e.type === "field" && e.kind === kind);

describe("saved forms (real DB)", () => {
  it("creates with kind defaults, makes handles unique, and keeps stores apart", async () => {
    const a1 = await createSavedForm(rt, ctxA, { name: "Newsletter", kind: "subscribe" });
    const a2 = await createSavedForm(rt, ctxA, { name: "Newsletter", kind: "subscribe" });
    expect(a1.handle).toBe("newsletter");
    expect(a2.handle).toBe("newsletter-2");
    const detail = await getSavedForm(rt, ctxA, { id: a1.id });
    expect(detail.config.subscribe).toBe(true);
    expect(detail.config.elements.filter((e) => e.type === "field").map((e) => (e as FormFieldElement).kind)).toEqual(["email"]);
    expect((await listSavedForms(rt, ctxB)).length).toBe(0);
    await expect(getSavedForm(rt, ctxB, { id: a1.id })).rejects.toThrow(/Not Found/);
  });

  it("enforces the saved element rules, not the browser's", async () => {
    const f = await createSavedForm(rt, ctxA, { name: "Contact us", kind: "contact" });
    const cfg = defaultSavedFormConfig("contact");
    byKind(cfg, "phone")!.required = true;
    cfg.elements.push({ id: "topic", type: "field", kind: "dropdown", label: "Topic", placeholder: "", required: true, width: "full", options: ["Sales", "Support"], multiple: false });
    cfg.elements.push({ id: "agree", type: "field", kind: "consent", label: "I agree", placeholder: "", required: true, width: "full", options: [], multiple: false });
    cfg.recipientEmail = "Sales@Store.test";
    await updateSavedForm(rt, ctxA, { id: f.id, config: cfg });
    const base = { first_name: "Asha", last_name: "Rao", email: "asha@buyer.test", phone: "98765 43210", message: "Hello", topic: "Sales", agree: "on" };
    const send = (values: Record<string, string>) => submitSavedForm(rt, ctxA.tenantId, { handle: f.handle, values });
    await expect(send({ ...base, phone: "" })).rejects.toThrow(/Phone/);
    await expect(send({ ...base, topic: "Free money" })).rejects.toThrow(/list/i);
    await expect(send({ ...base, agree: "" })).rejects.toThrow(/tick/i);
    await expect(send({ ...base, email: "nope" })).rejects.toThrow(/email/i);
    const ok = await send(base);
    expect(ok.response.type).toBe("message");
    const [row] = await submissions(ctxA.tenantId, "asha@buyer.test");
    expect(row?.formId).toBe(f.id);
    expect(row?.formName).toBe("Contact us");
    expect(row?.name).toBe("Asha Rao");
    expect(row?.choice).toBe("Sales");
    expect(row?.recipientEmail).toBe("sales@store.test");
    expect(row?.answers?.map((a) => a.label)).toEqual(["First name", "Last name", "Email", "Phone number", "Message", "Topic", "I agree"]);
    expect(jobs.at(-1)?.legacyExtraEmails).toEqual(["sales@store.test"]);
  });

  it("rejects a form without exactly one email field", async () => {
    const f = await createSavedForm(rt, ctxA, { name: "No email", kind: "contact" });
    const cfg = defaultSavedFormConfig("contact");
    cfg.elements = cfg.elements.filter((e) => !(e.type === "field" && e.kind === "email"));
    await expect(updateSavedForm(rt, ctxA, { id: f.id, config: cfg })).rejects.toThrow();
  });

  it("drops bots quietly and refuses unknown, off or other-store forms", async () => {
    const f = await createSavedForm(rt, ctxA, { name: "Bot trap", kind: "contact" });
    const before = (await submissions(ctxA.tenantId, "bot@x.test")).length;
    await submitSavedForm(rt, ctxA.tenantId, { handle: f.handle, values: { first_name: "Bot", email: "bot@x.test", message: "spam" }, honeypot: "gotcha" });
    expect((await submissions(ctxA.tenantId, "bot@x.test")).length).toBe(before);
    const values = { first_name: "A", email: "a@b.test", message: "m" };
    await expect(submitSavedForm(rt, ctxA.tenantId, { handle: "does-not-exist", values })).rejects.toThrow(/Not Found/);
    await expect(submitSavedForm(rt, ctxB.tenantId, { handle: f.handle, values })).rejects.toThrow(/Not Found/);
    await updateSavedForm(rt, ctxA, { id: f.id, status: "off" });
    await expect(submitSavedForm(rt, ctxA.tenantId, { handle: f.handle, values })).rejects.toThrow(/Not Found/);
  });

  it("a subscribe form saves the answer and adds a consented customer", async () => {
    const f = await createSavedForm(rt, ctxA, { name: "Footer signup", kind: "subscribe" });
    const res = await submitSavedForm(rt, ctxA.tenantId, { handle: f.handle, values: { email: "Fan@Buyer.test" } });
    expect(res.response.message).toMatch(/subscrib/i);
    const [row] = await submissions(ctxA.tenantId, "fan@buyer.test");
    expect(row?.name).toBe("");
    const customer = await withTenant(rt._db.db, ctxA.tenantId, (tx) => tx.select().from(schema.customers).where(and(eq(schema.customers.tenantId, ctxA.tenantId), eq(schema.customers.email, "fan@buyer.test"))));
    expect(customer[0]?.marketingState).toBe("subscribed");
  });

  it("the response can be a download, a redirect, and a download file must be this store's", async () => {
    const f = await createSavedForm(rt, ctxA, { name: "Free guide", kind: "lead" });
    const media = await withTenant(rt._db.db, ctxA.tenantId, async (tx) => {
      const [m] = await tx.insert(schema.media).values({ tenantId: ctxA.tenantId, storageKey: `t/${ctxA.tenantId}/guide.pdf`, filename: "guide.pdf", mime: "application/pdf", bytes: 1234, kind: "document" }).returning({ id: schema.media.id });
      return m!;
    });
    const cfg = defaultSavedFormConfig("lead");
    cfg.response = { type: "download", message: "Here it is", download: { mediaId: media.id, url: "", buttonLabel: "Get the guide" }, redirectUrl: "" };
    await updateSavedForm(rt, ctxA, { id: f.id, config: cfg });
    process.env["MEDIA_PUBLIC_URL"] = "https://media.example.test";
    const values = { first_name: "Lee", email: "lee@buyer.test" };
    const res = await submitSavedForm(rt, ctxA.tenantId, { handle: f.handle, values });
    expect(res.response.type).toBe("download");
    expect(res.response.download?.label).toBe("Get the guide");
    expect(res.response.download?.url).toContain("guide.pdf");
    await expect(updateSavedForm(rt, ctxB, { id: (await createSavedForm(rt, ctxB, { name: "B lead", kind: "lead" })).id, config: cfg })).rejects.toThrow(/media library/);

    cfg.response = { type: "redirect", message: "Thanks", download: { mediaId: null, url: "", buttonLabel: "Download" }, redirectUrl: "/thank-you" };
    await updateSavedForm(rt, ctxA, { id: f.id, config: cfg });
    const red = await submitSavedForm(rt, ctxA.tenantId, { handle: f.handle, values: { ...values, email: "lee2@buyer.test" } });
    expect(red.response).toMatchObject({ type: "redirect", redirectUrl: "/thank-you" });
    cfg.response.redirectUrl = "javascript:alert(1)";
    await expect(updateSavedForm(rt, ctxA, { id: f.id, config: cfg })).rejects.toThrow();
  });

  it("sends each submission to every saved extra address, including the older single one", async () => {
    const f = await createSavedForm(rt, ctxA, { name: "Many recipients", kind: "contact" });
    const cfg = defaultSavedFormConfig("contact");
    cfg.recipientEmails = ["Sales@Store.test", "ops@store.test"];
    cfg.recipientEmail = "legacy@store.test";
    await updateSavedForm(rt, ctxA, { id: f.id, config: cfg });
    await submitSavedForm(rt, ctxA.tenantId, { handle: f.handle, values: { first_name: "R", email: "multi@buyer.test", message: "hi" } });
    expect(jobs.at(-1)?.legacyExtraEmails).toEqual(["sales@store.test", "ops@store.test", "legacy@store.test"]);
    cfg.recipientEmails = ["not-an-email"];
    await expect(updateSavedForm(rt, ctxA, { id: f.id, config: cfg })).rejects.toThrow();
  });

  it("an older fixed-field form still reads and submits", async () => {
    const f = await createSavedForm(rt, ctxA, { name: "Old style", kind: "contact" });
    const v1 = { version: 1, fields: { name: { show: true, required: true, label: "Name" }, emailLabel: "Email", phone: { show: false, required: false, label: "Phone number" }, dropdown: { show: true, label: "Topic", multiple: false, options: ["A", "B"] }, message: { show: true, required: true, label: "Message" } }, submitLabel: "Send", successMessage: "Thanks old", consentText: "", recipientEmail: "", subscribe: false, download: { mediaId: null, buttonLabel: "Download" } };
    await withTenant(rt._db.db, ctxA.tenantId, (tx) => tx.update(schema.savedForms).set({ config: v1 }).where(eq(schema.savedForms.id, f.id)));
    expect(normalizeSavedFormConfig(v1)?.elements.map((e) => e.id)).toEqual(["name", "email", "dropdown", "message"]);
    const detail = await getSavedForm(rt, ctxA, { id: f.id });
    expect(detail.config.version).toBe(2);
    const res = await submitSavedForm(rt, ctxA.tenantId, { handle: f.handle, values: { name: "Old Timer", email: "old@buyer.test", dropdown: "B", message: "hi" } });
    expect(res.response.message).toBe("Thanks old");
    const [row] = await submissions(ctxA.tenantId, "old@buyer.test");
    expect(row?.name).toBe("Old Timer");
    expect(row?.choice).toBe("B");
  });

  it("deleting a form keeps its submissions; duplicates start switched off; the block sees only active forms", async () => {
    const f = await createSavedForm(rt, ctxA, { name: "Short lived", kind: "contact" });
    await submitSavedForm(rt, ctxA.tenantId, { handle: f.handle, values: { first_name: "Kai", email: "kai@buyer.test", message: "hi" } });
    const copy = await duplicateSavedForm(rt, ctxA, { id: f.id });
    expect((await getSavedForm(rt, ctxA, { id: copy.id })).status).toBe("off");
    const blocks = [{ id: "blk1", type: "Form", version: 1, props: { formHandle: f.handle } }, { id: "blk2", type: "Form", version: 1, props: { formHandle: copy.handle } }] as never;
    const data = await resolveBlockData(rt, ctxA, blocks);
    expect(data["blk1"]).toMatchObject({ kind: "form", form: { handle: f.handle } });
    expect(data["blk2"]).toMatchObject({ kind: "form", form: null });
    expect(JSON.stringify(data["blk1"])).not.toContain("recipientEmail");
    await expect(deleteSavedForms(rt, ctxA, { ids: [f.id] })).rejects.toThrow(/Archive a form/);
    expect((await setSavedFormsArchived(rt, ctxA, { ids: [f.id], archived: true })).count).toBe(1);
    await expect(submitSavedForm(rt, ctxA.tenantId, { handle: f.handle, values: { first_name: "Z", email: "z@buyer.test", message: "hi" } })).rejects.toThrow(/Not Found/);
    expect((await listSavedForms(rt, ctxA)).find((x) => x.id === f.id)).toMatchObject({ status: "archived", reference: expect.stringMatching(/^FRM-[0-9A-F]{6}$/) });
    expect((await setSavedFormsArchived(rt, ctxA, { ids: [f.id], archived: false })).count).toBe(1);
    expect((await getSavedForm(rt, ctxA, { id: f.id })).status).toBe("off");
    await setSavedFormsArchived(rt, ctxA, { ids: [f.id], archived: true });
    expect((await deleteSavedForms(rt, ctxA, { ids: [f.id] })).count).toBe(1);
    const [row] = await submissions(ctxA.tenantId, "kai@buyer.test");
    expect(row?.formId).toBeNull();
    expect(row?.formName).toBe("Short lived");
  });
});
