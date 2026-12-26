"use client";

import { useShopCountry } from "@/lib/shop-country.ts";
import React, { useId, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AddressDialog, type Address, type SavedAddress } from "./PurchaseOrderDialog.tsx";
import { b2bPost, buttonClass, cardClass, inr, minOrderNotice, quietButtonClass, smallButtonClass } from "./shared.ts";

export interface TradeCartLine {
  id: string;
  variantId: string;
  name: string;
  title: string;
  variant: string | null;
  slug: string;
  image: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  problem: string | null;
  scheme: string | null;
}

export interface DigitalCartLine {
  id: string;
  name: string;
  slug: string;
  quantity: number;
  lineTotal: number;
}

export interface TradeBusiness {
  companyName: string;
  companyId: string | null;
  gstin: string | null;
  buyerName: string;
  email: string;
  phone: string;
}

// The retail checkout's own white card with its hairline border.
const PANEL = "bs-panel p-4 sm:p-6";
const HEADING = "text-base font-semibold tracking-tight text-foreground sm:text-lg";
const FIELD = "bs-field w-full rounded-md border px-3 py-2 text-sm text-foreground";
const STEP = "flex size-7 items-center justify-center text-sm text-foreground disabled:text-muted-foreground disabled:opacity-40";

/** Digital products are not trade goods: they are paid for at normal checkout, at the store's price. */
function DigitalSection({ digital, alone, busy, onRemove }: { digital: DigitalCartLine[]; alone: boolean; busy: boolean; onRemove: (id: string) => void }) {
  if (digital.length === 0) return null;
  return (
    <section className={`${cardClass} space-y-3`} aria-labelledby="digital-products">
      <h2 id="digital-products" className="text-base font-semibold">Digital products</h2>
      <ul className="space-y-1 text-sm">
        {digital.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center justify-between gap-3">
            <Link href={`/products/${d.slug}`} className="min-w-0 flex-1 underline-offset-2 hover:underline">{d.quantity} × {d.name}</Link>
            <span className="font-semibold tabular-nums">{inr(d.lineTotal)}</span>
            <button type="button" className="underline" disabled={busy} onClick={() => onRemove(d.id)}>Remove</button>
          </li>
        ))}
      </ul>
      {alone ? (
        <Link href="/checkout" className={`${buttonClass} inline-block`}>Checkout</Link>
      ) : (
        <p className="text-sm text-[var(--muted-foreground)]">These are paid at normal checkout. Send your purchase order first; they stay in your cart.</p>
      )}
    </section>
  );
}

function AddressLines({ address }: { address: Address }) {
  return (
    <address className="text-sm break-words text-foreground not-italic">
      {address.companyName ? <span className="block font-medium">{address.companyName}</span> : null}
      <span className="block font-medium">{address.fullName}</span>
      <span className="block">{[address.addressLine1, address.addressLine2].filter(Boolean).join(", ")}</span>
      <span className="block">{[address.city, address.state, address.pincode].filter(Boolean).join(", ")}</span>
      <span className="block">{address.phone}</span>
    </address>
  );
}

const sameAddress = (a: Address, b: Address) =>
  (["fullName", "addressLine1", "addressLine2", "city", "state", "pincode"] as const).every((k) => (a[k] ?? "").trim().toLowerCase() === (b[k] ?? "").trim().toLowerCase());

/** A trade buyer's cart, laid out like checkout: who is buying and where it goes on the left, the order on the right. */
export function TradeCartView({ lines, digital, subtotal, business, billTo, companyAddress, saved, minOrderValue }: { minOrderValue: number; lines: TradeCartLine[]; digital: DigitalCartLine[]; subtotal: number; business: TradeBusiness; billTo: Address | null; companyAddress: Address | null; saved: SavedAddress[] }) {
  const router = useRouter();
  const base = useId();
  const shopCountry = useShopCountry();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [another, setAnother] = useState<Address | null>(null);
  const [addressing, setAddressing] = useState(false);
  const [poNumber, setPoNumber] = useState("");
  const [note, setNote] = useState("");
  // The buyer's own default address first; the company's when they have saved none.
  const usual = saved.find((a) => a.isDefault)?.address ?? companyAddress;
  const billing = billTo?.addressLine1 ? billTo : null;
  // Ticked from the start only when the usual delivery address is not the billing one.
  const [shipDifferent, setShipDifferent] = useState(() => Boolean(billing && usual?.addressLine1 && !sameAddress(billing, usual)));
  const [summaryOpen, setSummaryOpen] = useState(false);
  const delivery = another ?? usual;
  // With no billing address on record there is nothing to share, so the delivery address is chosen directly.
  const shipTo = billing && !shipDifferent ? billing : delivery;
  const short = minOrderNotice(subtotal, minOrderValue);

  async function change(itemId: string, quantity: number) {
    setBusy("cart");
    setError("");
    try {
      const res = await fetch("/api/storefront/cart/items", {
        method: quantity > 0 ? "PATCH" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(quantity > 0 ? { itemId, quantity } : { itemId }),
      });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Could not update the cart");
      window.dispatchEvent(new Event("cart-updated"));
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the cart");
    } finally {
      setBusy("");
    }
  }

  async function send(action: "submit" | "draft") {
    const bad = lines.find((l) => l.problem);
    if (bad) return setError(`${bad.name}: ${bad.problem}`);
    if (action === "submit" && short) return setError(short);
    if (action === "submit" && !shipTo?.addressLine1) return setError("Add a delivery address.");
    setBusy(action);
    setError("");
    try {
      const { id } = await b2bPost<{ id: string }>({
        action,
        fromCart: true,
        lines: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })),
        ...(poNumber.trim() ? { poNumber } : {}),
        ...(note.trim() ? { note } : {}),
        ...(shipTo?.addressLine1 ? { shippingAddress: { ...shipTo, country: shipTo.country ?? shopCountry } } : {}),
      });
      window.dispatchEvent(new Event("cart-updated"));
      router.push(`/account/trade/orders/${id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setBusy("");
    }
  }

  if (lines.length === 0 && digital.length > 0) {
    return (
      <div className="bs-site-w mx-auto space-y-4 px-4 py-8">
        <h1 className="text-2xl font-semibold">Your cart</h1>
        <DigitalSection digital={digital} alone busy={busy !== ""} onRemove={(id) => void change(id, 0)} />
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      </div>
    );
  }

  if (lines.length === 0) {
    return (
      <div className="bs-site-w mx-auto px-4 py-10 text-center">
        <h1 className="text-2xl font-semibold">Your cart is empty</h1>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">Add products at your trade prices, then send them as a purchase order.</p>
        <Link href="/products/all" className={`${buttonClass} mt-4 inline-block`}>Browse products</Link>
      </div>
    );
  }

  const fact = (label: string, value: string | null, missing?: string) =>
    value || missing ? (
      <div>
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className={`text-sm break-words ${value ? "text-foreground" : "text-muted-foreground"}`}>{value || missing}</dd>
      </div>
    ) : null;

  const addressPicker = (
    <>
      {delivery?.addressLine1 ? <AddressLines address={delivery} /> : <p className="text-sm text-muted-foreground">No delivery address saved. Add one.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={smallButtonClass} onClick={() => setAddressing(true)}>{delivery?.addressLine1 ? "Use another address" : "Add an address"}</button>
        {another && usual ? <button type="button" className={smallButtonClass} onClick={() => setAnother(null)}>Back to the default address</button> : null}
      </div>
    </>
  );

  return (
    <div className="mx-auto max-w-7xl px-3 py-4 sm:px-6 sm:py-8 lg:px-8">
      <h1 className="mb-4 text-center text-xl font-extrabold tracking-tight text-foreground sm:mb-6 sm:text-3xl">Purchase order</h1>
      <div className="grid grid-cols-1 items-start gap-4 sm:gap-6 lg:grid-cols-2 lg:gap-8">
        {/* The order: first and collapsed on a phone, as on checkout; on the right on a wide screen. */}
        <div className="min-w-0 lg:sticky lg:top-24 lg:order-2">
          <button
            type="button"
            onClick={() => setSummaryOpen((o) => !o)}
            aria-expanded={summaryOpen}
            aria-controls={`${base}-panel`}
            className={`${PANEL} flex w-full items-center justify-between !py-3.5 text-left lg:hidden`}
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
            <span className="text-base font-bold text-foreground tabular-nums">{inr(subtotal)}</span>
          </button>
          <section id={`${base}-panel`} className={`${PANEL} ${summaryOpen ? "mt-3 block" : "hidden"} lg:mt-0 lg:block`} aria-labelledby={`${base}-summary`}>
            <h2 id={`${base}-summary`} className={`${HEADING} mb-3`}>Order summary</h2>
            <ul className="max-h-96 divide-y divide-border/40 overflow-x-hidden overflow-y-auto">
              {lines.map((l) => (
                <li key={l.id} className="flex gap-3 py-3 first:pt-0">
                  {l.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={l.image} alt="" loading="lazy" width={48} height={48} className="size-12 shrink-0 rounded-lg object-cover" />
                  ) : (
                    <span aria-hidden className="size-12 shrink-0 rounded-lg bg-muted" />
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    {/* Name, quantity and remove on one row; details and the line total on the next. */}
                    <div className="flex items-center gap-2">
                      <Link href={`/products/${l.slug}`} className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground underline-offset-2 hover:underline" title={l.name}>{l.title}</Link>
                      <div className="flex shrink-0 items-center rounded-md border border-[var(--border)] bg-white">
                        <button type="button" className={STEP} disabled={busy !== "" || l.quantity <= 1} onClick={() => void change(l.id, l.quantity - 1)} aria-label={`One less ${l.name}`}>−</button>
                        <input
                          key={l.quantity}
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          defaultValue={l.quantity}
                          aria-label={`Quantity of ${l.name}`}
                          disabled={busy !== ""}
                          onBlur={(e) => {
                            const next = Number(e.target.value);
                            if (Number.isInteger(next) && next > 0) {
                              if (next !== l.quantity) void change(l.id, next);
                            } else e.target.value = String(l.quantity);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur();
                          }}
                          className="h-7 w-8 border-0 bg-transparent p-0 text-center text-sm text-foreground tabular-nums"
                        />
                        <button type="button" className={STEP} disabled={busy !== ""} onClick={() => void change(l.id, l.quantity + 1)} aria-label={`One more ${l.name}`}>+</button>
                      </div>
                      <button type="button" className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground disabled:opacity-40" disabled={busy !== ""} onClick={() => void change(l.id, 0)} aria-label={`Remove ${l.name}`} title="Remove">
                        <svg aria-hidden viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                          <path d="M6 6l12 12M18 6L6 18" />
                        </svg>
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <p className="min-w-0 truncate text-xs text-muted-foreground">{[l.variant, `${inr(l.unitPrice)} each`, l.scheme].filter(Boolean).join(" · ")}</p>
                      <span className="shrink-0 text-sm font-medium text-foreground tabular-nums">{inr(l.lineTotal)}</span>
                    </div>
                    {l.problem ? <p className="text-xs text-destructive" role="alert">{l.problem}</p> : null}
                  </div>
                </li>
              ))}
            </ul>
            <dl className="space-y-1.5 border-t border-border/40 pt-3 text-sm">
              <div className="flex justify-between text-muted-foreground">
                <dt>Subtotal</dt>
                <dd className="font-semibold text-foreground tabular-nums">{inr(subtotal)}</dd>
              </div>
              <div className="flex justify-between gap-3 text-muted-foreground">
                <dt>Shipping, charges and tax</dt>
                <dd className="text-right">Added by the seller</dd>
              </div>
              <div className="flex justify-between border-t border-border/40 pt-2 text-base font-bold text-foreground">
                <dt>Total for now</dt>
                <dd className="tabular-nums" aria-live="polite">{inr(subtotal)}</dd>
              </div>
            </dl>
          </section>
        </div>

        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void send("submit");
          }}
          className="min-w-0 space-y-4 sm:space-y-5 lg:order-1"
        >
          <section className={PANEL}>
            <h2 className={`${HEADING} mb-3`}>Business details</h2>
            <dl className="grid gap-3 sm:grid-cols-2">
              {fact("Company", business.companyName)}
              {fact("Company ID", business.companyId)}
              {fact("Company tax ID (GSTIN)", business.gstin, "Not added. Ask the seller to add it.")}
              {fact("Ordered by", business.buyerName)}
              {fact("Email", business.email)}
              {fact("Phone", business.phone)}
            </dl>
          </section>

          <section className={PANEL}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <h2 className={HEADING}>{!billing ? "Shipping Address" : shipDifferent ? "Billing Address" : "Billing & Shipping Address"}</h2>
              {billing ? (
                <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
                  <input type="checkbox" checked={shipDifferent} onChange={(e) => setShipDifferent(e.target.checked)} className="h-3.5 w-3.5 rounded border-border/70" />
                  Ship to a different address?
                </label>
              ) : null}
            </div>
            {billing ? <AddressLines address={billing} /> : addressPicker}
          </section>

          {billing && shipDifferent ? (
            <section className={PANEL}>
              <h2 className={`${HEADING} mb-3`}>Shipping Address</h2>
              {addressPicker}
            </section>
          ) : null}

          {/* The order's own references sit on the page itself, without a panel. */}
          <div className="space-y-3">
            <div>
              <label htmlFor={`${base}-po`} className="mb-1 block text-sm font-medium text-foreground">Your PO number (optional)</label>
              <input id={`${base}-po`} value={poNumber} maxLength={60} onChange={(e) => setPoNumber(e.target.value)} className={FIELD} />
            </div>
            <div>
              <label htmlFor={`${base}-note`} className="mb-1 block text-sm font-medium text-foreground">Note to the seller (optional)</label>
              <textarea id={`${base}-note`} rows={3} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} className={FIELD} />
            </div>
          </div>

          <DigitalSection digital={digital} alone={false} busy={busy !== ""} onRemove={(id) => void change(id, 0)} />

          {/* The same words from a failed send are not repeated. */}
          {short ? <p id={`${base}-minimum`} role="status" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{short}</p> : null}
          {error && error !== short ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <button type="submit" aria-describedby={short ? `${base}-minimum` : undefined} className="w-full rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50" disabled={busy !== ""}>
            {busy === "submit" ? "Sending..." : `Create purchase order (${inr(subtotal)})`}
          </button>
          <button type="button" className={`${quietButtonClass} w-full`} disabled={busy !== ""} onClick={() => void send("draft")}>
            {busy === "draft" ? "Saving..." : "Save as draft"}
          </button>
          <p className="text-center text-xs text-muted-foreground">No payment now. The seller sends you a sales order to check and accept.</p>
        </form>
      </div>

      {/* Outside the form: the pop-up has a form of its own. */}
      {addressing ? (
        <AddressDialog start={another} saved={saved} companyAddress={companyAddress} onClose={() => setAddressing(false)} onUse={(a) => { setAnother(a); setAddressing(false); }} />
      ) : null}
    </div>
  );
}
