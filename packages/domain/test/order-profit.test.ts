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
  shippingAdjustment: 0,
  restockedCost: 0,
  extraCosts: 10_00,
};

describe("computeOrderProfit", () => {
  it("counts the whole total, tax included, then takes product cost and order costs off", () => {
    expect(computeOrderProfit(paid)).toEqual({ revenue: 118_00, productCost: 40_00, shippingCharged: 0, shippingCost: 0, profit: 68_00, marginPercent: 57.6, projected: false });
  });

  it("counts the shipping charged, tax included, as the cost of shipping", () => {
    expect(computeOrderProfit({ ...paid, shippingTotal: 100_00 })).toMatchObject({ shippingCharged: 100_00, shippingCost: 100_00, profit: -32_00 });
  });

  it("subtracting from the shipping cost: charged 100, courier 80", () => {
    const r = computeOrderProfit({ ...paid, grandTotal: 218_00, shippingTotal: 100_00, shippingAdjustment: -20_00 });
    expect(r).toMatchObject({ shippingCharged: 100_00, shippingCost: 80_00, profit: 218_00 - 40_00 - 80_00 - 10_00 });
  });

  it("adding to the shipping cost: charged 100, courier 130", () => {
    expect(computeOrderProfit({ ...paid, shippingTotal: 100_00, shippingAdjustment: 30_00 }).shippingCost).toBe(130_00);
  });

  it("never lets the shipping cost go below zero", () => {
    expect(computeOrderProfit({ ...paid, shippingTotal: 10_00, shippingAdjustment: -50_00 }).shippingCost).toBe(0);
  });

  it("counts a refund and the goods that came back", () => {
    const r = computeOrderProfit({ ...paid, refunded: 59_00, restockedCost: 20_00 });
    expect(r).toMatchObject({ revenue: 59_00, productCost: 20_00, profit: 29_00 });
  });

  it("marks an unpaid order as expected profit", () => {
    expect(computeOrderProfit({ ...paid, paymentStatus: "cod_pending" }).projected).toBe(true);
  });

  it("leaves only the order's costs on a cancelled unpaid order, shipping adjustment included", () => {
    const r = computeOrderProfit({ ...paid, status: "cancelled", paymentStatus: "pending", shippingAdjustment: 5_00 });
    expect(r).toMatchObject({ revenue: 0, productCost: 0, shippingCost: 0, profit: -10_00, marginPercent: null, projected: false });
  });

  it("converts a foreign currency order to the store currency", () => {
    expect(computeOrderProfit({ ...paid, rate: 80 }).revenue).toBe(9440_00);
  });
});
