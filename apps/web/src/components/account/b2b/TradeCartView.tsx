"use client";

import React, { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useUserInvalidAria } from "@/lib/user-invalid-aria.ts";
import { PurchaseOrderFields, purchaseOrderValues } from "./PurchaseOrderFields.tsx";
import { b2bPost, buttonClass, cardClass, inr } from "./shared.ts";

export interface TradeCartLine {
  id: string;
  variantId: string;
  name: string;
  slug: string;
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

/** A trade buyer's cart: the same items added from the store's pages, at their prices, sent as a purchase order. */
export function TradeCartView({ lines, digital, subtotal, needsAddress }: { lines: TradeCartLine[]; digital: DigitalCartLine[]; subtotal: number; needsAddress: boolean }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  useUserInvalidAria(formRef);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function change(itemId: string, quantity: number) {
    setBusy(true);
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
      setBusy(false);
    }
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const bad = lines.find((l) => l.problem);
    if (bad) return setError(`${bad.name}: ${bad.problem}`);
    const form = e.currentTarget;
    setBusy(true);
    setError("");
    try {
      const { id } = await b2bPost<{ id: string }>({
        action: "submit",
        fromCart: true,
        lines: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })),
        ...purchaseOrderValues(form, needsAddress),
      });
      window.dispatchEvent(new Event("cart-updated"));
      router.push(`/account/trade/orders/${id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setBusy(false);
    }
  }

  if (lines.length === 0 && digital.length > 0) {
    return (
      <div className="bs-site-w mx-auto space-y-4 px-4 py-8">
        <h1 className="text-2xl font-semibold">Your cart</h1>
        <DigitalSection digital={digital} alone busy={busy} onRemove={(id) => void change(id, 0)} />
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

  return (
    <form ref={formRef} onSubmit={submit} className="bs-site-w mx-auto space-y-4 px-4 py-8">
      <h1 className="text-2xl font-semibold">Your purchase order</h1>
      <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
        {lines.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
            <div className="min-w-0 flex-1 basis-48">
              <Link href={`/products/${l.slug}`} className="block text-sm font-medium underline-offset-2 hover:underline">{l.name}</Link>
              <p className="text-xs text-[var(--muted-foreground)]">{inr(l.unitPrice)} each{l.scheme ? ` · ${l.scheme} (added to your purchase order)` : ""}</p>
              {l.problem ? <p className="text-xs text-destructive" role="alert">{l.problem}</p> : null}
            </div>
            <input
              key={l.quantity}
              type="number"
              inputMode="numeric"
              min={1}
              defaultValue={l.quantity}
              aria-label={`Quantity of ${l.name}`}
              disabled={busy}
              onBlur={(e) => {
                const next = Number(e.target.value);
                if (Number.isInteger(next) && next > 0 && next !== l.quantity) void change(l.id, next);
              }}
              onKeyDown={(e) => {
                // Enter saves the quantity; it must not send the purchase order.
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
              className="w-24 rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)]"
            />
            <p className="w-28 text-right text-sm font-semibold tabular-nums">{inr(l.lineTotal)}</p>
            <button type="button" className="text-sm underline" disabled={busy} onClick={() => void change(l.id, 0)}>Remove</button>
          </li>
        ))}
      </ul>
      <section className={`${cardClass} space-y-3`}>
        <p className="text-sm" aria-live="polite">Goods total <strong className="tabular-nums">{inr(subtotal)}</strong>. Shipping, charges and tax are added by the seller.</p>
        <PurchaseOrderFields needsAddress={needsAddress} />
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <button type="submit" className={buttonClass} disabled={busy}>{busy ? "Please wait..." : "Submit purchase order"}</button>
        <p className="text-xs text-[var(--muted-foreground)]">No payment now. The seller sends you a sales order to check and accept.</p>
      </section>
      <DigitalSection digital={digital} alone={false} busy={busy} onRemove={(id) => void change(id, 0)} />
    </form>
  );
}
