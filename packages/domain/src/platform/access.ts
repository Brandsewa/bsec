/**
 * Auth management for platform staff (ADR-066, docs/AUTH-MANAGEMENT-PLAN.md): people, their sessions, AI agent
 * connections and the security trail, across stores. Runs on app_platform only. Admin and above; acting on another
 * platform staff member needs the owner; nobody acts on themself. Every change writes platform_audit_logs.
 * Shopper accounts are deliberately absent: they belong to each store.
 */
import { and, asc, desc, eq, gt, inArray, isNotNull, sql, type SQL } from "drizzle-orm";
import { schema, type Db } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { assertPlatformStaff, assertRoleAtLeast, writePlatformAudit, type AuditMeta, type PlatformRole } from "../platform-services.ts";
import { recordSecurityEvent } from "../account/security.ts";
import { deviceLabel, displayIp } from "../account/device.ts";
import { removeAllPushSubscriptions } from "../notifications/push.ts";
import { MAX_LOGIN_FAILURES_PER_EMAIL } from "../system/login-limit.ts";

export const ACCESS_PAGE_SIZE = 25;

const pageWindow = (page: number | undefined, size: number | undefined) => {
  const limit = Math.min(Math.max(size ?? ACCESS_PAGE_SIZE, 1), 100);
  return { limit, offset: Math.max(0, page ?? 0) * limit };
};

export type AccessPeopleFilter = "all" | "platform" | "store" | "suspended";

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);

async function assertAdmin(rt: Runtime, actorId: string, action: string): Promise<PlatformRole> {
  const staff = await assertPlatformStaff(rt, actorId);
  assertRoleAtLeast(staff.role, "platform_admin", action);
  return staff.role;
}

/** The target of a change: it must exist, must not be the actor, and platform staff are the owner's to manage. */
async function assertCanActOn(rt: Runtime, actorId: string, targetId: string, action: string) {
  const role = await assertAdmin(rt, actorId, action);
  if (actorId === targetId) throw new Error("Bad Request: use your own account page for yourself");
  const [target] = await rt._db.db
    .select({ id: schema.users.id, email: schema.users.email, suspendedAt: schema.users.suspendedAt, staffRole: schema.platformStaff.role })
    .from(schema.users)
    .leftJoin(schema.platformStaff, eq(schema.platformStaff.userId, schema.users.id))
    .where(eq(schema.users.id, targetId))
    .limit(1);
  if (!target) throw new Error("Not Found: that person does not exist");
  if (target.staffRole) assertRoleAtLeast(role, "platform_owner", `${action} for platform staff`);
  return target;
}

export interface AccessOverview {
  people: number;
  suspended: number;
  liveSessions: number;
  activeAgents: number;
  /** Accounts that cannot sign in right now because of failed attempts. */
  lockedOut: number;
}

export async function getAccessOverview(rt: Runtime, actorId: string): Promise<AccessOverview> {
  await assertAdmin(rt, actorId, "viewing access");
  const res = await rt._db.db.execute<Record<keyof AccessOverview, number>>(sql`
    SELECT (SELECT count(*) FROM users)::int AS "people",
           (SELECT count(*) FROM users WHERE suspended_at IS NOT NULL)::int AS "suspended",
           (SELECT count(*) FROM sessions WHERE expires_at > now())::int AS "liveSessions",
           (SELECT count(*) FROM agent_connections WHERE status <> 'revoked')::int AS "activeAgents",
           (SELECT count(*) FROM rate_limit_counters WHERE key LIKE 'login:fail:email:%' AND expires_at > now() AND count >= ${MAX_LOGIN_FAILURES_PER_EMAIL})::int AS "lockedOut"
  `);
  const [row] = res.rows;
  if (!row) throw new Error("Could not count accounts");
  return row;
}

export interface AccessPerson {
  id: string;
  email: string;
  name: string;
  platformRole: string | null;
  stores: number;
  authenticator: boolean;
  liveSessions: number;
  lastLoginAt: string | null;
  suspended: boolean;
}

export async function listAccessPeople(
  rt: Runtime,
  actorId: string,
  input: { query?: string | undefined; filter?: AccessPeopleFilter | undefined; page?: number | undefined; pageSize?: number | undefined },
): Promise<{ rows: AccessPerson[]; total: number }> {
  await assertAdmin(rt, actorId, "viewing access");
  const where: SQL[] = [];
  const q = input.query?.trim();
  if (q) {
    const like = `%${escapeLike(q)}%`;
    where.push(sql`(u.email ILIKE ${like} OR u.name ILIKE ${like})`);
  }
  if (input.filter === "platform") where.push(sql`ps.user_id IS NOT NULL`);
  if (input.filter === "store") where.push(sql`EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id)`);
  if (input.filter === "suspended") where.push(sql`u.suspended_at IS NOT NULL`);
  const clause = where.length ? sql`WHERE ${sql.join(where, sql` AND `)}` : sql``;
  const { limit, offset } = pageWindow(input.page, input.pageSize);
  const res = await rt._db.db.execute<{
    id: string; email: string; name: string; platform_role: string | null; stores: number; authenticator: boolean;
    live_sessions: number; last_login_at: string | null; suspended: boolean; total: number;
  }>(sql`
    SELECT u.id, u.email, u.name, ps.role AS platform_role,
           (SELECT count(*) FROM memberships m WHERE m.user_id = u.id)::int AS stores,
           (coalesce(u.two_factor_enabled, false) OR coalesce(u.store_two_factor_enabled, false)) AS authenticator,
           (SELECT count(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > now())::int AS live_sessions,
           (SELECT max(s.created_at) FROM sessions s WHERE s.user_id = u.id) AS last_login_at,
           (u.suspended_at IS NOT NULL) AS suspended,
           count(*) OVER ()::int AS total
      FROM users u
      LEFT JOIN platform_staff ps ON ps.user_id = u.id
      ${clause}
     ORDER BY u.created_at DESC, u.id DESC
     LIMIT ${limit} OFFSET ${offset}
  `);
  return {
    total: res.rows[0]?.total ?? 0,
    rows: res.rows.map((r) => ({
      id: r.id,
      email: r.email,
      name: r.name,
      platformRole: r.platform_role,
      stores: r.stores,
      authenticator: r.authenticator,
      liveSessions: r.live_sessions,
      lastLoginAt: iso(r.last_login_at),
      suspended: r.suspended,
    })),
  };
}

export interface AccessSecurityEvent {
  id: string;
  userId: string;
  email: string;
  type: string;
  ip: string | null;
  device: string;
  at: string;
}

export interface AccessAgent {
  id: string;
  storeId: string;
  storeName: string;
  userId: string;
  userEmail: string;
  app: string;
  protocol: string;
  status: string;
  createdAt: string;
  lastUsedAt: string | null;
  calls24h: number;
  refused24h: number;
}

export interface AccessPersonDetail {
  id: string;
  email: string;
  name: string;
  platformRole: string | null;
  createdAt: string;
  suspendedAt: string | null;
  suspendedReason: string | null;
  storeAuthenticator: boolean;
  platformAuthenticator: boolean;
  stores: { id: string; name: string; role: string; status: string }[];
  sessions: { id: string; device: string; ip: string | null; signedInAt: string; lastActiveAt: string }[];
  agents: AccessAgent[];
  events: AccessSecurityEvent[];
}

export async function getAccessPerson(rt: Runtime, actorId: string, userId: string): Promise<AccessPersonDetail> {
  await assertAdmin(rt, actorId, "viewing access");
  const db = rt._db.db;
  const [u] = await db
    .select({
      id: schema.users.id,
      email: schema.users.email,
      name: schema.users.name,
      createdAt: schema.users.createdAt,
      suspendedAt: schema.users.suspendedAt,
      suspendedReason: schema.users.suspendedReason,
      storeTwoFactor: schema.users.storeTwoFactorEnabled,
      platformTwoFactor: schema.users.twoFactorEnabled,
      platformRole: schema.platformStaff.role,
    })
    .from(schema.users)
    .leftJoin(schema.platformStaff, eq(schema.platformStaff.userId, schema.users.id))
    .where(eq(schema.users.id, userId))
    .limit(1);
  if (!u) throw new Error("Not Found: that person does not exist");

  const stores = await db
    .select({ id: schema.tenants.id, name: schema.tenants.name, role: schema.roles.name, status: schema.memberships.status })
    .from(schema.memberships)
    .innerJoin(schema.tenants, eq(schema.tenants.id, schema.memberships.tenantId))
    .innerJoin(schema.roles, and(eq(schema.roles.tenantId, schema.memberships.tenantId), eq(schema.roles.id, schema.memberships.roleId)))
    .where(eq(schema.memberships.userId, userId))
    .orderBy(asc(schema.tenants.name));
  const sessions = await db
    .select()
    .from(schema.sessions)
    .where(and(eq(schema.sessions.userId, userId), gt(schema.sessions.expiresAt, new Date())))
    .orderBy(desc(schema.sessions.updatedAt))
    .limit(50);

  return {
    id: u.id,
    email: String(u.email),
    name: u.name,
    platformRole: u.platformRole,
    createdAt: u.createdAt.toISOString(),
    suspendedAt: iso(u.suspendedAt),
    suspendedReason: u.suspendedReason,
    storeAuthenticator: u.storeTwoFactor ?? false,
    platformAuthenticator: u.platformTwoFactor ?? false,
    stores,
    sessions: sessions.map((s) => ({ id: s.id, device: deviceLabel(s.userAgent), ip: displayIp(s.ipAddress), signedInAt: s.createdAt.toISOString(), lastActiveAt: s.updatedAt.toISOString() })),
    agents: (await queryAgents(db, sql`c.user_id = ${userId}`, 0)).rows,
    events: (await queryEvents(db, sql`e.user_id = ${userId}`, 0)).rows,
  };
}

async function queryAgents(db: Db, condition: SQL | undefined, page: number, size?: number): Promise<{ rows: AccessAgent[]; total: number }> {
  const { limit, offset } = pageWindow(page, size);
  const res = await db.execute<{
    id: string; tenant_id: string; store_name: string; user_id: string; email: string; client_name: string; protocol: string;
    status: string; created_at: string; last_used_at: string | null; calls: number; refused: number; total: number;
  }>(sql`
    SELECT c.id, c.tenant_id, t.name AS store_name, c.user_id, u.email, c.client_name, c.protocol, c.status, c.created_at, c.last_used_at,
           (SELECT count(*) FROM agent_call_log l WHERE l.tenant_id = c.tenant_id AND l.connection_id = c.id AND l.created_at > now() - interval '24 hours')::int AS calls,
           (SELECT count(*) FROM agent_call_log l WHERE l.tenant_id = c.tenant_id AND l.connection_id = c.id AND l.created_at > now() - interval '24 hours' AND l.status IN ('denied', 'rate_limited'))::int AS refused,
           count(*) OVER ()::int AS total
      FROM agent_connections c
      JOIN tenants t ON t.id = c.tenant_id
      JOIN users u ON u.id = c.user_id
      ${condition ? sql`WHERE ${condition}` : sql``}
     ORDER BY (c.status = 'revoked'), coalesce(c.last_used_at, c.created_at) DESC, c.id DESC
     LIMIT ${limit} OFFSET ${offset}
  `);
  return {
    total: res.rows[0]?.total ?? 0,
    rows: res.rows.map((r) => ({
      id: r.id,
      storeId: r.tenant_id,
      storeName: r.store_name,
      userId: r.user_id,
      userEmail: r.email,
      app: r.client_name,
      protocol: r.protocol,
      status: r.status,
      createdAt: new Date(r.created_at).toISOString(),
      lastUsedAt: iso(r.last_used_at),
      calls24h: r.calls,
      refused24h: r.refused,
    })),
  };
}

export async function listAccessAgents(rt: Runtime, actorId: string, input: { page?: number | undefined; pageSize?: number | undefined }): Promise<{ rows: AccessAgent[]; total: number }> {
  await assertAdmin(rt, actorId, "viewing AI agents");
  return queryAgents(rt._db.db, undefined, input.page ?? 0, input.pageSize);
}

async function queryEvents(db: Db, condition: SQL | undefined, page: number, size?: number): Promise<{ rows: AccessSecurityEvent[]; total: number }> {
  const { limit, offset } = pageWindow(page, size);
  const res = await db.execute<{ id: string; user_id: string; email: string; type: string; ip: string | null; user_agent: string | null; created_at: string; total: number }>(sql`
    SELECT e.id, e.user_id, u.email, e.type, e.ip, e.user_agent, e.created_at, count(*) OVER ()::int AS total
      FROM security_events e
      JOIN users u ON u.id = e.user_id
      ${condition ? sql`WHERE ${condition}` : sql``}
     ORDER BY e.created_at DESC, e.id DESC
     LIMIT ${limit} OFFSET ${offset}
  `);
  return {
    total: res.rows[0]?.total ?? 0,
    rows: res.rows.map((r) => ({ id: r.id, userId: r.user_id, email: r.email, type: r.type, ip: displayIp(r.ip), device: deviceLabel(r.user_agent), at: new Date(r.created_at).toISOString() })),
  };
}

export async function listAccessEvents(
  rt: Runtime,
  actorId: string,
  input: { type?: string | undefined; query?: string | undefined; page?: number | undefined; pageSize?: number | undefined },
): Promise<{ rows: AccessSecurityEvent[]; total: number }> {
  await assertAdmin(rt, actorId, "viewing security events");
  const where: SQL[] = [];
  if (input.type) where.push(sql`e.type = ${input.type}`);
  const q = input.query?.trim();
  if (q) where.push(sql`u.email ILIKE ${`%${escapeLike(q)}%`}`);
  return queryEvents(rt._db.db, where.length ? sql.join(where, sql` AND `) : undefined, input.page ?? 0, input.pageSize);
}

/** Ends every staff session of a person and their phone alerts (a signed-out phone must stop receiving them, ADR-063). */
async function endSessions(tx: Db, userId: string): Promise<number> {
  const gone = await tx.delete(schema.sessions).where(eq(schema.sessions.userId, userId)).returning({ id: schema.sessions.id });
  return gone.length;
}

/** Revokes the person's AI connections and every token and pending approval behind them. */
async function revokeAgents(tx: Db, where: SQL, actorId: string): Promise<number> {
  const revoked = await tx
    .update(schema.agentConnections)
    .set({ status: "revoked", revokedAt: new Date(), revokedBy: actorId })
    .where(and(where, sql`${schema.agentConnections.status} <> 'revoked'`))
    .returning({ id: schema.agentConnections.id });
  const ids = revoked.map((r) => r.id);
  if (ids.length) {
    await tx.update(schema.agentTokens).set({ revokedAt: new Date() }).where(and(inArray(schema.agentTokens.connectionId, ids), sql`${schema.agentTokens.revokedAt} IS NULL`));
  }
  return ids.length;
}

async function afterSignOut(rt: Runtime, userId: string, type: "other_sessions_revoked" | "account_suspended" | "mfa_disabled") {
  await removeAllPushSubscriptions(rt._db.db, userId);
  await recordSecurityEvent(rt._db.db, { userId, type, meta: { by: "platform_staff" } });
}

export async function signOutPerson(rt: Runtime, actorId: string, userId: string, meta?: AuditMeta): Promise<{ sessions: number }> {
  await assertCanActOn(rt, actorId, userId, "signing someone out");
  const sessions = await rt._db.db.transaction(async (tx) => {
    const n = await endSessions(tx, userId);
    await writePlatformAudit(tx, actorId, "access.sign_out", "user", userId, null, { sessions: n }, meta);
    return n;
  });
  await afterSignOut(rt, userId, "other_sessions_revoked");
  return { sessions };
}

export async function suspendPerson(rt: Runtime, actorId: string, input: { userId: string; reason: string }, meta?: AuditMeta): Promise<{ sessions: number; agents: number }> {
  const target = await assertCanActOn(rt, actorId, input.userId, "suspending an account");
  const reason = input.reason.trim().slice(0, 300);
  if (!reason) throw new Error("Bad Request: a reason is required");
  if (target.suspendedAt) throw new Error("Conflict: this account is already suspended");
  const counts = await rt._db.db.transaction(async (tx) => {
    await tx.update(schema.users).set({ suspendedAt: new Date(), suspendedReason: reason, updatedAt: new Date() }).where(eq(schema.users.id, input.userId));
    const sessions = await endSessions(tx, input.userId);
    const agents = await revokeAgents(tx, eq(schema.agentConnections.userId, input.userId), actorId);
    await writePlatformAudit(tx, actorId, "access.suspend", "user", input.userId, null, { reason, sessions, agents }, meta);
    return { sessions, agents };
  });
  await afterSignOut(rt, input.userId, "account_suspended");
  return counts;
}

export async function restorePerson(rt: Runtime, actorId: string, userId: string, meta?: AuditMeta): Promise<{ restored: true }> {
  await assertCanActOn(rt, actorId, userId, "restoring an account");
  await rt._db.db.transaction(async (tx) => {
    const done = await tx
      .update(schema.users)
      .set({ suspendedAt: null, suspendedReason: null, updatedAt: new Date() })
      .where(and(eq(schema.users.id, userId), isNotNull(schema.users.suspendedAt)))
      .returning({ id: schema.users.id });
    if (!done.length) throw new Error("Conflict: this account is not suspended");
    await writePlatformAudit(tx, actorId, "access.restore", "user", userId, null, {}, meta);
  });
  await recordSecurityEvent(rt._db.db, { userId, type: "account_restored", meta: { by: "platform_staff" } });
  return { restored: true };
}

/** For a lost authenticator. The person signs in with the password and sets it up again; their sessions end. */
export async function resetPersonAuthenticator(rt: Runtime, actorId: string, input: { userId: string; kind: "store" | "platform" }, meta?: AuditMeta): Promise<{ reset: true }> {
  await assertCanActOn(rt, actorId, input.userId, "resetting an authenticator");
  await rt._db.db.transaction(async (tx) => {
    if (input.kind === "platform") {
      await tx.delete(schema.twoFactors).where(eq(schema.twoFactors.userId, input.userId));
      await tx.update(schema.users).set({ twoFactorEnabled: false, updatedAt: new Date() }).where(eq(schema.users.id, input.userId));
      await tx.update(schema.platformStaff).set({ mfaVerifiedAt: null, updatedAt: new Date() }).where(eq(schema.platformStaff.userId, input.userId));
    } else {
      await tx.delete(schema.staffTwoFactors).where(eq(schema.staffTwoFactors.userId, input.userId));
      await tx.update(schema.users).set({ storeTwoFactorEnabled: false, updatedAt: new Date() }).where(eq(schema.users.id, input.userId));
    }
    await endSessions(tx, input.userId);
    await writePlatformAudit(tx, actorId, "access.reset_authenticator", "user", input.userId, null, { kind: input.kind }, meta);
  });
  await afterSignOut(rt, input.userId, "mfa_disabled");
  return { reset: true };
}

export async function revokeAgentConnection(rt: Runtime, actorId: string, connectionId: string, meta?: AuditMeta): Promise<{ revoked: true }> {
  await assertAdmin(rt, actorId, "disconnecting an AI app");
  await rt._db.db.transaction(async (tx) => {
    const [c] = await tx
      .select({ tenantId: schema.agentConnections.tenantId, app: schema.agentConnections.clientName })
      .from(schema.agentConnections)
      .where(eq(schema.agentConnections.id, connectionId))
      .limit(1);
    if (!c) throw new Error("Not Found: that connection does not exist");
    const n = await revokeAgents(tx, eq(schema.agentConnections.id, connectionId), actorId);
    if (!n) throw new Error("Conflict: this connection is already disconnected");
    await writePlatformAudit(tx, actorId, "access.revoke_agent", "agent_connection", connectionId, c.tenantId, { app: c.app }, meta);
  });
  return { revoked: true };
}
