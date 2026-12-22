/**
 * Receipt and refund vouchers for money that moves before the tax invoice exists (CGST Act s.31(3)(d) and (e); CGST Rules
 * 50 and 51). No GST is charged on an advance for goods (Notification 66/2017-Central Tax): the tax invoice at dispatch
 * carries it. Money received or returned after the invoice needs no voucher.
 */
import { and, asc, eq, isNotNull } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { readStoreConfig } from "../admin/store-config.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { addressLines, loadSellerImages, readSellerIdentity, rupeesInWords, sellerLines, stateWithCode } from "../orders/invoice-pdf.ts";
import { renderDocument, PDF_RIGHT } from "../orders/pdf-document.ts";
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
    const identity = await readSellerIdentity(tx, tenantId, store);
    return { payment, order, company, lines, items, identity, config, receipts: receipts.filter((r) => r.method !== "refund") };
  });
  const { payment, order, company, identity, config } = data;
  const refund = payment.method === "refund";
  const number = payment.voucherNumber as string;
  const date = (at: Date) => at.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
  const seller = { ...identity.party, gstin: config.tax.gstin ?? null };
  const address = order.shippingAddress as { state?: string };
  const rates = [...new Set(data.items.map((i) => Number(i.taxRateBps ?? 0)))].sort((a, b) => a - b).map((bps) => `${bps / 100}%`);

  const images = await loadSellerImages(rt, identity);
  const title = refund ? "REFUND VOUCHER" : "RECEIPT VOUCHER";
  const inr = order.currency.toUpperCase() === "INR";
  const pdf = await renderDocument({
    infoTitle: `${refund ? "Refund" : "Receipt"} voucher ${number}`,
    author: seller.name,
    title,
    logo: images.logo,
    seller: { name: seller.name, ...sellerLines(seller) },
    meta: [
      ["Voucher no.", number],
      ["Date", date(payment.verifiedAt ?? payment.createdAt)],
      ...data.receipts.map((r): [string, string] => ["Against receipt", `${r.number}${r.at ? `, ${date(r.at)}` : ""}`]),
      ["Order no.", order.number],
      ...(order.buyerPoNumber ? [["Your PO no.", order.buyerPoNumber] as [string, string]] : []),
      // Rule 50(i): the State and its code.
      ...(address.state ? [["Place of supply", stateWithCode(address.state) ?? ""] as [string, string]] : []),
      ...(payment.reference ? [["Payment reference", payment.reference] as [string, string]] : []),
      ["Reverse charge", "No"],
    ],
    parties: [
      {
        heading: refund ? "REFUNDED TO" : "RECEIVED FROM",
        name: company?.name ?? "Buyer",
        lines: [...addressLines(order.shippingAddress), ...(company?.gstin ? [{ text: `GSTIN: ${company.gstin}`, bold: true }] : [])],
      },
    ],
    columns: [
      { title: "#", x: 48, w: 14 },
      { title: "For the supply of", x: 66, w: 400 },
      { title: "Qty", x: 480, w: PDF_RIGHT - 488, align: "right" },
    ],
    rows: data.lines
      .filter((l) => l.quantity > 0)
      .map((l, i) => ({ cells: [String(i + 1), l.productTitle, String(l.quantity)], details: l.variantTitle && l.variantTitle !== "Default Title" ? { 1: l.variantTitle } : {} })),
    totals: [
      ["GST rate of the goods", rates.length ? rates.join(", ") : "On the invoice"],
      [`GST on this ${refund ? "refund" : "advance"}`, "Nil"],
    ],
    grand: { label: refund ? "Amount refunded" : "Advance received", value: pdfAmount(payment.amount, order.currency), words: inr ? rupeesInWords(payment.amount) : null },
    notes: [{ heading: "NOTE", text: "No GST is charged on an advance for goods (Notification 66/2017-Central Tax); GST is charged on the tax invoice." }],
    signatory: { declaration: `This voucher records money ${refund ? "returned" : "received"} before the tax invoice is issued.`, name: seller.name, signature: images.signature },
    footer: "This is a computer generated document.",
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
