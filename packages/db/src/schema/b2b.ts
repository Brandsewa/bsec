import { sql } from "drizzle-orm";
import { bigint, boolean, check, index, integer, jsonb, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { tenantForeignKey, tenantTable } from "../tenant-table.ts";
import { variants } from "./catalog.ts";
import { customers } from "./customers.ts";
import { orders } from "./orders.ts";

/**
 * B2B ordering (ADR-062): price lists, companies, purchase and sales orders, payments and claims.
 * Money is in minor units. A `b2b_orders` row is one deal from purchase order to sales order; the ordinary `orders` row
 * exists only once the buyer places it.
 */
const id = () => uuid("id").default(sql`uuidv7()`).primaryKey();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`);
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`);
const money = (name: string) => bigint(name, { mode: "number" });

/** One row per store. */
export const b2bSettings = tenantTable(
  "b2b_settings",
  {
    id: id(),
    enabled: boolean("enabled").notNull().default(false),
    /** [{ id, name, advancePercent, balanceDue, balanceDays }] */
    paymentTerms: jsonb("payment_terms").notNull().default(sql`'[]'::jsonb`),
    defaultTermId: text("default_term_id"),
    allowOnline: boolean("allow_online").notNull().default(false),
    allowBankTransfer: boolean("allow_bank_transfer").notNull().default(true),
    bankDetails: text("bank_details").notNull().default(""),
    claimWindowDays: integer("claim_window_days").notNull().default(7),
    validityDays: integer("validity_days").notNull().default(7),
    updatedAt: updatedAt(),
  },
  (t) => [unique("b2b_settings_tenant_uniq").on(t.tenantId)],
);

export const priceLists = tenantTable(
  "price_lists",
  {
    id: id(),
    name: text("name").notNull(),
    /** A list built on another one (for example "Retailer less 5%"). */
    basePriceListId: uuid("base_price_list_id"),
    /** Signed, in basis points, applied to the parent list price or the product price. -500 is 5% less. */
    adjustmentBps: integer("adjustment_bps").notNull().default(0),
    /** "percent" adjusts the parent list or product price; "margin_mrp" takes the margin off MRP (stored as a negative bps). */
    method: text("method").notNull().default("percent"),
    /** Smallest goods total (paise) a purchase order on this list may have. Null means no minimum. */
    minOrderValue: integer("min_order_value"),
    /** Human-readable id (BCPL-0001), numbered per store and never reused. */
    code: text("code"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("price_lists_tenant_id_uniq").on(t.tenantId, t.id),
    unique("price_lists_tenant_name_uniq").on(t.tenantId, t.name),
    unique("price_lists_tenant_code_uniq").on(t.tenantId, t.code),
    check("price_lists_adjustment_chk", sql`${t.adjustmentBps} between -10000 and 100000`),
    check("price_lists_method_chk", sql`${t.method} in ('percent', 'margin_mrp')`),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.basePriceListId, target: { tenantId: t.tenantId, id: t.id }, name: "price_lists_base_fk", onDelete: "restrict" }),
  ],
);

export const priceListItems = tenantTable(
  "price_list_items",
  {
    id: id(),
    priceListId: uuid("price_list_id").notNull(),
    variantId: uuid("variant_id").notNull(),
    fixedPrice: money("fixed_price"),
    minQty: integer("min_qty"),
    step: integer("step"),
    /** Scheme: every `freeEvery` units bought earn `freeQty` more at no charge. */
    freeEvery: integer("free_every"),
    freeQty: integer("free_qty"),
    hidden: boolean("hidden").notNull().default(false),
    /** Quantity override: buyers on this list may order any quantity; no stock check, reservation or deduction (migration 0153). */
    ignoreStock: boolean("ignore_stock").notNull().default(false),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("price_list_items_tenant_list_variant_uniq").on(t.tenantId, t.priceListId, t.variantId),
    index("price_list_items_tenant_variant_idx").on(t.tenantId, t.variantId),
    check("price_list_items_values_chk", sql`coalesce(${t.fixedPrice}, 0) >= 0 and coalesce(${t.minQty}, 1) >= 1 and coalesce(${t.step}, 1) >= 1`),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.priceListId, target: priceLists, name: "price_list_items_list_fk", onDelete: "cascade" }),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.variantId, target: variants, name: "price_list_items_variant_fk", onDelete: "cascade" }),
  ],
);

export const priceListBreaks = tenantTable(
  "price_list_breaks",
  {
    id: id(),
    priceListId: uuid("price_list_id").notNull(),
    variantId: uuid("variant_id").notNull(),
    minQty: integer("min_qty").notNull(),
    unitPrice: money("unit_price").notNull(),
  },
  (t) => [
    unique("price_list_breaks_uniq").on(t.tenantId, t.priceListId, t.variantId, t.minQty),
    check("price_list_breaks_values_chk", sql`${t.minQty} >= 2 and ${t.unitPrice} >= 0`),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.priceListId, target: priceLists, name: "price_list_breaks_list_fk", onDelete: "cascade" }),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.variantId, target: variants, name: "price_list_breaks_variant_fk", onDelete: "cascade" }),
  ],
);

export const b2bCompanies = tenantTable(
  "b2b_companies",
  {
    id: id(),
    name: text("name").notNull(),
    gstin: text("gstin"),
    status: text("status").notNull().default("active"),
    priceListId: uuid("price_list_id"),
    /** Id of a term in b2b_settings.payment_terms; null = the store default. */
    termId: text("term_id"),
    /** Most the company may owe on placed orders; null = no limit. */
    creditLimit: money("credit_limit"),
    /** No new credit while a payment is late. */
    holdWhenOverdue: boolean("hold_when_overdue").notNull().default(false),
    shippingAddress: jsonb("shipping_address"),
    billingAddress: jsonb("billing_address"),
    note: text("note"),
    /** Human-readable id (BCCID-0001), numbered per store and never reused. */
    code: text("code"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("b2b_companies_tenant_id_uniq").on(t.tenantId, t.id),
    index("b2b_companies_tenant_name_idx").on(t.tenantId, t.name),
    unique("b2b_companies_tenant_code_uniq").on(t.tenantId, t.code),
    check("b2b_companies_status_chk", sql`${t.status} in ('active', 'inactive')`),
    check("b2b_companies_credit_limit_chk", sql`${t.creditLimit} is null or ${t.creditLimit} >= 0`),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.priceListId, target: priceLists, name: "b2b_companies_price_list_fk", onDelete: "restrict" }),
  ],
);

/** A customer who may order for one company. */
export const b2bContacts = tenantTable(
  "b2b_contacts",
  {
    id: id(),
    companyId: uuid("company_id").notNull(),
    customerId: uuid("customer_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("b2b_contacts_tenant_customer_uniq").on(t.tenantId, t.customerId),
    index("b2b_contacts_tenant_company_idx").on(t.tenantId, t.companyId),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.companyId, target: b2bCompanies, name: "b2b_contacts_company_fk", onDelete: "cascade" }),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.customerId, target: customers, name: "b2b_contacts_customer_fk", onDelete: "cascade" }),
  ],
);

export const b2bOrders = tenantTable(
  "b2b_orders",
  {
    id: id(),
    number: text("number").notNull(),
    companyId: uuid("company_id").notNull(),
    customerId: uuid("customer_id"),
    status: text("status").notNull().default("po_submitted"),
    buyerPoNumber: text("buyer_po_number"),
    buyerNote: text("buyer_note"),
    merchantNote: text("merchant_note"),
    declineReason: text("decline_reason"),
    changeNote: text("change_note"),
    version: integer("version").notNull().default(0),
    shippingAmount: money("shipping_amount").notNull().default(0),
    packagingAmount: money("packaging_amount").notNull().default(0),
    otherAmount: money("other_amount").notNull().default(0),
    otherLabel: text("other_label"),
    termName: text("term_name"),
    advancePercent: integer("advance_percent").notNull().default(100),
    balanceDue: text("balance_due").notNull().default("before_dispatch"),
    balanceDays: integer("balance_days").notNull().default(0),
    allowOnline: boolean("allow_online").notNull().default(false),
    allowBankTransfer: boolean("allow_bank_transfer").notNull().default(true),
    validUntil: timestamp("valid_until", { withTimezone: true }),
    currency: text("currency").notNull().default("INR"),
    subtotal: money("subtotal").notNull().default(0),
    taxTotal: money("tax_total").notNull().default(0),
    grandTotal: money("grand_total").notNull().default(0),
    shippingAddress: jsonb("shipping_address").notNull(),
    billingAddress: jsonb("billing_address"),
    orderId: uuid("order_id"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    placedAt: timestamp("placed_at", { withTimezone: true }),
    /** The buyer's confirmation that the goods arrived, and which contact gave it. */
    receivedAt: timestamp("received_at", { withTimezone: true }),
    receivedBy: uuid("received_by"),
    /** Put away by the merchant; the buyer sees no difference. */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    /** Statement entry id (BCTX-000001), set once the order appears on a statement. */
    entryNo: text("entry_no"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("b2b_orders_tenant_id_uniq").on(t.tenantId, t.id),
    unique("b2b_orders_tenant_number_uniq").on(t.tenantId, t.number),
    unique("b2b_orders_tenant_order_uniq").on(t.tenantId, t.orderId),
    index("b2b_orders_tenant_status_idx").on(t.tenantId, t.status, t.createdAt),
    index("b2b_orders_tenant_company_idx").on(t.tenantId, t.companyId),
    check("b2b_orders_status_chk", sql`${t.status} in ('draft', 'po_submitted', 'so_sent', 'change_requested', 'placing', 'placed', 'declined', 'expired', 'cancelled')`),
    check("b2b_orders_advance_chk", sql`${t.advancePercent} between 0 and 100`),
    check("b2b_orders_balance_chk", sql`${t.balanceDue} in ('before_dispatch', 'on_delivery', 'after_delivery', 'after_invoice')`),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.companyId, target: b2bCompanies, name: "b2b_orders_company_fk", onDelete: "restrict" }),
    // The SQL is ON DELETE SET NULL on the reference column only (see the migration).
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.customerId, target: customers, name: "b2b_orders_customer_fk", onDelete: "set null" }),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.orderId, target: orders, name: "b2b_orders_order_fk", onDelete: "set null" }),
  ],
);

export const b2bOrderLines = tenantTable(
  "b2b_order_lines",
  {
    id: id(),
    b2bOrderId: uuid("b2b_order_id").notNull(),
    /** null once the variant is deleted; the line keeps its own titles and price. */
    variantId: uuid("variant_id"),
    position: integer("position").notNull().default(0),
    productTitle: text("product_title").notNull(),
    variantTitle: text("variant_title"),
    sku: text("sku"),
    requestedQty: integer("requested_qty").notNull(),
    quantity: integer("quantity").notNull(),
    /** The price the buyer saw when they submitted. */
    listUnitPrice: money("list_unit_price").notNull(),
    unitPrice: money("unit_price").notNull(),
    priceReason: text("price_reason"),
  },
  (t) => [
    index("b2b_order_lines_tenant_order_idx").on(t.tenantId, t.b2bOrderId),
    check("b2b_order_lines_values_chk", sql`${t.quantity} >= 0 and ${t.requestedQty} >= 0 and ${t.unitPrice} >= 0`),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.b2bOrderId, target: b2bOrders, name: "b2b_order_lines_order_fk", onDelete: "cascade" }),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.variantId, target: variants, name: "b2b_order_lines_variant_fk", onDelete: "set null" }),
  ],
);

/** A frozen copy of every sales order sent to the buyer. */
export const b2bOrderVersions = tenantTable(
  "b2b_order_versions",
  {
    id: id(),
    b2bOrderId: uuid("b2b_order_id").notNull(),
    version: integer("version").notNull(),
    snapshot: jsonb("snapshot").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("b2b_order_versions_uniq").on(t.tenantId, t.b2bOrderId, t.version),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.b2bOrderId, target: b2bOrders, name: "b2b_order_versions_order_fk", onDelete: "cascade" }),
  ],
);

export const b2bPayments = tenantTable(
  "b2b_payments",
  {
    id: id(),
    b2bOrderId: uuid("b2b_order_id").notNull(),
    amount: money("amount").notNull(),
    /** online | bank_transfer | cash | cheque | other | refund */
    method: text("method").notNull(),
    /** started (gateway, not paid yet) | submitted (buyer says paid) | verified | rejected */
    status: text("status").notNull(),
    reference: text("reference"),
    /** Why the buyer paid less than what was owed. */
    shortReason: text("short_reason"),
    shortNote: text("short_note"),
    providerOrderId: text("provider_order_id"),
    providerPaymentId: text("provider_payment_id"),
    submittedBy: text("submitted_by").notNull(),
    verifiedBy: uuid("verified_by"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    rejectReason: text("reject_reason"),
    /** Receipt or refund voucher (s.31(3)(d), (e)), set when money moves before the tax invoice exists. */
    voucherNumber: text("voucher_number"),
    /** Statement entry id, set once the payment appears on a statement. */
    entryNo: text("entry_no"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("b2b_payments_tenant_id_uniq").on(t.tenantId, t.id),
    unique("b2b_payments_tenant_provider_order_uniq").on(t.tenantId, t.providerOrderId),
    index("b2b_payments_tenant_order_idx").on(t.tenantId, t.b2bOrderId),
    index("b2b_payments_tenant_status_idx").on(t.tenantId, t.status),
    check("b2b_payments_amount_chk", sql`${t.amount} > 0`),
    check("b2b_payments_method_chk", sql`${t.method} in ('online', 'bank_transfer', 'cash', 'cheque', 'other', 'refund')`),
    check("b2b_payments_status_chk", sql`${t.status} in ('started', 'submitted', 'verified', 'rejected')`),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.b2bOrderId, target: b2bOrders, name: "b2b_payments_order_fk", onDelete: "cascade" }),
  ],
);

export const b2bClaims = tenantTable(
  "b2b_claims",
  {
    id: id(),
    b2bOrderId: uuid("b2b_order_id").notNull(),
    /** damaged | short | wrong | other */
    type: text("type").notNull(),
    /** [{ orderItemId, title, quantity, amount }] */
    lines: jsonb("lines").notNull(),
    amount: money("amount").notNull(),
    /** Private return-photo media ids. */
    photos: uuid("photos").array().notNull().default(sql`'{}'`),
    note: text("note").notNull(),
    status: text("status").notNull().default("open"),
    acceptedAmount: money("accepted_amount").notNull().default(0),
    decisionNote: text("decision_note"),
    decidedBy: uuid("decided_by"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    creditNoteId: uuid("credit_note_id"),
    /** Statement entry id, set once the credit appears on a statement. */
    entryNo: text("entry_no"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("b2b_claims_tenant_id_uniq").on(t.tenantId, t.id),
    index("b2b_claims_tenant_order_idx").on(t.tenantId, t.b2bOrderId),
    check("b2b_claims_status_chk", sql`${t.status} in ('open', 'accepted', 'partly_accepted', 'rejected')`),
    check("b2b_claims_amount_chk", sql`${t.amount} > 0 and ${t.acceptedAmount} between 0 and ${t.amount}`),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.b2bOrderId, target: b2bOrders, name: "b2b_claims_order_fk", onDelete: "cascade" }),
  ],
);

/** The conversation on one deal, written by either side. */
export const b2bMessages = tenantTable(
  "b2b_messages",
  {
    id: id(),
    b2bOrderId: uuid("b2b_order_id").notNull(),
    /** merchant | buyer */
    author: text("author").notNull(),
    authorName: text("author_name").notNull().default(""),
    /** message | change | note | decline | cancel */
    kind: text("kind").notNull().default("message"),
    body: text("body").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("b2b_messages_tenant_order_idx").on(t.tenantId, t.b2bOrderId, t.createdAt),
    check("b2b_messages_author_chk", sql`${t.author} in ('merchant', 'buyer')`),
    check("b2b_messages_kind_chk", sql`${t.kind} in ('message', 'change', 'note', 'decline', 'cancel')`),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.b2bOrderId, target: b2bOrders, name: "b2b_messages_order_fk", onDelete: "cascade" }),
  ],
);
