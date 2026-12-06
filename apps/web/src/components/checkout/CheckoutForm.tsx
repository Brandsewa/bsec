"use client";

import { ModalDialog } from "@bs/blocks/native-dialog";
import { useUserInvalidAria } from "@/lib/user-invalid-aria.ts";
import { payWithRazorpay } from "@/lib/razorpay-client.ts";
import type { StripeConfig, StripePaymentApi } from "@/lib/stripe-client.ts";
import { StripePaymentElement } from "./StripePaymentElement.tsx";
import { TurnstileWidget } from "@/components/marketing/TurnstileWidget.tsx";
import { TurnstileBridge } from "./TurnstileBridge.tsx";
import { priceOrder, toPricingDiscounts } from "@bs/domain/pricing";
import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { StorefrontCart, StorefrontCheckoutConsent } from "@bs/domain";
import { phoneProblem, postalCodeProblem, regionsFor } from "@bs/domain/addresses";
import { countryName } from "@bs/contracts/countries";
import { useMarket, useMoney } from "@/components/market/MarketProvider.tsx";

export const INDIAN_STATES_AND_UTS = [
  "Andaman and Nicobar Islands",
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chandigarh",
  "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jammu and Kashmir",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Ladakh",
  "Lakshadweep",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Puducherry",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
];

export interface CheckoutShippingRate {
  method: string;
  title: string;
  description: string;
  estimatedDays: string;
  /** In paise; 0 means free. */
  amount: number;
}

export interface CheckoutPaymentOptions {
  codEnabled: boolean;
  /** Cash-on-delivery handling fee in minor units (0 = none). */
  codFeePaise: number;
  /** False until real online payments exist: the option is then not shown. */
  onlineAvailable: boolean;
  /** What this market offers, in order (ADR-040). When absent the store has only COD and Razorpay, as before markets. */
  methods?: Array<"cod" | "razorpay" | "stripe" | "paypal"> | undefined;
  /** Set when Stripe is offered and the store saved a publishable key: the card fields show inside this page (ADR-048). */
  stripeElements?: StripeConfig | null | undefined;
}

/** The countries the shopper's market sells to. One country: the checkout fixes it and shows no country field. */
export interface CheckoutRegion {
  countries: string[];
  defaultCountry: string;
}

/** Wording the merchant set for the shipping and payment sections (Settings > Checkout and the payment gateway screen). */
export interface CheckoutDisplay {
  shippingTitle: string;
  shippingFreeLabel: string;
  paymentTitle: string;
  /** Keyed by provider: cod, razorpay, stripe, paypal. */
  payment: Record<string, { title: string; subtitle: string; logos: Array<{ url: string; alt: string }> }>;
}

/** Every country the store sells to, across its markets, so the shopper picks the country first and the market follows. */
export interface CheckoutCountryPicker {
  options: Array<{ code: string; marketHandle: string }>;
  currentMarketHandle: string;
}

const DEFAULT_DISPLAY: CheckoutDisplay = { shippingTitle: "Shipping Method", shippingFreeLabel: "Free", paymentTitle: "Payment Method", payment: {} };
const PHONE_PREFIX: Record<string, string> = { IN: "+91", US: "+1", CA: "+1" };

type PaymentChoice = "cod" | "online" | "stripe" | "paypal";

/** One address from the signed-in shopper's address book. */
export interface SavedCheckoutAddress {
  id: string;
  name: string;
  phone: string;
  line1: string;
  line2: string | null;
  landmark: string | null;
  city: string;
  stateCode: string;
  pincode: string;
  type: string;
  isDefault: boolean;
}

/** The address-book entry as the form's fields. The state is matched to the list; null when it is not one of them. */
function addressFields(a: SavedCheckoutAddress) {
  const state = INDIAN_STATES_AND_UTS.find((st) => st.toLowerCase() === a.stateCode.trim().toLowerCase()) ?? null;
  return {
    fullName: a.name,
    phone: a.phone.replace(/\D/g, "").slice(-10),
    addressLine1: [a.line1, a.line2, a.landmark].filter(Boolean).join(", "),
    city: a.city,
    state,
    pincode: a.pincode,
  };
}

import type { StorefrontDigitalCheckout } from "@bs/domain";

export interface CheckoutFormProps {
  /** The signed-in shopper's saved addresses, default first; empty for a guest. */
  savedAddresses?: SavedCheckoutAddress[];
  /** The signed-in shopper's real email (not the placeholder made at sign-in). */
  customerEmail?: string;
  /** True when a customer is signed in: no Login link, no Create an account box. */
  signedIn?: boolean;
  /** Set when the cart holds digital items: prepaid only, signed in, and (digital-only) no address or shipping. */
  digital?: StorefrontDigitalCheckout | undefined;

  cart: StorefrontCart;
  shippingRates: CheckoutShippingRate[];
  paymentOptions: CheckoutPaymentOptions;
  consent: StorefrontCheckoutConsent;
  region?: CheckoutRegion | undefined;
  /** The state the address starts on, for a store that delivers only within its own (ADR-057). */
  homeState?: string | undefined;
  display?: CheckoutDisplay | undefined;
  countryPicker?: CheckoutCountryPicker | undefined;
  paymentMethod?: PaymentChoice;
  onPaymentMethodChange?: (method: PaymentChoice) => void;
  shippingMethod?: string;
  onShippingMethodChange?: (method: string) => void;
  /** Called with the state and country the order ships to, on first render and whenever they change, so shipping options can follow. */
  onShippingStateChange?: (state: string, country: string) => void;
  /** Tax charged on top of the prices, so the button and the payment amount match what is charged. */
  addedTaxPaise?: number;
  /** Public Cloudflare Turnstile key; set only when the platform has both keys, which is when the server asks for a token. */
  turnstileSiteKey?: string | null | undefined;
  /** Set for a store on its own domain: the origin that serves the challenge frame (Cloudflare lists only a few hostnames). */
  turnstileBridgeOrigin?: string | null | undefined;
}

export function CheckoutForm({
  savedAddresses = [],
  customerEmail = "",
  signedIn = false,
  digital,
  cart,
  shippingRates,
  paymentOptions,
  consent,
  region = { countries: ["IN"], defaultCountry: "IN" },
  display = DEFAULT_DISPLAY,
  countryPicker,
  homeState,
  paymentMethod: controlledPaymentMethod,
  onPaymentMethodChange,
  shippingMethod: controlledShippingMethod,
  onShippingMethodChange,
  onShippingStateChange,
  addedTaxPaise = 0,
  turnstileSiteKey = null,
  turnstileBridgeOrigin = null,
}: CheckoutFormProps) {
  const router = useRouter();
  const money = useMoney();
  const { currency } = useMarket();

  // A saved address (the default one, else the first that fits) is chosen up front when the shopper has any.
  const initialSaved = savedAddresses.find((a) => addressFields(a).state) ?? null;
  const initial = initialSaved ? addressFields(initialSaved) : null;
  const [selectedId, setSelectedId] = useState<string | null>(initialSaved?.id ?? null);
  const [addrMode, setAddrMode] = useState<"saved" | "form">(initialSaved ? "saved" : "form");
  const [chooseOpen, setChooseOpen] = useState(false);
  // Stripe's card fields (Payment Element). Once the order is placed its payment is kept here, so a declined card can be retried
  // without placing a second order.
  const stripeApi = useRef<StripePaymentApi | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  useUserInvalidAria(formRef);
  const [pendingStripe, setPendingStripe] = useState<{ clientSecret: string; orderToken: string } | null>(null);

  // Contact
  const [email, setEmail] = useState(customerEmail);
  const [phone, setPhone] = useState(initial?.phone ?? "");

  // A business buyer
  const [isBusiness, setIsBusiness] = useState(false);
  const [createAccount, setCreateAccount] = useState(false);
  const [companyName, setCompanyName] = useState("");
  const [taxId, setTaxId] = useState("");

  const startState = homeState || "Maharashtra";

  // Billing address (also the shipping address unless "Ship to a different address?" is ticked)
  const [fullName, setFullName] = useState(initial?.fullName ?? "");
  const [addressLine1, setAddressLine1] = useState(initial?.addressLine1 ?? "");
  const [city, setCity] = useState(initial?.city ?? "");
  const [country, setCountry] = useState(region.defaultCountry);
  const [state, setState] = useState(initial?.state ?? (region.defaultCountry === "IN" ? startState : ""));
  const [pincode, setPincode] = useState(initial?.pincode ?? "");

  const pickSaved = (a: SavedCheckoutAddress) => {
    const f = addressFields(a);
    setSelectedId(a.id);
    setFullName(f.fullName);
    setAddressLine1(f.addressLine1);
    setCity(f.city);
    if (f.state) setState(f.state);
    setPincode(f.pincode);
    if (f.phone && !phone) setPhone(f.phone);
    setAddrMode("saved");
    setChooseOpen(false);
  };
  const startNewAddress = () => {
    setSelectedId(null);
    setFullName("");
    setAddressLine1("");
    setCity("");
    setPincode("");
    setAddrMode("form");
  };

  // A separate shipping address, with its own contact
  const [shipDifferent, setShipDifferent] = useState(false);
  const [shipName, setShipName] = useState("");
  const [shipEmail, setShipEmail] = useState("");
  const [shipPhone, setShipPhone] = useState("");
  const [shipAddress1, setShipAddress1] = useState("");
  const [shipCity, setShipCity] = useState("");
  const [shipCountry, setShipCountry] = useState(region.defaultCountry);
  const [shipState, setShipState] = useState(region.defaultCountry === "IN" ? startState : "");
  const [shipPincode, setShipPincode] = useState("");
  const changeCountry = (c: string, set: (v: string) => void, setRegion: (v: string) => void) => {
    set(c);
    setRegion(c === "IN" ? startState : "");
  };

  // Method
  const [internalShippingMethod, setInternalShippingMethod] = useState<string>(shippingRates[0]?.method ?? "");
  const shippingMethod = controlledShippingMethod ?? internalShippingMethod;
  const digitalOnly = digital?.digitalOnly === true;
  const hasDigital = digital?.hasDigital === true;
  const allMethods: PaymentChoice[] = paymentOptions.methods
    ? paymentOptions.methods.map((m) => (m === "razorpay" ? "online" : m))
    : [...(paymentOptions.codEnabled ? (["cod"] as const) : []), ...(paymentOptions.onlineAvailable ? (["online"] as const) : [])];
  // Digital items are prepaid only (owner decision 2026-12-06).
  const available = hasDigital ? allMethods.filter((m) => m !== "cod") : allMethods;
  const [internalPaymentMethod, setInternalPaymentMethod] = useState<PaymentChoice>(available[0] ?? "cod");
  const paymentMethod = controlledPaymentMethod ?? internalPaymentMethod;
  const setPaymentMethod = (method: PaymentChoice) => {
    if (controlledPaymentMethod === undefined) setInternalPaymentMethod(method);
    onPaymentMethodChange?.(method);
  };
  const noPaymentMethod = available.length === 0;
  const codFeePaise = paymentMethod === "cod" && available.includes("cod") ? paymentOptions.codFeePaise : 0;
  const [notes, setNotes] = useState("");
  const [notesOpen, setNotesOpen] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [digitalAccepted, setDigitalAccepted] = useState(false);
  const [marketingAccepted, setMarketingAccepted] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Bot check (audit A3-04). A token works once, so the widget is remounted (nonce) after every refused attempt.
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileNonce, setTurnstileNonce] = useState(0);
  const [turnstileFailed, setTurnstileFailed] = useState(false);

  // The price comes from the store's own shipping rates (the same ones the order is charged with).
  const currentShippingPaise = (shippingRates.find((r) => r.method === shippingMethod) ?? shippingRates[0])?.amount ?? 0;
  const orderTotal = priceOrder({ subtotal: cart.subtotal, shipping: currentShippingPaise, codFee: codFeePaise, discounts: toPricingDiscounts(cart.discounts) }).grandTotal + addedTaxPaise;
  const stripeElementsConfig = paymentMethod === "stripe" ? (paymentOptions.stripeElements ?? null) : null;

  /** Confirms the Stripe payment. On success Stripe sends the window to our return route, which settles the order. */
  const confirmStripe = async (clientSecret: string, orderToken: string) => {
    const returnUrl = `${window.location.origin}/api/storefront/checkout/return?provider=stripe&ot=${encodeURIComponent(orderToken)}`;
    const failure = stripeApi.current ? await stripeApi.current.pay(clientSecret, returnUrl) : "The payment form is not ready. Please try again.";
    if (failure) {
      setError(failure);
      setLoading(false);
    }
  };

  /** Gives the held order up (same as closing the Razorpay window): it is cancelled and the cart restored. */
  const abandonStripeOrder = () => {
    if (!pendingStripe) return;
    void fetch("/api/storefront/checkout/abandon", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderToken: pendingStripe.orderToken, reason: "cancelled" }),
    })
      .then((r) => r.json())
      .catch(() => ({}))
      .then((back: { redirectUrl?: string }) => {
        window.dispatchEvent(new Event("cart-updated"));
        window.location.assign(back.redirectUrl ?? "/checkout?payment=cancelled");
      });
  };

  // Shipping options follow the state the order ships to (the separate shipping address when one is used).
  const shippingState = shipDifferent ? shipState : state;
  const shippingCountry = shipDifferent ? shipCountry : country;
  useEffect(() => {
    onShippingStateChange?.(shippingState, shippingCountry);
  }, [shippingState, shippingCountry, onShippingStateChange]);

  const handleShippingChange = (method: string) => {
    if (controlledShippingMethod === undefined) {
      setInternalShippingMethod(method);
    }
    if (onShippingMethodChange) {
      onShippingMethodChange(method);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // The order is already placed and only the card was refused: try the same payment again, do not place another order.
    if (stripeElementsConfig && pendingStripe) {
      setLoading(true);
      const issue = (await stripeApi.current?.validate()) ?? null;
      if (issue) {
        setError(issue);
        setLoading(false);
        return;
      }
      await confirmStripe(pendingStripe.clientSecret, pendingStripe.orderToken);
      return;
    }

    // Phone and postal code are checked for the country being shipped to (India keeps its exact rules).
    const cleanPhone = phone.replace(/\D/g, "");
    const phoneIssue = digitalOnly && !phone.trim() ? null : phoneProblem(country, phone);
    if (phoneIssue) {
      setError(country === "IN" ? "Please enter a valid 10-digit Indian mobile number" : phoneIssue);
      return;
    }

    const cleanPincode = pincode.trim();
    const postalIssue = digitalOnly ? null : postalCodeProblem(country, cleanPincode);
    if (postalIssue) {
      setError(country === "IN" ? "Please enter a valid 6-digit Indian Pincode" : postalIssue);
      return;
    }

    if (hasDigital && !signedIn) {
      setError("Please sign in to buy digital items. Your downloads are kept in your account.");
      return;
    }
    if (digitalOnly) {
      if (!fullName.trim() || !state.trim()) {
        setError("Please enter your name and choose your state or region");
        return;
      }
    } else if (!fullName.trim() || !addressLine1.trim() || !city.trim() || !state.trim()) {
      setError("Please fill in all required shipping address fields");
      return;
    }
    if (digital?.consentText && !digitalAccepted) {
      setError("Please tick the box to confirm your digital items are delivered now and cannot be returned");
      return;
    }

    if (isBusiness) {
      if (!companyName.trim()) {
        setError("Please enter the company name for a business order");
        return;
      }
      // GSTIN is an Indian tax number; elsewhere the buyer's tax number is kept as typed.
      if (country === "IN" && taxId && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(taxId)) {
        setError("The Tax ID (GSTIN) should be 15 characters, like 22AAAAA0000A1Z5");
        return;
      }
    }

    const cleanShipPhone = shipPhone.replace(/\D/g, "");
    if (shipDifferent && !digitalOnly) {
      if (!shipName.trim() || !shipAddress1.trim() || !shipCity.trim() || !shipState.trim()) {
        setError("Please fill in all required shipping address fields");
        return;
      }
      if (postalCodeProblem(shipCountry, shipPincode.trim())) {
        setError(shipCountry === "IN" ? "Please enter a valid 6-digit pincode for the shipping address" : "Please enter a valid postal code for the shipping address");
        return;
      }
      if (phoneProblem(shipCountry, shipPhone)) {
        setError("Please enter a valid contact number for the shipping address");
        return;
      }
    }

    if (consent.termsRequired && !termsAccepted) {
      setError("Please tick the box to agree to the Terms and Conditions before placing your order");
      return;
    }

    // Stripe's fields are checked before the order is placed, so a typo never leaves an unpaid order behind.
    if (stripeElementsConfig) {
      if (!stripeApi.current) {
        setError("The payment form is still loading. Please wait a moment and try again.");
        return;
      }
      const issue = await stripeApi.current.validate();
      if (issue) {
        setError(issue);
        return;
      }
    }

    if (turnstileSiteKey && !turnstileToken) {
      setError(turnstileFailed ? "The security check could not load. Please reload the page or try another browser." : "The security check is still running. Please wait a moment and try again.");
      return;
    }

    setLoading(true);

    try {
      const res = await fetch("/api/storefront/checkout/place-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          phone: cleanPhone,
          fullName: fullName.trim(),
          addressLine1: digitalOnly ? "" : addressLine1.trim(),
          city: digitalOnly ? "" : city.trim(),
          state: state.trim(),
          pincode: digitalOnly ? "" : cleanPincode,
          country,
          shippingMethod,
          paymentMethod,
          notes: notes.trim() || undefined,
          createAccount: !signedIn && createAccount ? true : undefined,
          businessOrder: isBusiness ? { companyName: companyName.trim(), taxId: taxId || undefined } : undefined,
          shipTo: shipDifferent && !digitalOnly
            ? {
                fullName: shipName.trim(),
                email: shipEmail.trim() || undefined,
                phone: cleanShipPhone,
                addressLine1: shipAddress1.trim(),
                city: shipCity.trim(),
                state: shipState.trim(),
                pincode: shipPincode.trim(),
                country: shipCountry,
              }
            : undefined,
          termsConsent: consent.termsRequired ? termsAccepted : undefined,
          digitalConsent: digital?.consentText ? digitalAccepted : undefined,
          marketingConsent: consent.marketing ? marketingAccepted : undefined,
          turnstileToken: turnstileSiteKey ? (turnstileToken ?? undefined) : undefined,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "Failed to place order");
      }

      const data = await res.json();
      if (data.redirectUrl) {
        if (typeof window !== "undefined") {
          window.dispatchEvent(new Event("cart-updated"));
        }
        // Online payment: the order exists and is unpaid; take the payment now. Closing the window or a failed payment
        // lands on the order page, which offers "Pay now" again.
        // Stripe and PayPal: the shopper pays on the provider's own page and comes back to the order page.
        if (data.checkoutUrl) {
          window.location.assign(data.checkoutUrl);
          return;
        }
        // Stripe with a publishable key: the card fields are already on this page; confirm the payment with them. Stripe sends
        // the window on when the shopper has paid.
        if (data.stripe && data.orderToken && stripeElementsConfig) {
          const orderToken = data.orderToken as string;
          setPendingStripe({ clientSecret: (data.stripe as { clientSecret: string }).clientSecret, orderToken });
          await confirmStripe((data.stripe as { clientSecret: string }).clientSecret, orderToken);
          return;
        }
        if (data.razorpay && data.orderToken) {
          const outcome = await payWithRazorpay(data.razorpay, data.orderToken);
          if (outcome.status === "failed" && outcome.unconfirmed) {
            // Money may have moved but we could not confirm it yet: keep the order, its page shows the payment state.
            router.push(`${data.redirectUrl}?payment=failed`);
            return;
          }
          if (outcome.status !== "paid") {
            // Closed or failed: no order is kept. The held order is cancelled, the cart restored and logged as abandoned.
            const back = await fetch("/api/storefront/checkout/abandon", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ orderToken: data.orderToken, reason: outcome.status === "failed" ? "failed" : "cancelled" }),
            }).then((r) => r.json()).catch(() => ({}));
            window.dispatchEvent(new Event("cart-updated"));
            window.location.assign(back.redirectUrl ?? "/checkout?payment=cancelled");
            return;
          }
        }
        router.push(data.redirectUrl);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Error placing order");
      setLoading(false);
      if (turnstileSiteKey) {
        setTurnstileToken(null);
        setTurnstileNonce((n) => n + 1);
      }
    }
  };

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="space-y-4 sm:space-y-5">
      {/* 1. Contact, with an optional business block */}
      <section className={CARD}>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold tracking-tight text-foreground sm:text-lg">Contact Information</h2>
          {!signedIn ? (
            <a href="/account/login" className="text-sm font-semibold text-foreground hover:opacity-70 transition-opacity">
              Login
            </a>
          ) : null}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <TextField id="checkout-fullname" name="name" autoComplete="name" label="Full name *" required value={fullName} onChange={setFullName} />
          </div>
          <TextField id="checkout-email" name="email" autoComplete="email" label="Email address *" type="email" required value={email} onChange={setEmail} />
          <PhoneField id="checkout-phone" section={shipDifferent ? "billing" : "shipping"} label={digitalOnly ? "Phone number (optional)" : "Phone number *"} value={phone} onChange={setPhone} country={country} required={!digitalOnly} />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
            <input type="checkbox" checked={isBusiness} onChange={(e) => setIsBusiness(e.target.checked)} className="h-3.5 w-3.5 rounded border-border/70" />
            Business Order
          </label>
          {!signedIn ? (
            <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
              <input type="checkbox" checked={createAccount} onChange={(e) => setCreateAccount(e.target.checked)} className="h-3.5 w-3.5 rounded border-border/70" />
              Create an account
            </label>
          ) : null}
        </div>
        {isBusiness ? (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2" data-testid="business-fields">
            <TextField id="checkout-company" name="organization" autoComplete="organization" label="Company name *" required value={companyName} onChange={setCompanyName} maxLength={120} />
            <TextField id="checkout-taxid" label="Tax ID (GSTIN), optional" value={taxId} onChange={(v) => setTaxId(v.toUpperCase().replace(/[^0-9A-Z]/g, ""))} maxLength={15} />
          </div>
        ) : null}
      </section>

      {/* 2a. Country first: the market (currency, shipping, payment methods) follows the country */}
      {countryPicker ? (
        <section className={CARD} data-testid="checkout-country">
          <h2 className="mb-2.5 text-base font-semibold tracking-tight text-foreground sm:text-lg">Country</h2>
          <div className="relative">
            <select
              id="checkout-market-country"
              name="country"
              autoComplete={`${shipDifferent ? "billing" : "shipping"} country`}
              value={country}
              onChange={(e) => {
                const next = countryPicker.options.find((o) => o.code === e.target.value);
                if (!next) return;
                if (next.marketHandle === countryPicker.currentMarketHandle) {
                  changeCountry(next.code, setCountry, setState);
                  return;
                }
                // Another market: prices, shipping and payment methods all change, so the server switches market and reloads this page.
                window.location.assign(`/api/storefront/market/select?handle=${encodeURIComponent(next.marketHandle)}&next=${encodeURIComponent(`/checkout?country=${next.code}`)}`);
              }}
              className={`${FIELD_CLASS} appearance-none pr-8`}
            >
              {countryPicker.options.map((o) => (
                <option key={o.code} value={o.code}>
                  {countryName(o.code)}
                </option>
              ))}
            </select>
            <label htmlFor="checkout-market-country" className={LABEL_TOP}>
              Country / region *
            </label>
            <svg aria-hidden className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
            </svg>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Shipping options, prices and payment methods depend on where you are ordering from.</p>
        </section>
      ) : null}

      {/* 2. Billing and shipping address; one form, or two when the order ships elsewhere */}
      <section className={CARD}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h2 className="text-base font-semibold tracking-tight text-foreground sm:text-lg">{digitalOnly ? "Billing details" : shipDifferent ? "Billing Address" : "Billing & Shipping Address"}</h2>
          {digitalOnly ? null : (
            <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
              <input type="checkbox" checked={shipDifferent} onChange={(e) => setShipDifferent(e.target.checked)} className="h-3.5 w-3.5 rounded border-border/70" />
              Ship to a different address?
            </label>
          )}
        </div>
        {!digitalOnly && savedAddresses.length > 0 && addrMode === "saved" ? (
          <div className="space-y-2" data-testid="saved-addresses">
            {savedAddresses.filter((a) => a.id === selectedId).map((a) => (
              <SavedAddressCard key={a.id} a={a} chosen onPick={pickSaved} onEdit={() => setAddrMode("form")} />
            ))}
            <div className="flex flex-wrap justify-end gap-x-4 gap-y-1 text-sm">
              {savedAddresses.length > 1 ? (
                <button type="button" onClick={() => setChooseOpen(true)} className="font-semibold text-foreground hover:opacity-70 transition-opacity">
                  Choose another address
                </button>
              ) : null}
              <button type="button" onClick={startNewAddress} className="font-semibold text-foreground hover:opacity-70 transition-opacity">
                Add a new address
              </button>
              <a href="/account/addresses" className="font-semibold text-foreground hover:opacity-70 transition-opacity">
                Manage addresses
              </a>
            </div>
            {chooseOpen ? (
              // Native modal (Modern Web Guidance `dialog`): Escape, the back gesture and a tap outside close it.
              <ModalDialog
                open
                onClose={() => setChooseOpen(false)}
                labelledBy="checkout-choose-address-title"
                className="bs-skin mx-auto mb-0 mt-auto w-full max-w-lg rounded-t-2xl border-0 bg-background p-0 text-foreground shadow-xl backdrop:bg-black/50 sm:m-auto sm:w-[calc(100%-2rem)] sm:rounded-2xl"
              >
                <div className="flex max-h-[85dvh] flex-col p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h1 id="checkout-choose-address-title" className="text-base font-semibold">Choose an address</h1>
                    <button type="button" onClick={() => setChooseOpen(false)} aria-label="Close" className="rounded-full px-2 py-1 text-lg leading-none hover:bg-muted">
                      ×
                    </button>
                  </div>
                  <div className="space-y-2 overflow-y-auto">
                    {savedAddresses.map((a) => (
                      <SavedAddressCard key={a.id} a={a} chosen={a.id === selectedId} onPick={pickSaved} />
                    ))}
                  </div>
                  <div className="mt-3 flex justify-end gap-4 text-sm">
                    <button type="button" onClick={() => { setChooseOpen(false); startNewAddress(); }} className="font-semibold hover:opacity-70 transition-opacity">
                      Add a new address
                    </button>
                    <a href="/account/addresses" className="font-semibold hover:opacity-70 transition-opacity">
                      Manage addresses
                    </a>
                  </div>
                </div>
              </ModalDialog>
            ) : null}
          </div>
        ) : (
          <>
            {!digitalOnly && savedAddresses.length > 0 ? (
              <button type="button" onClick={() => { const a = savedAddresses.find((x) => x.id === selectedId) ?? savedAddresses.find((x) => addressFields(x).state); if (a) pickSaved(a); }} className="mb-2.5 text-sm font-semibold text-foreground hover:opacity-70 transition-opacity">
                Use a saved address
              </button>
            ) : null}
        <AddressFields
          section={shipDifferent ? "billing" : "shipping"}
          idPrefix="checkout"
          showName={false}
          regionOnly={digitalOnly}
          country={country}
          countries={countryPicker ? [country] : region.countries}
          onCountryChange={(c) => changeCountry(c, setCountry, setState)}
          values={{ fullName, addressLine1, city, state, pincode }}
          onChange={(k, v) => {
            if (k === "fullName") setFullName(v);
            else if (k === "addressLine1") setAddressLine1(v);
            else if (k === "city") setCity(v);
            else if (k === "state") setState(v);
            else setPincode(v);
          }}
        />
          </>
        )}
      </section>

      {shipDifferent && !digitalOnly ? (
        <section data-testid="shipping-address-fields" className={CARD}>
          <h2 className="mb-2.5 text-base font-semibold tracking-tight text-foreground sm:text-lg">Shipping Address</h2>
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <TextField id="checkout-ship-name" name="shipping name" autoComplete="shipping name" label="Full name *" required value={shipName} onChange={setShipName} />
              </div>
              <TextField id="checkout-ship-email" name="shipping email" autoComplete="shipping email" label="Contact email (optional)" type="email" value={shipEmail} onChange={setShipEmail} />
              <PhoneField id="checkout-ship-phone" section="shipping" label="Contact phone *" value={shipPhone} onChange={setShipPhone} required country={shipCountry} />
            </div>
            <AddressFields
              section="shipping"
              idPrefix="checkout-ship"
              showName={false}
              country={shipCountry}
              countries={region.countries}
              onCountryChange={(c) => changeCountry(c, setShipCountry, setShipState)}
              values={{ fullName: shipName, addressLine1: shipAddress1, city: shipCity, state: shipState, pincode: shipPincode }}
              onChange={(k, v) => {
                if (k === "fullName") setShipName(v);
                else if (k === "addressLine1") setShipAddress1(v);
                else if (k === "city") setShipCity(v);
                else if (k === "state") setShipState(v);
                else setShipPincode(v);
              }}
            />
          </div>
        </section>
      ) : null}

      {/* 3. Shipping Method: the store's own options and prices (nothing ships for a digital-only cart) */}
      {digitalOnly ? null : (
      <section className={CARD}>
        <h2 className="mb-3 text-base font-semibold tracking-tight text-foreground sm:text-lg">{display.shippingTitle}</h2>
        <div className="grid grid-cols-1 gap-2">
          {shippingRates.map((rate) => (
            <label
              key={rate.method}
              className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-border px-3.5 py-2.5 transition-colors hover:bg-muted/40 has-[:checked]:border-primary/50 has-[:checked]:bg-primary/5"
            >
              <div className="flex items-center gap-3">
                <input
                  type="radio"
                  name="shippingMethod"
                  value={rate.method}
                  checked={shippingMethod === rate.method}
                  onChange={() => handleShippingChange(rate.method)}
                  className="text-primary focus:ring-primary"
                />
                <div>
                  <p className="text-sm font-semibold text-foreground">{rate.title}</p>
                  <p className="text-xs text-muted-foreground">{rate.description}</p>
                </div>
              </div>
              <span className="text-sm font-bold text-foreground">
                {rate.amount === 0 ? display.shippingFreeLabel : money(rate.amount)}
              </span>
            </label>
          ))}
        </div>
      </section>
      )}

      {/* 4. Payment Method: only what this store can really take */}
      <section className={CARD}>
        <h2 className="mb-3 text-base font-semibold tracking-tight text-foreground sm:text-lg">{display.paymentTitle}</h2>
        <div className="space-y-2">
          {available.includes("cod") && (
            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border px-3.5 py-2.5 transition-colors hover:bg-muted/40 has-[:checked]:border-primary/50 has-[:checked]:bg-primary/5">
              <div className="flex items-center gap-3">
                <input
                  type="radio"
                  name="paymentMethod"
                  value="cod"
                  checked={paymentMethod === "cod"}
                  onChange={() => setPaymentMethod("cod")}
                  className="text-primary focus:ring-primary"
                />
                <div>
                  <p className="text-sm font-semibold text-foreground">{display.payment.cod?.title || "Cash on Delivery (COD)"}</p>
                  <p className="text-xs text-muted-foreground">
                    {display.payment.cod?.subtitle || "Pay with cash or UPI upon delivery"}
                    {paymentOptions.codFeePaise > 0 ? ` (${money(paymentOptions.codFeePaise)} handling fee)` : ""}
                  </p>
                </div>
              </div>
              <PaymentLogos logos={display.payment.cod?.logos} />
            </label>
          )}

          {([
            ["online", "UPI / Card / NetBanking", "Pay securely online"],
            ["stripe", "Credit or debit card", paymentOptions.stripeElements ? "Pay securely with your card or a wallet" : "Pay securely on Stripe's payment page"],
            ["paypal", "PayPal", "Pay with your PayPal account or card"],
          ] as const).map(([value, title, hint]) =>
            available.includes(value) ? (
              <React.Fragment key={value}>
              <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border px-3.5 py-2.5 transition-colors hover:bg-muted/40 has-[:checked]:border-primary/50 has-[:checked]:bg-primary/5">
                <div className="flex items-center gap-3">
                  <input
                    type="radio"
                    name="paymentMethod"
                    value={value}
                    checked={paymentMethod === value}
                    onChange={() => setPaymentMethod(value)}
                    className="text-primary focus:ring-primary"
                  />
                  <div>
                    <p className="text-sm font-semibold text-foreground">{display.payment[value === "online" ? "razorpay" : value]?.title || title}</p>
                    <p className="text-xs text-muted-foreground">{display.payment[value === "online" ? "razorpay" : value]?.subtitle || hint}</p>
                  </div>
                </div>
                <PaymentLogos logos={display.payment[value === "online" ? "razorpay" : value]?.logos} />
              </label>
              {value === "stripe" && stripeElementsConfig ? (
                <div className="rounded-lg border border-border bg-background p-3.5">
                  <StripePaymentElement config={stripeElementsConfig} mode={{ kind: "deferred", amount: orderTotal, currency }} amount={orderTotal} apiRef={stripeApi} />
                </div>
              ) : null}
              </React.Fragment>
            ) : null,
          )}

          {noPaymentMethod && (
            <p className="text-sm text-muted-foreground" role="alert">
              {hasDigital
                ? "Digital items are paid online, and this store has not switched on online payment yet. Please contact the store."
                : "This store is not taking orders online right now. Please contact the store to place your order."}
            </p>
          )}
        </div>
      </section>

      {/* 5. Order instructions, tucked away until asked for */}
      <section>
        <button
          type="button"
          onClick={() => setNotesOpen((o) => !o)}
          aria-expanded={notesOpen}
          aria-controls="checkout-notes-panel"
          className="flex w-full items-center justify-between bs-panel px-3.5 py-2.5 text-left text-sm font-medium text-foreground transition-opacity hover:opacity-90"
        >
          <span>Order Instructions / Delivery Notes (Optional)</span>
          <svg aria-hidden className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${notesOpen ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
          </svg>
        </button>
        <div id="checkout-notes-panel" className={notesOpen ? "mt-2" : "hidden"}>
          <label htmlFor="checkout-notes" className="sr-only">
            Order instructions and delivery notes
          </label>
          <textarea
            id="checkout-notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Special notes for delivery agent, gate code, landmarks, etc."
            className={INPUT_CLASS}
          />
        </div>
      </section>

      {hasDigital ? (
        <section className={CARD} data-testid="digital-notice">
          <h2 className="mb-1.5 text-base font-semibold tracking-tight text-foreground sm:text-lg">{digitalOnly ? "Digital delivery" : "Digital items in your order"}</h2>
          <p className="text-sm text-muted-foreground">
            {digitalOnly ? "Your files are available in your account right after payment, and we email you a link. " : "Your digital items are available in your account right after payment; the rest of your order ships. "}
            Digital items are paid online only.
          </p>
          {signedIn ? null : (
            <p className="mt-2 text-sm text-foreground" role="status">
              Please <a href="/account/login?next=/checkout" className="font-semibold underline">sign in or create an account</a> to continue. Your downloads are kept there.
            </p>
          )}
          {digital?.consentText ? (
            <label className="mt-3 flex items-start gap-3 text-sm text-foreground">
              <input type="checkbox" checked={digitalAccepted} onChange={(e) => setDigitalAccepted(e.target.checked)} required className="mt-0.5 h-4 w-4 rounded border-border/70" />
              <span>{digital.consentText}</span>
            </label>
          ) : null}
        </section>
      ) : null}

      {/* 6. Consent: one terms box that also covers order emails, plus the optional marketing box */}
      <section className="space-y-3">
        {consent.termsRequired ? (
          <label className="flex items-start gap-3 text-sm text-foreground">
            <input
              type="checkbox"
              checked={termsAccepted}
              onChange={(e) => setTermsAccepted(e.target.checked)}
              required
              className="mt-0.5 h-4 w-4 rounded border-border/70"
            />
            <span>
              I agree to the{" "}
              <a href="/policies/terms" target="_blank" rel="noopener noreferrer" className="underline font-medium">
                Terms and Conditions
              </a>{" "}
              and allow this store to email me about my order: confirmation, shipping and delivery updates, and a reminder if I leave items in my cart.
            </span>
          </label>
        ) : (
          <p className="text-xs text-muted-foreground">
            We will email you about your order: confirmation, shipping and delivery updates, and a reminder if you leave items in your cart.
          </p>
        )}
        {consent.marketing && (
          <label className="flex items-start gap-3 text-sm text-foreground">
            <input
              type="checkbox"
              checked={marketingAccepted}
              onChange={(e) => setMarketingAccepted(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-border/70"
            />
            <span>{consent.marketing.label}</span>
          </label>
        )}
      </section>

      {error && (
        <div className="rounded-lg bg-destructive/10 p-4 text-sm text-destructive font-medium">
          {error}
          {pendingStripe ? (
            <button type="button" onClick={abandonStripeOrder} className="mt-2 block text-sm font-medium underline">
              Cancel this order and start over
            </button>
          ) : null}
        </div>
      )}

      {turnstileSiteKey ? (
        <div>
          {turnstileBridgeOrigin ? (
            <TurnstileBridge
              key={turnstileNonce}
              origin={turnstileBridgeOrigin}
              onToken={(token) => {
                setTurnstileToken(token);
                if (token) setTurnstileFailed(false);
              }}
              onFailure={() => setTurnstileFailed(true)}
            />
          ) : (
            <TurnstileWidget
              key={turnstileNonce}
              siteKey={turnstileSiteKey}
              appearance="interaction-only"
              onToken={(token) => {
                setTurnstileToken(token);
                if (token) setTurnstileFailed(false);
              }}
              onFailure={() => setTurnstileFailed(true)}
            />
          )}
          {turnstileFailed ? (
            <p role="alert" className="mt-2 text-sm text-foreground">
              The security check could not load, so the order cannot be placed yet.{" "}
              <button
                type="button"
                className="underline"
                onClick={() => {
                  setTurnstileFailed(false);
                  setTurnstileNonce((n) => n + 1);
                }}
              >
                Try again
              </button>
            </p>
          ) : null}
        </div>
      ) : null}

      <button
        type="submit"
        disabled={loading || noPaymentMethod || (Boolean(turnstileSiteKey) && !turnstileToken)}
        className="w-full rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50 transition-opacity"
      >
        {loading ? "Processing Order..." : turnstileSiteKey && !turnstileToken && !turnstileFailed ? "Checking security..." : `${pendingStripe ? "Try payment again" : "Place Order"} (${money(orderTotal)})`}
      </button>
    </form>
  );
}

// Each step of the checkout is a grey panel (the same one as the order summary), with white fields that stand out on it.
const CARD = "bs-panel p-4 sm:p-6";


const INPUT_CLASS =
  "bs-field w-full rounded-lg border px-3 py-2 text-sm text-foreground transition-colors placeholder:text-muted-foreground/70 hover:border-border focus:border-primary/60 focus:outline-none focus:ring-2 focus:ring-primary/15";

// A field whose name sits inside it: the name reads as the placeholder, then shrinks to the top edge once there is text or focus.
const FIELD_CLASS =
  "bs-field peer h-12 w-full rounded-lg border px-3 pb-1 pt-5 text-sm text-foreground placeholder-transparent transition-colors hover:border-border focus:border-primary/60 focus:outline-none focus:ring-2 focus:ring-primary/15";
const FLOAT_LABEL =
  "pointer-events-none absolute left-3 top-3 origin-left text-sm text-muted-foreground transition-all peer-focus:top-1.5 peer-focus:text-[11px] peer-[:not(:placeholder-shown)]:top-1.5 peer-[:not(:placeholder-shown)]:text-[11px]";
// Same, for fields that always show a value (the state list, the phone number with its +91): the name stays small at the top.
const LABEL_TOP = "pointer-events-none absolute left-3 top-1.5 text-[11px] text-muted-foreground";

function TextField({
  id,
  label,
  value,
  onChange,
  type = "text",
  required = false,
  maxLength,
  autoComplete,
  name,
  inputMode,
  pattern,
  error,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  required?: boolean;
  placeholder?: string;
  maxLength?: number;
  /** Autofill token (Modern Web Guidance `autofill-address-form`), so the browser and password managers can fill the field. */
  autoComplete?: string;
  name?: string;
  inputMode?: "text" | "numeric";
  /** Pattern the value must match (shown to the shopper through `error`). */
  pattern?: string | undefined;
  /** Shown under the field once it is invalid after interaction; a default is built from the label. */
  error?: string | undefined;
}) {
  const message = error ?? (type === "email" ? "Enter an email address, like name@example.com." : `Enter your ${label.replace(/\s*\*$/, "").replace(/,? optional$/i, "").toLowerCase()}.`);
  return (
    <div className="relative">
      <input id={id} name={name} type={type} autoComplete={autoComplete} inputMode={inputMode} pattern={pattern} data-error={`${id}-error`} required={required} maxLength={maxLength} value={value} onChange={(e) => onChange(e.target.value)} placeholder=" " className={FIELD_CLASS} />
      <label htmlFor={id} className={FLOAT_LABEL}>
        {label}
      </label>
      <p id={`${id}-error`} className="bs-field-error">
        <span aria-hidden="true">⚠ </span>
        {message}
      </p>
    </div>
  );
}

function PhoneField({ id, label, value, onChange, required = true, country = "IN", section }: { id: string; label: string; value: string; onChange: (v: string) => void; required?: boolean; country?: string; section?: AutofillSection }) {
  const prefix = PHONE_PREFIX[country];
  // The country code is shown beside the field, so the shopper types the national number only.
  const token = `${section ? `${section} ` : ""}${prefix ? "tel-national" : "tel"}`;
  return (
    <div className="relative">
      {prefix ? <span className="pointer-events-none absolute bottom-[0.55rem] left-3 text-sm font-medium text-muted-foreground">{prefix}</span> : null}
      <input id={id} name={token} type="tel" autoComplete={token} required={required} minLength={country === "IN" ? 10 : 6} maxLength={country === "IN" ? 10 : 15} data-error={`${id}-error`} value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))} placeholder=" " className={`${FIELD_CLASS} ${prefix ? (prefix.length > 2 ? "pl-11" : "pl-9") : ""}`} />
      <label htmlFor={id} className={LABEL_TOP}>
        {label}
      </label>
      <p id={`${id}-error`} className="bs-field-error">
        <span aria-hidden="true">⚠ </span>
        {country === "IN" ? "Enter your 10-digit mobile number." : "Enter your phone number."}
      </p>
    </div>
  );
}

/** Small card and wallet images the merchant uploaded, on the right of a payment option. */
function PaymentLogos({ logos }: { logos?: Array<{ url: string; alt: string }> | undefined }) {
  if (!logos || logos.length === 0) return null;
  return (
    <span className="ml-3 flex shrink-0 flex-wrap items-center justify-end gap-1.5" data-testid="payment-logos">
      {logos.map((l) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={l.url} src={l.url} alt={l.alt} loading="lazy" className="h-5 w-auto max-w-[3.25rem] object-contain" />
      ))}
    </span>
  );
}

type AddressKey = "fullName" | "addressLine1" | "city" | "state" | "pincode";
/** Autofill section: a separate shipping address is filled from a different saved address than the billing one. */
type AutofillSection = "shipping" | "billing";

/** Name, street, city, state and postal code: used once for the billing and shipping address, and again for a separate shipping address. */
function AddressFields({
  idPrefix,
  values,
  onChange,
  showName = true,
  country = "IN",
  countries = ["IN"],
  onCountryChange,
  section,
  regionOnly = false,
}: {
  /** Digital-only cart: only country and state are asked (the state decides the tax). */
  regionOnly?: boolean;
  section: AutofillSection;
  idPrefix: string;
  values: Record<AddressKey, string>;
  onChange: (key: AddressKey, value: string) => void;
  showName?: boolean;
  country?: string;
  countries?: string[];
  onCountryChange?: (country: string) => void;
}) {
  const regions = regionsFor(country);
  const indian = country === "IN";
  const postalLabel = indian ? "Pincode *" : country === "US" ? "ZIP code *" : country === "CA" ? "Postal code *" : "Postal code *";
  const regionLabel = country === "CA" ? "Province *" : indian || country === "US" ? "State *" : "State / region *";
  const ac = (token: string) => ({ name: `${section} ${token}`, autoComplete: `${section} ${token}` });
  return (
    <div className="space-y-3">
      {countries.length > 1 ? (
        <div className="relative">
          <select id={`${idPrefix}-country`} {...ac("country")} value={country} onChange={(e) => onCountryChange?.(e.target.value)} className={`${FIELD_CLASS} appearance-none pr-8`}>
            {countries.map((c) => (
              <option key={c} value={c}>
                {countryName(c)}
              </option>
            ))}
          </select>
          <label htmlFor={`${idPrefix}-country`} className={LABEL_TOP}>
            Country *
          </label>
        </div>
      ) : null}
      {showName ? <TextField id={`${idPrefix}-fullname`} {...ac("name")} label="Full name *" required value={values.fullName} onChange={(v) => onChange("fullName", v)} /> : null}
      {regionOnly ? null : <TextField id={`${idPrefix}-address1`} {...ac("address-line1")} label={indian ? "Address (flat, building, street) *" : "Address (street, apartment) *"} required value={values.addressLine1} onChange={(v) => onChange("addressLine1", v)} />}
      <div className={`grid grid-cols-1 gap-3 ${regionOnly ? "" : "sm:grid-cols-3"}`}>
        {regionOnly ? null : <TextField id={`${idPrefix}-city`} {...ac("address-level2")} label="City *" required value={values.city} onChange={(v) => onChange("city", v)} />}
        {indian || regions.length > 0 ? (
          <div className="relative">
            <select id={`${idPrefix}-state`} {...ac("address-level1")} value={values.state} required onChange={(e) => onChange("state", e.target.value)} className={`${FIELD_CLASS} appearance-none pr-8`}>
              {regions.length > 0 ? <option value="">Select</option> : null}
              {(indian ? INDIAN_STATES_AND_UTS.map((st) => ({ code: st, name: st })) : regions).map((st) => (
                <option key={st.code} value={st.code}>
                  {st.name}
                </option>
              ))}
            </select>
            <label htmlFor={`${idPrefix}-state`} className={LABEL_TOP}>
              {regionLabel}
            </label>
            <svg aria-hidden className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
            </svg>
          </div>
        ) : (
          <TextField id={`${idPrefix}-state`} {...ac("address-level1")} label={regionLabel} required value={values.state} onChange={(v) => onChange("state", v)} />
        )}
        {regionOnly ? null : <TextField
          id={`${idPrefix}-pincode`}
          {...ac("postal-code")}
          inputMode={indian ? "numeric" : "text"}
          label={postalLabel}
          required
          maxLength={indian ? 6 : 10}
          pattern={indian ? "[1-9][0-9]{5}" : undefined}
          error={indian ? "Enter a 6-digit pincode." : undefined}
          value={values.pincode}
          onChange={(v) => onChange("pincode", indian ? v.replace(/\D/g, "") : v.toUpperCase())}
        />}
      </div>
    </div>
  );
}

function SavedAddressCard({ a, chosen, onPick, onEdit }: { a: SavedCheckoutAddress; chosen: boolean; onPick: (a: SavedCheckoutAddress) => void; onEdit?: () => void }) {
  const usable = addressFields(a).state !== null;
  return (
    <div className={`flex items-start gap-3 rounded-xl p-3.5 text-sm ${chosen ? "bg-muted ring-1 ring-primary/40" : "bg-muted/50"}`}>
      <input type="radio" name="saved-address" checked={chosen} disabled={!usable} onChange={() => onPick(a)} aria-label={`Deliver to ${a.name}, ${a.line1}`} className="mt-1 h-4 w-4" />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-foreground">
          {a.name} <span className="ml-1 rounded-full bg-background px-2 py-0.5 text-[11px] font-normal capitalize text-muted-foreground">{a.type}</span>
          {a.isDefault ? <span className="ml-1 text-[11px] font-normal text-muted-foreground">Default</span> : null}
        </p>
        <p className="text-muted-foreground">
          {[a.line1, a.line2, a.landmark].filter(Boolean).join(", ")}, {a.city}, {a.stateCode} {a.pincode}
        </p>
        <p className="text-muted-foreground">+91 {a.phone.replace(/\D/g, "").slice(-10)}</p>
        {!usable ? <p className="text-xs text-destructive">Choose the state again to use this address.</p> : null}
      </div>
      {onEdit ? (
        <button type="button" onClick={onEdit} className="shrink-0 text-xs font-semibold text-foreground hover:opacity-70 transition-opacity">
          Edit
        </button>
      ) : null}
    </div>
  );
}
