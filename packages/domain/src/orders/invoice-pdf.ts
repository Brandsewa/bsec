import { and, asc, eq } from "drizzle-orm";
import PDFDocument from "pdfkit";
import { schema, withTenant } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { readStoreConfig } from "../admin/store-config.ts";
import { pdfAmount } from "../saas/invoice-pdf.ts";
import { calculateGstLineItem, type InvoiceTotals, type TaxLineCalculation } from "./invoices.ts";

/**
 * PDF of a store's GST invoice or credit note for a customer order (PLAN §15). Rendered on demand from the invoice row,
 * so nothing is stored and the document always matches the database.
 */

export interface OrderInvoicePdfData {
  number: string;
  type: string;
  issuedAt: Date;
  orderNumber: string;
  currency: string;
  /** Number of the original when this is an extra invoice issued before one-per-order was enforced. */
  duplicateOf: string | null;
  originalNumber: string | null;
  sellerGstin: string | null;
  buyerGstin: string | null;
  placeOfSupply: string | null;
  seller: { name: string; address: string[] };
  buyer: { name: string; address: string[] };
  totals: InvoiceTotals;
  lines: TaxLineCalculation[];
}

function addressLines(value: unknown): string[] {
  const a = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const pick = (...keys: string[]) => keys.map((k) => a[k]).filter((v): v is string => typeof v === "string" && v.trim() !== "").join(", ");
  return [pick("line1", "addressLine1"), pick("line2", "addressLine2"), pick("city", "state", "pincode"), pick("country")].filter(Boolean);
}

/** Null when the invoice does not exist in this store. */
export async function loadOrderInvoicePdfData(rt: Runtime, ctx: TenantContext, invoiceId: string): Promise<OrderInvoicePdfData | null> {
  assertPermission(ctx, "orders.read");
  return await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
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
    const totals = inv.totals as unknown as InvoiceTotals & { lines?: TaxLineCalculation[] };

    let lines = totals.lines;
    if (!lines) {
      // Invoices issued before lines were snapshotted: rebuild them from the order's own item snapshots.
      const config = await readStoreConfig(tx);
      const items = await tx
        .select()
        .from(schema.orderItems)
        .where(and(eq(schema.orderItems.tenantId, ctx.tenantId), eq(schema.orderItems.orderId, inv.orderId)));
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

    const billing = (order.billingAddress ?? order.shippingAddress ?? {}) as Record<string, unknown>;
    const buyerName = [billing["companyName"], billing["fullName"], billing["name"]].find((v): v is string => typeof v === "string" && v.length > 0);

    return {
      number: inv.number,
      type: inv.type,
      issuedAt: inv.issuedAt,
      orderNumber: order.number,
      currency: order.currency ?? "INR",
      duplicateOf: inv.type === "invoice" && first && first.id !== inv.id ? first.number : null,
      originalNumber: siblings.find((s) => s.id === inv.parentInvoiceId)?.number ?? null,
      sellerGstin: inv.sellerGstin,
      buyerGstin: inv.buyerGstin,
      placeOfSupply: inv.placeOfSupplyState,
      seller: { name: settings?.legalName || settings?.storeName || "Store", address: addressLines(settings?.address) },
      buyer: { name: buyerName ?? order.email ?? "Customer", address: addressLines(billing) },
      totals,
      lines,
    };
  });
}

export function renderOrderInvoicePdf(d: OrderInvoicePdfData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 48, info: { Title: `Invoice ${d.number}`, Author: d.seller.name } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const left = 48;
    const right = 547;
    const width = right - left;
    // Credit notes are stored with negative amounts; the document states them as positive credits.
    const money = (minor: number) => pdfAmount(Math.abs(minor), d.currency);
    const gst = d.currency.toUpperCase() === "INR";
    const creditNote = d.type === "credit_note";

    doc.font("Helvetica-Bold").fontSize(18).text(creditNote ? "CREDIT NOTE" : gst && d.sellerGstin ? "TAX INVOICE" : "INVOICE", left, 48);
    if (d.duplicateOf) {
      doc.font("Helvetica-Bold").fontSize(10).fillColor("#b00020").text(`DUPLICATE: the invoice for this order is ${d.duplicateOf}`, left, 72);
      doc.fillColor("#000000");
    }

    doc.font("Helvetica-Bold").fontSize(11).text(d.seller.name, left, 92, { width: 260 });
    doc.font("Helvetica").fontSize(9);
    for (const line of d.seller.address) doc.text(line, { width: 260 });
    if (d.sellerGstin) doc.text(`GSTIN: ${d.sellerGstin}`);
    const sellerEnd = doc.y;

    const meta = [
      `${creditNote ? "Credit note" : "Invoice"} no: ${d.number}`,
      `Date: ${d.issuedAt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}`,
      `Order: ${d.orderNumber}`,
      ...(d.originalNumber ? [`Against invoice: ${d.originalNumber}`] : []),
      ...(gst && d.placeOfSupply ? [`Place of supply: ${d.placeOfSupply}`] : []),
    ];
    let metaY = 92;
    for (const line of meta) {
      doc.text(line, 330, metaY, { width: right - 330, align: "right" });
      metaY = doc.y;
    }

    let y = Math.max(sellerEnd, metaY) + 16;
    doc.moveTo(left, y).lineTo(right, y).strokeColor("#cccccc").stroke();
    doc.font("Helvetica-Bold").fontSize(9).fillColor("#555555").text("BILLED TO", left, y + 10);
    doc.fillColor("#000000").fontSize(11).text(d.buyer.name, left, y + 25, { width: 300 });
    doc.font("Helvetica").fontSize(9);
    for (const line of d.buyer.address) doc.text(line, { width: 300 });
    if (d.buyerGstin) doc.text(`GSTIN: ${d.buyerGstin}`);
    y = doc.y + 18;

    const columns = [
      { title: "Item", x: left + 6, w: 170, align: "left" as const },
      { title: "HSN", x: 228, w: 50, align: "left" as const },
      { title: "Qty", x: 280, w: 28, align: "right" as const },
      { title: "Taxable", x: 312, w: 80, align: "right" as const },
      { title: "GST %", x: 396, w: 40, align: "right" as const },
      { title: "Amount", x: 440, w: right - 446, align: "right" as const },
    ];
    const header = () => {
      doc.rect(left, y, width, 20).fill("#f2f4f3");
      doc.fillColor("#000000").font("Helvetica-Bold").fontSize(9);
      for (const c of columns) doc.text(c.title, c.x, y + 6, { width: c.w, align: c.align });
      y += 26;
      doc.font("Helvetica");
    };
    const row = (cells: string[]) => {
      const height = Math.max(...columns.map((c, i) => doc.heightOfString(cells[i] ?? "", { width: c.w })));
      if (y + height > 760) {
        doc.addPage();
        y = 48;
        header();
      }
      columns.forEach((c, i) => doc.text(cells[i] ?? "", c.x, y, { width: c.w, align: c.align }));
      y += height + 8;
    };
    header();
    for (const l of d.lines) {
      row([l.productTitle, l.hsn ?? "-", String(l.quantity), money(l.taxableAmount), `${l.taxRateBps / 100}`, money(l.lineTotal)]);
    }
    const t = d.totals;
    if (t.shippingTotal !== 0) {
      const shippingTax = t.shippingCgst + t.shippingSgst + t.shippingIgst;
      row(["Shipping", "-", "", money(t.shippingTaxable), "", money(t.shippingTaxable + shippingTax)]);
    }

    if (y > 660) {
      doc.addPage();
      y = 48;
    }
    doc.moveTo(330, y).lineTo(right, y).strokeColor("#cccccc").stroke();
    y += 8;
    const total = (label: string, value: number, bold = false) => {
      doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(10).text(label, 330, y, { width: 100 });
      doc.text(money(value), 430, y, { width: right - 430, align: "right" });
      y += 18;
    };
    total("Taxable value", t.taxableAmount);
    if (t.isInterState) total("IGST", t.igst);
    else {
      total("CGST", t.cgst);
      total("SGST", t.sgst);
    }
    total(creditNote ? "Total credit" : "Total", t.grandTotal, true);

    doc.font("Helvetica").fontSize(8).fillColor("#666666").text("This is a computer generated document and needs no signature.", left, 780, { width, lineBreak: false });
    doc.end();
  });
}
