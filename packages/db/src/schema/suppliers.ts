/**
 * Supplier apps (ADR-078): which variants a supplier makes and ships, the orders sent to it and the parcels it reports.
 */
import { sql } from "drizzle-orm";
import { bigint, boolean, check, index, integer, jsonb, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { tenantForeignKey, tenantTable } from "../tenant-table.ts";
import { products, variants } from "./catalog.ts";
import { orders } from "./orders.ts";
import { fulfillments } from "./shipping.ts";

/** One supplier line of an order, fixed at the moment it was picked up. */
export interface SupplierOrderLine {
  orderItemId: string;
  externalProductId: string;
  sku: string;
  title: string;
  quantity: number;
  artworkUrl: string | null;
}

export const supplierProducts = tenantTable(
  "supplier_products",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    provider: text("provider").notNull(),
    externalProductId: text("external_product_id").notNull(),
    /** The supplier's variant; the product id itself where the supplier has no variants. */
    externalVariantId: text("external_variant_id").notNull(),
    productId: uuid("product_id").notNull(),
    variantId: uuid("variant_id").notNull(),
    /** What the supplier expects on an order line. */
    supplierSku: text("supplier_sku").notNull(),
    name: text("name").notNull(),
    costMinor: bigint("cost_minor", { mode: "number" }),
    costCurrency: text("cost_currency"),
    /** The last cost written to the variant, so a cost the merchant typed is never replaced. */
    costWritten: bigint("cost_written", { mode: "number" }),
    artworkUrl: text("artwork_url"),
    available: boolean("available").notNull().default(true),
    stockQty: integer("stock_qty"),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().default(sql`now()`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("supplier_products_tenant_id_uniq").on(t.tenantId, t.id),
    unique("supplier_products_external_uniq").on(t.tenantId, t.provider, t.externalVariantId),
    unique("supplier_products_variant_uniq").on(t.tenantId, t.variantId),
    index("supplier_products_product_idx").on(t.tenantId, t.productId),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.productId, target: products, name: "supplier_products_product_fk", onDelete: "cascade" }),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.variantId, target: variants, name: "supplier_products_variant_fk", onDelete: "cascade" }),
  ],
);

export const supplierOrders = tenantTable(
  "supplier_orders",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    provider: text("provider").notNull(),
    orderId: uuid("order_id").notNull(),
    /** pending_approval | queued | sending | sent | completed | failed | cancelled */
    status: text("status").notNull(),
    test: boolean("test").notNull().default(true),
    items: jsonb("items").$type<SupplierOrderLine[]>().notNull(),
    /** The exact body sent, so a retry repeats it byte for byte with the same idempotency key. */
    request: text("request"),
    /** Goes into the idempotency key; raised only after the supplier definitely refused the request. */
    revision: integer("revision").notNull().default(1),
    externalOrderId: text("external_order_id"),
    supplierStatus: text("supplier_status"),
    /** Why it waits for approval, or what went wrong. Shown to the merchant. */
    problem: text("problem"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    nextPollAt: timestamp("next_poll_at", { withTimezone: true }),
    cancelRequested: boolean("cancel_requested").notNull().default(false),
    approvedBy: uuid("approved_by"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("supplier_orders_tenant_id_uniq").on(t.tenantId, t.id),
    unique("supplier_orders_order_uniq").on(t.tenantId, t.provider, t.orderId),
    index("supplier_orders_status_idx").on(t.tenantId, t.status),
    index("supplier_orders_poll_idx").on(t.tenantId, t.nextPollAt),
    check("supplier_orders_status_chk", sql`${t.status} in ('pending_approval', 'queued', 'sending', 'sent', 'completed', 'failed', 'cancelled')`),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.orderId, target: orders, name: "supplier_orders_order_fk", onDelete: "cascade" }),
  ],
);

export const supplierShipments = tenantTable(
  "supplier_shipments",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    supplierOrderId: uuid("supplier_order_id").notNull(),
    /** The supplier's parcel id, or the tracking number where it has none. */
    externalId: text("external_id").notNull(),
    fulfillmentId: uuid("fulfillment_id"),
    carrier: text("carrier"),
    trackingNumber: text("tracking_number"),
    trackingUrl: text("tracking_url"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("supplier_shipments_tenant_id_uniq").on(t.tenantId, t.id),
    unique("supplier_shipments_external_uniq").on(t.tenantId, t.supplierOrderId, t.externalId),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.supplierOrderId, target: supplierOrders, name: "supplier_shipments_order_fk", onDelete: "cascade" }),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.fulfillmentId, target: fulfillments, name: "supplier_shipments_fulfillment_fk", onDelete: "cascade" }),
  ],
);
