/**
 * Super Admin controls for one store (docs/SUPERADMIN-IMPROVEMENT-PLAN.md 6.2 and B13): its own limits and feature switches, its
 * domains, and staff notes. The limits and switches were always read by the store (resolveEffectiveQuota, isFeatureEnabled);
 * this is how staff see and set them. Every change writes its audit row in the same transaction.
 */
import { and, desc, eq, sql } from "drizzle-orm";
import type { StoreControls } from "@bs/contracts";
import { schema, withTenant } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { assertPlatformStaff, assertRoleAtLeast, writePlatformAudit, type AuditMeta } from "../platform-services.ts";
import { assertStoreTenants } from "./platform-site.ts";
import { checkSubdomainAvailability } from "../saas/subdomains.ts";
import { getTenantUsageReport } from "../system/quotas.ts";
import { setPrimaryDomainInternal, verifyCustomDomain, type RoutingDeps } from "../domains/service.ts";
import type { CustomDomainProvider } from "../domains/provider.ts";

async function assertAdmin(rt: Runtime, staffUserId: string, tenantId: string, action: string): Promise<void> {
  assertRoleAtLeast((await assertPlatformStaff(rt, staffUserId)).role, "platform_admin", action);
  await assertStoreTenants(rt._db.db, [tenantId]);
}

export async function getStoreControls(rt: Runtime, staffUserId: string, tenantId: string): Promise<StoreControls> {
  await assertPlatformStaff(rt, staffUserId);
  await assertStoreTenants(rt._db.db, [tenantId]);
  const db = rt._db.db;
  const [usage, overrides, definitions, flags, flagOverrides, apps] = await Promise.all([
    getTenantUsageReport(db, tenantId),
    db.select().from(schema.tenantQuotaOverrides).where(eq(schema.tenantQuotaOverrides.tenantId, tenantId)),
    db.select().from(schema.quotaDefinitions).orderBy(schema.quotaDefinitions.key),
    db.select().from(schema.featureFlags).orderBy(schema.featureFlags.key),
    withTenant(db, tenantId, (tx) => tx.select().from(schema.tenantFeatureOverrides).where(eq(schema.tenantFeatureOverrides.tenantId, tenantId))),
    withTenant(db, tenantId, (tx) =>
      tx
        .select({ key: schema.tenantApps.appKey, status: schema.tenantApps.status, suspended: schema.tenantApps.platformSuspended, name: schema.platformApps.name, category: schema.platformApps.category })
        .from(schema.tenantApps)
        .innerJoin(schema.platformApps, eq(schema.platformApps.key, schema.tenantApps.appKey))
        .where(eq(schema.tenantApps.tenantId, tenantId))
        .orderBy(schema.platformApps.sort),
    ),
  ]);
  const overrideOf = new Map(overrides.map((o) => [o.quotaKey, o]));
  const flagOf = new Map(flagOverrides.map((o) => [o.key, o]));
  return {
    tier: usage.tier,
    limits: usage.items.map((i) => {
      const o = overrideOf.get(i.quotaKey);
      return {
        key: i.quotaKey,
        label: i.description,
        unit: i.unit,
        used: i.current,
        limit: i.limit,
        /** Per-file limits have no running total. */
        counted: !["media_image_mb", "media_video_mb", "media_document_mb"].includes(i.quotaKey) && i.quotaKey !== "emails_month",
        override: o ? { value: o.value, reason: o.reason, expiresAt: o.expiresAt?.toISOString() ?? null, expired: Boolean(o.expiresAt && o.expiresAt.getTime() <= Date.now()) } : null,
        editable: definitions.some((d) => d.key === i.quotaKey),
      };
    }),
    features: flags
      .filter((f) => !f.retiredAt)
      .map((f) => {
        const o = flagOf.get(f.key);
        return { key: f.key, description: f.description, platformOn: f.defaultOn, stopped: f.killSwitch, override: o ? { enabled: o.enabled, reason: o.reason } : null, on: !f.killSwitch && (o?.enabled ?? f.defaultOn) };
      }),
    apps: apps.map((a) => ({ key: a.key, name: a.name, category: a.category, status: a.status, suspended: a.suspended })),
  };
}

export async function setStoreLimit(
  rt: Runtime,
  staffUserId: string,
  input: { tenantId: string; key: string; value: number | null; reason?: string | undefined; expiresAt?: string | null | undefined },
  meta?: AuditMeta,
): Promise<{ ok: true }> {
  await assertAdmin(rt, staffUserId, input.tenantId, "changing a store's limit");
  const reason = input.reason?.trim() || null;
  const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
  if (input.value !== null) {
    if (!Number.isInteger(input.value) || input.value < 0 || input.value > 2_000_000_000) throw new Error("Bad Request: the limit must be a whole number, zero or more");
    if (!reason) throw new Error("Bad Request: say why this store gets its own limit");
    if (expiresAt && (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= Date.now())) throw new Error("Bad Request: the end date must be in the future");
  }
  return rt._db.db.transaction(async (tx) => {
    const [def] = await tx.select({ key: schema.quotaDefinitions.key }).from(schema.quotaDefinitions).where(eq(schema.quotaDefinitions.key, input.key)).limit(1);
    if (!def) throw new Error("Not Found: unknown limit");
    const mine = and(eq(schema.tenantQuotaOverrides.tenantId, input.tenantId), eq(schema.tenantQuotaOverrides.quotaKey, input.key));
    const [before] = await tx.select().from(schema.tenantQuotaOverrides).where(mine).for("update").limit(1);
    if (input.value === null) {
      if (!before) return { ok: true as const };
      await tx.delete(schema.tenantQuotaOverrides).where(mine);
    } else {
      const values = { value: input.value, reason, expiresAt, setBy: staffUserId };
      await tx
        .insert(schema.tenantQuotaOverrides)
        .values({ tenantId: input.tenantId, quotaKey: input.key, ...values })
        .onConflictDoUpdate({ target: [schema.tenantQuotaOverrides.tenantId, schema.tenantQuotaOverrides.quotaKey], set: { ...values, updatedAt: sql`now()` } });
    }
    await writePlatformAudit(tx, staffUserId, input.value === null ? "tenant.limit_cleared" : "tenant.limit_set", "tenant", input.tenantId, input.tenantId, {
      limit: input.key,
      from: before?.value ?? null,
      to: input.value,
      reason,
      expiresAt: expiresAt?.toISOString() ?? null,
    }, meta);
    return { ok: true as const };
  });
}

/** `enabled: null` removes the store's own setting, so it follows the platform again. */
export async function setStoreFeature(
  rt: Runtime,
  staffUserId: string,
  input: { tenantId: string; key: string; enabled: boolean | null; reason?: string | undefined },
  meta?: AuditMeta,
): Promise<{ ok: true }> {
  await assertAdmin(rt, staffUserId, input.tenantId, "changing a store's feature");
  const reason = input.reason?.trim() || null;
  if (input.enabled !== null && !reason) throw new Error("Bad Request: say why this store gets its own setting");
  // tenant_feature_overrides is a tenant table: the write runs with the store's own context.
  return withTenant(rt._db.db, input.tenantId, async (tx) => {
    const [flag] = await tx.select().from(schema.featureFlags).where(eq(schema.featureFlags.key, input.key)).limit(1);
    if (!flag) throw new Error("Not Found: unknown feature");
    if (flag.retiredAt) throw new Error("Conflict: this feature is permanent and always on");
    const mine = and(eq(schema.tenantFeatureOverrides.tenantId, input.tenantId), eq(schema.tenantFeatureOverrides.key, input.key));
    const [before] = await tx.select().from(schema.tenantFeatureOverrides).where(mine).for("update").limit(1);
    if (input.enabled === null) {
      if (!before) return { ok: true as const };
      await tx.delete(schema.tenantFeatureOverrides).where(mine);
    } else {
      const values = { enabled: input.enabled, reason, setBy: staffUserId };
      await tx
        .insert(schema.tenantFeatureOverrides)
        .values({ tenantId: input.tenantId, key: input.key, ...values })
        .onConflictDoUpdate({ target: [schema.tenantFeatureOverrides.tenantId, schema.tenantFeatureOverrides.key], set: { ...values, updatedAt: sql`now()` } });
    }
    await writePlatformAudit(tx, staffUserId, input.enabled === null ? "tenant.feature_cleared" : "tenant.feature_set", "tenant", input.tenantId, input.tenantId, {
      feature: input.key,
      from: before?.enabled ?? null,
      to: input.enabled,
      reason,
    }, meta);
    return { ok: true as const };
  });
}

/** Asks the provider and the domain's own DNS again now, as the merchant's "Check status" does. */
export async function recheckStoreDomain(
  rt: Runtime,
  staffUserId: string,
  input: { tenantId: string; domainId: string },
  meta?: AuditMeta,
  deps: { provider?: CustomDomainProvider; routing?: RoutingDeps } = {},
): Promise<{ status: string; sslStatus: string | null; routingStatus: string | null; changed: boolean }> {
  await assertAdmin(rt, staffUserId, input.tenantId, "rechecking a domain");
  const db = rt._db.db;
  const [before] = await db.select({ status: schema.domains.status, hostname: schema.domains.hostname }).from(schema.domains).where(and(eq(schema.domains.id, input.domainId), eq(schema.domains.tenantId, input.tenantId))).limit(1);
  if (!before) throw new Error("Not Found: domain not found");
  // The check calls the domain provider, so it cannot share a transaction. The request is recorded first: no audit row, no check.
  await db.transaction((tx) =>
    writePlatformAudit(tx, staffUserId, "domain.recheck", "domain", input.domainId, input.tenantId, { hostname: before.hostname, statusBefore: before.status }, meta),
  );
  const after = await verifyCustomDomain(rt, input.tenantId, input.domainId, deps.provider, deps.routing);
  return { status: after.status, sslStatus: after.sslStatus, routingStatus: after.routingStatus, changed: after.status !== before.status };
}

export async function setStorePrimaryDomain(rt: Runtime, staffUserId: string, input: { tenantId: string; domainId: string }, meta?: AuditMeta): Promise<{ ok: true; hostname: string }> {
  await assertAdmin(rt, staffUserId, input.tenantId, "changing a store's main address");
  const [previous] = await rt._db.db.select({ hostname: schema.domains.hostname }).from(schema.domains).where(and(eq(schema.domains.tenantId, input.tenantId), eq(schema.domains.isPrimary, true))).limit(1);
  const res = await setPrimaryDomainInternal(rt, input.tenantId, input.domainId, undefined, (tx, domain) =>
    writePlatformAudit(tx, staffUserId, "domain.set_primary", "domain", domain.id, input.tenantId, { from: previous?.hostname ?? null, to: domain.hostname }, meta),
  );
  return { ok: true, hostname: res.primaryHostname };
}

/** Edits, pins or unpins a staff note. The text itself stays out of the audit row, as when a note is added. */
export async function updateStoreNote(
  rt: Runtime,
  staffUserId: string,
  input: { tenantId: string; noteId: string; body?: string | undefined; pinned?: boolean | undefined },
  meta?: AuditMeta,
): Promise<{ ok: true }> {
  await assertPlatformStaff(rt, staffUserId);
  const body = input.body?.trim();
  if (input.body !== undefined && !body) throw new Error("Bad Request: a note cannot be empty");
  return rt._db.db.transaction(async (tx) => {
    const mine = and(eq(schema.tenantNotes.id, input.noteId), eq(schema.tenantNotes.tenantId, input.tenantId));
    const [before] = await tx.select().from(schema.tenantNotes).where(mine).orderBy(desc(schema.tenantNotes.createdAt)).for("update").limit(1);
    if (!before) throw new Error("Not Found: note not found");
    await tx
      .update(schema.tenantNotes)
      .set({ ...(body ? { body } : {}), ...(input.pinned !== undefined ? { pinnedAt: input.pinned ? new Date() : null } : {}), updatedAt: sql`now()` })
      .where(mine);
    await writePlatformAudit(tx, staffUserId, "tenant.update_note", "tenant_note", input.noteId, input.tenantId, {
      edited: Boolean(body && body !== before.body),
      pinned: { from: Boolean(before.pinnedAt), to: input.pinned ?? Boolean(before.pinnedAt) },
    }, meta);
    return { ok: true as const };
  });
}

/** Whether a store address is free, for the Create store form. The create call checks again. */
export async function checkStoreAddress(rt: Runtime, staffUserId: string, slug: string): Promise<{ available: boolean; reason: string | null }> {
  await assertPlatformStaff(rt, staffUserId);
  const res = await checkSubdomainAvailability(rt._db.db, slug);
  return { available: res.available, reason: res.reason ?? null };
}
