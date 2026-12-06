import { and, asc, eq, notInArray, sql } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { invalidateCache } from "../cache-invalidation.ts";
import { syncMediaUsages } from "../media-services.ts";
import { loadProductDetailInternal } from "../catalog-services.ts";
import { untrackDigitalVariants } from "../digital/untracked.ts";
import { syncVariantMarketPrices } from "../markets/service.ts";
import type { OrderStatus } from "../orders/state-machine.ts";
import { planVariantGrid } from "@bs/contracts/variant-grid";
import {
  MAX_VARIANTS_PER_PRODUCT,
  comboTitle,
  nextSku,
  normalizeOptions,
  type OptionInput,
} from "./variant-options.ts";

type VariantRow = typeof schema.variants.$inferSelect;

function toVariant(row: VariantRow) {
  return {
    id: row.id,
    productId: row.productId,
    sku: row.sku,
    barcode: row.barcode,
    title: row.title,
    optionValues: row.optionValues as Record<string, string> | null,
    price: Number(row.price),
    compareAtPrice: row.compareAtPrice ? Number(row.compareAtPrice) : undefined,
    costPrice: row.costPrice ? Number(row.costPrice) : undefined,
    weightGrams: row.weightGrams,
    dimensions: row.dimensions as Record<string, unknown> | null,
    trackInventory: row.trackInventory,
    allowBackorder: row.allowBackorder,
    preorderEnabled: row.preorderEnabled,
    preorderShipsOn: row.preorderShipsOn ? String(row.preorderShipsOn).slice(0, 10) : null,
    preorderMessage: row.preorderMessage,
    position: row.position,
    imageMediaId: row.imageMediaId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function audit(
  tx: Parameters<Parameters<typeof withTenant>[2]>[0],
  ctx: TenantContext,
  action: string,
  targetId: string,
  diff: Record<string, unknown>,
) {
  await tx.insert(schema.auditLogs).values({
    tenantId: ctx.tenantId,
    actorType: ctx.actor.type,
    actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null,
    action,
    targetType: "product",
    targetId,
    diff,
  });
}

export interface SetProductOptionsInput {
  productId: string;
  options: OptionInput[];
  /** Price (paise) for variants created by this change. Defaults to the product's first variant price. */
  defaultPriceMinor?: number | undefined;
}

/**
 * Replaces a product's options and brings its variants in line (the variant builder):
 *  - variants whose option values match a combination are kept as they are (price, SKU, stock untouched);
 *  - a product that had no options and one variant keeps that variant as the first combination;
 *  - a variant that only lacks a value for a newly added option is extended with that option's first free value
 *    ("Red" becomes "Red / S" when Size is added), so the storefront can show one picker per option;
 *  - missing combinations get new variants with generated SKUs;
 *  - variants that match no combination are left alone (never deleted here) so no order history or stock is lost;
 *    they show in the admin as "not in the option grid" and can be deleted by hand.
 * Limits: 3 options, 30 values each, 250 variants per product.
 */
export async function setProductOptions(rt: Runtime, ctx: TenantContext, input: SetProductOptionsInput) {
  assertPermission(ctx, "products.write");
  const options = normalizeOptions(input.options);
  const db = rt._db.db;

  await withTenant(db, ctx.tenantId, async (tx) => {
    const [product] = await tx
      .select()
      .from(schema.products)
      .where(and(eq(schema.products.id, input.productId), eq(schema.products.tenantId, ctx.tenantId)))
      .limit(1);
    if (!product) throw new Error("Not Found: product not found");

    const existing = await tx
      .select()
      .from(schema.variants)
      .where(and(eq(schema.variants.productId, input.productId), eq(schema.variants.tenantId, ctx.tenantId)))
      .orderBy(asc(schema.variants.position), asc(schema.variants.createdAt));

    await tx
      .delete(schema.productOptions)
      .where(and(eq(schema.productOptions.productId, input.productId), eq(schema.productOptions.tenantId, ctx.tenantId)));
    for (const [i, opt] of options.entries()) {
      await tx.insert(schema.productOptions).values({ tenantId: ctx.tenantId, productId: input.productId, name: opt.name, position: i, values: opt.values });
    }

    // Shared with the admin preview (@bs/contracts/variant-grid): existing variants keep or extend their combination
    // (adding Size turns "Red" into "Red / S"), the rest of the grid becomes new variants.
    const plan = planVariantGrid(options, existing.map((v) => ({ optionValues: v.optionValues as Record<string, string> | null })));
    for (const a of plan.assigned) {
      const v = existing[a.index];
      if (!v || !a.changed) continue;
      await tx
        .update(schema.variants)
        .set({ optionValues: a.combo, title: comboTitle(a.combo, options), updatedAt: new Date() })
        .where(and(eq(schema.variants.id, v.id), eq(schema.variants.tenantId, ctx.tenantId)));
    }
    const unmatchedCombos = plan.toCreate;

    if (existing.length + unmatchedCombos.length > MAX_VARIANTS_PER_PRODUCT) {
      throw new Error(`Bad Request: this would give the product more than ${MAX_VARIANTS_PER_PRODUCT} variants`);
    }

    if (unmatchedCombos.length > 0) {
      const skuRows = await tx.select({ sku: schema.variants.sku }).from(schema.variants).where(eq(schema.variants.tenantId, ctx.tenantId));
      const taken = new Set(skuRows.map((r) => r.sku.toLowerCase()));
      const baseSku = (existing[0]?.sku ?? product.slug.toUpperCase()).replace(/-\d+$/, "");
      const price = BigInt(input.defaultPriceMinor ?? Number(existing[0]?.price ?? 0n));
      let position = existing.reduce((m, v) => Math.max(m, v.position), -1) + 1;
      for (const combo of unmatchedCombos) {
        await tx.insert(schema.variants).values({
          tenantId: ctx.tenantId,
          productId: input.productId,
          sku: nextSku(baseSku, taken),
          title: comboTitle(combo, options),
          optionValues: combo,
          price,
          trackInventory: true,
          allowBackorder: false,
          position: position++,
        });
      }
    }

    await untrackDigitalVariants(tx, ctx.tenantId, input.productId);
    if (unmatchedCombos.length > 0) {
      const ids = await tx.select({ id: schema.variants.id }).from(schema.variants).where(and(eq(schema.variants.productId, input.productId), eq(schema.variants.tenantId, ctx.tenantId)));
      await syncVariantMarketPrices(tx, ctx.tenantId, ids.map((r) => r.id));
    }
    await audit(tx, ctx, "product.options_updated", input.productId, {
      options: options.map((o) => ({ name: o.name, values: o.values })),
      created: unmatchedCombos.length,
    });
  });

  await invalidateCache(rt, ctx, { type: "product_updated", productId: input.productId });
  return loadProductDetailInternal(rt, ctx.tenantId, input.productId);
}

export interface CreateVariantInput {
  productId: string;
  sku: string;
  title: string;
  price: number;
  compareAtPrice?: number | undefined;
  costPrice?: number | undefined;
  barcode?: string | null | undefined;
  weightGrams?: number | null | undefined;
  dimensions?: Record<string, unknown> | null | undefined;
  optionValues?: Record<string, string> | undefined;
  trackInventory?: boolean | undefined;
  allowBackorder?: boolean | undefined;
  imageMediaId?: string | undefined;
}

/** Adds one variant to an existing product (up to 250 per product). SKUs are unique per store. */
export async function createVariant(rt: Runtime, ctx: TenantContext, input: CreateVariantInput) {
  assertPermission(ctx, "products.write");
  const db = rt._db.db;

  const row = await withTenant(db, ctx.tenantId, async (tx) => {
    const [product] = await tx
      .select({ id: schema.products.id })
      .from(schema.products)
      .where(and(eq(schema.products.id, input.productId), eq(schema.products.tenantId, ctx.tenantId)))
      .limit(1);
    if (!product) throw new Error("Not Found: product not found");

    const [count] = await tx
      .select({ n: sql<number>`count(*)::int`, maxPos: sql<number>`coalesce(max(${schema.variants.position}), -1)::int` })
      .from(schema.variants)
      .where(and(eq(schema.variants.productId, input.productId), eq(schema.variants.tenantId, ctx.tenantId)));
    if (Number(count?.n ?? 0) >= MAX_VARIANTS_PER_PRODUCT) {
      throw new Error(`Bad Request: a product can have at most ${MAX_VARIANTS_PER_PRODUCT} variants`);
    }

    const [dup] = await tx
      .select({ id: schema.variants.id })
      .from(schema.variants)
      .where(and(eq(schema.variants.sku, input.sku.trim()), eq(schema.variants.tenantId, ctx.tenantId)))
      .limit(1);
    if (dup) throw new Error(`Conflict: the SKU "${input.sku.trim()}" is already used by another variant`);

    const [created] = await tx
      .insert(schema.variants)
      .values({
        tenantId: ctx.tenantId,
        productId: input.productId,
        sku: input.sku.trim(),
        title: input.title.trim(),
        price: BigInt(input.price),
        compareAtPrice: input.compareAtPrice ? BigInt(input.compareAtPrice) : null,
        costPrice: input.costPrice ? BigInt(input.costPrice) : null,
        barcode: input.barcode?.trim() || null,
        weightGrams: input.weightGrams ?? null,
        dimensions: input.dimensions ?? null,
        optionValues: input.optionValues ?? null,
        trackInventory: input.trackInventory ?? true,
        allowBackorder: input.allowBackorder ?? false,
        imageMediaId: input.imageMediaId ?? null,
        position: Number(count?.maxPos ?? -1) + 1,
      })
      .returning();
    if (!created) throw new Error("Failed to create variant");
    await untrackDigitalVariants(tx, ctx.tenantId, input.productId);
    await syncVariantMarketPrices(tx, ctx.tenantId, [created.id]);
    if (input.imageMediaId) {
      await syncMediaUsages(tx, ctx, { ownerType: "variant", ownerId: created.id, field: "image", mediaIds: [input.imageMediaId] });
    }
    await audit(tx, ctx, "variant.created", input.productId, { variantId: created.id, sku: created.sku });
    return created;
  });

  await invalidateCache(rt, ctx, { type: "product_updated", productId: input.productId });
  return toVariant(row);
}

/** Order statuses after which an order no longer needs its variants (see deleteVariant). */
export const VARIANT_DELETE_CLOSED_ORDER_STATUSES: OrderStatus[] = ["cancelled", "returned", "delivered"];

/**
 * Deletes a variant. Refused while any order with it is still in progress (pending to shipped), because that order
 * still needs it for stock and fulfilment; once all its orders are cancelled, returned or delivered (decision
 * 2026-11-26), the variant goes and those order lines keep their own copy of what was sold. A product always keeps at
 * least one variant. Lines in open shopper carts are removed with it.
 */
export async function deleteVariant(rt: Runtime, ctx: TenantContext, input: { id: string }) {
  assertPermission(ctx, "products.write");
  const db = rt._db.db;

  const productId = await withTenant(db, ctx.tenantId, async (tx) => {
    const [variant] = await tx
      .select()
      .from(schema.variants)
      .where(and(eq(schema.variants.id, input.id), eq(schema.variants.tenantId, ctx.tenantId)))
      .limit(1);
    if (!variant) throw new Error("Not Found: variant not found");

    const [siblings] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.variants)
      .where(and(eq(schema.variants.productId, variant.productId), eq(schema.variants.tenantId, ctx.tenantId)));
    if (Number(siblings?.n ?? 0) <= 1) throw new Error("Conflict: a product needs at least one variant");

    // Orders that still need the live variant: stock to reserve or release, items to pack and ship, a return to restock
    // on its way. Once every order is cancelled, returned or delivered, its lines carry their own copy of title, SKU,
    // price, tax and cost, and lose only the link (order_items.variant_id is set to null, migration 0122).
    const openOrders = await tx
      .selectDistinct({ number: schema.orders.number })
      .from(schema.orderItems)
      .innerJoin(schema.orders, and(eq(schema.orders.tenantId, schema.orderItems.tenantId), eq(schema.orders.id, schema.orderItems.orderId)))
      .where(
        and(
          eq(schema.orderItems.variantId, input.id),
          eq(schema.orderItems.tenantId, ctx.tenantId),
          notInArray(schema.orders.status, VARIANT_DELETE_CLOSED_ORDER_STATUSES),
        ),
      )
      .limit(6);
    if (openOrders.length > 0) {
      const shown = openOrders.slice(0, 5).map((o) => o.number).join(", ");
      const more = openOrders.length > 5 ? " and more" : "";
      throw new Error(
        `Conflict: this variant is on orders that are still in progress (${shown}${more}). Finish or cancel ${openOrders.length === 1 ? "that order" : "those orders"} first; once every order with it is cancelled, returned or delivered it can be deleted and those orders keep their details`,
      );
    }

    const [quoted] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.quoteRequests)
      .where(and(eq(schema.quoteRequests.variantId, input.id), eq(schema.quoteRequests.tenantId, ctx.tenantId)));
    if (Number(quoted?.n ?? 0) > 0) {
      throw new Error("Conflict: this variant has quote requests and cannot be deleted. Archive the product instead");
    }

    // Shoppers' carts point at variants with ON DELETE RESTRICT, so a variant sitting in any open cart could never be
    // deleted (the merchant saw a raw foreign key error). The line simply leaves those carts; nothing was bought.
    await tx.delete(schema.cartItems).where(and(eq(schema.cartItems.variantId, input.id), eq(schema.cartItems.tenantId, ctx.tenantId)));
    await tx.delete(schema.variants).where(and(eq(schema.variants.id, input.id), eq(schema.variants.tenantId, ctx.tenantId)));
    await audit(tx, ctx, "variant.deleted", variant.productId, { variantId: variant.id, sku: variant.sku });
    return variant.productId;
  });

  await invalidateCache(rt, ctx, { type: "product_updated", productId });
  return { success: true as const };
}
