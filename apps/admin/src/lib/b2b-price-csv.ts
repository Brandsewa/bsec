import { toCsv } from "./csv.ts";

/** The price list file: one row per variant, matched by SKU. Prices are in rupees. */
const SLABS = 5;
export const PRICE_CSV_HEADER = ["SKU", "Product", "Variant", "Product price", "Fixed price", "Minimum quantity", "Step", "Hidden", ...Array.from({ length: SLABS }, (_, i) => [`Slab ${i + 1} quantity`, `Slab ${i + 1} price`]).flat()];

export interface PriceCsvItem {
  sku: string | null;
  productTitle: string;
  variantTitle: string;
  basePrice: number;
  fixedPrice: number | null;
  minQty: number | null;
  step: number | null;
  hidden: boolean;
  breaks: Array<{ minQty: number; unitPrice: number }>;
}

const rupee = (minor: number | null) => (minor === null ? "" : (minor / 100).toFixed(2));

export function priceCsv(items: readonly PriceCsvItem[]): string {
  return toCsv(
    PRICE_CSV_HEADER,
    items.map((i) => [
      i.sku ?? "", i.productTitle, i.variantTitle, rupee(i.basePrice), rupee(i.fixedPrice), String(i.minQty ?? ""), String(i.step ?? ""), i.hidden ? "yes" : "",
      ...Array.from({ length: SLABS }, (_, n) => [String(i.breaks[n]?.minQty ?? ""), rupee(i.breaks[n]?.unitPrice ?? null)]).flat(),
    ]),
  );
}

/** A number cell: blank is "not set", anything else must be a number (NaN is rejected by the server as invalid). */
function cell(value: string | undefined, scale: number): number | null {
  const text = (value ?? "").replaceAll(",", "").replaceAll("₹", "").trim();
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * scale) : -1;
}

export function priceRows(rows: string[][]) {
  const [header, ...body] = rows;
  const at = (name: string) => (header ?? []).findIndex((h) => h.trim().toLowerCase() === name.toLowerCase());
  const col = { sku: at("SKU"), fixed: at("Fixed price"), min: at("Minimum quantity"), step: at("Step"), hidden: at("Hidden") };
  if (col.sku < 0) throw new Error('The file needs a "SKU" column. Export the list first to get the right columns.');
  return body
    .filter((r) => r.some((c) => c.trim()))
    .map((r) => ({
      sku: r[col.sku] ?? "",
      fixedPrice: cell(r[col.fixed], 100),
      minQty: cell(r[col.min], 1),
      step: cell(r[col.step], 1),
      hidden: /^(yes|true|1)$/i.test((r[col.hidden] ?? "").trim()),
      breaks: Array.from({ length: SLABS }, (_, n) => ({ minQty: cell(r[at(`Slab ${n + 1} quantity`)], 1), unitPrice: cell(r[at(`Slab ${n + 1} price`)], 100) }))
        .filter((b): b is { minQty: number; unitPrice: number } => b.minQty !== null && b.unitPrice !== null),
    }));
}
