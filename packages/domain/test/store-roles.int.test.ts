/**
 * Editable store roles on real PostgreSQL (ADR-058): every store gets six roles, edits take effect and are audited,
 * the guard rails hold, pending invitations hold a seat and a suspended member is locked out.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { STORE_ROLE_NAMES, SYSTEM_STORE_ROLES } from "@bs/auth";
import { createRuntime, type Runtime } from "../src/runtime.ts";
import { buildTenantContext, type TenantContext } from "../src/context.ts";
import { provisionTenant } from "../src/saas/provisioning.ts";
import {
  acceptInvitation,
  inviteStaff,
  listMemberships,
  listStoreRoles,
  resetRolePermissions,
  setMemberStatus,
  updateRolePermissions,
} from "../src/admin/team.ts";

let env: TestDb;
let rt: Runtime;
let tenantId: string;
let ownerId: string;
const rand = Math.random().toString(36).slice(2, 7);

async function ctxFor(userId: string): Promise<TenantContext> {
  const ctx = await buildTenantContext(rt._db.db, { entryPath: "admin", headers: { "x-store-id": tenantId }, session: { user: { id: userId }, type: "staff" } });
  return ctx!;
}
const role = async (ctx: TenantContext, name: string) => (await listStoreRoles(rt, ctx)).find((r) => r.name === name)!;

async function join(roleName: string): Promise<{ userId: string; membershipId: string }> {
  const owner = await ctxFor(ownerId);
  const email = `${roleName}-${rand}@roles.test`;
  const inv = await inviteStaff(rt, owner, { email, roleId: (await role(owner, roleName)).id });
  await acceptInvitation(rt, { storeId: tenantId, token: inv.token!, name: roleName, password: "A-long-enough-password-1" });
  const member = (await listMemberships(rt, owner)).find((m) => m.email === email)!;
  return { userId: member.userId, membershipId: member.id };
}

let admin: { userId: string; membershipId: string };

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 8 });
  const rtPlatform = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  const t = await provisionTenant(rtPlatform, {
    storeName: "Roles Store",
    slug: `roles-${rand}`,
    owner: { email: `owner-${rand}@roles.test`, name: "Owner", password: `Pw-${rand}-long-enough-1` },
    planCode: "growth",
    source: "platform_admin",
  });
  tenantId = t.tenantId;
  ownerId = t.ownerId;
  admin = await join("store_admin");
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await env?.stop();
});

describe("store roles (real DB)", () => {
  it("gives a new store the six roles with their defaults", async () => {
    const roles = await listStoreRoles(rt, await ctxFor(ownerId));
    expect(roles.map((r) => r.name)).toEqual([...STORE_ROLE_NAMES]);
    expect(new Set(roles.find((r) => r.name === "store_developer")!.permissions)).toEqual(new Set(SYSTEM_STORE_ROLES.store_developer));
  });

  it("applies an edit on the next request, audits it and can reset it", async () => {
    const owner = await ctxFor(ownerId);
    const staff = await join("store_staff");
    const staffRole = await role(owner, "store_staff");
    await updateRolePermissions(rt, owner, { id: staffRole.id, permissions: ["orders.read"] });
    expect((await ctxFor(staff.userId)).permissions).toEqual(["orders.read"]);
    const audit = await withTenant(rt._db.db, tenantId, (tx) =>
      tx.select().from(schema.auditLogs).where(and(eq(schema.auditLogs.tenantId, tenantId), eq(schema.auditLogs.action, "staff_role.update"))),
    );
    expect(audit.length).toBeGreaterThan(0);
    const reset = await resetRolePermissions(rt, owner, { id: staffRole.id });
    expect(new Set(reset.permissions)).toEqual(new Set(SYSTEM_STORE_ROLES.store_staff));
  });

  it("holds the guard rails", async () => {
    const owner = await ctxFor(ownerId);
    const asAdmin = await ctxFor(admin.userId);
    const [ownerRole, adminRole, dev] = await Promise.all(["store_owner", "store_admin", "store_developer"].map((n) => role(owner, n)));
    await expect(updateRolePermissions(rt, owner, { id: ownerRole!.id, permissions: [] })).rejects.toThrow(/owner role/);
    await expect(updateRolePermissions(rt, asAdmin, { id: adminRole!.id, permissions: [] })).rejects.toThrow(/Forbidden/);
    await expect(updateRolePermissions(rt, asAdmin, { id: dev!.id, permissions: [...dev!.permissions, "payments.manage"] })).rejects.toThrow(/Forbidden/);
    await expect(updateRolePermissions(rt, owner, { id: dev!.id, permissions: [...dev!.permissions, "staff.manage"] })).rejects.toThrow(/cannot be given/);
    await expect(updateRolePermissions(rt, owner, { id: dev!.id, permissions: ["nope.write"] })).rejects.toThrow(/unknown/);
  });

  it("locks a suspended member out and lets them back", async () => {
    const owner = await ctxFor(ownerId);
    const marketer = await join("store_marketer");
    await setMemberStatus(rt, owner, { id: marketer.membershipId, status: "suspended" });
    await expect(ctxFor(marketer.userId)).rejects.toThrow(/no active membership/);
    await setMemberStatus(rt, owner, { id: marketer.membershipId, status: "active" });
    expect((await ctxFor(marketer.userId)).roles).toEqual(["store_marketer"]);
  });

  it("counts pending invitations against the seat limit", async () => {
    const owner = await ctxFor(ownerId);
    const staffRole = await role(owner, "store_staff");
    const invite = async () => {
      for (let i = 0; i < 50; i++) await inviteStaff(rt, owner, { email: `seat${i}-${rand}@roles.test`, roleId: staffRole.id });
    };
    await expect(invite()).rejects.toThrow(/seat quota/);
  });
});
