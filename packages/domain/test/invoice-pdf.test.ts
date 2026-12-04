import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderOrderInvoicePdf, rupeesInWords, stateWithCode, type OrderInvoicePdfData } from "../src/orders/invoice-pdf.ts";
import { calculateGstLineItem } from "../src/orders/invoices.ts";

const line = (i: number) => ({
  ...calculateGstLineItem({ orderItemId: `i${i}`, variantId: null, sku: `DAL-${i}`, productTitle: "Dalle with Mutter/Mula pickle, home style", hsn: "20019000", quantity: 2, unitPrice: 18000, taxRateBps: 500, pricesIncludeTax: true, isInterState: false }),
  variantTitle: "200g",
});

const buyer = { name: "Himalayan Traders", attention: "Rajdeep Rana", address: ["Rana Niwas, Ava Art Gallery", "Darjeeling, West Bengal, 734101", "India"], state: "West Bengal (19)", email: "buyer@example.com", phone: "9800000000", gstin: "19ABCDE1234F1Z5" };

const sample = (count: number, gstin: string | null): OrderInvoicePdfData => ({
  number: "INV-2026-27-0002",
  type: "invoice",
  issuedAt: new Date("2026-12-04T06:00:00Z"),
  orderNumber: "#BRA-00002",
  orderDate: new Date("2026-12-04T05:00:00Z"),
  paymentMethod: "Cash on delivery",
  currency: "INR",
  duplicateOf: null,
  originalNumber: null,
  placeOfSupply: "West Bengal (19)",
  logo: null,
  signature: null,
  seller: { name: "Brand Sewa", address: ["Hill Cart Road", "Darjeeling, West Bengal, 734101", "India"], state: "West Bengal (19)", email: "care@example.com", phone: "9800000009", gstin, website: "shop.example.com" },
  billTo: buyer,
  shipTo: { ...buyer, attention: null, gstin: null },
  totals: { subtotal: 36000 * count, discountTotal: 0, taxableAmount: 34286 * count + 9429, cgst: 857 * count + 235, sgst: 857 * count + 236, igst: 0, totalTax: 1714 * count + 471, shippingTaxable: 9429, shippingCgst: 235, shippingSgst: 236, shippingIgst: 0, shippingTotal: 9900, grandTotal: 36000 * count + 9900, isInterState: false },
  lines: Array.from({ length: count }, (_, i) => line(i + 1)),
});

describe("order invoice PDF", () => {
  it("writes amounts in words in the Indian system", () => {
    expect(rupeesInWords(27900)).toBe("Rupees Two Hundred Seventy Nine Only");
    expect(rupeesInWords(-12345678950)).toBe("Rupees Twelve Crore Thirty Four Lakh Fifty Six Thousand Seven Hundred Eighty Nine and Fifty Paise Only");
    expect(rupeesInWords(0)).toBe("Rupees Zero Only");
  });

  it("adds the GST state code", () => {
    expect(stateWithCode("west bengal")).toBe("west bengal (19)");
    expect(stateWithCode("Elsewhere")).toBe("Elsewhere");
  });

  it("renders one page for a small order and more for a long one", async () => {
    const sharp = (await import("sharp")).default;
    const logo = await sharp({ create: { width: 400, height: 120, channels: 3, background: "#14503c" } }).png().toBuffer();
    const short = await renderOrderInvoicePdf({ ...sample(2, "19ABCDE1234F1Z5"), logo, signature: logo });
    const long = await renderOrderInvoicePdf(sample(40, null));
    if (process.env.INVOICE_SAMPLE_PATH) writeFileSync(process.env.INVOICE_SAMPLE_PATH, short);
    const pages = (b: Buffer) => b.toString("latin1").match(/\/Type \/Page\b/g)?.length ?? 0;
    expect(pages(short)).toBe(1);
    expect(pages(long)).toBeGreaterThan(1);
  });
});
