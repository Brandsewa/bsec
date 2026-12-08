import { describe, expect, it } from "vitest";
import { computeOrderProfit, type ProfitInput } from "../src/admin/order-profit.ts";

const paid: ProfitInput = {
  grandTotal: 118_00,
  taxTotal: 18_00,
  refunded: 0,
  rate: 1,
  status: "confirmed",
  paymentStatus: "paid",
  productCost: 40_00,
  shippingTotal: 0,
  restockedCost: 0,
  extraCosts: 10_00,
};

describe("computeOrderProfit", () => {
  it("takes tax, product cost and order costs off the total", () => {
    expect(computeOrderProfit(paid)).toEqual({ revenue: 100_00, productCost: 40_00, shippingCost: 0, profit: 50_00, marginPercent: 50, projected: false });
  });

  it("takes the shipping charged off as the cost of shipping, without its tax", () => {
    expect(computeOrderProfit({ ...paid, shippingTotal: 23_60 })).toMatchObject({ shippingCost: 20_00, profit: 30_00 });
  });

  it("counts a refund and the goods that came back", () => {
    const r = computeOrderProfit({ ...paid, refunded: 59_00, restockedCost: 20_00 });
    expect(r).toMatchObject({ revenue: 50_00, productCost: 20_00, profit: 20_00 });
  });

  it("marks an unpaid order as expected profit", () => {
    expect(computeOrderProfit({ ...paid, paymentStatus: "cod_pending" }).projected).toBe(true);
  });

  it("leaves only the order's costs on a cancelled unpaid order", () => {
    const r = computeOrderProfit({ ...paid, status: "cancelled", paymentStatus: "pending" });
    expect(r).toMatchObject({ revenue: 0, productCost: 0, profit: -10_00, marginPercent: null, projected: false });
  });

  it("converts a foreign currency order to the store currency", () => {
    expect(computeOrderProfit({ ...paid, rate: 80 }).revenue).toBe(8000_00);
  });
});
