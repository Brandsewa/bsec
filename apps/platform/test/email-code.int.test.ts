import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { createStaffAuth, googleSessionGuard, hashPassword } from "@bs/auth";
import {
  createRuntime,
  provisionTenant,
  requestCustomerSignInCode,
  setPlatformEmailTransportFactory,
  signInWithCustomerCode,
  staffEmailCodeDecision,
  type Runtime,
} from "@bs/domain";

process.env.BETTER_AUTH_SECRET = "test-code-secret-0123456789abcdef0123456789";

const BASE = "http://localhost:3000";
let env: TestDb;
let rt: Runtime;
let seq = 0;
const mails: { to: string; text: string }[] = [];
const codes: { email: string; code: string }[] = [];

async function mkStore() {
  const slug = `code-${++seq}`;
  const r = await provisionTenant(rt, { storeName: slug, slug, owner: { email: `owner@${slug}.test`, name: "Owner" }, planCode: "starter", source: "platform_admin" });
  return { tenantId: r.tenantId, userId: r.ownerId, email: `owner@${slug}.test` };
}

const staffAuth = () =>
  createStaffAuth(rt._db.db, { baseURL: BASE, secret: process.env.BETTER_AUTH_SECRET!, onSendSignInCode: async (data) => void codes.push(data) });

const post = (path: string, body: unknown) =>
  staffAuth().handler(new Request(`${BASE}/api/auth${path}`, { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body: JSON.stringify(body) }));
const ask = (email: string) => post("/email-otp/send-verification-otp", { email, type: "sign-in" });
const use = (email: string, otp: string) => post("/sign-in/email-otp", { email, otp });
const codeFor = (email: string) => codes.filter((c) => c.email === email).at(-1)!.code;
const wrong = (code: string) => (code === "000000" ? "111111" : "000000");
const sessionsOf = (userId: string) => rt._db.db.select().from(schema.sessions).where(eq(schema.sessions.userId, userId));

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  await rt._db.db.insert(schema.platformEmailSettings).values({ id: "default", enabled: true }).onConflictDoUpdate({ target: schema.platformEmailSettings.id, set: { enabled: true } });
  setPlatformEmailTransportFactory(() => ({ sendMail: async (m: { to: string; text: string }) => (mails.push({ to: String(m.to), text: m.text }), { messageId: "test" }), close: () => {} }) as never);
}, 240_000);

afterAll(async () => {
  setPlatformEmailTransportFactory(null);
  await rt?.close();
  await env?.stop();
});

describe("store staff sign-in code (real database, real Better Auth)", () => {
  it("signs an existing person in once, stores no plain code, and never creates an account", async () => {
    const s = await mkStore();
    expect((await ask(s.email)).status).toBe(200);
    const code = codeFor(s.email);
    expect(code).toMatch(/^\d{6}$/);
    const stored = await rt._db.db.select().from(schema.verifications);
    expect(stored.some((v) => v.value.includes(code))).toBe(false);
    expect((await use(s.email, code)).status).toBe(200);
    expect(await sessionsOf(s.userId)).toHaveLength(1);
    expect((await use(s.email, code)).status).toBe(400);

    expect((await ask("nobody@code.test")).status).toBe(200);
    expect(codes.some((c) => c.email === "nobody@code.test")).toBe(false);
    expect((await use("nobody@code.test", "123456")).status).toBe(400);
    expect(await rt._db.db.select().from(schema.users).where(eq(schema.users.email, "nobody@code.test"))).toHaveLength(0);
  });

  it("locks a code after five wrong tries", async () => {
    const s = await mkStore();
    await ask(s.email);
    const code = codeFor(s.email);
    for (let i = 0; i < 5; i++) expect((await use(s.email, wrong(code))).status).toBe(400);
    expect((await use(s.email, code)).status).toBeGreaterThanOrEqual(400);
    expect(await sessionsOf(s.userId)).toHaveLength(0);
  });

  it("never skips an authenticator and never lets a suspended person in", async () => {
    const s = await mkStore();
    await rt._db.db.update(schema.users).set({ storeTwoFactorEnabled: true, emailVerified: true }).where(eq(schema.users.id, s.userId));
    await ask(s.email);
    expect((await use(s.email, codeFor(s.email))).status).toBe(403);
    expect(await sessionsOf(s.userId)).toHaveLength(0);
    expect(await staffEmailCodeDecision(rt._db.db, s.email)).toBe("use_password");

    await rt._db.db.update(schema.users).set({ storeTwoFactorEnabled: false, suspendedAt: new Date() }).where(eq(schema.users.id, s.userId));
    await ask(s.email);
    expect((await use(s.email, codeFor(s.email))).status).toBe(403);
    expect(await staffEmailCodeDecision(rt._db.db, s.email)).toBe("ignore");
  });

  it("offers none of the plugin's other code features", async () => {
    const s = await mkStore();
    expect((await post("/email-otp/send-verification-otp", { email: s.email, type: "forget-password" })).status).toBe(404);
    expect((await post("/email-otp/request-password-reset", { email: s.email })).status).toBe(404);
    expect((await post("/forget-password/email-otp", { email: s.email })).status).toBe(404);
    expect((await post("/email-otp/reset-password", { email: s.email, otp: "123456", password: "another long password" })).status).toBe(404);
    expect((await post("/email-otp/check-verification-otp", { email: s.email, otp: "123456", type: "sign-in" })).status).toBe(404);
  });

  it("removes an unproven password when the code is what first proves the address", async () => {
    const s = await mkStore();
    await rt._db.db.update(schema.users).set({ emailVerified: false }).where(eq(schema.users.id, s.userId));
    await rt._db.db.insert(schema.accounts).values({ id: `acc-${seq}`, userId: s.userId, accountId: s.userId, providerId: "credential", password: await hashPassword("correct horse battery staple") });
    await ask(s.email);
    await use(s.email, codeFor(s.email));
    expect(await rt._db.db.select().from(schema.accounts).where(eq(schema.accounts.userId, s.userId))).toHaveLength(0);
  });

  it("Google sign-in is refused for a store account with an authenticator", async () => {
    const s = await mkStore();
    const guard = googleSessionGuard(rt._db.db, { requirePlatformStaff: false });
    await expect(guard({ userId: s.userId }, { path: "/one-tap/callback" })).resolves.toBeUndefined();
    await rt._db.db.update(schema.users).set({ storeTwoFactorEnabled: true }).where(eq(schema.users.id, s.userId));
    await expect(guard({ userId: s.userId }, { path: "/one-tap/callback" })).rejects.toThrow(/second factor/);
  });
});

describe("shopper sign-in code (real database)", () => {
  const mailed = (to: string) => mails.filter((m) => m.to === to);
  const lastCode = (to: string) => /\n(\d{6})\n/.exec(mailed(to).at(-1)!.text)![1]!;

  async function mkShopper(email: string) {
    const s = await mkStore();
    await withTenant(rt._db.db, s.tenantId, (tx) => tx.insert(schema.customers).values({ tenantId: s.tenantId, email, name: "Shopper" }));
    return s;
  }

  it("mails a single-use code that works only in its own store, and only the newest one", async () => {
    const email = "shopper@code.test";
    const a = await mkShopper(email);
    const b = await mkStore();
    await requestCustomerSignInCode(rt._db.db, a.tenantId, email, { ip: "203.0.113.1" });
    await expect.poll(() => mailed(email).length).toBe(1);
    const first = lastCode(email);
    await requestCustomerSignInCode(rt._db.db, a.tenantId, email, { ip: "203.0.113.1" });
    await expect.poll(() => mailed(email).length).toBe(2);
    const code = lastCode(email);

    await expect(signInWithCustomerCode(rt._db.db, b.tenantId, { email, code })).rejects.toThrow(/wrong or has expired/);
    if (first !== code) await expect(signInWithCustomerCode(rt._db.db, a.tenantId, { email, code: first })).rejects.toThrow(/wrong or has expired/);
    expect((await signInWithCustomerCode(rt._db.db, a.tenantId, { email, code })).token).toMatch(/^cs_/);
    await expect(signInWithCustomerCode(rt._db.db, a.tenantId, { email, code })).rejects.toThrow(/wrong or has expired/);

    const before = mails.length;
    await requestCustomerSignInCode(rt._db.db, a.tenantId, "stranger@code.test", { ip: "203.0.113.2" });
    expect(mails.length).toBe(before);
  });

  it("stops guessing", async () => {
    const email = "guessed@code.test";
    const s = await mkShopper(email);
    await requestCustomerSignInCode(rt._db.db, s.tenantId, email, { ip: "203.0.113.3" });
    await expect.poll(() => mailed(email).length).toBe(1);
    const code = lastCode(email);
    for (let i = 0; i < 6; i++) await expect(signInWithCustomerCode(rt._db.db, s.tenantId, { email, code: wrong(code) })).rejects.toThrow(/wrong or has expired/);
    await expect(signInWithCustomerCode(rt._db.db, s.tenantId, { email, code })).rejects.toThrow(/Too many attempts/);
  });
});
