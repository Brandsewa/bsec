import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { createStaffAuth, googleSessionGuard, hashPassword } from "@bs/auth";
import {
  createRuntime,
  provisionTenant,
  requestCustomerMagicLink,
  setPlatformEmailTransportFactory,
  signInWithCustomerMagicLink,
  staffMagicLinkDecision,
  type Runtime,
} from "@bs/domain";

process.env.BETTER_AUTH_SECRET = "test-magic-secret-0123456789abcdef0123456789";

const BASE = "http://localhost:3000";
let env: TestDb;
let rt: Runtime;
let seq = 0;
const mails: { to: string; text: string }[] = [];
const tokens: string[] = [];

async function mkStore() {
  const slug = `magic-${++seq}`;
  const r = await provisionTenant(rt, { storeName: slug, slug, owner: { email: `owner@${slug}.test`, name: "Owner" }, planCode: "starter", source: "platform_admin" });
  return { tenantId: r.tenantId, userId: r.ownerId, email: `owner@${slug}.test` };
}

const staffAuth = () =>
  createStaffAuth(rt._db.db, { baseURL: BASE, secret: process.env.BETTER_AUTH_SECRET!, onSendMagicLink: async ({ token }) => void tokens.push(token) });

const ask = (email: string) =>
  staffAuth().handler(new Request(`${BASE}/api/auth/sign-in/magic-link`, { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body: JSON.stringify({ email }) }));
const use = (token: string) => staffAuth().handler(new Request(`${BASE}/api/auth/magic-link/verify?token=${token}&callbackURL=${encodeURIComponent(`${BASE}/`)}`, { headers: { origin: BASE } }));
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

describe("store staff sign-in link (real database, real Better Auth)", () => {
  it("signs an existing person in once, and never creates an account", async () => {
    const s = await mkStore();
    expect((await ask(s.email)).status).toBe(200);
    const token = tokens.at(-1)!;
    expect((await use(token)).headers.getSetCookie().join()).toContain("session_token");
    expect(await sessionsOf(s.userId)).toHaveLength(1);
    await use(token);
    expect(await sessionsOf(s.userId)).toHaveLength(1);

    await ask("nobody@magic.test");
    await use(tokens.at(-1)!);
    expect(await rt._db.db.select().from(schema.users).where(eq(schema.users.email, "nobody@magic.test"))).toHaveLength(0);
  });

  it("never skips an authenticator and never lets a suspended person in", async () => {
    const s = await mkStore();
    await rt._db.db.update(schema.users).set({ storeTwoFactorEnabled: true, emailVerified: true }).where(eq(schema.users.id, s.userId));
    await ask(s.email);
    expect((await use(tokens.at(-1)!)).status).toBe(403);
    expect(await sessionsOf(s.userId)).toHaveLength(0);
    expect(await staffMagicLinkDecision(rt._db.db, s.email)).toBe("use_password");

    await rt._db.db.update(schema.users).set({ storeTwoFactorEnabled: false, suspendedAt: new Date() }).where(eq(schema.users.id, s.userId));
    await ask(s.email);
    expect((await use(tokens.at(-1)!)).status).toBe(403);
    expect(await staffMagicLinkDecision(rt._db.db, s.email)).toBe("ignore");
  });

  it("removes an unproven password when the link is what first proves the address", async () => {
    const s = await mkStore();
    await rt._db.db.update(schema.users).set({ emailVerified: false }).where(eq(schema.users.id, s.userId));
    await rt._db.db.insert(schema.accounts).values({ id: `acc-${seq}`, userId: s.userId, accountId: s.userId, providerId: "credential", password: await hashPassword("correct horse battery staple") });
    await ask(s.email);
    await use(tokens.at(-1)!);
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

describe("shopper sign-in link (real database)", () => {
  it("mails a single-use link to a customer of this store only", async () => {
    const a = await mkStore();
    const b = await mkStore();
    await withTenant(rt._db.db, a.tenantId, (tx) => tx.insert(schema.customers).values({ tenantId: a.tenantId, email: "shopper@magic.test", name: "Shopper" }));

    await requestCustomerMagicLink(rt._db.db, a.tenantId, "shopper@magic.test", { ip: "203.0.113.1" });
    await expect.poll(() => mails.filter((m) => m.to === "shopper@magic.test").length).toBe(1);
    const token = /\/account\/magic\/(cm_[\w-]+)/.exec(mails.at(-1)!.text)![1]!;

    await expect(signInWithCustomerMagicLink(rt._db.db, b.tenantId, token)).rejects.toThrow(/invalid or has expired/);
    expect((await signInWithCustomerMagicLink(rt._db.db, a.tenantId, token)).token).toMatch(/^cs_/);
    await expect(signInWithCustomerMagicLink(rt._db.db, a.tenantId, token)).rejects.toThrow(/invalid or has expired/);

    // no account, same quiet answer, no mail
    const before = mails.length;
    await requestCustomerMagicLink(rt._db.db, a.tenantId, "stranger@magic.test", { ip: "203.0.113.2" });
    expect(mails.length).toBe(before);
  });
});
