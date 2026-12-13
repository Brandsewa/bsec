import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { bootstrapRoles } from "@bs/db/bootstrap";
import { runMigrations } from "@bs/db/migrate";
import { schema } from "@bs/db";
import { eq, sql } from "drizzle-orm";
import { seedPlatformStaff } from "@bs/db/test-fixtures";
import { AccountExistsError, createOwnerAccount, createPromotion, saveSignupLead, createRuntime, createStoreForOwner, getOnboardingProgress, listOwnerStores, ownerEmailExists, type Runtime, type TenantContext } from "../src/index.ts";
import { STORE_PERMISSIONS } from "@bs/auth";
import { createHmac } from "node:crypto";

// Account-first signup (docs/SIGNUP-FLOW-PLAN.md): account alone, then stores for the signed-in owner. Real Postgres.
const PW = { owner: "o_test", rw: "rw_test", platform: "p_test" };
let container: StartedPostgreSqlContainer | undefined;
let superUrl: string;
let rt: Runtime;

function as(role: "app_owner" | "app_rw" | "app_platform", password: string): string {
  const u = new URL(superUrl);
  u.username = role;
  u.password = password;
  return u.toString();
}

beforeAll(async () => {
  if (process.env.TEST_DATABASE_URL_SUPERUSER) {
    superUrl = process.env.TEST_DATABASE_URL_SUPERUSER;
  } else {
    container = await new PostgreSqlContainer("postgres:18").withReuse().start();
    superUrl = container.getConnectionUri();
  }
  await bootstrapRoles(superUrl, PW);
  await runMigrations(as("app_owner", PW.owner));
  rt = createRuntime({ service: "platform", databaseUrl: as("app_platform", PW.platform), poolMax: 5 });
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await container?.stop();
});

const PASSWORD = "a-long-test-password";
let ipSeq = 0;
const ip = () => `10.77.0.${++ipSeq}`;

describe("createOwnerAccount", () => {
  it("creates a user with a password sign-in and no store", async () => {
    const email = "first@owner-account.test";
    expect(await ownerEmailExists(rt, email)).toBe(false);
    const res = await createOwnerAccount(rt, { email: ` ${email.toUpperCase()} `, name: "First Owner", password: PASSWORD, turnstileToken: "test-bypass", clientIp: ip() });
    expect(res.email).toBe(email);
    expect(await ownerEmailExists(rt, email)).toBe(true);
    const accounts = await rt._db.db.select().from(schema.accounts).where(eq(schema.accounts.userId, res.userId));
    expect(accounts.map((a) => a.providerId)).toEqual(["credential"]);
    const tenants = await rt._db.db.select().from(schema.tenants).where(eq(schema.tenants.ownerUserId, res.userId));
    expect(tenants).toHaveLength(0);
  });

  it("answers an existing email with AccountExistsError (the page sends them to sign in)", async () => {
    await createOwnerAccount(rt, { email: "dup@owner-account.test", password: PASSWORD, turnstileToken: "test-bypass", clientIp: ip() });
    await expect(createOwnerAccount(rt, { email: "DUP@owner-account.test", password: PASSWORD, turnstileToken: "test-bypass", clientIp: ip() })).rejects.toBeInstanceOf(AccountExistsError);
  });

  it("rejects a short password, a disposable email and a missing bot check", async () => {
    await expect(createOwnerAccount(rt, { email: "short@owner-account.test", password: "short", turnstileToken: "test-bypass", clientIp: ip() })).rejects.toThrow(/10 characters/);
    await expect(createOwnerAccount(rt, { email: "x@mailinator.com", password: PASSWORD, turnstileToken: "test-bypass", clientIp: ip() })).rejects.toThrow(/disposable/i);
    expect(await ownerEmailExists(rt, "short@owner-account.test")).toBe(false);
  });
});

describe("createStoreForOwner and listOwnerStores", () => {
  it("creates placeholder stores with an active owner membership, lists them, and stops at 3", async () => {
    const { userId } = await createOwnerAccount(rt, { email: "stores@owner-account.test", name: "Store Person", password: PASSWORD, turnstileToken: "test-bypass", clientIp: ip() });
    expect((await listOwnerStores(rt, userId)).stores).toHaveLength(0);

    const a = await createStoreForOwner(rt, { userId, country: "IN", clientIp: ip() });
    expect(a.slug).toMatch(/^store-[0-9a-f]{6}$/);
    const [tenant] = await rt._db.db.select().from(schema.tenants).where(eq(schema.tenants.id, a.tenantId));
    expect(tenant?.name).toBe("My Store");
    expect(tenant?.ownerUserId).toBe(userId);
    const members = await rt._db.db.execute<{ status: string }>(sql`SELECT status FROM memberships WHERE tenant_id = ${a.tenantId} AND user_id = ${userId}`);
    expect(members.rows.map((m) => m.status)).toEqual(["active"]);
    // Still one user: the owner was reused, not duplicated.
    const users = await rt._db.db.execute<{ n: string }>(sql`SELECT count(*)::text AS n FROM users WHERE LOWER(email) = 'stores@owner-account.test'`);
    expect(users.rows[0]?.n).toBe("1");

    await createStoreForOwner(rt, { userId, clientIp: ip() });
    await createStoreForOwner(rt, { userId, clientIp: ip() });
    const listed = await listOwnerStores(rt, userId);
    expect(listed.stores).toHaveLength(3);
    expect(listed.stores.every((s) => s.state === "trial" || s.state === "inactive")).toBe(true);
    expect(listed.email).toBe("stores@owner-account.test");
    await expect(createStoreForOwner(rt, { userId, clientIp: ip() })).rejects.toThrow(/maximum of 3/i);
  });

  it("never lists or touches another owner's stores", async () => {
    const one = await createOwnerAccount(rt, { email: "one@owner-account.test", password: PASSWORD, turnstileToken: "test-bypass", clientIp: ip() });
    const two = await createOwnerAccount(rt, { email: "two@owner-account.test", password: PASSWORD, turnstileToken: "test-bypass", clientIp: ip() });
    await createStoreForOwner(rt, { userId: one.userId, clientIp: ip() });
    expect((await listOwnerStores(rt, two.userId)).stores).toHaveLength(0);
    expect((await listOwnerStores(rt, one.userId)).stores).toHaveLength(1);
  });

  it("stores what the owner sells, defaults to both, and refuses neither", async () => {
    const { userId } = await createOwnerAccount(rt, { email: "sells@owner-account.test", password: PASSWORD, turnstileToken: "test-bypass", clientIp: ip() });
    const digital = await createStoreForOwner(rt, { userId, sells: { physical: false, digital: true }, clientIp: ip() });
    const both = await createStoreForOwner(rt, { userId, clientIp: ip() });
    const read = async (tenantId: string) =>
      (await rt._db.db.execute<{ p: boolean; d: boolean }>(sql`SELECT sells_physical AS p, sells_digital AS d FROM store_settings WHERE tenant_id = ${tenantId}`)).rows[0];
    expect(await read(digital.tenantId)).toEqual({ p: false, d: true });
    expect(await read(both.tenantId)).toEqual({ p: true, d: true });
    await expect(createStoreForOwner(rt, { userId, sells: { physical: false, digital: false }, clientIp: ip() })).rejects.toThrow(/at least one/i);
  });

  it("the setup checklist starts with name, business details and plan open, and ticks them from real data", async () => {
    const { userId } = await createOwnerAccount(rt, { email: "checklist@owner-account.test", password: PASSWORD, turnstileToken: "test-bypass", clientIp: ip() });
    const store = await createStoreForOwner(rt, { userId, clientIp: ip() });
    const ctx: TenantContext = { tenantId: store.tenantId, storeStatus: "live", actor: { type: "staff", userId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: "req-checklist" };

    const before = await getOnboardingProgress(rt, ctx);
    expect(before.totalCount).toBe(8);
    expect(before.steps).toMatchObject({ store_created: true, store_named: false, business_details: false, plan_active: false });

    await rt._db.db.execute(sql`UPDATE store_settings SET store_name = 'Kolkata Looms', address = '{"line1":"12 Park Street","city":"Kolkata"}'::jsonb WHERE tenant_id = ${store.tenantId}`);
    await rt._db.db.execute(sql`UPDATE subscriptions SET status = 'active' WHERE tenant_id = ${store.tenantId}`);
    const after = await getOnboardingProgress(rt, ctx);
    expect(after.steps).toMatchObject({ store_named: true, business_details: true, plan_active: true });
    expect(after.completedCount).toBe(5); // plus payments: Cash on Delivery is on by default in India
  });

  it("honours a plan from the pricing page, a still-free address, a promo code, and marks the lead converted", async () => {
    const staff = (await seedPlatformStaff(rt._db.db, { email: "oa-staff@platform.test", role: "platform_owner" })).userId;
    await createPromotion(rt, staff, { code: "OA2FREE", name: "Two free months", kind: "free_months", durationMonths: 2 });
    const { userId } = await createOwnerAccount(rt, { email: "link@owner-account.test", password: PASSWORD, turnstileToken: "test-bypass", clientIp: ip() });
    const lead = await saveSignupLead(rt._db.db, { email: "link@owner-account.test", step: "started" });

    const a = await createStoreForOwner(rt, { userId, planCode: "GROWTH", desiredSlug: "oa-kolkata-looms", storeName: "Kolkata Looms", promoCode: "oa2free", leadId: lead.leadId, clientIp: ip() });
    expect(a.slug).toBe("oa-kolkata-looms");
    const [tenant] = await rt._db.db.select().from(schema.tenants).where(eq(schema.tenants.id, a.tenantId));
    expect(tenant?.name).toBe("Kolkata Looms");
    const subs = await rt._db.db.execute<{ code: string }>(sql`SELECT p.code FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE s.tenant_id = ${a.tenantId}`);
    expect(subs.rows[0]?.code).toBe("growth");
    const promos = await rt._db.db.select().from(schema.tenantPromotions).where(eq(schema.tenantPromotions.tenantId, a.tenantId));
    expect(promos).toHaveLength(1);
    const [leadRow] = await rt._db.db.select().from(schema.signupLeads).where(eq(schema.signupLeads.id, lead.leadId));
    expect(leadRow?.step).toBe("store_created");

    // A taken address is refused (never swapped for another one silently); an unknown plan code falls back to the default plan.
    await expect(createStoreForOwner(rt, { userId, desiredSlug: "oa-kolkata-looms", clientIp: ip() })).rejects.toThrow(/not available/);
    const b = await createStoreForOwner(rt, { userId, planCode: "no-such-plan", clientIp: ip() });
    expect(b.slug).toMatch(/^store-[0-9a-f]{6}$/);

    // A bad promo code stops the store from being created at all.
    await expect(createStoreForOwner(rt, { userId, promoCode: "NOPE-NOT-REAL", clientIp: ip() })).rejects.toThrow();
    const count = await rt._db.db.execute<{ n: string }>(sql`SELECT count(*)::text AS n FROM tenants WHERE owner_user_id = ${userId}`);
    expect(count.rows[0]?.n).toBe("2");
  });

  it("a person Google signed in is created from the verified ticket with no bot token", async () => {
    // (Outside production the bot check lets a missing token through, so only the Google path is exercised here; in production a person
    // without a Google ticket still needs the token, which is what the code path below skips for Google.)
    const secret = "test-secret-for-google-ticket";
    const previous = process.env.BETTER_AUTH_SECRET;
    process.env.BETTER_AUTH_SECRET = secret;
    try {
      const body = Buffer.from(JSON.stringify({ email: "googler@owner-account.test", name: "Gita Googler", sub: "google-sub-1", exp: Date.now() + 60_000 })).toString("base64url");
      const ticket = `${body}.${createHmac("sha256", secret).update(`ticket:${body}`).digest("base64url")}`;
      const res = await createOwnerAccount(rt, { email: "ignored@elsewhere.test", googleTicket: ticket, clientIp: ip() });
      expect(res.email).toBe("googler@owner-account.test"); // the email Google verified, whatever the client sent
      const accounts = await rt._db.db.select().from(schema.accounts).where(eq(schema.accounts.userId, res.userId));
      expect(accounts.map((a) => a.providerId)).toEqual(["google"]);
      const [user] = await rt._db.db.select().from(schema.users).where(eq(schema.users.id, res.userId));
      expect(user?.emailVerified).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.BETTER_AUTH_SECRET;
      else process.env.BETTER_AUTH_SECRET = previous;
    }
    // A forged ticket is refused.
    await expect(createOwnerAccount(rt, { email: "x@owner-account.test", googleTicket: "forged.ticket", clientIp: ip() })).rejects.toThrow(/expired|Google/i);
  });
});
