import { toCsv } from "./csv.ts";

/** The price list file: one row per variant, matched by SKU. Prices are in rupees. */
const SLABS = 5;
export const PRICE_CSV_HEADER = ["SKU", "Product", "Variant", "Product price", "Fixed price", "Minimum quantity", "Step", "Hidden", "Quantity override", ...Array.from({ length: SLABS }, (_, i) => [`Slab ${i + 1} quantity`, `Slab ${i + 1} price`]).flat()];

export interface PriceCsvItem {
  sku: string | null;
  productTitle: string;
  variantTitle: string;
  basePrice: number;
  fixedPrice: number | null;
  minQty: number | null;
  step: number | null;
  hidden: boolean;
  ignoreStock: boolean;
  breaks: Array<{ minQty: number; unitPrice: number }>;
}

const rupee = (minor: number | null) => (minor === null ? "" : (minor / 100).toFixed(2));

export function priceCsv(items: readonly PriceCsvItem[]): string {
  return toCsv(
    PRICE_CSV_HEADER,
    items.map((i) => [
      i.sku ?? "", i.productTitle, i.variantTitle, rupee(i.basePrice), rupee(i.fixedPrice), String(i.minQty ?? ""), String(i.step ?? ""), i.hidden ? "yes" : "", i.ignoreStock ? "yes" : "",
      ...Array.from({ length: SLABS }, (_, n) => [String(i.breaks[n]?.minQty ?? ""), rupee(i.breaks[n]?.unitPrice ?? null)]).flat(),
    ]),
  );
}

export interface PriceCsvRow {
  sku: string;
  /** A field left out means the file has no such column: the list keeps what it has. Null means a blank cell: cleared. */
  fixedPrice?: number | null;
  minQty?: number | null;
  step?: number | null;
  hidden?: boolean;
  ignoreStock?: boolean;
  breaks?: Array<{ minQty: number; unitPrice: number }>;
  /** A cell that could not be read; the server reports it against this row. */
  problem?: string;
}

export function priceRows(rows: string[][]): PriceCsvRow[] {
  const [header, ...body] = rows;
  const at = (name: string) => (header ?? []).findIndex((h) => h.trim().toLowerCase() === name.toLowerCase());
  const col = { sku: at("SKU"), fixed: at("Fixed price"), min: at("Minimum quantity"), step: at("Step"), hidden: at("Hidden"), ignore: at("Quantity override") };
  if (col.sku < 0) throw new Error('The file needs a "SKU" column. Export the list first to get the right columns.');
  const slabs = Array.from({ length: SLABS }, (_, n) => ({ qty: at(`Slab ${n + 1} quantity`), price: at(`Slab ${n + 1} price`) }));
  const hasSlabs = slabs.some((s) => s.qty >= 0 || s.price >= 0);
  return body
    .filter((r) => r.some((c) => c.trim()))
    .map((r) => {
      const problems: string[] = [];
      /** Blank is "not set"; anything else must be a number of zero or more (a whole one for quantities). */
      const num = (index: number, label: string, money: boolean): number | null => {
        const text = (r[index] ?? "").replaceAll(",", "").replaceAll("₹", "").trim();
        if (!text) return null;
        const n = Number(text);
        if (!Number.isFinite(n) || n < 0) problems.push(`${label} "${text}" is not a number`);
        else if (!money && (!Number.isInteger(n) || n < 1 || n > 100_000)) problems.push(`${label} must be a whole number from 1 to 100000`);
        else return Math.round(money ? n * 100 : n);
        return null;
      };
      const row: PriceCsvRow = { sku: (r[col.sku] ?? "").slice(0, 100) };
      if (col.fixed >= 0) row.fixedPrice = num(col.fixed, "Fixed price", true);
      if (col.min >= 0) row.minQty = num(col.min, "Minimum quantity", false);
      if (col.step >= 0) row.step = num(col.step, "Step", false);
      if (col.hidden >= 0) {
        const text = (r[col.hidden] ?? "").trim().toLowerCase();
        if (["yes", "true", "1"].includes(text)) row.hidden = true;
        else if (["", "no", "false", "0"].includes(text)) row.hidden = false;
        else problems.push(`Hidden must be yes or no, not "${text}"`);
      }
      if (col.ignore >= 0) {
        const text = (r[col.ignore] ?? "").trim().toLowerCase();
        if (["yes", "true", "1"].includes(text)) row.ignoreStock = true;
        else if (["", "no", "false", "0"].includes(text)) row.ignoreStock = false;
        else problems.push(`Quantity override must be yes or no, not "${text}"`);
      }
      if (hasSlabs) {
        row.breaks = [];
        slabs.forEach((slab, n) => {
          const before = problems.length;
          const minQty = slab.qty >= 0 ? num(slab.qty, `Slab ${n + 1} quantity`, false) : null;
          const unitPrice = slab.price >= 0 ? num(slab.price, `Slab ${n + 1} price`, true) : null;
          if (minQty !== null && unitPrice !== null) row.breaks?.push({ minQty, unitPrice });
          else if ((minQty !== null || unitPrice !== null) && problems.length === before) problems.push(`Slab ${n + 1} needs both a quantity and a price`);
        });
      }
      if (problems.length) row.problem = problems.join("; ").slice(0, 300);
      return row;
    });
}
