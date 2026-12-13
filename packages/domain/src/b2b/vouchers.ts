/**
 * Receipt and refund vouchers for money that moves before the tax invoice exists (CGST Act s.31(3)(d) and (e); CGST Rules
 * 50 and 51). No GST is charged on an advance for goods (Notification 66/2017-Central Tax): the tax invoice at dispatch
 * carries it. Money received or returned after the invoice needs no voucher.
 */
import PDFDocument from "pdfkit";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { readStoreConfig } from "../admin/store-config.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { addressLines, stateWithCode } from "../orders/invoice-pdf.ts";
import { getIndianFinancialYear } from "../orders/invoices.ts";
import { allocateSequenceNumber } from "../orders/sequences.ts";
import type { Runtime } from "../runtime.ts";
import { pdfAmount } from "../saas/invoice-pdf.ts";
import { dbOf, notFound, type Tx } from "./common.ts";
import type { Buyer } from "./companies.ts";
import type { B2bOrderRow } from "./money.ts";

const orderPayments = (tenantId: string, orderId: string) => and(eq(schema.b2bPayments.tenantId, tenantId), eq(schema.b2bPayments.b2bOrderId, orderId));

/** Numbers the voucher for a payment that has just been verified, inside the same transaction. Does nothing if none is due. */
export async function issueVoucher(tx: Tx, tenantId: string, order: B2bOrderRow, paymentId: string): Promise<void> {
  const [payment] = await tx.select().from(schema.b2bPayments).where(and(eq(schema.b2bPayments.tenantId, tenantId), eq(schema.b2bPayments.id, paymentId))).limit(1);
  if (!payment || payment.voucherNumber || payment.status !== "verified") return;
  // Only a GST-registered seller issues these.
  if (!(await readStoreConfig(tx)).tax.gstin) return;
  if (order.orderId) {
    const [invoice] = await tx.select({ id: schema.invoices.id }).from(schema.invoices).where(and(eq(schema.invoices.tenantId, tenantId), eq(schema.invoices.orderId, order.orderId), eq(schema.invoices.type, "invoice"))).limit(1);
    if (invoice) return;
  }
  const refund = payment.method === "refund";
  if (refund) {
    // A refund voucher is made out against a receipt voucher.
    const [receipt] = await tx.select({ id: schema.b2bPayments.id }).from(schema.b2bPayments).where(and(orderPayments(tenantId, order.id), isNotNull(schema.b2bPayments.voucherNumber))).limit(1);
    if (!receipt) return;
  }
  const fy = getIndianFinancialYear(new Date());
  // Rules 50 and 51: a consecutive number of at most 16 characters, unique for the financial year.
  const seq = await allocateSequenceNumber(tx, tenantId, refund ? "refund_voucher" : "receipt_voucher", fy, { defaultPrefix: `${refund ? "RF" : "RV"}-${fy}-`, defaultPadding: 4 });
  await tx.update(schema.b2bPayments).set({ voucherNumber: seq.formatted }).where(and(eq(schema.b2bPayments.tenantId, tenantId), eq(schema.b2bPayments.id, paymentId)));
}

async function render(rt: Runtime, tenantId: string, paymentId: string, companyId: string | null): Promise<{ pdf: Buffer; number: string }> {
  const data = await withTenant(dbOf(rt), tenantId, async (tx) => {
    const [payment] = await tx.select().from(schema.b2bPayments).where(and(eq(schema.b2bPayments.tenantId, tenantId), eq(schema.b2bPayments.id, paymentId))).limit(1);
    if (!payment?.voucherNumber) throw notFound("Voucher");
    const [order] = await tx.select().from(schema.b2bOrders).where(and(eq(schema.b2bOrders.tenantId, tenantId), eq(schema.b2bOrders.id, payment.b2bOrderId))).limit(1);
    if (!order || (companyId && order.companyId !== companyId)) throw notFound("Voucher");
    const [company] = await tx.select().from(schema.b2bCompanies).where(and(eq(schema.b2bCompanies.tenantId, tenantId), eq(schema.b2bCompanies.id, order.companyId))).limit(1);
    const lines = await tx.select().from(schema.b2bOrderLines).where(and(eq(schema.b2bOrderLines.tenantId, tenantId), eq(schema.b2bOrderLines.b2bOrderId, order.id)));
    const items = order.orderId ? await tx.select().from(schema.orderItems).where(and(eq(schema.orderItems.tenantId, tenantId), eq(schema.orderItems.orderId, order.orderId))) : [];
    const [store] = await tx.select().from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, tenantId)).limit(1);
    const config = await readStoreConfig(tx);
    const receipts = payment.method === "refund"
      ? await tx.select({ number: schema.b2bPayments.voucherNumber, at: schema.b2bPayments.verifiedAt, method: schema.b2bPayments.method }).from(schema.b2bPayments).where(and(orderPayments(tenantId, order.id), isNotNull(schema.b2bPayments.voucherNumber))).orderBy(asc(schema.b2bPayments.verifiedAt))
      : [];
    return { payment, order, company, lines, items, store, config, receipts: receipts.filter((r) => r.method !== "refund") };
  });
  const { payment, order, company, store, config } = data;
  const refund = payment.method === "refund";
  const number = payment.voucherNumber as string;
  const date = (at: Date) => at.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
  const seller = store?.legalName || store?.storeName || "Store";
  const address = order.shippingAddress as { state?: string };
  const rates = [...new Set(data.items.map((i) => Number(i.taxRateBps ?? 0)))].sort((a, b) => a - b).map((bps) => `${bps / 100}%`);

  const pdf = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 40, info: { Title: `${refund ? "Refund" : "Receipt"} voucher ${number}`, Author: seller } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    const write = (value: string, o: { bold?: boolean; size?: number; align?: "left" | "right" } = {}) =>
      doc.font(o.bold ? "Helvetica-Bold" : "Helvetica").fontSize(o.size ?? 9).text(value, 40, doc.y, { width: 515, align: o.align ?? "left" });

    write(refund ? "REFUND VOUCHER" : "RECEIPT VOUCHER", { bold: true, size: 18, align: "right" });
    write(seller, { bold: true, size: 12 });
    for (const line of addressLines(store?.address)) write(line);
    if (config.tax.gstin) write(`GSTIN: ${config.tax.gstin}`);
    doc.moveDown();
    write(`Voucher number: ${number}`, { bold: true });
    write(`Date: ${date(payment.verifiedAt ?? payment.createdAt)}`);
    for (const r of data.receipts) write(`Against receipt voucher ${r.number} dated ${r.at ? date(r.at) : ""}`);
    write(`Order: ${order.number}${order.buyerPoNumber ? ` (your PO ${order.buyerPoNumber})` : ""}`);
    doc.moveDown();
    write(refund ? "Refunded to" : "Received from", { bold: true });
    write(company?.name ?? "Buyer");
    if (company?.gstin) write(`GSTIN: ${company.gstin}`);
    for (const line of addressLines(order.shippingAddress)) write(line);
    // Rules 50(i): the State and its code.
    if (address.state) write(`Place of supply: ${stateWithCode(address.state)}`);
    doc.moveDown();
    write("For the supply of", { bold: true });
    for (const l of data.lines) if (l.quantity > 0) write(`${l.quantity} × ${l.productTitle}${l.variantTitle && l.variantTitle !== "Default Title" ? ` (${l.variantTitle})` : ""}`);
    doc.moveDown();
    write(`${refund ? "Amount refunded" : "Advance received"}: ${pdfAmount(payment.amount, order.currency)}`, { bold: true, size: 12 });
    if (payment.reference) write(`Payment reference: ${payment.reference}`);
    write(`GST rate of the goods: ${rates.length ? rates.join(", ") : "as shown on the tax invoice"}`);
    write(`GST charged on this ${refund ? "refund" : "advance"}: nil (Notification 66/2017-Central Tax; GST is charged on the tax invoice)`);
    write("Tax payable on reverse charge: No");
    doc.moveDown(3);
    write(`For ${seller}`, { align: "right" });
    doc.moveDown(3);
    write("Authorised signatory", { align: "right" });
    doc.end();
  });
  return { pdf, number };
}

/** A trade buyer's copy: only their own company's vouchers. */
export function b2bVoucherPdfForBuyer(rt: Runtime, tenantId: string, buyer: Buyer, paymentId: string) {
  return render(rt, tenantId, paymentId, buyer.company.id);
}

export function b2bVoucherPdf(rt: Runtime, ctx: TenantContext, paymentId: string) {
  assertPermission(ctx, "orders.read");
  return render(rt, ctx.tenantId, paymentId, null);
}
