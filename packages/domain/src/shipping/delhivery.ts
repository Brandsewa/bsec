/** Delhivery app, account side (ADR-067, docs/DELHIVERY-PLAN.md): token, connection test, pickup addresses, checks. */
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { ParcelBox } from "@bs/contracts";
import { schema, withTenant, type Db } from "@bs/db";
import { delhiveryChargeableGrams, encryptSecret, type DelhiveryEnvironment } from "@bs/shipping";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { checkRateLimit } from "../system/rate-limit.ts";
import { readActiveApp } from "../apps/service.ts";
import { PROVIDER, TOKEN_KEYS, clientNameFor, courierAudit, assertDeliverable, courierCall, indianPhone, readSettings, readToken, requireCourier, type CourierDeps } from "./common.ts";

/** Stored as free-form JSON; different screens wrote different key names. */
export function readAddress(raw: unknown) {
  const a = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const s = (...keys: string[]) => keys.map((k) => a[k]).find((v): v is string => typeof v === "string" && v.trim() !== "")?.trim() ?? "";
  return {
    name: s("fullName", "name", "contactName"),
    phone: s("phone", "mobile"),
    line: [s("addressLine1", "line1", "address"), s("addressLine2", "line2")].filter(Boolean).join(", "),
    city: s("city"),
    state: s("state", "province"),
    pincode: s("pincode", "postalCode", "zip", "pin"),
    country: s("country", "countryCode"),
  };
}

export async function getDelhiveryOverview(rt: Runtime, ctx: TenantContext) {
  assertPermission(ctx, "apps.manage");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const settings = await readSettings(tx, ctx.tenantId);
    const points = await tx
      .select()
      .from(schema.courierPickupPoints)
      .where(pointsIn(ctx.tenantId, settings.environment))
      .orderBy(asc(schema.courierPickupPoints.createdAt));
    const locations = await tx
      .select()
      .from(schema.locations)
      .where(and(eq(schema.locations.tenantId, ctx.tenantId), eq(schema.locations.isActive, true)))
      .orderBy(desc(schema.locations.isDefault), asc(schema.locations.name));
    return {
      tokenSet: (await readToken(tx, ctx.tenantId, "test")) !== null,
      liveTokenSet: (await readToken(tx, ctx.tenantId, "live")) !== null,
      settings,
      pickupPoints: points.map((p) => ({ id: p.id, locationId: p.locationId, name: p.name })),
      locations: locations.map((l) => {
        const a = readAddress(l.address);
        return { id: l.id, name: l.name, address: a.line, city: a.city, state: a.state, pincode: l.pincode || a.pincode };
      }),
    };
  });
}

const pointsIn = (tenantId: string, environment: string) =>
  and(
    eq(schema.courierPickupPoints.tenantId, tenantId),
    eq(schema.courierPickupPoints.provider, PROVIDER),
    eq(schema.courierPickupPoints.environment, environment),
  );

export async function saveDelhiveryToken(rt: Runtime, ctx: TenantContext, token: string, environment: DelhiveryEnvironment) {
  assertPermission(ctx, "apps.manage");
  const value = token.trim();
  if (!/^[\x21-\x7e]{8,200}$/.test(value)) throw new Error("Bad Request: That does not look like an API token");
  let secret: ReturnType<typeof encryptSecret>;
  try {
    secret = encryptSecret(value);
  } catch (err) {
    throw new Error("Precondition: The token cannot be saved because the server has no encryption key", { cause: err });
  }
  const updatedBy = ctx.actor.type === "staff" ? ctx.actor.userId : null;
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await tx
      .insert(schema.tenantSecrets)
      .values({ tenantId: ctx.tenantId, provider: PROVIDER, keyName: TOKEN_KEYS[environment], ...secret, updatedBy })
      .onConflictDoUpdate({
        target: [schema.tenantSecrets.tenantId, schema.tenantSecrets.provider, schema.tenantSecrets.keyName],
        set: { ...secret, updatedBy, updatedAt: new Date() },
      });
    await courierAudit(tx, ctx, "delhivery.token_saved", "tenant_secrets", ctx.tenantId, { token: "set", environment });
  });
  return { success: true as const };
}

export async function clearDelhiveryToken(rt: Runtime, ctx: TenantContext, environment: DelhiveryEnvironment) {
  assertPermission(ctx, "apps.manage");
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await tx
      .delete(schema.tenantSecrets)
      .where(
        and(eq(schema.tenantSecrets.tenantId, ctx.tenantId), eq(schema.tenantSecrets.provider, PROVIDER), eq(schema.tenantSecrets.keyName, TOKEN_KEYS[environment])),
      );
    await courierAudit(tx, ctx, "delhivery.token_removed", "tenant_secrets", ctx.tenantId, { token: "removed", environment });
  });
  return { success: true as const };
}

/** Proves the token with a pincode lookup and the client name by asking for one tracking number. */
export async function testDelhiveryConnection(rt: Runtime, ctx: TenantContext, deps: CourierDeps = {}) {
  assertPermission(ctx, "apps.manage");
  const { client, clientName, environment } = await requireCourier(rt, ctx, deps);
  await courierCall(() => client.checkPincode("110001"));
  if (!clientName) return { ok: false, message: "The token works. Add your registered client name to book parcels." };
  await courierCall(() => client.fetchWaybill(clientName));
  return { ok: true, message: `Connected to Delhivery (${environment} mode).` };
}

export async function addDelhiveryPickupPoint(
  rt: Runtime,
  ctx: TenantContext,
  input: { locationId: string; name: string; phone: string; email: string; registeredName: string },
  deps: CourierDeps = {},
) {
  assertPermission(ctx, "apps.manage");
  const name = input.name.trim();
  const phone = indianPhone(input.phone);
  if (!phone) throw new Error("Bad Request: Enter a 10 digit Indian phone number");
  const found = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [location] = await tx
      .select()
      .from(schema.locations)
      .where(and(eq(schema.locations.tenantId, ctx.tenantId), eq(schema.locations.id, input.locationId)));
    const { environment } = await readSettings(tx, ctx.tenantId);
    const points = await tx.select().from(schema.courierPickupPoints).where(pointsIn(ctx.tenantId, environment));
    return { location, points };
  });
  if (!found.location) throw new Error("Not Found: Location not found");
  if (found.points.some((p) => p.locationId === input.locationId)) throw new Error("Conflict: This location is already a pickup address");
  if (found.points.some((p) => p.name === name)) throw new Error("Conflict: You already have a pickup address with this name");
  const a = readAddress(found.location.address);
  const pin = found.location.pincode || a.pincode;
  if (!a.line || !a.city || !a.state || !/^\d{6}$/.test(pin)) {
    throw new Error("Precondition: Give this location a full address, city, state and 6 digit pincode first");
  }
  const { client, environment } = await requireCourier(rt, ctx, deps);
  await courierCall(() =>
    client.createWarehouse({ name, phone, email: input.email.trim(), address: a.line, city: a.city, state: a.state, pin, registeredName: input.registeredName }),
  );
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await tx.insert(schema.courierPickupPoints).values({ tenantId: ctx.tenantId, provider: PROVIDER, environment, locationId: input.locationId, name });
    await courierAudit(tx, ctx, "delhivery.pickup_point_added", "location", input.locationId, { name });
  });
  return { success: true as const };
}

/** For a name already registered in Delhivery's own panel: link it without creating it again. */
export async function linkDelhiveryPickupPoint(rt: Runtime, ctx: TenantContext, input: { locationId: string; name: string }) {
  assertPermission(ctx, "apps.manage");
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [location] = await tx
      .select({ id: schema.locations.id })
      .from(schema.locations)
      .where(and(eq(schema.locations.tenantId, ctx.tenantId), eq(schema.locations.id, input.locationId)));
    if (!location) throw new Error("Not Found: Location not found");
    const inserted = await tx
      .insert(schema.courierPickupPoints)
      .values({
        tenantId: ctx.tenantId,
        provider: PROVIDER,
        environment: (await readSettings(tx, ctx.tenantId)).environment,
        locationId: input.locationId,
        name: input.name.trim(),
      })
      .onConflictDoNothing()
      .returning({ id: schema.courierPickupPoints.id });
    if (inserted.length === 0) throw new Error("Conflict: That location or name is already linked");
    await courierAudit(tx, ctx, "delhivery.pickup_point_linked", "location", input.locationId, { name: input.name.trim() });
  });
  return { success: true as const };
}

export async function removeDelhiveryPickupPoint(rt: Runtime, ctx: TenantContext, id: string) {
  assertPermission(ctx, "apps.manage");
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [row] = await tx
      .delete(schema.courierPickupPoints)
      .where(and(eq(schema.courierPickupPoints.tenantId, ctx.tenantId), eq(schema.courierPickupPoints.id, id)))
      .returning({ locationId: schema.courierPickupPoints.locationId, name: schema.courierPickupPoints.name });
    if (!row) throw new Error("Not Found: Pickup address not found");
    await courierAudit(tx, ctx, "delhivery.pickup_point_removed", "location", row.locationId, { name: row.name });
  });
  return { success: true as const };
}

export async function checkDelhiveryPincode(rt: Runtime, ctx: TenantContext, pincode: string, deps: CourierDeps = {}) {
  assertPermission(ctx, "orders.read");
  if (!/^\d{6}$/.test(pincode)) throw new Error("Bad Request: Enter a 6 digit pincode");
  const { client } = await requireCourier(rt, ctx, deps);
  return courierCall(() => client.checkPincode(pincode));
}

export async function estimateDelhiveryCharge(
  rt: Runtime,
  ctx: TenantContext,
  input: ParcelRateInput,
  deps: CourierDeps = {},
) {
  assertPermission(ctx, "orders.read");
  if (!/^\d{6}$/.test(input.destinationPincode)) throw new Error("Bad Request: Enter a 6 digit pincode");
  const originPin = await withTenant(rt._db.db, ctx.tenantId, (tx) => pickupPincode(tx, ctx.tenantId, input.pickupPointId));
  const { client } = await requireCourier(rt, ctx, deps);
  // Delhivery counts this limit (40 a minute) by our server's address, so it is shared by every store.
  const limit = await checkRateLimit(rt._db.db, { key: "courier:delhivery:estimate", limit: 30, windowSeconds: 60 });
  if (!limit.allowed) throw new Error("Precondition: Too many estimates right now. Please try again in a minute");
  // One rate for the shipment's total: each box counts its heavier of scale and volume weight.
  const chargeableGrams = [input, ...(input.extraBoxes ?? [])].reduce((sum, b) => sum + delhiveryChargeableGrams(b.weightGrams, b.lengthCm, b.breadthCm, b.heightCm), 0);
  const amount = await courierCall(() =>
    client.estimateCharge({ originPin, destinationPin: input.destinationPincode, weightGrams: chargeableGrams, mode: input.mode }),
  );
  return { amountPaise: Math.round(amount * 100), chargeableGrams };
}

export interface ParcelRateInput {
  pickupPointId: string;
  destinationPincode: string;
  weightGrams: number;
  lengthCm: number;
  breadthCm: number;
  heightCm: number;
  extraBoxes?: ParcelBox[] | undefined;
  mode: "Surface" | "Express";
}

/** What the manual order form needs to offer "Ship by Delhivery". */
export async function getDelhiveryDraftOptions(rt: Runtime, ctx: TenantContext, items: Array<{ variantId: string; quantity: number }>) {
  assertPermission(ctx, "orders.read");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const settings = await readSettings(tx, ctx.tenantId);
    const active = (await readActiveApp(tx, ctx.tenantId, PROVIDER)).active;
    const connected = (await readToken(tx, ctx.tenantId, settings.environment)) !== null && clientNameFor(settings, settings.environment) !== "";
    const pickupPoints = await tx
      .select({ id: schema.courierPickupPoints.id, name: schema.courierPickupPoints.name })
      .from(schema.courierPickupPoints)
      .where(pointsIn(ctx.tenantId, settings.environment))
      .orderBy(asc(schema.courierPickupPoints.createdAt));
    const ids = items.map((i) => i.variantId);
    const weights = ids.length
      ? await tx
          .select({ id: schema.variants.id, weight: schema.variants.weightGrams })
          .from(schema.variants)
          .where(and(eq(schema.variants.tenantId, ctx.tenantId), inArray(schema.variants.id, ids)))
      : [];
    const known = items.reduce((sum, i) => sum + i.quantity * (weights.find((w) => w.id === i.variantId)?.weight ?? 0), 0);
    return {
      available: active && connected,
      environment: settings.environment,
      pickupPoints,
      defaults: {
        shippingMode: settings.shippingMode,
        weightGrams: known > 0 ? known : settings.weightGrams,
        lengthCm: settings.lengthCm,
        breadthCm: settings.breadthCm,
        heightCm: settings.heightCm,
      },
    };
  });
}

/** Checks the pincode, asks Delhivery for the rate and stores it for the order that is about to be created. */
export async function quoteDelhiveryForDraft(
  rt: Runtime,
  ctx: TenantContext,
  input: ParcelRateInput & { paymentMode: "COD" | "Prepaid" },
  deps: CourierDeps = {},
) {
  assertPermission(ctx, "orders.write");
  const { client, environment } = await requireCourier(rt, ctx, deps);
  await courierCall(() => assertDeliverable(client, input.destinationPincode, input.paymentMode));
  const { amountPaise, chargeableGrams } = await estimateDelhiveryCharge(rt, ctx, input, deps);
  const [row] = await withTenant(rt._db.db, ctx.tenantId, (tx) =>
    tx
      .insert(schema.courierQuotes)
      .values({
        tenantId: ctx.tenantId,
        provider: PROVIDER,
        environment,
        pickupPointId: input.pickupPointId,
        destinationPincode: input.destinationPincode,
        paymentMode: input.paymentMode,
        shippingMode: input.mode,
        weightGrams: input.weightGrams,
        lengthCm: input.lengthCm,
        breadthCm: input.breadthCm,
        heightCm: input.heightCm,
        extraBoxes: input.extraBoxes ?? [],
        chargeableGrams,
        amountPaise,
      })
      .returning({ id: schema.courierQuotes.id }),
  );
  if (!row) throw new Error("Precondition: The rate could not be saved");
  return { quoteId: row.id, amountPaise, chargeableGrams };
}

async function pickupPincode(tx: Db, tenantId: string, pickupPointId: string): Promise<string> {
  const [row] = await tx
    .select({ pincode: schema.locations.pincode, address: schema.locations.address })
    .from(schema.courierPickupPoints)
    .innerJoin(schema.locations, and(eq(schema.locations.tenantId, schema.courierPickupPoints.tenantId), eq(schema.locations.id, schema.courierPickupPoints.locationId)))
    .where(and(eq(schema.courierPickupPoints.tenantId, tenantId), eq(schema.courierPickupPoints.id, pickupPointId)));
  if (!row) throw new Error("Not Found: Pickup address not found");
  const pin = row.pincode || readAddress(row.address).pincode;
  if (!/^\d{6}$/.test(pin)) throw new Error("Precondition: The pickup location has no 6 digit pincode");
  return pin;
}
