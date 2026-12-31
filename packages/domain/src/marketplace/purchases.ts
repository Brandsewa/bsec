/**
 * Wholesale after joining: copy products into the reseller's store, see purchases, receive the stock and review the
 * seller. Orders themselves stay in the seller's B2B (ADR-081); the seller's store publishes a copy of each to the buyer.
 */
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { QUEUE_NAMES, schema, withTenant } from "@bs/db";
import { assertPermission, type TenantContext } from "../context.ts";
import type { Runtime } from "../runtime.ts";
import { invalidateCache } from "../cache-invalidation.ts";
import { createProduct } from "../catalog-services.ts";
import type { ImportSupplierImagesJob } from "../suppliers/catalog.ts";
import { buildOrderView } from "../b2b/views.ts";
import { assertMarketplaceActive, bad, dbOf, inStore, notFound, precondition, writeAudit, type Tx } from "./common.ts";
import type { ListingDetails } from "./sync.ts";

const members = schema.marketplaceMemberships;
const items = schema.marketplaceListingProducts;
const imports = schema.marketplaceImports;
const purchases = schema.marketplacePurchases;
const receipts = schema.marketplaceReceipts;
const reviews = schema.marketplaceReviews;
const MAX_ADD = 25;
const RECEIVABLE = ["delivered", "closed"];

export interface PurchaseLine {
  variantId: string | null;
  productId: string | null;
  title: string;
  variantTitle: string | null;
  sku: string | null;
  quantity: number;
  /** Paise per unit, GST included where the seller charged it. */
  unitCost: number;
}

/** Runs as the seller and publishes this reseller's orders to them. Safe to repeat. */
export async function publishPurchases(rt: Runtime, sellerId: string, resellerId: string): Promise<void> {
  await withTenant(dbOf(rt), sellerId, async (tx) => {
    const [membership] = await tx.select({ companyId: members.companyId }).from(members).where(and(eq(members.tenantId, sellerId), eq(members.resellerTenantId, resellerId))).limit(1);
    if (!membership?.companyId) return;
    const o = schema.b2bOrders;
    const orders = await tx.select().from(o).where(and(eq(o.tenantId, sellerId), eq(o.companyId, membership.companyId), ne(o.status, "draft"))).orderBy(desc(o.createdAt)).limit(100);
    for (const order of orders) {
      const view = await buildOrderView(tx, sellerId, order);
      const lines = await purchaseLines(tx, sellerId, order.orderId, view.lines);
      const values = { number: view.number, stage: view.stage, grandTotal: view.grandTotal, lines, updatedAt: new Date() };
      await tx
        .insert(purchases)
        .values({ tenantId: sellerId, resellerTenantId: resellerId, b2bOrderId: order.id, orderedAt: order.createdAt, ...values })
        .onConflictDoUpdate({ target: [purchases.tenantId, purchases.b2bOrderId], set: values });
    }
  });
}

/** The placed order's own lines once there is one (what was really charged), else the sales order's. */
async function purchaseLines(
  tx: Tx,
  sellerId: string,
  orderId: string | null,
  quoted: Array<{ variantId: string | null; productTitle: string; variantTitle: string | null; sku: string | null; quantity: number; unitPrice: number }>,
): Promise<PurchaseLine[]> {
  const i = schema.orderItems;
  const placed = orderId ? await tx.select().from(i).where(and(eq(i.tenantId, sellerId), eq(i.orderId, orderId))) : [];
  const source = placed.length
    ? placed.map((l) => {
        const gross = l.taxableValuePaise != null ? Number(l.taxableValuePaise) + Number(l.taxPaise ?? 0) : Number(l.total) - Number(l.discountAmount);
        return { variantId: l.variantId, title: l.productTitle, variantTitle: l.variantTitle, sku: l.sku, quantity: l.quantity, unitCost: l.quantity > 0 ? Math.round(gross / l.quantity) : 0 };
      })
    : quoted.map((l) => ({ variantId: l.variantId, title: l.productTitle, variantTitle: l.variantTitle, sku: l.sku, quantity: l.quantity, unitCost: l.unitPrice }));
  const ids = source.map((l) => l.variantId).filter((v): v is string => v !== null);
  const owners = ids.length
    ? await tx.select({ id: schema.variants.id, productId: schema.variants.productId }).from(schema.variants).where(and(eq(schema.variants.tenantId, sellerId), inArray(schema.variants.id, ids)))
    : [];
  return source.filter((l) => l.quantity > 0).map((l) => ({ ...l, productId: owners.find((v) => v.id === l.variantId)?.productId ?? null }));
}

async function refreshAll(rt: Runtime, ctx: TenantContext) {
  const mine = await inStore(rt, ctx.tenantId, async (tx) => {
    await assertMarketplaceActive(tx, ctx.tenantId);
    return tx.select({ sellerId: members.tenantId, companyId: members.companyId }).from(members).where(eq(members.resellerTenantId, ctx.tenantId));
  });
  for (const m of mine) if (m.companyId) await publishPurchases(rt, m.sellerId, ctx.tenantId);
}

/** Seller variant to own variant, leaving out any the reseller has since deleted. */
async function variantMap(tx: Tx, tenantId: string, sellerId: string): Promise<Record<string, string>> {
  const rows = await tx.select({ map: imports.variantMap }).from(imports).where(and(eq(imports.tenantId, tenantId), eq(imports.sellerTenantId, sellerId)));
  const all = Object.assign({}, ...rows.map((r) => r.map)) as Record<string, string>;
  const ids = Object.values(all);
  if (ids.length === 0) return {};
  const alive = await tx.select({ id: schema.variants.id }).from(schema.variants).where(and(eq(schema.variants.tenantId, tenantId), inArray(schema.variants.id, ids)));
  const kept = new Set(alive.map((v) => v.id));
  return Object.fromEntries(Object.entries(all).filter(([, mine]) => kept.has(mine)));
}

/**
 * For a product already copied: creates the variants the seller has added since (or the reseller deleted), so their stock
 * can be received. Nothing existing is changed. Returns how many were added.
 */
async function addMissingVariants(tx: Tx, tenantId: string, sellerId: string, importId: string, details: ListingDetails): Promise<number> {
  const [copy] = await tx.select().from(imports).where(and(eq(imports.tenantId, tenantId), eq(imports.id, importId))).limit(1);
  if (!copy) return 0;
  const existing = await tx.select().from(schema.variants).where(and(eq(schema.variants.tenantId, tenantId), eq(schema.variants.productId, copy.productId)));
  const map = { ...copy.variantMap };
  const missing = details.variants.filter((v) => !existing.some((e) => e.id === map[v.id]));
  if (missing.length === 0) return 0;
  const [product] = await tx.select({ title: schema.products.title }).from(schema.products).where(and(eq(schema.products.tenantId, tenantId), eq(schema.products.id, copy.productId))).limit(1);
  const { skus } = await freeNames(tx, tenantId, product?.title ?? "product", missing.map((v) => v.sku ?? ""));
  for (const [i, v] of missing.entries()) {
    const [made] = await tx
      .insert(schema.variants)
      .values({ tenantId, productId: copy.productId, sku: skus[i] as string, title: v.title, price: BigInt(v.mrp), optionValues: v.optionValues, weightGrams: v.weightGrams, trackInventory: true, position: existing.length + i })
      .returning({ id: schema.variants.id });
    if (made) map[v.id] = made.id;
  }
  // The product's option lists must offer the new values.
  const options = await tx.select().from(schema.productOptions).where(and(eq(schema.productOptions.tenantId, tenantId), eq(schema.productOptions.productId, copy.productId)));
  for (const option of options) {
    const values = [...new Set([...option.values, ...missing.map((v) => v.optionValues?.[option.name]).filter((v): v is string => Boolean(v))])];
    if (values.length > option.values.length) await tx.update(schema.productOptions).set({ values }).where(and(eq(schema.productOptions.tenantId, tenantId), eq(schema.productOptions.id, option.id)));
  }
  await tx.update(imports).set({ variantMap: map }).where(and(eq(imports.tenantId, tenantId), eq(imports.id, importId)));
  return missing.length;
}

export async function listPurchases(rt: Runtime, ctx: TenantContext) {
  assertPermission(ctx, "products.read");
  await refreshAll(rt, ctx);
  return inStore(rt, ctx.tenantId, async (tx) => {
    const rows = await tx.select().from(purchases).where(eq(purchases.resellerTenantId, ctx.tenantId)).orderBy(desc(purchases.orderedAt)).limit(100);
    const received = await tx.select({ sellerId: receipts.sellerTenantId, orderId: receipts.b2bOrderId }).from(receipts).where(eq(receipts.tenantId, ctx.tenantId));
    const reviewed = await tx.select({ orderId: reviews.b2bOrderId }).from(reviews).where(eq(reviews.resellerTenantId, ctx.tenantId));
    const labelled = await tx.select({ sellerId: members.tenantId }).from(members).where(and(eq(members.resellerTenantId, ctx.tenantId), eq(members.mode, "private_label")));
    const jobs = await tx.select({ orderId: schema.marketplaceLabelJobs.b2bOrderId, status: schema.marketplaceLabelJobs.status }).from(schema.marketplaceLabelJobs).where(eq(schema.marketplaceLabelJobs.resellerTenantId, ctx.tenantId));
    const names = await tx.select({ id: schema.marketplaceSellers.tenantId, name: schema.marketplaceSellers.displayName }).from(schema.marketplaceSellers);
    const out = [];
    for (const p of rows) {
      const lines = p.lines as PurchaseLine[];
      const map = await variantMap(tx, ctx.tenantId, p.tenantId);
      const isReceived = received.some((r) => r.sellerId === p.tenantId && r.orderId === p.b2bOrderId);
      const delivered = RECEIVABLE.includes(p.stage);
      out.push({
        sellerId: p.tenantId,
        sellerName: names.find((n) => n.id === p.tenantId)?.name ?? "Seller",
        b2bOrderId: p.b2bOrderId,
        number: p.number,
        stage: p.stage,
        grandTotal: Number(p.grandTotal),
        orderedAt: p.orderedAt.toISOString(),
        units: lines.reduce((n, l) => n + l.quantity, 0),
        /** Lines whose product is not in this store yet: receiving waits for them. */
        missing: lines.filter((l) => !l.variantId || !map[l.variantId]).map((l) => l.title),
        received: isReceived,
        privateLabel: labelled.some((l) => l.sellerId === p.tenantId) || jobs.some((j) => j.orderId === p.b2bOrderId),
        labelStatus: jobs.find((j) => j.orderId === p.b2bOrderId)?.status ?? null,
        canReceive: delivered && !isReceived,
        canReview: delivered && !reviewed.some((r) => r.orderId === p.b2bOrderId),
      });
    }
    return out;
  });
}

const slugOf = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 80) || "product";

/** A slug and SKUs nothing in this store uses yet. */
async function freeNames(tx: Tx, tenantId: string, title: string, wanted: string[]) {
  const base = slugOf(title);
  let slug = base;
  for (let n = 2; ; n += 1) {
    const [hit] = await tx.select({ id: schema.products.id }).from(schema.products).where(and(eq(schema.products.tenantId, tenantId), eq(schema.products.slug, slug))).limit(1);
    if (!hit) break;
    slug = `${base}-${n}`;
  }
  const skus: string[] = [];
  for (const [index, want] of wanted.entries()) {
    const root = want || `${base}-${index + 1}`;
    let sku = root;
    for (let n = 2; ; n += 1) {
      const [hit] = await tx.select({ id: schema.variants.id }).from(schema.variants).where(and(eq(schema.variants.tenantId, tenantId), eq(schema.variants.sku, sku))).limit(1);
      if (!hit && !skus.includes(sku)) break;
      sku = `${root}-${n}`;
    }
    skus.push(sku);
  }
  return { slug, skus };
}

/**
 * Drafts of the seller's products, for a joined reseller. The price starts at the seller's MRP for the reseller to
 * change; stock starts at none and arrives by receiving a purchase. A product already copied is left alone.
 */
export async function addToStore(rt: Runtime, ctx: TenantContext, input: { sellerId: string; listingProductIds: string[] }) {
  assertPermission(ctx, "products.write");
  if (input.listingProductIds.length === 0 || input.listingProductIds.length > MAX_ADD) throw bad(`Choose 1 to ${MAX_ADD} products`);
  const chosen = await inStore(rt, ctx.tenantId, async (tx) => {
    await assertMarketplaceActive(tx, ctx.tenantId);
    const [membership] = await tx.select().from(members).where(and(eq(members.resellerTenantId, ctx.tenantId), eq(members.tenantId, input.sellerId), eq(members.status, "active"))).limit(1);
    if (!membership) throw precondition("Join this seller first");
    return { mode: membership.mode, rows: await tx.select().from(items).where(and(eq(items.tenantId, input.sellerId), eq(items.listingId, membership.listingId), inArray(items.id, input.listingProductIds))) };
  });

  let added = 0;
  let skipped = 0;
  try {
    for (const item of chosen.rows) {
      const details = item.details as ListingDetails;
      if (!details.variants?.length) continue;
      const { exists, slug, skus } = await inStore(rt, ctx.tenantId, async (tx) => {
        const [hit] = await tx.select({ id: imports.id }).from(imports).where(and(eq(imports.tenantId, ctx.tenantId), eq(imports.sellerTenantId, input.sellerId), eq(imports.sellerProductId, item.productId))).limit(1);
        // Already copied: only fill in what is missing.
        const filled = hit ? await addMissingVariants(tx, ctx.tenantId, input.sellerId, hit.id, details) : 0;
        return { exists: hit ? { filled } : null, ...(await freeNames(tx, ctx.tenantId, item.title, details.variants.map((v) => v.sku ?? ""))) };
      });
      if (exists) {
        if (exists.filled > 0) added += 1;
        else skipped += 1;
        continue;
      }
      const several = details.variants.length > 1;
      const created = await createProduct(rt, ctx, {
        title: item.title.slice(0, 200),
        slug,
        status: "draft",
        shortDescription: item.summary || undefined,
        ...(details.description ? { descriptionJson: details.description } : {}),
        hsn: details.hsn,
        ...(several && details.options.length ? { options: details.options } : {}),
        variants: details.variants.map((v, i) => ({
          sku: skus[i] as string,
          title: v.title,
          price: v.mrp,
          trackInventory: true,
          ...(v.optionValues ? { optionValues: v.optionValues } : {}),
        })),
      });
      await inStore(rt, ctx.tenantId, async (tx) => {
        const made = await tx.select({ id: schema.variants.id, sku: schema.variants.sku }).from(schema.variants).where(and(eq(schema.variants.tenantId, ctx.tenantId), eq(schema.variants.productId, created.id)));
        const map: Record<string, string> = {};
        for (const [i, v] of details.variants.entries()) {
          const mine = made.find((m) => m.sku === skus[i]);
          if (!mine) throw new Error("Conflict: a copied variant could not be linked");
          map[v.id] = mine.id;
          if (v.weightGrams) await tx.update(schema.variants).set({ weightGrams: v.weightGrams }).where(and(eq(schema.variants.tenantId, ctx.tenantId), eq(schema.variants.id, mine.id)));
        }
        await tx.insert(imports).values({ tenantId: ctx.tenantId, sellerTenantId: input.sellerId, sellerProductId: item.productId, productId: created.id, variantMap: map });
        await writeAudit(tx, ctx, "marketplace.product_added", created.id, { sellerId: input.sellerId });
      });
      if (details.images.length) {
        const job: ImportSupplierImagesJob = { tenantId: ctx.tenantId, productId: created.id, urls: details.images, alt: item.title.slice(0, 200), actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null };
        await rt._jobs?.send(QUEUE_NAMES.SUPPLIER_IMPORT_IMAGES, job);
      }
      added += 1;
    }
  } finally {
    // Also after a failure part way: a copy left unmarked would allow cash on delivery and never be sent.
    if (chosen.mode === "dropship") await markDropship(rt, ctx.tenantId, input.sellerId);
  }
  return { added, skipped };
}

async function markDropship(rt: Runtime, tenantId: string, sellerId: string) {
  await inStore(rt, tenantId, async (tx) => {
    const map = await variantMap(tx, tenantId, sellerId);
    for (const [sellerVariantId, variantId] of Object.entries(map)) {
      await tx.insert(schema.marketplaceDropshipVariants).values({ tenantId, variantId, sellerTenantId: sellerId, sellerVariantId }).onConflictDoNothing();
    }
  });
}

async function findPurchase(tx: Tx, resellerId: string, sellerId: string, b2bOrderId: string) {
  const [row] = await tx.select().from(purchases).where(and(eq(purchases.resellerTenantId, resellerId), eq(purchases.tenantId, sellerId), eq(purchases.b2bOrderId, b2bOrderId))).limit(1);
  if (!row) throw notFound("Purchase");
  return row;
}

/** Adds a delivered purchase to stock at the default location, once, and records what each unit cost. */
export async function receiveStock(rt: Runtime, ctx: TenantContext, input: { sellerId: string; b2bOrderId: string }): Promise<{ units: number }> {
  assertPermission(ctx, "inventory.write");
  await publishPurchases(rt, input.sellerId, ctx.tenantId);
  const units = await inStore(rt, ctx.tenantId, async (tx) => {
    await assertMarketplaceActive(tx, ctx.tenantId);
    const purchase = await findPurchase(tx, ctx.tenantId, input.sellerId, input.b2bOrderId);
    if (!RECEIVABLE.includes(purchase.stage)) throw precondition("The seller has not marked this order delivered yet");
    const lines = purchase.lines as PurchaseLine[];
    const map = await variantMap(tx, ctx.tenantId, input.sellerId);
    if (lines.some((l) => !l.variantId || !map[l.variantId])) throw precondition("Add these products to your store first");
    const total = lines.reduce((n, l) => n + l.quantity, 0);
    const actorId = ctx.actor.type === "staff" ? ctx.actor.userId : null;
    const [claimed] = await tx
      .insert(receipts)
      .values({ tenantId: ctx.tenantId, sellerTenantId: input.sellerId, b2bOrderId: input.b2bOrderId, units: total, receivedBy: actorId })
      .onConflictDoNothing()
      .returning({ id: receipts.id });
    if (!claimed) throw new Error("Conflict: this stock was already received");
    const l = schema.locations;
    const [location] = await tx.select({ id: l.id }).from(l).where(eq(l.tenantId, ctx.tenantId)).orderBy(sql`${l.isDefault} desc, ${l.createdAt} asc`).limit(1);
    if (!location) throw precondition("Add a location to your store first");
    const levels = schema.inventoryLevels;
    for (const line of lines) {
      const variantId = map[line.variantId as string] as string;
      await tx
        .insert(levels)
        .values({ tenantId: ctx.tenantId, variantId, locationId: location.id, onHand: line.quantity })
        .onConflictDoUpdate({ target: [levels.tenantId, levels.variantId, levels.locationId], set: { onHand: sql`${levels.onHand} + ${line.quantity}`, updatedAt: new Date() } });
      await tx.insert(schema.inventoryMovements).values({ tenantId: ctx.tenantId, variantId, locationId: location.id, delta: line.quantity, reason: "purchase", referenceType: "marketplace_purchase", referenceId: input.b2bOrderId, note: `Marketplace order ${purchase.number}`, actorId });
      await tx.update(schema.variants).set({ costPrice: BigInt(line.unitCost), trackInventory: true, updatedAt: new Date() }).where(and(eq(schema.variants.tenantId, ctx.tenantId), eq(schema.variants.id, variantId)));
    }
    await writeAudit(tx, ctx, "marketplace.stock_received", input.b2bOrderId, { sellerId: input.sellerId, units: total });
    return total;
  });
  const dropshipping = await inStore(rt, ctx.tenantId, (tx) => tx.select({ id: members.id }).from(members).where(and(eq(members.resellerTenantId, ctx.tenantId), eq(members.tenantId, input.sellerId), eq(members.mode, "dropship"), eq(members.status, "active"))).limit(1));
  if (dropshipping.length) await markDropship(rt, ctx.tenantId, input.sellerId);
  await invalidateCache(rt, ctx, { type: "markets_changed" });
  return { units };
}

export async function createReview(rt: Runtime, ctx: TenantContext, input: { sellerId: string; b2bOrderId: string; rating: number; body: string }): Promise<{ ok: true }> {
  assertPermission(ctx, "products.write");
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) throw bad("Choose 1 to 5 stars");
  await publishPurchases(rt, input.sellerId, ctx.tenantId);
  await inStore(rt, ctx.tenantId, async (tx) => {
    await assertMarketplaceActive(tx, ctx.tenantId);
    const purchase = await findPurchase(tx, ctx.tenantId, input.sellerId, input.b2bOrderId);
    if (!RECEIVABLE.includes(purchase.stage)) throw precondition("You can review once the order is delivered");
    const [membership] = await tx.select({ name: members.resellerName }).from(members).where(and(eq(members.resellerTenantId, ctx.tenantId), eq(members.tenantId, input.sellerId))).limit(1);
    const [made] = await tx
      .insert(reviews)
      .values({ tenantId: input.sellerId, resellerTenantId: ctx.tenantId, b2bOrderId: input.b2bOrderId, resellerName: membership?.name ?? "Reseller", rating: input.rating, body: input.body.trim().slice(0, 1000) })
      .onConflictDoNothing()
      .returning({ id: reviews.id });
    if (!made) throw new Error("Conflict: you have already reviewed this order");
    await writeAudit(tx, ctx, "marketplace.review_added", made.id, { sellerId: input.sellerId, rating: input.rating });
  });
  return { ok: true };
}

export async function replyToReview(rt: Runtime, ctx: TenantContext, input: { id: string; reply: string }): Promise<{ ok: true }> {
  assertPermission(ctx, "customers.write");
  await inStore(rt, ctx.tenantId, async (tx) => {
    const [row] = await tx.update(reviews).set({ reply: input.reply.trim().slice(0, 1000) || null, repliedAt: new Date() }).where(and(eq(reviews.tenantId, ctx.tenantId), eq(reviews.id, input.id))).returning({ id: reviews.id });
    if (!row) throw notFound("Review");
    await writeAudit(tx, ctx, "marketplace.review_replied", row.id, {});
  });
  return { ok: true };
}

/** A seller's visible reviews and their average, for profiles and the seller's own screen. */
export async function sellerReviews(tx: Tx, sellerId: string) {
  const rows = await tx.select().from(reviews).where(and(eq(reviews.tenantId, sellerId), eq(reviews.hidden, false))).orderBy(desc(reviews.createdAt)).limit(100);
  return {
    average: rows.length ? Math.round((rows.reduce((n, r) => n + r.rating, 0) / rows.length) * 10) / 10 : null,
    reviews: rows.map((r) => ({ id: r.id, resellerName: r.resellerName, rating: r.rating, body: r.body, reply: r.reply, createdAt: r.createdAt.toISOString() })),
  };
}
