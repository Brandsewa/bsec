/**
 * Dropship (ADR-080, plan section 7). The reseller buys stock first (an ordinary B2B order), the seller holds it, and each
 * paid customer order becomes a dispatch: a request to send held units, paid from the reseller's courier balance. A
 * dispatch is not a sale, so revenue is counted once.
 */
import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { schema, withTenant, type Db } from "@bs/db";
import type { CourierRates, MarketplaceTerms } from "@bs/contracts";
import { assertPermission, type TenantContext } from "../context.ts";
import type { Runtime } from "../runtime.ts";
import { invalidateCache } from "../cache-invalidation.ts";
import { advanceAdminOrder, shipAdminOrderItems } from "../orders/manual-lifecycle.ts";
import { assertB2bDispatchAllowed } from "../b2b/money.ts";
import { workerRuntime } from "../suppliers/common.ts";
import { toCountryCode } from "../orders/shipping-rules.ts";
import { assertMarketplaceActive, bad, dbOf, inStore, notFound, precondition, writeAudit, type Tx } from "./common.ts";
import { courierBalance, dropshipOpen } from "./open-items.ts";

type DispatchLine = typeof schema.marketplaceDispatches.$inferSelect["lines"][number];
const members = schema.marketplaceMemberships;
const held = schema.marketplaceHeldStock;
const entries = schema.marketplaceCourierEntries;
const dispatches = schema.marketplaceDispatches;
const dropship = schema.marketplaceDropshipVariants;
const items = schema.marketplaceListingProducts;
const PAID = ["captured", "paid", "partially_refunded"];
/** A refund that is promised, on its way or paid. */
const REFUNDING = ["pending", "processing", "succeeded", "processed"];
const STOPPED = ["cancelled", "returned"];
const DEFAULT_GRAMS = 500;
const SENT = ["shipped", "delivered", "returned"];
const HOLD_CARRIER = "Held for dropship";
const CLAIM_MS = 10 * 60_000;

/** One charge per parcel: the base covers the first 500 g, each further 500 g (or part) adds the extra. */
export function courierCharge(rates: CourierRates, grams: number, sameState: boolean): number {
  const rate = sameState ? rates.sameState : rates.otherState;
  return rate.base + Math.ceil(Math.max(0, grams - DEFAULT_GRAMS) / DEFAULT_GRAMS) * rate.perExtra;
}

/** One lock per seller and reseller, so two actions cannot both spend the same money or units. */
const lockPair = (tx: Tx, sellerId: string, resellerId: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`dropship:${sellerId}:${resellerId}`}))`);

/** A suspended seller takes no new money and no new parcel requests. A reseller sees only approved sellers. */
async function sellerApproved(tx: Tx, sellerId: string): Promise<boolean> {
  const s = schema.marketplaceSellers;
  const [row] = await tx.select({ status: s.status }).from(s).where(and(eq(s.tenantId, sellerId), eq(s.status, "approved"))).limit(1);
  return Boolean(row);
}

/** The same money reported twice is one payment. */
async function assertNewReference(tx: Tx, sellerId: string, resellerId: string, kind: "deposit" | "refund", reference: string) {
  const [row] = await tx.select({ id: entries.id }).from(entries).where(and(eq(entries.tenantId, sellerId), eq(entries.resellerTenantId, resellerId), eq(entries.kind, kind), ne(entries.status, "rejected"), sql`lower(${entries.reference}) = lower(${reference})`)).limit(1);
  if (row) throw new Error("Conflict: a payment with this reference is already recorded");
}

/** Fulfillments of an order other than the hold itself: the goods left some other way. */
async function sentOtherwise(tx: Tx, tenantId: string, orderIds: string[]): Promise<Set<string>> {
  if (orderIds.length === 0) return new Set();
  const ff = schema.fulfillments;
  const rows = await tx.select({ orderId: ff.orderId }).from(ff).where(and(eq(ff.tenantId, tenantId), inArray(ff.orderId, orderIds), ne(ff.status, "cancelled"), sql`coalesce(${ff.carrier}, '') <> ${HOLD_CARRIER}`));
  return new Set(rows.map((r) => r.orderId));
}

async function dropshipMember(tx: Tx, sellerId: string, resellerId: string) {
  const [row] = await tx.select().from(members).where(and(eq(members.tenantId, sellerId), eq(members.resellerTenantId, resellerId), eq(members.mode, "dropship"))).limit(1);
  return row ?? null;
}

async function listingTerms(tx: Tx, sellerId: string, listingId: string): Promise<Partial<MarketplaceTerms>> {
  const l = schema.marketplaceListings;
  const [row] = await tx.select({ terms: l.terms }).from(l).where(and(eq(l.tenantId, sellerId), eq(l.id, listingId))).limit(1);
  return (row?.terms ?? {}) as Partial<MarketplaceTerms>;
}

// ---- Seller: hold bought stock ------------------------------------------------------------------------------------------

/**
 * The reseller's paid purchase stays with the seller. The order is completed (stock leaves the seller's inventory and it
 * is invoiced, exactly as a delivery) and the units are recorded as held for that reseller.
 */
export async function holdStock(rt: Runtime, ctx: TenantContext, input: { b2bOrderId: string }): Promise<{ units: number }> {
  assertPermission(ctx, "orders.write");
  const found = await inStore(rt, ctx.tenantId, async (tx) => {
    await assertMarketplaceActive(tx, ctx.tenantId);
    const o = schema.b2bOrders;
    const [order] = await tx.select().from(o).where(and(eq(o.tenantId, ctx.tenantId), eq(o.id, input.b2bOrderId))).limit(1);
    if (!order?.orderId) throw precondition("The reseller has not paid this order yet");
    const [member] = await tx.select().from(members).where(and(eq(members.tenantId, ctx.tenantId), eq(members.companyId, order.companyId), eq(members.mode, "dropship"))).limit(1);
    if (!member || (member.termsAcceptedAt && order.createdAt < member.termsAcceptedAt)) throw bad("This is not a dropship order");
    if ((await sentOtherwise(tx, ctx.tenantId, [order.orderId])).size) throw precondition("These goods have already been sent, so they cannot be held");
    await assertB2bDispatchAllowed(tx, ctx.tenantId, order.orderId);
    const [done] = await tx.select({ id: held.id }).from(held).where(and(eq(held.tenantId, ctx.tenantId), eq(held.b2bOrderId, order.id))).limit(1);
    if (done) throw new Error("Conflict: this order is already held");
    return { order, member, orderId: order.orderId };
  });
  await advanceAdminOrder(rt, ctx, { id: found.orderId, to: "delivered", carrier: HOLD_CARRIER });
  return inStore(rt, ctx.tenantId, async (tx) => {
    const lines = await tx.select().from(schema.orderItems).where(and(eq(schema.orderItems.tenantId, ctx.tenantId), eq(schema.orderItems.orderId, found.orderId)));
    const rows = new Map<string, { title: string; quantity: number; productId: string }>();
    for (const line of lines) {
      if (!line.variantId) continue;
      const [v] = await tx.select({ productId: schema.variants.productId }).from(schema.variants).where(and(eq(schema.variants.tenantId, ctx.tenantId), eq(schema.variants.id, line.variantId))).limit(1);
      const title = line.variantTitle && line.variantTitle !== "Default Title" ? `${line.productTitle} (${line.variantTitle})` : line.productTitle;
      const old = rows.get(line.variantId);
      rows.set(line.variantId, { title, productId: v?.productId ?? "", quantity: (old?.quantity ?? 0) + line.quantity });
    }
    let units = 0;
    for (const [variantId, r] of rows) {
      const [rule] = await tx.select({ days: items.storageDays, warn: items.warnDays }).from(items).where(and(eq(items.tenantId, ctx.tenantId), eq(items.listingId, found.member.listingId), eq(items.productId, r.productId))).limit(1);
      const heldUntil = rule?.days ? new Date(Date.now() + rule.days * 86_400_000).toISOString().slice(0, 10) : null;
      await tx.insert(held).values({ tenantId: ctx.tenantId, resellerTenantId: found.member.resellerTenantId, b2bOrderId: input.b2bOrderId, variantId, title: r.title, quantity: r.quantity, remaining: r.quantity, heldUntil, warnDays: rule?.warn ?? null }).onConflictDoNothing();
      units += r.quantity;
    }
    await writeAudit(tx, ctx, "marketplace.stock_held", input.b2bOrderId, { units, resellerTenantId: found.member.resellerTenantId });
    return { units };
  });
}

export async function setStorage(rt: Runtime, ctx: TenantContext, input: { listingProductId: string; storageDays: number | null; warnDays: number | null }): Promise<{ ok: true }> {
  assertPermission(ctx, "products.write");
  await inStore(rt, ctx.tenantId, async (tx) => {
    const [row] = await tx.update(items).set({ storageDays: input.storageDays, warnDays: input.warnDays }).where(and(eq(items.tenantId, ctx.tenantId), eq(items.id, input.listingProductId))).returning({ id: items.id });
    if (!row) throw notFound("Product");
    await writeAudit(tx, ctx, "marketplace.storage_set", row.id, { storageDays: input.storageDays, warnDays: input.warnDays });
  });
  return { ok: true };
}

// ---- Courier balance ----------------------------------------------------------------------------------------------------

/** The reseller says they paid the seller (bank or UPI). It counts once the seller confirms. */
export async function addDeposit(rt: Runtime, ctx: TenantContext, input: { sellerId: string; amount: number; reference: string }): Promise<{ ok: true }> {
  assertPermission(ctx, "products.write");
  if (!Number.isInteger(input.amount) || input.amount < 100) throw bad("Enter the amount you paid");
  if (!input.reference.trim()) throw bad("Enter the payment reference");
  await inStore(rt, ctx.tenantId, async (tx) => {
    await assertMarketplaceActive(tx, ctx.tenantId);
    const member = await dropshipMember(tx, input.sellerId, ctx.tenantId);
    if (!member) throw precondition("Join this seller for dropship first");
    const reference = input.reference.trim().slice(0, 100);
    await lockPair(tx, input.sellerId, ctx.tenantId);
    // A suspended or blocking seller takes no new money, except what is owed to them.
    const open = await dropshipOpen(tx, input.sellerId, ctx.tenantId);
    const owed = Math.max(0, -open.balance - open.pending);
    if (input.amount > owed) {
      if (!(await sellerApproved(tx, input.sellerId))) throw precondition("This seller is not selling on the marketplace right now");
      if (member.status !== "active" && !open.units) throw precondition("Join this seller for dropship first");
    }
    await assertNewReference(tx, input.sellerId, ctx.tenantId, "deposit", reference);
    await tx.insert(entries).values({ tenantId: input.sellerId, resellerTenantId: ctx.tenantId, kind: "deposit", amount: input.amount, status: "pending", reference });
    await writeAudit(tx, ctx, "marketplace.deposit_reported", input.sellerId, { amount: input.amount });
  });
  return { ok: true };
}

export async function decideDeposit(rt: Runtime, ctx: TenantContext, input: { id: string; decision: "confirm" | "reject" }): Promise<{ ok: true }> {
  assertPermission(ctx, "orders.write");
  await inStore(rt, ctx.tenantId, async (tx) => {
    const [row] = await tx
      .update(entries)
      .set({ status: input.decision === "confirm" ? "confirmed" : "rejected" })
      .where(and(eq(entries.tenantId, ctx.tenantId), eq(entries.id, input.id), eq(entries.kind, "deposit"), eq(entries.status, "pending")))
      .returning({ id: entries.id });
    if (!row) throw new Error("Conflict: this payment was already answered");
    await writeAudit(tx, ctx, `marketplace.deposit_${input.decision}ed`, row.id, {});
  });
  return { ok: true };
}

/** Money the seller has paid back from the courier balance. */
export async function refundBalance(rt: Runtime, ctx: TenantContext, input: { resellerId: string; amount: number; reference: string }): Promise<{ ok: true }> {
  assertPermission(ctx, "orders.write");
  if (!Number.isInteger(input.amount) || input.amount < 1) throw bad("Enter the amount you paid back");
  if (!input.reference.trim()) throw bad("Enter the payment reference");
  await inStore(rt, ctx.tenantId, async (tx) => {
    await lockPair(tx, ctx.tenantId, input.resellerId);
    const reference = input.reference.trim().slice(0, 100);
    await assertNewReference(tx, ctx.tenantId, input.resellerId, "refund", reference);
    const { balance } = await courierBalance(tx, ctx.tenantId, input.resellerId);
    if (input.amount > balance) throw precondition("That is more than the balance");
    await tx.insert(entries).values({ tenantId: ctx.tenantId, resellerTenantId: input.resellerId, kind: "refund", amount: input.amount, status: "confirmed", reference });
    await writeAudit(tx, ctx, "marketplace.deposit_refunded", input.resellerId, { amount: input.amount });
  });
  return { ok: true };
}

// ---- Customer orders to dispatches --------------------------------------------------------------------------------------

/** True when a cart or order holds goods a seller ships, which must be paid online. */
export async function hasDropshipVariants(tx: Tx, tenantId: string, variantIds: string[]): Promise<boolean> {
  if (variantIds.length === 0) return false;
  const [row] = await tx.select({ id: dropship.variantId }).from(dropship).where(and(eq(dropship.tenantId, tenantId), inArray(dropship.variantId, variantIds))).limit(1);
  return Boolean(row);
}

/** For the checkout page: whether cash on delivery must not be offered for this cart. */
export async function cartNeedsOnlinePayment(rt: Runtime, tenantId: string, variantIds: string[]): Promise<boolean> {
  return withTenant(dbOf(rt), tenantId, (tx) => hasDropshipVariants(tx, tenantId, variantIds));
}

type SweepLog = { error(obj: object, msg: string): void };

type Units = Array<{ orderItemId: string; title: string; quantity: number }>;
type Declined = typeof schema.marketplaceDispatches.$inferSelect["declined"];
type Refunds = { at: Date; total: number; ids: Set<string> };

/**
 * Units are left out because of a refund. If one of the refunds the choice was made on is cancelled or fails, the choice
 * no longer holds and the units are asked about again.
 */
const stillStands = (e: Declined[number], refunds: Refunds | undefined, paymentStatus: string) =>
  (refunds !== undefined || paymentStatus === "partially_refunded") && (e.refunds ?? []).every((id) => refunds?.ids.has(id));

interface AllocatedOrder {
  sellerId: string;
  order: typeof schema.orders.$inferSelect;
  /** What the seller is to be asked for now. */
  lines: DispatchLine[];
  own: Units;
  /** Held by a seller who cannot be asked right now. */
  waiting: Units;
  /** Held, on a partly refunded order: the reseller says what still has to go. */
  review: Units;
  /** Held units the reseller is leaving out as refunded. */
  declined: Declined;
  partly: boolean;
  /** Whether an earlier choice to leave units out still holds. */
  stands: (e: Declined[number]) => boolean;
}

/**
 * For each of these orders with a refund: when the last one was opened, and how much in all. A refund is an amount, so
 * it does not say which units it covers.
 */
async function orderRefunds(tx: Tx, tenantId: string, orderIds: string[]): Promise<Map<string, Refunds>> {
  const found = new Map<string, Refunds>();
  if (orderIds.length === 0) return found;
  const r = schema.refunds;
  const rows = await tx.select({ id: r.id, orderId: r.orderId, createdAt: r.createdAt, amount: r.amount }).from(r).where(and(eq(r.tenantId, tenantId), inArray(r.orderId, orderIds), inArray(r.status, REFUNDING)));
  for (const row of rows) {
    const known = found.get(row.orderId);
    found.set(row.orderId, { at: known && known.at > row.createdAt ? known.at : row.createdAt, total: (known?.total ?? 0) + Number(row.amount), ids: (known?.ids ?? new Set<string>()).add(row.id) });
  }
  return found;
}

/**
 * Splits each paid, unsent order between the seller and the reseller. A seller is asked only for units it holds and has
 * not already been asked for, oldest order first; whatever is over (`own`) is the reseller's to send.
 */
/** The reseller chose to send none of these units. Such a row is cancelled with nothing in it. */
const sendsNothing = (d: typeof dispatches.$inferSelect) => d.status === "cancelled" && d.lines.length === 0;
/** A withdrawn request forgets what was left out; anything else keeps it. */
const keepsDeclined = (d: typeof dispatches.$inferSelect) => d.status !== "cancelled" || sendsNothing(d);

async function allocate(tx: Tx, resellerId: string, variants: Array<typeof dropship.$inferSelect>, mine: Array<typeof dispatches.$inferSelect>, approved?: { orderId: string; units: Map<string, number> }) {
  const byMine = new Map(variants.map((v) => [v.variantId, v]));
  const o = schema.orders;
  const i = schema.orderItems;
  if (byMine.size === 0) return [];
  const open = await tx
    .select({ order: o, item: i, grams: schema.variants.weightGrams })
    .from(i)
    .innerJoin(o, and(eq(o.tenantId, i.tenantId), eq(o.id, i.orderId)))
    .innerJoin(schema.variants, and(eq(schema.variants.tenantId, i.tenantId), eq(schema.variants.id, i.variantId)))
    .where(and(eq(i.tenantId, resellerId), inArray(i.variantId, [...byMine.keys()]), inArray(o.paymentStatus, PAID), sql`${i.fulfilledQty} < ${i.quantity}`, sql`${o.status} not in ('cancelled', 'returned')`))
    .orderBy(asc(o.placedAt))
    .limit(500);

  // Lots, oldest first. A lot serves only orders made after it was held: an earlier one is the reseller's to send, and
  // may be packed already.
  const lots = (await tx.select().from(held).where(and(eq(held.resellerTenantId, resellerId), ne(held.remaining, 0))).orderBy(asc(held.createdAt))).map((l) => ({ key: `${l.tenantId}:${l.variantId}`, at: l.createdAt, left: l.remaining }));
  const takeFrom = (key: string, wanted: number, madeAt: Date | null) => {
    let got = 0;
    for (const lot of lots) {
      if (lot.key !== key || (madeAt && lot.at > madeAt)) continue;
      const n = Math.min(wanted - got, lot.left);
      lot.left -= n;
      got += n;
    }
    return got;
  };
  // A seller who is not listed, or a pair that has ended with nothing held, is asked for nothing.
  const eligible = new Map<string, boolean>();
  for (const sellerId of new Set(variants.map((v) => v.sellerTenantId))) {
    const member = await dropshipMember(tx, sellerId, resellerId);
    // After a block or a leave, units already paid for still go out.
    const served = member && (member.status === "active" || (await dropshipOpen(tx, sellerId, resellerId)).units > 0);
    eligible.set(sellerId, Boolean(served) && (await sellerApproved(tx, sellerId)));
  }
  // Units already asked for: waiting ones are still in the held count, shipped ones are not yet on the order.
  const asked = new Map<string, number>();
  for (const d of mine) {
    const unapplied = SENT.includes(d.status) && !d.applied;
    if (d.status !== "requested" && !unapplied) continue;
    for (const l of d.lines) {
      asked.set(l.orderItemId, (asked.get(l.orderItemId) ?? 0) + l.quantity);
      if (d.status === "requested") takeFrom(`${d.tenantId}:${l.variantId}`, l.quantity, null);
    }
  }

  const refunds = await orderRefunds(tx, resellerId, [...new Set(open.map((r) => r.order.id))]);
  const declined = new Map<string, number>();
  for (const d of mine) {
    const order = open.find((r) => r.order.id === d.resellerOrderId)?.order;
    if (!order || !keepsDeclined(d)) continue;
    for (const l of d.declined) if (stillStands(l, refunds.get(order.id), order.paymentStatus)) declined.set(l.orderItemId, (declined.get(l.orderItemId) ?? 0) + l.quantity);
  }
  const groups = new Map<string, AllocatedOrder>();
  for (const row of open) {
    const v = byMine.get(row.item.variantId as string);
    if (!v) continue;
    const refund = refunds.get(row.order.id);
    // All the money is going back, so nothing is left to send.
    if (refund && refund.total >= row.order.grandTotal) continue;
    const partly = refund !== undefined || row.order.paymentStatus === "partially_refunded";
    const key = `${v.sellerTenantId}:${row.order.id}`;
    const group = groups.get(key) ?? { sellerId: v.sellerTenantId, order: row.order, lines: [], own: [], waiting: [], review: [], declined: [], partly, stands: (e: Declined[number]) => stillStands(e, refund, row.order.paymentStatus) };
    groups.set(key, group);
    const want = Math.max(0, row.item.quantity - row.item.fulfilledQty - (asked.get(row.item.id) ?? 0) - (declined.get(row.item.id) ?? 0));
    // One request per order and seller: once made, anything more on that order is not added to it.
    const closed = mine.some((d) => d.tenantId === v.sellerTenantId && d.resellerOrderId === row.order.id && d.status !== "cancelled");
    const lot = `${v.sellerTenantId}:${v.sellerVariantId}`;
    const title = row.item.productTitle;
    const orderItemId = row.item.id;
    // What the seller has for this line. On an order with a refund it stays set aside until the reseller chooses, so a
    // newer order cannot take it.
    const have = closed ? 0 : takeFrom(lot, want, row.order.createdAt);
    const chosen = partly && approved?.orderId === row.order.id ? (approved.units.get(orderItemId) ?? null) : null;
    if (partly && chosen === null) {
      if (have > 0) (eligible.get(v.sellerTenantId) ? group.review : group.waiting).push({ orderItemId, title, quantity: have });
      if (want > have) group.own.push({ orderItemId, title, quantity: want - have });
      continue;
    }
    const take = chosen === null ? have : Math.min(have, chosen);
    // A seller who cannot be asked takes no choice either.
    if (have > take && eligible.get(v.sellerTenantId)) group.declined.push({ orderItemId, quantity: have - take, refunds: [...(refund?.ids ?? [])] });
    if (take > 0 && !eligible.get(v.sellerTenantId)) {
      // The seller holds these, so the reseller cannot send them either.
      group.waiting.push({ orderItemId, title, quantity: take });
    } else if (take > 0) {
      group.lines.push({ variantId: v.sellerVariantId, orderItemId, title, quantity: take, weightGrams: row.grams ?? DEFAULT_GRAMS });
    }
    if (want > have) group.own.push({ orderItemId, title, quantity: want - have });
  }
  return [...groups.values()];
}

/** Records the request to the seller. A withdrawn one for the same order is used again. */
async function writeRequest(tx: Tx, resellerId: string, g: AllocatedOrder, mine: Array<typeof dispatches.$inferSelect>) {
  const existing = mine.find((d) => d.tenantId === g.sellerId && d.resellerOrderId === g.order.id);
  const a = (g.order.shippingAddress ?? {}) as Record<string, string>;
  const shipTo = {
    name: a.fullName ?? a.name ?? "",
    phone: a.phone ?? g.order.phone ?? "",
    address: [a.addressLine1, a.addressLine2].filter(Boolean).join(", "),
    city: a.city ?? "",
    state: a.state ?? "",
    pincode: a.pincode ?? "",
    country: toCountryCode(a.country) ?? "IN",
  };
  const declined = existing && sendsNothing(existing) ? [...existing.declined.filter(g.stands), ...g.declined] : g.declined;
  // The database's clock, so a later refund is always newer than the request.
  if (existing) await tx.update(dispatches).set({ status: "requested", shipTo, lines: g.lines, declined, updatedAt: sql`now()` }).where(and(eq(dispatches.tenantId, g.sellerId), eq(dispatches.id, existing.id)));
  else await tx.insert(dispatches).values({ tenantId: g.sellerId, resellerTenantId: resellerId, resellerOrderId: g.order.id, resellerOrderNumber: g.order.number, shipTo, lines: g.lines, declined });
}

/**
 * Runs as the reseller: asks each seller to send the units of paid orders that it holds, and withdraws requests for
 * orders that were cancelled. Safe to repeat: one dispatch per order and seller.
 */
export async function forwardOrders(db: Db, resellerId: string): Promise<{ requested: number; cancelled: number }> {
  return withTenant(db, resellerId, async (tx) => {
    // Two runs at once would update the same rows in different orders.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`dropship-forward:${resellerId}`}))`);
    const variants = await tx.select().from(dropship).where(eq(dropship.tenantId, resellerId));
    if (variants.length === 0) return { requested: 0, cancelled: 0 };
    const o = schema.orders;
    const i = schema.orderItems;
    let mine = await tx.select().from(dispatches).where(eq(dispatches.resellerTenantId, resellerId));

    // Withdraw requests that no longer match the order: it was stopped, refunded, or some of it was already sent.
    let cancelled = 0;
    const waiting = mine.filter((d) => d.status === "requested");
    if (waiting.length) {
      const ids = waiting.map((d) => d.resellerOrderId);
      const orders = await tx.select({ id: o.id, status: o.status, paymentStatus: o.paymentStatus }).from(o).where(and(eq(o.tenantId, resellerId), inArray(o.id, ids)));
      const lines = await tx.select({ id: i.id, quantity: i.quantity, fulfilledQty: i.fulfilledQty }).from(i).where(and(eq(i.tenantId, resellerId), inArray(i.orderId, ids)));
      const refunds = await orderRefunds(tx, resellerId, ids);
      for (const d of waiting) {
        const order = orders.find((x) => x.id === d.resellerOrderId);
        // A refund opened after the request may cover what was asked for; the reseller looks again.
        const since = (refunds.get(d.resellerOrderId)?.at.getTime() ?? 0) > d.updatedAt.getTime();
        const stillOwed = d.lines.every((l) => {
          const line = lines.find((x) => x.id === l.orderItemId);
          return line !== undefined && line.quantity - line.fulfilledQty >= l.quantity;
        });
        // So does a refund that fell through after units were left out of it.
        const lapsed = order !== undefined && d.declined.some((e) => !stillStands(e, refunds.get(d.resellerOrderId), order.paymentStatus));
        if (order && !STOPPED.includes(order.status) && order.paymentStatus !== "refunded" && stillOwed && !since && !lapsed) continue;
        await tx.update(dispatches).set({ status: "cancelled", updatedAt: new Date() }).where(and(eq(dispatches.tenantId, d.tenantId), eq(dispatches.id, d.id)));
        cancelled += 1;
      }
      if (cancelled) mine = await tx.select().from(dispatches).where(eq(dispatches.resellerTenantId, resellerId));
    }

    // Blocked or gone, with nothing held or on the way: these are ordinary products again, so cash on delivery works.
    for (const sellerId of new Set(variants.map((v) => v.sellerTenantId))) {
      const member = await dropshipMember(tx, sellerId, resellerId);
      if (member?.status === "active") continue;
      const open = await dropshipOpen(tx, sellerId, resellerId);
      if (!open.units && !open.parcels) await tx.delete(dropship).where(and(eq(dropship.tenantId, resellerId), eq(dropship.sellerTenantId, sellerId)));
    }

    let requested = 0;
    for (const g of await allocate(tx, resellerId, variants, mine)) {
      if (g.lines.length === 0) continue;
      await writeRequest(tx, resellerId, g, mine);
      requested += 1;
    }

    return { requested, cancelled };
  });
}

/**
 * For the order page: what a marketplace seller has of each line. `units` it is sending or is about to be asked to,
 * `waiting` it holds but cannot be asked for right now, `review` it holds on an order with a refund, `refunded` the
 * reseller left out of the request. The reseller ships only the rest.
 */
export async function getOrderSplit(rt: Runtime, ctx: TenantContext, input: { orderId: string }): Promise<{ lines: Array<{ orderItemId: string; units: number; waiting: number; review: number; refunded: number }> }> {
  assertPermission(ctx, "orders.read");
  return inStore(rt, ctx.tenantId, async (tx) => {
    const variants = await tx.select().from(dropship).where(eq(dropship.tenantId, ctx.tenantId));
    const mine = await tx.select().from(dispatches).where(and(eq(dispatches.resellerTenantId, ctx.tenantId)));
    const o = schema.orders;
    const [order] = await tx.select({ paymentStatus: o.paymentStatus }).from(o).where(and(eq(o.tenantId, ctx.tenantId), eq(o.id, input.orderId))).limit(1);
    const refunds = (await orderRefunds(tx, ctx.tenantId, [input.orderId])).get(input.orderId);
    const split = new Map<string, { orderItemId: string; units: number; waiting: number; review: number; refunded: number }>();
    const add = (kind: "units" | "waiting" | "review" | "refunded", lines: Array<{ orderItemId: string; quantity: number }>) => {
      for (const l of lines) {
        const row = split.get(l.orderItemId) ?? { orderItemId: l.orderItemId, units: 0, waiting: 0, review: 0, refunded: 0 };
        row[kind] += l.quantity;
        split.set(l.orderItemId, row);
      }
    };
    for (const d of mine) if (d.resellerOrderId === input.orderId && (d.status === "requested" || (SENT.includes(d.status) && !d.applied))) add("units", d.lines);
    for (const d of mine) if (d.resellerOrderId === input.orderId && keepsDeclined(d) && order) add("refunded", d.declined.filter((e) => stillStands(e, refunds, order.paymentStatus)));
    for (const g of await allocate(tx, ctx.tenantId, variants, mine)) {
      if (g.order.id !== input.orderId) continue;
      add("units", g.lines);
      add("waiting", g.waiting);
      add("review", g.review);
    }
    return { lines: [...split.values()] };
  });
}

/**
 * The reseller's choice on a partly refunded order: which of the held units the seller still sends. Once per order and
 * seller, like any request; what is left out stays the reseller's.
 */
export async function sendRefundedOrder(rt: Runtime, ctx: TenantContext, input: { orderId: string; lines: Array<{ orderItemId: string; units: number }> }): Promise<{ units: number }> {
  assertPermission(ctx, "orders.write");
  return inStore(rt, ctx.tenantId, async (tx) => {
    await assertMarketplaceActive(tx, ctx.tenantId);
    // The same lock as the scheduled run, so the two cannot both write the request.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`dropship-forward:${ctx.tenantId}`}))`);
    const variants = await tx.select().from(dropship).where(eq(dropship.tenantId, ctx.tenantId));
    const mine = await tx.select().from(dispatches).where(eq(dispatches.resellerTenantId, ctx.tenantId));
    const chosen = { orderId: input.orderId, units: new Map(input.lines.map((l) => [l.orderItemId, l.units])) };
    let units = 0;
    let settled = 0;
    for (const g of await allocate(tx, ctx.tenantId, variants, mine, chosen)) {
      if (g.order.id !== input.orderId || !g.partly || (g.lines.length === 0 && g.declined.length === 0)) continue;
      await writeRequest(tx, ctx.tenantId, g, mine);
      // Nothing to send: the request is closed at once, and only the record of what was left out stays.
      if (g.lines.length === 0) await tx.update(dispatches).set({ status: "cancelled" }).where(and(eq(dispatches.tenantId, g.sellerId), eq(dispatches.resellerTenantId, ctx.tenantId), eq(dispatches.resellerOrderId, g.order.id)));
      units += g.lines.reduce((n, l) => n + l.quantity, 0);
      settled += 1;
    }
    if (settled === 0) throw precondition("There is nothing the seller can be asked to send on this order");
    await writeAudit(tx, ctx, "marketplace.refunded_order_sent", input.orderId, { units });
    return { units };
  });
}

/** Puts shipments the seller reported onto the reseller's own orders, which emails the customer the tracking number. */
export async function applyShipments(rt: Runtime, resellerId: string, log?: SweepLog): Promise<{ applied: number }> {
  const ctx: TenantContext = { tenantId: resellerId, storeStatus: "live", actor: { type: "system" }, roles: [], permissions: ["orders.read", "orders.write"], requestId: crypto.randomUUID() };
  const waiting = await withTenant(dbOf(rt), resellerId, (tx) =>
    tx.select().from(dispatches).where(and(eq(dispatches.resellerTenantId, resellerId), inArray(dispatches.status, SENT), eq(dispatches.applied, false))).limit(100),
  );
  const where = (d: (typeof waiting)[number]) => and(eq(dispatches.tenantId, d.tenantId), eq(dispatches.id, d.id), eq(dispatches.applied, false));
  const set = (d: (typeof waiting)[number], values: { applied?: boolean; applyClaimedAt?: Date | null }) =>
    withTenant(dbOf(rt), resellerId, (tx) => tx.update(dispatches).set({ ...values, updatedAt: new Date() }).where(where(d)));
  let applied = 0;
  for (const d of waiting) {
    // Claimed first, so two runs at once cannot ship the same lines twice. An old claim is one whose run died.
    const claimed = await withTenant(dbOf(rt), resellerId, (tx) =>
      tx.update(dispatches).set({ applyClaimedAt: new Date() }).where(and(where(d), or(isNull(dispatches.applyClaimedAt), lt(dispatches.applyClaimedAt, new Date(Date.now() - CLAIM_MS))))).returning({ id: dispatches.id }),
    );
    if (claimed.length === 0) continue;
    try {
      const lines = await withTenant(dbOf(rt), resellerId, async (tx) => {
        const i = schema.orderItems;
        const o = schema.orders;
        const [order] = await tx.select({ status: o.status }).from(o).where(and(eq(o.tenantId, resellerId), eq(o.id, d.resellerOrderId))).limit(1);
        // An order stopped since the parcel left takes no shipment; the parcel row still shows what was sent.
        if (!order || STOPPED.includes(order.status)) return [];
        const rows = await tx.select().from(i).where(and(eq(i.tenantId, resellerId), eq(i.orderId, d.resellerOrderId)));
        return d.lines.flatMap((l) => {
          const row = rows.find((r) => r.id === l.orderItemId);
          const quantity = row ? Math.min(l.quantity, row.quantity - row.fulfilledQty) : 0;
          return quantity > 0 ? [{ orderItemId: l.orderItemId, quantity }] : [];
        });
      });
      if (lines.length) {
        await shipAdminOrderItems(rt, ctx, { id: d.resellerOrderId, items: lines, ...(d.carrier ? { carrier: d.carrier } : {}), ...(d.trackingNumber ? { awb: d.trackingNumber } : {}), ...(d.trackingUrl ? { trackingUrl: d.trackingUrl } : {}), notify: true });
        applied += 1;
      }
      await set(d, { applied: true });
    } catch (err) {
      // Left for the next run; the other parcels are not held up.
      await set(d, { applyClaimedAt: null });
      log?.error({ tenant_id: resellerId, dispatch_id: d.id, err }, "marketplace shipment could not be put on the order");
    }
  }
  // A delivered parcel completes the order only when every item has left and no other parcel is still out.
  const delivered = await withTenant(dbOf(rt), resellerId, async (tx) => {
    const o = schema.orders;
    const rows = await tx
      .select({ id: o.id })
      .from(dispatches)
      .innerJoin(o, and(eq(o.tenantId, resellerId), eq(o.id, dispatches.resellerOrderId)))
      .where(and(eq(dispatches.resellerTenantId, resellerId), eq(dispatches.status, "delivered"), eq(o.status, "fulfilled")))
      .limit(100);
    if (rows.length === 0) return [];
    const ids = [...new Set(rows.map((r) => r.id))];
    const parcels = await tx.select({ orderId: dispatches.resellerOrderId, status: dispatches.status, tracking: dispatches.trackingNumber }).from(dispatches).where(and(eq(dispatches.resellerTenantId, resellerId), inArray(dispatches.resellerOrderId, ids)));
    const ff = schema.fulfillments;
    const going = await tx.select({ orderId: ff.orderId, awb: ff.awb }).from(ff).where(and(eq(ff.tenantId, resellerId), inArray(ff.orderId, ids), sql`${ff.status} not in ('delivered', 'cancelled')`));
    return ids.filter((id) => {
      const mine = parcels.filter((p) => p.orderId === id);
      if (mine.some((p) => p.status === "requested" || p.status === "shipped")) return false;
      // Anything the reseller sent themselves is theirs to mark delivered.
      return going.filter((g) => g.orderId === id).every((g) => mine.some((p) => p.status === "delivered" && p.tracking === g.awb));
    });
  });
  for (const id of delivered) {
    await advanceAdminOrder(rt, ctx, { id, to: "delivered" }).catch((err: unknown) => log?.error({ tenant_id: resellerId, order_id: id, err }, "marketplace delivery could not be put on the order"));
  }
  return { applied };
}

/** The reseller's button: the same two steps the worker runs. */
export async function sendNow(rt: Runtime, ctx: TenantContext): Promise<{ requested: number }> {
  assertPermission(ctx, "orders.write");
  await inStore(rt, ctx.tenantId, (tx) => assertMarketplaceActive(tx, ctx.tenantId));
  const { requested } = await forwardOrders(dbOf(rt), ctx.tenantId);
  await applyShipments(rt, ctx.tenantId);
  return { requested };
}

export async function sweepDropship(db: Db, log: SweepLog, only?: string, jobs?: Parameters<typeof workerRuntime>[1]): Promise<{ stores: number; requested: number; applied: number }> {
  const stores = only
    ? [{ id: only }]
    : await db.select({ id: schema.tenants.id }).from(schema.tenants).where(eq(schema.tenants.status, "active"));
  const rt = workerRuntime(db, jobs);
  let requested = 0;
  let applied = 0;
  let done = 0;
  for (const store of stores) {
    try {
      // Only stores that dropship have anything to do. Install rows are under RLS, so each store is read as itself.
      const has = await withTenant(db, store.id, (tx) => tx.select({ id: dropship.variantId }).from(dropship).where(eq(dropship.tenantId, store.id)).limit(1));
      const unapplied = await withTenant(db, store.id, (tx) => tx.select({ id: dispatches.id }).from(dispatches).where(and(eq(dispatches.resellerTenantId, store.id), inArray(dispatches.status, SENT), eq(dispatches.applied, false))).limit(1));
      // A parcel delivered just before the last units went back still has to close the order.
      const o = schema.orders;
      const unclosed = await withTenant(db, store.id, (tx) => tx.select({ id: dispatches.id }).from(dispatches).innerJoin(o, and(eq(o.tenantId, store.id), eq(o.id, dispatches.resellerOrderId))).where(and(eq(dispatches.resellerTenantId, store.id), eq(dispatches.status, "delivered"), eq(o.status, "fulfilled"))).limit(1));
      if (has.length === 0 && unapplied.length === 0 && unclosed.length === 0) continue;
      requested += (await forwardOrders(db, store.id)).requested;
      applied += (await applyShipments(rt, store.id, log)).applied;
      done += 1;
    } catch (err) {
      log.error({ tenant_id: store.id, err }, "marketplace dropship sweep failed for a store");
    }
  }
  return { stores: done, requested, applied };
}

// ---- Seller: send parcels -----------------------------------------------------------------------------------------------

async function lockDispatch(tx: Tx, sellerId: string, id: string) {
  const [d] = await tx.select().from(dispatches).where(and(eq(dispatches.tenantId, sellerId), eq(dispatches.id, id))).for("update").limit(1);
  if (!d) throw notFound("Dispatch");
  return d;
}

/**
 * Records that the parcel left with any courier: takes the units from held stock (oldest first) and the courier charge
 * from the reseller's balance, together. Too little of either and nothing changes.
 */
export async function shipDispatch(rt: Runtime, ctx: TenantContext, input: { id: string; carrier: string; trackingNumber: string; trackingUrl?: string | undefined }): Promise<{ charge: number }> {
  assertPermission(ctx, "orders.write");
  if (!input.carrier.trim() || !input.trackingNumber.trim()) throw bad("Enter the courier and tracking number");
  if (input.trackingUrl && !/^https:\/\//i.test(input.trackingUrl)) throw bad("The tracking link must start with https://");
  return inStore(rt, ctx.tenantId, async (tx) => {
    await assertMarketplaceActive(tx, ctx.tenantId);
    const d = await lockDispatch(tx, ctx.tenantId, input.id);
    if (d.status !== "requested") throw new Error("Conflict: this parcel is no longer waiting");
    await lockPair(tx, ctx.tenantId, d.resellerTenantId);
    const member = await dropshipMember(tx, ctx.tenantId, d.resellerTenantId);
    if (!member) throw notFound("Reseller");
    const terms = await listingTerms(tx, ctx.tenantId, member.listingId);
    if (!terms.courier) throw precondition("Set your courier charges on the dropship list");
    const [seller] = await tx.select({ state: schema.marketplaceSellers.state }).from(schema.marketplaceSellers).where(eq(schema.marketplaceSellers.tenantId, ctx.tenantId)).limit(1);
    const sameState = (d.shipTo.state ?? "").trim().toLowerCase() === (seller?.state ?? "").trim().toLowerCase();
    // The seller's own product weights: the reseller's copy can be edited.
    const weights = await tx.select({ id: schema.variants.id, grams: schema.variants.weightGrams }).from(schema.variants).where(and(eq(schema.variants.tenantId, ctx.tenantId), inArray(schema.variants.id, d.lines.map((l) => l.variantId))));
    const grams = d.lines.reduce((n, l) => n + (weights.find((w) => w.id === l.variantId)?.grams ?? DEFAULT_GRAMS) * l.quantity, 0);
    const charge = courierCharge(terms.courier, grams, sameState);
    const { balance } = await courierBalance(tx, ctx.tenantId, d.resellerTenantId);
    if (charge > balance) throw precondition(`The reseller's courier balance is too low for this parcel (needs ₹${(charge / 100).toFixed(2)})`);

    for (const line of d.lines) {
      const lots = await tx.select().from(held).where(and(eq(held.tenantId, ctx.tenantId), eq(held.resellerTenantId, d.resellerTenantId), eq(held.variantId, line.variantId), ne(held.remaining, 0))).orderBy(asc(held.createdAt)).for("update");
      let wanted = line.quantity;
      for (const lot of lots) {
        const take = Math.min(wanted, lot.remaining);
        if (take === 0) break;
        await tx.update(held).set({ remaining: lot.remaining - take }).where(and(eq(held.tenantId, ctx.tenantId), eq(held.id, lot.id)));
        wanted -= take;
      }
      if (wanted > 0) throw precondition(`Not enough held stock of ${line.title} for this reseller`);
    }
    if (charge > 0) await tx.insert(entries).values({ tenantId: ctx.tenantId, resellerTenantId: d.resellerTenantId, kind: "charge", amount: charge, status: "confirmed", reference: d.resellerOrderNumber, dispatchId: d.id });
    await tx.update(dispatches).set({ status: "shipped", carrier: input.carrier.trim().slice(0, 80), trackingNumber: input.trackingNumber.trim().slice(0, 100), trackingUrl: input.trackingUrl?.trim() || null, charge, shippedAt: new Date(), updatedAt: new Date() }).where(and(eq(dispatches.tenantId, ctx.tenantId), eq(dispatches.id, d.id)));
    await writeAudit(tx, ctx, "marketplace.parcel_shipped", d.id, { charge });
    return { charge };
  });
}

/** Delivered, or returned to the seller: returned units go back to held stock and the return courier is charged. */
export async function finishDispatch(rt: Runtime, ctx: TenantContext, input: { id: string; outcome: "delivered" | "returned" }): Promise<{ ok: true }> {
  assertPermission(ctx, "orders.write");
  await inStore(rt, ctx.tenantId, async (tx) => {
    const d = await lockDispatch(tx, ctx.tenantId, input.id);
    if (d.status !== "shipped") throw new Error("Conflict: this parcel is not on its way");
    if (input.outcome === "returned") {
      for (const line of d.lines) {
        const lots = await tx.select().from(held).where(and(eq(held.tenantId, ctx.tenantId), eq(held.resellerTenantId, d.resellerTenantId), eq(held.variantId, line.variantId))).orderBy(desc(held.createdAt)).for("update");
        let back = line.quantity;
        for (const lot of lots) {
          const put = Math.min(back, lot.quantity - lot.remaining);
          if (put > 0) await tx.update(held).set({ remaining: lot.remaining + put }).where(and(eq(held.tenantId, ctx.tenantId), eq(held.id, lot.id)));
          back -= put;
        }
      }
      if (d.charge) await tx.insert(entries).values({ tenantId: ctx.tenantId, resellerTenantId: d.resellerTenantId, kind: "charge", amount: d.charge, status: "confirmed", reference: `Return of ${d.resellerOrderNumber}`, dispatchId: d.id });
    }
    await tx.update(dispatches).set({ status: input.outcome, updatedAt: new Date() }).where(and(eq(dispatches.tenantId, ctx.tenantId), eq(dispatches.id, d.id)));
    await writeAudit(tx, ctx, `marketplace.parcel_${input.outcome}`, d.id, {});
  });
  return { ok: true };
}

/**
 * The reseller says the unsold units are back with them, which ends the hold. Only they can: the units are paid for, so
 * the seller cannot clear them alone.
 */
export async function releaseStock(rt: Runtime, ctx: TenantContext, input: { sellerId: string }): Promise<{ units: number }> {
  assertPermission(ctx, "inventory.write");
  await inStore(rt, ctx.tenantId, (tx) => assertMarketplaceActive(tx, ctx.tenantId));
  // The hold is the seller's row, so it is changed as the seller (ADR-080).
  const units = await inStore(rt, input.sellerId, async (tx) => {
    await lockPair(tx, input.sellerId, ctx.tenantId);
    const open = await dropshipOpen(tx, input.sellerId, ctx.tenantId);
    if (open.parcels) throw precondition("Wait for the parcels that are waiting or on the way first");
    if (!open.units) throw precondition("This seller holds no stock for you");
    await tx.update(held).set({ remaining: 0 }).where(and(eq(held.tenantId, input.sellerId), eq(held.resellerTenantId, ctx.tenantId)));
    await tx.insert(schema.auditLogs).values({ tenantId: input.sellerId, actorType: "system", actorId: null, action: "marketplace.stock_released_by_reseller", targetType: "marketplace", targetId: ctx.tenantId, diff: { units: open.units } });
    return open.units;
  });
  await inStore(rt, ctx.tenantId, async (tx) => {
    // The seller no longer ships these, so they are ordinary products again (receiving a later purchase marks them anew).
    await tx.delete(dropship).where(and(eq(dropship.tenantId, ctx.tenantId), eq(dropship.sellerTenantId, input.sellerId)));
    await writeAudit(tx, ctx, "marketplace.stock_released", input.sellerId, { units });
  });
  return { units };
}

/** The units of a returned parcel: added to the reseller's own stock once, or noted as already there. */
export async function restockReturn(rt: Runtime, ctx: TenantContext, input: { id: string; add: boolean }): Promise<{ units: number }> {
  assertPermission(ctx, "inventory.write");
  const units = await inStore(rt, ctx.tenantId, async (tx) => {
    await assertMarketplaceActive(tx, ctx.tenantId);
    const [d] = await tx
      .update(dispatches)
      .set({ restocked: true, updatedAt: new Date() })
      .where(and(eq(dispatches.resellerTenantId, ctx.tenantId), eq(dispatches.id, input.id), eq(dispatches.status, "returned"), eq(dispatches.restocked, false)))
      .returning();
    if (!d) throw new Error("Conflict: this return is already dealt with");
    if (!input.add) return 0;
    const l = schema.locations;
    const [location] = await tx.select({ id: l.id }).from(l).where(eq(l.tenantId, ctx.tenantId)).orderBy(sql`${l.isDefault} desc, ${l.createdAt} asc`).limit(1);
    if (!location) throw precondition("Add a location to your store first");
    const levels = schema.inventoryLevels;
    const i = schema.orderItems;
    let total = 0;
    for (const line of d.lines) {
      const [item] = await tx.select({ variantId: i.variantId }).from(i).where(and(eq(i.tenantId, ctx.tenantId), eq(i.id, line.orderItemId))).limit(1);
      if (!item?.variantId) continue;
      await tx.insert(levels).values({ tenantId: ctx.tenantId, variantId: item.variantId, locationId: location.id, onHand: line.quantity }).onConflictDoUpdate({ target: [levels.tenantId, levels.variantId, levels.locationId], set: { onHand: sql`${levels.onHand} + ${line.quantity}`, updatedAt: new Date() } });
      await tx.insert(schema.inventoryMovements).values({ tenantId: ctx.tenantId, variantId: item.variantId, locationId: location.id, delta: line.quantity, reason: "return", referenceType: "marketplace_return", referenceId: d.id, note: `Parcel for order ${d.resellerOrderNumber} came back to the seller`, actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null });
      total += line.quantity;
    }
    await writeAudit(tx, ctx, "marketplace.return_restocked", d.id, { units: total });
    return total;
  });
  await invalidateCache(rt, ctx, { type: "markets_changed" });
  return { units };
}

// ---- What each side sees ------------------------------------------------------------------------------------------------

const heldView = (h: typeof held.$inferSelect) => {
  const warnFrom = h.heldUntil && h.warnDays ? new Date(Date.parse(h.heldUntil) - h.warnDays * 86_400_000).toISOString().slice(0, 10) : null;
  return { title: h.title, quantity: h.quantity, remaining: h.remaining, heldUntil: h.heldUntil, warning: h.remaining > 0 && warnFrom !== null && warnFrom <= new Date().toISOString().slice(0, 10) };
};
const dispatchView = (d: typeof dispatches.$inferSelect) => ({
  id: d.id,
  orderNumber: d.resellerOrderNumber,
  status: d.status as "requested" | "shipped" | "delivered" | "returned" | "cancelled",
  items: d.lines.map((l) => `${l.quantity} × ${l.title}`).join(", "),
  shipTo: d.shipTo,
  carrier: d.carrier,
  trackingNumber: d.trackingNumber,
  charge: d.charge === null ? null : Number(d.charge) * (d.status === "returned" ? 2 : 1),
  restocked: d.restocked,
  createdAt: d.createdAt.toISOString(),
});
const unitsText = (units: Array<{ title: string; quantity: number }>) => units.map((u) => `${u.quantity} × ${u.title}`).join(", ");
const entryView = (e: typeof entries.$inferSelect) => ({ id: e.id, kind: e.kind, amount: Number(e.amount), status: e.status, reference: e.reference, createdAt: e.createdAt.toISOString() });

export async function getDropshipOverview(rt: Runtime, ctx: TenantContext) {
  assertPermission(ctx, "products.read");
  return inStore(rt, ctx.tenantId, async (tx) => {
    await assertMarketplaceActive(tx, ctx.tenantId);
    const everyone = await tx.select().from(members).where(eq(members.mode, "dropship"));
    const all = [];
    for (const m of everyone) {
      if (m.status !== "active") {
        const open = await dropshipOpen(tx, m.tenantId, m.resellerTenantId);
        if (!open.units && !open.parcels && !open.balance && !open.pending) continue;
      }
      all.push(m);
    }
    const names = await tx.select({ id: schema.marketplaceSellers.tenantId, name: schema.marketplaceSellers.displayName }).from(schema.marketplaceSellers);

    const side = async (sellerId: string, resellerId: string) => ({
      ...(await courierBalance(tx, sellerId, resellerId)),
      reserved: (await tx.select({ lines: dispatches.lines }).from(dispatches).where(and(eq(dispatches.tenantId, sellerId), eq(dispatches.resellerTenantId, resellerId), eq(dispatches.status, "requested")))).reduce((n, d) => n + d.lines.reduce((m, l) => m + l.quantity, 0), 0),
      held: (await tx.select().from(held).where(and(eq(held.tenantId, sellerId), eq(held.resellerTenantId, resellerId))).orderBy(desc(held.createdAt)).limit(100)).map(heldView),
      dispatches: (await tx.select().from(dispatches).where(and(eq(dispatches.tenantId, sellerId), eq(dispatches.resellerTenantId, resellerId))).orderBy(desc(dispatches.createdAt)).limit(100)).filter((x) => !sendsNothing(x)).map(dispatchView),
      entries: (await tx.select().from(entries).where(and(eq(entries.tenantId, sellerId), eq(entries.resellerTenantId, resellerId))).orderBy(desc(entries.createdAt)).limit(50)).map(entryView),
    });

    const own = await allocate(
      tx,
      ctx.tenantId,
      await tx.select().from(dropship).where(eq(dropship.tenantId, ctx.tenantId)),
      await tx.select().from(dispatches).where(eq(dispatches.resellerTenantId, ctx.tenantId)),
    );
    const buying = [];
    for (const m of all.filter((x) => x.resellerTenantId === ctx.tenantId)) {
      const terms = await listingTerms(tx, m.tenantId, m.listingId);
      buying.push({ sellerId: m.tenantId, name: names.find((n) => n.id === m.tenantId)?.name ?? "Seller", minDeposit: terms.minCourierDeposit ?? null,
        yours: own.filter((g) => g.sellerId === m.tenantId).flatMap((g) => [
          ...(g.own.length ? [{ orderId: g.order.id, number: g.order.number, items: unitsText(g.own), waiting: false, review: false }] : []),
          ...(g.waiting.length ? [{ orderId: g.order.id, number: g.order.number, items: unitsText(g.waiting), waiting: true, review: false }] : []),
          ...(g.review.length ? [{ orderId: g.order.id, number: g.order.number, items: unitsText(g.review), waiting: false, review: true }] : []),
        ]),
        ...(await side(m.tenantId, ctx.tenantId)) });
    }

    const selling = [];
    for (const m of all.filter((x) => x.tenantId === ctx.tenantId)) {
      const o = schema.b2bOrders;
      // Paid purchases made since they joined for dropship, whose goods are still here.
      const orders =
        m.companyId && m.status === "active"
          ? (await tx.select({ id: o.id, number: o.number, orderId: o.orderId }).from(o).where(and(eq(o.tenantId, ctx.tenantId), eq(o.companyId, m.companyId), eq(o.status, "placed"), m.termsAcceptedAt ? gte(o.createdAt, m.termsAcceptedAt) : undefined)).orderBy(desc(o.createdAt)).limit(50)).filter((x) => x.orderId)
          : [];
      const gone = await sentOtherwise(tx, ctx.tenantId, orders.map((x) => x.orderId as string));
      const done = orders.length ? await tx.select({ orderId: held.b2bOrderId }).from(held).where(and(eq(held.tenantId, ctx.tenantId), inArray(held.b2bOrderId, orders.map((x) => x.id)))) : [];
      selling.push({ resellerId: m.resellerTenantId, name: m.resellerName, toHold: orders.filter((x) => !gone.has(x.orderId as string) && !done.some((d) => d.orderId === x.id)).map((x) => ({ b2bOrderId: x.id, number: x.number })), ...(await side(ctx.tenantId, m.resellerTenantId)) });
    }

    const l = schema.marketplaceListings;
    const [listing] = await tx.select({ id: l.id }).from(l).where(and(eq(l.tenantId, ctx.tenantId), eq(l.mode, "dropship"))).limit(1);
    const storage = listing
      ? await tx.select({ id: items.id, title: items.title, storageDays: items.storageDays, warnDays: items.warnDays }).from(items).where(and(eq(items.tenantId, ctx.tenantId), eq(items.listingId, listing.id))).orderBy(asc(items.title)).limit(200)
      : [];
    return { buying, selling, storage };
  });
}
