"use client";

import React, { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useUserInvalidAria } from "@/lib/user-invalid-aria.ts";
import { b2bPost, buttonClass, cardClass, inputClass, inr } from "./shared.ts";

export interface TradeItem {
  variantId: string;
  productTitle: string;
  variantTitle: string;
  sku: string | null;
  price: number;
  minQty: number;
  step: number;
  breaks: Array<{ minQty: number; unitPrice: number }>;
}

type Picked = Record<string, { item: TradeItem; quantity: string }>;

const unitPrice = (item: TradeItem, quantity: number) => item.breaks.findLast((b) => quantity >= b.minQty)?.unitPrice ?? item.price;
const nameOf = (i: TradeItem) => (i.variantTitle === "Default Title" ? i.productTitle : `${i.productTitle} (${i.variantTitle})`);

function problem(item: TradeItem, value: string): string | null {
  if (!value) return null;
  const q = Number(value);
  if (!Number.isInteger(q) || q < 1) return "Enter a whole number";
  if (q < item.minQty) return `Minimum ${item.minQty}`;
  if (item.step > 1 && (q - item.minQty) % item.step !== 0) return `Steps of ${item.step} from ${item.minQty}`;
  return null;
}

/**
 * The buyer's order sheet. What they pick is kept for this tab while they search and page; the server prices and checks
 * it all again when it is submitted.
 */
export function TradeOrderForm({ items, storeKey, needsAddress }: { items: TradeItem[]; storeKey: string; needsAddress: boolean }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  useUserInvalidAria(formRef);
  const baseId = useId();
  const [picked, setPicked] = useState<Picked>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const key = `bs-trade-${storeKey}`;

  useEffect(() => {
    // Read after hydration (the server has no storage), outside the effect body.
    const timer = setTimeout(() => {
      try {
        setPicked(JSON.parse(sessionStorage.getItem(key) ?? "{}") as Picked);
      } catch {
        // A broken or blocked store only loses the unsent picks.
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [key]);

  function set(item: TradeItem, quantity: string) {
    setPicked((current) => {
      const next: Picked = quantity.trim()
        ? { ...current, [item.variantId]: { item, quantity: quantity.trim() } }
        : Object.fromEntries(Object.entries(current).filter(([variantId]) => variantId !== item.variantId));
      try {
        sessionStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Storage can be full or blocked.
      }
      return next;
    });
  }

  const lines = Object.values(picked);
  const total = lines.reduce((sum, l) => sum + unitPrice(l.item, Number(l.quantity) || 0) * (Number(l.quantity) || 0), 0);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const value = (name: string) => String(data.get(name) ?? "").trim();
    if (lines.length === 0) return setError("Enter a quantity for at least one item.");
    const bad = lines.find((l) => problem(l.item, l.quantity));
    if (bad) return setError(`${nameOf(bad.item)}: ${problem(bad.item, bad.quantity)}`);
    setBusy(true);
    setError("");
    try {
      const { id } = await b2bPost<{ id: string }>({
        action: "submit",
        lines: lines.map((l) => ({ variantId: l.item.variantId, quantity: Number(l.quantity) })),
        poNumber: value("poNumber") || undefined,
        note: value("note") || undefined,
        ...(needsAddress
          ? { shippingAddress: { fullName: value("fullName"), phone: value("phone"), addressLine1: value("addressLine1"), city: value("city"), state: value("state"), pincode: value("pincode"), country: "IN" } }
          : {}),
      });
      sessionStorage.removeItem(key);
      router.push(`/account/trade/orders/${id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setBusy(false);
    }
  }

  const field = (name: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label htmlFor={`${baseId}-${name}`} className="mb-1 block text-sm font-medium">{label}</label>
      <input id={`${baseId}-${name}`} name={name} className={inputClass} data-error={props.required ? `${baseId}-${name}-error` : undefined} {...props} />
      {props.required ? <p id={`${baseId}-${name}-error`} className="bs-field-error text-xs">{`Enter the ${label.toLowerCase()}`}</p> : null}
    </div>
  );

  return (
    <form ref={formRef} onSubmit={submit} className="space-y-4">
      <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
        {items.map((item) => {
          const quantity = picked[item.variantId]?.quantity ?? "";
          const issue = problem(item, quantity);
          const inputId = `${baseId}-q-${item.variantId}`;
          return (
            <li key={item.variantId} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <div className="min-w-0 flex-1 basis-48">
                <label htmlFor={inputId} className="block text-sm font-medium">{nameOf(item)}</label>
                <p className="text-xs text-[var(--muted-foreground)]">
                  {[item.sku, item.minQty > 1 ? `Minimum ${item.minQty}` : null, item.step > 1 ? `Steps of ${item.step}` : null, ...item.breaks.map((b) => `${b.minQty}+ at ${inr(b.unitPrice)}`)].filter(Boolean).join(" · ")}
                </p>
                {issue ? <p className="text-xs text-destructive" role="alert">{issue}</p> : null}
              </div>
              <p className="text-sm font-semibold tabular-nums">{inr(unitPrice(item, Number(quantity) || 0))}</p>
              <input id={inputId} type="number" inputMode="numeric" min={item.minQty} step={item.step} value={quantity} onChange={(e) => set(item, e.target.value)} placeholder="Qty" className="w-24 rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)]" />
            </li>
          );
        })}
      </ul>

      <section className={`${cardClass} space-y-3`} aria-labelledby={`${baseId}-po`}>
        <h2 id={`${baseId}-po`} className="text-base font-semibold">Your purchase order</h2>
        {lines.length > 0 ? (
          <ul className="space-y-1 text-sm">
            {lines.map((l) => (
              <li key={l.item.variantId} className="flex justify-between gap-3">
                <span className="min-w-0">{l.quantity} × {nameOf(l.item)}</span>
                <button type="button" className="shrink-0 underline" onClick={() => set(l.item, "")}>Remove</button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-[var(--muted-foreground)]">Enter quantities above.</p>
        )}
        <p className="text-sm" aria-live="polite">Goods total <strong className="tabular-nums">{inr(total)}</strong>. Shipping, charges and tax are added by the seller.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {field("poNumber", "Your PO number (optional)", { maxLength: 60 })}
          {field("note", "Note to the seller (optional)", { maxLength: 2000 })}
        </div>
        {needsAddress ? (
          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="mb-2 text-sm font-semibold">Deliver to</legend>
            {field("fullName", "Contact name", { required: true, autoComplete: "shipping name" })}
            {field("phone", "Phone", { required: true, type: "tel", autoComplete: "shipping tel" })}
            {field("addressLine1", "Address", { required: true, autoComplete: "shipping address-line1" })}
            {field("city", "City", { required: true, autoComplete: "shipping address-level2" })}
            {field("state", "State", { required: true, autoComplete: "shipping address-level1" })}
            {field("pincode", "PIN code", { required: true, inputMode: "numeric", autoComplete: "shipping postal-code" })}
          </fieldset>
        ) : null}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <button type="submit" className={buttonClass} disabled={busy}>{busy ? "Sending..." : "Submit purchase order"}</button>
        <p className="text-xs text-[var(--muted-foreground)]">No payment now. The seller sends you a sales order to check and accept.</p>
      </section>
    </form>
  );
}
