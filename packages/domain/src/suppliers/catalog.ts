/**
 * Supplier apps, account and catalog side (ADR-078): the key, importing products as drafts, and keeping supplier data
 * current. Nothing the merchant wrote (title, text, price, images, status) is ever replaced.
 */
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { QUEUE_NAMES, schema, withTenant, type Db } from "@bs/db";
import { encryptSecret } from "@bs/shipping";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { invalidateCache } from "../cache-invalidation.ts";
import { createProduct } from "../catalog-services.ts";
import {
  KEY_NAME,
  limitSupplierAction,
  readAccess,
  readKey,
  readSupplierSettings,
  requireSupplier,
  supplierAudit,
  supplierCall,
  systemContext,
  workerRuntime,
  type SupplierDeps,
} from "./common.ts";
import { SupplierError, SUPPLIER_NAMES, type SupplierId, type SupplierProduct } from "./types.ts";

const SYNC_EVERY_MS = 6 * 3_600_000;
const MAX_PAGES = 100;
export const MAX_IMPORT = 25;

export interface ImportSupplierImagesJob {
  tenantId: string;
  productId: string;
  urls: string[];
  alt: string;
  actorId: string | null;
}

async function storeCurrency(tx: Db, tenantId: string): Promise<string> {
  const [row] = await tx.select({ currency: schema.tenants.currency }).from(schema.tenants).where(eq(schema.tenants.id, tenantId)).limit(1);
  return row?.currency ?? "INR";
}

export async function getSupplierOverview(rt: Runtime, ctx: TenantContext, provider: SupplierId) {
  assertPermission(ctx, "apps.manage");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const key = await readKey(tx, ctx.tenantId, provider);
    const settings = await readSupplierSettings(tx, ctx.tenantId, provider);
    const [links] = await tx
      .select({
        total: sql<number>`count(*)::int`,
        soldOut: sql<number>`(count(*) filter (where not ${schema.supplierProducts.available}))::int`,
        syncedAt: sql<string | null>`max(${schema.supplierProducts.syncedAt})`,
      })
      .from(schema.supplierProducts)
      .where(and(eq(schema.supplierProducts.tenantId, ctx.tenantId), eq(schema.supplierProducts.provider, provider)));
    return {
      keySet: key !== null,
      // Roastify's mode is in the key itself; Supliful's is the store's switch.
      testMode: provider === "roastify" ? !key?.startsWith("rty_live_") : settings.mode !== "live",
      settings,
      linkedVariants: links?.total ?? 0,
      soldOutVariants: links?.soldOut ?? 0,
      lastSyncedAt: links?.syncedAt ? new Date(links.syncedAt).toISOString() : null,
      currency: await storeCurrency(tx, ctx.tenantId),
    };
  });
}

export async function saveSupplierKey(rt: Runtime, ctx: TenantContext, provider: SupplierId, key: string) {
  assertPermission(ctx, "apps.manage");
  const value = key.trim();
  if (!/^[\x21-\x7e]{8,300}$/.test(value)) throw new Error("Bad Request: That does not look like an API key");
  let secret: ReturnType<typeof encryptSecret>;
  try {
    secret = encryptSecret(value);
  } catch (err) {
    throw new Error("Precondition: The key cannot be saved because the server has no encryption key", { cause: err });
  }
  const updatedBy = ctx.actor.type === "staff" ? ctx.actor.userId : null;
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await tx
      .insert(schema.tenantSecrets)
      .values({ tenantId: ctx.tenantId, provider, keyName: KEY_NAME, ...secret, updatedBy })
      .onConflictDoUpdate({
        target: [schema.tenantSecrets.tenantId, schema.tenantSecrets.provider, schema.tenantSecrets.keyName],
        set: { ...secret, updatedBy, updatedAt: new Date() },
      });
    await supplierAudit(tx, ctx, `${provider}.key_saved`, "tenant_secrets", ctx.tenantId, { key: "set" });
  });
  return { success: true as const };
}

export async function clearSupplierKey(rt: Runtime, ctx: TenantContext, provider: SupplierId) {
  assertPermission(ctx, "apps.manage");
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await tx
      .delete(schema.tenantSecrets)
      .where(and(eq(schema.tenantSecrets.tenantId, ctx.tenantId), eq(schema.tenantSecrets.provider, provider), eq(schema.tenantSecrets.keyName, KEY_NAME)));
    await supplierAudit(tx, ctx, `${provider}.key_removed`, "tenant_secrets", ctx.tenantId, { key: "removed" });
  });
  return { success: true as const };
}

export async function testSupplierConnection(rt: Runtime, ctx: TenantContext, provider: SupplierId, deps: SupplierDeps = {}) {
  assertPermission(ctx, "apps.manage");
  await limitSupplierAction(rt, ctx, `${provider}.check`, 20, 60);
  const { client } = await requireSupplier(rt, ctx, provider, deps);
  const { account } = await supplierCall(provider, () => client.check());
  return { ok: true, message: `Connected to ${SUPPLIER_NAMES[provider]}: ${account}` };
}

export async function listSupplierCatalog(rt: Runtime, ctx: TenantContext, input: { provider: SupplierId; cursor?: string | undefined }, deps: SupplierDeps = {}) {
  assertPermission(ctx, "apps.manage");
  const { client } = await requireSupplier(rt, ctx, input.provider, deps);
  const page = await supplierCall(input.provider, () => client.listProducts(input.cursor));
  const ids = page.products.map((p) => p.id);
  const linked = ids.length
    ? await withTenant(rt._db.db, ctx.tenantId, (tx) =>
        tx
          .select({ external: schema.supplierProducts.externalProductId, productId: schema.supplierProducts.productId })
          .from(schema.supplierProducts)
          .where(and(eq(schema.supplierProducts.tenantId, ctx.tenantId), eq(schema.supplierProducts.provider, input.provider), inArray(schema.supplierProducts.externalProductId, ids))),
      )
    : [];
  const byExternal = new Map(linked.map((l) => [l.external, l.productId]));
  return {
    nextCursor: page.nextCursor,
    products: page.products.map((p) => ({
      id: p.id,
      name: p.name,
      image: p.images[0] ?? null,
      available: p.available,
      variants: p.variants.map((v) => ({ sku: v.sku, title: v.title, costMinor: v.costMinor, costCurrency: v.costCurrency, available: v.available })),
      productId: byExternal.get(p.id) ?? null,
    })),
  };
}

const slugOf = (title: string) =>
  title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 80) || "product";

/** A slug and SKUs that nothing in this store uses yet. */
async function freeNames(tx: Db, tenantId: string, product: SupplierProduct): Promise<{ slug: string; skus: string[] }> {
  const base = slugOf(product.name);
  let slug = base;
  for (let i = 2; ; i += 1) {
    const [hit] = await tx.select({ id: schema.products.id }).from(schema.products).where(and(eq(schema.products.tenantId, tenantId), eq(schema.products.slug, slug))).limit(1);
    if (!hit) break;
    slug = `${base}-${i}`;
  }
  const skus: string[] = [];
  for (const v of product.variants) {
    let sku = v.sku;
    for (let i = 2; ; i += 1) {
      const [hit] = await tx.select({ id: schema.variants.id }).from(schema.variants).where(and(eq(schema.variants.tenantId, tenantId), eq(schema.variants.sku, sku))).limit(1);
      if (!hit && !skus.includes(sku)) break;
      sku = `${v.sku}-${i}`;
    }
    skus.push(sku);
  }
  return { slug, skus };
}

/** Variant titles as option values; a repeated title gets a number so the options stay distinct. */
function optionValues(titles: string[]): string[] {
  const seen = new Map<string, number>();
  return titles.map((t) => {
    const n = (seen.get(t) ?? 0) + 1;
    seen.set(t, n);
    return n === 1 ? t : `${t} (${n})`;
  });
}

async function importOne(rt: Runtime, ctx: TenantContext, provider: SupplierId, supplier: SupplierProduct, price: number) {
  const { slug, skus, currency } = await withTenant(rt._db.db, ctx.tenantId, async (tx) => ({
    ...(await freeNames(tx, ctx.tenantId, supplier)),
    currency: await storeCurrency(tx, ctx.tenantId),
  }));
  const several = supplier.variants.length > 1;
  const values = optionValues(supplier.variants.map((v) => v.title));
  // Everything one variant needs, so no index has to be looked up twice.
  const rows = supplier.variants.map((v, i) => ({
    v,
    sku: skus[i] ?? v.sku,
    value: values[i] ?? v.title,
    cost: v.costMinor !== null && v.costCurrency === currency ? v.costMinor : undefined,
  }));
  const created = await createProduct(rt, ctx, {
    title: supplier.name.slice(0, 200),
    slug,
    status: "draft",
    ...(supplier.description ? { descriptionJson: supplier.description } : {}),
    ...(several ? { options: [{ name: "Option", values }] } : {}),
    variants: rows.map(({ v, sku, value, cost }) => ({
      sku,
      title: several ? value : "Default Variant",
      price,
      ...(cost !== undefined ? { costPrice: cost } : {}),
      // Sellable without stock of our own while the supplier can make it; sold out while it cannot.
      trackInventory: !v.available,
      allowBackorder: false,
      ...(several ? { optionValues: { Option: value } } : {}),
    })),
  } as Parameters<typeof createProduct>[2]);

  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const made = await tx.select().from(schema.variants).where(and(eq(schema.variants.tenantId, ctx.tenantId), eq(schema.variants.productId, created.id)));
    const bySku = new Map(made.map((r) => [r.sku, r.id]));
    const variantId = (sku: string) => {
      const id = bySku.get(sku);
      if (!id) throw new Error("Conflict: The imported variant could not be linked");
      return id;
    };
    await tx.insert(schema.supplierProducts).values(
      rows.map(({ v, sku, cost }) => ({
        tenantId: ctx.tenantId,
        provider,
        externalProductId: supplier.id,
        externalVariantId: v.id,
        productId: created.id,
        variantId: variantId(sku),
        supplierSku: v.sku,
        name: several ? `${supplier.name} - ${v.title}` : supplier.name,
        costMinor: v.costMinor,
        costCurrency: v.costCurrency,
        costWritten: cost ?? null,
        artworkUrl: supplier.artworkUrl,
        available: v.available,
        stockQty: v.stockQty,
      })),
    );
    await supplierAudit(tx, ctx, `${provider}.product_imported`, "product", created.id, { supplierProductId: supplier.id });
  });
  if (supplier.images.length) {
    const job: ImportSupplierImagesJob = {
      tenantId: ctx.tenantId,
      productId: created.id,
      urls: supplier.images.slice(0, 8),
      alt: supplier.name.slice(0, 200),
      actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null,
    };
    await rt._jobs?.send(QUEUE_NAMES.SUPPLIER_IMPORT_IMAGES, job);
  }
  return created.id;
}

/** Creates drafts for the chosen products at the merchant's own price. One failure does not stop the others. */
export async function importSupplierProducts(
  rt: Runtime,
  ctx: TenantContext,
  input: { provider: SupplierId; items: { id: string; price: number }[] },
  deps: SupplierDeps = {},
) {
  assertPermission(ctx, "apps.manage");
  assertPermission(ctx, "products.write");
  if (input.items.length === 0 || input.items.length > MAX_IMPORT) throw new Error(`Bad Request: Choose 1 to ${MAX_IMPORT} products`);
  if (input.items.some((i) => !Number.isInteger(i.price) || i.price <= 0)) throw new Error("Bad Request: Give every product a price above zero");
  const { client } = await requireSupplier(rt, ctx, input.provider, deps);
  const results: { id: string; productId: string | null; error: string | null }[] = [];
  for (const item of input.items) {
    try {
      const [exists] = await withTenant(rt._db.db, ctx.tenantId, (tx) =>
        tx
          .select({ productId: schema.supplierProducts.productId })
          .from(schema.supplierProducts)
          .where(and(eq(schema.supplierProducts.tenantId, ctx.tenantId), eq(schema.supplierProducts.provider, input.provider), eq(schema.supplierProducts.externalProductId, item.id)))
          .limit(1),
      );
      if (exists) {
        results.push({ id: item.id, productId: exists.productId, error: "Already imported" });
        continue;
      }
      const supplier = await supplierCall(input.provider, () => client.getProduct(item.id));
      if (!supplier || supplier.variants.length === 0) {
        results.push({ id: item.id, productId: null, error: "The supplier no longer offers this product" });
        continue;
      }
      results.push({ id: item.id, productId: await importOne(rt, ctx, input.provider, supplier, item.price), error: null });
    } catch (err) {
      const message = err instanceof Error ? err.message.replace(/^(Bad Request|Conflict|Precondition|Forbidden|Not Found): /, "") : "Import failed";
      results.push({ id: item.id, productId: null, error: message });
    }
  }
  return { results };
}

/**
 * Reads the supplier's catalog and updates supplier data only: cost, availability, artwork and names on our link rows,
 * the variant's sold-out state when availability changes, and its cost when the merchant never typed their own.
 * A failed or partial read changes nothing.
 */
export async function syncSupplierCatalog(db: Db, tenantId: string, provider: SupplierId, deps: SupplierDeps = {}) {
  const found = await withTenant(db, tenantId, async (tx) => ({
    access: await readAccess(tx, tenantId, provider, deps),
    links: await tx.select().from(schema.supplierProducts).where(and(eq(schema.supplierProducts.tenantId, tenantId), eq(schema.supplierProducts.provider, provider))),
  }));
  if (!found.access?.active || found.links.length === 0) return { checked: 0, changed: 0 };

  const catalog = new Map<string, SupplierProduct>();
  let cursor: string | undefined;
  for (let page = 0; ; page += 1) {
    if (page >= MAX_PAGES) throw new SupplierError("unavailable", "The catalog is too large to read in one pass");
    const next = await found.access.client.listProducts(cursor);
    for (const p of next.products) catalog.set(p.id, p);
    if (!next.nextCursor) break;
    cursor = next.nextCursor;
  }

  const changedProducts = new Set<string>();
  await withTenant(db, tenantId, async (tx) => {
    const currency = await storeCurrency(tx, tenantId);
    for (const link of found.links) {
      const product = catalog.get(link.externalProductId);
      const variant = product?.variants.find((v) => v.id === link.externalVariantId);
      const available = !!variant?.available;
      const now = new Date();
      const next = {
        available,
        stockQty: variant ? variant.stockQty : 0,
        costMinor: variant?.costMinor ?? link.costMinor,
        costCurrency: variant?.costCurrency ?? link.costCurrency,
        artworkUrl: product?.artworkUrl ?? link.artworkUrl,
        costWritten: link.costWritten,
        syncedAt: now,
        updatedAt: now,
      };
      const [ours] = await tx
        .select({ cost: schema.variants.costPrice })
        .from(schema.variants)
        .where(and(eq(schema.variants.tenantId, tenantId), eq(schema.variants.id, link.variantId)));
      if (!ours) continue;
      const patch: Partial<typeof schema.variants.$inferInsert> = {};
      if (available !== link.available) {
        patch.trackInventory = !available;
        patch.allowBackorder = false;
      }
      const ourCost = ours.cost === null ? null : Number(ours.cost);
      if (next.costMinor !== null && next.costCurrency === currency && next.costMinor !== ourCost && (ourCost === null || ourCost === link.costWritten)) {
        patch.costPrice = BigInt(next.costMinor);
        next.costWritten = next.costMinor;
      }
      if (Object.keys(patch).length) {
        await tx.update(schema.variants).set({ ...patch, updatedAt: now }).where(and(eq(schema.variants.tenantId, tenantId), eq(schema.variants.id, link.variantId)));
        changedProducts.add(link.productId);
      }
      await tx.update(schema.supplierProducts).set(next).where(and(eq(schema.supplierProducts.tenantId, tenantId), eq(schema.supplierProducts.id, link.id)));
    }
  });
  const rt = workerRuntime(db);
  for (const productId of changedProducts) await invalidateCache(rt, systemContext(tenantId), { type: "product_updated", productId });
  return { checked: found.links.length, changed: changedProducts.size };
}

/** "Sync now" on the app page. */
export async function syncSupplierNow(rt: Runtime, ctx: TenantContext, provider: SupplierId, deps: SupplierDeps = {}) {
  assertPermission(ctx, "apps.manage");
  await limitSupplierAction(rt, ctx, `${provider}.sync`, 6, 600);
  await requireSupplier(rt, ctx, provider, deps);
  const result = await supplierCall(provider, () => syncSupplierCatalog(rt._db.db, ctx.tenantId, provider, deps));
  await withTenant(rt._db.db, ctx.tenantId, (tx) => supplierAudit(tx, ctx, `${provider}.synced`, "app", provider, result));
  return result;
}

/** Whether this store's links are due for their six-hourly refresh. */
export async function syncIsDue(db: Db, tenantId: string, provider: SupplierId): Promise<boolean> {
  const [row] = await withTenant(db, tenantId, (tx) =>
    tx
      .select({ syncedAt: schema.supplierProducts.syncedAt })
      .from(schema.supplierProducts)
      .where(and(eq(schema.supplierProducts.tenantId, tenantId), eq(schema.supplierProducts.provider, provider)))
      .orderBy(desc(schema.supplierProducts.syncedAt))
      .limit(1),
  );
  return !!row && Date.now() - row.syncedAt.getTime() > SYNC_EVERY_MS;
}

