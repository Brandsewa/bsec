import { isRazorpayCheckoutReady } from "../payments/razorpay-checkout.ts";
import { findBuyer } from "../b2b/companies.ts";
import { isHostedProviderReady } from "../payments/online-checkout.ts";
import { formatMoney, minorUnitExponent } from "@bs/contracts/money";
import { loadCheckoutMarket, toBaseCurrencyAmount } from "../markets/lookup.ts";
import { computeTax, taxRegime, type TaxResult } from "../markets/rules.ts";
import { gatewayCurrencyCheck } from "../markets/gateways.ts";
import { addressProblem, cleanPhoneValue, hasSubdivisions, phoneProblem, phoneVariants, postalCodeProblem } from "../markets/addresses.ts";
import type { Db } from "@bs/db";
import type { OrderTrackingRow } from "../analytics/conversions.ts";
import type { OrderAttributionRow } from "../analytics/attribution.ts";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  actionTokens,
  carts,
  customers,
  locations,
  orderEvents,
  orderItems,
  orders,
  paymentIntents,
  products,
  tenants,
  variants,
  withTenant,
  schema,
  QUEUE_NAMES,
} from "@bs/db";
import type { Runtime } from "../runtime.ts";
import type { TenantContext } from "../context.ts";
import { clearCart, getOrCreateCart, revalidateCartLines } from "../storefront/cart.ts";
import { reserveInventory } from "../catalog/inventory-reservations.ts";
import { classesForVariants, holdPlacesForOrder, type BookingOrderLine } from "../bookings/places.ts";
import { allocateOrderNumber } from "../admin/order-settings.ts";
import { recordOrderDiscountApplications, redeemDiscount } from "./discounts.ts";
import { priceOrder, toPricingDiscounts } from "./pricing.ts";
import { allocateApplications } from "../discounts/engine.ts";
import { cartWeightGrams, getTenantShippingRates } from "./shipping-rates.ts";
import { toCountryCode } from "./shipping-rules.ts";
import { withIdempotencyKey } from "../system/idempotency.ts";
import { isFeatureEnabled, FeatureDisabledError } from "../features.ts";
import { parseCheckoutSettings } from "../admin/checkout-config.ts";
import { parseOrderProcessingConfig } from "../admin/order-settings-config.ts";
import {
  getTenantPaymentMethods,
  parseCodPublicConfig,
} from "../admin/payment-methods.ts";
import { setMarketingConsent } from "../customers/consent.ts";
import { trackSoftQuotaUsage } from "../system/quotas.ts";
import { isCheckoutAllowed } from "../system/tenant-lifecycle.ts";
import { canDeliverTo, deliveryRefusal, isGstExempt } from "./gst-status.ts";
import { calculateTax } from "./tax-engine.ts";
import { parseDigitalSettings, DEFAULT_DIGITAL_CONSENT } from "@bs/contracts/digital";
import { validateGstin } from "./gst-validation.ts";
import { resolveTaxClass, variantTaxClassIds } from "../admin/tax-settings.ts";
import { markRecoverySource } from "../system/cart-recovery.ts";
import { hasDropshipVariants } from "../marketplace/dropship.ts";

export interface PlaceOrderInput {
  /** What the server-side conversion APIs may remember about this order (decided by `decideOrderTracking`; null = nothing). */
  tracking?: OrderTrackingRow | null | undefined;
  /** Where the order came from (decided by `resolveOrderAttribution`; null = direct or unknown). */
  attribution?: OrderAttributionRow | null | undefined;
  cartToken: string;
  idempotencyKey?: string | undefined;
  email: string;
  phone?: string | undefined;
  fullName: string;
  addressLine1: string;
  addressLine2?: string | undefined;
  city: string;
  state: string;
  pincode: string;
  country?: string | undefined;
  /** Method id of one of the store's shipping rates; the first configured rate when omitted. */
  shippingMethod?: string | undefined;
  paymentMethod: "cod" | "razorpay" | "stripe" | "paypal" | "online";
  notes?: string | undefined;
  customerId?: string | undefined;
  marketingConsent?: boolean | undefined;
  termsConsent?: boolean | undefined;
  /** The shopper ticked "deliver now, no returns" for a cart with digital items (ADR-060). */
  digitalConsent?: boolean | undefined;
  /** A business buyer: the company name and, optionally, its GSTIN, kept on the billing address (and on the invoice). */
  businessOrder?: { companyName: string; taxId?: string | undefined } | undefined;
  /** Where to deliver when that differs from the billing address above; it has its own contact. */
  shipTo?: ShipToInput | undefined;
}

export interface ShipToInput {
  fullName: string;
  email?: string | undefined;
  phone: string;
  addressLine1: string;
  city: string;
  state: string;
  pincode: string;
  country?: string | undefined;
}

/** What goes wrong with a business or delivery-address block, as a Bad Request message; null when it is fine. Pure, so it is tested without a database. */
export function checkoutContactProblem(input: Pick<PlaceOrderInput, "businessOrder" | "shipTo" | "country">): string | null {
  const biz = input.businessOrder;
  const billingCountry = (toCountryCode(input.country) ?? "IN").toUpperCase();
  if (biz) {
    const name = biz.companyName?.trim() ?? "";
    if (!name) return "Bad Request: Company name is required for a business order";
    if (name.length > 120) return "Bad Request: Company name is too long";
    const taxId = biz.taxId?.trim();
    if (taxId) {
      // GSTIN is an Indian number; for other countries the buyer's tax number is kept as typed.
      if (billingCountry === "IN") {
        const r = validateGstin(taxId.toUpperCase());
        if (!r.valid) return `Bad Request: Tax ID (GSTIN) is not valid: ${r.error ?? "check the number"}`;
      } else if (taxId.length > 30) {
        return "Bad Request: Tax ID is too long";
      }
    }
  }
  const ship = input.shipTo;
  if (ship) {
    if (!ship.fullName?.trim()) return "Bad Request: Shipping name is required";
    const shipCountry = (toCountryCode(ship.country) ?? billingCountry).toUpperCase();
    if (!ship.addressLine1?.trim() || !ship.city?.trim() || (hasSubdivisions(shipCountry) && !ship.state?.trim())) return "Bad Request: Shipping address is incomplete";
    if (shipCountry === "IN") {
      if (!/^[1-9][0-9]{5}$/.test(ship.pincode?.trim() ?? "")) return "Bad Request: Shipping pincode must be 6 digits";
      if (phoneProblem("IN", ship.phone)) return "Bad Request: Shipping contact needs a valid 10-digit mobile number";
    } else {
      if (postalCodeProblem(shipCountry, ship.pincode)) return "Bad Request: Shipping postal code is not valid";
      if (phoneProblem(shipCountry, ship.phone)) return "Bad Request: Shipping contact needs a valid phone number";
    }
    if (ship.email?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ship.email.trim())) return "Bad Request: Shipping contact email is not valid";
  }
  return null;
}

export interface PlaceOrderResult {
  success: boolean;
  orderId: string;
  orderNumber: string;
  status: string;
  paymentMethod: string;
  subtotal: number;
  /** Goods discount taken off by a code (0 when none or when the code was free shipping). */
  discountTotal?: number | undefined;
  shippingTotal: number;
  codFee: number;
  grandTotal: number;
  currency: string;
  orderToken: string;
  redirectUrl: string;
  codToken?: string | undefined;
  razorpay?: {
    keyId: string;
    orderId: string;
    amount: number;
    currency: string;
  } | undefined;
}

/**
 * End-to-end checkout order placement service (PLAN §11 / M4).
 *
 * Sequence:
 * 1. Idempotency check: if key supplied, execute inside withIdempotencyKey
 * 2. Fetch cart and validate it contains items
 * 3. Reserve inventory for all items using guarded atomic UPDATE
 * 4. Allocate gapless sequential order number
 * 5. Create order and order items
 * 6. Initialize payment intent (COD or Razorpay)
 * 7. Generate action tokens for guest order view & COD confirmation
 * 8. Record audit order event
 * 9. Clear cart
 * 10. Enqueue order.created job
 */
/** Temporary number of an online order that is not paid yet; replaced by the store's next real number on payment. */
export const PENDING_ORDER_NUMBER_PREFIX = "PEND-";

export async function placeOrder(
  rt: Runtime,
  ctx: TenantContext,
  input: PlaceOrderInput,
): Promise<PlaceOrderResult> {
  const tenantId = ctx.tenantId;

  const checkoutEnabled = await isFeatureEnabled(rt._db.db, tenantId, "checkout");
  if (!checkoutEnabled) {
    throw new FeatureDisabledError("checkout", "Checkout is currently disabled for this store");
  }

  // The cart keeps the price a line had when it was added and may hold products that have since been withdrawn.
  // Bring it up to date first (saved in its own transaction), and ask the shopper to look again if anything moved.
  const revalidated = await revalidateCartLines(rt, ctx, input.cartToken);
  if (revalidated.removed.length > 0) {
    throw new Error(`Bad Request: ${revalidated.removed.join(", ")} is no longer available and was taken out of your cart. Please review your cart and place the order again.`);
  }
  if (revalidated.repriced > 0) {
    throw new Error("Bad Request: The price of an item in your cart has changed. Please review your cart and place the order again.");
  }

  const executeOrderPlacement = async (tx: typeof rt._db.db): Promise<{ status: number; body: PlaceOrderResult }> => {
    // Assert tenant lifecycle allows checkout (PLAN §6.4)
    const [t] = await tx
      .select({ status: tenants.status, country: tenants.country })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);
    const storeCountry = (t?.country ?? "IN").toUpperCase();
    if (t && !isCheckoutAllowed(t.status)) {
      throw new Error(`Checkout is not available for store in '${t.status}' state`);
    }

    // Assert storefront maintenance mode gating (Settings Phase 8 / ADR-011)
    const [maintenanceStatusRow] = await tx
      .select({
        mode: schema.storeStatus.mode,
        allowStaffPreview: schema.storeStatus.maintenanceAllowStaffPreview,
      })
      .from(schema.storeStatus)
      .where(eq(schema.storeStatus.tenantId, tenantId))
      .limit(1);

    if (maintenanceStatusRow?.mode === "maintenance" || ctx.storeStatus === "maintenance") {
      const isStaffPreview = ctx.actor.type === "staff" && (maintenanceStatusRow?.allowStaffPreview ?? true);
      if (!isStaffPreview) {
        const error = new Error("Store is currently undergoing scheduled maintenance");
        (error as unknown as { status: number }).status = 503;
        throw error;
      }
    }

    // 1. Fetch cart. Who is ordering decides whether a code made for some customers (new, tagged, chosen) is theirs, so they
    // are looked up first, the same way they are found again below. A guest who matches nobody is a stranger here.
    let probeCustomerId = input.customerId ?? null;
    const probeEmail = input.email?.trim().toLowerCase();
    // A number saved before country codes (bare digits) is the same number as the one typed today.
    const probePhones = phoneVariants(input.phone, storeCountry);
    if (!probeCustomerId && probeEmail) {
      const [byEmail] = await tx.select({ id: customers.id }).from(customers).where(and(eq(customers.tenantId, tenantId), eq(customers.email, probeEmail))).limit(1);
      probeCustomerId = byEmail?.id ?? null;
    }
    if (!probeCustomerId && probePhones.length > 0) {
      const [byPhone] = await tx.select({ id: customers.id }).from(customers).where(and(eq(customers.tenantId, tenantId), inArray(customers.phone, probePhones))).limit(1);
      probeCustomerId = byPhone?.id ?? null;
    }
    const cart = await getOrCreateCart(rt, ctx, input.cartToken, tx, undefined, { customerId: probeCustomerId, strict: true });
    if (!cart || cart.items.length === 0) {
      throw new Error("Cannot place order with empty cart");
    }

    // A code that was applied but is no longer valid must not quietly change the price: the shopper is told.
    if (cart.discountNotice) {
      throw new Error(`Bad Request: ${cart.discountNotice}. Remove the code to continue.`);
    }

    // 1b. The cart's market decides currency, prices, countries, zones, gateways and tax (ADR-040). A store without
    // markets yet is the legacy India store and behaves exactly as before.
    const mkt = await loadCheckoutMarket(tx as unknown as Db, tenantId, cart.marketId);
    // Digital products (ADR-060): a cart of only digital items ships nothing, so it needs no delivery address or rates.
    const lineKinds = await tx
      .select({ variantId: variants.id, kind: products.kind })
      .from(variants)
      .innerJoin(products, and(eq(products.tenantId, variants.tenantId), eq(products.id, variants.productId)))
      .where(and(eq(variants.tenantId, tenantId), inArray(variants.id, cart.items.map((i) => i.variantId))));
    const hasDigital = lineKinds.some((r) => r.kind === "digital");
    // Classes (ADR-073) ship nothing either, are kept in the buyer's account and are paid for up front.
    const classLines = await classesForVariants(tx, tenantId, cart.items.map((i) => i.variantId));
    const hasClass = classLines.size > 0;
    const digitalOnly = lineKinds.length > 0 && lineKinds.every((r) => r.kind === "digital" || classLines.has(r.variantId));
    // A signed-in trade buyer orders physical goods by purchase order; digital goods they buy like anyone (ADR-062).
    if (!digitalOnly && input.customerId && (await findBuyer(tx as unknown as Db, tenantId, input.customerId))) {
      throw new Error("Bad Request: Trade accounts order by purchase order. Open your cart to send one.");
    }
    if (hasDigital && !input.customerId) {
      throw new Error("Bad Request: Please sign in or create an account to buy digital products. Your downloads are kept in your account.");
    }
    if (hasClass && !input.customerId) {
      throw new Error("Bad Request: Please sign in or create an account to book a class. Your bookings are kept in your account.");
    }
    const rawDestination = toCountryCode(input.shipTo?.country ?? input.country);
    const destCountry = rawDestination ?? (mkt.isBase ? "IN" : (mkt.countries[0] ?? "IN"));
    if (!mkt.legacy && mkt.countries.length > 0 && !mkt.countries.includes(destCountry)) {
      throw new Error(digitalOnly ? `Bad Request: The ${mkt.name} store does not sell to ${destCountry}. Choose your country again.` : `Bad Request: This order cannot be shipped to ${destCountry} from the ${mkt.name} store. Choose your country again to see the right prices.`);
    }
    // The full billing address is always required (a business or anyone wanting a proper invoice needs it); anything that ships also needs a phone.
    if (!input.addressLine1?.trim()) throw new Error(`Bad Request: ${digitalOnly ? "Billing address" : "Address line 1"} is required`);
    if (!input.city?.trim()) throw new Error("Bad Request: City is required");
    if (!input.state?.trim() && hasSubdivisions(toCountryCode(input.country) ?? destCountry)) throw new Error("Bad Request: State is required");
    if (!input.pincode?.trim()) throw new Error("Bad Request: Postal code required");
    if (!digitalOnly && !input.phone?.trim()) throw new Error("Bad Request: Phone number required");
    const billingProblem = addressProblem({ country: (toCountryCode(input.country) ?? destCountry), state: input.state, postalCode: input.pincode, ...(input.phone ? { phone: input.phone } : {}) });
    if (billingProblem) throw new Error(`Bad Request: ${billingProblem}`);

    // 2. Calculate amounts (in minor units) using canonical shipping calculation (PLAN §5.4, §7 / M7)
    const subtotal = cart.subtotal;
    // Zone, weight tiers and price tiers are all decided here on the server from the cart and the shipping address.
    const resolvedRates = digitalOnly ? [] : await getTenantShippingRates(tx, tenantId, subtotal, {
      weightGrams: await cartWeightGrams(tx, cart.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity }))),
      destination: { country: destCountry, state: input.shipTo?.state ?? input.state },
      ...(mkt.id ? { market: { id: mkt.id, isBase: mkt.isBase } } : {}),
    });
    if (!digitalOnly && !mkt.isBase && resolvedRates.length === 0) {
      throw new Error("Bad Request: There is no shipping available to your address yet.");
    }
    if (!digitalOnly && input.shippingMethod && !resolvedRates.some((r) => r.method === input.shippingMethod)) {
      throw new Error("Bad Request: the chosen shipping method is not available for this store");
    }
    const shipping = (input.shippingMethod ? resolvedRates.find((r) => r.method === input.shippingMethod) : undefined) ?? resolvedRates[0];
    const shippingBase = shipping ? shipping.amount : 0;
    const chosenMethod = input.paymentMethod === "online" ? "razorpay" : input.paymentMethod;
    const isCod = chosenMethod === "cod";
    const paymentMethodsList = await getTenantPaymentMethods(tx, tenantId);

    // Only the gateways this market offers, and only ones that can charge in its currency.
    if (mkt.paymentProviders && !mkt.paymentProviders.includes(chosenMethod)) {
      throw new Error("Bad Request: This payment method is not available in your region. Please choose another.");
    }
    const gatewayCheck = gatewayCurrencyCheck({ provider: chosenMethod, currency: mkt.currency, merchantCountry: mkt.merchantCountry });
    if (gatewayCheck.blocking && !mkt.legacy) throw new Error(`Bad Request: ${gatewayCheck.blocking}`);

    if (isCod && hasDigital) {
      throw new Error("Bad Request: Digital products must be paid online. Please choose another way to pay.");
    }
    if (isCod && (await hasDropshipVariants(tx as unknown as Db, tenantId, cart.items.map((i) => i.variantId)))) {
      throw new Error("Bad Request: Some items in your cart ship from our partner and must be paid online. Please choose another way to pay.");
    }
    if (isCod && hasClass) {
      throw new Error("Bad Request: Classes must be paid online. Please choose another way to pay.");
    }
    if (isCod) {
      const codMethod = paymentMethodsList.find((m) => m.provider === "cod");
      if (!codMethod || codMethod.status !== "active") {
        throw new Error("Cash on delivery is not available for this store");
      }
    } else if (chosenMethod === "razorpay") {
      const onlineMethod = paymentMethodsList.find((m) => m.provider === "razorpay");
      if (!onlineMethod || onlineMethod.status !== "active" || !(await isRazorpayCheckoutReady(rt._db.db, tenantId))) {
        throw new Error("Online payment is not available for this store. Please choose Cash on Delivery.");
      }
    } else if (chosenMethod === "stripe" || chosenMethod === "paypal") {
      if (!(await isHostedProviderReady(rt._db.db, tenantId, chosenMethod))) {
        throw new Error("Bad Request: This payment method is not available for the store right now. Please choose another way to pay.");
      }
    } else {
      throw new Error("Bad Request: Unknown payment method");
    }

    const codMethodRecord = paymentMethodsList.find((m) => m.provider === "cod");
    const codCfg = parseCodPublicConfig(codMethodRecord?.publicConfig);
    const codFee = isCod ? codCfg.feePaise : 0;

    const [stRow] = await tx
      .select({
        checkout: schema.storeSettings.checkout,
        orderSettings: schema.storeSettings.orderSettings,
        address: schema.storeSettings.address,
        digital: schema.storeSettings.digitalSettings,
      })
      .from(schema.storeSettings)
      .where(eq(schema.storeSettings.tenantId, tenantId))
      .limit(1);

    const checkoutSettings = parseCheckoutSettings(stRow?.checkout);
    const orderSettings = parseOrderProcessingConfig(stRow?.orderSettings);

    // Guest checkout enforcement
    if (!checkoutSettings.guestCheckout && !input.customerId) {
      throw new Error("Guest checkout is not permitted for this store. Please sign in to place an order.");
    }

    // Consent to immediate delivery and no returns, kept with the order (EU/UK distance-selling and our own policy).
    const digitalSettings = hasDigital ? parseDigitalSettings(stRow?.digital) : null;
    if (digitalSettings?.requireConsent && !input.digitalConsent) {
      throw new Error("Bad Request: Please confirm you want your digital items delivered now and understand they cannot be returned.");
    }

    const contactProblem = checkoutContactProblem(input);
    if (contactProblem) throw new Error(contactProblem);

    // Phone required enforcement
    if (checkoutSettings.phoneRequired && (!input.phone || !input.phone.trim())) {
      throw new Error("Phone number is required to complete checkout");
    }

    // Terms of Service consent enforcement (Slice 7B)
    let termsPolicyVersionId: string | null = null;
    let termsAcceptedAt: Date | null = null;
    if (checkoutSettings.termsConsent?.enabled) {
      const [termsPolicy] = await tx
        .select({ publishedVersionId: schema.storePolicies.publishedVersionId })
        .from(schema.storePolicies)
        .where(and(eq(schema.storePolicies.tenantId, tenantId), eq(schema.storePolicies.handle, "terms")))
        .limit(1);

      if (!termsPolicy?.publishedVersionId) {
        throw new Error("Terms of Service consent is required by store settings, but no Terms policy is published yet");
      }
      if (!input.termsConsent) {
        throw new Error("You must agree to the Terms of Service to place this order");
      }
      termsPolicyVersionId = termsPolicy.publishedVersionId;
      termsAcceptedAt = new Date();
    }

    // The same function the cart and checkout pages use, so the total shown is the total charged.
    const pricing = priceOrder({
      subtotal,
      shipping: shippingBase,
      codFee,
      discounts: toPricingDiscounts(cart.discounts),
    });
    const { shippingTotal, discountTotal } = pricing;
    const money = (n: number) => formatMoney(n, mkt.currency);

    // Merchant-entered tax of the market (ADR-040): added on top for tax-exclusive prices, carved out for inclusive ones.
    // Per-line discounts are allocated first so tax is charged on what the shopper actually pays.
    const lineDiscounts = allocateApplications(cart.items.map((it) => ({ id: it.id, lineTotal: it.lineTotal })), cart.discounts ?? []);
    let marketTax: TaxResult | null = null;
    if (mkt.taxCollect) {
      marketTax = computeTax({
        lineClassIds: await variantTaxClassIds(tx, tenantId, cart.items.map((it) => it.variantId)),
        lineAmounts: cart.items.map((it, idx) => Math.max(0, it.lineTotal - (lineDiscounts[idx] ?? 0))),
        shippingAmount: shippingTotal,
        taxShippingToo: mkt.taxShippingToo,
        pricesIncludeTax: mkt.pricesIncludeTax,
        country: destCountry,
        region: input.shipTo?.state ?? input.state,
        rules: mkt.taxRules,
      });
    }

    // GST of an Indian store's own market. Worked out before the limits below because tax-exclusive prices add to the total.
    const gstV2Enabled = await isFeatureEnabled(tx, tenantId, "settings.gst_v2");
    const rawTaxConfig = ((stRow?.checkout ?? {}) as Record<string, unknown>).tax as Record<string, unknown> | undefined;
    const sellerState = (rawTaxConfig?.sellerState as string | undefined) ?? ((stRow?.address as { state?: string } | null | undefined)?.state);
    // GST place of supply is where the goods are delivered, which is the shipping address when it differs from billing.
    const destinationState = (input.shipTo?.state ?? input.state)?.trim();
    const gstPricesIncludeTax = typeof rawTaxConfig?.pricesIncludeTax === "boolean" ? rawTaxConfig.pricesIncludeTax : true;
    const useGst = gstV2Enabled && taxRegime(mkt) === "gst";
    // Not registered or composition: only within the seller's own state (ADR-057).
    if (isGstExempt(mkt.gstStatus) && !canDeliverTo(mkt.sellerState, destCountry, destinationState)) {
      throw new Error(`Bad Request: ${deliveryRefusal(mkt.sellerState)}`);
    }
    if (useGst) {
      if (!sellerState || !sellerState.trim()) {
        throw new Error("Bad Request: Seller state is missing. Please configure your registered state in Settings > Taxes.");
      }
      if (!destinationState) {
        throw new Error("Bad Request: Shipping destination state is required to calculate GST.");
      }
    }

    const itemTaxInfo: Array<{ hsn: string | null; rateBps: number }> = [];
    if (useGst) {
      const productRows = await tx
        .select({ id: variants.id, taxClassId: products.taxClassId, hsn: products.hsn })
        .from(variants)
        .innerJoin(products, and(eq(products.tenantId, variants.tenantId), eq(products.id, variants.productId)))
        .where(and(eq(variants.tenantId, tenantId), inArray(variants.id, cart.items.map((it) => it.variantId))));
      for (const it of cart.items) {
        const v = productRows.find((r) => r.id === it.variantId);
        const resolved = await resolveTaxClass(tx, tenantId, v?.taxClassId);
        itemTaxInfo.push({ hsn: v?.hsn ?? resolved.defaultHsn ?? null, rateBps: resolved.rateBps });
      }
    }

    const taxCalc = useGst
      ? calculateTax({
          lines: cart.items.map((it, idx) => {
            const taxInfo = itemTaxInfo[idx];
            return {
              quantity: it.quantity,
              unitPrice: it.unitPriceSnapshot,
              discountAmount: lineDiscounts[idx] ?? 0,
              taxRateBps: taxInfo?.rateBps ?? 0,
              hsn: taxInfo?.hsn ?? null,
            };
          }),
          // The COD fee is part of the value of the supply (CGST Act s.15(2)(c)): taxed with shipping, as the invoice shows it.
          shippingTotal: shippingTotal + codFee,
          shippingTaxMode: rawTaxConfig?.shippingTax === "none" ? "none" : "highest_line_rate",
          taxCollectionEnabled: typeof rawTaxConfig?.taxCollection === "boolean" ? rawTaxConfig.taxCollection : true,
          pricesIncludeTax: gstPricesIncludeTax,
          sellerState,
          destinationState,
        })
      : null;

    const addedTax = marketTax ? marketTax.addedTotal : taxCalc && !gstPricesIncludeTax ? taxCalc.totalTax : 0;
    const grandTotal = pricing.grandTotal + addedTax;

    // Store-currency limits (minimum order, COD min/max) only mean something in the store's own currency.
    const sameAsStoreCurrency = mkt.currency === mkt.baseCurrency;

    // Minimum order value enforcement (on server-computed goods total after discount)
    const goodsTotal = Math.max(0, subtotal - (discountTotal ?? 0));
    if (sameAsStoreCurrency && orderSettings.minimumOrderPaise > 0 && goodsTotal < orderSettings.minimumOrderPaise) {
      const shortfallPaise = orderSettings.minimumOrderPaise - goodsTotal;
      throw new Error(
        `Order total (${money(goodsTotal)}) is below the minimum required order amount of ${money(orderSettings.minimumOrderPaise)}. Please add ${money(shortfallPaise)} more to your cart.`
      );
    }

    // COD min/max order value enforcement (on grand total or goods total)
    if (isCod && sameAsStoreCurrency) {
      if (codCfg.minOrderPaise != null && grandTotal < codCfg.minOrderPaise) {
        throw new Error(
          `Order total (${money(grandTotal)}) is below the minimum COD amount of ${money(codCfg.minOrderPaise)}.`
        );
      }
      if (codCfg.maxOrderPaise != null && grandTotal > codCfg.maxOrderPaise) {
        throw new Error(
          `Order total (${money(grandTotal)}) exceeds the maximum allowed COD amount of ${money(codCfg.maxOrderPaise)}.`
        );
      }
    }

    // 3. Find default inventory location for tenant
    const [loc] = await tx
      .select({ id: locations.id })
      .from(locations)
      .where(eq(locations.tenantId, tenantId))
      .orderBy(sql`${locations.isDefault} DESC, ${locations.createdAt} ASC`)
      .limit(1);

    if (!loc) {
      throw new Error("No inventory location found for store");
    }
    const locationId = loc.id;

    // 4. Load variant configuration to identify pre-order and inventory policies
    const orderId = randomUUID();
    const variantIds = cart.items.map((it) => it.variantId);
    const variantRows = await tx
      .select({
        id: variants.id,
        trackInventory: variants.trackInventory,
        allowBackorder: variants.allowBackorder,
        preorderEnabled: variants.preorderEnabled,
        preorderShipsOn: variants.preorderShipsOn,
        costPrice: variants.costPrice,
        priceOnRequest: products.priceOnRequest,
        taxClassId: products.taxClassId,
        hsn: products.hsn,
      })
      .from(variants)
      .innerJoin(
        products,
        and(eq(products.tenantId, variants.tenantId), eq(products.id, variants.productId)),
      )
      .where(and(eq(variants.tenantId, tenantId), inArray(variants.id, variantIds)));

    if (variantRows.some((v) => v.priceOnRequest)) {
      throw new Error("This product is price on request and cannot be ordered through standard checkout");
    }

    const variantMap = new Map(variantRows.map((v) => [v.id, v]));

    // Limited variants that track inventory, do not allow backorder and are not pre-orders must reserve stock.
    // Pre-orders commit stock when goods arrive, not at checkout time (ORDERS-PREORDERS-PLAN §3.2 rule 8).
    const reserveItems = cart.items
      .filter((it) => {
        // A class has no stock: its places are the limit, also for a variant added after the class was set up.
        if (classLines.has(it.variantId)) return false;
        const v = variantMap.get(it.variantId);
        if (!v) return true;
        if (v.preorderEnabled) return false;
        if (v.allowBackorder) return false;
        if (!v.trackInventory) return false;
        return true;
      })
      .map((it) => ({
        variantId: it.variantId,
        locationId,
        qty: it.quantity,
      }));

    if (reserveItems.length > 0) {
      await reserveInventory(tx, tenantId, reserveItems, {
        orderId,
        cartId: cart.id,
        ttlMinutes: orderSettings.stockHoldMinutes,
      });
    }

    // Determine latest ships_on date across all pre-order items (mixed carts rule: latest date applies)
    let orderShipsOn: string | null = null;
    for (const it of cart.items) {
      const v = variantMap.get(it.variantId);
      if (v?.preorderEnabled && v.preorderShipsOn) {
        const lineDate = typeof v.preorderShipsOn === "string" ? v.preorderShipsOn : (v.preorderShipsOn as Date).toISOString().slice(0, 10);
        if (!orderShipsOn || lineDate > orderShipsOn) {
          orderShipsOn = lineDate;
        }
      }
    }

    // 5. Allocate gapless sequential order number respecting store settings (PLAN §11.2, ORDERS-SETTINGS-PLAN §4.1)
    // An online order is only a hold until it is paid, so it gets a temporary number and the real one is allocated when
    // the payment settles (settleProviderPayment). An abandoned payment therefore never leaves a gap in the sequence.
    const seq = isCod ? await allocateOrderNumber(tx, tenantId) : { formatted: `${PENDING_ORDER_NUMBER_PREFIX}${randomBytes(4).toString("hex").toUpperCase()}` };

    // 5b. Resolve or create customer (PLAN §0b)
    let effectiveCustomerId = input.customerId ?? null;
    const checkoutEmail = input.email?.trim().toLowerCase();
    const checkoutPhone = cleanPhoneValue(input.phone) || null;
    const checkoutPhones = phoneVariants(checkoutPhone, storeCountry);
    const checkoutName = input.fullName?.trim() || "";

    if (!effectiveCustomerId && (checkoutEmail || checkoutPhone)) {
      // Find existing customer by email, then by phone
      let existingCust: typeof customers.$inferSelect | undefined;
      if (checkoutEmail) {
        const [byEmail] = await tx
          .select()
          .from(customers)
          .where(and(eq(customers.tenantId, tenantId), eq(customers.email, checkoutEmail)))
          .limit(1);
        existingCust = byEmail;
      }
      if (!existingCust && checkoutPhone) {
        const [byPhone] = await tx
          .select()
          .from(customers)
          .where(and(eq(customers.tenantId, tenantId), inArray(customers.phone, checkoutPhones)))
          .limit(1);
        existingCust = byPhone;
      }

      if (existingCust) {
        // Blocked customers cannot check out; the message stays neutral so the store's reason is not disclosed.
        if (existingCust.status !== "active") {
          throw new Error("Your order could not be completed. Please contact the store for help.");
        }
        effectiveCustomerId = existingCust.id;
        // Never overwrite existing name or phone if already populated; fill only when empty
        const updates: Record<string, unknown> = {};
        if (!existingCust.name && checkoutName) {
          updates.name = checkoutName;
        }
        if (!existingCust.phone && checkoutPhone) {
          const [phoneTaken] = await tx
            .select({ id: customers.id })
            .from(customers)
            .where(and(eq(customers.tenantId, tenantId), inArray(customers.phone, checkoutPhones)))
            .limit(1);
          if (!phoneTaken || phoneTaken.id === existingCust.id) {
            updates.phone = checkoutPhone;
          }
        }
        if (Object.keys(updates).length > 0) {
          updates.updatedAt = new Date();
          await tx
            .update(customers)
            .set(updates)
            .where(and(eq(customers.tenantId, tenantId), eq(customers.id, existingCust.id)));
        }
      } else if (checkoutEmail) {
        let safePhone = checkoutPhone;
        if (checkoutPhone) {
          const [phoneTaken] = await tx
            .select({ id: customers.id })
            .from(customers)
            .where(and(eq(customers.tenantId, tenantId), inArray(customers.phone, checkoutPhones)))
            .limit(1);
          if (phoneTaken) {
            safePhone = null;
          }
        }

        const [newGuest] = await tx
          .insert(customers)
          .values({
            tenantId,
            email: checkoutEmail,
            phone: safePhone,
            name: checkoutName,
            isGuest: true,
            emailVerified: false,
            phoneVerified: false,
            acceptsMarketing: false,
            marketingState: "not_subscribed",
          })
          .returning({ id: customers.id });
        if (newGuest) {
          effectiveCustomerId = newGuest.id;
        }
      }
    }

    // 5c. Record marketing consent if opted in (Settings Phase 4 / DPDP Compliance)
    if (input.marketingConsent && effectiveCustomerId && checkoutSettings.marketingEmail.enabled) {
      await setMarketingConsent(
        rt,
        {
          tenantId,
          storeStatus: "live",
          actor: { type: "customer", customerId: effectiveCustomerId },
          roles: [],
          permissions: [],
          requestId: crypto.randomUUID(),
        },
        {
          customerId: effectiveCustomerId,
          state: "subscribed",
          source: "checkout",
          channel: "email",
          textVersion: checkoutSettings.marketingEmail.label,
        },
        tx,
      );
    }

    // 6. The tax worked out above is snapshotted on the order and its lines.
    const orderTaxTotal = marketTax ? marketTax.containedTotal : taxCalc ? taxCalc.totalTax : 0;

    // 6b. Insert Order
    await tx.insert(orders).values({
      id: orderId,
      tenantId,
      number: seq.formatted,
      customerId: effectiveCustomerId,
      email: input.email,
      phone: input.phone ?? "",
      currency: mkt.currency,
      status: "pending",
      paymentStatus: isCod ? "cod_pending" : "pending",
      fulfillmentStatus: "unfulfilled",
      marketId: mkt.id,
      priceRegion: cart.priceRegion ?? null,
      baseCurrency: mkt.baseCurrency,
      fxRate: !mkt.isBase && mkt.fxRate ? String(mkt.fxRate) : null,
      baseGrandTotal: mkt.isBase ? grandTotal : toBaseCurrencyAmount(grandTotal, mkt.fxRate, minorUnitExponent(mkt.currency), minorUnitExponent(mkt.baseCurrency)),
      taxBreakdown: marketTax ? marketTax.lines : null,
      gstStatus: mkt.gstStatus,
      policySnapshot: mkt.policy && !mkt.legacy ? { market: mkt.handle, marketName: mkt.name, ...mkt.policy, capturedAt: new Date().toISOString() } : null,
      subtotal,
      discountTotal,
      shippingTotal,
      taxTotal: orderTaxTotal,
      codFee,
      grandTotal,
      shipsOn: orderShipsOn,
      shippingAddress: input.shipTo
        ? {
            fullName: input.shipTo.fullName.trim(),
            addressLine1: input.shipTo.addressLine1.trim(),
            city: input.shipTo.city.trim(),
            state: input.shipTo.state.trim(),
            pincode: input.shipTo.pincode.trim(),
            country: input.shipTo.country ?? destCountry,
            // The delivery contact, kept apart from the buyer's own email and phone.
            phone: cleanPhoneValue(input.shipTo.phone),
            ...(input.shipTo.email?.trim() ? { email: input.shipTo.email.trim().toLowerCase() } : {}),
          }
        : {
            fullName: input.fullName,
            addressLine1: input.addressLine1,
            addressLine2: input.addressLine2,
            city: input.city,
            state: input.state,
            pincode: input.pincode,
            country: input.country ?? destCountry,
          },
      billingAddress: {
        fullName: input.fullName,
        addressLine1: input.addressLine1,
        addressLine2: input.addressLine2,
        city: input.city,
        state: input.state,
        pincode: input.pincode,
        country: input.country ?? destCountry,
        ...(input.businessOrder
          ? {
              companyName: input.businessOrder.companyName.trim(),
              ...(input.businessOrder.taxId?.trim() ? { taxId: input.businessOrder.taxId.trim().toUpperCase() } : {}),
            }
          : {}),
      },
      placeOfSupplyState: destinationState ?? input.state,
      termsPolicyVersionId,
      termsAcceptedAt,
      source: "web",
      cartId: cart.id,
      idempotencyKey: input.idempotencyKey ?? null,
    });

    // 7. Insert Order Items (with snapshotted tax if gst_v2)
    const bookingLines: BookingOrderLine[] = [];
    for (const [index, it] of cart.items.entries()) {
      const v = variantMap.get(it.variantId);
      const lineShipsOn = v?.preorderEnabled && v.preorderShipsOn
        ? (typeof v.preorderShipsOn === "string" ? v.preorderShipsOn : (v.preorderShipsOn as Date).toISOString().slice(0, 10))
        : null;

      const lineTax = taxCalc?.lines[index];

      const orderItemId = randomUUID();
      if (classLines.has(it.variantId)) {
        bookingLines.push({ orderItemId, variantId: it.variantId, quantity: it.quantity, amount: Math.max(0, it.lineTotal - (lineDiscounts[index] ?? 0)), properties: it.properties });
      }
      await tx.insert(orderItems).values({
        id: orderItemId,
        discountAmount: lineDiscounts[index] ?? 0,
        tenantId,
        orderId,
        variantId: it.variantId,
        productTitle: it.product.title,
        variantTitle: it.variant.title,
        sku: it.variant.sku,
        hsn: lineTax?.hsn ?? null,
        taxRateBps: lineTax?.taxRateBps ?? 0,
        taxableValuePaise: lineTax?.taxableAmount ?? null,
        taxPaise: lineTax?.totalTax ?? null,
        taxLines: marketTax?.lineTaxes[index] ?? null,
        cgst: lineTax?.cgst ?? 0,
        sgst: lineTax?.sgst ?? 0,
        igst: lineTax?.igst ?? 0,
        quantity: it.quantity,
        unitPrice: it.unitPriceSnapshot,
        total: it.lineTotal,
        shipsOn: lineShipsOn,
        costPrice: v?.costPrice != null ? Number(v.costPrice) : null,
      });
    }

    // 7b. Redeem the code against its usage limit in the same transaction: if someone else just used the last
    // redemption this order (and its stock reservation) is rolled back and the shopper is told.
    // Every applied discount is redeemed, and recorded on the order so invoices and reports read it from there.
    const applied = cart.discounts ?? [];
    for (const d of applied) {
      const waivedShipping = d.freeShipping ? pricing.shippingDiscount : 0;
      const redeemed = await redeemDiscount(
        rt,
        ctx,
        { discountId: d.discountId, orderId, ...(d.bulkCodeId ? { bulkCodeId: d.bulkCodeId } : {}), ...(effectiveCustomerId ? { customerId: effectiveCustomerId } : {}), amount: d.freeShipping ? waivedShipping : d.amount },
        tx,
      );
      if (!redeemed.success) {
        throw new Error(`Bad Request: ${redeemed.reason === "You have already used this code" ? "you have already used this code" : redeemed.reason === "This code has already been used" ? `code ${d.code} has already been used` : `code ${d.code} is no longer available`}. Remove it to continue.`);
      }
    }
    await recordOrderDiscountApplications(
      tx as unknown as Db,
      tenantId,
      orderId,
      applied.map((d) => ({
        discountId: d.discountId,
        code: d.automatic ? null : d.code,
        title: d.title,
        type: d.type,
        discountClass: d.discountClass,
        amount: d.freeShipping ? 0 : d.amount,
        shippingAmount: d.freeShipping ? pricing.shippingDiscount : 0,
      })),
    );

    // Class places (ADR-073) are taken here, in the order's own transaction: when a class is full this throws and the whole
    // order rolls back.
    if (bookingLines.length > 0) {
      if (!input.customerId) throw new Error("Bad Request: Please sign in to book a class.");
      await holdPlacesForOrder(tx as never, tenantId, { orderId, customerId: input.customerId, holdMinutes: orderSettings.stockHoldMinutes, lines: bookingLines });
    }

    // 8. Payment Intent
    const intentId = randomUUID();

    await tx.insert(paymentIntents).values({
      id: intentId,
      tenantId,
      orderId,
      provider: chosenMethod,
      amount: grandTotal,
      currency: mkt.currency,
      status: isCod ? "cod_pending" : "created",
      idempotencyKey: input.idempotencyKey ?? null,
    });

    // 9. Action Tokens (COD confirmation & order guest tracking)
    let codRawToken: string | undefined;
    if (isCod) {
      codRawToken = `cod_${randomBytes(24).toString("hex")}`;
      const codHash = createHash("sha256").update(codRawToken).digest("hex");
      await tx.insert(actionTokens).values({
        tenantId,
        purpose: "cod_confirmation",
        targetId: orderId,
        tokenHash: codHash,
        expiresAt: new Date(Date.now() + 48 * 3600 * 1000), // 48h
      });
    }

    const orderViewRawToken = `ord_${randomBytes(24).toString("hex")}`;
    const orderViewHash = createHash("sha256").update(orderViewRawToken).digest("hex");
    await tx.insert(actionTokens).values({
      tenantId,
      purpose: "order_view",
      targetId: orderId,
      tokenHash: orderViewHash,
      expiresAt: new Date(Date.now() + 30 * 86400 * 1000), // 30 days
    });

    // 10. Audit event
    await tx.insert(orderEvents).values({
      tenantId,
      orderId,
      type: "order.create",
      message:
        (isCod ? "Order placed via Cash on Delivery" : "Order placed awaiting payment") +
        ((cart.discounts ?? []).length > 0 ? ` with ${(cart.discounts ?? []).map((d) => (d.automatic ? d.title : `code ${d.code}`)).join(" and ")}${pricing.shippingDiscount > 0 ? " (free shipping)" : ""}` : ""),
      actorType: "customer",
      data: {
        paymentMethod: input.paymentMethod,
        grandTotal,
      },
    });

    if (hasDigital) {
      await tx.insert(orderEvents).values({
        tenantId,
        orderId,
        type: "digital.consent",
        message: digitalOnly ? "Buyer agreed to immediate digital delivery and no returns." : "Buyer agreed that the digital items are delivered now and cannot be returned.",
        actorType: "customer",
        data: { text: digitalSettings?.consentText || DEFAULT_DIGITAL_CONSENT, accepted: Boolean(input.digitalConsent), at: new Date().toISOString() },
      });
    }

    // 11. Mark cart converted and, if it was abandoned, mark recovered (ORDERS-ABANDONED-CHECKOUTS-PLAN §4.1)
    const [cartRow] = await tx
      .select({ status: carts.status })
      .from(carts)
      .where(eq(carts.id, cart.id))
      .limit(1);

    const isAbandoned = cartRow?.status === "abandoned";

    if (!isCod) {
      // Online payment is not confirmed yet: the cart stays open with the shopper's details. If they never pay (closed the tab)
      // the abandoned-cart sweep logs it with their email and phone; settleProviderPayment converts it once paid.
      await tx
        .update(carts)
        .set({
          email: input.email,
          phone: input.phone,
          shippingAddress: { fullName: input.fullName, addressLine1: input.addressLine1, city: input.city, state: input.state, pincode: input.pincode, country: input.country ?? null },
          lastActivityAt: sql`now()`,
        })
        .where(eq(carts.id, cart.id));
    } else {
    await tx
      .update(carts)
      .set({
        status: "converted",
        lastActivityAt: sql`now()`,
        ...(isAbandoned ? { recoveredAt: sql`now()` } : {}),
      })
      .where(eq(carts.id, cart.id));

    await markRecoverySource(tx, tenantId, cart.id);

    // Clear cart items
    await clearCart(rt, ctx, input.cartToken, tx);
    }

    // 11b. Remember the visitor's consent and browser ids for the server-side conversion APIs (ADR-047). Only present when the visitor
    // accepted the matching category and the store has credentials; cleared once the events are settled.
    if (input.tracking) {
      await tx.insert(schema.orderTracking).values({ tenantId, orderId, ...input.tracking });
    }

    // 11c. Where the order came from, for the sales by referrer reports (ADR-047, Phase 2).
    if (input.attribution) {
      await tx.insert(schema.orderAttribution).values({ tenantId, orderId, ...input.attribution });
    }

    // 12. Enqueue order.created job if boss runtime is present
    // An online order is only a hold until it is paid: the confirmation email and store alert go out when payment settles.
    if (rt._jobs && isCod) {
      await rt._jobs.send(QUEUE_NAMES.ORDER_CREATED, { orderId, tenantId });
    }

    const resultBody: PlaceOrderResult = {
      success: true,
      orderId,
      orderNumber: seq.formatted,
      status: "pending",
      paymentMethod: chosenMethod,
      subtotal,
      discountTotal,
      shippingTotal,
      codFee,
      grandTotal,
      currency: mkt.currency,
      orderToken: orderViewRawToken,
      redirectUrl: `/orders/${orderViewRawToken}/thank-you`,
      codToken: codRawToken,
    };

    return { status: 201, body: resultBody };
  };

  // If idempotency key provided, run with deduplication
  let resultBody: PlaceOrderResult;
  if (input.idempotencyKey) {
    const res = await withIdempotencyKey(
      rt._db.db,
      tenantId,
      "/api/storefront/checkout/place-order",
      input.idempotencyKey,
      input,
      executeOrderPlacement,
    );
    resultBody = res.body;
  } else {
    const res = await withTenant(rt._db.db, tenantId, executeOrderPlacement);
    resultBody = res.body;
  }

  // Soft quota tracking runs after transaction commit:
  // never blocks checkout and never takes a second pool connection inside an open transaction.
  // quota_events is platform-owned, so it is written on the self-service (app_saas) connection;
  // without it (not configured) tracking is skipped.
  if (rt._saasDb) {
    try {
      const orderCountRes = await withTenant(rt._db.db, tenantId, (tx) =>
        tx.execute<{ count: string }>(
          sql`SELECT COUNT(*)::text as count FROM orders WHERE tenant_id = ${tenantId} AND created_at >= date_trunc('month', now());`,
        ),
      );
      const monthlyOrders = parseInt(orderCountRes.rows[0]?.count ?? "1", 10);
      await trackSoftQuotaUsage(rt._saasDb.db, {
        tenantId,
        quotaKey: "orders_month",
        current: monthlyOrders,
      });
    } catch {
      // Soft quota tracking failure never impedes checkout completion
    }
  }

  return resultBody;
}
