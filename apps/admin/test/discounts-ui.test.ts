import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { discountSummaryBenefit, discountSummaryHeading, emptyScope } from "../src/components/discount/discount-scope.tsx";
import { benefit } from "../src/routes/_store/discounts.tsx";

describe("Discounts admin UI fixes (BUILD-18)", () => {
  it("discountSummaryHeading distinguishes code lists from automatic discounts", () => {
    expect(discountSummaryHeading("", true)).toBe("Single-use code list");
    expect(discountSummaryHeading("IGNORED", true)).toBe("Single-use code list");
    expect(discountSummaryHeading("", false)).toBe("Automatic discount");
    expect(discountSummaryHeading("SUMMER20", false)).toBe("SUMMER20");
  });

  it("discountSummaryBenefit shows quantity and spend tiers instead of the disabled base value", () => {
    const qtyTiers = {
      ...emptyScope,
      tiersOn: true,
      tierBy: "quantity" as const,
      tiers: [
        { threshold: "2", value: "10" },
        { threshold: "4", value: "20" },
      ],
    };
    expect(
      discountSummaryBenefit({ type: "percent", value: "15", sym: "₹", scope: qtyTiers, minSubtotal: "", usageLimit: "" }),
    ).toBe("Buy 2, get 10% off · Buy 4, get 20% off.");

    const spendTiers = {
      ...emptyScope,
      tiersOn: true,
      tierBy: "subtotal" as const,
      tiers: [{ threshold: "1000", value: "150" }],
    };
    expect(
      discountSummaryBenefit({ type: "fixed", value: "50", sym: "₹", scope: spendTiers, minSubtotal: "", usageLimit: "100" }),
    ).toBe("Spend ₹1000, get ₹150 off, first 100 uses.");
  });

  it("discountSummaryBenefit describes Buy X get Y, Bundle price, and Free shipping cap clearly", () => {
    expect(
      discountSummaryBenefit({
        type: "buy_x_get_y",
        value: "0",
        sym: "₹",
        scope: { ...emptyScope, bxgy: { ...emptyScope.bxgy, trigger: "quantity", buyValue: "2", getQuantity: "1", effect: "free" } },
        minSubtotal: "",
        usageLimit: "",
      }),
    ).toBe("Buy 2, get 1 free.");

    expect(
      discountSummaryBenefit({
        type: "bundle",
        value: "0",
        sym: "₹",
        scope: { ...emptyScope, bundle: { ...emptyScope.bundle, quantity: "3", price: "999" } },
        minSubtotal: "",
        usageLimit: "",
      }),
    ).toBe("3 items for ₹999.");

    expect(
      discountSummaryBenefit({
        type: "free_shipping",
        value: "0",
        sym: "₹",
        scope: { ...emptyScope, maxShipping: "150" },
        minSubtotal: "500",
        usageLimit: "",
      }),
    ).toBe("Free shipping up to ₹150 on orders over ₹500.");
  });

  it("benefit formats fixed amounts with the store currency", () => {
    const row = {
      id: "d1",
      code: "FLAT10",
      title: "Flat off",
      type: "fixed",
      value: 1000,
      usedCount: 0,
      usageLimit: null,
      status: "active",
      combinable: false,
      startsAt: null,
      endsAt: null,
      createdAt: "2027-01-01T00:00:00.000Z",
      usesCodeList: false,
      appliesTo: { type: "all" as const },
      levels: null,
    } as Parameters<typeof benefit>[0];

    expect(benefit(row, "USD")).toContain("$");
    expect(benefit(row, "INR")).toContain("₹");
  });

  it("mobile card in discounts.tsx uses storeCurrency and links the code badge to edit", () => {
    const src = fs.readFileSync(path.resolve(import.meta.dirname, "../src/routes/_store/discounts.tsx"), "utf8");
    const renderCard = src.slice(src.indexOf("renderCard="));
    expect(renderCard).toContain("benefit(d, storeCurrency)");
    expect(renderCard).toContain('to="/discounts/$id"');
  });

  it("discounts_.$id.tsx and discounts_.new.tsx both use the shared summary helpers and code-list copy", () => {
    for (const file of ["../src/routes/_store/discounts_.new.tsx", "../src/routes/_store/discounts_.$id.tsx"]) {
      const src = fs.readFileSync(path.resolve(import.meta.dirname, file), "utf8");
      expect(src).toContain("discountSummaryHeading(");
      expect(src).toContain("discountSummaryBenefit(");
      expect(src).toContain("Customers enter a unique single-use code from the list.");
    }
  });
});
