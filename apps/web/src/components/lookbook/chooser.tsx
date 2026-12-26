"use client";

import { useEffect, useState } from "react";
import { addVariantToCart } from "@/components/product/AddToCartButton.tsx";
import { useMoney } from "@/components/market/MarketProvider.tsx";
import type { CardCartProduct } from "@/components/catalog/CardCartButton.tsx";

type Variant = NonNullable<CardCartProduct["quickAdd"]["variants"]>[number];

export interface Choice {
  loading: boolean;
  failed: boolean;
  product: CardCartProduct | null;
  picked: Record<string, string>;
  /** The variant the picks point at, when it can be bought. */
  variant: Variant | null;
  pick(option: string, value: string): void;
}

/** A product's options and price, asked for when its panel opens so they are current for this shopper's market. */
export function useChoice(slug: string): Choice {
  const [state, setState] = useState<{ slug: string; product: CardCartProduct | null; failed: boolean; picked: Record<string, string> }>({
    slug: "",
    product: null,
    failed: false,
    picked: {},
  });
  useEffect(() => {
    let live = true;
    fetch(`/api/storefront/products/${encodeURIComponent(slug)}/quick-buy`)
      .then(async (res) => (res.ok ? ((await res.json()) as CardCartProduct) : null))
      .catch(() => null)
      .then((product) => {
        if (!live) return;
        const variants = product?.quickAdd.variants ?? [];
        // Options are chosen for the shopper only when there is nothing to choose; a size is never guessed.
        const only = variants.length === 1 ? variants[0] : undefined;
        const fixed = Object.fromEntries((product?.quickAdd.options ?? []).flatMap((o) => (o.values.length === 1 && o.values[0] ? [[o.name, o.values[0]]] : [])));
        setState({ slug, product, failed: !product, picked: only?.optionValues ?? fixed });
      });
    return () => {
      live = false;
    };
  }, [slug]);

  const ready = state.slug === slug;
  const product = ready ? state.product : null;
  const options = product?.quickAdd.options ?? [];
  const variants = product?.quickAdd.variants ?? [];
  const match = options.every((o) => state.picked[o.name]) ? variants.find((v) => options.every((o) => v.optionValues[o.name] === state.picked[o.name])) : undefined;
  return {
    loading: !ready,
    failed: ready && state.failed,
    product,
    picked: ready ? state.picked : {},
    variant: match?.inStock ? match : null,
    pick: (option, value) => setState((s) => ({ ...s, picked: { ...s.picked, [option]: value } })),
  };
}

export function Price({ choice, from, onRequest }: { choice: Choice; from: number; onRequest: boolean }) {
  const money = useMoney();
  if (onRequest) return <span>Price on request</span>;
  return <span>{money(choice.variant?.price ?? from)}</span>;
}

/** One radio group per option (size, colour). */
export function Options({ choice, group }: { choice: Choice; group: string }) {
  if (choice.loading) return <p className="bsb-lb-note">Loading options…</p>;
  if (choice.failed) return <p className="bsb-lb-note">Options could not be loaded. Open the product page instead.</p>;
  const variants = choice.product?.quickAdd.variants ?? [];
  if (!variants.some((v) => v.inStock)) return <p className="bsb-lb-note">Sold out</p>;
  return (
    <>
      {(choice.product?.quickAdd.options ?? []).map((o) => (
        <fieldset key={o.name} className="bsb-lb-options">
          <legend>{o.name}</legend>
          <div className="bsb-lb-pills">
            {o.values.map((value) => {
              const some = variants.some((v) => v.inStock && v.optionValues[o.name] === value);
              return (
                <label key={value} className="bsb-lb-pill" data-out={some ? undefined : ""}>
                  <input type="radio" name={`${group}-${o.name}`} value={value} checked={choice.picked[o.name] === value} onChange={() => choice.pick(o.name, value)} />
                  {value}
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
    </>
  );
}

export const openCart = () => window.dispatchEvent(new CustomEvent("cart-updated", { detail: { open: true } }));

/** Adds one chosen variant; `onDone` closes the panel before the cart opens. */
export function AddButton({ choice, slug, onDone }: { choice: Choice; slug: string; onDone(): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsPick = !choice.variant && !choice.loading && !choice.failed && (choice.product?.quickAdd.options ?? []).some((o) => !choice.picked[o.name]);
  return (
    <>
      <button
        type="button"
        className="bsb-lb-action"
        disabled={busy || !choice.variant}
        onClick={async () => {
          if (!choice.variant) return;
          setBusy(true);
          setError(null);
          try {
            await addVariantToCart(choice.variant.id, 1);
            onDone();
            openCart();
          } catch (e) {
            setError(e instanceof Error ? e.message : "Could not add to cart");
            setBusy(false);
          }
        }}
      >
        {busy ? "Adding…" : needsPick ? "Choose options" : "Add to cart"}
      </button>
      {error ? (
        <p className="bsb-lb-note" role="status">
          {error}
        </p>
      ) : null}
      <a className="bsb-lb-details-link" href={`/products/${slug}`}>
        View full details
      </a>
    </>
  );
}
