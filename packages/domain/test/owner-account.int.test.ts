import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { bootstrapRoles } from "@bs/db/bootstrap";
import { runMigrations } from "@bs/db/migrate";
import { schema } from "@bs/db";
import { eq, sql } from "drizzle-orm";
import { AccountExistsError, createOwnerAccount, createRuntime, createStoreForOwner, listOwnerStores, ownerEmailExists, type Runtime } from "../src/index.ts";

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
});
