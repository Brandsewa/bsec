import { sql } from "drizzle-orm";
import {
  bigint,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantForeignKey, tenantTable } from "../tenant-table.ts";
import { citext } from "./custom-types.ts";
import { variants } from "./catalog.ts";
import { markets } from "./markets.ts";

/**
 * Carts (PLAN §5.5 / M3).
 * Represents active, abandoned, converted, or expired storefront shopping carts.
 */
export const carts = tenantTable(
  "carts",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    token: text("token").notNull(),
    customerId: uuid("customer_id"),
    email: citext("email"),
    phone: text("phone"),
    currency: text("currency").notNull().default("INR"),
    /** The market this cart is priced in (ADR-040). null on carts created before markets existed. */
    marketId: uuid("market_id"),
    /** State Pricing app (ADR-044): the Indian state this cart is priced for, stamped by the server. null = default prices. */
    priceRegion: text("price_region"),
    discountCodes: text("discount_codes").array().notNull().default(sql`ARRAY[]::text[]`),
    shippingAddress: jsonb("shipping_address"),
    shippingRateId: text("shipping_rate_id"),
    notes: text("notes"),
    status: text("status").notNull().default("active"),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull().default(sql`now()`),
    recoveredAt: timestamp("recovered_at", { withTimezone: true }),
    recoverySentAt: timestamp("recovery_sent_at", { withTimezone: true }),
    /** The abandoned cart this one was restored from by a recovery link (ADR-074). The SET NULL lives in the migration. */
    recoveredFromCartId: uuid("recovered_from_cart_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("carts_tenant_token_uniq").on(t.tenantId, t.token),
    unique("carts_tenant_id_uniq").on(t.tenantId, t.id),
    index("carts_tenant_status_idx").on(t.tenantId, t.status),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.marketId, target: markets, name: "carts_market_fk", onDelete: "restrict" }),
  ],
);

/**
 * Cart Items (PLAN §5.5 / M3).
 * Line items within a shopping cart.
 */
export const cartItems = tenantTable(
  "cart_items",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    cartId: uuid("cart_id").notNull(),
    variantId: uuid("variant_id").notNull(),
    quantity: integer("quantity").notNull().default(1),
    /** Units of this line the store added by itself for a buy-x-get-y offer (the shopper's own are quantity minus this). */
    autoFreeQty: integer("auto_free_qty").notNull().default(0),
    unitPriceSnapshot: bigint("unit_price_snapshot", { mode: "number" }).notNull(),
    properties: jsonb("properties"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("cart_items_tenant_cart_variant_uniq").on(t.tenantId, t.cartId, t.variantId),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.cartId,
      target: carts,
      name: "cart_items_cart_fk",
      onDelete: "cascade",
    }),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.variantId,
      target: variants,
      name: "cart_items_variant_fk",
      onDelete: "restrict",
    }),
  ],
);

/**
 * One recovery email for one abandoned cart (ADR-074). Automatic reminders are one row per step, which the partial unique
 * index makes impossible to send twice. No address is stored: it is read from the cart when the email goes out.
 */
export const cartRecoveryMessages = tenantTable(
  "cart_recovery_messages",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    cartId: uuid("cart_id").notNull(),
    kind: text("kind").notNull(), // auto | manual
    step: integer("step"),
    subject: text("subject").notNull(),
    message: text("message"),
    discountCode: text("discount_code"),
    status: text("status").notNull().default("queued"), // queued | sending | sent | failed | skipped
    attempts: integer("attempts").notNull().default(0),
    error: text("error"),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("cart_recovery_messages_step_uniq").on(t.tenantId, t.cartId, t.step).where(sql`${t.step} IS NOT NULL`),
    index("cart_recovery_messages_cart_idx").on(t.tenantId, t.cartId),
    index("cart_recovery_messages_status_idx").on(t.tenantId, t.status),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.cartId, target: carts, name: "cart_recovery_messages_cart_fk", onDelete: "cascade" }),
  ],
);

/** Addresses that asked for no more cart reminders from this store (ADR-074). Only a hash of the address is kept. */
export const cartRecoverySuppressions = tenantTable(
  "cart_recovery_suppressions",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    emailHash: text("email_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [unique("cart_recovery_suppressions_uniq").on(t.tenantId, t.emailHash)],
);
