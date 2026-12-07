import { sql } from "drizzle-orm";
import { bigint, check, index, integer, jsonb, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { tenantForeignKey, tenantTable } from "../tenant-table.ts";
import { products } from "./catalog.ts";
import { customers } from "./customers.ts";
import { orderItems, orders } from "./orders.ts";

/**
 * Digital products (ADR-060, docs/DIGITAL-PRODUCTS-PLAN.md).
 *
 * A product with `products.kind = 'digital'` is delivered by an entitlement instead of a courier. What the buyer receives
 * is a list of deliverables ("assets") on the product, optionally narrowed to one variant. Files live in the PRIVATE
 * bucket only (never the public media bucket) and are read through short-lived signed links after the buyer's session
 * and entitlement have been checked. Customer sign-in is required to download (owner decision 2026-12-06), so there is
 * no bearer token to leak.
 */

/** One deliverable: a file, an external link, a message, or a pool of licence keys. */
export const digitalAssets = tenantTable(
  "digital_assets",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    productId: uuid("product_id").notNull(),
    /** null = delivered with every variant of the product. No foreign key: a deleted variant simply stops matching. */
    variantId: uuid("variant_id"),
    /** file | link | message | license */
    kind: text("kind").notNull(),
    name: text("name").notNull(),
    position: integer("position").notNull().default(0),
    /** File: key inside the private bucket, original file name, verified type, size and SHA-256. */
    storageKey: text("storage_key"),
    filename: text("filename"),
    mime: text("mime"),
    bytes: bigint("bytes", { mode: "number" }).notNull().default(0),
    sha256: text("sha256"),
    /** Link: the address shown after purchase. */
    url: text("url"),
    /** Message: plain text instructions (no HTML, ADR-010). */
    body: text("body"),
    /** Message: the formatted version (validated blocks with bold, italic, links and lists, never HTML). `body` keeps the plain text of it for emails and search. */
    bodyRich: jsonb("body_rich"),
    /** Link: "show" lists it in the buyer's library, on the order page and in the email; "redirect" also offers it as the next step right after payment. */
    linkMode: text("link_mode").notNull().default("show"),
    /** Set while an upload that replaces this asset is waiting to be confirmed. */
    replacesAssetId: uuid("replaces_asset_id"),
    /** Replacing a file bumps this; buyers always get the newest active version. */
    version: integer("version").notNull().default(1),
    /** active | archived (an old file version or a withdrawn deliverable). */
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("digital_assets_tenant_id_uniq").on(t.tenantId, t.id),
    check("digital_assets_kind_chk", sql`${t.kind} in ('file', 'link', 'message', 'license')`),
    check("digital_assets_status_chk", sql`${t.status} in ('active', 'archived')`),
    index("digital_assets_tenant_product_idx").on(t.tenantId, t.productId),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.productId,
      target: products,
      name: "digital_assets_product_fk",
      onDelete: "cascade",
    }),
  ],
);

/** The right of one customer to the deliverables of one order line. One row per order line. */
export const digitalEntitlements = tenantTable(
  "digital_entitlements",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    orderId: uuid("order_id").notNull(),
    orderItemId: uuid("order_item_id").notNull(),
    customerId: uuid("customer_id").notNull(),
    productId: uuid("product_id"),
    variantId: uuid("variant_id"),
    /** Copies, so the library still reads after the product is renamed or removed. */
    productTitle: text("product_title").notNull(),
    variantTitle: text("variant_title"),
    grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().default(sql`now()`),
    /** null = no expiry. */
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    /** Downloads allowed per file; null = unlimited. */
    downloadLimit: integer("download_limit"),
    /** Staff can lift the limit for one buyer without changing the store default. */
    extraDownloads: integer("extra_downloads").notNull().default(0),
    /** Staff "reset downloads": only downloads after this moment count toward the limit. */
    downloadsResetAt: timestamp("downloads_reset_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /** refund | cancelled | staff | abuse */
    revokeReason: text("revoke_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("digital_entitlements_tenant_item_uniq").on(t.tenantId, t.orderItemId),
    unique("digital_entitlements_tenant_id_uniq").on(t.tenantId, t.id),
    index("digital_entitlements_tenant_customer_idx").on(t.tenantId, t.customerId),
    index("digital_entitlements_tenant_order_idx").on(t.tenantId, t.orderId),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.orderId,
      target: orders,
      name: "digital_entitlements_order_fk",
      onDelete: "cascade",
    }),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.orderItemId,
      target: orderItems,
      name: "digital_entitlements_item_fk",
      onDelete: "cascade",
    }),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.customerId,
      target: customers,
      name: "digital_entitlements_customer_fk",
      onDelete: "cascade",
    }),
  ],
);

/** Every download attempt, good or refused: the count that enforces the limit and the log staff read. */
export const digitalDownloadEvents = tenantTable(
  "digital_download_events",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    entitlementId: uuid("entitlement_id").notNull(),
    assetId: uuid("asset_id").notNull(),
    /** ok | limit | expired | revoked | rate_limited */
    outcome: text("outcome").notNull(),
    ipHash: text("ip_hash"),
    userAgent: text("user_agent"),
    at: timestamp("at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    check("digital_download_events_outcome_chk", sql`${t.outcome} in ('ok', 'limit', 'expired', 'revoked', 'rate_limited')`),
    index("digital_download_events_tenant_ent_asset_idx").on(t.tenantId, t.entitlementId, t.assetId),
    index("digital_download_events_tenant_at_idx").on(t.tenantId, t.at),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.entitlementId,
      target: digitalEntitlements,
      name: "digital_download_events_entitlement_fk",
      onDelete: "cascade",
    }),
  ],
);

/** A pool of licence keys for a `license` deliverable. Keys are encrypted at rest and shown only to their buyer. */
export const digitalLicenseKeys = tenantTable(
  "digital_license_keys",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    assetId: uuid("asset_id").notNull(),
    /** AES-256-GCM with TENANT_SECRETS_KEY (packages/payments/src/crypto.ts). */
    keyCiphertext: text("key_ciphertext").notNull(),
    /** SHA-256 of the key, only to refuse duplicates when loading a pool. */
    keyHash: text("key_hash").notNull(),
    /** First/last characters for staff lists, never the whole key. */
    keyHint: text("key_hint").notNull(),
    /** available | assigned | revoked */
    status: text("status").notNull().default("available"),
    entitlementId: uuid("entitlement_id"),
    assignedAt: timestamp("assigned_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    check("digital_license_keys_status_chk", sql`${t.status} in ('available', 'assigned', 'revoked')`),
    unique("digital_license_keys_tenant_asset_hash_uniq").on(t.tenantId, t.assetId, t.keyHash),
    index("digital_license_keys_tenant_asset_status_idx").on(t.tenantId, t.assetId, t.status),
    index("digital_license_keys_tenant_entitlement_idx").on(t.tenantId, t.entitlementId),
    tenantForeignKey({
      tableTenantId: t.tenantId,
      column: t.assetId,
      target: digitalAssets,
      name: "digital_license_keys_asset_fk",
      onDelete: "cascade",
    }),
  ],
);
