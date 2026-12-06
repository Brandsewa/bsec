import { and, eq, inArray } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { DEFAULT_DIGITAL_CONSENT, parseDigitalSettings } from "@bs/contracts/digital";
import type { Runtime } from "../runtime.ts";

/** What the checkout page needs to know about the digital items in a cart (ADR-060). */
export interface StorefrontDigitalCheckout {
  hasDigital: boolean;
  /** Nothing in the cart ships: no address, shipping options or COD. */
  digitalOnly: boolean;
  /** The sentence the shopper ticks; null when the store does not ask. */
  consentText: string | null;
}

export async function getStorefrontDigitalCheckout(rt: Runtime, tenantId: string, variantIds: string[]): Promise<StorefrontDigitalCheckout> {
  if (variantIds.length === 0) return { hasDigital: false, digitalOnly: false, consentText: null };
  return await withTenant(rt._db.db, tenantId, async (tx) => {
    const rows = await tx
      .select({ kind: schema.products.kind })
      .from(schema.variants)
      .innerJoin(schema.products, and(eq(schema.products.tenantId, schema.variants.tenantId), eq(schema.products.id, schema.variants.productId)))
      .where(and(eq(schema.variants.tenantId, tenantId), inArray(schema.variants.id, variantIds)));
    const hasDigital = rows.some((r) => r.kind === "digital");
    if (!hasDigital) return { hasDigital: false, digitalOnly: false, consentText: null };
    const [st] = await tx.select({ d: schema.storeSettings.digitalSettings }).from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, tenantId)).limit(1);
    const s = parseDigitalSettings(st?.d);
    return {
      hasDigital,
      digitalOnly: rows.every((r) => r.kind === "digital"),
      consentText: s.requireConsent ? s.consentText || DEFAULT_DIGITAL_CONSENT : null,
    };
  });
}

/** True when the order holds a digital item: the thank-you page then points to the downloads library. */
export async function orderHasDigitalItems(rt: Runtime, tenantId: string, orderId: string): Promise<boolean> {
  return await withTenant(rt._db.db, tenantId, async (tx) => {
    const rows = await tx
      .select({ kind: schema.products.kind })
      .from(schema.orderItems)
      .innerJoin(schema.variants, and(eq(schema.variants.tenantId, schema.orderItems.tenantId), eq(schema.variants.id, schema.orderItems.variantId)))
      .innerJoin(schema.products, and(eq(schema.products.tenantId, schema.variants.tenantId), eq(schema.products.id, schema.variants.productId)))
      .where(and(eq(schema.orderItems.tenantId, tenantId), eq(schema.orderItems.orderId, orderId), eq(schema.products.kind, "digital")))
      .limit(1);
    return rows.length > 0;
  });
}
