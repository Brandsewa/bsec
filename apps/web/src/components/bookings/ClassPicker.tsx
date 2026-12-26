"use client";

/**
 * Picking the dates of a class (ADR-073), shown in place of the quantity and buy buttons. Loaded only on a class product,
 * so other product pages ship none of it. Times are the shopper's own.
 */
import { useEffect, useState } from "react";
import { addVariantToCart } from "@/components/product/AddToCartButton.tsx";
import { whenHere } from "./LocalTime.tsx";

interface Offer {
  passVariantId: string | null;
  durationMinutes: number;
  sessions: Array<{ id: string; startsAt: string; free: number }>;
}

const shopperZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function ClassPicker({ productId, variantId, addLabel, buyLabel }: { productId: string; variantId: string; addLabel: string; buyLabel: string }) {
  const [offer, setOffer] = useState<Offer | null | undefined>(undefined);
  const [sessionId, setSessionId] = useState("");
  const [places, setPlaces] = useState(1);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    void fetch(`/api/storefront/bookings?productId=${encodeURIComponent(productId)}`)
      .then((r) => (r.ok ? (r.json() as Promise<{ offer: Offer | null }>) : { offer: null }))
      .then((d) => live && setOffer(d.offer))
      .catch(() => live && setOffer(null));
    return () => {
      live = false;
    };
  }, [productId]);

  if (offer === undefined) return <p className="text-sm text-muted-foreground">Loading dates…</p>;
  if (!offer || offer.sessions.length === 0) return <p className="text-sm text-muted-foreground">No dates are open for booking right now.</p>;

  const pass = offer.passVariantId === variantId;
  const open = offer.sessions.filter((s) => s.free > 0);
  const chosen = open.find((s) => s.id === sessionId);

  async function book(buyNow: boolean) {
    if (!chosen) return setMessage({ ok: false, text: "Choose a date first." });
    setBusy(true);
    setMessage(null);
    try {
      await addVariantToCart(variantId, 1, fetch, { booking: { timeZone: shopperZone(), sessions: [{ id: chosen.id, places: pass ? 1 : places }] } });
      if (buyNow) return window.location.assign("/checkout");
      window.dispatchEvent(new CustomEvent("cart-updated", { detail: { open: true } }));
      setMessage({ ok: true, text: "Added to your cart." });
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : "Could not book that date" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <fieldset>
        <legend className="mb-1.5 text-sm font-semibold">{pass ? "Start your monthly pass on" : "Choose a date"}</legend>
        <div className="grid max-h-64 gap-1.5 overflow-y-auto">
          {offer.sessions.map((s) => (
            <label key={s.id} className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border px-3 py-2 text-sm has-checked:border-foreground has-disabled:cursor-not-allowed has-disabled:opacity-50">
              <input type="radio" name={`class-${productId}`} value={s.id} checked={sessionId === s.id} disabled={s.free === 0} onChange={() => setSessionId(s.id)} />
              <span className="flex-1">{whenHere(s.startsAt)}</span>
              <span className="text-xs text-muted-foreground">{s.free === 0 ? "Full" : `${s.free} left`}</span>
            </label>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground">
          Times are shown in your time zone ({shopperZone()}). Each class is {offer.durationMinutes} minutes, online.
          {pass ? " A pass books every class for one month from your start date. It does not renew by itself." : ""}
        </p>
      </fieldset>
      {pass ? null : (
        <label className="flex items-center gap-2 text-sm">
          Places
          <input type="number" min={1} max={Math.min(20, chosen?.free ?? 20)} value={places} onChange={(e) => setPlaces(Math.max(1, Number(e.target.value) || 1))} className="h-10 w-20 rounded-md border border-border bg-background px-2" />
        </label>
      )}
      <button type="button" disabled={busy} onClick={() => void book(false)} className="inline-flex h-12 w-full items-center justify-center rounded-lg border border-foreground px-4 text-sm font-semibold disabled:opacity-50">
        {addLabel}
      </button>
      <button type="button" disabled={busy} onClick={() => void book(true)} className="inline-flex h-12 w-full items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">
        {buyLabel}
      </button>
      {message ? (
        <p role={message.ok ? "status" : "alert"} className={`text-sm ${message.ok ? "text-emerald-600" : "text-destructive"}`}>
          {message.text}
        </p>
      ) : null}
    </div>
  );
}
