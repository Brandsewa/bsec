import { and, eq, inArray } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { DEFAULT_DIGITAL_CONSENT, parseDigitalSettings } from "@bs/contracts/digital";
import type { Runtime } from "../runtime.ts";
import { classesForVariants } from "../bookings/places.ts";

/** What the checkout page needs to know about the digital items in a cart (ADR-060). */
export interface StorefrontDigitalCheckout {
  hasDigital: boolean;
  /** True when the cart holds at least one booked class (ADR-073). */
  hasBookings?: boolean | undefined;
  /** True when the cart holds at least one downloadable digital product (ADR-060). */
  hasDigitalFiles?: boolean | undefined;
  /** Nothing in the cart ships: no address, shipping options or COD. */
  digitalOnly: boolean;
  /** The sentence the shopper ticks; null when the store does not ask. */
  consentText: string | null;
}

export async function getStorefrontDigitalCheckout(rt: Runtime, tenantId: string, variantIds: string[]): Promise<StorefrontDigitalCheckout> {
  if (variantIds.length === 0) return { hasDigital: false, hasBookings: false, hasDigitalFiles: false, digitalOnly: false, consentText: null };
  return await withTenant(rt._db.db, tenantId, async (tx) => {
    const rows = await tx
      .select({ kind: schema.products.kind, variantId: schema.variants.id })
      .from(schema.variants)
      .innerJoin(schema.products, and(eq(schema.products.tenantId, schema.variants.tenantId), eq(schema.products.id, schema.variants.productId)))
      .where(and(eq(schema.variants.tenantId, tenantId), inArray(schema.variants.id, variantIds)));
    const classes = await classesForVariants(tx as never, tenantId, variantIds);
    const hasBookings = classes.size > 0;
    const hasDigitalFiles = rows.some((r) => r.kind === "digital");
    // A class (ADR-073) is bought the same way: signed in, paid online, nothing shipped.
    const hasDigital = hasBookings || hasDigitalFiles;
    if (!hasDigital) return { hasDigital: false, hasBookings: false, hasDigitalFiles: false, digitalOnly: false, consentText: null };
    const [st] = await tx.select({ d: schema.storeSettings.digitalSettings }).from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, tenantId)).limit(1);
    const s = parseDigitalSettings(st?.d);
    return {
      hasDigital,
      hasBookings,
      hasDigitalFiles,
      digitalOnly: rows.every((r) => r.kind === "digital" || classes.has(r.variantId)),
      // The consent is about digital goods (no returns once delivered), so a class alone does not ask for it.
      consentText: s.requireConsent && hasDigitalFiles ? s.consentText || DEFAULT_DIGITAL_CONSENT : null,
    };
  });
}

/** True when the order holds a digital item: the thank-you page then points to the downloads library. */
export async function orderHasDigitalItems(rt: Runtime, tenantId: string, orderId: string): Promise<boolean> {
  return await withTenant(rt._db.db, tenantId, async (tx) => {
    const rows = await tx
      .select({ kind: schema.products.kind, variantId: schema.variants.id })
      .from(schema.orderItems)
      .innerJoin(schema.variants, and(eq(schema.variants.tenantId, schema.orderItems.tenantId), eq(schema.variants.id, schema.orderItems.variantId)))
      .innerJoin(schema.products, and(eq(schema.products.tenantId, schema.variants.tenantId), eq(schema.products.id, schema.variants.productId)))
      .where(and(eq(schema.orderItems.tenantId, tenantId), eq(schema.orderItems.orderId, orderId), eq(schema.products.kind, "digital")))
      .limit(1);
    return rows.length > 0;
  });
}
