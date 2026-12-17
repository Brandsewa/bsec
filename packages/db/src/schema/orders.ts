import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantForeignKey, tenantTable } from "../tenant-table.ts";
import { citext } from "./custom-types.ts";
import { variants } from "./catalog.ts";
import { markets } from "./markets.ts";

/**
 * Orders (PLAN §5.7 / M4).
 * Single authoritative order entity with per-tenant sequential numbering.
 */
export const orders = tenantTable(
  "orders",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    number: text("number").notNull(),
    customerId: uuid("customer_id"),
    email: citext("email").notNull(),
    phone: text("phone").notNull(),
    /** The charged (presentment) currency. */
    currency: text("currency").notNull().default("INR"),
    /** ADR-040: the market, the store base currency, the rate used and the total in base currency. null on older orders. */
    marketId: uuid("market_id"),
    /** State Pricing app: the state the order was priced for (snapshot, ADR-044). */
    priceRegion: text("price_region"),
    baseCurrency: text("base_currency"),
    fxRate: numeric("fx_rate", { precision: 18, scale: 8 }),
    baseGrandTotal: bigint("base_grand_total", { mode: "number" }),
    /** [{ name, rateBps, amount }] from the generic market tax engine (ADR-040). */
    taxBreakdown: jsonb("tax_breakdown"),
    /** The Indian seller's GST status when the order was placed (ADR-057); null = not answered, or not Indian. */
    gstStatus: text("gst_status"),
    /** The market policy text as it was at purchase; later edits never change an existing order. */
    policySnapshot: jsonb("policy_snapshot"),
    status: text("status").notNull().default("pending"),
    paymentStatus: text("payment_status").notNull().default("pending"),
    fulfillmentStatus: text("fulfillment_status").notNull().default("unfulfilled"),
    subtotal: bigint("subtotal", { mode: "number" }).notNull(),
    discountTotal: bigint("discount_total", { mode: "number" }).notNull().default(0),
    shippingTotal: bigint("shipping_total", { mode: "number" }).notNull().default(0),
    taxTotal: bigint("tax_total", { mode: "number" }).notNull().default(0),
    grandTotal: bigint("grand_total", { mode: "number" }).notNull(),
    codFee: bigint("cod_fee", { mode: "number" }).notNull().default(0),
    shippingAddress: jsonb("shipping_address").notNull(),
    billingAddress: jsonb("billing_address"),
    placeOfSupplyState: text("place_of_supply_state"),
    source: text("source").notNull().default("web"),
    /** Where the sale happened (owner 2026-12-14): 'online' (storefront, old website) or 'offline' (POS, in person). Reports split on it. */
    channel: text("channel").notNull().default("online"),
    /** Internal only, signed, in the store currency: shipping really paid less what the customer was charged (migration 0150). */
    /** Named charges (packaging, handling...) inside shipping_total, shown as their own lines: [{ label, amount }] (migration 0151). */
    extraCharges: jsonb("extra_charges").$type<Array<{ label: string; amount: number }>>().notNull().default(sql`'[]'::jsonb`),
    shippingAdjustment: bigint("shipping_adjustment", { mode: "number" }).notNull().default(0),
    cartId: uuid("cart_id"),
    idempotencyKey: text("idempotency_key"),
    shipsOn: date("ships_on"),
    preorderReleasedAt: timestamp("preorder_released_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    tags: text("tags").array().notNull().default(sql`ARRAY[]::text[]`),
    termsPolicyVersionId: uuid("terms_policy_version_id"),
    termsAcceptedAt: timestamp("terms_accepted_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    archivedBy: uuid("archived_by"),
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull().default(sql`now()`),
    /** Back-dated orders only: when the money actually arrived, so the books use that date and not the day it was typed in. */
    paidOn: timestamp("paid_on", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("orders_tenant_number_uniq").on(t.tenantId, t.number),
    check("orders_channel_chk", sql`${t.channel} in ('online', 'offline')`),
    unique("orders_tenant_id_uniq").on(t.tenantId, t.id),
    unique("orders_tenant_idempotency_key_uniq").on(t.tenantId, t.idempotencyKey),
    index("orders_tenant_status_idx").on(t.tenantId, t.status),
    index("orders_tenant_payment_status_idx").on(t.tenantId, t.paymentStatus),
    index("orders_tenant_customer_id_idx").on(t.tenantId, t.customerId),
    index("orders_tenant_placed_at_idx").on(t.tenantId, t.placedAt),
    index("orders_tenant_ships_on_idx").on(t.tenantId, t.shipsOn).where(sql`ships_on is not null`),
    index("orders_tenant_archived_at_idx").on(t.tenantId, t.archivedAt),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.marketId, target: markets, name: "orders_market_fk", onDelete: "restrict" }),
  ],
);

/**
 * Order Items (PLAN §5.7 / M4).
 * Line item snapshot at purchase time.
 */
export const orderItems = tenantTable(
  "order_items",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    orderId: uuid("order_id").notNull(),
    /**
     * The variant sold. null once that variant has been deleted: the line keeps its own copy of title, SKU, price, tax
     * and cost, so the order still reads and invoices the same (migration 0122, decision 2026-11-26).
     */
    variantId: uuid("variant_id"),
    productTitle: text("product_title").notNull(),
    variantTitle: text("variant_title"),
    sku: text("sku"),
    hsn: text("hsn"),
    quantity: integer("quantity").notNull(),
    unitPrice: bigint("unit_price", { mode: "number" }).notNull(),
    shipsOn: date("ships_on"),
    discountAmount: bigint("discount_amount", { mode: "number" }).notNull().default(0),
    taxRateBps: integer("tax_rate_bps").notNull().default(0),
    taxableValuePaise: integer("taxable_value_paise"),
    taxPaise: integer("tax_paise"),
    /** ADR-056: [{ name, rateBps, amount }] charged on this line by the market tax rows; null for other orders. */
    taxLines: jsonb("tax_lines"),
    cgst: bigint("cgst", { mode: "number" }).notNull().default(0),
    sgst: bigint("sgst", { mode: "number" }).notNull().default(0),
    igst: bigint("igst", { mode: "number" }).notNull().default(0),
    total: bigint("total", { mode: "number" }).notNull(),
    fulfilledQty: integer("fulfilled_qty").notNull().default(0),
    returnedQty: integer("returned_qty").notNull().default(0),
    costPrice: bigint("cost_price", { mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("order_items_tenant_id_uniq").on(t.tenantId, t.id),
    index("order_items_tenant_order_idx").on(t.tenantId, t.orderId),
    // Reports and "is this variant ordered" checks read order lines by variant (audit A10-02, migration 0114).
    index("order_items_tenant_variant_idx").on(t.tenantId, t.variantId),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.orderId,
      target: orders,
      name: "order_items_order_fk",
      onDelete: "cascade",
    }),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.variantId,
      target: variants,
      name: "order_items_variant_fk",
      // The SQL is ON DELETE SET NULL ("variant_id"): only the variant column is cleared, tenant_id stays (migration 0122).
      onDelete: "set null",
    }),
  ],
);

/**
 * Order Events (PLAN §5.7 / M4).
 * Immutable append-only audit trail and timeline for state transitions.
 */
/**
 * Internal, signed corrections to one order's economics: shipping, damage and claims, or anything else, each with remarks.
 * Amounts are in the store currency; positive adds to the order's costs, negative takes away. Never shown to the customer
 * (migration 0152). `posted` is true when the amount reached the books.
 */
export const orderAdjustments = tenantTable(
  "order_adjustments",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    orderId: uuid("order_id").notNull(),
    /** shipping | damage_claims | other */
    type: text("type").notNull(),
    amount: bigint("amount", { mode: "number" }).notNull(),
    remarks: text("remarks").notNull().default(""),
    posted: boolean("posted").notNull().default(false),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    index("order_adjustments_tenant_order_idx").on(t.tenantId, t.orderId, t.createdAt),
    check("order_adjustments_type_chk", sql`${t.type} in ('shipping', 'damage_claims', 'other')`),
    check("order_adjustments_amount_chk", sql`${t.amount} <> 0`),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.orderId, target: orders, name: "order_adjustments_order_fk", onDelete: "cascade" }),
  ],
);

export const orderEvents = tenantTable(
  "order_events",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    orderId: uuid("order_id").notNull(),
    type: text("type").notNull(),
    message: text("message").notNull(),
    data: jsonb("data").notNull().default(sql`'{}'::jsonb`),
    actorType: text("actor_type").notNull().default("system"),
    actorId: text("actor_id"),
    visibleToCustomer: boolean("visible_to_customer").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    index("order_events_tenant_order_idx").on(t.tenantId, t.orderId),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.orderId,
      target: orders,
      name: "order_events_order_fk",
      onDelete: "cascade",
    }),
  ],
);

/**
 * Order Notes (PLAN §5.7 / M4).
 * Internal store admin staff notes on orders.
 */
export const orderNotes = tenantTable(
  "order_notes",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    orderId: uuid("order_id").notNull(),
    authorId: uuid("author_id").notNull(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    index("order_notes_tenant_order_idx").on(t.tenantId, t.orderId),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.orderId,
      target: orders,
      name: "order_notes_order_fk",
      onDelete: "cascade",
    }),
  ],
);

/**
 * Number Sequences (PLAN §11.2 / M4).
 * Gapless sequence generator per tenant for orders, invoices, credit notes, returns.
 */
export const numberSequences = tenantTable(
  "number_sequences",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    kind: text("kind").notNull(),
    scope: text("scope").notNull().default(""),
    prefix: text("prefix").notNull().default(""),
    nextValue: bigint("next_value", { mode: "number" }).notNull().default(1),
    padding: integer("padding").notNull().default(4),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("number_sequences_tenant_kind_scope_uniq").on(t.tenantId, t.kind, t.scope),
  ],
);

/**
 * Action Tokens (PLAN §5.7 / M4).
 * Secure, single-purpose, signed action links (e.g. COD confirmation, order tracking).
 */
export const actionTokens = tenantTable(
  "action_tokens",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    purpose: text("purpose").notNull(),
    targetId: text("target_id").notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("action_tokens_tenant_token_hash_uniq").on(t.tenantId, t.tokenHash),
    index("action_tokens_tenant_purpose_target_idx").on(t.tenantId, t.purpose, t.targetId),
  ],
);
