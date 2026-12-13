"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "@/components/storefront/IntentLink.tsx";
import type { WishlistViewItem } from "@bs/domain";
import { useMoney } from "@/components/market/MarketProvider.tsx";
import { addVariantToCart } from "@/components/product/AddToCartButton.tsx";
import { PLACEHOLDER_IMAGE_URL } from "@/lib/placeholder.ts";
import { api, loadWishlist, savedItems, setSaved, type WishRef } from "./store.ts";

async function fetchView(refs: WishRef[]): Promise<WishlistViewItem[]> {
  if (refs.length === 0) return [];
  return ((await (await api("/items", "POST", { items: refs })).json()) as { items: WishlistViewItem[] }).items;
}

/**
 * The saved products. With `shared` it shows someone else's list: no removing, no sharing. Otherwise it reads this
 * browser's list (guest) or the account's.
 */
export function WishlistView({ label, shared, sharing = false }: { label: string; shared?: WishRef[] | undefined; sharing?: boolean | undefined }) {
  const money = useMoney();
  const [rows, setRows] = useState<WishlistViewItem[] | null>(null);
  const [member, setMember] = useState(false);
  const [message, setMessage] = useState("");
  const [removed, setRemoved] = useState<WishlistViewItem | null>(null);
  const [link, setLink] = useState("");

  const load = useCallback(async () => {
    try {
      if (!shared) {
        await loadWishlist();
        setMember(document.body.dataset.wishlist === "member");
      }
      setRows(await fetchView(shared ?? savedItems()));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not load the products");
      setRows([]);
    }
  }, [shared]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const run = async (work: () => Promise<void>) => {
    setMessage("");
    try {
      await work();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Something went wrong");
    }
  };

  const drop = (row: WishlistViewItem, reason: "removed" | "moved_to_cart") =>
    run(async () => {
      await setSaved(row, false, reason);
      setRows((r) => r?.filter((x) => x.productId !== row.productId) ?? r);
      setRemoved(reason === "removed" ? row : null);
    });

  if (rows === null) return <p role="status" className="py-10 text-center text-muted-foreground">Loading…</p>;

  return (
    <div className="flex flex-col gap-5">
      {!shared && !member && rows.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          <Link href="/account/login?next=/wishlist" className="underline">Sign in</Link> to keep this list on all your devices.
        </p>
      ) : null}
      <p role="status" className="min-h-5 text-sm">
        {message}
        {removed ? (
          <>
            Removed.{" "}
            <button type="button" className="underline" onClick={() => void run(async () => { await setSaved(removed, true); setRemoved(null); await load(); })}>
              Undo
            </button>
          </>
        ) : null}
      </p>
      {rows.length === 0 ? (
        <div className="py-10 text-center">
          <p className="mb-4 text-muted-foreground">Nothing saved yet. Tap the heart on a product to keep it here.</p>
          <Link href="/products/all" className="underline">Browse products</Link>
        </div>
      ) : (
        <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {rows.map((row) => {
            const p = row.product;
            const single = p?.quickAdd?.singleVariantId;
            const chosen = row.variantId && p?.quickAdd?.variants?.find((v) => v.id === row.variantId);
            const variantId = chosen && chosen.inStock ? chosen.id : single;
            const soldOut = p?.quickAdd ? !p.quickAdd.inStock : false;
            return (
              <li key={row.productId} className="flex flex-col gap-2">
                {p ? (
                  <>
                    <Link href={`/products/${p.slug}`} className="block aspect-square overflow-hidden rounded-xl bg-muted">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.primaryImage?.url ?? PLACEHOLDER_IMAGE_URL} alt={p.title} className="h-full w-full object-cover" loading="lazy" />
                    </Link>
                    <Link href={`/products/${p.slug}`} className="text-sm font-medium">{p.title}</Link>
                    {row.variantTitle ? <span className="text-xs text-muted-foreground">{row.variantTitle}</span> : null}
                    <span className="text-sm font-semibold">{p.priceOnRequest ? "Price on request" : `${p.priceMax > p.priceMin ? "From " : ""}${money(p.priceMin)}`}</span>
                    {soldOut ? <span className="text-xs text-muted-foreground">Sold out</span> : null}
                  </>
                ) : (
                  <div className="flex aspect-square items-center justify-center rounded-xl bg-muted p-4 text-center text-sm text-muted-foreground">No longer available</div>
                )}
                <div className="mt-auto flex flex-col gap-1.5">
                  {p && !soldOut && !p.priceOnRequest ? (
                    variantId ? (
                      <button
                        type="button"
                        className="bs-wish-action rounded-lg px-3 py-2 text-sm font-semibold"
                        onClick={() =>
                          void run(async () => {
                            await addVariantToCart(variantId, 1);
                            window.dispatchEvent(new CustomEvent("cart-updated", { detail: { open: true } }));
                            if (!shared) await drop(row, "moved_to_cart");
                          })
                        }
                      >
                        {shared ? "Add to cart" : "Move to cart"}
                      </button>
                    ) : (
                      <Link href={`/products/${p.slug}`} className="bs-wish-action rounded-lg px-3 py-2 text-center text-sm font-semibold">Choose options</Link>
                    )
                  ) : null}
                  {!shared ? (
                    <button type="button" className="px-3 py-1.5 text-sm text-muted-foreground underline" onClick={() => void drop(row, "removed")} aria-label={`Remove ${p?.title ?? "unavailable product"}`}>
                      Remove
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {!shared && sharing && member && rows.length > 0 ? (
        <div className="flex flex-col items-start gap-2 text-sm">
          {link ? (
            <>
              <label className="flex w-full max-w-md flex-col gap-1">
                Anyone with this link can see your {label.toLowerCase()}, but not your name.
                <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="rounded-md border border-border bg-background px-2 py-1.5" />
              </label>
              <button type="button" className="underline" onClick={() => void run(async () => { await api("/share", "DELETE"); setLink(""); setMessage("Link turned off."); })}>Turn off link</button>
            </>
          ) : (
            <button type="button" className="underline" onClick={() => void run(async () => { const { path } = (await (await api("/share", "POST")).json()) as { path: string }; setLink(`${window.location.origin}${path}`); })}>
              Share this list
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}
