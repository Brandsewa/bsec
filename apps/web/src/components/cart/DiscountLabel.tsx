import React from "react";
import type { StorefrontCart } from "@bs/domain";

/**
 * "Discount (NEWYEAR2027)" with a "10% off" tag, for the cart and checkout totals. The percentage is named only when one
 * goods discount accounts for the whole amount; the number itself is worked out on the server.
 */
export function DiscountLabel({ discounts }: { discounts: StorefrontCart["discounts"] }) {
  const goods = (discounts ?? []).filter((d) => !d.freeShipping);
  const [first] = goods;
  if (!first) return <>Discount</>;
  return (
    <>
      Discount ({first.automatic ? first.title : first.code})
      {goods.length === 1 && first.percent !== undefined ? (
        <span className="ml-1.5 inline-block whitespace-nowrap rounded-full bg-emerald-600/15 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700">{first.percent}% off</span>
      ) : null}
    </>
  );
}
