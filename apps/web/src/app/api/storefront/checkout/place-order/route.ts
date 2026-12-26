import { NextResponse } from "next/server";
import { z } from "zod";
import {
  evaluateStorefrontAccess,
  placeOrder,
  startRazorpayPayment,
  startHostedPayment,
  getStoreSettings,
  FeatureDisabledError,
  checkStorefrontRateLimit,
  checkPlaceOrderRateLimit,
  RateLimitExceededError,
  registerCustomer,
  getClientIp,
  getCustomerBySession,
  getStorefrontConsentConfig,
  conversionCredentialStatus,
  decideOrderTracking,
  resolveOrderAttribution,
  verifyCheckoutChallenge,
} from "@bs/domain";
import { server } from "@/server/runtime.ts";
import { CART_COOKIE_NAME, getRequestHeaders, getCookieValue } from "../../cart/route.ts";
import { CUSTOMER_COOKIE_NAME } from "@/server/customer-session.ts";

const PlaceOrderSchema = z.object({
  email: z.string().email("Valid email is required"),
  // Phone and postal code are checked per country on the server (India keeps its exact rules, ADR-040).
  // Required for anything that ships; a cart of only digital items needs no phone unless the store asks (checked in placeOrder).
  phone: z.string().trim().max(20).default(""),
  country: z.string().trim().length(2).optional(),
  fullName: z.string().min(1, "Full name is required"),
  // The delivery address fields are checked in placeOrder, because only it knows whether the cart ships anything.
  addressLine1: z.string().default(""),
  addressLine2: z.string().optional(),
  city: z.string().default(""),
  state: z.string().trim().max(80).default(""),
  pincode: z.string().trim().max(12).default(""),
  // The method id of one of the store's own shipping rates (as listed on the checkout page).
  // A cart of only digital items has no shipping rates, so the form sends an empty id: treat it as "none".
  shippingMethod: z.string().max(64).optional().transform((v) => (v ? v : undefined)),
  paymentMethod: z.enum(["cod", "razorpay", "stripe", "paypal", "online"]).default("cod"),
  notes: z.string().optional(),
  // Cloudflare Turnstile token; checked only when the store platform has both Turnstile keys set (audit A3-04).
  turnstileToken: z.string().max(4096).optional(),
  termsConsent: z.boolean().optional(),
  digitalConsent: z.boolean().optional(),
  marketingConsent: z.boolean().optional(),
  // A business buyer: company name, and the GSTIN when they want it on the invoice.
  // A guest ticked "Create an account": after the order is placed we send them the usual set-your-password email.
  createAccount: z.boolean().optional(),
  businessOrder: z
    .object({
      companyName: z.string().trim().min(1, "Company name is required").max(120),
      taxId: z.string().trim().max(15).optional(),
    })
    .optional(),
  // Deliver somewhere other than the billing address, to its own contact.
  shipTo: z
    .object({
      fullName: z.string().trim().min(1, "Shipping name is required").max(120),
      email: z.string().trim().email().max(255).optional().or(z.literal("")),
      phone: z.string().trim().min(7, "Shipping contact number required").max(20),
      country: z.string().trim().length(2).optional(),
      addressLine1: z.string().trim().min(1, "Shipping address is required").max(200),
      city: z.string().trim().min(1).max(80),
      state: z.string().trim().max(80).default(""),
      pincode: z.string().trim().min(2, "Shipping postal code required").max(12),
    })
    .optional(),
});

export async function POST(req: Request) {
  try {
    const h = await getRequestHeaders(req);
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";

    const { rt } = server();
    const access = await evaluateStorefrontAccess(rt, host, { headers: h });

    if (!access.tenantId) {
      return NextResponse.json({ error: "Store not found" }, { status: 404 });
    }

    try {
      await checkStorefrontRateLimit(rt._db.db, access.tenantId);
    } catch (err: unknown) {
      if (err instanceof RateLimitExceededError) {
        return NextResponse.json(
          { error: err.message },
          { status: 429, headers: { "Retry-After": String(err.retryAfter) } },
        );
      }
      throw err;
    }

    const json = await req.json().catch(() => ({}));
    const parsed = PlaceOrderSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid checkout information", details: parsed.error.issues },
        { status: 400 },
      );
    }

    // Per visitor and per phone, on top of the store-wide limit above (audit A3-04).
    try {
      await checkPlaceOrderRateLimit(rt._db.db, { tenantId: access.tenantId, ip: getClientIp(req.headers), phone: parsed.data.phone });
    } catch (err: unknown) {
      if (err instanceof RateLimitExceededError) {
        return NextResponse.json({ error: err.message }, { status: 429, headers: { "Retry-After": String(err.retryAfter) } });
      }
      throw err;
    }

    const token = await getCookieValue(CART_COOKIE_NAME, req);
    if (!token) {
      return NextResponse.json({ error: "No active shopping cart" }, { status: 400 });
    }

    // Who is signed in, from the session cookie only (never from the body). A store that turned guest checkout off needs this
    // to let its signed-in customers order, and the order is then linked to that account (audit A3-03).
    const signedIn = await getCustomerBySession(rt._db.db, access.tenantId, await getCookieValue(CUSTOMER_COOKIE_NAME, req));

    // Bot check before anything is created. A refused order has made no cart change, so the shopper can solve it again.
    const challenge = await verifyCheckoutChallenge(parsed.data.turnstileToken, getClientIp(req.headers));
    if (!challenge.ok) {
      return NextResponse.json({ error: challenge.reason ?? "Security check failed.", code: "challenge_failed" }, { status: 400 });
    }

    const tenantCtx = {
      tenantId: access.tenantId,
      storeStatus: access.mode ?? "live",
      // A storefront request has no staff role and no store permission; the shopper is not store staff (audit A3-08).
      actor: { type: "system" as const },
      roles: [] as string[],
      permissions: [] as string[],
      requestId: crypto.randomUUID(),
    };

    const bodyObj = typeof json === "object" && json !== null ? (json as Record<string, unknown>) : {};
    const idempotencyKey =
      h.get("idempotency-key") ??
      (typeof bodyObj.idempotencyKey === "string" ? bodyObj.idempotencyKey : undefined);
    const paymentMethod = parsed.data.paymentMethod === "online" ? "razorpay" : parsed.data.paymentMethod;
    // Server-side conversion APIs (ADR-047): remember the visitor's choice and browser ids only when a platform will actually be used.
    const tracking = await Promise.all([getStorefrontConsentConfig(rt, access.tenantId), conversionCredentialStatus(rt._db.db, access.tenantId)])
      .then(([cfg, creds]) =>
        decideOrderTracking(cfg, creds, {
          cookieHeader: req.headers.get("cookie"),
          ip: getClientIp(req.headers),
          userAgent: req.headers.get("user-agent"),
          sourceUrl: req.headers.get("referer"),
        }),
      )
      .catch(() => null);
    // Where the order came from, from the visitor's same-day cookieless page views (ADR-047, Phase 2).
    const attributionSecret = process.env.BETTER_AUTH_SECRET;
    const attribution = attributionSecret
      ? await resolveOrderAttribution(
          rt,
          access.tenantId,
          { ip: getClientIp(req.headers), userAgent: req.headers.get("user-agent") ?? "", doNotTrack: req.headers.get("sec-gpc") === "1" || req.headers.get("dnt") === "1" },
          { secret: attributionSecret },
        )
      : null;
    const orderResult = await placeOrder(rt, tenantCtx, {
      tracking,
      attribution,
      cartToken: token,
      customerId: signedIn?.id,
      idempotencyKey,
      email: parsed.data.email,
      phone: parsed.data.phone,
      fullName: parsed.data.fullName,
      addressLine1: parsed.data.addressLine1,
      addressLine2: parsed.data.addressLine2,
      city: parsed.data.city,
      state: parsed.data.state,
      pincode: parsed.data.pincode,
      country: parsed.data.country,
      shippingMethod: parsed.data.shippingMethod,
      paymentMethod,
      notes: parsed.data.notes,
      termsConsent: parsed.data.termsConsent,
      digitalConsent: parsed.data.digitalConsent,
      marketingConsent: parsed.data.marketingConsent,
      businessOrder: parsed.data.businessOrder,
      shipTo: parsed.data.shipTo ? { ...parsed.data.shipTo, email: parsed.data.shipTo.email || undefined } : undefined,
    });

    if (parsed.data.createAccount) {
      // The order is already placed: a failure here (existing account, sign-up disabled) must not fail it.
      await registerCustomer(
        rt._db.db,
        tenantCtx.tenantId,
        { name: parsed.data.fullName, email: parsed.data.email, phone: parsed.data.phone, acceptsMarketing: parsed.data.marketingConsent },
        { ip: getClientIp(req.headers), userAgent: req.headers.get("user-agent") ?? undefined },
      ).catch(() => undefined);
    }

    // Online payment: the order is saved first, then the Razorpay order is created for it. If Razorpay cannot be reached
    // the order still exists and its page offers "Pay now", so nothing is lost and the shopper is never double-charged.
    let razorpay: Awaited<ReturnType<typeof startRazorpayPayment>> | undefined;
    let checkoutUrl: string | undefined;
    let stripe: { clientSecret: string; publishableKey: string; jsUrl: string } | undefined;
    if (paymentMethod === "razorpay") {
      razorpay = await startRazorpayPayment(rt, tenantCtx.tenantId, orderResult.orderId).catch(() => undefined);
    } else if (paymentMethod === "stripe" || paymentMethod === "paypal") {
      // PayPal (and Stripe without a publishable key) take the shopper to the provider's own page; Stripe with one returns the
      // PaymentIntent the checkout page confirms. The same order page offers "Pay now" if this fails.
      const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
      const storeName = (await getStoreSettings(rt, tenantCtx).catch(() => null))?.storeName;
      const started = await startHostedPayment(rt, tenantCtx.tenantId, orderResult.orderId, paymentMethod, { baseUrl: `${proto}://${host}`, orderToken: orderResult.orderToken, storeName }).catch(() => undefined);
      checkoutUrl = started?.checkoutUrl;
      stripe = started?.stripeElements;
    }

    const response = NextResponse.json({ ...orderResult, razorpay, checkoutUrl, stripe }, { status: 200 });

    if (paymentMethod !== "cod") {
      // Keep the cart token aside until the payment finishes: an abandoned payment restores the cart from it.
      response.cookies.set({ name: "bs_pending_cart", value: token, path: "/", httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 7200 });
    }

    // Clear cart token cookie
    response.cookies.set({
      name: CART_COOKIE_NAME,
      value: "",
      path: "/",
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 0,
    });

    response.cookies.set({
      name: "bs_cart_count",
      value: "0",
      path: "/",
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 0,
    });

    return response;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Error placing order";
    const isFeatureDisabled =
      err instanceof FeatureDisabledError ||
      (typeof err === "object" && err !== null && (err as { statusCode?: number }).statusCode === 503) ||
      (err instanceof Error && /disabled/i.test(err.message));
    return NextResponse.json({ error: message }, { status: isFeatureDisabled ? 503 : 400 });
  }
}
