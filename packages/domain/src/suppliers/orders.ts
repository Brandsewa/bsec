/**
 * Supplier orders (ADR-078). The sweep reads committed orders and, per supplier: picks up orders with supplier lines,
 * sends the ones allowed to go, asks for tracking and passes cancellations on. Sending is claimed with one conditional
 * update and repeated only with the same stored body and idempotency key, so a retry cannot make a second order.
 */
import { and, asc, desc, eq, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { schema, withTenant, type Db, type SupplierOrderLine } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { transitionFulfillment } from "../orders/fulfillment-state-machine.ts";
import { applyCourierProgress } from "../shipping/progress.ts";
import { confirmAdminOrder } from "../orders/manual-lifecycle.ts";
import { readActiveApp } from "../apps/service.ts";
import { supplierAddress } from "./address.ts";
import { readAccess, supplierAudit, systemContext, workerRuntime, type SupplierAccess, type SupplierDeps } from "./common.ts";
import { SupplierError, SUPPLIER_NAMES, type SupplierId, type SupplierOrderReport, type SupplierShipmentReport } from "./types.ts";

export interface SupplierJobs {
  send(queue: string, data: object): Promise<unknown>;
}
export interface OrderDeps extends SupplierDeps {
  jobs?: SupplierJobs | undefined;
}

type Row = typeof schema.supplierOrders.$inferSelect;

const LOOKBACK_DAYS = 14;
const MAX_ATTEMPTS = 6;
const BACKOFF_MINUTES = [1, 5, 15, 30, 60];
const STALE_SENDING_MS = 5 * 60_000;
const POLL_MS = 30 * 60_000;
const GIVE_UP_MS = 45 * 24 * 3_600_000;
const SEND_BATCH = 20;
const POLL_BATCH = 30;

export const WAITING = {
  unpaid: "Not paid yet",
  cod: "Cash on delivery: approve to send",
  part_refunded: "Part of this order was refunded",
  review: "Approve to send",
} as const;

const so = schema.supplierOrders;
const where = (tenantId: string, id: string) => and(eq(so.tenantId, tenantId), eq(so.id, id));

/** Our reference for an attempt: the same on every retry, new only after the supplier refused the previous one. */
export const referenceFor = (row: { id: string; revision: number }) => (row.revision === 1 ? row.id : `${row.id}-${row.revision}`);

/** What a paid order's money allows. null: nothing may be sent. */
export function sendingRule(paymentStatus: string, approval: "auto" | "manual"): { status: "queued" | "pending_approval"; problem: string | null } | null {
  if (paymentStatus === "paid" || paymentStatus === "cod_collected") {
    return approval === "auto" ? { status: "queued", problem: null } : { status: "pending_approval", problem: WAITING.review };
  }
  if (paymentStatus === "partially_refunded") return { status: "pending_approval", problem: WAITING.part_refunded };
  if (paymentStatus === "cod_pending") return { status: "pending_approval", problem: WAITING.cod };
  if (paymentStatus === "pending" || paymentStatus === "authorized") return { status: "pending_approval", problem: WAITING.unpaid };
  return null;
}

/** Gives every recent order with supplier lines its supplier order. Safe to run again: one per order and supplier. */
export async function routeSupplierOrders(db: Db, tenantId: string, provider: SupplierId, access: SupplierAccess): Promise<number> {
  if (!access.active) return 0;
  return withTenant(db, tenantId, async (tx) => {
    const o = schema.orders;
    const oi = schema.orderItems;
    const sp = schema.supplierProducts;
    const since = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000);
    const lines = await tx
      .select({
        orderId: o.id,
        paymentStatus: o.paymentStatus,
        orderItemId: oi.id,
        externalProductId: sp.externalProductId,
        sku: sp.supplierSku,
        title: oi.productTitle,
        quantity: sql<number>`${oi.quantity} - ${oi.fulfilledQty}`,
        artworkUrl: sp.artworkUrl,
      })
      .from(o)
      .innerJoin(oi, and(eq(oi.tenantId, o.tenantId), eq(oi.orderId, o.id)))
      .innerJoin(sp, and(eq(sp.tenantId, oi.tenantId), eq(sp.variantId, oi.variantId), eq(sp.provider, provider)))
      .where(
        and(
          eq(o.tenantId, tenantId),
          or(
            inArray(o.status, ["confirmed", "processing", "partially_fulfilled"]),
            // A cash on delivery order, or one just paid, is still "pending" until staff confirm it. One still waiting
            // for its online payment is left alone.
            and(eq(o.status, "pending"), inArray(o.paymentStatus, ["paid", "cod_pending", "cod_collected", "partially_refunded"])),
          ),
          sql`coalesce(${o.preorderReleasedAt}, ${o.placedAt}) > ${since.toISOString()}`,
          // A pre-order waits until its ship date.
          or(isNull(o.shipsOn), sql`${o.shipsOn} <= current_date`, sql`${o.preorderReleasedAt} is not null`),
          sql`${oi.quantity} > ${oi.fulfilledQty}`,
          sql`not exists (select 1 from supplier_orders x where x.tenant_id = ${o.tenantId} and x.order_id = ${o.id} and x.provider = ${provider})`,
        ),
      );
    const byOrder = new Map<string, typeof lines>();
    for (const line of lines) byOrder.set(line.orderId, [...(byOrder.get(line.orderId) ?? []), line]);
    let made = 0;
    for (const [orderId, own] of byOrder) {
      const rule = sendingRule(own[0]?.paymentStatus ?? "failed", access.settings.approval);
      if (!rule) continue;
      const items: SupplierOrderLine[] = own.map((l) => ({
        orderItemId: l.orderItemId,
        externalProductId: l.externalProductId,
        sku: l.sku,
        title: l.title,
        quantity: Number(l.quantity),
        artworkUrl: l.artworkUrl,
      }));
      const inserted = await tx
        .insert(so)
        .values({ tenantId, provider, orderId, status: rule.status, problem: rule.problem, items, test: access.client.test })
        .onConflictDoNothing()
        .returning({ id: so.id });
      made += inserted.length;
    }
    return made;
  });
}

/** Payment arriving, or a cancellation or refund, changes rows that have not been sent. */
async function followOrders(db: Db, tenantId: string, provider: SupplierId, access: SupplierAccess) {
  await withTenant(db, tenantId, async (tx) => {
    const o = schema.orders;
    const rows = await tx
      .select({ row: so, orderStatus: o.status, paymentStatus: o.paymentStatus })
      .from(so)
      .innerJoin(o, and(eq(o.tenantId, so.tenantId), eq(o.id, so.orderId)))
      .where(and(eq(so.tenantId, tenantId), eq(so.provider, provider), inArray(so.status, ["pending_approval", "queued", "failed"])));
    for (const { row, orderStatus, paymentStatus } of rows) {
      const gone = orderStatus === "cancelled" || orderStatus === "returned" || ["refunded", "failed", "cancelled"].includes(paymentStatus);
      if (gone) {
        const problem = row.request ? `The order was cancelled. Check ${SUPPLIER_NAMES[provider]} in case it was received` : "The order was cancelled or refunded";
        await tx.update(so).set({ status: "cancelled", problem, updatedAt: new Date() }).where(where(tenantId, row.id));
      } else if (row.status === "pending_approval" && row.problem === WAITING.unpaid && paymentStatus === "paid" && access.settings.approval === "auto") {
        await tx.update(so).set({ status: "queued", problem: null, updatedAt: new Date() }).where(where(tenantId, row.id));
      }
    }
  });
}

const minutes = (n: number) => new Date(Date.now() + n * 60_000);

async function fail(db: Db, tenantId: string, row: Row, problem: string, refused: boolean) {
  await withTenant(db, tenantId, (tx) =>
    tx
      .update(so)
      // Only a definite refusal allows a new request under a new key; anything unsure keeps both.
      .set({ status: "failed", problem, ...(refused ? { revision: row.revision + 1, request: null } : {}), nextAttemptAt: null, updatedAt: new Date() })
      .where(where(tenantId, row.id)),
  );
}

async function buildRequest(db: Db, tenantId: string, row: Row, access: SupplierAccess): Promise<Record<string, unknown> | string> {
  const [order] = await withTenant(db, tenantId, (tx) =>
    tx
      .select({ email: schema.orders.email, address: schema.orders.shippingAddress })
      .from(schema.orders)
      .where(and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.id, row.orderId))),
  );
  if (!order?.email) return "The order has no customer email";
  const address = supplierAddress(order.address, null);
  if (typeof address === "string") return address;
  try {
    return access.client.buildOrder({
      reference: referenceFor(row),
      test: access.client.test,
      email: order.email,
      address,
      lines: row.items.map((l) => ({ externalProductId: l.externalProductId, sku: l.sku, quantity: l.quantity, artworkUrl: l.artworkUrl })),
    });
  } catch (err) {
    if (err instanceof SupplierError) return err.message;
    throw err;
  }
}

/** Sends one claimed row. Every outcome is written back; nothing is thrown for a supplier's answer. */
async function send(db: Db, tenantId: string, row: Row, access: SupplierAccess): Promise<boolean> {
  const soldOut = await withTenant(db, tenantId, (tx) =>
    tx
      .select({ name: schema.supplierProducts.name })
      .from(schema.supplierProducts)
      .where(
        and(
          eq(schema.supplierProducts.tenantId, tenantId),
          eq(schema.supplierProducts.provider, row.provider),
          inArray(schema.supplierProducts.supplierSku, row.items.map((i) => i.sku)),
          eq(schema.supplierProducts.available, false),
        ),
      )
      .limit(1),
  );
  // A request already on the wire may have been accepted, so it is repeated rather than judged on today's stock.
  if (soldOut[0] && !row.request) {
    await fail(db, tenantId, row, `Out of stock at ${SUPPLIER_NAMES[row.provider as SupplierId]}: ${soldOut[0].name}`, false);
    return false;
  }
  // Kept as text: the database would reorder the keys of a JSON column, and a retry must repeat the request exactly.
  let body = row.request ? (JSON.parse(row.request) as Record<string, unknown>) : null;
  if (!body) {
    const built = await buildRequest(db, tenantId, row, access);
    if (typeof built === "string") {
      await fail(db, tenantId, row, built, false);
      return false;
    }
    body = built;
    // Stored before the call: whatever happens next, a retry repeats exactly this.
    await withTenant(db, tenantId, (tx) => tx.update(so).set({ request: JSON.stringify(built), test: access.client.test }).where(where(tenantId, row.id)));
  }
  try {
    // A stored request means an earlier try may have got through, however long ago: look before sending it again.
    const before = row.request ? await access.client.findOrder(referenceFor(row)) : null;
    const { externalId } = before ?? (await access.client.createOrder(body, referenceFor(row)));
    await withTenant(db, tenantId, (tx) =>
      tx
        .update(so)
        .set({ status: "sent", externalOrderId: externalId, problem: null, sentAt: new Date(), nextPollAt: minutes(5), nextAttemptAt: null, updatedAt: new Date() })
        .where(where(tenantId, row.id)),
    );
    return true;
  } catch (err) {
    if (!(err instanceof SupplierError)) throw err;
    if (err.kind === "rate_limit") {
      await withTenant(db, tenantId, (tx) =>
        tx
          .update(so)
          .set({ status: "queued", attempts: Math.max(0, row.attempts - 1), nextAttemptAt: new Date(Date.now() + (err.retryAfterSeconds ?? 60) * 1000), updatedAt: new Date() })
          .where(where(tenantId, row.id)),
      );
    } else if (err.kind === "unavailable") {
      if (row.attempts >= MAX_ATTEMPTS) await fail(db, tenantId, row, `No clear answer after ${row.attempts} tries: ${err.message}. Retry is safe`, false);
      else {
        await withTenant(db, tenantId, (tx) =>
          tx
            .update(so)
            .set({ status: "queued", problem: err.message, nextAttemptAt: minutes(BACKOFF_MINUTES[row.attempts - 1] ?? 60), updatedAt: new Date() })
            .where(where(tenantId, row.id)),
        );
      }
    } else {
      // A refused key says nothing about the order, so the request stays as it was.
      await fail(db, tenantId, row, err.kind === "auth" ? `The API key was refused: ${err.message}` : err.message, err.kind !== "auth");
    }
    return false;
  }
}

async function sendQueued(db: Db, tenantId: string, provider: SupplierId, access: SupplierAccess): Promise<number> {
  if (!access.active) return 0;
  const now = new Date();
  // A worker that died mid-call: the same request is sent again under the same key.
  await withTenant(db, tenantId, (tx) =>
    tx
      .update(so)
      .set({ status: "queued", updatedAt: now })
      .where(and(eq(so.tenantId, tenantId), eq(so.provider, provider), eq(so.status, "sending"), lt(so.updatedAt, new Date(now.getTime() - STALE_SENDING_MS)))),
  );
  const due = await withTenant(db, tenantId, (tx) =>
    tx
      .select({ id: so.id })
      .from(so)
      .where(and(eq(so.tenantId, tenantId), eq(so.provider, provider), eq(so.status, "queued"), or(isNull(so.nextAttemptAt), lte(so.nextAttemptAt, now))))
      .orderBy(asc(so.createdAt))
      .limit(SEND_BATCH),
  );
  let sent = 0;
  for (const { id } of due) {
    const [claimed] = await withTenant(db, tenantId, (tx) =>
      tx
        .update(so)
        .set({ status: "sending", attempts: sql`${so.attempts} + 1`, updatedAt: new Date() })
        .where(and(where(tenantId, id), eq(so.status, "queued")))
        .returning(),
    );
    if (claimed && (await send(db, tenantId, claimed, access))) sent += 1;
  }
  return sent;
}

/** Cancelled or refunded in the store after sending: ask the supplier to stop, once. */
async function passCancellations(db: Db, tenantId: string, provider: SupplierId, access: SupplierAccess) {
  const o = schema.orders;
  const rows = await withTenant(db, tenantId, (tx) =>
    tx
      .select({ row: so })
      .from(so)
      .innerJoin(o, and(eq(o.tenantId, so.tenantId), eq(o.id, so.orderId)))
      .where(
        and(
          eq(so.tenantId, tenantId),
          eq(so.provider, provider),
          eq(so.status, "sent"),
          eq(so.cancelRequested, false),
          or(eq(o.status, "cancelled"), eq(o.paymentStatus, "refunded")),
        ),
      )
      .limit(SEND_BATCH),
  );
  for (const { row } of rows) await cancelAtSupplier(db, tenantId, row, access, "The order was cancelled or refunded in your store");
}

async function cancelAtSupplier(db: Db, tenantId: string, row: Row, access: SupplierAccess, why: string): Promise<boolean> {
  try {
    await access.client.cancelOrder(row.externalOrderId ?? "");
  } catch (err) {
    if (!(err instanceof SupplierError)) throw err;
    if (err.kind === "unavailable" || err.kind === "rate_limit") return false;
    await withTenant(db, tenantId, (tx) =>
      tx
        .update(so)
        .set({ cancelRequested: true, problem: `${why}, but ${SUPPLIER_NAMES[row.provider as SupplierId]} could not cancel it: ${err.message}`, updatedAt: new Date() })
        .where(where(tenantId, row.id)),
    );
    return false;
  }
  await withTenant(db, tenantId, (tx) =>
    tx.update(so).set({ status: "cancelled", cancelRequested: true, problem: why, nextPollAt: null, updatedAt: new Date() }).where(where(tenantId, row.id)),
  );
  return true;
}

/** The units of one reported parcel that our order lines still wait for. */
export function parcelLines(
  items: SupplierOrderLine[],
  parcel: SupplierShipmentReport["lines"],
  open: ReadonlyMap<string, number>,
): { orderItemId: string; quantity: number }[] {
  let left: Map<string, number> | null = null;
  if (parcel) {
    left = new Map();
    for (const l of parcel) left.set(l.externalProductId, (left.get(l.externalProductId) ?? 0) + l.quantity);
  }
  const out: { orderItemId: string; quantity: number }[] = [];
  for (const item of items) {
    const wanted = left ? (left.get(item.externalProductId) ?? 0) : item.quantity;
    const quantity = Math.min(wanted, item.quantity, open.get(item.orderItemId) ?? 0);
    if (quantity <= 0) continue;
    left?.set(item.externalProductId, wanted - quantity);
    out.push({ orderItemId: item.orderItemId, quantity });
  }
  return out;
}

/**
 * Records a parcel once and, for a real order, turns it into a shipment through the same state machines a manual
 * shipment uses, with the customer's usual shipping email. Test orders never create a shipment.
 */
async function applyParcel(rt: Runtime, ctx: TenantContext, row: Row, parcel: SupplierShipmentReport): Promise<boolean> {
  if (!parcel.trackingNumber && !parcel.trackingUrl) return false;
  if (!row.test) {
    // A paid order can still be "pending". A shipment needs it confirmed, exactly as booking a parcel does.
    const [current] = await withTenant(rt._db.db, ctx.tenantId, (tx) =>
      tx.select({ status: schema.orders.status }).from(schema.orders).where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, row.orderId))),
    );
    if (current?.status === "pending") await confirmAdminOrder(rt, { ...ctx, permissions: [...ctx.permissions, "orders.write"] }, { id: row.orderId });
  }
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const sh = schema.supplierShipments;
    const [recorded] = await tx
      .insert(sh)
      .values({
        tenantId: ctx.tenantId,
        supplierOrderId: row.id,
        externalId: parcel.externalId,
        carrier: parcel.carrier,
        trackingNumber: parcel.trackingNumber,
        trackingUrl: parcel.trackingUrl,
      })
      .onConflictDoNothing()
      .returning({ id: sh.id });
    if (!recorded || row.test) return !!recorded;

    const [order] = await tx
      .select({ status: schema.orders.status })
      .from(schema.orders)
      .where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, row.orderId)))
      .for("update");
    if (!order || order.status === "cancelled" || order.status === "returned") return true;
    const items = await tx.select().from(schema.orderItems).where(and(eq(schema.orderItems.tenantId, ctx.tenantId), eq(schema.orderItems.orderId, row.orderId)));
    const lines = parcelLines(row.items, parcel.lines, new Map(items.map((i) => [i.id, i.quantity - i.fulfilledQty])));
    if (!lines.length) return true;
    const [location] = await tx
      .select({ id: schema.locations.id })
      .from(schema.locations)
      .where(eq(schema.locations.tenantId, ctx.tenantId))
      .orderBy(desc(schema.locations.isDefault), asc(schema.locations.createdAt))
      .limit(1);
    if (!location) {
      await tx.update(so).set({ problem: "Add a location so shipments can be recorded" }).where(where(ctx.tenantId, row.id));
      // Keep the parcel unrecorded so the next poll tries again.
      await tx.delete(sh).where(and(eq(sh.tenantId, ctx.tenantId), eq(sh.id, recorded.id)));
      return false;
    }
    const carrier = parcel.carrier ?? SUPPLIER_NAMES[row.provider as SupplierId];
    const [f] = await tx
      .insert(schema.fulfillments)
      .values({ tenantId: ctx.tenantId, orderId: row.orderId, locationId: location.id, status: "pending", carrier, awb: parcel.trackingNumber, trackingUrl: parcel.trackingUrl })
      .returning({ id: schema.fulfillments.id });
    if (!f) throw new Error("Conflict: The shipment could not be created");
    for (const line of lines) {
      await tx.insert(schema.fulfillmentItems).values({ tenantId: ctx.tenantId, fulfillmentId: f.id, ...line });
      await tx
        .update(schema.orderItems)
        .set({ fulfilledQty: sql`${schema.orderItems.fulfilledQty} + ${line.quantity}` })
        .where(and(eq(schema.orderItems.tenantId, ctx.tenantId), eq(schema.orderItems.id, line.orderItemId)));
    }
    const txRt = { ...rt, _db: { db: tx } } as unknown as Runtime;
    await transitionFulfillment(
      txRt,
      ctx,
      f.id,
      { type: "fulfillment.create_label", carrier, awb: parcel.trackingNumber ?? undefined, trackingUrl: parcel.trackingUrl ?? undefined },
      tx,
      { notify: false },
    );
    await applyCourierProgress(txRt, ctx, tx, { orderId: row.orderId, fulfillmentId: f.id, target: "in_transit", notify: true, hasScans: false });
    await tx.update(sh).set({ fulfillmentId: f.id }).where(and(eq(sh.tenantId, ctx.tenantId), eq(sh.id, recorded.id)));
    return true;
  });
}

const HOLDS: Record<string, string> = {
  out_of_stock: "out of stock",
  payment_required: "payment needed at the supplier",
  subscription_required: "supplier subscription needed",
  label_issue: "label problem",
  invalid_address: "invalid address",
  customs_information_required: "customs information needed",
  internal_review: "under review",
};

async function applyReport(rt: Runtime, ctx: TenantContext, row: Row, report: SupplierOrderReport) {
  for (const parcel of report.shipments) await applyParcel(rt, ctx, row, parcel);
  const name = SUPPLIER_NAMES[row.provider as SupplierId];
  const old = !!row.sentAt && Date.now() - row.sentAt.getTime() > GIVE_UP_MS;
  const patch: Partial<typeof so.$inferInsert> = { supplierStatus: report.status, updatedAt: new Date(), nextPollAt: old ? null : new Date(Date.now() + POLL_MS) };
  if (report.state === "completed") Object.assign(patch, { status: "completed", problem: null, nextPollAt: null });
  else if (report.state === "cancelled") Object.assign(patch, { status: "cancelled", problem: `${name} cancelled this order`, nextPollAt: null });
  // Refused after acceptance: nothing will ship, and a retry is a new request.
  else if (report.state === "declined") Object.assign(patch, { status: "failed", problem: `${name} declined this order`, revision: row.revision + 1, request: null, externalOrderId: null, nextPollAt: null });
  else if (report.holds.length) patch.problem = `On hold at ${name}: ${report.holds.map((h) => HOLDS[h] ?? h).join(", ")}`;
  else if (!row.cancelRequested) patch.problem = null;
  await withTenant(rt._db.db, ctx.tenantId, (tx) => tx.update(so).set(patch).where(where(ctx.tenantId, row.id)));
}

/** Asks the supplier about sent orders. Keeps working after the app is switched off, so nothing is left half way. */
export async function pollSupplierOrders(
  db: Db,
  tenantId: string,
  provider: SupplierId,
  access: SupplierAccess,
  deps: OrderDeps = {},
  only?: string,
): Promise<number> {
  const rows = await withTenant(db, tenantId, (tx) =>
    tx
      .select()
      .from(so)
      .where(and(eq(so.tenantId, tenantId), eq(so.provider, provider), eq(so.status, "sent"), only ? eq(so.id, only) : lte(so.nextPollAt, new Date())))
      .orderBy(asc(so.nextPollAt))
      .limit(POLL_BATCH),
  );
  const rt = workerRuntime(db, deps.jobs);
  const ctx = systemContext(tenantId);
  let checked = 0;
  for (const row of rows) {
    // A key switched between test and live cannot see the other side's orders.
    if (row.test !== access.client.test) continue;
    try {
      await applyReport(rt, ctx, row, await access.client.getOrder(row.externalOrderId ?? ""));
      checked += 1;
    } catch (err) {
      if (!(err instanceof SupplierError)) {
        // One order that cannot be updated must not stop the others.
        const problem = `The shipment could not be recorded: ${err instanceof Error ? err.message : "unknown error"}`.slice(0, 300);
        await withTenant(db, tenantId, (tx) => tx.update(so).set({ problem, nextPollAt: minutes(60), updatedAt: new Date() }).where(where(tenantId, row.id)));
        continue;
      }
      const gone = err.kind === "not_found" && row.test;
      await withTenant(db, tenantId, (tx) =>
        tx
          .update(so)
          .set(gone ? { nextPollAt: null, supplierStatus: "Expired", problem: "Test order expired at the supplier", updatedAt: new Date() } : { nextPollAt: minutes(60) })
          .where(where(tenantId, row.id)),
      );
      if (err.kind === "rate_limit" || err.kind === "auth") break;
    }
  }
  return checked;
}

/** One store, one supplier: everything the sweep does. */
export async function processSupplierStore(db: Db, tenantId: string, provider: SupplierId, deps: OrderDeps = {}) {
  const access = await withTenant(db, tenantId, (tx) => readAccess(tx, tenantId, provider, deps));
  if (!access) return { routed: 0, sent: 0, checked: 0 };
  const routed = await routeSupplierOrders(db, tenantId, provider, access);
  await followOrders(db, tenantId, provider, access);
  const sent = await sendQueued(db, tenantId, provider, access);
  await passCancellations(db, tenantId, provider, access);
  const checked = await pollSupplierOrders(db, tenantId, provider, access, deps);
  return { routed, sent, checked };
}

/** Which of the store's supplier apps have anything to do at all. */
export async function storeSuppliers(db: Db, tenantId: string, providers: readonly SupplierId[]): Promise<SupplierId[]> {
  return withTenant(db, tenantId, async (tx) => {
    const found: SupplierId[] = [];
    for (const provider of providers) {
      if ((await readActiveApp(tx, tenantId, provider)).active) found.push(provider);
      else {
        const [open] = await tx.select({ id: so.id }).from(so).where(and(eq(so.tenantId, tenantId), eq(so.provider, provider), eq(so.status, "sent"))).limit(1);
        if (open) found.push(provider);
      }
    }
    return found;
  });
}

// ---- Actions a person takes on the app page ----------------------------------------------------------------------------

export async function listSupplierOrders(rt: Runtime, ctx: TenantContext, input: { provider: SupplierId; view: "all" | "problems" | "waiting" }) {
  assertPermission(ctx, "orders.read");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const filter =
      input.view === "waiting"
        ? eq(so.status, "pending_approval")
        : input.view === "problems"
          ? or(eq(so.status, "failed"), and(sql`${so.problem} is not null`, inArray(so.status, ["sent", "cancelled"])))
          : undefined;
    const rows = await tx
      .select({ row: so, number: schema.orders.number })
      .from(so)
      .innerJoin(schema.orders, and(eq(schema.orders.tenantId, so.tenantId), eq(schema.orders.id, so.orderId)))
      .where(and(eq(so.tenantId, ctx.tenantId), eq(so.provider, input.provider), filter))
      .orderBy(desc(so.createdAt))
      .limit(100);
    const parcels = rows.length
      ? await tx
          .select()
          .from(schema.supplierShipments)
          .where(and(eq(schema.supplierShipments.tenantId, ctx.tenantId), inArray(schema.supplierShipments.supplierOrderId, rows.map((r) => r.row.id))))
      : [];
    return rows.map(({ row, number }) => ({
      id: row.id,
      orderId: row.orderId,
      orderNumber: String(number),
      status: row.status as "pending_approval" | "queued" | "sending" | "sent" | "completed" | "failed" | "cancelled",
      test: row.test,
      problem: row.problem,
      supplierStatus: row.supplierStatus,
      externalOrderId: row.externalOrderId,
      items: row.items.map((i) => ({ title: i.title, sku: i.sku, quantity: i.quantity })),
      tracking: parcels.filter((p) => p.supplierOrderId === row.id).map((p) => ({ number: p.trackingNumber, url: p.trackingUrl })),
      createdAt: row.createdAt.toISOString(),
    }));
  });
}

async function ownRow(tx: Db, ctx: TenantContext, id: string): Promise<Row> {
  const [row] = await tx.select().from(so).where(where(ctx.tenantId, id)).for("update");
  if (!row) throw new Error("Not Found: Supplier order not found");
  return row;
}

async function kick(rt: Runtime, ctx: TenantContext) {
  const { QUEUE_NAMES } = await import("@bs/db");
  await rt._jobs?.send(QUEUE_NAMES.SUPPLIER_SWEEP, { tenantId: ctx.tenantId });
}

async function queue(rt: Runtime, ctx: TenantContext, id: string, from: Row["status"][], action: string) {
  assertPermission(ctx, "orders.write");
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const row = await ownRow(tx, ctx, id);
    if (!from.includes(row.status) || (row.status === "cancelled" && row.externalOrderId)) throw new Error("Conflict: This supplier order cannot be sent now");
    const [order] = await tx
      .select({ status: schema.orders.status, paymentStatus: schema.orders.paymentStatus })
      .from(schema.orders)
      .where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, row.orderId)));
    if (!order || order.status === "cancelled" || order.paymentStatus === "refunded") throw new Error("Precondition: This order is cancelled or refunded");
    await tx
      .update(so)
      .set({ status: "queued", problem: null, attempts: 0, nextAttemptAt: null, approvedBy: ctx.actor.type === "staff" ? ctx.actor.userId : null, updatedAt: new Date() })
      .where(where(ctx.tenantId, id));
    await supplierAudit(tx, ctx, `${row.provider}.${action}`, "order", row.orderId, { supplierOrderId: id });
  });
  await kick(rt, ctx);
  return { success: true as const };
}

/** Approving is the merchant's decision to spend money, including on unpaid or cash on delivery orders. */
export const approveSupplierOrder = (rt: Runtime, ctx: TenantContext, id: string) => queue(rt, ctx, id, ["pending_approval"], "order_approved");
export const retrySupplierOrder = (rt: Runtime, ctx: TenantContext, id: string) => queue(rt, ctx, id, ["failed", "cancelled"], "order_retried");

/** Not sent yet: drop it. Sent: ask the supplier to cancel. */
export async function cancelSupplierOrder(rt: Runtime, ctx: TenantContext, id: string, deps: SupplierDeps = {}) {
  assertPermission(ctx, "orders.write");
  const sent = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const row = await ownRow(tx, ctx, id);
    if (row.status === "sent") return row;
    if (row.status !== "pending_approval" && row.status !== "failed" && row.status !== "queued") throw new Error("Conflict: This supplier order cannot be cancelled now");
    await tx.update(so).set({ status: "cancelled", problem: "Not sent: stopped by your team", updatedAt: new Date() }).where(where(ctx.tenantId, id));
    await supplierAudit(tx, ctx, `${row.provider}.order_stopped`, "order", row.orderId, { supplierOrderId: id });
    return null;
  });
  if (sent) {
    const access = await withTenant(rt._db.db, ctx.tenantId, (tx) => readAccess(tx, ctx.tenantId, sent.provider as SupplierId, deps));
    if (!access) throw new Error("Precondition: Add the API key first");
    const done = await cancelAtSupplier(rt._db.db, ctx.tenantId, sent, access, "Cancelled by your team");
    await withTenant(rt._db.db, ctx.tenantId, (tx) => supplierAudit(tx, ctx, `${sent.provider}.order_cancel_requested`, "order", sent.orderId, { supplierOrderId: id, cancelled: done }));
    if (!done) throw new Error("Precondition: The supplier did not cancel this order");
  }
  return { success: true as const };
}
