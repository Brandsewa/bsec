import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { seedPlatformStaff } from "@bs/db/test-fixtures";
import { createPlatformAuth, createStaffAuth, hashPassword } from "@bs/auth";
import {
  createRuntime,
  getAccessPerson,
  listAccessAgents,
  listAccessPeople,
  provisionTenant,
  restorePerson,
  revokeAgentConnection,
  signOutPerson,
  suspendPerson,
  type Runtime,
} from "@bs/domain";

process.env.BETTER_AUTH_SECRET = "test-access-secret-0123456789abcdef0123456789";

let env: TestDb;
let rt: Runtime;
let admin: string;
let owner: string;
let seq = 0;
const PASSWORD = "correct horse battery staple";

async function mkStore() {
  const slug = `access-${++seq}`;
  const r = await provisionTenant(rt, { storeName: slug, slug, owner: { email: `owner@${slug}.test`, name: "Store Owner" }, planCode: "starter", source: "platform_admin" });
  await rt._db.db.insert(schema.accounts).values({ id: `acc-${slug}`, userId: r.ownerId, accountId: r.ownerId, providerId: "credential", password: await hashPassword(PASSWORD) }).onConflictDoNothing();
  return { tenantId: r.tenantId, userId: r.ownerId, email: `owner@${slug}.test` };
}

const signIn = (email: string, headers: Record<string, string> = {}) =>
  createStaffAuth(rt._db.db, { baseURL: "http://localhost:3000", secret: process.env.BETTER_AUTH_SECRET! }).handler(
    new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000", ...headers },
      body: JSON.stringify({ email, password: PASSWORD }),
    }),
  );

const sessionsOf = (userId: string) => rt._db.db.select().from(schema.sessions).where(eq(schema.sessions.userId, userId));

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  admin = (await seedPlatformStaff(rt._db.db, { email: "access-admin@platform.test", role: "platform_admin" })).userId;
  owner = (await seedPlatformStaff(rt._db.db, { email: "access-owner@platform.test", role: "platform_owner" })).userId;
}, 240_000);

afterAll(async () => {
  await rt?.close();
  await env?.stop();
});

describe("auth management (ADR-066, real database)", () => {
  it("stores the address the server worked out, not what x-forwarded-for chains to", async () => {
    const s = await mkStore();
    const res = await signIn(s.email, { "x-bs-client-ip": "203.0.113.9", "x-forwarded-for": "198.51.100.1, 203.0.113.9" });
    expect(res.status).toBe(200);
    expect((await sessionsOf(s.userId))[0]?.ipAddress).toBe("203.0.113.9");
  });

  it("suspension ends sessions, disconnects AI apps and refuses a new sign-in until restored", async () => {
    const s = await mkStore();
    expect((await signIn(s.email)).status).toBe(200);
    const [conn] = await rt._db.db.insert(schema.agentConnections).values({ tenantId: s.tenantId, userId: s.userId, clientId: "c", clientName: "Claude" }).returning();
    await rt._db.db.insert(schema.agentTokens).values({ tenantId: s.tenantId, connectionId: conn!.id, kind: "access", tokenHash: `hash-${seq}`, family: conn!.id, expiresAt: new Date(Date.now() + 3_600_000) });

    const done = await suspendPerson(rt, admin, { userId: s.userId, reason: "Stolen laptop" });
    expect(done).toEqual({ sessions: 1, agents: 1 });
    expect(await sessionsOf(s.userId)).toHaveLength(0);
    const [token] = await rt._db.db.select().from(schema.agentTokens).where(eq(schema.agentTokens.connectionId, conn!.id));
    expect(token?.revokedAt).toBeTruthy();

    expect((await signIn(s.email)).status).toBe(403);
    expect(await sessionsOf(s.userId)).toHaveLength(0);

    await restorePerson(rt, admin, s.userId);
    expect((await signIn(s.email)).status).toBe(200);
    const detail = await getAccessPerson(rt, admin, s.userId);
    expect(detail.events.map((e) => e.type)).toEqual(expect.arrayContaining(["account_suspended", "account_restored"]));
  });

  it("refuses a suspended platform staff member at the platform sign-in too", async () => {
    const s = await seedPlatformStaff(rt._db.db, { email: "suspended-staff@platform.test", role: "platform_support" });
    await rt._db.db.insert(schema.accounts).values({ id: "acc-susp", userId: s.userId, accountId: s.userId, providerId: "credential", password: await hashPassword(PASSWORD) }).onConflictDoNothing();
    await suspendPerson(rt, owner, { userId: s.userId, reason: "Left the company" });
    const res = await createPlatformAuth(rt._db.db, { baseURL: "http://localhost:4000", secret: process.env.BETTER_AUTH_SECRET! }).handler(
      new Request("http://localhost:4000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:4000" },
        body: JSON.stringify({ email: "suspended-staff@platform.test", password: PASSWORD }),
      }),
    );
    expect(res.status).toBe(403);
  });

  it("only the owner acts on platform staff, and nobody on themself", async () => {
    await expect(signOutPerson(rt, admin, owner)).rejects.toThrow(/Forbidden/);
    await expect(signOutPerson(rt, admin, admin)).rejects.toThrow(/your own account/);
    const support = (await seedPlatformStaff(rt._db.db, { email: "access-support@platform.test", role: "platform_support" })).userId;
    const s = await mkStore();
    await expect(listAccessPeople(rt, support, {})).rejects.toThrow(/Forbidden/);
    await expect(suspendPerson(rt, support, { userId: s.userId, reason: "No right" })).rejects.toThrow(/Forbidden/);
  });

  it("lists people by search and AI apps across stores, and revokes one", async () => {
    const s = await mkStore();
    const [conn] = await rt._db.db.insert(schema.agentConnections).values({ tenantId: s.tenantId, userId: s.userId, clientId: "c2", clientName: "ChatGPT" }).returning();
    await rt._db.db.insert(schema.agentCallLog).values([
      { tenantId: s.tenantId, connectionId: conn!.id, tool: "list_products", status: "ok" },
      { tenantId: s.tenantId, connectionId: conn!.id, tool: "delete_page", status: "denied" },
    ]);
    const people = await listAccessPeople(rt, admin, { query: s.email });
    expect(people.total).toBe(1);
    expect(people.rows[0]).toMatchObject({ email: s.email, stores: 1, suspended: false });
    const agent = (await listAccessAgents(rt, admin, {})).rows.find((a) => a.id === conn!.id);
    expect(agent).toMatchObject({ app: "ChatGPT", userEmail: s.email, calls24h: 2, refused24h: 1, status: "active" });
    await revokeAgentConnection(rt, admin, conn!.id);
    await expect(revokeAgentConnection(rt, admin, conn!.id)).rejects.toThrow(/already disconnected/);
  });
});
