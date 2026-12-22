/**
 * Shared by the Delhivery services (ADR-067): who may call Delhivery, with which token. There is no environment-variable
 * fallback on purpose: a store only ever uses the token it saved itself.
 */
import { and, eq } from "drizzle-orm";
import { schema, withTenant, type Db } from "@bs/db";
import { DelhiveryClient, DelhiveryError, decryptSecret, type DelhiveryEnvironment, type DelhiveryFetch } from "@bs/shipping";
import type { Runtime } from "../runtime.ts";
import type { TenantContext } from "../context.ts";
import { readActiveApp } from "../apps/service.ts";
import { DELHIVERY_APP, delhiverySettingsSchema, type DelhiverySettings } from "../apps/registry.ts";

export const PROVIDER = DELHIVERY_APP;
/** One secret per environment, so a live token is never sent to the test server or the other way round. */
export const TOKEN_KEYS: Readonly<Record<DelhiveryEnvironment, string>> = { test: "api_token", live: "api_token_live" };

export const clientNameFor = (settings: DelhiverySettings, environment: DelhiveryEnvironment) =>
  environment === "live" ? settings.liveClientName : settings.clientName;

/** Tests pass a fake here; production leaves it unset. */
export interface CourierDeps {
  fetchFn?: DelhiveryFetch | undefined;
}

export async function readToken(tx: Db, tenantId: string, environment: DelhiveryEnvironment): Promise<string | null> {
  const [row] = await tx
    .select({ ciphertext: schema.tenantSecrets.ciphertext, iv: schema.tenantSecrets.iv })
    .from(schema.tenantSecrets)
    .where(and(eq(schema.tenantSecrets.tenantId, tenantId), eq(schema.tenantSecrets.provider, PROVIDER), eq(schema.tenantSecrets.keyName, TOKEN_KEYS[environment])))
    .limit(1);
  return row ? decryptSecret(row) : null;
}

export async function readSettings(tx: Db, tenantId: string): Promise<DelhiverySettings> {
  const [row] = await tx
    .select({ settings: schema.tenantApps.settings })
    .from(schema.tenantApps)
    .where(and(eq(schema.tenantApps.tenantId, tenantId), eq(schema.tenantApps.appKey, PROVIDER)))
    .limit(1);
  return delhiverySettingsSchema.catch(delhiverySettingsSchema.parse({})).parse(row?.settings ?? {});
}

/**
 * The app must be on for the store and a token saved. Used by every action a staff member starts. `of` is the
 * environment an existing parcel was booked in; without it the store's current switch decides.
 */
export async function requireCourier(rt: Runtime, ctx: TenantContext, deps: CourierDeps = {}, of?: string) {
  const found = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const settings = await readSettings(tx, ctx.tenantId);
    const environment: DelhiveryEnvironment = of === "live" || of === "test" ? of : settings.environment;
    return {
      active: (await readActiveApp(tx, ctx.tenantId, PROVIDER)).active,
      token: await readToken(tx, ctx.tenantId, environment),
      settings,
      environment,
    };
  });
  if (!found.active) throw new Error("Precondition: The Delhivery app is not switched on for this store");
  if (!found.token) throw new Error(`Precondition: Add your ${found.environment} Delhivery API token first`);
  return {
    client: new DelhiveryClient(found.token, found.environment, deps.fetchFn),
    settings: found.settings,
    environment: found.environment,
    clientName: clientNameFor(found.settings, found.environment),
  };
}

/** Courier replies become plain messages a merchant can act on. */
export async function courierCall<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof DelhiveryError) throw new Error(`Precondition: ${err.message}`, { cause: err });
    throw err;
  }
}

export async function courierAudit(tx: Db, ctx: TenantContext, action: string, targetType: string, targetId: string, diff: Record<string, unknown>) {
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

/** Refuses a pincode Delhivery says it cannot serve for this kind of payment, before anything is created. */
export async function assertDeliverable(client: DelhiveryClient, pincode: string, paymentMode: "COD" | "Prepaid"): Promise<void> {
  const pin = await client.checkPincode(pincode);
  if (!pin.serviceable) throw new Error(`Precondition: Delhivery does not deliver to ${pincode}`);
  if (paymentMode === "COD" && !pin.cod) throw new Error(`Precondition: Delhivery does not collect cash at ${pincode}`);
  if (paymentMode === "Prepaid" && !pin.prepaid) throw new Error(`Precondition: Delhivery does not take prepaid parcels to ${pincode}`);
}

/** India only: ten digits, without the country code. */
export function indianPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
  return /^\d{10}$/.test(digits) ? digits : null;
}
