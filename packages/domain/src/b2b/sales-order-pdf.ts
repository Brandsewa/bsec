import { eq } from "drizzle-orm";
import PDFDocument from "pdfkit";
import { schema, withTenant } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { readStoreConfig } from "../admin/store-config.ts";
import { pdfAmount } from "../saas/invoice-pdf.ts";
import { addressLines } from "../orders/invoice-pdf.ts";
import { getBuyerB2bOrder } from "./buyer.ts";
import { bad, dbOf } from "./common.ts";
import type { Buyer } from "./companies.ts";

/**
 * The sales order as the buyer can save or forward it. It is an offer, not a tax invoice: the GST invoice is issued at
 * dispatch (plan section 2.4).
 */
export async function salesOrderPdf(rt: Runtime, tenantId: string, buyer: Buyer, id: string): Promise<{ pdf: Buffer; number: string }> {
  const order = await getBuyerB2bOrder(rt, tenantId, buyer, id);
  if (!order.priced) throw bad("The seller has not sent a sales order yet");
  const { store, gstin } = await withTenant(dbOf(rt), tenantId, async (tx) => {
    const [row] = await tx.select().from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, tenantId)).limit(1);
    return { store: row, gstin: (await readStoreConfig(tx)).tax.gstin };
  });
  const money = (minor: number) => pdfAmount(minor, order.currency);
  const date = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
  const seller = store?.legalName || store?.storeName || "Store";

  const pdf = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 40, bufferPages: true, info: { Title: `Sales order ${order.number}`, Author: seller } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const write = (value: string, o: { bold?: boolean; size?: number; align?: "left" | "right" } = {}) =>
      doc.font(o.bold ? "Helvetica-Bold" : "Helvetica").fontSize(o.size ?? 9).text(value, 40, doc.y, { width: 515, align: o.align ?? "left" });

    write("SALES ORDER", { bold: true, size: 18, align: "right" });
    write(seller, { bold: true, size: 12 });
    for (const line of addressLines(store?.address)) write(line);
    if (gstin) write(`GSTIN: ${gstin}`);
    doc.moveDown();
    write(`Sales order ${order.number}${order.version > 1 ? ` (revision ${order.version})` : ""}`, { bold: true });
    write(`Date: ${date(order.createdAt)}`);
    if (order.validUntil) write(`Valid until: ${date(order.validUntil)}`);
    if (order.buyerPoNumber) write(`Your PO number: ${order.buyerPoNumber}`);
    doc.moveDown();
    write("Deliver to", { bold: true });
    write(buyer.company.name);
    if (buyer.company.gstin) write(`GSTIN: ${buyer.company.gstin}`);
    for (const line of addressLines(order.shippingAddress)) write(line);
    doc.moveDown();

    const draw = (cells: [string, string, string, string], bold: boolean) => {
      const y = doc.y;
      doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(9);
      doc.text(cells[0], 40, y, { width: 270 });
      const next = doc.y;
      doc.text(cells[1], 315, y, { width: 40, align: "right" });
      doc.text(cells[2], 360, y, { width: 90, align: "right" });
      doc.text(cells[3], 455, y, { width: 100, align: "right" });
      doc.y = Math.max(next, doc.y) + 3;
    };
    const heading: [string, string, string, string] = ["Item", "Qty", "Rate", "Amount"];
    // A row is never split: the whole of it, however tall, moves to the next page under a repeated heading.
    const row = (cells: [string, string, string, string], bold = false) => {
      doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(9);
      if (doc.y + doc.heightOfString(cells[0], { width: 270 }) > 780) {
        doc.addPage();
        draw(heading, true);
      }
      draw(cells, bold);
    };
    draw(heading, true);
    for (const l of order.lines) {
      if (l.quantity === 0) continue;
      const name = l.variantTitle && l.variantTitle !== "Default Title" ? `${l.productTitle} (${l.variantTitle})` : l.productTitle;
      row([l.sku ? `${name} [${l.sku}]` : name, String(l.quantity), l.unitPrice === 0 ? "Free" : money(l.unitPrice), money(l.unitPrice * l.quantity)]);
    }
    doc.moveDown(0.5);
    const total = (label: string, amount: number, bold = false) => row([label, "", "", money(amount)], bold);
    total("Goods", order.subtotal);
    if (order.shippingAmount) total("Shipping", order.shippingAmount);
    if (order.packagingAmount) total("Packaging", order.packagingAmount);
    if (order.otherAmount) total(order.otherLabel || "Other charges", order.otherAmount);
    if (order.taxTotal) total(order.taxIncluded ? "Includes GST of" : "GST", order.taxTotal);
    total("Total", order.grandTotal, true);
    doc.moveDown();
    write(`Payment terms: ${order.termsText}`);
    if (order.bankDetails) write(`Bank details: ${order.bankDetails}`);
    if (order.merchantNote) write(`Note: ${order.merchantNote}`);
    doc.moveDown();
    write("This is not a tax invoice. The GST invoice is issued when the goods are dispatched.", { size: 8 });
    const pages = doc.bufferedPageRange().count;
    for (let i = 0; pages > 1 && i < pages; i++) {
      doc.switchToPage(i);
      // Below the text area: lift the bottom margin so writing there does not start a new page.
      doc.page.margins.bottom = 0;
      doc.font("Helvetica").fontSize(8).text(`${order.number} · Page ${i + 1} of ${pages}`, 40, 815, { width: 515, align: "right", lineBreak: false });
    }
    doc.end();
  });
  return { pdf, number: order.number };
}
