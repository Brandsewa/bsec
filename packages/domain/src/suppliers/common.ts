/** Shared by the supplier services (ADR-078): the store's own key, its settings and its adapter. */
import { and, eq } from "drizzle-orm";
import { schema, withTenant, type Db } from "@bs/db";
import { decryptSecret } from "@bs/shipping";
import type { Runtime } from "../runtime.ts";
import type { TenantContext } from "../context.ts";
import { checkRateLimit } from "../system/rate-limit.ts";
import { readActiveApp } from "../apps/service.ts";
import { supplierSettingsSchema } from "../apps/registry.ts";
import { RoastifyClient } from "./roastify.ts";
import { SuplifulClient } from "./supliful.ts";
import { SupplierError, SUPPLIER_NAMES, type SupplierClient, type SupplierFetch, type SupplierId } from "./types.ts";

export const KEY_NAME = "api_key";

/** Tests pass a fake here; production leaves it unset. */
export interface SupplierDeps {
  fetchFn?: SupplierFetch | undefined;
}

export interface SupplierSettings {
  /** "manual": paid orders also wait for a person. */
  approval: "auto" | "manual";
  /** Supliful only: test orders are never charged or shipped. */
  mode: "test" | "live";
}

export async function readSupplierSettings(tx: Db, tenantId: string, provider: SupplierId): Promise<SupplierSettings> {
  const [row] = await tx
    .select({ settings: schema.tenantApps.settings })
    .from(schema.tenantApps)
    .where(and(eq(schema.tenantApps.tenantId, tenantId), eq(schema.tenantApps.appKey, provider)))
    .limit(1);
  const s = (row?.settings ?? {}) as Record<string, unknown>;
  // Anything unreadable falls back to the careful choice for money: test mode. Automatic sending stays the default.
  const parsed = supplierSettingsSchema.safeParse(s);
  return parsed.success ? parsed.data : { approval: "auto", mode: "test" };
}

export async function readKey(tx: Db, tenantId: string, provider: SupplierId): Promise<string | null> {
  const [row] = await tx
    .select({ ciphertext: schema.tenantSecrets.ciphertext, iv: schema.tenantSecrets.iv })
    .from(schema.tenantSecrets)
    .where(and(eq(schema.tenantSecrets.tenantId, tenantId), eq(schema.tenantSecrets.provider, provider), eq(schema.tenantSecrets.keyName, KEY_NAME)))
    .limit(1);
  return row ? decryptSecret(row) : null;
}

export function makeClient(provider: SupplierId, key: string, settings: SupplierSettings, deps: SupplierDeps): SupplierClient {
  return provider === "supliful"
    ? new SuplifulClient(key, settings.mode !== "live", deps.fetchFn)
    : new RoastifyClient(key, deps.fetchFn);
}

export interface SupplierAccess {
  client: SupplierClient;
  settings: SupplierSettings;
  active: boolean;
}

export async function readAccess(tx: Db, tenantId: string, provider: SupplierId, deps: SupplierDeps): Promise<SupplierAccess | null> {
  const key = await readKey(tx, tenantId, provider);
  if (!key) return null;
  const settings = await readSupplierSettings(tx, tenantId, provider);
  const { active } = await readActiveApp(tx, tenantId, provider);
  return { client: makeClient(provider, key, settings, deps), settings, active };
}

/** The app must be on for the store and a key saved. Used by every action a staff member starts. */
export async function requireSupplier(rt: Runtime, ctx: TenantContext, provider: SupplierId, deps: SupplierDeps = {}): Promise<SupplierAccess> {
  const found = await withTenant(rt._db.db, ctx.tenantId, async (tx) => ({
    active: (await readActiveApp(tx, ctx.tenantId, provider)).active,
    access: await readAccess(tx, ctx.tenantId, provider, deps),
  }));
  if (!found.active) throw new Error(`Precondition: The ${SUPPLIER_NAMES[provider]} app is not switched on for this store`);
  if (!found.access) throw new Error(`Precondition: Add your ${SUPPLIER_NAMES[provider]} API key first`);
  return found.access;
}

/** Supplier replies become plain messages a merchant can act on. */
export async function supplierCall<T>(provider: SupplierId, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof SupplierError) {
      const name = SUPPLIER_NAMES[provider];
      const message = err.kind === "auth" ? `${name} refused the API key: ${err.message}` : `${name}: ${err.message}`;
      throw new Error(`Precondition: ${message}`, { cause: err });
    }
    throw err;
  }
}

export async function supplierAudit(tx: Db, ctx: TenantContext, action: string, targetType: string, targetId: string, diff: Record<string, unknown>) {
  await tx.insert(schema.auditLogs).values({
    tenantId: ctx.tenantId,
    actorType: ctx.actor.type,
    actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null,
    action,
    targetType,
    targetId,
    diff,
  });
}

/** The context the worker acts under. */
export const systemContext = (tenantId: string): TenantContext => ({
  tenantId,
  storeStatus: "live",
  actor: { type: "system" },
  roles: [],
  permissions: ["products.read", "products.write", "content.write"],
  requestId: "supplier_sync",
});

/** The worker has a database handle only. */
export const workerRuntime = (db: Db, jobs?: { send(queue: string, data: object): Promise<unknown> } | undefined): Runtime =>
  ({ service: "worker", _db: { db, close: async () => {} }, _jobs: jobs, close: async () => {} }) as unknown as Runtime;

/** Per store and action: a button held down must not use up the supplier's limit. */
export async function limitSupplierAction(rt: Runtime, ctx: TenantContext, action: string, limit: number, windowSeconds: number) {
  const found = await checkRateLimit(rt._db.db, { key: `supplier:${ctx.tenantId}:${action}`, limit, windowSeconds });
  if (!found.allowed) throw new Error("Precondition: Too many tries. Please wait a minute and try again");
}
