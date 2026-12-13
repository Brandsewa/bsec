"use client";

import React from "react";
import type { StorefrontTradeTerms } from "@bs/domain";

/** The trade buyer's ordering rules under the price: minimum, case size, quantity slabs and any free-goods scheme. */
export function TradeTerms({ terms, money }: { terms: StorefrontTradeTerms; money: (minor: number) => string }) {
  const rules = [
    terms.minQty > 1 ? `Minimum order ${terms.minQty}` : null,
    terms.step > 1 ? `Sold in cases of ${terms.step}` : null,
    terms.scheme,
  ].filter(Boolean);
  if (rules.length === 0 && terms.breaks.length === 0) return null;
  return (
    <div className="space-y-1 text-sm" data-testid="trade-terms">
      {rules.length > 0 ? <p className="font-medium text-foreground">{rules.join(" · ")}</p> : null}
      {terms.breaks.length > 0 ? (
        <table className="text-muted-foreground">
          <caption className="text-left font-medium text-foreground">Quantity prices</caption>
          <thead className="sr-only">
            <tr>
              <th scope="col">Quantity</th>
              <th scope="col">Price each</th>
            </tr>
          </thead>
          <tbody>
            {terms.breaks.map((b) => (
              <tr key={b.minQty}>
                <th scope="row" className="pr-6 text-left font-normal">{b.minQty} or more</th>
                <td className="tabular-nums">{money(b.unitPrice)} each</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}
