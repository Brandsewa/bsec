import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { StorefrontCart } from "@bs/domain";
import { DiscountLabel } from "../src/components/cart/DiscountLabel.tsx";

type Row = NonNullable<StorefrontCart["discounts"]>[number];
const row = (over: Partial<Row>): Row => ({ discountId: "d1", code: "NEWYEAR", title: "New year", type: "percent", amount: 100, freeShipping: false, automatic: false, discountClass: "order", ...over });
const html = (discounts: Row[]) => renderToStaticMarkup(<DiscountLabel discounts={discounts} />);

describe("the discount line", () => {
  it("names the percentage next to the code", () => {
    expect(html([row({ percent: 10 })])).toContain("Discount (NEWYEAR)");
    expect(html([row({ percent: 10 })])).toContain("10% off");
  });

  it("leaves it out for a fixed amount, or when two discounts make up the total", () => {
    expect(html([row({ type: "fixed" })])).not.toContain("% off");
    expect(html([row({ percent: 10 }), row({ discountId: "d2", percent: 5 })])).not.toContain("% off");
    expect(html([row({ percent: 10 }), row({ discountId: "d2", freeShipping: true })])).toContain("10% off");
  });
});
