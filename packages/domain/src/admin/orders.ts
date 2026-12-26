import { assertNoLiveCourierBooking } from "../shipping/guards.ts";
import { claimCourierQuote, courierShippingAmount, loadCourierQuote } from "../shipping/quotes.ts";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, getTableColumns, gte, inArray, isNull, like, lt, notInArray, or, sql } from "drizzle-orm";
import { publicMediaUrl } from "../media/storage.ts";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { schema, withTenant, QUEUE_NAMES, type Db } from "@bs/db";
import { postLedgerEntries, type LedgerPosting } from "../finance/ledger.ts";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { allocateOrderNumber } from "./order-settings.ts";
import { readStoreConfig } from "./store-config.ts";
import { cartWeightGrams, getTenantShippingRates } from "../orders/shipping-rates.ts";
import { toCountryCode } from "../orders/shipping-rules.ts";
import { cleanPhoneValue } from "../markets/addresses.ts";
import { phoneValueProblem } from "@bs/contracts/phone";
import { assertNoClassVariants } from "../bookings/places.ts";
import { allocateDiscount } from "../orders/pricing.ts";
import { calculateGstLineItem, normalizeState } from "../orders/invoices.ts";
import { calculateTax } from "../orders/tax-engine.ts";
import { loadCheckoutMarket, type CheckoutMarket } from "../markets/lookup.ts";
import { computeTax, taxRegime } from "../markets/rules.ts";
import { canDeliverTo, deliveryRefusal, isGstExempt } from "../orders/gst-status.ts";
import { resolveTaxClass, variantTaxClassIds } from "./tax-settings.ts";
import { reserveInventory, commitReservation, releaseReservation, InsufficientInventoryError } from "../catalog/inventory-reservations.ts";
import { transitionOrder } from "../orders/state-machine.ts";
import { transitionFulfillment } from "../orders/fulfillment-state-machine.ts";
import { generateInvoice } from "../orders/invoices.ts";
import { isFeatureEnabled, FeatureDisabledError } from "../features.ts";
import { escapeLikePattern } from "../media-services.ts";

export interface ListOrdersInput {
  view?: "all" | "unfulfilled" | "unpaid" | "cod_to_confirm" | "rto" | "open" | "closed" | "archived" | undefined;
  search?: string | undefined;
  status?: string | undefined;
  paymentStatus?: string | undefined;
  fulfillmentStatus?: string | undefined;
  source?: string | undefined;
  /** Sales channel: online, or POS / offline. */
  channel?: "online" | "offline" | undefined;
  /** B2B orders, or every other (retail) order. */
  orderType?: "retail" | "b2b" | undefined;
  tag?: string | undefined;
  cod?: boolean | undefined;
  placedFrom?: string | undefined;
  placedTo?: string | undefined;
  sort?: "placed_desc" | "placed_asc" | "total_desc" | "total_asc" | "number_desc" | "number_asc" | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
}

export interface OrderListItem {
  id: string;
  number: string;
  customerEmail: string;
  customerPhone: string;
  customerName?: string | null;
  status: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  grandTotal: number;
  currency?: string;
  baseGrandTotal?: number | null;
  baseCurrency?: string | null;
  placedAt: string;
  shipsOn?: string | null | undefined;
  itemsCount: number;
  firstItemTitle?: string | null | undefined;
  archivedAt?: string | null | undefined;
  /** The order's tax invoice number (a separate series from the order ID), once one is issued. */
  invoiceNumber?: string | null | undefined;
  /** Sales channel: online, or POS / offline. */
  channel: "online" | "offline";
  /** Placed from a B2B sales order (shown as B2B in the orders list; every other order is retail). */
  isB2b: boolean;
}

export interface OrderStatsRecord {
  totalOrders: number;
  openOrders: number;
  paidOrders: number;
  totalRevenue: number;
  avgOrderValue: number;
}

/** The name entered at checkout, if any (checkout stores it as fullName; older rows may use name). */
function nameFromAddress(address: unknown): string | null {
  if (!address || typeof address !== "object") return null;
  const a = address as Record<string, unknown>;
  const raw = typeof a["fullName"] === "string" ? a["fullName"] : typeof a["name"] === "string" ? a["name"] : "";
  return raw.trim() || null;
}

export async function listAdminOrders(
  rt: Runtime,
  ctx: TenantContext,
  input: ListOrdersInput = {},
): Promise<{ items: OrderListItem[]; total: number }> {
  assertPermission(ctx, "orders.read");
  const db = rt._db.db;
  const limit = input.limit ?? 50;
  const offset = input.offset ?? 0;

  return await withTenant(db, ctx.tenantId, async (tx) => {
    // An online order waiting for its payment has a temporary PEND- number: it is a hold, not an order yet, and is
    // seen under Abandoned checkouts instead.
    const conditions = [sql`${schema.orders.number} NOT LIKE 'PEND-%'`];

    if (input.view === "unfulfilled") {
      conditions.push(eq(schema.orders.fulfillmentStatus, "unfulfilled"));
      // a cancelled or returned order has nothing left to fulfil
      conditions.push(sql`${schema.orders.status} not in ('cancelled', 'returned')`);
      conditions.push(sql`${schema.orders.archivedAt} is null`);
    } else if (input.view === "unpaid") {
      // Online payments awaiting capture, and COD orders whose cash has not been collected yet.
      conditions.push(inArray(schema.orders.paymentStatus, ["pending", "cod_pending"]));
      conditions.push(sql`${schema.orders.archivedAt} is null`);
    } else if (input.view === "cod_to_confirm") {
      // COD orders the customer has not confirmed yet (confirmed via the emailed/SMS link).
      conditions.push(eq(schema.orders.status, "pending"));
      conditions.push(eq(schema.orders.paymentStatus, "cod_pending"));
      conditions.push(sql`${schema.orders.archivedAt} is null`);
    } else if (input.view === "rto") {
      conditions.push(eq(schema.orders.fulfillmentStatus, "rto"));
      conditions.push(sql`${schema.orders.archivedAt} is null`);
    } else if (input.view === "open") {
      conditions.push(notInArray(schema.orders.status, ["delivered", "cancelled", "returned"]));
      conditions.push(sql`${schema.orders.archivedAt} is null`);
    } else if (input.view === "closed") {
      conditions.push(inArray(schema.orders.status, ["delivered", "cancelled", "returned"]));
      conditions.push(sql`${schema.orders.archivedAt} is null`);
    } else if (input.view === "archived") {
      conditions.push(sql`${schema.orders.archivedAt} is not null`);
    } else {
      // Default: hide archived orders from active lists
      conditions.push(sql`${schema.orders.archivedAt} is null`);
    }

    if (input.source) conditions.push(eq(schema.orders.source, input.source));
    if (input.channel) conditions.push(eq(schema.orders.channel, input.channel));
    if (input.orderType === "b2b") conditions.push(eq(schema.orders.source, "b2b"));
    if (input.orderType === "retail") conditions.push(sql`${schema.orders.source} is distinct from 'b2b'`);
    if (input.tag) conditions.push(sql`${input.tag} = ANY(${schema.orders.tags})`);
    if (input.status) conditions.push(eq(schema.orders.status, input.status));
    if (input.paymentStatus) conditions.push(eq(schema.orders.paymentStatus, input.paymentStatus));
    if (input.fulfillmentStatus) conditions.push(eq(schema.orders.fulfillmentStatus, input.fulfillmentStatus));
    if (input.cod) conditions.push(inArray(schema.orders.paymentStatus, ["cod_pending", "cod_collected", "cod_failed"]));
    const from = input.placedFrom ? new Date(input.placedFrom) : null;
    const to = input.placedTo ? new Date(input.placedTo) : null;
    if (from && !Number.isNaN(from.getTime())) conditions.push(gte(schema.orders.placedAt, from));
    if (to && !Number.isNaN(to.getTime())) conditions.push(lt(schema.orders.placedAt, to));
    if (input.search) {
      const term = `%${escapeLikePattern(input.search)}%`;
      conditions.push(
        sql`(${schema.orders.number} ILIKE ${term} OR ${schema.orders.email} ILIKE ${term} OR ${schema.orders.phone} ILIKE ${term} OR ${schema.orders.shippingAddress}->>'fullName' ILIKE ${term}
          OR EXISTS (SELECT 1 FROM invoices i WHERE i.tenant_id = ${schema.orders.tenantId} AND i.order_id = ${schema.orders.id} AND i.number ILIKE ${term})
          OR EXISTS (SELECT 1 FROM fulfillments f WHERE f.tenant_id = ${schema.orders.tenantId} AND f.order_id = ${schema.orders.id} AND f.awb ILIKE ${term}))`,
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // Always tie-break on id so paging is stable when many orders share a timestamp/total.
    const orderBy = {
      placed_desc: [desc(schema.orders.placedAt), desc(schema.orders.id)],
      placed_asc: [asc(schema.orders.placedAt), asc(schema.orders.id)],
      total_desc: [desc(schema.orders.grandTotal), desc(schema.orders.id)],
      total_asc: [asc(schema.orders.grandTotal), asc(schema.orders.id)],
      number_desc: [desc(schema.orders.number), desc(schema.orders.id)],
      number_asc: [asc(schema.orders.number), asc(schema.orders.id)],
    }[input.sort ?? "placed_desc"];

    const [countResult] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.orders)
      .where(whereClause);

    const rows = await tx
      .select({
        id: schema.orders.id,
        number: schema.orders.number,
        email: schema.orders.email,
        phone: schema.orders.phone,
        shippingAddress: schema.orders.shippingAddress,
        status: schema.orders.status,
        paymentStatus: schema.orders.paymentStatus,
        fulfillmentStatus: schema.orders.fulfillmentStatus,
        grandTotal: schema.orders.grandTotal,
        currency: schema.orders.currency,
        baseGrandTotal: schema.orders.baseGrandTotal,
        baseCurrency: schema.orders.baseCurrency,
        placedAt: schema.orders.placedAt,
        shipsOn: schema.orders.shipsOn,
        channel: schema.orders.channel,
        source: schema.orders.source,
        archivedAt: schema.orders.archivedAt,
      })
      .from(schema.orders)
      .where(whereClause)
      .orderBy(...orderBy)
      .limit(limit)
      .offset(offset);

    // Item counts for the whole page in one query (not one per row).
    const countRows =
      rows.length === 0
        ? []
        : await tx
            .select({
              orderId: schema.orderItems.orderId,
              count: sql<number>`coalesce(sum(${schema.orderItems.quantity}), 0)::int`,
            })
            .from(schema.orderItems)
            .where(inArray(schema.orderItems.orderId, rows.map((r) => r.id)))
            .groupBy(schema.orderItems.orderId);
    const itemCounts = new Map(countRows.map((c) => [c.orderId, c.count]));

    // First item title for the whole page in one query (not one per row).
    const firstItemRows: Array<{ order_id: string; product_title: string }> =
      rows.length === 0
        ? []
        : (
            await tx.execute<{ order_id: string; product_title: string }>(sql`
              SELECT DISTINCT ON (order_id) order_id, product_title
              FROM order_items
              WHERE tenant_id = ${ctx.tenantId}
                AND order_id IN ${rows.map((r) => r.id)}
              ORDER BY order_id, id ASC
            `)
          ).rows;
    const firstItemTitles = new Map<string, string>(firstItemRows.map((f) => [f.order_id, f.product_title]));

    // Newest first so the original (oldest) invoice wins in the map.
    const invoiceRows =
      rows.length === 0
        ? []
        : await tx
            .select({ orderId: schema.invoices.orderId, number: schema.invoices.number })
            .from(schema.invoices)
            .where(and(inArray(schema.invoices.orderId, rows.map((r) => r.id)), eq(schema.invoices.type, "invoice")))
            .orderBy(desc(schema.invoices.createdAt), desc(schema.invoices.number));
    const invoiceNumbers = new Map(invoiceRows.map((i) => [i.orderId, i.number]));

    const items: OrderListItem[] = [];
    for (const r of rows) {
      items.push({
        id: r.id,
        number: r.number,
        customerEmail: r.email,
        customerPhone: r.phone,
        customerName: nameFromAddress(r.shippingAddress),
        status: r.status,
        paymentStatus: r.paymentStatus,
        fulfillmentStatus: r.fulfillmentStatus,
        grandTotal: Number(r.grandTotal),
        currency: r.currency,
        baseGrandTotal: r.baseGrandTotal != null ? Number(r.baseGrandTotal) : null,
        baseCurrency: r.baseCurrency ?? null,
        placedAt: r.placedAt.toISOString(),
        shipsOn: r.shipsOn ? String(r.shipsOn) : null,
        itemsCount: itemCounts.get(r.id) ?? 0,
        firstItemTitle: firstItemTitles.get(r.id) ?? null,
        archivedAt: r.archivedAt ? r.archivedAt.toISOString() : null,
        invoiceNumber: invoiceNumbers.get(r.id) ?? null,
        channel: r.channel === "offline" ? "offline" : "online",
        isB2b: r.source === "b2b",
      });
    }

    return {
      items,
      total: countResult?.count ?? 0,
    };
  });
}

/**
 * Returns revenue and status statistics for all placed orders for the tenant (ORDERS-ALL-ORDERS-PLAN §4.1).
 * Computed in a single aggregate query; strictly tenant-scoped (RLS).
 */
export async function getAdminOrderStats(
  rt: Runtime,
  ctx: TenantContext,
): Promise<OrderStatsRecord> {
  assertPermission(ctx, "orders.read");
  const db = rt._db.db;

  return await withTenant(db, ctx.tenantId, async (tx) => {
    const result = await tx.execute<{
      total_orders: string | number;
      open_orders: string | number;
      paid_orders: string | number;
      total_revenue: string | number;
    }>(sql`
      SELECT
        COUNT(*) FILTER (WHERE archived_at IS NULL AND number NOT LIKE 'PEND-%')::int AS total_orders,
        COUNT(*) FILTER (WHERE status NOT IN ('delivered', 'cancelled', 'returned') AND archived_at IS NULL AND number NOT LIKE 'PEND-%')::int AS open_orders,
        COUNT(*) FILTER (WHERE payment_status IN ('paid', 'cod_collected'))::int AS paid_orders,
        COALESCE(SUM(grand_total) FILTER (WHERE payment_status IN ('paid', 'cod_collected')), 0)::bigint AS total_revenue
      FROM orders
      WHERE tenant_id = ${ctx.tenantId}
    `);

    const row = result.rows[0];
    const totalOrders = Number(row?.total_orders ?? 0);
    const openOrders = Number(row?.open_orders ?? 0);
    const paidOrders = Number(row?.paid_orders ?? 0);
    const totalRevenue = Number(row?.total_revenue ?? 0);
    const avgOrderValue = paidOrders > 0 ? Math.round(totalRevenue / paidOrders) : 0;

    return {
      totalOrders,
      openOrders,
      paidOrders,
      totalRevenue,
      avgOrderValue,
    };
  });
}

export async function getAdminOrderDetail(
  rt: Runtime,
  ctx: TenantContext,
  input: { id: string },
) {
  assertPermission(ctx, "orders.read");
  const db = rt._db.db;

  return await withTenant(db, ctx.tenantId, async (tx) => {
    const [order] = await tx
      .select()
      .from(schema.orders)
      .where(eq(schema.orders.id, input.id))
      .limit(1);

    if (!order) {
      throw new Error(`Order not found: ${input.id}`);
    }

    const items = await tx
      .select()
      .from(schema.orderItems)
      .where(eq(schema.orderItems.orderId, input.id));

    const fulfillments = await tx
      .select()
      .from(schema.fulfillments)
      .where(eq(schema.fulfillments.orderId, input.id));

    // One picture per line: the variant's own photo first, else the product's first one.
    const photos = await tx
      .select({ itemId: schema.orderItems.id, key: schema.media.storageKey })
      .from(schema.orderItems)
      .innerJoin(schema.variants, and(eq(schema.variants.tenantId, schema.orderItems.tenantId), eq(schema.variants.id, schema.orderItems.variantId)))
      .innerJoin(
        schema.productMedia,
        and(
          eq(schema.productMedia.tenantId, schema.variants.tenantId),
          eq(schema.productMedia.productId, schema.variants.productId),
          or(isNull(schema.productMedia.variantId), eq(schema.productMedia.variantId, schema.orderItems.variantId)),
        ),
      )
      .innerJoin(schema.media, and(eq(schema.media.tenantId, schema.productMedia.tenantId), eq(schema.media.id, schema.productMedia.mediaId)))
      .where(and(eq(schema.orderItems.tenantId, ctx.tenantId), eq(schema.orderItems.orderId, input.id), like(schema.media.mime, "image/%")))
      .orderBy(sql`${schema.productMedia.variantId} is null`, asc(schema.productMedia.position));
    const photoByItem = new Map<string, string>();
    for (const photo of photos) if (!photoByItem.has(photo.itemId)) photoByItem.set(photo.itemId, photo.key);

    const invoices = await tx
      .select()
      .from(schema.invoices)
      .where(eq(schema.invoices.orderId, input.id))
      .orderBy(asc(schema.invoices.createdAt), asc(schema.invoices.number));

    const events = await tx
      .select({ ...getTableColumns(schema.orderEvents), actorName: schema.users.name })
      .from(schema.orderEvents)
      .leftJoin(schema.users, sql`${schema.users.id}::text = ${schema.orderEvents.actorId}`)
      .where(eq(schema.orderEvents.orderId, input.id))
      .orderBy(desc(schema.orderEvents.createdAt));

    const notes = await tx
      .select()
      .from(schema.orderNotes)
      .where(eq(schema.orderNotes.orderId, input.id))
      .orderBy(desc(schema.orderNotes.createdAt));

    const appliedDiscounts = await tx
      .select()
      .from(schema.orderDiscountApplications)
      .where(and(eq(schema.orderDiscountApplications.tenantId, ctx.tenantId), eq(schema.orderDiscountApplications.orderId, input.id)))
      .orderBy(asc(schema.orderDiscountApplications.createdAt));

    // A manual discount is not a coded discount, so its reason is kept in the audit log; show it beside the discount total.
    const [manualDiscountAudit] = await tx
      .select({ diff: schema.auditLogs.diff })
      .from(schema.auditLogs)
      .where(and(eq(schema.auditLogs.tenantId, ctx.tenantId), eq(schema.auditLogs.targetType, "order"), eq(schema.auditLogs.targetId, input.id), eq(schema.auditLogs.action, "order.discount_applied")))
      .orderBy(desc(schema.auditLogs.createdAt))
      .limit(1);
    const manualReason = (manualDiscountAudit?.diff as { reason?: unknown } | null | undefined)?.reason;

    return {
      manualDiscountReason: typeof manualReason === "string" && manualReason.trim() ? manualReason.trim() : null,
      discounts: appliedDiscounts.map((a) => ({
        code: a.code,
        title: a.title,
        discountClass: a.discountClass,
        type: a.type,
        amount: Number(a.amount),
        shippingAmount: Number(a.shippingAmount),
      })),
      order: {
        id: order.id,
        number: order.number,
        email: order.email,
        phone: order.phone,
        status: order.status,
        paymentStatus: order.paymentStatus,
        fulfillmentStatus: order.fulfillmentStatus,
        subtotal: Number(order.subtotal),
        discountTotal: Number(order.discountTotal),
        shippingTotal: Number(order.shippingTotal),
        extraCharges: order.extraCharges,
        taxTotal: Number(order.taxTotal),
        grandTotal: Number(order.grandTotal),
        currency: order.currency,
        baseGrandTotal: order.baseGrandTotal != null ? Number(order.baseGrandTotal) : null,
        baseCurrency: order.baseCurrency ?? null,
        codFee: Number(order.codFee),
        shippingAddress: order.shippingAddress,
        billingAddress: order.billingAddress,
        placedAt: order.placedAt.toISOString(),
        shipsOn: order.shipsOn ? String(order.shipsOn) : null,
        preorderReleasedAt: order.preorderReleasedAt ? order.preorderReleasedAt.toISOString() : null,
        cancelledAt: order.cancelledAt ? order.cancelledAt.toISOString() : null,
        cancelReason: order.cancelReason,
        archivedAt: order.archivedAt ? order.archivedAt.toISOString() : null,
        archivedBy: order.archivedBy ?? null,
        tags: order.tags ?? [],
        channel: order.channel === "offline" ? ("offline" as const) : ("online" as const),
      },
      items: items.map((it) => ({
        id: it.id,
        imageUrl: publicMediaUrl(photoByItem.get(it.id)) ?? null,
        productTitle: it.productTitle,
        variantTitle: it.variantTitle,
        sku: it.sku,
        quantity: it.quantity,
        unitPrice: Number(it.unitPrice),
        total: Number(it.total),
        fulfilledQty: it.fulfilledQty,
        returnedQty: it.returnedQty,
        shipsOn: it.shipsOn ? String(it.shipsOn) : null,
      })),
      fulfillments: fulfillments.map((f) => ({
        id: f.id,
        status: f.status,
        carrier: f.carrier,
        awb: f.awb,
        trackingUrl: f.trackingUrl,
        shippedAt: f.shippedAt ? f.shippedAt.toISOString() : null,
        deliveredAt: f.deliveredAt ? f.deliveredAt.toISOString() : null,
      })),
      invoices: invoices.map((inv, index) => ({
        // Set on extra tax invoices issued before one-per-order was enforced: the number of the original.
        duplicateOf: inv.type === "invoice" ? (invoices.slice(0, index).find((o) => o.type === "invoice")?.number ?? null) : null,
        id: inv.id,
        number: inv.number,
        fy: inv.fy,
        type: inv.type,
        issuedAt: inv.issuedAt.toISOString(),
        totals: inv.totals,
      })),
      events: events.map((e) => ({
        id: e.id,
        type: e.type,
        message: e.message,
        actorType: e.actorType,
        actorName: e.actorName,
        createdAt: e.createdAt.toISOString(),
      })),
      notes: notes.map((n) => ({
        id: n.id,
        body: n.body,
        createdAt: n.createdAt.toISOString(),
      })),
    };
  });
}

export interface EstimateDraftOrderInput {
  items: Array<{
    variantId: string;
    quantity: number;
    unitPriceOverride?: number | undefined;
  }>;
  shippingAddress?: {
    state?: string | undefined;
    pincode?: string | undefined;
    city?: string | undefined;
  } | undefined;
  manualDiscount?: {
    type: "flat" | "percent";
    value: number;
  } | undefined;
  shippingOverride?: {
    amount: number;
  } | undefined;
  shippingMethod?: string | undefined;
  courierQuoteId?: string | undefined;
  /** Cash on delivery: the store's fee is taxed with shipping, as on the saved order. */
  cod?: boolean | undefined;
}

/** The rate tax applies to shipping: the highest line rate, as the tax engine does it. */
async function shippingRateBps(
  tx: Parameters<Parameters<typeof withTenant>[2]>[0],
  tenantId: string,
  classIds: Array<string | null>,
  gstV2: boolean,
  config: Record<string, unknown> | undefined,
): Promise<number> {
  if (!gstV2) return 1800;
  if (config?.shippingTax === "none" || config?.taxCollection === false) return 0;
  let rate = 0;
  for (const id of classIds) rate = Math.max(rate, (await resolveTaxClass(tx, tenantId, id)).rateBps);
  return rate;
}

/**
 * Tax of an admin-created order outside the GST regime: the base market's own rows, or nothing. Admin orders are priced
 * in the store currency, so the base market is the one that applies.
 */
/** The same state-only rule checkout applies, for orders staff create (ADR-057). */
function assertDeliveryAllowed(mkt: CheckoutMarket, address: unknown) {
  if (!isGstExempt(mkt.gstStatus)) return;
  const a = (address ?? {}) as { country?: string; state?: string };
  if (!canDeliverTo(mkt.sellerState, toCountryCode(a.country) ?? "IN", a.state)) throw new Error(`Bad Request: ${deliveryRefusal(mkt.sellerState)}`);
}

function draftMarketTax(mkt: CheckoutMarket, lineAmounts: number[], lineClassIds: string[], shippingAmount: number, address: unknown) {
  if (!mkt.taxCollect) return { lines: [], addedTotal: 0, containedTotal: 0, lineTaxes: [] };
  const a = (address ?? {}) as { country?: string; state?: string };
  return computeTax({
    lineAmounts,
    lineClassIds,
    shippingAmount,
    taxShippingToo: mkt.taxShippingToo,
    pricesIncludeTax: mkt.pricesIncludeTax,
    country: toCountryCode(a.country) ?? mkt.merchantCountry,
    region: a.state,
    rules: mkt.taxRules,
  });
}

export async function estimateAdminDraftOrder(
  rt: Runtime,
  ctx: TenantContext,
  input: EstimateDraftOrderInput,
  opts: OrderServiceOptions = {},
) {
  assertPermission(ctx, "orders.read");
  const db = rt._db.db;

  return await withTenant(db, ctx.tenantId, async (tx) => {
    let subtotal = 0;
    const itemCalculations = [];

    for (const it of input.items) {
      const [variant] = await tx
        .select({
          id: schema.variants.id,
          title: schema.variants.title,
          sku: schema.variants.sku,
          price: schema.variants.price,
          productId: schema.variants.productId,
        })
        .from(schema.variants)
        .where(eq(schema.variants.id, it.variantId))
        .limit(1);

      if (!variant) throw new Error(`Variant not found: ${it.variantId}`);

      const [product] = await tx
        .select({
          title: schema.products.title,
          hsn: schema.products.hsn,
          taxClassId: schema.products.taxClassId,
        })
        .from(schema.products)
        .where(eq(schema.products.id, variant.productId))
        .limit(1);

      const price = it.unitPriceOverride != null ? it.unitPriceOverride : Number(variant.price);
      const lineTotal = price * it.quantity;
      subtotal += lineTotal;

      itemCalculations.push({
        variantId: variant.id,
        productTitle: product?.title ?? "Product",
        sku: variant.sku,
        hsn: product?.hsn ?? null,
        taxClassId: product?.taxClassId ?? null,
        quantity: it.quantity,
        unitPrice: price,
        lineTotal,
      });
    }

    let discountTotal = 0;
    if (input.manualDiscount) {
      if (input.manualDiscount.type === "percent") {
        const pct = Math.min(100, Math.max(0, input.manualDiscount.value));
        discountTotal = Math.round((subtotal * pct) / 100);
      } else {
        discountTotal = Math.min(subtotal, Math.max(0, Math.round(input.manualDiscount.value)));
      }
    }

    const netGoods = Math.max(0, subtotal - discountTotal);
    const resolvedRates = await getTenantShippingRates(tx, ctx.tenantId, netGoods, {
      weightGrams: await cartWeightGrams(tx, itemCalculations.map((i) => ({ variantId: i.variantId, quantity: i.quantity }))),
      destination: { country: toCountryCode((input.shippingAddress as { country?: string } | undefined)?.country) ?? "IN", state: input.shippingAddress?.state },
    });
    const availableShippingRates = resolvedRates
      .filter((r) => r.applicable)
      .map((r) => ({
        method: r.method,
        title: r.title,
        amount: r.amount,
        estimatedDays: r.estimatedDays,
      }));

    const courierQuote = input.courierQuoteId ? await loadCourierQuote(tx, ctx.tenantId, input.courierQuoteId, input.shippingAddress?.pincode) : null;
    let shippingTotal = input.shippingOverride
      ? Math.min(opts.maxShippingPaise ?? 1_000_000, Math.max(0, Math.round(input.shippingOverride.amount)))
      : input.shippingMethod
        ? (availableShippingRates.find((r) => r.method === input.shippingMethod)?.amount ??
            (availableShippingRates[0]?.amount ?? 0))
        : (availableShippingRates[0]?.amount ?? 0);

    const storeCfg = await readStoreConfig(tx);
    const [settingsRow] = await tx
      .select({
        address: schema.storeSettings.address,
        checkout: schema.storeSettings.checkout,
      })
      .from(schema.storeSettings)
      .limit(1);

    const gstV2Enabled = await isFeatureEnabled(tx, ctx.tenantId, "settings.gst_v2");
    const rawTaxConfig = ((settingsRow?.checkout ?? {}) as Record<string, unknown>).tax as Record<string, unknown> | undefined;
    const configuredSellerState = storeCfg.tax.sellerState ?? (settingsRow?.address as { state?: string } | null | undefined)?.state;
    const inputDestState = input.shippingAddress?.state;

    let originState: string;
    let destinationState: string;

    const mkt = await loadCheckoutMarket(tx, ctx.tenantId, null);
    if (courierQuote) {
      const rate = taxRegime(mkt) === "gst" ? await shippingRateBps(tx, ctx.tenantId, itemCalculations.map((it) => it.taxClassId), gstV2Enabled, rawTaxConfig) : 0;
      shippingTotal = courierShippingAmount(courierQuote.amountPaise, rate, storeCfg.tax.pricesIncludeTax);
    }
    // The estimate runs while staff are still typing; refuse only once a state has been chosen.
    if (inputDestState?.trim()) assertDeliveryAllowed(mkt, input.shippingAddress);
    if (taxRegime(mkt) !== "gst") {
      const discounts = allocateDiscount(itemCalculations.map((it) => it.lineTotal), discountTotal);
      const marketTax = draftMarketTax(mkt, itemCalculations.map((it, i) => it.lineTotal - (discounts[i] ?? 0)), await variantTaxClassIds(tx, ctx.tenantId, input.items.map((it) => it.variantId)), shippingTotal, input.shippingAddress);
      return {
        subtotal,
        discountTotal,
        shippingTotal,
        availableShippingRates,
        tax: { isInterState: false, cgst: 0, sgst: 0, igst: 0, totalTax: marketTax.containedTotal, lines: marketTax.lines },
        grandTotal: subtotal - discountTotal + shippingTotal + marketTax.addedTotal,
      };
    }

    if (gstV2Enabled) {
      if (!configuredSellerState || !configuredSellerState.trim()) {
        throw new Error("Bad Request: Seller state is missing. Please configure your registered state in Settings > Taxes.");
      }
      if (!inputDestState || !inputDestState.trim()) {
        throw new Error("Bad Request: Shipping destination state is required to calculate GST.");
      }
      originState = configuredSellerState.trim();
      destinationState = inputDestState.trim();
    } else {
      originState = configuredSellerState ?? "Delhi";
      destinationState = inputDestState ?? "Delhi";
    }

    const pricesIncludeTax = storeCfg.tax.pricesIncludeTax;
    const isInterState = normalizeState(originState) !== normalizeState(destinationState);
    // The fee itself is not in the totals returned here; the order page shows it on its own line.
    const taxedCharges = shippingTotal + (input.cod ? storeCfg.cod.feePaise : 0);

    const lineTotals = itemCalculations.map((it) => it.lineTotal);
    const allocatedDiscounts = allocateDiscount(lineTotals, discountTotal);

    let totalCgst = 0;
    let totalSgst = 0;
    let totalIgst = 0;
    let grandTax: number;

    if (gstV2Enabled) {
      // Resolve tax classes
      const itemTaxLines = [];
      for (let idx = 0; idx < itemCalculations.length; idx++) {
        const it = itemCalculations[idx];
        if (!it) continue;
        const resolved = await resolveTaxClass(tx, ctx.tenantId, it.taxClassId);
        itemTaxLines.push({
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          discountAmount: allocatedDiscounts[idx] ?? 0,
          taxRateBps: resolved.rateBps,
          hsn: it.hsn ?? resolved.defaultHsn ?? null,
        });
      }

      const taxCalc = calculateTax({
        lines: itemTaxLines,
        shippingTotal: taxedCharges,
        shippingTaxMode: rawTaxConfig?.shippingTax === "none" ? "none" : "highest_line_rate",
        taxCollectionEnabled: typeof rawTaxConfig?.taxCollection === "boolean" ? rawTaxConfig.taxCollection : true,
        pricesIncludeTax,
        sellerState: originState,
        destinationState,
      });

      totalCgst = taxCalc.cgst;
      totalSgst = taxCalc.sgst;
      totalIgst = taxCalc.igst;
      grandTax = taxCalc.totalTax;
    } else {
      // Flag off: preserve legacy 1800 hard-coded numbers and Delhi fallback
      itemCalculations.forEach((it, idx) => {
        const calc = calculateGstLineItem({
          orderItemId: it.variantId,
          variantId: it.variantId,
          sku: it.sku,
          productTitle: it.productTitle,
          hsn: it.hsn,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          discountAmount: allocatedDiscounts[idx] ?? 0,
          taxRateBps: 1800,
          pricesIncludeTax,
          isInterState,
        });
        totalCgst += calc.cgst;
        totalSgst += calc.sgst;
        totalIgst += calc.igst;
      });

      const shippingTaxRate = 1800;
      let shippingCgst = 0;
      let shippingSgst = 0;
      let shippingIgst = 0;

      if (taxedCharges > 0) {
        const shippingTax = pricesIncludeTax
          ? taxedCharges - Math.round((taxedCharges * 10000) / (10000 + shippingTaxRate))
          : Math.round((taxedCharges * shippingTaxRate) / 10000);
        if (isInterState) {
          shippingIgst = shippingTax;
        } else {
          shippingCgst = Math.floor(shippingTax / 2);
          shippingSgst = shippingTax - shippingCgst;
        }
      }

      const finalCgst = totalCgst + shippingCgst;
      const finalSgst = totalSgst + shippingSgst;
      const finalIgst = totalIgst + shippingIgst;
      grandTax = finalCgst + finalSgst + finalIgst;
      totalCgst = finalCgst;
      totalSgst = finalSgst;
      totalIgst = finalIgst;
    }

    const grandTotal = pricesIncludeTax
      ? subtotal - discountTotal + shippingTotal
      : subtotal - discountTotal + shippingTotal + grandTax;

    return {
      subtotal,
      discountTotal,
      shippingTotal,
      availableShippingRates,
      tax: {
        isInterState,
        cgst: totalCgst,
        sgst: totalSgst,
        igst: totalIgst,
        totalTax: grandTax,
      },
      grandTotal,
    };
  });
}

export interface CreateAdminDraftOrderInput {
  customerId?: string | null | undefined;
  email: string;
  phone?: string | undefined;
  shippingAddress: Record<string, unknown>;
  billingAddress?: Record<string, unknown> | undefined;
  items: Array<{
    variantId: string;
    quantity: number;
    unitPriceOverride?: number | undefined;
    unitPriceOverrideReason?: string | undefined;
  }>;
  manualDiscount?: {
    type: "flat" | "percent";
    value: number;
    reason: string;
  } | undefined;
  shippingOverride?: {
    amount: number;
    reason: string;
  } | undefined;
  shippingMethod?: string | undefined;
  /** A courier rate fetched for this order; its stored amount is the shipping charge. */
  courierQuoteId?: string | undefined;
  paymentOutcome?: "paid" | "pending" | "due" | "cod" | undefined;
  paymentReference?: string | undefined;
  /** Where the sale happened; an order typed in by staff is offline unless they say it came from a website. */
  channel?: "online" | "offline" | undefined;
  notes?: string | undefined;
  tags?: string[] | undefined;
  quoteId?: string | undefined;
  /** YYYY-MM-DD in the past: records a sale that already happened. */
  orderDate?: string | undefined;
  /** Back-dated only: take the items out of today's stock (off by default, the count usually reflects the sale already). */
  deductStock?: boolean | undefined;
  /** Back-dated only: the goods have already reached the buyer. */
  alreadyDelivered?: boolean | undefined;
}

/** Noon UTC of a past date, or null for today (an ordinary order). */
function resolveOrderDate(value: string | undefined): Date | null {
  if (!value) return null;
  const at = new Date(`${value}T12:00:00.000Z`);
  if (Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== value || value < "2000-01-01") {
    throw new Error("Bad Request: Enter a valid order date");
  }
  const now = new Date();
  if (value < now.toISOString().slice(0, 10)) return at;
  // "Today" east of UTC can already be tomorrow here.
  if (value > new Date(now.getTime() + 14 * 60 * 60 * 1000).toISOString().slice(0, 10)) {
    throw new Error("Bad Request: The order date cannot be in the future");
  }
  return null;
}

/** For other domain services only; never filled from a request. */
export interface OrderServiceOptions {
  /** B2B freight and packing can far exceed the retail shipping cap (ADR-062). */
  maxShippingPaise?: number | undefined;
  source?: string | undefined;
  /** The phone number is the customer's saved one, not typed now: an old, odd number must not block an agreed order. */
  contactOnFile?: boolean | undefined;
  /** Variants that are never reserved or checked for stock on this order (a B2B price list's quantity override). */
  unlimitedStockVariantIds?: ReadonlySet<string> | undefined;
  /** Named charges that are part of the shipping amount (packaging, handling...), kept as their own lines on the order. */
  extraCharges?: Array<{ label: string; amount: number }> | undefined;
  /** Runs inside the order's own transaction, so a caller's records commit or roll back with it. */
  onCreated?: ((tx: Parameters<Parameters<typeof withTenant>[2]>[0], order: { id: string; number: string; grandTotal: number }) => Promise<void>) | undefined;
}

export async function createAdminDraftOrder(
  rt: Runtime,
  ctx: TenantContext,
  input: CreateAdminDraftOrderInput,
  opts: OrderServiceOptions = {},
) {
  assertPermission(ctx, "orders.write");

  if (input.items.length === 0) {
    throw new Error("Order must contain at least one item");
  }
  if (input.phone?.trim() && !opts.contactOnFile) {
    const rawCountry = input.shippingAddress?.country;
    const [store] = await rt._db.db.select({ country: schema.tenants.country }).from(schema.tenants).where(eq(schema.tenants.id, ctx.tenantId)).limit(1);
    const destCountry = (typeof rawCountry === "string" ? toCountryCode(rawCountry) : null) ?? store?.country ?? "IN";
    const problem = phoneValueProblem(input.phone, destCountry.toUpperCase());
    if (problem) throw new Error(`Bad Request: ${problem}`);
  }
  if (input.shippingOverride) {
    if (input.shippingOverride.amount > (opts.maxShippingPaise ?? 1_000_000)) {
      throw new Error("Shipping override cannot exceed ₹10,000");
    }
    if (!input.shippingOverride.reason?.trim()) {
      throw new Error("Shipping override requires a reason");
    }
  }
  if (input.manualDiscount) {
    if (!input.manualDiscount.reason?.trim()) {
      throw new Error("Manual discount requires a reason");
    }
  }
  for (const it of input.items) {
    if (it.unitPriceOverride !== undefined && !it.unitPriceOverrideReason?.trim()) {
      throw new Error("Unit price override requires a reason");
    }
  }

  const db = rt._db.db;
  const orderDate = resolveOrderDate(input.orderDate);
  const delivered = Boolean(orderDate && input.alreadyDelivered);
  const takesStock = !orderDate || Boolean(input.deductStock);

  return await withTenant(db, ctx.tenantId, async (tx) => {
    await assertNoClassVariants(tx as never, ctx.tenantId, input.items.map((i) => i.variantId));
    const storeCfg = await readStoreConfig(tx);
    const paymentOutcome = input.paymentOutcome ?? "pending";
    if (paymentOutcome === "cod" && !storeCfg.cod.enabled) {
      throw new Error("Cash on delivery is not available for this store");
    }

    let subtotal = 0;
    const itemCalculations = [];

    for (const it of input.items) {
      const [variant] = await tx
        .select({
          id: schema.variants.id,
          title: schema.variants.title,
          sku: schema.variants.sku,
          price: schema.variants.price,
          trackInventory: schema.variants.trackInventory,
          allowBackorder: schema.variants.allowBackorder,
          preorderEnabled: schema.variants.preorderEnabled,
          preorderShipsOn: schema.variants.preorderShipsOn,
          costPrice: schema.variants.costPrice,
          productId: schema.variants.productId,
        })
        .from(schema.variants)
        .where(eq(schema.variants.id, it.variantId))
        .limit(1);

      if (!variant) throw new Error(`Variant not found: ${it.variantId}`);

      const [product] = await tx
        .select({
          title: schema.products.title,
          hsn: schema.products.hsn,
          taxClassId: schema.products.taxClassId,
        })
        .from(schema.products)
        .where(eq(schema.products.id, variant.productId))
        .limit(1);

      const unitPrice = it.unitPriceOverride != null ? it.unitPriceOverride : Number(variant.price);
      const lineTotal = unitPrice * it.quantity;
      subtotal += lineTotal;

      itemCalculations.push({
        variant,
        productTitle: product?.title ?? "Product",
        hsn: product?.hsn ?? null,
        taxClassId: product?.taxClassId ?? null,
        quantity: it.quantity,
        unitPrice,
        unitPriceOverride: it.unitPriceOverride,
        unitPriceOverrideReason: it.unitPriceOverrideReason,
        lineTotal,
      });
    }

    // Digital items are prepaid only (ADR-060): nothing can be taken back once it is downloaded.
    if (paymentOutcome === "cod" && itemCalculations.length > 0) {
      const [d] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(schema.variants)
        .innerJoin(schema.products, and(eq(schema.products.tenantId, schema.variants.tenantId), eq(schema.products.id, schema.variants.productId)))
        .where(and(eq(schema.variants.tenantId, ctx.tenantId), inArray(schema.variants.id, itemCalculations.map((i) => i.variant.id)), eq(schema.products.kind, "digital")));
      if (Number(d?.n ?? 0) > 0) throw new Error("Bad Request: Digital products cannot be cash on delivery. Take payment first.");
    }

    let discountTotal = 0;
    if (input.manualDiscount) {
      if (input.manualDiscount.type === "percent") {
        const pct = Math.min(100, Math.max(0, input.manualDiscount.value));
        discountTotal = Math.round((subtotal * pct) / 100);
      } else {
        discountTotal = Math.min(subtotal, Math.max(0, Math.round(input.manualDiscount.value)));
      }
    }

    const netGoods = Math.max(0, subtotal - discountTotal);
    const resolvedRates = await getTenantShippingRates(tx, ctx.tenantId, netGoods, {
      weightGrams: await cartWeightGrams(tx, itemCalculations.map((i) => ({ variantId: i.variant.id, quantity: i.quantity }))),
      destination: {
        country: toCountryCode((input.shippingAddress as { country?: string } | undefined)?.country) ?? "IN",
        state: (input.shippingAddress as Record<string, unknown> | undefined)?.state as string | undefined,
      },
    });
    const availableShippingRates = resolvedRates
      .filter((r) => r.applicable)
      .map((r) => ({
        method: r.method,
        title: r.title,
        amount: r.amount,
        estimatedDays: r.estimatedDays,
      }));

    const courierQuote = input.courierQuoteId ? await loadCourierQuote(tx, ctx.tenantId, input.courierQuoteId, input.shippingAddress["pincode"] as string | undefined) : null;
    let shippingTotal = input.shippingOverride
      ? Math.min(opts.maxShippingPaise ?? 1_000_000, Math.max(0, Math.round(input.shippingOverride.amount)))
      : input.shippingMethod
        ? (availableShippingRates.find((r) => r.method === input.shippingMethod)?.amount ??
            (availableShippingRates[0]?.amount ?? 0))
        : (availableShippingRates[0]?.amount ?? 0);

    const [settingsRow] = await tx
      .select({
        address: schema.storeSettings.address,
        checkout: schema.storeSettings.checkout,
      })
      .from(schema.storeSettings)
      .limit(1);

    const gstV2Enabled = await isFeatureEnabled(tx, ctx.tenantId, "settings.gst_v2");
    const rawTaxConfig = ((settingsRow?.checkout ?? {}) as Record<string, unknown>).tax as Record<string, unknown> | undefined;
    const configuredSellerState = storeCfg.tax.sellerState ?? (settingsRow?.address as { state?: string } | null | undefined)?.state;
    const shippingAddrState = (input.shippingAddress as Record<string, unknown>)?.state;

    let originState: string;
    let destinationState: string;

    const codFee = paymentOutcome === "cod" ? storeCfg.cod.feePaise : 0;
    // India GST taxes the COD fee with shipping (CGST Act s.15(2)(c)).
    let taxedCharges = shippingTotal + codFee;

    const mkt = await loadCheckoutMarket(tx, ctx.tenantId, null);
    if (courierQuote) {
      const rate = taxRegime(mkt) === "gst" ? await shippingRateBps(tx, ctx.tenantId, itemCalculations.map((it) => it.taxClassId ?? null), gstV2Enabled, rawTaxConfig) : 0;
      shippingTotal = courierShippingAmount(courierQuote.amountPaise, rate, taxRegime(mkt) === "gst" ? storeCfg.tax.pricesIncludeTax : mkt.pricesIncludeTax);
      taxedCharges = shippingTotal + codFee;
    }
    const regime = taxRegime(mkt);
    assertDeliveryAllowed(mkt, input.shippingAddress);

    if (regime !== "gst") {
      originState = configuredSellerState ?? "";
      destinationState = typeof shippingAddrState === "string" ? shippingAddrState.trim() : "";
    } else if (gstV2Enabled) {
      if (!configuredSellerState || !configuredSellerState.trim()) {
        throw new Error("Bad Request: Seller state is missing. Please configure your registered state in Settings > Taxes.");
      }
      if (typeof shippingAddrState !== "string" || !shippingAddrState.trim()) {
        throw new Error("Bad Request: Shipping destination state is required to calculate GST.");
      }
      originState = configuredSellerState.trim();
      destinationState = shippingAddrState.trim();
    } else {
      originState = configuredSellerState ?? "Delhi";
      destinationState = typeof shippingAddrState === "string" && shippingAddrState.trim() ? shippingAddrState.trim() : "Delhi";
    }

    const pricesIncludeTax = regime === "gst" ? storeCfg.tax.pricesIncludeTax : mkt.pricesIncludeTax;
    const isInterState = normalizeState(originState) !== normalizeState(destinationState);

    const lineTotals = itemCalculations.map((it) => it.lineTotal);
    const allocatedDiscounts = allocateDiscount(lineTotals, discountTotal);

    let totalCgst = 0;
    let totalSgst = 0;
    let totalIgst = 0;
    let grandTax: number;
    const marketTax = regime === "gst" ? null : draftMarketTax(mkt, lineTotals.map((t, i) => t - (allocatedDiscounts[i] ?? 0)), await variantTaxClassIds(tx, ctx.tenantId, itemCalculations.map((it) => it.variant.id)), shippingTotal, input.shippingAddress);

    interface LineTaxSnapshot {
      taxRateBps: number;
      hsn: string | null;
      discountAmount: number;
      taxableAmount: number | null;
      taxPaise: number | null;
      cgst: number;
      sgst: number;
      igst: number;
    }
    const lineTaxCalcs: LineTaxSnapshot[] = [];

    if (marketTax) {
      grandTax = marketTax.containedTotal;
      itemCalculations.forEach((it, idx) => {
        lineTaxCalcs.push({ taxRateBps: 0, hsn: it.hsn, discountAmount: allocatedDiscounts[idx] ?? 0, taxableAmount: null, taxPaise: null, cgst: 0, sgst: 0, igst: 0 });
      });
    } else if (gstV2Enabled) {
      const itemTaxLines = [];
      for (let idx = 0; idx < itemCalculations.length; idx++) {
        const it = itemCalculations[idx];
        if (!it) continue;
        const resolved = await resolveTaxClass(tx, ctx.tenantId, it.taxClassId);
        itemTaxLines.push({
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          discountAmount: allocatedDiscounts[idx] ?? 0,
          taxRateBps: resolved.rateBps,
          hsn: it.hsn ?? resolved.defaultHsn ?? null,
        });
      }

      const taxCalc = calculateTax({
        lines: itemTaxLines,
        shippingTotal: taxedCharges,
        shippingTaxMode: rawTaxConfig?.shippingTax === "none" ? "none" : "highest_line_rate",
        taxCollectionEnabled: typeof rawTaxConfig?.taxCollection === "boolean" ? rawTaxConfig.taxCollection : true,
        pricesIncludeTax,
        sellerState: originState,
        destinationState,
      });

      totalCgst = taxCalc.cgst;
      totalSgst = taxCalc.sgst;
      totalIgst = taxCalc.igst;
      grandTax = taxCalc.totalTax;

      for (let idx = 0; idx < itemCalculations.length; idx++) {
        const lRes = taxCalc.lines[idx];
        if (!lRes) continue;
        lineTaxCalcs.push({
          taxRateBps: lRes.taxRateBps,
          hsn: lRes.hsn ?? null,
          discountAmount: lRes.discountAmount,
          taxableAmount: lRes.taxableAmount,
          taxPaise: lRes.totalTax,
          cgst: lRes.cgst,
          sgst: lRes.sgst,
          igst: lRes.igst,
        });
      }
    } else {
      // Legacy flag-off path: 1800 hard-coded and legacy calculation
      itemCalculations.forEach((it, idx) => {
        const calc = calculateGstLineItem({
          orderItemId: it.variant.id,
          variantId: it.variant.id,
          sku: it.variant.sku,
          productTitle: it.productTitle,
          hsn: it.hsn,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          discountAmount: allocatedDiscounts[idx] ?? 0,
          taxRateBps: 1800,
          pricesIncludeTax,
          isInterState,
        });
        totalCgst += calc.cgst;
        totalSgst += calc.sgst;
        totalIgst += calc.igst;
        lineTaxCalcs.push({
          taxRateBps: 1800,
          hsn: it.hsn,
          discountAmount: calc.discountAmount,
          taxableAmount: null,
          taxPaise: null,
          cgst: calc.cgst,
          sgst: calc.sgst,
          igst: calc.igst,
        });
      });

      const shippingTaxRate = 1800;
      let shippingCgst = 0;
      let shippingSgst = 0;
      let shippingIgst = 0;

      if (taxedCharges > 0) {
        const shippingTax = pricesIncludeTax
          ? taxedCharges - Math.round((taxedCharges * 10000) / (10000 + shippingTaxRate))
          : Math.round((taxedCharges * shippingTaxRate) / 10000);
        if (isInterState) {
          shippingIgst = shippingTax;
        } else {
          shippingCgst = Math.floor(shippingTax / 2);
          shippingSgst = shippingTax - shippingCgst;
        }
      }

      const finalCgst = totalCgst + shippingCgst;
      const finalSgst = totalSgst + shippingSgst;
      const finalIgst = totalIgst + shippingIgst;
      grandTax = finalCgst + finalSgst + finalIgst;
      totalCgst = finalCgst;
      totalSgst = finalSgst;
      totalIgst = finalIgst;
    }

    const baseTotal = pricesIncludeTax
      ? subtotal - discountTotal + shippingTotal
      : subtotal - discountTotal + shippingTotal + grandTax;
    const grandTotal = baseTotal + codFee;

    // Inventory Location & Stock Reservation (PLAN §11.3, D7)
    const [loc] = await tx
      .select({ id: schema.locations.id })
      .from(schema.locations)
      .where(eq(schema.locations.tenantId, ctx.tenantId))
      .orderBy(sql`${schema.locations.isDefault} DESC, ${schema.locations.createdAt} ASC`)
      .limit(1);
    const locationId = loc?.id ?? "00000000-0000-0000-0000-000000000001";

    const reserveItems = [];
    for (const it of itemCalculations) {
      const v = it.variant;
      if (takesStock && !v.preorderEnabled && !v.allowBackorder && v.trackInventory && !opts.unlimitedStockVariantIds?.has(v.id)) {
        reserveItems.push({
          variantId: v.id,
          locationId,
          qty: it.quantity,
        });
      }
    }

    const orderId = randomUUID();
    if (reserveItems.length > 0) {
      try {
        await reserveInventory(tx, ctx.tenantId, reserveItems, { orderId });
      } catch (err) {
        if (err instanceof InsufficientInventoryError) {
          throw new Error("Some selected items do not have enough stock", { cause: err });
        }
        throw err;
      }
    }

    // Allocate sequential order number
    const seq = await allocateOrderNumber(tx, ctx.tenantId);
    const orderNumber = seq.formatted;

    // Preorder latest ships_on date
    let orderShipsOn: string | null = null;
    for (const it of itemCalculations) {
      if (!orderDate && it.variant.preorderEnabled && it.variant.preorderShipsOn) {
        const d =
          typeof it.variant.preorderShipsOn === "string"
            ? it.variant.preorderShipsOn
            : (it.variant.preorderShipsOn as Date).toISOString().slice(0, 10);
        if (!orderShipsOn || d > orderShipsOn) orderShipsOn = d;
      }
    }

    let status = "pending";
    let paymentStatus = "pending";
    if (paymentOutcome === "paid") {
      status = "confirmed";
      paymentStatus = "paid";
    } else if (paymentOutcome === "cod") {
      status = "pending";
      paymentStatus = "cod_pending";
    }
    if (delivered) {
      status = "delivered";
      if (paymentOutcome === "cod") paymentStatus = "cod_collected";
    }
    const moneyIn = paymentStatus === "paid" || paymentStatus === "cod_collected";

    const [order] = await tx
      .insert(schema.orders)
      .values({
        id: orderId,
        tenantId: ctx.tenantId,
        number: orderNumber,
        customerId: input.customerId ?? null,
        email: input.email,
        phone: cleanPhoneValue(input.phone),
        currency: mkt.currency,
        marketId: mkt.id,
        taxBreakdown: regime === "market" ? (marketTax?.lines ?? []) : null,
        gstStatus: mkt.gstStatus,
        status,
        paymentStatus,
        fulfillmentStatus: delivered ? "delivered" : "unfulfilled",
        source: opts.source ?? "admin",
        // Staff-typed orders are offline unless the merchant says otherwise; an order a buyer placed through the website
        // (a B2B sales order) is online (owner decision 2026-12-16).
        channel: input.channel ?? (opts.source === "b2b" ? "online" : "offline"),
        ...(orderDate ? { placedAt: orderDate } : {}),
        paidOn: orderDate && (moneyIn || delivered) ? orderDate : null,
        subtotal,
        discountTotal,
        shippingTotal,
        extraCharges: (opts.extraCharges ?? []).filter((c) => c.amount > 0),
        taxTotal: grandTax,
        codFee,
        grandTotal,
        shipsOn: orderShipsOn,
        shippingAddress: input.shippingAddress,
        billingAddress: input.billingAddress ?? input.shippingAddress,
        placeOfSupplyState: destinationState,
        tags: input.tags ?? [],
      })
      .returning();

    if (!order) {
      throw new Error("Failed to create draft order");
    }
    if (courierQuote) await claimCourierQuote(tx, ctx.tenantId, courierQuote.id, order.id);

    const insertedItems: Array<{ id: string; quantity: number }> = [];
    for (let idx = 0; idx < itemCalculations.length; idx++) {
      const it = itemCalculations[idx];
      const calc = lineTaxCalcs[idx];
      if (!it || !calc) continue;
      const [insertedItem] = await tx.insert(schema.orderItems).values({
        tenantId: ctx.tenantId,
        orderId: order.id,
        variantId: it.variant.id,
        productTitle: it.productTitle,
        variantTitle: it.variant.title,
        sku: it.variant.sku,
        hsn: calc.hsn,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        discountAmount: calc.discountAmount,
        taxRateBps: calc.taxRateBps,
        taxableValuePaise: calc.taxableAmount,
        taxPaise: calc.taxPaise,
        taxLines: marketTax?.lineTaxes[idx] ?? null,
        cgst: calc.cgst,
        sgst: calc.sgst,
        igst: calc.igst,
        total: it.lineTotal,
        shipsOn:
          it.variant.preorderEnabled && it.variant.preorderShipsOn
            ? typeof it.variant.preorderShipsOn === "string"
              ? it.variant.preorderShipsOn
              : (it.variant.preorderShipsOn as Date).toISOString().slice(0, 10)
            : null,
        costPrice: it.variant.costPrice != null ? Number(it.variant.costPrice) : null,
        fulfilledQty: delivered ? it.quantity : 0,
      }).returning({ id: schema.orderItems.id, quantity: schema.orderItems.quantity });
      if (insertedItem) insertedItems.push(insertedItem);
    }

    // Written directly, not through the lifecycle: nothing is being shipped now and the buyer must not be messaged.
    if (delivered && loc) {
      const [fulfillment] = await tx
        .insert(schema.fulfillments)
        .values({ tenantId: ctx.tenantId, orderId: order.id, locationId: loc.id, status: "delivered", carrier: "Self-delivery", shippedAt: orderDate, deliveredAt: orderDate })
        .returning({ id: schema.fulfillments.id });
      if (fulfillment && insertedItems.length > 0) {
        await tx.insert(schema.fulfillmentItems).values(
          insertedItems.map((i) => ({ tenantId: ctx.tenantId, fulfillmentId: fulfillment.id, orderItemId: i.id, quantity: i.quantity })),
        );
      }
    }

    await tx.insert(schema.paymentIntents).values({
      tenantId: ctx.tenantId,
      orderId: order.id,
      provider: paymentOutcome === "cod" ? "cod" : "manual",
      amount: grandTotal,
      currency: mkt.currency,
      status: paymentOutcome === "paid" ? "captured" : paymentOutcome === "cod" ? paymentStatus : "created",
      providerOrderId: paymentOutcome === "paid" ? (input.paymentReference ?? null) : null,
    });
    if (moneyIn || delivered) {
      await commitReservation(tx, ctx.tenantId, { orderId: order.id });
      if (rt._jobs) {
        await rt._jobs.send(QUEUE_NAMES.FINANCE_POST, { tenantId: ctx.tenantId, kind: "order", id: order.id });
        if (input.customerId) {
          await rt._jobs.send(QUEUE_NAMES.CUSTOMERS_REFRESH_METRICS, { tenantId: ctx.tenantId, customerId: input.customerId });
        }
      }
    }

    if (input.notes) {
      const authorId =
        ctx.actor.type === "staff" ? ctx.actor.userId : "00000000-0000-0000-0000-000000000000";
      await tx.insert(schema.orderNotes).values({
        tenantId: ctx.tenantId,
        orderId: order.id,
        authorId,
        body: input.notes,
      });
    }

    const staffId = ctx.actor.type === "staff" ? ctx.actor.userId : "system";

    await tx.insert(schema.orderEvents).values({
      tenantId: ctx.tenantId,
      orderId: order.id,
      type: "order.draft_created",
      message: orderDate
        ? `Back-dated order ${orderNumber} recorded for ${input.orderDate}${delivered ? " as delivered" : ""}`
        : opts.source === "b2b" ? `Order ${orderNumber} placed from a B2B sales order` : `Draft order ${orderNumber} created by admin staff`,
      actorType: "staff",
      actorId: staffId,
    });

    if (paymentOutcome === "due") {
      // Payment is owed but no link goes out; the merchant marks it paid from the order page when the money arrives.
      await tx.insert(schema.orderEvents).values({
        tenantId: ctx.tenantId,
        orderId: order.id,
        type: "order.payment_due",
        message: "Payment due. No pay link was sent; mark the order paid when the money arrives",
        actorType: "staff",
        actorId: staffId,
      });
    }

    if (paymentOutcome === "paid") {
      await tx.insert(schema.orderEvents).values({
        tenantId: ctx.tenantId,
        orderId: order.id,
        type: "order.payment_received",
        message: `Payment marked as received by admin staff${input.paymentReference ? ` (Ref: ${input.paymentReference})` : ""}`,
        actorType: "staff",
        actorId: staffId,
      });
    }

    await tx.insert(schema.auditLogs).values({
      tenantId: ctx.tenantId,
      actorType: ctx.actor.type,
      actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null,
      action: "order.draft_created",
      targetType: "order",
      targetId: order.id,
      diff: {
        orderNumber,
        grandTotal,
        paymentOutcome,
        itemsCount: itemCalculations.length,
        ...(orderDate ? { orderDate: input.orderDate, deductStock: takesStock, alreadyDelivered: delivered } : {}),
      },
    });

    await opts.onCreated?.(tx, { id: order.id, number: order.number, grandTotal: Number(order.grandTotal) });

    if (input.manualDiscount) {
      // The timeline says what the discount was for, not just that there was one.
      const d = input.manualDiscount;
      const amountText = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(discountTotal / 100);
      await tx.insert(schema.orderEvents).values({
        tenantId: ctx.tenantId,
        orderId: order.id,
        type: "order.discount_applied",
        message: `Manual discount of ${amountText}${d.type === "percent" ? ` (${d.value}%)` : ""} applied: ${d.reason?.trim() ?? ""}`.trim(),
        actorType: "staff",
        actorId: staffId,
      });
      await tx.insert(schema.auditLogs).values({
        tenantId: ctx.tenantId,
        actorType: ctx.actor.type,
        actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null,
        action: "order.discount_applied",
        targetType: "order",
        targetId: order.id,
        diff: {
          discountTotal,
          type: input.manualDiscount.type,
          value: input.manualDiscount.value,
          reason: input.manualDiscount.reason,
        },
      });
    }

    if (input.shippingOverride) {
      await tx.insert(schema.auditLogs).values({
        tenantId: ctx.tenantId,
        actorType: ctx.actor.type,
        actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null,
        action: "order.shipping_override",
        targetType: "order",
        targetId: order.id,
        diff: {
          shippingTotal,
          reason: input.shippingOverride.reason,
        },
      });
    }

    for (const it of itemCalculations) {
      if (it.unitPriceOverride != null) {
        await tx.insert(schema.auditLogs).values({
          tenantId: ctx.tenantId,
          actorType: ctx.actor.type,
          actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null,
          action: "order.item_price_override",
          targetType: "order",
          targetId: order.id,
          diff: {
            variantId: it.variant.id,
            originalPrice: Number(it.variant.price),
            overridePrice: Number(it.unitPrice),
            reason: it.unitPriceOverrideReason,
          },
        });
      }
    }

    if (input.quoteId) {
      await tx
        .update(schema.quoteRequests)
        .set({
          orderId: order.id,
          status: "quoted",
          quotedTotal: grandTotal,
          quotedAt: new Date(),
          validUntil: sql`now() + make_interval(days => 7)`,
          updatedAt: new Date(),
        })
        .where(and(eq(schema.quoteRequests.tenantId, ctx.tenantId), eq(schema.quoteRequests.id, input.quoteId)));

      await tx.insert(schema.auditLogs).values({
        tenantId: ctx.tenantId,
        actorType: ctx.actor.type,
        actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null,
        action: "quote.order_linked",
        targetType: "quote",
        targetId: input.quoteId,
        diff: {
          orderId: order.id,
          orderNumber,
          grandTotal,
        },
      });
    }

    // "Payment pending (pay link)": the customer gets an email with a link to pay (ADR-006: queued, sent after commit).
    // Back-dated and B2B orders never email the buyer from here.
    if (paymentOutcome === "pending" && input.email && !orderDate && opts.source !== "b2b") {
      await rt._jobs?.send(QUEUE_NAMES.ORDER_CREATED, { orderId: order.id, tenantId: ctx.tenantId, paymentRequest: true });
    }

    return {
      orderId: order.id,
      orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      subtotal,
      discountTotal,
      shippingTotal,
      taxTotal: grandTax,
      grandTotal,
    };
  });
}

/** Corrects an order's sales channel. Audited, because it moves the order between the channel totals in reports. */
export async function setAdminOrderChannel(rt: Runtime, ctx: TenantContext, input: { id: string; channel: "online" | "offline" }) {
  assertPermission(ctx, "orders.write");
  return await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [order] = await tx
      .select({ channel: schema.orders.channel })
      .from(schema.orders)
      .where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, input.id)))
      .for("update");
    if (!order) throw new Error("Not Found: Order not found");
    if (order.channel === input.channel) return { success: true as const };
    await tx
      .update(schema.orders)
      .set({ channel: input.channel, updatedAt: new Date() })
      .where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, input.id)));
    const actorId = ctx.actor.type === "staff" ? ctx.actor.userId : null;
    await tx.insert(schema.orderEvents).values({
      tenantId: ctx.tenantId,
      orderId: input.id,
      type: "order.channel_changed",
      message: `Sales channel changed to ${input.channel === "online" ? "Online" : "POS / Offline"}`,
      data: { from: order.channel, to: input.channel },
      actorType: ctx.actor.type,
      actorId,
      visibleToCustomer: false,
    });
    await tx.insert(schema.auditLogs).values({
      tenantId: ctx.tenantId,
      actorType: ctx.actor.type,
      actorId,
      action: "order.channel_changed",
      targetType: "order",
      targetId: input.id,
      diff: { before: { channel: order.channel }, after: { channel: input.channel } },
    });
    return { success: true as const };
  });
}

export async function addAdminOrderNote(
  rt: Runtime,
  ctx: TenantContext,
  input: { id: string; body: string },
) {
  assertPermission(ctx, "orders.write");
  const db = rt._db.db;

  return await withTenant(db, ctx.tenantId, async (tx) => {
    const authorId = ctx.actor.type === "staff" ? ctx.actor.userId : "system";
    const [note] = await tx
      .insert(schema.orderNotes)
      .values({
        tenantId: ctx.tenantId,
        orderId: input.id,
        authorId,
        body: input.body,
      })
      .returning();

    if (!note) {
      throw new Error("Failed to add order note");
    }

    return {
      success: true,
      noteId: note.id,
    };
  });
}

export async function cancelAdminOrder(
  rt: Runtime,
  ctx: TenantContext,
  input: { id: string; reason: string },
) {
  assertPermission(ctx, "orders.cancel");
  await transitionOrder(
    rt,
    ctx,
    input.id,
    {
      type: "order.cancel",
      reason: input.reason,
    },
  );

  return { success: true };
}

export async function createAdminFulfillment(
  rt: Runtime,
  ctx: TenantContext,
  input: {
    id: string;
    locationId?: string | undefined;
    carrier?: string | undefined;
    awb?: string | undefined;
    items?: Array<{ orderItemId: string; quantity: number }> | undefined;
  },
) {
  assertPermission(ctx, "orders.write");
  const db = rt._db.db;

  const fulfillmentEnabled = await isFeatureEnabled(db, ctx.tenantId, "fulfillment");
  if (!fulfillmentEnabled) {
    throw new FeatureDisabledError("fulfillment", "Fulfillment is currently disabled for this store");
  }

  return await withTenant(db, ctx.tenantId, async (tx) => {
    const [ord] = await tx
      .select({ shipsOn: schema.orders.shipsOn, preorderReleasedAt: schema.orders.preorderReleasedAt })
      .from(schema.orders)
      .where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, input.id)))
      .limit(1);

    const today = new Date().toISOString().slice(0, 10);
    if (ord?.shipsOn && !ord.preorderReleasedAt && String(ord.shipsOn) > today) {
      throw new Error(`Precondition: Pre-order ships on ${ord.shipsOn}`);
    }

    let locationId = input.locationId;
    if (!locationId) {
      const [loc] = await tx
        .select({ id: schema.locations.id })
        .from(schema.locations)
        .where(and(eq(schema.locations.tenantId, ctx.tenantId), eq(schema.locations.isDefault, true)))
        .limit(1);
      locationId = loc?.id;
      if (!locationId) {
        const [anyLoc] = await tx
          .select({ id: schema.locations.id })
          .from(schema.locations)
          .where(eq(schema.locations.tenantId, ctx.tenantId))
          .limit(1);
        locationId = anyLoc?.id;
      }
    }
    if (!locationId) throw new Error("No inventory location found to fulfill from");

    const [fulfillment] = await tx
      .insert(schema.fulfillments)
      .values({
        tenantId: ctx.tenantId,
        orderId: input.id,
        locationId,
        status: "pending",
        carrier: input.carrier ?? "Shiprocket",
        awb: input.awb ?? null,
      })
      .returning();

    if (!fulfillment) throw new Error("Failed to create fulfillment record");

    // Line items
    const orderItems = await tx
      .select()
      .from(schema.orderItems)
      .where(eq(schema.orderItems.orderId, input.id));

    const itemsToPack = input.items ?? orderItems.map((oi) => ({ orderItemId: oi.id, quantity: oi.quantity }));
    for (const it of itemsToPack) {
      await tx.insert(schema.fulfillmentItems).values({
        tenantId: ctx.tenantId,
        fulfillmentId: fulfillment.id,
        orderItemId: it.orderItemId,
        quantity: it.quantity,
      });

      // Update fulfilledQty on order_item
      await tx
        .update(schema.orderItems)
        .set({
          fulfilledQty: sql`${schema.orderItems.fulfilledQty} + ${it.quantity}`,
        })
        .where(eq(schema.orderItems.id, it.orderItemId));
    }

    // Progress fulfillment to label_created
    await transitionFulfillment(
      { ...rt, _db: { db: tx } } as unknown as Runtime,
      ctx,
      fulfillment.id,
      {
        type: "fulfillment.create_label",
        carrier: input.carrier ?? "Shiprocket",
        awb: input.awb,
      },
      tx,
    );

    // Update order fulfillment_status
    await tx
      .update(schema.orders)
      .set({
        fulfillmentStatus: "fulfilled",
      })
      .where(eq(schema.orders.id, input.id));

    return {
      fulfillmentId: fulfillment.id,
      status: "label_created",
    };
  });
}

export async function createAdminOrderInvoice(
  rt: Runtime,
  ctx: TenantContext,
  input: { id: string },
) {
  assertPermission(ctx, "orders.write");
  const inv = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const created = await generateInvoice(rt, ctx, { orderId: input.id }, tx);
    if (!created.alreadyIssued) {
      await tx.insert(schema.auditLogs).values({
        tenantId: ctx.tenantId,
        actorType: ctx.actor.type,
        actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null,
        action: "order.invoice_created",
        targetType: "order",
        targetId: input.id,
        diff: { invoiceId: created.invoiceId, number: created.number },
      });
    }
    return created;
  });
  return {
    invoiceId: inv.invoiceId,
    invoiceNumber: inv.number,
  };
}

export interface BulkOrderOperationOutput {
  results: Array<{ id: string; ok: boolean; reason?: string }>;
  successCount: number;
  skippedCount: number;
}

export async function archiveOrders(
  rt: Runtime,
  ctx: TenantContext,
  input: { ids: string[] },
): Promise<BulkOrderOperationOutput> {
  assertPermission(ctx, "orders.write");
  const db = rt._db.db;
  const ids = Array.from(new Set(input.ids)).slice(0, 100);

  return await withTenant(db, ctx.tenantId, async (tx) => {
    const results: Array<{ id: string; ok: boolean; reason?: string }> = [];

    for (const id of ids) {
      const [order] = await tx
        .select({
          id: schema.orders.id,
          number: schema.orders.number,
          status: schema.orders.status,
          archivedAt: schema.orders.archivedAt,
        })
        .from(schema.orders)
        .where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, id)))
        .limit(1);

      if (!order) {
        results.push({ id, ok: false, reason: "Order not found" });
        continue;
      }

      if (order.archivedAt) {
        results.push({ id, ok: false, reason: "Order is already archived" });
        continue;
      }

      const terminalStatuses = ["delivered", "cancelled", "returned"];
      if (!terminalStatuses.includes(order.status)) {
        results.push({
          id,
          ok: false,
          reason: `Order is still open (status is '${order.status}'). Cancel or complete it first.`,
        });
        continue;
      }

      const now = new Date();
      const actorUserId = ctx.actor.type === "staff" ? ctx.actor.userId : null;

      await tx
        .update(schema.orders)
        .set({
          archivedAt: now,
          archivedBy: actorUserId,
          updatedAt: now,
        })
        .where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, id)));

      await tx.insert(schema.auditLogs).values({
        tenantId: ctx.tenantId,
        actorType: ctx.actor.type,
        actorId: actorUserId,
        action: "order.archived",
        targetType: "order",
        targetId: id,
        diff: {
          orderNumber: order.number,
          archivedAt: now.toISOString(),
        },
      });

      await tx.insert(schema.orderEvents).values({
        tenantId: ctx.tenantId,
        orderId: id,
        type: "order.archived",
        message: "Order archived",
        actorType: ctx.actor.type,
        actorId: actorUserId,
        data: { archivedAt: now.toISOString() },
      });

      results.push({ id, ok: true });
    }

    const successCount = results.filter((r) => r.ok).length;
    const skippedCount = results.length - successCount;
    return { results, successCount, skippedCount };
  });
}

export async function unarchiveOrders(
  rt: Runtime,
  ctx: TenantContext,
  input: { ids: string[] },
): Promise<BulkOrderOperationOutput> {
  assertPermission(ctx, "orders.write");
  const db = rt._db.db;
  const ids = Array.from(new Set(input.ids)).slice(0, 100);

  return await withTenant(db, ctx.tenantId, async (tx) => {
    const results: Array<{ id: string; ok: boolean; reason?: string }> = [];

    for (const id of ids) {
      const [order] = await tx
        .select({
          id: schema.orders.id,
          number: schema.orders.number,
          archivedAt: schema.orders.archivedAt,
        })
        .from(schema.orders)
        .where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, id)))
        .limit(1);

      if (!order) {
        results.push({ id, ok: false, reason: "Order not found" });
        continue;
      }

      if (!order.archivedAt) {
        results.push({ id, ok: false, reason: "Order is not archived" });
        continue;
      }

      const now = new Date();
      const actorUserId = ctx.actor.type === "staff" ? ctx.actor.userId : null;

      await tx
        .update(schema.orders)
        .set({
          archivedAt: null,
          archivedBy: null,
          updatedAt: now,
        })
        .where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, id)));

      await tx.insert(schema.auditLogs).values({
        tenantId: ctx.tenantId,
        actorType: ctx.actor.type,
        actorId: actorUserId,
        action: "order.unarchived",
        targetType: "order",
        targetId: id,
        diff: {
          orderNumber: order.number,
          unarchivedAt: now.toISOString(),
        },
      });

      await tx.insert(schema.orderEvents).values({
        tenantId: ctx.tenantId,
        orderId: id,
        type: "order.unarchived",
        message: "Order unarchived",
        actorType: ctx.actor.type,
        actorId: actorUserId,
        data: { unarchivedAt: now.toISOString() },
      });

      results.push({ id, ok: true });
    }

    const successCount = results.filter((r) => r.ok).length;
    const skippedCount = results.length - successCount;
    return { results, successCount, skippedCount };
  });
}

/**
 * Reverses every ledger entry an order put in the books (its sale, refunds, restocks and shipment), so a deleted order
 * leaves no money behind. The ledger is append-only (ADR-022), so nothing is removed from it.
 */
async function reverseOrderLedger(tx: Db, tenantId: string, orderId: string, orderNumber: string, relatedIds: string[]): Promise<void> {
  const entries = await tx
    .select()
    .from(schema.ledgerEntries)
    .where(
      and(
        eq(schema.ledgerEntries.tenantId, tenantId),
        or(inArray(schema.ledgerEntries.sourceId, [orderId, ...relatedIds]), like(schema.ledgerEntries.key, `order:${orderId.toLowerCase()}:%`)),
      ),
    );
  await postLedgerEntries(
    tx,
    tenantId,
    entries.map((e) => ({
      date: e.date,
      book: e.book as LedgerPosting["book"],
      debit: e.credit as LedgerPosting["debit"],
      credit: e.debit as LedgerPosting["credit"],
      amount: Number(e.amount),
      currency: e.currency,
      source: { kind: e.sourceKind as LedgerPosting["source"]["kind"], id: e.sourceId, ref: e.sourceRef },
      key: `void:${e.key}`,
      note: `Order ${orderNumber} deleted`,
    })),
    { strict: true },
  );
}

/**
 * Removes one order and everything that goes with it, inside the caller's transaction. The caller has checked the
 * permission and that it may go; B2B deletion shares this, so both lists delete the same way.
 */
export async function deleteOrderRecords(tx: Db, rt: Runtime, ctx: TenantContext, order: typeof schema.orders.$inferSelect): Promise<void> {
  const id = order.id;
  const actorUserId = ctx.actor.type === "staff" ? ctx.actor.userId : null;
  const ofOrder = <T extends { tenantId: AnyPgColumn; orderId: AnyPgColumn }>(table: T) =>
    and(eq(table.tenantId, ctx.tenantId), eq(table.orderId, id));

  await assertNoLiveCourierBooking(tx, ctx.tenantId, id);
  const invoices = await tx.select({ number: schema.invoices.number, type: schema.invoices.type }).from(schema.invoices).where(ofOrder(schema.invoices));
  const refunds = await tx.select({ id: schema.refunds.id, amount: schema.refunds.amount }).from(schema.refunds).where(ofOrder(schema.refunds));
  const shipments = await tx.select({ id: schema.fulfillments.id }).from(schema.fulfillments).where(ofOrder(schema.fulfillments));
  const returns = await tx.select({ id: schema.returns.id }).from(schema.returns).where(ofOrder(schema.returns));
  const items = await tx.select({ id: schema.orderItems.id }).from(schema.orderItems).where(ofOrder(schema.orderItems));

  // Adjustments are deleted with the order, so what they put in the books is taken back with it.
  const adjustments = await tx.select({ id: schema.orderAdjustments.id }).from(schema.orderAdjustments).where(ofOrder(schema.orderAdjustments));
  await reverseOrderLedger(tx, ctx.tenantId, id, order.number, [...refunds, ...shipments, ...returns, ...adjustments].map((r) => r.id));
  // Stock still held for the order goes back on sale; stock already sold stays sold.
  await releaseReservation(tx, ctx.tenantId, { orderId: id, reason: "cancelled" });
  await tx.delete(schema.inventoryReservations).where(ofOrder(schema.inventoryReservations));

  // These point at the order with a two-column key, where ON DELETE SET NULL would also clear tenant_id.
  await tx
    .update(schema.returns)
    .set({ exchangeOrderId: null })
    .where(and(eq(schema.returns.tenantId, ctx.tenantId), eq(schema.returns.exchangeOrderId, id)));
  await tx.update(schema.quoteRequests).set({ orderId: null }).where(ofOrder(schema.quoteRequests));
  if (items.length > 0) {
    await tx
      .update(schema.reviews)
      .set({ orderItemId: null })
      .where(and(eq(schema.reviews.tenantId, ctx.tenantId), inArray(schema.reviews.orderItemId, items.map((i) => i.id))));
  }

  // Invoices before returns (a credit note points at its return); everything else cascades from the order.
  await tx.delete(schema.invoices).where(ofOrder(schema.invoices));
  await tx.delete(schema.refunds).where(ofOrder(schema.refunds));
  await tx.delete(schema.returns).where(ofOrder(schema.returns));
  await tx.delete(schema.fulfillments).where(ofOrder(schema.fulfillments));
  await tx.delete(schema.orders).where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, id)));

  // Audit log: what was removed, with no customer PII.
  await tx.insert(schema.auditLogs).values({
    tenantId: ctx.tenantId,
    actorType: ctx.actor.type,
    actorId: actorUserId,
    action: "order.deleted",
    targetType: "order",
    targetId: id,
    diff: {
      orderNumber: order.number,
      placedAt: order.placedAt.toISOString(),
      total: Number(order.grandTotal),
      currency: order.currency,
      status: order.status,
      paymentStatus: order.paymentStatus,
      invoices: invoices.map((i) => `${i.type}:${i.number}`),
      refunded: refunds.reduce((sum, r) => sum + Number(r.amount), 0),
      actor: actorUserId ?? ctx.actor.type,
    },
  });

  if (order.customerId && rt._jobs) {
    await rt._jobs.send(QUEUE_NAMES.CUSTOMERS_REFRESH_METRICS, { tenantId: ctx.tenantId, customerId: order.customerId });
  }
}

/**
 * Permanently deletes archived orders, whatever their status (owner decision 2026-12-08, replaces the 2026-10-08 rule that
 * allowed only unpaid cancelled orders). Invoices, refunds, returns and shipments go with the order; their numbers stay in
 * the audit log and are never issued again. Costs recorded against the order stay in Expenses.
 */
export async function deleteOrders(
  rt: Runtime,
  ctx: TenantContext,
  input: { ids: string[] },
): Promise<BulkOrderOperationOutput> {
  assertPermission(ctx, "orders.delete");
  const db = rt._db.db;
  const ids = Array.from(new Set(input.ids)).slice(0, 100);

  return await withTenant(db, ctx.tenantId, async (tx) => {
    const results: Array<{ id: string; ok: boolean; reason?: string }> = [];

    for (const id of ids) {
      const [order] = await tx
        .select()
        .from(schema.orders)
        .where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, id)))
        .for("update");

      if (!order) {
        results.push({ id, ok: false, reason: "Order not found" });
        continue;
      }
      if (!order.archivedAt) {
        results.push({ id, ok: false, reason: "Order must be archived before it can be deleted" });
        continue;
      }

      await deleteOrderRecords(tx, rt, ctx, order);

      results.push({ id, ok: true });
    }

    const successCount = results.filter((r) => r.ok).length;
    const skippedCount = results.length - successCount;
    return { results, successCount, skippedCount };
  });
}
