"use client";

import React, { useCallback, useId, useState } from "react";
import { useRouter } from "next/navigation";
import type { StorefrontCart, StorefrontCheckoutConsent } from "@bs/domain";
import { priceOrder, toPricingDiscounts, estimateCheckoutTax, canDeliverTo, deliveryRefusal, type CheckoutTax } from "@bs/domain/pricing";
import { CheckoutForm, type CheckoutCountryPicker, type CheckoutDisplay, type CheckoutRegion, type CheckoutShippingRate, type CheckoutPaymentOptions, type SavedCheckoutAddress } from "./CheckoutForm.tsx";
import type { StorefrontDigitalCheckout } from "@bs/domain";
import { useMoney } from "@/components/market/MarketProvider.tsx";
import { OrderSummary } from "./OrderSummary.tsx";

export interface CheckoutContainerProps {
  cart: StorefrontCart;
  /** How this cart is taxed; omitted means no tax line. */
  tax?: CheckoutTax | undefined;
  /** The store's own shipping options for this cart, priced on the server. */
  shippingRates: CheckoutShippingRate[];
  /** Which payment methods this store offers. */
  paymentOptions: CheckoutPaymentOptions;
  /** Which consent boxes the store shows above the Place Order button. */
  consent: StorefrontCheckoutConsent;
  /** The signed-in shopper's address book and email; empty for a guest. */
  savedAddresses?: SavedCheckoutAddress[];
  customerEmail?: string;
  signedIn?: boolean;
  /** Set when the cart holds digital items (ADR-060). */
  digital?: StorefrontDigitalCheckout | undefined;
  /** The countries this market ships to (ADR-040); omitted for India-only stores. */
  region?: CheckoutRegion | undefined;
  display?: CheckoutDisplay | undefined;
  countryPicker?: CheckoutCountryPicker | undefined;
  /** Public Turnstile key when the bot check is on for checkout, else null. */
  turnstileSiteKey?: string | null | undefined;
  /** Set for a store on its own domain (see CheckoutForm). */
  turnstileBridgeOrigin?: string | null | undefined;
}

export function CheckoutContainer({ cart, tax = { kind: "none" }, shippingRates: initialRates, paymentOptions, consent, savedAddresses, customerEmail, signedIn, digital, region, display, countryPicker, turnstileSiteKey, turnstileBridgeOrigin }: CheckoutContainerProps) {
  const router = useRouter();
  const money = useMoney();
  const summaryId = useId();
  // The store's shipping options can depend on where the order ships (zones by state), so they refresh when the shopper
  // picks a state. The server prices the order again when it is placed, so this only keeps what is shown accurate.
  const [shippingRates, setShippingRates] = useState<CheckoutShippingRate[]>(initialRates);
  const [shippingMethod, setShippingMethod] = useState<string>(initialRates[0]?.method ?? "");
  // Where the order ships decides which of the market's tax rows apply.
  const [destination, setDestination] = useState({ state: "", country: region?.defaultCountry ?? "IN" });
  const refreshRates = useCallback(async (state: string, country: string) => {
    setDestination({ state, country });
    if (!state || digital?.digitalOnly) return;
    try {
      const res = await fetch("/api/storefront/checkout/shipping-rates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state, country }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { rates?: Array<{ id: string; title: string; description: string; amount: number; estimatedDays: string }> };
      if (!data.rates || data.rates.length === 0) return;
      const next: CheckoutShippingRate[] = data.rates.map((r) => ({ method: r.id, title: r.title, description: r.description, estimatedDays: r.estimatedDays, amount: r.amount }));
      setShippingRates(next);
      setShippingMethod((current) => (next.some((r) => r.method === current) ? current : (next[0]?.method ?? "")));
    } catch {
      // Keep the options already shown; placing the order re-checks them on the server.
    }
  }, [digital?.digitalOnly]);
  const [summaryOpen, setSummaryOpen] = useState(false);

  // Digital items are prepaid only (owner decision 2026-12-06): COD is never offered when the cart holds one.
  const noCod = Boolean(digital?.hasDigital);
  const onlineMethods = paymentOptions.methods?.filter((m) => !(noCod && m === "cod"));
  const firstMethod = onlineMethods ? (onlineMethods[0] === "razorpay" ? "online" : onlineMethods[0]) : paymentOptions.codEnabled && !noCod ? "cod" : "online";
  const [paymentMethod, setPaymentMethod] = useState<"cod" | "online" | "stripe" | "paypal">(firstMethod ?? "cod");
  const codOffered = !noCod && (paymentOptions.methods ? paymentOptions.methods.includes("cod") : paymentOptions.codEnabled);
  const codFeePaise = paymentMethod === "cod" && codOffered ? paymentOptions.codFeePaise : 0;

  const shippingPaise = shippingRates.find((r) => r.method === shippingMethod)?.amount ?? shippingRates[0]?.amount ?? 0;
  const pricing = priceOrder({
    subtotal: cart.subtotal,
    shipping: shippingPaise,
    codFee: codFeePaise,
    discounts: toPricingDiscounts(cart.discounts),
  });
  const taxEstimate = estimateCheckoutTax(tax, { shipping: pricing.shippingTotal, codFee: codFeePaise, country: destination.country, region: destination.state });
  const total = pricing.grandTotal + taxEstimate.added;
  const totalLabel = money(total);
  // Said as soon as a state outside the seller's is chosen; placing the order enforces it on the server.
  const onlyState = tax.kind === "none" ? tax.onlyState : undefined;
  const refusal = onlyState !== undefined && destination.state && !canDeliverTo(onlyState, destination.country, destination.state) ? deliveryRefusal(onlyState) : null;

  return (
    <div className="grid grid-cols-1 items-start gap-4 sm:gap-6 lg:grid-cols-12 lg:gap-10">
      {/* Order review: first and collapsed on phones, the grey panel beside the form on desktop. One instance, so its fields exist once. */}
      <div className="lg:order-2 lg:col-span-5 lg:sticky lg:top-24">
        <button
          type="button"
          onClick={() => setSummaryOpen((o) => !o)}
          aria-expanded={summaryOpen}
          aria-controls={summaryId}
          className="flex w-full items-center justify-between bs-panel px-4 py-3.5 text-left lg:hidden"
        >
          <span className="flex items-center gap-2 text-sm font-medium text-foreground">
            <svg aria-hidden className="h-4 w-4 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <circle cx="8" cy="21" r="1" />
              <circle cx="19" cy="21" r="1" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
            </svg>
            {summaryOpen ? "Hide order summary" : "Show order summary"}
            <svg aria-hidden className={`h-4 w-4 transition-transform ${summaryOpen ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
            </svg>
          </span>
          <span className="text-base font-bold text-foreground">{totalLabel}</span>
        </button>
        <div id={summaryId} className={`${summaryOpen ? "mt-3 block" : "hidden"} lg:mt-0 lg:block`}>
          <OrderSummary cart={cart} tax={taxEstimate} shippingPaise={shippingPaise} codFeePaise={codFeePaise} onCartChange={() => router.refresh()} />
        </div>
      </div>

      {/* Checkout input forms (Customer info, address, shipping, payment) */}
      <div className="lg:order-1 lg:col-span-7">
        <div role="alert">{refusal ? <p className="bs-panel mb-4 px-4 py-3 text-sm font-medium text-foreground">{refusal}</p> : null}</div>
        <CheckoutForm
          homeState={onlyState}
          cart={cart}
          addedTaxPaise={taxEstimate.added}
          shippingRates={shippingRates}
          paymentOptions={paymentOptions}
          consent={consent}
          savedAddresses={savedAddresses ?? []}
          customerEmail={customerEmail ?? ""}
          signedIn={signedIn ?? false}
          digital={digital}
          region={region}
          display={display}
          countryPicker={countryPicker}
          turnstileSiteKey={turnstileSiteKey}
          turnstileBridgeOrigin={turnstileBridgeOrigin}
          paymentMethod={paymentMethod}
          onPaymentMethodChange={setPaymentMethod}
          shippingMethod={shippingMethod}
          onShippingMethodChange={setShippingMethod}
          onShippingStateChange={refreshRates}
        />
      </div>
    </div>
  );
}
