import { and, asc, desc, eq } from "drizzle-orm";
import PDFDocument from "pdfkit";
import { schema, withTenant, type Db } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { readStoreConfig } from "../admin/store-config.ts";
import { resolveDriverForMediaRow } from "../media/connection.ts";
import { pdfAmount } from "../saas/invoice-pdf.ts";
import { GST_STATE_CODES } from "./gst-validation.ts";
import { calculateGstLineItem, type InvoiceTotals, type TaxLineCalculation } from "./invoices.ts";

/**
 * PDF of a store's GST invoice or credit note for a customer order (PLAN §15), laid out around the particulars of
 * CGST Rule 46. Rendered on demand: amounts come from the invoice row, names and addresses from the order and settings.
 */

export interface InvoiceParty {
  name: string;
  /** Second name line, such as the contact person of a business buyer. */
  attention?: string | null | undefined;
  address: string[];
  state: string | null;
  email: string | null;
  phone: string | null;
  gstin: string | null;
}

export type InvoiceLine = TaxLineCalculation & { variantTitle?: string | null | undefined };

export interface OrderInvoicePdfData {
  number: string;
  type: string;
  issuedAt: Date;
  orderNumber: string;
  orderDate: Date;
  paymentMethod: string | null;
  currency: string;
  /** Number of the original when this is an extra invoice issued before one-per-order was enforced. */
  duplicateOf: string | null;
  originalNumber: string | null;
  placeOfSupply: string | null;
  /** PNG bytes of the store's logo, when one is set and could be read. */
  logo: Buffer | null;
  /** PNG bytes of the signature set in tax settings. */
  signature: Buffer | null;
  seller: InvoiceParty & { website: string | null };
  billTo: InvoiceParty;
  shipTo: InvoiceParty;
  totals: InvoiceTotals;
  lines: InvoiceLine[];
}

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

function addressLines(value: unknown): string[] {
  const a = record(value);
  const join = (...values: unknown[]) => values.map(text).filter(Boolean).join(", ");
  const country = text(a["country"]) ?? text(a["countryCode"]);
  return [
    join(a["line1"] ?? a["addressLine1"]),
    join(a["line2"] ?? a["addressLine2"]),
    join(a["city"], a["state"], a["pincode"]),
    country === "IN" ? "India" : (country ?? ""),
  ].filter(Boolean);
}

/** Seller block: the street, then "City, State, Country, Pincode". */
function sellerAddressLines(value: unknown): string[] {
  const a = record(value);
  const join = (...values: unknown[]) => values.map(text).filter(Boolean).join(", ");
  const country = text(a["country"]) ?? text(a["countryCode"]);
  return [join(a["line1"] ?? a["addressLine1"], a["line2"] ?? a["addressLine2"]), join(a["city"], a["state"], country === "IN" ? "India" : country, a["pincode"])].filter(Boolean);
}

/** "West Bengal (19)": Rule 46 asks for the state name and its GST code. */
export function stateWithCode(state: string | null): string | null {
  if (!state) return null;
  const wanted = state.trim().toLowerCase();
  const code = Object.entries(GST_STATE_CODES).find(([, name]) => name.toLowerCase() === wanted)?.[0];
  return code ? `${state.trim()} (${code})` : state.trim();
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function words(n: number): string {
  if (n < 20) return ONES[n] ?? "";
  if (n < 100) return [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join(" ");
  const [size, name] = n >= 10_000_000 ? [10_000_000, "Crore"] : n >= 100_000 ? [100_000, "Lakh"] : n >= 1000 ? [1000, "Thousand"] : [100, "Hundred"];
  return [words(Math.floor(n / (size as number))), name, words(n % (size as number))].filter(Boolean).join(" ");
}

/** Amount in words, Indian numbering. */
export function rupeesInWords(paise: number): string {
  const value = Math.abs(Math.round(paise));
  const rupees = Math.floor(value / 100);
  const rest = value % 100;
  return `Rupees ${words(rupees) || "Zero"}${rest ? ` and ${words(rest)} Paise` : ""} Only`;
}

/** A logo or signature as PNG (PDFs cannot embed WebP or SVG). A missing or unreadable file never blocks the invoice. */
async function loadImage(db: Db, row: { storageKey: string; storageConnectionId: string | null }): Promise<Buffer | null> {
  try {
    const driver = await resolveDriverForMediaRow(db, row.storageConnectionId);
    const bytes = await driver?.get(row.storageKey);
    if (!bytes) return null;
    const sharp = (await import("sharp")).default;
    return await sharp(bytes).resize({ width: 480, height: 160, fit: "inside", withoutEnlargement: true }).png().toBuffer();
  } catch {
    return null;
  }
}

/** Null when the invoice does not exist in this store. */
export async function loadOrderInvoicePdfData(rt: Runtime, ctx: TenantContext, invoiceId: string): Promise<OrderInvoicePdfData | null> {
  assertPermission(ctx, "orders.read");
  const found = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [inv] = await tx
      .select()
      .from(schema.invoices)
      .where(and(eq(schema.invoices.tenantId, ctx.tenantId), eq(schema.invoices.id, invoiceId)))
      .limit(1);
    if (!inv) return null;
    const [order] = await tx
      .select()
      .from(schema.orders)
      .where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, inv.orderId)))
      .limit(1);
    if (!order) return null;

    const siblings = await tx
      .select({ id: schema.invoices.id, number: schema.invoices.number, type: schema.invoices.type })
      .from(schema.invoices)
      .where(and(eq(schema.invoices.tenantId, ctx.tenantId), eq(schema.invoices.orderId, inv.orderId)))
      .orderBy(asc(schema.invoices.createdAt), asc(schema.invoices.number));
    const first = siblings.find((s) => s.type === "invoice");

    const [settings] = await tx.select().from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, ctx.tenantId)).limit(1);
    const items = await tx
      .select()
      .from(schema.orderItems)
      .where(and(eq(schema.orderItems.tenantId, ctx.tenantId), eq(schema.orderItems.orderId, inv.orderId)));
    const totals = inv.totals as unknown as InvoiceTotals & { lines?: TaxLineCalculation[] };

    let lines = totals.lines;
    if (!lines) {
      // Invoices issued before lines were snapshotted: rebuild them from the order's own item snapshots.
      const config = await readStoreConfig(tx);
      const returned = inv.returnId
        ? new Map(
            (
              await tx
                .select({ orderItemId: schema.returnItems.orderItemId, quantity: schema.returnItems.quantity })
                .from(schema.returnItems)
                .where(and(eq(schema.returnItems.tenantId, ctx.tenantId), eq(schema.returnItems.returnId, inv.returnId)))
            ).map((r) => [r.orderItemId, r.quantity]),
          )
        : null;
      lines = items.flatMap((it) => {
        const quantity = returned ? (returned.get(it.id) ?? 0) : it.quantity;
        if (quantity <= 0) return [];
        return [
          calculateGstLineItem({
            orderItemId: it.id,
            variantId: it.variantId,
            sku: it.sku,
            productTitle: it.productTitle,
            hsn: it.hsn,
            quantity,
            unitPrice: it.unitPrice,
            discountAmount: Math.round((it.discountAmount * quantity) / Math.max(1, it.quantity)),
            taxRateBps: it.taxRateBps || 1800,
            pricesIncludeTax: config.tax.pricesIncludeTax,
            isInterState: totals.isInterState,
          }),
        ];
      });
    }

    const [intent] = await tx
      .select({ provider: schema.paymentIntents.provider })
      .from(schema.paymentIntents)
      .where(and(eq(schema.paymentIntents.tenantId, ctx.tenantId), eq(schema.paymentIntents.orderId, order.id)))
      .orderBy(desc(schema.paymentIntents.createdAt))
      .limit(1);
    const [domain] = await tx
      .select({ hostname: schema.domains.hostname })
      .from(schema.domains)
      .where(and(eq(schema.domains.tenantId, ctx.tenantId), eq(schema.domains.status, "active")))
      .orderBy(desc(schema.domains.isPrimary), asc(schema.domains.createdAt))
      .limit(1);
    const [logo] = await tx
      .select({ storageKey: schema.media.storageKey, storageConnectionId: schema.media.storageConnectionId })
      .from(schema.brandSettings)
      .innerJoin(schema.media, and(eq(schema.media.tenantId, schema.brandSettings.tenantId), eq(schema.media.id, schema.brandSettings.logoMediaId)))
      .where(eq(schema.brandSettings.tenantId, ctx.tenantId))
      .limit(1);

    const signatureId = text(record(record(settings?.checkout)["tax"])["signatureMediaId"]);
    const [signature] = signatureId
      ? await tx
          .select({ storageKey: schema.media.storageKey, storageConnectionId: schema.media.storageConnectionId })
          .from(schema.media)
          .where(and(eq(schema.media.tenantId, ctx.tenantId), eq(schema.media.id, signatureId)))
          .limit(1)
      : [];

    const shipping = record(order.shippingAddress);
    const billing = record(order.billingAddress ?? order.shippingAddress);
    const personOf = (a: Record<string, unknown>) => text(a["fullName"]) ?? text(a["name"]);
    const party = (a: Record<string, unknown>, gstin: string | null): InvoiceParty => {
      const company = text(a["companyName"]);
      return {
        name: company ?? personOf(a) ?? personOf(shipping) ?? order.email,
        attention: company ? (personOf(a) ?? personOf(shipping)) : null,
        // A billing block saved with only a company name and GSTIN uses the delivery address.
        address: addressLines(text(a["addressLine1"]) || text(a["line1"]) ? a : shipping),
        state: stateWithCode(text(a["state"]) ?? text(shipping["state"])),
        email: text(a["email"]) ?? text(order.email),
        phone: text(a["phone"]) ?? text(order.phone),
        gstin,
      };
    };
    const variants = new Map(items.map((it) => [it.id, it.variantTitle]));
    const sellerAddress = record(settings?.address);

    const data: Omit<OrderInvoicePdfData, "logo" | "signature"> = {
      number: inv.number,
      type: inv.type,
      issuedAt: inv.issuedAt,
      orderNumber: order.number,
      orderDate: order.placedAt,
      paymentMethod: intent ? (intent.provider === "cod" ? "Cash on delivery" : "Prepaid") : null,
      currency: order.currency ?? "INR",
      duplicateOf: inv.type === "invoice" && first && first.id !== inv.id ? first.number : null,
      originalNumber: siblings.find((s) => s.id === inv.parentInvoiceId)?.number ?? null,
      placeOfSupply: stateWithCode(inv.placeOfSupplyState),
      seller: {
        name: settings?.legalName || settings?.storeName || "Store",
        address: sellerAddressLines(sellerAddress),
        state: stateWithCode(text(sellerAddress["state"])),
        email: text(settings?.supportEmail),
        phone: text(settings?.supportPhone),
        gstin: inv.sellerGstin,
        website: domain?.hostname ?? null,
      },
      billTo: party(billing, inv.buyerGstin),
      shipTo: party(shipping, null),
      totals,
      lines: lines.map((l) => ({ ...l, variantTitle: variants.get(l.orderItemId) ?? null })),
    };
    return { data, logo: logo ?? null, signature: signature ?? null };
  });
  if (!found) return null;
  // Read the file outside the transaction: storage can be slow.
  const image = (row: typeof found.logo) => (row ? loadImage(rt._db.db, row) : null);
  return { ...found.data, logo: await image(found.logo), signature: await image(found.signature) };
}

export function renderOrderInvoicePdf(d: OrderInvoicePdfData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 40, info: { Title: `Invoice ${d.number}`, Author: d.seller.name } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const left = 40;
    const right = 555;
    const width = right - left;
    const bottom = 790;
    const ink = "#111111";
    const muted = "#5f6368";
    const rule = "#d9dcdf";
    const band = "#f2f4f3";
    // Credit notes are stored with negative amounts; the document states them as positive credits.
    const money = (minor: number) => pdfAmount(Math.abs(minor), d.currency);
    const plain = (minor: number) => money(minor).replace(/^(Rs\.|[A-Z]{3}) /, "");
    const date = (x: Date) => x.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
    const inr = d.currency.toUpperCase() === "INR";
    const creditNote = d.type === "credit_note";
    // Only a GST registered seller may call the document a tax invoice.
    const registered = Boolean(d.seller.gstin);
    const t = d.totals;
    let y = 40;

    const line = (value: string, x: number, w: number, o: { bold?: boolean; size?: number; color?: string; align?: "left" | "right" } = {}) => {
      doc.font(o.bold ? "Helvetica-Bold" : "Helvetica").fontSize(o.size ?? 9).fillColor(o.color ?? ink);
      doc.text(value, x, y, { width: w, align: o.align ?? "left" });
      y = doc.y + 1;
    };
    const divider = () => {
      doc.moveTo(left, y).lineTo(right, y).lineWidth(0.7).strokeColor(rule).stroke();
    };
    const ensure = (height: number, onNewPage?: () => void) => {
      if (y + height <= bottom) return;
      doc.addPage();
      y = 40;
      onNewPage?.();
    };

    // Row 1: logo (left), title (right)
    const title = creditNote ? "CREDIT NOTE" : registered ? "TAX INVOICE" : "INVOICE";
    line(title, 320, right - 320, { bold: true, size: 20, align: "right" });
    if (!creditNote) line("Original for recipient", 320, right - 320, { color: muted, size: 8, align: "right" });
    if (d.duplicateOf) line(`DUPLICATE: the invoice for this order is ${d.duplicateOf}`, 320, right - 320, { bold: true, color: "#b00020", align: "right" });
    let headEnd = y;
    if (d.logo) {
      try {
        doc.image(d.logo, left, 40, { fit: [160, 56] });
        headEnd = Math.max(headEnd, 96);
      } catch {
        // an image pdfkit cannot read is left out
      }
    }

    // Row 2: seller (left), document details (right)
    const rowTop = headEnd + 8;
    y = rowTop;
    line(d.seller.name, left, 270, { bold: true, size: 12 });
    for (const a of d.seller.address) line(a, left, 270);
    if (d.seller.email) line(`Email: ${d.seller.email}`, left, 270);
    if (d.seller.phone) line(`Phone: ${d.seller.phone}`, left, 270);
    if (d.seller.website) line(`Website: ${d.seller.website}`, left, 270);
    if (d.seller.gstin) {
      line(`GSTIN: ${d.seller.gstin}`, left, 270, { bold: true });
      line(`PAN: ${d.seller.gstin.slice(2, 12)}`, left, 270);
    }
    const sellerEnd = y;

    const meta: Array<[string, string]> = [[creditNote ? "Credit note no." : "Invoice no.", d.number], [creditNote ? "Date" : "Invoice date", date(d.issuedAt)]];
    if (d.originalNumber) meta.push(["Against invoice", d.originalNumber]);
    meta.push(["Order no.", d.orderNumber], ["Order date", date(d.orderDate)]);
    if (d.placeOfSupply && inr) meta.push(["Place of supply", d.placeOfSupply]);
    if (d.paymentMethod) meta.push(["Payment", d.paymentMethod]);
    if (registered) meta.push(["Reverse charge", "No"]);
    // Labels, colons and values in three aligned columns, the block ending at the right margin.
    const labelWidth = Math.max(...meta.map(([label]) => doc.font("Helvetica").fontSize(9).widthOfString(label)));
    const valueWidth = Math.min(160, Math.ceil(Math.max(...meta.map(([, value]) => doc.font("Helvetica-Bold").fontSize(9).widthOfString(value)))) + 1);
    const valueX = right - valueWidth;
    const labelX = valueX - labelWidth - 14;
    y = rowTop;
    for (const [label, value] of meta) {
      const at = y;
      line(label, labelX, labelWidth + 2, { color: muted });
      y = at;
      line(":", valueX - 9, 6, { color: muted });
      y = at;
      line(value, valueX, valueWidth, { bold: true });
      y += 2;
    }

    // Billed to and shipped to, always both
    y = Math.max(sellerEnd, y) + 10;
    divider();
    const top = y + 10;
    const block = (heading: string, p: InvoiceParty, x: number, align: "left" | "right"): number => {
      y = top;
      line(heading, x, 245, { bold: true, size: 8, color: muted, align });
      y += 2;
      line(p.name, x, 245, { bold: true, size: 10, align });
      if (p.attention) line(`Attn: ${p.attention}`, x, 245, { align });
      for (const a of p.address) line(a, x, 245, { align });
      if (p.state && inr) line(`State: ${p.state}`, x, 245, { align });
      if (p.phone) line(`Phone: ${p.phone}`, x, 245, { align });
      if (p.email) line(`Email: ${p.email}`, x, 245, { align });
      if (p.gstin) line(`GSTIN: ${p.gstin}`, x, 245, { bold: true, align });
      return y;
    };
    const billEnd = block("BILLED TO", d.billTo, left, "left");
    const shipEnd = block("SHIPPED TO", d.shipTo, right - 245, "right");
    y = Math.max(billEnd, shipEnd) + 12;

    // Items
    const columns = [
      { title: "#", x: left + 4, w: 14, align: "left" as const },
      { title: "Item", x: 60, w: 160, align: "left" as const },
      { title: "HSN", x: 228, w: 44, align: "left" as const },
      { title: "Qty", x: 278, w: 22, align: "left" as const },
      { title: "Rate", x: 308, w: 48, align: "left" as const },
      { title: "Discount", x: 362, w: 46, align: "left" as const },
      { title: "Taxable", x: 414, w: 50, align: "left" as const },
      { title: "GST %", x: 468, w: 28, align: "left" as const },
      { title: "Amount", x: 500, w: right - 504, align: "right" as const },
    ];
    const header = () => {
      doc.rect(left, y, width, 20).fill(band);
      doc.font("Helvetica-Bold").fontSize(8).fillColor(ink);
      for (const c of columns) doc.text(c.title, c.x, y + 6, { width: c.w, align: c.align });
      y += 26;
    };
    const row = (cells: string[], detail?: string) => {
      doc.font("Helvetica").fontSize(8.5);
      const heights = columns.map((c, i) => doc.heightOfString(cells[i] ?? "", { width: c.w }));
      const main = heights[1] ?? 0;
      const extra = detail ? doc.fontSize(7.5).heightOfString(detail, { width: columns[1]?.w ?? 160 }) + 2 : 0;
      const height = Math.max(...heights, main + extra);
      ensure(height + 8, header);
      doc.font("Helvetica").fontSize(8.5).fillColor(ink);
      columns.forEach((c, i) => doc.text(cells[i] ?? "", c.x, y, { width: c.w, align: c.align }));
      if (detail) doc.fontSize(7.5).fillColor(muted).text(detail, columns[1]?.x ?? 60, y + main + 2, { width: columns[1]?.w ?? 160 });
      y += height + 4;
      divider();
      y += 4;
    };
    header();
    d.lines.forEach((l, i) => {
      const detail = [l.variantTitle && l.variantTitle !== "Default" ? l.variantTitle : null, l.sku ? `SKU: ${l.sku}` : null].filter(Boolean).join(" | ");
      row(
        [String(i + 1), l.productTitle, l.hsn ?? "-", String(l.quantity), plain(l.unitPrice), l.discountAmount ? plain(l.discountAmount) : "-", plain(l.taxableAmount), `${l.taxRateBps / 100}`, plain(l.lineTotal)],
        detail,
      );
    });
    const shippingTax = Math.abs(t.shippingCgst + t.shippingSgst + t.shippingIgst);
    const shippingRate = shippingTax && t.shippingTaxable ? Math.round((shippingTax * 100) / Math.abs(t.shippingTaxable)) : 0;
    if (t.shippingTotal !== 0) {
      row(["", "Shipping and handling", "-", "", "", "", plain(t.shippingTaxable), `${shippingRate}`, money(Math.abs(t.shippingTaxable) + shippingTax).replace(/^(Rs\.|[A-Z]{3}) /, "")]);
    }

    // Totals (right); the amount in words (left) ends level with the last tax row
    ensure(120);
    const total = (label: string, value: number) => {
      const at = y;
      line(label, 360, 100);
      y = at;
      line(money(value), 450, right - 454, { align: "right" });
      y += 4;
    };
    // Line amounts are already net of discounts; this row only says how much was taken off.
    if (t.discountTotal !== 0) total("Discount applied", t.discountTotal);
    total("Taxable value", t.taxableAmount);
    if (t.isInterState) total("IGST", t.igst);
    else {
      total("CGST", t.cgst);
      total("SGST", t.sgst);
    }
    const taxEnd = y - 4;
    if (inr) {
      const words = rupeesInWords(t.grandTotal);
      const height = doc.font("Helvetica").fontSize(9).heightOfString(words, { width: 280 });
      const after = y;
      y = taxEnd - height - 12;
      line("AMOUNT IN WORDS", left, 280, { bold: true, size: 8, color: muted });
      line(words, left, 280);
      y = Math.max(after, y);
    }

    // The invoice total in its own band between two rules
    divider();
    doc.rect(left, y + 1, width, 26).fill(band);
    const totalAt = y + 9;
    doc.font("Helvetica-Bold").fontSize(11).fillColor(ink);
    doc.text(creditNote ? "Total credit" : "Total", 360, totalAt, { width: 100 });
    doc.text(money(t.grandTotal), 450, totalAt, { width: right - 454, align: "right" });
    y += 28;
    divider();

    // Declaration, with the signatory block under it
    ensure(112);
    y += 10;
    line("DECLARATION", left, 300, { bold: true, size: 8, color: muted });
    line("We declare that this document shows the actual price of the goods described and that all particulars are true and correct.", left, 300, { size: 8 });
    if (!registered) line("The seller has not provided a GSTIN.", left, 300, { size: 8 });
    y += 8;
    line(`For ${d.seller.name}`, left, 300, { bold: true });
    if (d.signature) {
      try {
        doc.image(d.signature, left, y + 2, { fit: [140, 34], valign: "center" });
      } catch {
        // an image pdfkit cannot read leaves the space for a pen signature
      }
    }
    y += d.signature ? 39 : 32;
    line("Authorised signatory", left, 300, { size: 8, color: muted });

    // Pinned to the foot of the last page
    y = bottom - 2;
    line("This is a computer generated document.", left, width, { size: 7.5, color: muted });
    doc.end();
  });
}
