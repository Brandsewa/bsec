/**
 * Marketplace (ADR-080, ADR-081). `tenant_id` is the owner (the seller), so store deletion covers these rows. Other stores
 * read some of them, so they are not `tenantTable()`: their row-level security policies are written in migration 0178 and
 * proved in packages/domain/test/marketplace.int.test.ts.
 */
import { sql } from "drizzle-orm";
import { bigint, boolean, date, integer, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { tenantForeignKey, tenantTable } from "../tenant-table.ts";
import { products, variants } from "./catalog.ts";

const id = () => uuid("id").default(sql`uuidv7()`).primaryKey();
const at = (name: string) => timestamp(name, { withTimezone: true });
const stamp = (name: string) => at(name).notNull().default(sql`now()`);

/** Platform data: the one category list every seller files products under. */
export const marketplaceCategories = pgTable("marketplace_categories", {
  code: text("code").primaryKey(),
  name: text("name").notNull(),
  sort: integer("sort").notNull().default(0),
});

export const marketplaceSellers = pgTable("marketplace_sellers", {
  tenantId: uuid("tenant_id").primaryKey(),
  displayName: text("display_name").notNull(),
  about: text("about").notNull().default(""),
  city: text("city").notNull().default(""),
  state: text("state").notNull().default(""),
  /** pending | approved | rejected | suspended. Only Super Admin sets approved (database trigger). */
  status: text("status").notNull().default("pending"),
  reason: text("reason"),
  /** Shown to resellers as BCSID-<n>. */
  storeNumber: integer("store_number").notNull(),
  fssaiNumber: text("fssai_number"),
  submittedAt: stamp("submitted_at"),
  reviewedAt: at("reviewed_at"),
  reviewedBy: uuid("reviewed_by"),
  updatedAt: stamp("updated_at"),
});

export const marketplaceListings = pgTable("marketplace_listings", {
  tenantId: uuid("tenant_id").notNull(),
  id: id(),
  priceListId: uuid("price_list_id").notNull(),
  mode: text("mode").notNull(), // wholesale | private_label | dropship
  joinPolicy: text("join_policy").notNull().default("open"), // open | request
  status: text("status").notNull().default("published"), // published | unpublished
  terms: jsonb("terms").notNull().default(sql`'{}'::jsonb`),
  minOrderValue: integer("min_order_value"),
  syncedAt: stamp("synced_at"),
  createdAt: stamp("created_at"),
  updatedAt: stamp("updated_at"),
});

export const marketplaceListingProducts = pgTable("marketplace_listing_products", {
  tenantId: uuid("tenant_id").notNull(),
  id: id(),
  listingId: uuid("listing_id").notNull(),
  productId: uuid("product_id").notNull(),
  categoryCode: text("category_code").notNull().default("other"),
  title: text("title").notNull(),
  summary: text("summary").notNull().default(""),
  imageUrl: text("image_url"),
  inStock: boolean("in_stock").notNull().default(true),
  /** Dropship: how long bought stock is held, and how early to warn. Set by the seller per product. */
  storageDays: integer("storage_days"),
  warnDays: integer("warn_days"),
  /** What "Add to my store" copies: description, options, variants and picture addresses (no prices). */
  details: jsonb("details").notNull().default(sql`'{}'::jsonb`),
  updatedAt: stamp("updated_at"),
});

/** Kept apart from the products so the database can hide prices on on-request lists. */
export const marketplaceListingPrices = pgTable("marketplace_listing_prices", {
  tenantId: uuid("tenant_id").notNull(),
  listingId: uuid("listing_id").notNull(),
  listingProductId: uuid("listing_product_id").primaryKey(),
  fromPrice: bigint("from_price", { mode: "number" }).notNull(),
  minQty: integer("min_qty").notNull().default(1),
});

export const marketplaceMemberships = pgTable("marketplace_memberships", {
  tenantId: uuid("tenant_id").notNull(),
  id: id(),
  resellerTenantId: uuid("reseller_tenant_id").notNull(),
  listingId: uuid("listing_id").notNull(),
  mode: text("mode").notNull(),
  status: text("status").notNull(), // requested | active | rejected | blocked | left
  resellerName: text("reseller_name").notNull(),
  resellerGstin: text("reseller_gstin"),
  resellerState: text("reseller_state").notNull().default(""),
  contactName: text("contact_name").notNull().default(""),
  contactEmail: text("contact_email").notNull(),
  companyId: uuid("company_id"),
  /** True when joining created the company, so leaving may switch it off. */
  createdCompany: boolean("created_company").notNull().default(false),
  termsAcceptedAt: at("terms_accepted_at"),
  createdAt: stamp("created_at"),
  updatedAt: stamp("updated_at"),
});

/** A reseller's order as the seller publishes it to them: written by the seller, read-only for the reseller. */
export const marketplacePurchases = pgTable("marketplace_purchases", {
  tenantId: uuid("tenant_id").notNull(),
  id: id(),
  resellerTenantId: uuid("reseller_tenant_id").notNull(),
  b2bOrderId: uuid("b2b_order_id").notNull(),
  number: text("number").notNull(),
  stage: text("stage").notNull(),
  grandTotal: bigint("grand_total", { mode: "number" }).notNull(),
  lines: jsonb("lines").notNull(),
  orderedAt: at("ordered_at").notNull(),
  updatedAt: stamp("updated_at"),
});

export const marketplaceReviews = pgTable("marketplace_reviews", {
  tenantId: uuid("tenant_id").notNull(),
  id: id(),
  resellerTenantId: uuid("reseller_tenant_id").notNull(),
  b2bOrderId: uuid("b2b_order_id").notNull(),
  resellerName: text("reseller_name").notNull(),
  rating: integer("rating").notNull(),
  body: text("body").notNull().default(""),
  reply: text("reply"),
  hidden: boolean("hidden").notNull().default(false),
  createdAt: stamp("created_at"),
  repliedAt: at("replied_at"),
});

/** The reseller's own records, so ordinary tenant tables. */
export const marketplaceImports = tenantTable(
  "marketplace_imports",
  {
    id: id(),
    sellerTenantId: uuid("seller_tenant_id").notNull(),
    sellerProductId: uuid("seller_product_id").notNull(),
    productId: uuid("product_id").notNull(),
    /** Seller variant id to this store's variant id. */
    variantMap: jsonb("variant_map").$type<Record<string, string>>().notNull(),
    createdAt: stamp("created_at"),
  },
  (t) => [
    unique("marketplace_imports_source_uniq").on(t.tenantId, t.sellerTenantId, t.sellerProductId),
    tenantForeignKey({ tableTenantId: t.tenantId, column: t.productId, target: products, name: "marketplace_imports_product_fk", onDelete: "cascade" }),
  ],
);

export const marketplaceReceipts = tenantTable(
  "marketplace_receipts",
  {
    id: id(),
    sellerTenantId: uuid("seller_tenant_id").notNull(),
    b2bOrderId: uuid("b2b_order_id").notNull(),
    units: integer("units").notNull(),
    receivedBy: uuid("received_by"),
    createdAt: stamp("created_at"),
  },
  (t) => [unique("marketplace_receipts_order_uniq").on(t.tenantId, t.sellerTenantId, t.b2bOrderId)],
);

export interface LabelFile {
  key: string;
  name: string;
}

/** A private label order's label: the reseller writes the request and decision, the seller the proof and progress. */
export const marketplaceLabelJobs = pgTable("marketplace_label_jobs", {
  tenantId: uuid("tenant_id").notNull(),
  id: id(),
  resellerTenantId: uuid("reseller_tenant_id").notNull(),
  b2bOrderId: uuid("b2b_order_id").notNull(),
  status: text("status").notNull(), // label_sent | proof_sent | changes_asked | approved | in_production | ready
  brandName: text("brand_name").notNull(),
  contactLine: text("contact_line").notNull().default(""),
  notes: text("notes").notNull().default(""),
  artwork: jsonb("artwork").$type<LabelFile[]>().notNull().default(sql`'[]'::jsonb`),
  proof: jsonb("proof").$type<LabelFile[]>().notNull().default(sql`'[]'::jsonb`),
  proofNote: text("proof_note").notNull().default(""),
  proofVersion: integer("proof_version").notNull().default(0),
  changeNote: text("change_note").notNull().default(""),
  approvedAt: at("approved_at"),
  createdAt: stamp("created_at"),
  updatedAt: stamp("updated_at"),
});

/** Stock a reseller has bought that the seller keeps for them. Written by the seller. */
export const marketplaceHeldStock = pgTable("marketplace_held_stock", {
  tenantId: uuid("tenant_id").notNull(),
  id: id(),
  resellerTenantId: uuid("reseller_tenant_id").notNull(),
  b2bOrderId: uuid("b2b_order_id").notNull(),
  variantId: uuid("variant_id").notNull(),
  title: text("title").notNull(),
  quantity: integer("quantity").notNull(),
  remaining: integer("remaining").notNull(),
  heldUntil: date("held_until"),
  warnDays: integer("warn_days"),
  createdAt: stamp("created_at"),
});

/** Courier money the reseller has paid the seller in advance, and what parcels used of it. Amounts are positive paise. */
export const marketplaceCourierEntries = pgTable("marketplace_courier_entries", {
  tenantId: uuid("tenant_id").notNull(),
  id: id(),
  resellerTenantId: uuid("reseller_tenant_id").notNull(),
  kind: text("kind").notNull(), // deposit | charge | refund
  amount: bigint("amount", { mode: "number" }).notNull(),
  status: text("status").notNull(), // pending | confirmed | rejected
  reference: text("reference").notNull().default(""),
  dispatchId: uuid("dispatch_id"),
  createdAt: stamp("created_at"),
});

export interface DispatchLine {
  variantId: string;
  title: string;
  quantity: number;
  weightGrams: number;
  orderItemId: string;
}

/** One customer parcel the reseller asks the seller to send. Not a sale: the stock was sold when it was bought. */
export const marketplaceDispatches = pgTable("marketplace_dispatches", {
  tenantId: uuid("tenant_id").notNull(),
  id: id(),
  resellerTenantId: uuid("reseller_tenant_id").notNull(),
  resellerOrderId: uuid("reseller_order_id").notNull(),
  resellerOrderNumber: text("reseller_order_number").notNull(),
  shipTo: jsonb("ship_to").$type<Record<string, string>>().notNull(),
  lines: jsonb("lines").$type<DispatchLine[]>().notNull(),
  /** Held units the reseller left out of the request because they were refunded, with the refunds live at that moment. */
  declined: jsonb("declined").$type<Array<{ orderItemId: string; quantity: number; refunds?: string[] }>>().notNull().default([]),
  status: text("status").notNull().default("requested"), // requested | shipped | delivered | returned | cancelled
  carrier: text("carrier"),
  trackingNumber: text("tracking_number"),
  trackingUrl: text("tracking_url"),
  charge: bigint("charge", { mode: "number" }),
  shippedAt: at("shipped_at"),
  /** True once the reseller's own order shows the shipment. */
  applied: boolean("applied").notNull().default(false),
  /** Set while a run is putting the shipment on the order; a run that died is retried after a while. */
  applyClaimedAt: at("apply_claimed_at"),
  /** True once the reseller has dealt with the units of a returned parcel. */
  restocked: boolean("restocked").notNull().default(false),
  createdAt: stamp("created_at"),
  updatedAt: stamp("updated_at"),
});

/** The reseller's variants that the seller ships. Cash on delivery is refused for these. */
export const marketplaceDropshipVariants = tenantTable(
  "marketplace_dropship_variants",
  {
    variantId: uuid("variant_id").primaryKey(),
    sellerTenantId: uuid("seller_tenant_id").notNull(),
    sellerVariantId: uuid("seller_variant_id").notNull(),
  },
  (t) => [tenantForeignKey({ tableTenantId: t.tenantId, column: t.variantId, target: variants, name: "marketplace_dropship_variants_variant_fk", onDelete: "cascade" })],
);
