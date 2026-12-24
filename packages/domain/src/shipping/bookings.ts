/**
 * Booking parcels with Delhivery (ADR-067, docs/DELHIVERY-PLAN.md 4.3). The order is: write a booking row, reserve a
 * tracking number, call Delhivery outside any transaction, then record the result. An unclear reply stays "unknown"
 * until it is looked up; it is never repeated blindly.
 */
import { and, asc, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { schema, withTenant, type Db } from "@bs/db";
import { DelhiveryError } from "@bs/shipping";
import type { ParcelBox } from "@bs/contracts";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { readActiveApp } from "../apps/service.ts";
import { transitionFulfillment } from "../orders/fulfillment-state-machine.ts";
import { confirmAdminOrder } from "../orders/manual-lifecycle.ts";
import { carrierTrackingUrl } from "../admin/order-settings-config.ts";
import { readTrackingConfig } from "../admin/order-settings.ts";
import { readStoreConfig } from "../admin/store-config.ts";
import { loadSellerImages, readSellerIdentity } from "../orders/invoice-pdf.ts";
import { PROVIDER, assertDeliverable, clientNameFor, courierAudit, courierCall, indianPhone, readSettings, readToken, requireCourier, type CourierDeps } from "./common.ts";
import { readAddress } from "./delhivery.ts";
import { releaseUnits } from "./progress.ts";

type Booking = typeof schema.courierBookings.$inferSelect;
type Order = typeof schema.orders.$inferSelect;

const CARRIER = "Delhivery";
const PAID = ["captured", "paid", "partially_refunded", "cod_collected"];
/** A "booking" row older than this belongs to a request that never finished. */
const STALE_MS = 5 * 60_000;

async function loadOrder(tx: Db, tenantId: string, id: string): Promise<Order> {
  const [order] = await tx.select().from(schema.orders).where(and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.id, id))).for("update");
  if (!order) throw new Error("Not Found: Order not found");
  return order;
}

async function loadBooking(tx: Db, tenantId: string, id: string): Promise<Booking> {
  const [row] = await tx
    .select()
    .from(schema.courierBookings)
    .where(and(eq(schema.courierBookings.tenantId, tenantId), eq(schema.courierBookings.id, id)))
    .for("update");
  if (!row) throw new Error("Not Found: Booking not found");
  return row;
}

const bookingsOf = (tx: Db, tenantId: string, orderId: string) =>
  tx
    .select()
    .from(schema.courierBookings)
    .where(and(eq(schema.courierBookings.tenantId, tenantId), eq(schema.courierBookings.orderId, orderId)))
    .orderBy(desc(schema.courierBookings.createdAt));

/** How the courier should be told about money. Anything neither paid nor cash on delivery is not booked. */
async function paymentFor(tx: Db, tenantId: string, order: Order): Promise<{ mode: "COD" | "Prepaid"; codPaise: number } | null> {
  if (PAID.includes(order.paymentStatus)) return { mode: "Prepaid", codPaise: 0 };
  const [cod] = await tx
    .select({ id: schema.paymentIntents.id })
    .from(schema.paymentIntents)
    .where(
      and(
        eq(schema.paymentIntents.tenantId, tenantId),
        eq(schema.paymentIntents.orderId, order.id),
        eq(schema.paymentIntents.provider, "cod"),
        inArray(schema.paymentIntents.status, ["created", "cod_pending"]),
      ),
    )
    .limit(1);
  return cod ? { mode: "COD", codPaise: Number(order.grandTotal) } : null;
}

/** Why this order cannot be booked right now, or null. */
async function blocker(tx: Db, tenantId: string, order: Order): Promise<string | null> {
  if (["cancelled", "returned", "delivered"].includes(order.status)) return `A ${order.status} order can't be shipped`;
  const today = new Date().toISOString().slice(0, 10);
  if (order.shipsOn && !order.preorderReleasedAt && String(order.shipsOn) > today) return `Pre-order ships on ${order.shipsOn}`;
  if (order.currency !== "INR") return "Delhivery parcels are for orders in Indian rupees";
  const to = readAddress(order.shippingAddress);
  if (to.country && !["IN", "IND", "INDIA"].includes(to.country.toUpperCase())) return "Delhivery parcels are for addresses in India";
  if (!/^\d{6}$/.test(to.pincode)) return "The shipping address needs a 6 digit pincode";
  if (!to.name || !to.line || !to.city) return "The shipping address needs a name, street and city";
  if (!indianPhone(to.phone || order.phone || "")) return "The order needs a 10 digit phone number";
  if (!(await paymentFor(tx, tenantId, order))) return "Record the payment first, or ship this order by hand";
  return null;
}

/** Units not yet in a parcel and not held by a booking that is still being made. */
async function unshipped(tx: Db, tenantId: string, orderId: string, bookings: Booking[]) {
  const lines = await tx
    .select()
    .from(schema.orderItems)
    .where(and(eq(schema.orderItems.tenantId, tenantId), eq(schema.orderItems.orderId, orderId)));
  const held = new Map<string, number>();
  for (const b of bookings.filter((x) => x.status === "booking" || x.status === "unknown")) {
    for (const i of b.items) held.set(i.orderItemId, (held.get(i.orderItemId) ?? 0) + i.quantity);
  }
  return lines.map((l) => ({ line: l, left: Math.max(0, l.quantity - l.fulfilledQty - (held.get(l.id) ?? 0)) }));
}

/** Everything the order page needs to show the courier card. */
export async function getDelhiveryOrderPanel(rt: Runtime, ctx: TenantContext, orderId: string) {
  assertPermission(ctx, "orders.read");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const active = (await readActiveApp(tx, ctx.tenantId, PROVIDER)).active;
    const bookings = await bookingsOf(tx, ctx.tenantId, orderId);
    const settings = await readSettings(tx, ctx.tenantId);
    const { environment } = settings;
    const connected = (await readToken(tx, ctx.tenantId, environment)) !== null && clientNameFor(settings, environment) !== "";
    const points = await tx
      .select({ id: schema.courierPickupPoints.id, name: schema.courierPickupPoints.name })
      .from(schema.courierPickupPoints)
      .where(
        and(
          eq(schema.courierPickupPoints.tenantId, ctx.tenantId),
          eq(schema.courierPickupPoints.provider, PROVIDER),
          eq(schema.courierPickupPoints.environment, environment),
        ),
      )
      .orderBy(asc(schema.courierPickupPoints.createdAt));
    const [order] = await tx.select().from(schema.orders).where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, orderId)));
    if (!order) throw new Error("Not Found: Order not found");
    const left = await unshipped(tx, ctx.tenantId, orderId, bookings);
    const variantIds = left.map((u) => u.line.variantId).filter((v): v is string => !!v);
    const weights = variantIds.length
      ? await tx
          .select({ id: schema.variants.id, weight: schema.variants.weightGrams })
          .from(schema.variants)
          .where(and(eq(schema.variants.tenantId, ctx.tenantId), inArray(schema.variants.id, variantIds)))
      : [];
    const weightOf = new Map(weights.map((w) => [w.id, w.weight ?? 0]));
    const known = left.reduce((sum, u) => sum + u.left * (weightOf.get(u.line.variantId ?? "") ?? 0), 0);
    const payment = await paymentFor(tx, ctx.tenantId, order);
    const parcels = await tx
      .select({ id: schema.fulfillments.id, status: schema.fulfillments.status })
      .from(schema.fulfillments)
      .where(and(eq(schema.fulfillments.tenantId, ctx.tenantId), eq(schema.fulfillments.orderId, orderId)));
    const statusOf = new Map(parcels.map((p) => [p.id, p.status]));
    const scans = parcels.length
      ? await tx
          .select()
          .from(schema.trackingEvents)
          .where(
            and(
              eq(schema.trackingEvents.tenantId, ctx.tenantId),
              inArray(
                schema.trackingEvents.fulfillmentId,
                parcels.map((p) => p.id),
              ),
              isNotNull(schema.trackingEvents.externalKey),
            ),
          )
          .orderBy(desc(schema.trackingEvents.occurredAt))
      : [];
    // The size typed when the order was created is offered again at booking.
    const [quote] = await tx
      .select()
      .from(schema.courierQuotes)
      .where(and(eq(schema.courierQuotes.tenantId, ctx.tenantId), eq(schema.courierQuotes.orderId, orderId)))
      .limit(1);
    return {
      active,
      connected,
      environment,
      problem: await blocker(tx, ctx.tenantId, order),
      destinationPincode: readAddress(order.shippingAddress).pincode,
      paymentMode: payment?.mode ?? null,
      codAmount: payment?.codPaise ?? 0,
      pickupPoints: points,
      quote: quote ? { amountPaise: quote.amountPaise, pickupPointId: quote.pickupPointId } : null,
      defaults: quote
        ? {
            shippingMode: quote.shippingMode as "Surface" | "Express",
            weightGrams: quote.weightGrams,
            lengthCm: quote.lengthCm,
            breadthCm: quote.breadthCm,
            heightCm: quote.heightCm,
            extraBoxes: quote.extraBoxes,
          }
        : {
            shippingMode: settings.shippingMode,
            weightGrams: known > 0 ? known : settings.weightGrams,
            lengthCm: settings.lengthCm,
            breadthCm: settings.breadthCm,
            heightCm: settings.heightCm,
            extraBoxes: [],
          },
      items: left.filter((u) => u.left > 0).map((u) => ({ orderItemId: u.line.id, title: u.line.productTitle, variant: u.line.variantTitle, quantity: u.left })),
      bookings: bookings.map((b) => ({
        id: b.id,
        status: (b.status === "booking" && Date.now() - b.createdAt.getTime() > STALE_MS ? "unknown" : b.status) as "booking" | "unknown" | "booked" | "failed" | "cancelled",
        environment: b.environment as "test" | "live",
        reference: b.reference,
        waybill: b.waybill,
        boxCount: 1 + b.extraBoxes.length,
        parcelStatus: b.fulfillmentId ? (statusOf.get(b.fulfillmentId) ?? null) : null,
        courierStatus: b.courierStatus,
        paymentMode: b.paymentMode,
        codAmount: b.codAmount,
        pickupId: b.pickupId,
        lastError: b.lastError,
        lastSyncedAt: b.lastSyncedAt?.toISOString() ?? null,
        createdAt: b.createdAt.toISOString(),
        scans: scans
          .filter((e) => e.fulfillmentId === b.fulfillmentId)
          .map((e) => ({ message: e.message, location: e.location, at: e.occurredAt.toISOString() })),
      })),
    };
  });
}

export interface BookParcelInput {
  orderId: string;
  pickupPointId: string;
  items: Array<{ orderItemId: string; quantity: number }>;
  weightGrams: number;
  lengthCm: number;
  breadthCm: number;
  heightCm: number;
  extraBoxes?: ParcelBox[] | undefined;
  shippingMode: "Surface" | "Express";
  notify: boolean;
}

export async function bookDelhiveryParcel(rt: Runtime, ctx: TenantContext, input: BookParcelInput, deps: CourierDeps = {}) {
  assertPermission(ctx, "orders.write");
  const { client, clientName, environment } = await requireCourier(rt, ctx, deps);
  if (!clientName) throw new Error("Precondition: Add your Delhivery client name first");
  const wanted = input.items.filter((i) => i.quantity > 0);
  if (wanted.length === 0) throw new Error("Bad Request: Choose at least one item to ship");

  // Check before confirming, so a refused booking leaves the order as it was.
  const status = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const order = await loadOrder(tx, ctx.tenantId, input.orderId);
    const why = await blocker(tx, ctx.tenantId, order);
    if (why) throw new Error(`Precondition: ${why}`);
    return order.status;
  });
  // A pincode Delhivery cannot serve is caught here, before a tracking number is taken or anything is booked.
  const check = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const order = await loadOrder(tx, ctx.tenantId, input.orderId);
    return { pincode: readAddress(order.shippingAddress).pincode, mode: (await paymentFor(tx, ctx.tenantId, order))?.mode ?? "Prepaid" };
  });
  await courierCall(() => assertDeliverable(client, check.pincode, check.mode));
  if (status === "pending") await confirmAdminOrder(rt, ctx, { id: input.orderId });

  // Step 1: the booking row. The order lock makes a second click wait, then find the units taken.
  const draft = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const order = await loadOrder(tx, ctx.tenantId, input.orderId);
    const why = await blocker(tx, ctx.tenantId, order);
    if (why) throw new Error(`Precondition: ${why}`);
    const [point] = await tx
      .select()
      .from(schema.courierPickupPoints)
      .where(
        and(
          eq(schema.courierPickupPoints.tenantId, ctx.tenantId),
          eq(schema.courierPickupPoints.provider, PROVIDER),
          eq(schema.courierPickupPoints.id, input.pickupPointId),
          eq(schema.courierPickupPoints.environment, environment),
        ),
      );
    if (!point) throw new Error("Not Found: Pickup address not found");
    const earlier = await bookingsOf(tx, ctx.tenantId, input.orderId);
    const left = await unshipped(tx, ctx.tenantId, input.orderId, earlier);
    const byId = new Map(left.map((u) => [u.line.id, u]));
    const seen = new Set<string>();
    for (const w of wanted) {
      const u = byId.get(w.orderItemId);
      if (!u) throw new Error("Not Found: That item is not on this order");
      if (seen.has(w.orderItemId)) throw new Error("Bad Request: An item was listed twice");
      seen.add(w.orderItemId);
      if (w.quantity > u.left) throw new Error(`Precondition: Only ${u.left} of ${u.line.productTitle} are left to ship`);
    }
    const payment = await paymentFor(tx, ctx.tenantId, order);
    if (!payment) throw new Error("Precondition: Record the payment first, or ship this order by hand");
    const everything = wanted.length === left.length && wanted.every((w) => w.quantity === byId.get(w.orderItemId)?.line.quantity);
    if (payment.mode === "COD" && !everything) throw new Error("Precondition: A cash on delivery order must be sent as one parcel with every item");

    const [row] = await tx
      .insert(schema.courierBookings)
      .values({
        tenantId: ctx.tenantId,
        provider: PROVIDER,
        environment,
        orderId: input.orderId,
        reference: `${order.number}-P${earlier.length + 1}`,
        pickupName: point.name,
        items: wanted.map((w) => ({ orderItemId: w.orderItemId, quantity: w.quantity })),
        weightGrams: input.weightGrams,
        lengthCm: input.lengthCm,
        breadthCm: input.breadthCm,
        heightCm: input.heightCm,
        extraBoxes: input.extraBoxes ?? [],
        shippingMode: input.shippingMode,
        paymentMode: payment.mode,
        codAmount: payment.codPaise,
        notify: input.notify,
        createdBy: ctx.actor.type === "staff" ? ctx.actor.userId : null,
      })
      .returning();
    const [tenant] = await tx.select({ name: schema.tenants.name }).from(schema.tenants).where(eq(schema.tenants.id, ctx.tenantId));
    const gstin = (await readStoreConfig(tx)).tax.gstin;
    const chosen = wanted.flatMap((w) => {
      const line = byId.get(w.orderItemId)?.line;
      return line ? [{ ...line, quantity: w.quantity }] : [];
    });
    if (!row) throw new Error("Precondition: The booking could not be started");
    return { row, order, chosen, sellerName: tenant?.name ?? "", gstin: gstin ?? "" };
  });

  const { row, order, chosen } = draft;
  const to = readAddress(order.shippingAddress);

  // Step 2: the tracking numbers first (one per box), so a lost reply can be looked up by the first.
  let waybill: string;
  const extraBoxes: Array<ParcelBox & { waybill: string }> = [];
  try {
    waybill = await client.fetchWaybill(clientName);
    for (const box of row.extraBoxes) extraBoxes.push({ ...box, waybill: await client.fetchWaybill(clientName) });
  } catch (err) {
    await setBooking(rt, ctx.tenantId, row.id, { status: "failed", lastError: message(err) });
    throw new Error(`Precondition: ${message(err)}`, { cause: err });
  }
  await setBooking(rt, ctx.tenantId, row.id, { waybill, extraBoxes });

  // Step 3: outside any transaction.
  try {
    const booked = await client.createShipment({
      waybill,
      reference: row.reference,
      pickupName: row.pickupName,
      consignee: { name: to.name, phone: indianPhone(to.phone || order.phone || "") ?? "", address: to.line, city: to.city, state: to.state, pin: to.pincode },
      paymentMode: row.paymentMode as "COD" | "Prepaid",
      codAmount: row.codAmount / 100,
      totalAmount: Number(order.grandTotal) / 100,
      weightGrams: row.weightGrams,
      lengthCm: row.lengthCm,
      breadthCm: row.breadthCm,
      heightCm: row.heightCm,
      extraBoxes,
      shippingMode: row.shippingMode as "Surface" | "Express",
      productsDescription: chosen.map((c) => c.productTitle).join(", "),
      quantity: chosen.reduce((n, c) => n + c.quantity, 0),
      hsnCode: [...new Set(chosen.map((c) => c.hsn).filter(Boolean))].join(","),
      sellerName: draft.sellerName,
      sellerGstin: draft.gstin,
      orderDate: order.placedAt.toISOString().slice(0, 10),
    });
    await completeBooking(rt, ctx, row.id, booked);
    return { bookingId: row.id, status: "booked" as const, waybill: booked.waybill };
  } catch (err) {
    const unclear = !(err instanceof DelhiveryError) || err.kind === "unclear";
    await setBooking(rt, ctx.tenantId, row.id, {
      status: unclear ? "unknown" : "failed",
      lastError: message(err),
      // The sweep looks for it too, after Delhivery has had time to record it.
      nextPollAt: unclear ? new Date(Date.now() + 10 * 60_000) : null,
    });
    if (unclear) return { bookingId: row.id, status: "unknown" as const, waybill };
    throw new Error(`Precondition: ${message(err)}`, { cause: err });
  }
}

const message = (err: unknown) => (err instanceof DelhiveryError ? err.message : "Something went wrong while booking");

async function setBooking(rt: Runtime, tenantId: string, id: string, values: Partial<Booking>) {
  await withTenant(rt._db.db, tenantId, (tx) =>
    tx
      .update(schema.courierBookings)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(schema.courierBookings.tenantId, tenantId), eq(schema.courierBookings.id, id))),
  );
}

/** Delhivery has the parcel: create the shipment here. Safe to call twice. */
export async function completeBooking(rt: Runtime, ctx: TenantContext, bookingId: string, booked: { waybill: string; sortCode: string | null }) {
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const row = await loadBooking(tx, ctx.tenantId, bookingId);
    if (row.status === "booked") return;
    const [location] = await tx
      .select({ id: schema.courierPickupPoints.locationId })
      .from(schema.courierPickupPoints)
      .where(
        and(
          eq(schema.courierPickupPoints.tenantId, ctx.tenantId),
          eq(schema.courierPickupPoints.environment, row.environment),
          eq(schema.courierPickupPoints.name, row.pickupName),
        ),
      );
    const [fallback] = location
      ? [location]
      : await tx.select({ id: schema.locations.id }).from(schema.locations).where(eq(schema.locations.tenantId, ctx.tenantId)).limit(1);
    if (!fallback) throw new Error("Precondition: No inventory location found to fulfill from");
    const config = await readTrackingConfig(tx, ctx.tenantId);
    const trackingUrl =
      carrierTrackingUrl(config.carriers, CARRIER, booked.waybill) ?? `https://www.delhivery.com/track-v2/package/${encodeURIComponent(booked.waybill)}`;
    const [f] = await tx
      .insert(schema.fulfillments)
      .values({ tenantId: ctx.tenantId, orderId: row.orderId, locationId: fallback.id, status: "pending", carrier: CARRIER, weightGrams: row.extraBoxes.reduce((sum, b) => sum + b.weightGrams, row.weightGrams) })
      .returning({ id: schema.fulfillments.id });
    if (!f) throw new Error("Failed to create the shipment");
    for (const i of row.items) {
      await tx.insert(schema.fulfillmentItems).values({ tenantId: ctx.tenantId, fulfillmentId: f.id, orderItemId: i.orderItemId, quantity: i.quantity });
      const [line] = await tx
        .select({ fulfilledQty: schema.orderItems.fulfilledQty })
        .from(schema.orderItems)
        .where(and(eq(schema.orderItems.tenantId, ctx.tenantId), eq(schema.orderItems.id, i.orderItemId)));
      await tx
        .update(schema.orderItems)
        .set({ fulfilledQty: (line?.fulfilledQty ?? 0) + i.quantity })
        .where(and(eq(schema.orderItems.tenantId, ctx.tenantId), eq(schema.orderItems.id, i.orderItemId)));
    }
    const txRt = { ...rt, _db: { db: tx } } as unknown as Runtime;
    await transitionFulfillment(
      txRt,
      ctx,
      f.id,
      { type: "fulfillment.create_label", carrier: CARRIER, awb: booked.waybill, trackingUrl },
      tx,
      // The email goes when the courier picks the parcel up, not now.
      { notify: false },
    );
    await tx
      .update(schema.courierBookings)
      .set({ status: "booked", fulfillmentId: f.id, waybill: booked.waybill, sortCode: booked.sortCode, lastError: null, nextPollAt: new Date(), updatedAt: new Date() })
      .where(and(eq(schema.courierBookings.tenantId, ctx.tenantId), eq(schema.courierBookings.id, bookingId)));
    await courierAudit(tx, ctx, "delhivery.parcel_booked", "order", row.orderId, { waybill: booked.waybill, reference: row.reference });
  });
}

async function unfinished(rt: Runtime, ctx: TenantContext, id: string): Promise<Booking> {
  const row = await withTenant(rt._db.db, ctx.tenantId, (tx) => loadBooking(tx, ctx.tenantId, id));
  const stale = row.status === "booking" && Date.now() - row.createdAt.getTime() > STALE_MS;
  if (row.status !== "unknown" && !stale) throw new Error("Precondition: This booking is already settled or still being made");
  return row;
}

/** Looks an unclear booking up at Delhivery and records it if they have it. */
export async function checkDelhiveryBooking(rt: Runtime, ctx: TenantContext, id: string, deps: CourierDeps = {}) {
  assertPermission(ctx, "orders.write");
  const row = await unfinished(rt, ctx, id);
  const { client } = await requireCourier(rt, ctx, deps, row.environment);
  const { waybill } = row;
  if (!waybill || !(await courierCall(() => client.track([waybill]))).some((t) => t.waybill === waybill)) return { found: false };
  await completeBooking(rt, ctx, id, { waybill, sortCode: null });
  return { found: true };
}

/** The merchant has checked in Delhivery's panel that no parcel exists, and gives the units back. */
export async function releaseDelhiveryBooking(rt: Runtime, ctx: TenantContext, id: string, deps: CourierDeps = {}) {
  assertPermission(ctx, "orders.write");
  if ((await checkDelhiveryBooking(rt, ctx, id, deps)).found) throw new Error("Precondition: Delhivery does have this parcel. It is now recorded on the order");
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const row = await loadBooking(tx, ctx.tenantId, id);
    if (row.status === "booked") return;
    await tx
      .update(schema.courierBookings)
      .set({ status: "failed", lastError: "Released by staff after checking", updatedAt: new Date() })
      .where(and(eq(schema.courierBookings.tenantId, ctx.tenantId), eq(schema.courierBookings.id, id)));
    await courierAudit(tx, ctx, "delhivery.booking_released", "order", row.orderId, { waybill: row.waybill, reference: row.reference });
  });
  return { success: true as const };
}

/** Before pick-up only. Afterwards the parcel is stopped in Delhivery's panel and tracking shows the return. */
export async function cancelDelhiveryParcel(rt: Runtime, ctx: TenantContext, id: string, deps: CourierDeps = {}) {
  assertPermission(ctx, "orders.write");
  const check = async (tx: Db) => {
    const row = await loadBooking(tx, ctx.tenantId, id);
    if (row.status !== "booked" || !row.fulfillmentId || !row.waybill) throw new Error("Precondition: There is no booked parcel to cancel");
    const [f] = await tx
      .select({ status: schema.fulfillments.status })
      .from(schema.fulfillments)
      .where(and(eq(schema.fulfillments.tenantId, ctx.tenantId), eq(schema.fulfillments.id, row.fulfillmentId)));
    if (f?.status !== "label_created") throw new Error("Precondition: The courier already has this parcel, so it can't be cancelled here");
    return { row, fulfillmentId: row.fulfillmentId, waybill: row.waybill };
  };
  const before = await withTenant(rt._db.db, ctx.tenantId, check);
  const { client } = await requireCourier(rt, ctx, deps, before.row.environment);
  await courierCall(() => client.cancelShipment(before.waybill));
  // The other boxes are cancelled too. One Delhivery will not confirm is left on the booking for staff to check.
  const unconfirmed: string[] = [];
  for (const box of before.row.extraBoxes) {
    if (box.waybill) await client.cancelShipment(box.waybill).catch(() => unconfirmed.push(box.waybill as string));
  }
  const warning = unconfirmed.length ? `Delhivery did not confirm cancelling ${unconfirmed.join(", ")}. Check these boxes in Delhivery One.` : null;
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const { row, fulfillmentId } = await check(tx);
    const txRt = { ...rt, _db: { db: tx } } as unknown as Runtime;
    await transitionFulfillment(txRt, ctx, fulfillmentId, { type: "fulfillment.cancel", reason: "Courier booking cancelled" }, tx);
    await releaseUnits(tx, ctx.tenantId, fulfillmentId);
    await tx
      .update(schema.courierBookings)
      .set({ status: "cancelled", nextPollAt: null, lastError: warning, updatedAt: new Date() })
      .where(and(eq(schema.courierBookings.tenantId, ctx.tenantId), eq(schema.courierBookings.id, id)));
    await courierAudit(tx, ctx, "delhivery.parcel_cancelled", "order", row.orderId, { waybill: row.waybill });
  });
  return { success: true as const };
}

/** Asks Delhivery to collect from one pickup address. */
export async function requestDelhiveryPickup(
  rt: Runtime,
  ctx: TenantContext,
  input: { bookingId: string; date: string; time: string },
  deps: CourierDeps = {},
) {
  assertPermission(ctx, "orders.write");
  const row = await withTenant(rt._db.db, ctx.tenantId, (tx) => loadBooking(tx, ctx.tenantId, input.bookingId));
  if (row.status !== "booked") throw new Error("Precondition: Book the parcel first");
  if (row.pickupId) throw new Error("Conflict: A pickup is already requested for this parcel");
  // One request collects everything waiting at this address, so it counts and marks every such box.
  const waiting = await withTenant(rt._db.db, ctx.tenantId, (tx) =>
    tx
      .select({ id: schema.courierBookings.id, orderId: schema.courierBookings.orderId, extraBoxes: schema.courierBookings.extraBoxes })
      .from(schema.courierBookings)
      .innerJoin(schema.fulfillments, and(eq(schema.fulfillments.tenantId, schema.courierBookings.tenantId), eq(schema.fulfillments.id, schema.courierBookings.fulfillmentId)))
      .where(
        and(
          eq(schema.courierBookings.tenantId, ctx.tenantId),
          eq(schema.courierBookings.provider, PROVIDER),
          eq(schema.courierBookings.environment, row.environment),
          eq(schema.courierBookings.pickupName, row.pickupName),
          eq(schema.courierBookings.status, "booked"),
          isNull(schema.courierBookings.pickupId),
          eq(schema.fulfillments.status, "label_created"),
        ),
      ),
  );
  if (!waiting.some((w) => w.id === row.id)) throw new Error("Precondition: The courier already has this parcel");
  const packageCount = waiting.reduce((n, w) => n + 1 + w.extraBoxes.length, 0);
  const { client } = await requireCourier(rt, ctx, deps, row.environment);
  const pickupId = await courierCall(() =>
    client.requestPickup({ warehouseName: row.pickupName, date: input.date, time: `${input.time}:00`, packageCount }),
  );
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await tx
      .update(schema.courierBookings)
      .set({ pickupId, updatedAt: new Date() })
      .where(
        and(
          eq(schema.courierBookings.tenantId, ctx.tenantId),
          inArray(
            schema.courierBookings.id,
            waiting.map((w) => w.id),
          ),
        ),
      );
    await courierAudit(tx, ctx, "delhivery.pickup_requested", "order", row.orderId, { pickupId, date: input.date, packageCount });
  });
  return { pickupId };
}

/** What goes on the parcel label. Built from our own records. */
export async function getDelhiveryLabel(rt: Runtime, ctx: TenantContext, bookingId: string) {
  assertPermission(ctx, "orders.read");
  const data = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const row = await loadBooking(tx, ctx.tenantId, bookingId);
    if (row.status !== "booked" || !row.waybill) throw new Error("Precondition: Book the parcel first");
    const [order] = await tx.select().from(schema.orders).where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, row.orderId)));
    if (!order) throw new Error("Not Found: Order not found");
    const [settings] = await tx.select().from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, ctx.tenantId));
    const identity = await readSellerIdentity(tx, ctx.tenantId, settings);
    const gstin = (await readStoreConfig(tx)).tax.gstin ?? null;
    const [pickup] = await tx
      .select({ address: schema.locations.address, pincode: schema.locations.pincode })
      .from(schema.courierPickupPoints)
      .innerJoin(schema.locations, and(eq(schema.locations.tenantId, schema.courierPickupPoints.tenantId), eq(schema.locations.id, schema.courierPickupPoints.locationId)))
      .where(
        and(
          eq(schema.courierPickupPoints.tenantId, ctx.tenantId),
          eq(schema.courierPickupPoints.environment, row.environment),
          eq(schema.courierPickupPoints.name, row.pickupName),
        ),
      );
    const lines = await tx
      .select()
      .from(schema.orderItems)
      .where(and(eq(schema.orderItems.tenantId, ctx.tenantId), eq(schema.orderItems.orderId, row.orderId)));
    return { row: { ...row, waybill: row.waybill }, order, identity, gstin, pickup, lines };
  });
  const { row, order, identity, gstin, pickup, lines } = data;
  const byId = new Map(lines.map((l) => [l.id, l]));
  const to = readAddress(order.shippingAddress);
  const from = readAddress(pickup?.address);
  const { logo } = await loadSellerImages(rt, { logo: identity.logo, signature: null });
  return {
    environment: row.environment as "test" | "live",
    waybill: row.waybill,
    childWaybills: row.extraBoxes.flatMap((b) => (b.waybill ? [b.waybill] : [])),
    sortCode: row.sortCode,
    orderNumber: order.number,
    reference: row.reference,
    bookedAt: row.createdAt.toISOString(),
    paymentMode: row.paymentMode,
    codAmount: row.codAmount,
    orderTotal: Number(order.grandTotal),
    shippingMode: row.shippingMode,
    to: { name: to.name, phone: indianPhone(to.phone || order.phone || "") ?? "", address: to.line, city: to.city, state: to.state, pincode: to.pincode },
    seller: {
      name: identity.party.name,
      gstin,
      logo: logo ? `data:image/png;base64,${logo.toString("base64")}` : null,
      address: [from.line, from.city, from.state].filter(Boolean).join(", "),
      pincode: pickup?.pincode || from.pincode,
    },
    items: row.items.map((i) => {
      const line = byId.get(i.orderItemId);
      return {
        title: line?.productTitle ?? "Item",
        sku: line?.sku ?? null,
        variant: line?.variantTitle ?? null,
        quantity: i.quantity,
        unitPrice: Number(line?.unitPrice ?? 0),
      };
    }),
  };
}
