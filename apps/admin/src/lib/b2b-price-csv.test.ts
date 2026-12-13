import { describe, expect, it } from "vitest";
import { priceRows } from "./b2b-price-csv.ts";

describe("price list CSV", () => {
  it("leaves out fields whose column is missing and clears blank ones", () => {
    expect(priceRows([["SKU", "Fixed price"], ["A", "₹1,200.50"], ["B", ""]])).toEqual([
      { sku: "A", fixedPrice: 120_050 },
      { sku: "B", fixedPrice: null },
    ]);
  });

  it("reports unreadable cells against the row instead of guessing", () => {
    const [row] = priceRows([["SKU", "Fixed price", "Minimum quantity", "Hidden", "Slab 1 quantity", "Slab 1 price"], ["A", "abc", "2.5", "yse", "10", ""]]);
    expect(row!.problem).toBe('Fixed price "abc" is not a number; Minimum quantity must be a whole number from 1 to 100000; Hidden must be yes or no, not "yse"; Slab 1 needs both a quantity and a price');
    expect(row!.breaks).toEqual([]);
  });
});
