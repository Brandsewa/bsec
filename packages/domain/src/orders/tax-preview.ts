import { and, eq, inArray } from "drizzle-orm";
import { schema, withTenant, type Db } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import type { StorefrontCart } from "../storefront/cart.ts";
import { allocateApplications } from "../discounts/engine.ts";
import { loadCheckoutMarket } from "../markets/lookup.ts";
import { taxRegime } from "../markets/rules.ts";
import { isGstExempt } from "./gst-status.ts";
import { isFeatureEnabled } from "../features.ts";
import { resolveTaxClass, variantTaxClassIds } from "../admin/tax-settings.ts";
import type { CheckoutTax } from "./tax-estimate.ts";

/** What the checkout page needs to show the tax of this cart. Reads the same settings placeOrder reads. */
/** Whether the store must not mention GST to shoppers of this market (unregistered or composition, ADR-057). */
export async function isStoreGstExempt(rt: Runtime, tenantId: string, marketId: string | null | undefined): Promise<boolean> {
  return withTenant(rt._db.db, tenantId, async (tx) => isGstExempt((await loadCheckoutMarket(tx as unknown as Db, tenantId, marketId)).gstStatus));
}

export async function getCheckoutTax(rt: Runtime, tenantId: string, cart: StorefrontCart): Promise<CheckoutTax> {
  return withTenant(rt._db.db, tenantId, async (tx) => {
    const mkt = await loadCheckoutMarket(tx as unknown as Db, tenantId, cart.marketId);
    const discounts = allocateApplications(cart.items.map((it) => ({ id: it.id, lineTotal: it.lineTotal })), cart.discounts ?? []);
    const lineAmounts = cart.items.map((it, i) => Math.max(0, it.lineTotal - (discounts[i] ?? 0)));
    const regime = taxRegime(mkt);
    if (isGstExempt(mkt.gstStatus)) return { kind: "none", onlyState: mkt.sellerState ?? "" };

    if (regime === "market") {
      const lineClassIds = await variantTaxClassIds(tx as unknown as Db, tenantId, cart.items.map((it) => it.variantId));
      return { kind: "market", included: mkt.pricesIncludeTax, shippingToo: mkt.taxShippingToo, rules: mkt.taxRules, lineAmounts, lineClassIds };
    }
    if (regime !== "gst" || !(await isFeatureEnabled(tx, tenantId, "settings.gst_v2"))) return { kind: "none" };

    const [settings] = await tx
      .select({ checkout: schema.storeSettings.checkout })
      .from(schema.storeSettings)
      .where(eq(schema.storeSettings.tenantId, tenantId))
      .limit(1);
    const config = ((settings?.checkout ?? {}) as { tax?: { taxCollection?: unknown; pricesIncludeTax?: unknown; shippingTax?: unknown } }).tax;
    if (config?.taxCollection === false) return { kind: "none" };

    const products = await tx
      .select({ id: schema.variants.id, taxClassId: schema.products.taxClassId })
      .from(schema.variants)
      .innerJoin(schema.products, and(eq(schema.products.tenantId, schema.variants.tenantId), eq(schema.products.id, schema.variants.productId)))
      .where(and(eq(schema.variants.tenantId, tenantId), inArray(schema.variants.id, cart.items.map((it) => it.variantId))));

    const lines: Array<{ amount: number; rateBps: number }> = [];
    for (const [i, it] of cart.items.entries()) {
      const resolved = await resolveTaxClass(tx, tenantId, products.find((p) => p.id === it.variantId)?.taxClassId);
      lines.push({ amount: lineAmounts[i] ?? 0, rateBps: resolved.rateBps });
    }
    return {
      kind: "gst",
      included: config?.pricesIncludeTax !== false,
      shippingTaxed: config?.shippingTax !== "none",
      lines,
    };
  });
}
