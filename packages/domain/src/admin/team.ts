import { createHash, randomBytes, randomUUID } from "node:crypto";
import { queueStaffInviteEmail } from "./invite-email.ts";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import {
  hashPassword,
  roleMayHold,
  STORE_PERMISSIONS,
  STORE_ROLE_NAMES,
  SYSTEM_STORE_ROLES,
  type StorePermission,
  type StoreRoleName,
} from "@bs/auth";
import { ensureSystemRoles } from "./create-owner.ts";
import type { Runtime } from "../runtime.ts";
import { assertPermission, hasPermission, type TenantContext } from "../context.ts";
import { assertStaffQuota } from "../system/quotas.ts";

export interface MembershipRecord {
  id: string;
  userId: string;
  roleId: string;
  status: string;
  createdAt?: string | undefined;
  email?: string | undefined;
  name?: string | undefined;
  roleName?: string | undefined;
}

export interface StaffInvitationRecord {
  id: string;
  email: string;
  roleId: string;
  expiresAt?: string | undefined;
  /** Raw token, returned exactly once when the invitation is created. Only its hash is stored. */
  token?: string | undefined;
  /** Only on creation: true when the invitation email was queued for sending. */
  emailQueued?: boolean | undefined;
  acceptedAt?: string | null | undefined;
}

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Members of the current store with their name, email and role (PLAN §4, §5.3). */
export async function listMemberships(rt: Runtime, ctx: TenantContext): Promise<MembershipRecord[]> {
  assertPermission(ctx, "staff.manage");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const rows = await tx
      .select({
        id: schema.memberships.id,
        userId: schema.memberships.userId,
        roleId: schema.memberships.roleId,
        status: schema.memberships.status,
        createdAt: schema.memberships.createdAt,
        email: schema.users.email,
        name: schema.users.name,
        roleName: schema.roles.name,
      })
      .from(schema.memberships)
      .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
      .innerJoin(
        schema.roles,
        and(eq(schema.roles.id, schema.memberships.roleId), eq(schema.roles.tenantId, schema.memberships.tenantId)),
      );
    return rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      roleId: r.roleId,
      status: r.status,
      createdAt: r.createdAt ? r.createdAt.toISOString() : undefined,
      email: r.email,
      name: r.name,
      roleName: r.roleName,
    }));
  });
}

export interface StoreRoleRecord {
  id: string;
  name: string;
  permissions: string[];
  memberCount: number;
  /** Whether the signed-in person may change this role's permissions. */
  editable: boolean;
  /** Whether the signed-in person may invite or move someone into this role. */
  assignable: boolean;
}

type Tx = Parameters<Parameters<typeof withTenant>[2]>[0];

function canManageRole(ctx: TenantContext, roleName: string): boolean {
  if (ctx.roles.includes("store_owner")) return true;
  // Everyone else keeps away from owner and admin; the finance role (the books) is for owners and admins only.
  if (roleName === "store_owner" || roleName === "store_admin") return false;
  return ctx.roles.includes("store_admin") || roleName !== "store_finance";
}

export async function listStoreRoles(rt: Runtime, ctx: TenantContext): Promise<StoreRoleRecord[]> {
  assertPermission(ctx, "staff.manage");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await ensureSystemRoles(tx, ctx.tenantId);
    const rows = await tx
      .select({ id: schema.roles.id, name: schema.roles.name, permissions: schema.roles.permissions })
      .from(schema.roles);
    const members = await tx.select({ roleId: schema.memberships.roleId }).from(schema.memberships);
    // Custom roles from before ADR-058 go after the six standard ones.
    const order = (n: string) => {
      const i = (STORE_ROLE_NAMES as readonly string[]).indexOf(n);
      return i === -1 ? STORE_ROLE_NAMES.length : i;
    };
    return rows
      .sort((x, y) => order(x.name) - order(y.name))
      .map((r) => ({
        id: r.id,
        name: r.name,
        permissions: r.name === "store_owner" ? [...STORE_PERMISSIONS] : (r.permissions ?? []),
        memberCount: members.filter((m) => m.roleId === r.id).length,
        editable: r.name !== "store_owner" && canManageRole(ctx, r.name),
        assignable: canManageRole(ctx, r.name),
      }));
  });
}

/** Changes what a role may do (ADR-058 guard rails). The change takes effect on each member's next request. */
export async function updateRolePermissions(
  rt: Runtime,
  ctx: TenantContext,
  input: { id: string; permissions: string[] },
): Promise<StoreRoleRecord> {
  assertPermission(ctx, "staff.manage");
  const known = new Set<string>(STORE_PERMISSIONS);
  if (input.permissions.some((p) => !known.has(p))) throw new Error("Bad Request: unknown permission");
  const wanted = [...new Set(input.permissions)] as StorePermission[];
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [role] = await tx
      .select({ name: schema.roles.name, permissions: schema.roles.permissions })
      .from(schema.roles)
      .where(eq(schema.roles.id, input.id))
      .limit(1)
      .for("update");
    if (!role) throw new Error("Not Found: role not found");
    if (role.name === "store_owner") throw new Error("Forbidden: the owner role cannot be changed");
    if (!canManageRole(ctx, role.name)) throw new Error("Forbidden: you cannot change this role");
    const before = role.permissions ?? [];
    const changed = [...wanted.filter((p) => !before.includes(p)), ...before.filter((p) => !wanted.includes(p as StorePermission))] as StorePermission[];
    if (changed.some((p) => !hasPermission(ctx.permissions, p))) {
      throw new Error("Forbidden: you cannot add or remove a permission you do not have yourself");
    }
    // Only additions are checked, so a role that already holds one can still be saved.
    if (wanted.some((p) => !before.includes(p) && !roleMayHold(role.name, p))) {
      throw new Error("Forbidden: this permission cannot be given to this role");
    }
    await tx.update(schema.roles).set({ permissions: wanted, updatedAt: sql`now()` }).where(eq(schema.roles.id, input.id));
    await tx.insert(schema.auditLogs).values({
      tenantId: ctx.tenantId,
      actorType: ctx.actor.type,
      actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null,
      action: "staff_role.update",
      targetType: "roles",
      targetId: input.id,
      diff: { permissions: { before, after: wanted } },
    });
  });
  const updated = (await listStoreRoles(rt, ctx)).find((r) => r.id === input.id);
  if (!updated) throw new Error("Not Found: role not found");
  return updated;
}

export async function resetRolePermissions(rt: Runtime, ctx: TenantContext, input: { id: string }): Promise<StoreRoleRecord> {
  assertPermission(ctx, "staff.manage");
  const role = (await listStoreRoles(rt, ctx)).find((r) => r.id === input.id);
  if (!role) throw new Error("Not Found: role not found");
  const defaults = SYSTEM_STORE_ROLES[role.name as StoreRoleName];
  if (!defaults) throw new Error("Bad Request: this role has no default");
  return updateRolePermissions(rt, ctx, { id: input.id, permissions: [...defaults] });
}

/** Suspends or restores a member. A suspended member keeps their role but cannot open the store. */
export async function setMemberStatus(
  rt: Runtime,
  ctx: TenantContext,
  input: { id: string; status: "active" | "suspended" },
): Promise<{ ok: true }> {
  assertPermission(ctx, "staff.manage");
  if (input.status === "active") await assertStaffQuota(rt._db.db, ctx.tenantId);
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [target] = await tx
      .select({ userId: schema.memberships.userId, status: schema.memberships.status, roleName: schema.roles.name })
      .from(schema.memberships)
      .innerJoin(schema.roles, and(eq(schema.roles.id, schema.memberships.roleId), eq(schema.roles.tenantId, schema.memberships.tenantId)))
      .where(eq(schema.memberships.id, input.id))
      .limit(1);
    if (!target) throw new Error("Not Found: member not found");
    // "invited" is an owner who has not accepted yet: only the invitation can activate them.
    if (target.status !== "active" && target.status !== "suspended") throw new Error("Conflict: this person has not joined yet");
    if (!canManageRole(ctx, target.roleName)) throw new Error("Forbidden: you cannot change this member");
    if (ctx.actor.type === "staff" && ctx.actor.userId === target.userId) throw new Error("Conflict: you cannot suspend yourself");
    if (input.status === "suspended" && target.roleName === "store_owner" && (await activeOwnerCount(tx)) <= 1) {
      throw new Error("Conflict: a store must keep at least one owner");
    }
    await tx.update(schema.memberships).set({ status: input.status, updatedAt: sql`now()` }).where(eq(schema.memberships.id, input.id));
    await auditAccess(tx, ctx, "staff_membership.status_change", input.id, { status: { before: target.status, after: input.status } });
  });
  return { ok: true };
}

async function activeOwnerCount(tx: Tx): Promise<number> {
  const rows = await tx
    .select({ id: schema.memberships.id })
    .from(schema.memberships)
    .innerJoin(
      schema.roles,
      and(eq(schema.roles.id, schema.memberships.roleId), eq(schema.roles.tenantId, schema.memberships.tenantId)),
    )
    // Locked, so two owners demoting or removing each other at the same moment cannot both see "two owners" (audit A2-04).
    .where(and(eq(schema.roles.name, "store_owner"), eq(schema.memberships.status, "active")))
    .for("update", { of: schema.memberships });
  return rows.length;
}

/** Access changes are audited (AGENTS.md rule 6): who changed whose role or invitation, never a token or email. */
async function auditAccess(
  tx: Tx,
  ctx: TenantContext,
  action: string,
  targetId: string,
  diff: Record<string, { before: unknown; after: unknown }>,
): Promise<void> {
  await tx.insert(schema.auditLogs).values({
    tenantId: ctx.tenantId,
    actorType: ctx.actor.type === "staff" ? "staff" : ctx.actor.type,
    actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null,
    action,
    targetType: "memberships",
    targetId,
    diff,
  });
}

export async function setMemberRole(
  rt: Runtime,
  ctx: TenantContext,
  input: { id: string; roleId: string },
): Promise<MembershipRecord> {
  assertPermission(ctx, "staff.manage");
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [target] = await tx
      .select({ id: schema.memberships.id, roleName: schema.roles.name })
      .from(schema.memberships)
      .innerJoin(
        schema.roles,
        and(eq(schema.roles.id, schema.memberships.roleId), eq(schema.roles.tenantId, schema.memberships.tenantId)),
      )
      .where(eq(schema.memberships.id, input.id))
      .limit(1);
    if (!target) throw new Error("Not Found: member not found");
    const [newRole] = await tx.select({ name: schema.roles.name }).from(schema.roles).where(eq(schema.roles.id, input.roleId)).limit(1);
    if (!newRole) throw new Error("Bad Request: role not found");
    if (!canManageRole(ctx, newRole.name) || !canManageRole(ctx, target.roleName)) {
      throw new Error("Forbidden: only store owners can assign or modify owner and admin roles");
    }
    if (target.roleName === "store_owner" && newRole.name !== "store_owner" && (await activeOwnerCount(tx)) <= 1) {
      throw new Error("Conflict: a store must keep at least one owner");
    }
    await tx
      .update(schema.memberships)
      .set({ roleId: input.roleId, updatedAt: sql`now()` })
      .where(eq(schema.memberships.id, input.id));
    await auditAccess(tx, ctx, "staff_membership.role_change", input.id, { role: { before: target.roleName, after: newRole.name } });
  });
  const all = await listMemberships(rt, ctx);
  const updated = all.find((m) => m.id === input.id);
  if (!updated) throw new Error("Not Found: member not found");
  return updated;
}

export async function removeMember(rt: Runtime, ctx: TenantContext, input: { id: string }): Promise<{ ok: true }> {
  assertPermission(ctx, "staff.manage");
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [target] = await tx
      .select({ id: schema.memberships.id, userId: schema.memberships.userId, roleName: schema.roles.name })
      .from(schema.memberships)
      .innerJoin(
        schema.roles,
        and(eq(schema.roles.id, schema.memberships.roleId), eq(schema.roles.tenantId, schema.memberships.tenantId)),
      )
      .where(eq(schema.memberships.id, input.id))
      .limit(1);
    if (!target) throw new Error("Not Found: member not found");
    if (!canManageRole(ctx, target.roleName)) {
      throw new Error("Forbidden: only store owners can remove owner or admin members");
    }
    if (ctx.actor.type === "staff" && ctx.actor.userId === target.userId) {
      throw new Error("Conflict: you cannot remove yourself from the store");
    }
    if (target.roleName === "store_owner" && (await activeOwnerCount(tx)) <= 1) {
      throw new Error("Conflict: a store must keep at least one owner");
    }
    await tx.delete(schema.memberships).where(eq(schema.memberships.id, input.id));
    await auditAccess(tx, ctx, "staff_membership.remove", input.id, { role: { before: target.roleName, after: null } });
  });
  return { ok: true };
}

/** Creates (or replaces) a pending invitation. The raw token is returned once; only its hash is stored. */
export async function inviteStaff(
  rt: Runtime,
  ctx: TenantContext,
  input: { email: string; roleId: string },
): Promise<StaffInvitationRecord> {
  assertPermission(ctx, "staff.manage");
  const email = input.email.trim().toLowerCase();
  // Pending invitations hold a seat too. Re-inviting the same address replaces its invitation, so it is not counted twice.
  await assertStaffQuota(rt._db.db, ctx.tenantId, { includePendingExcept: email });
  const created = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [role] = await tx.select({ id: schema.roles.id, name: schema.roles.name }).from(schema.roles).where(eq(schema.roles.id, input.roleId)).limit(1);
    if (!role) throw new Error("Bad Request: role not found");
    if (!canManageRole(ctx, role.name)) {
      throw new Error(role.name === "store_finance" ? "Forbidden: only store owners and admins can invite finance members" : "Forbidden: only store owners can invite owner or admin members");
    }

    const [alreadyMember] = await tx
      .select({ id: schema.memberships.id })
      .from(schema.memberships)
      .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
      .where(eq(schema.users.email, email))
      .limit(1);
    if (alreadyMember) throw new Error("Conflict: this person is already a member of the store");

    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
    const [row] = await tx
      .insert(schema.staffInvitations)
      .values({ tenantId: ctx.tenantId, email, roleId: input.roleId, tokenHash: hashToken(token), expiresAt })
      .onConflictDoUpdate({
        target: [schema.staffInvitations.tenantId, schema.staffInvitations.email],
        set: { roleId: input.roleId, tokenHash: hashToken(token), expiresAt, acceptedAt: null, updatedAt: sql`now()` },
      })
      .returning();
    if (!row) throw new Error("Failed to create staff invitation");
    await auditAccess(tx, ctx, "staff_invitation.create", row.id, { role: { before: null, after: role.name } });
    return { id: row.id, email: row.email, roleId: row.roleId, expiresAt: row.expiresAt.toISOString(), token, acceptedAt: null };
  });
  // Queued after commit, so the worker never looks for a row that is not there yet. A failure here must not lose the
  // invitation: the copyable link is still returned and the screen says the email was not sent.
  const emailQueued = await queueStaffInviteEmail(rt, { tenantId: ctx.tenantId, invitationId: created.id, token: created.token });
  return { ...created, emailQueued };
}

export async function listInvitations(rt: Runtime, ctx: TenantContext): Promise<StaffInvitationRecord[]> {
  assertPermission(ctx, "staff.manage");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const rows = await tx
      .select()
      .from(schema.staffInvitations)
      .where(and(isNull(schema.staffInvitations.acceptedAt), gt(schema.staffInvitations.expiresAt, new Date())));
    return rows.map((r) => ({
      id: r.id,
      email: r.email,
      roleId: r.roleId,
      expiresAt: r.expiresAt.toISOString(),
      acceptedAt: null,
    }));
  });
}

export async function revokeInvitation(rt: Runtime, ctx: TenantContext, input: { id: string }): Promise<{ ok: true }> {
  assertPermission(ctx, "staff.manage");
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const removed = await tx.delete(schema.staffInvitations).where(eq(schema.staffInvitations.id, input.id)).returning({ id: schema.staffInvitations.id });
    if (removed.length > 0) await auditAccess(tx, ctx, "staff_invitation.revoke", input.id, { invitation: { before: "pending", after: "revoked" } });
  });
  return { ok: true };
}

/**
 * Accepts an invitation (public endpoint). The invite link carries the store id and the raw token;
 * only the token's hash is stored. New people choose a name and password here; existing accounts just gain
 * the membership.
 */
export async function acceptInvitation(
  rt: Runtime,
  input: { storeId: string; token: string; name?: string | undefined; password?: string | undefined },
): Promise<{ ok: true; email: string }> {
  const db = rt._db.db;
  const invalid = () => new Error("Bad Request: this invitation link is invalid or has expired");
  // The plan may have filled up, or shrunk, since the invitation was sent.
  await assertStaffQuota(db, input.storeId);
  return withTenant(db, input.storeId, async (tx) => {
    const [inv] = await tx
      .select()
      .from(schema.staffInvitations)
      .where(
        and(
          eq(schema.staffInvitations.tokenHash, hashToken(input.token)),
          isNull(schema.staffInvitations.acceptedAt),
          gt(schema.staffInvitations.expiresAt, new Date()),
        ),
      )
      .limit(1);
    if (!inv) throw invalid();

    const email = inv.email.toLowerCase();
    const [existing] = await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)).limit(1);
    let userId: string;
    if (existing) {
      userId = existing.id;
    } else {
      if (!input.password || input.password.length < 10) {
        throw new Error("Bad Request: choose a password of at least 10 characters");
      }
      const [user] = await tx
        .insert(schema.users)
        .values({ email, name: input.name?.trim() || email, emailVerified: true })
        .returning({ id: schema.users.id });
      if (!user) throw new Error("Failed to create user");
      userId = user.id;
      await tx.insert(schema.accounts).values({
        id: randomUUID(),
        userId,
        accountId: userId,
        providerId: "credential",
        password: await hashPassword(input.password),
      });
    }

    await tx
      .insert(schema.memberships)
      .values({ tenantId: input.storeId, userId, roleId: inv.roleId, status: "active", invitedBy: null })
      .onConflictDoUpdate({
        target: [schema.memberships.tenantId, schema.memberships.userId],
        set: { roleId: inv.roleId, status: "active", updatedAt: sql`now()` },
      });
    await tx
      .update(schema.staffInvitations)
      .set({ acceptedAt: new Date(), updatedAt: sql`now()` })
      .where(eq(schema.staffInvitations.id, inv.id));

    // The moment a person gains access is audited too (AGENTS.md rule 6, audit A2-03): who, into which role, never the token.
    const [grantedRole] = await tx.select({ name: schema.roles.name }).from(schema.roles).where(eq(schema.roles.id, inv.roleId)).limit(1);
    await tx.insert(schema.auditLogs).values({
      tenantId: input.storeId,
      actorType: "staff",
      actorId: userId,
      action: "staff_invitation.accept",
      targetType: "memberships",
      targetId: inv.id,
      diff: { role: { before: null, after: grantedRole?.name ?? null } },
    });

    return { ok: true as const, email };
  });
}
