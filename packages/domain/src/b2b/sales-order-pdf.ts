import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { readStoreConfig } from "../admin/store-config.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { addressLines, loadSellerImages, readSellerIdentity, rupeesInWords, sellerLines, stateWithCode } from "../orders/invoice-pdf.ts";
import { renderDocument, PDF_RIGHT, type PdfParty } from "../orders/pdf-document.ts";
import { pdfAmount } from "../orders/pdf-money.ts";
import type { Runtime } from "../runtime.ts";
import { bad, dbOf, notFound } from "./common.ts";
import type { Buyer } from "./companies.ts";
import { buildOrderView, orderRow } from "./views.ts";

export type TradeDocumentKind = "sales_order" | "purchase_order";

/**
 * The purchase order (what the buyer asked for, at their list prices) or the sales order (the seller's offer). Neither is
 * a tax invoice: the GST invoice is issued at dispatch (plan section 2.4). `companyId` limits a buyer to their own.
 */
async function render(rt: Runtime, tenantId: string, id: string, kind: TradeDocumentKind, companyId: string | null): Promise<{ pdf: Buffer; number: string }> {
  const data = await withTenant(dbOf(rt), tenantId, async (tx) => {
    const row = await orderRow(tx, tenantId, id);
    if (companyId && row.companyId !== companyId) throw notFound("Order");
    const view = await buildOrderView(tx, tenantId, row);
    const [company] = await tx.select().from(schema.b2bCompanies).where(and(eq(schema.b2bCompanies.tenantId, tenantId), eq(schema.b2bCompanies.id, row.companyId))).limit(1);
    const [store] = await tx.select().from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, tenantId)).limit(1);
    const gstin = (await readStoreConfig(tx)).tax.gstin ?? null;
    return { order: view, billing: row.billingAddress as Record<string, string> | null, company, identity: await readSellerIdentity(tx, tenantId, store), gstin };
  });
  const { order, company, identity } = data;
  const sales = kind === "sales_order";
  if (sales && order.version === 0) throw bad("The seller has not sent a sales order yet");
  if (!sales && order.stage === "draft") throw bad("This purchase order has not been sent yet");

  const money = (minor: number) => pdfAmount(minor, order.currency);
  const plain = (minor: number) => money(minor).replace(/^(Rs\.|[A-Z]{3}) /, "");
  const date = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
  const seller = { ...identity.party, gstin: data.gstin };
  const images = await loadSellerImages(rt, identity);

  // The purchase order states what was asked, the sales order what is offered.
  const lines = order.lines
    .map((l) => ({ ...l, qty: sales ? l.quantity : l.requestedQty, rate: sales ? l.unitPrice : l.listUnitPrice }))
    .filter((l) => l.qty > 0);
  const goods = lines.reduce((n, l) => n + l.qty * l.rate, 0);
  const total = sales ? order.grandTotal : goods;

  const party = (heading: string, address: Record<string, string> | null | undefined): PdfParty => {
    const state = address?.state ? stateWithCode(address.state) : null;
    return {
      heading,
      name: company?.name ?? "Buyer",
      lines: [
        ...(address?.fullName && address.fullName !== company?.name ? [`Attn: ${address.fullName}`] : []),
        ...addressLines(address),
        ...(state ? [`State: ${state}`] : []),
        ...(address?.phone ? [`Phone: ${address.phone}`] : []),
        ...(company?.gstin ? [{ text: `GSTIN: ${company.gstin}`, bold: true }] : []),
      ],
    };
  };

  const totals: Array<[string, string]> = [["Goods", money(sales ? order.subtotal : goods)]];
  if (sales) {
    if (order.shippingAmount) totals.push(["Shipping", money(order.shippingAmount)]);
    if (order.packagingAmount) totals.push(["Packaging", money(order.packagingAmount)]);
    if (order.otherAmount) totals.push([order.otherLabel || "Other charges", money(order.otherAmount)]);
    if (order.taxTotal) totals.push([order.taxIncluded ? "Includes GST of" : "GST", money(order.taxTotal)]);
  }

  const notes: Array<{ heading: string; text: string }> = [];
  if (sales) {
    notes.push({ heading: "PAYMENT TERMS", text: order.termsText });
    const [settings] = await withTenant(dbOf(rt), tenantId, (tx) => tx.select().from(schema.b2bSettings).where(eq(schema.b2bSettings.tenantId, tenantId)).limit(1));
    if (order.allowBankTransfer && settings?.bankDetails) notes.push({ heading: "BANK DETAILS", text: settings.bankDetails });
    if (order.merchantNote) notes.push({ heading: "NOTE FROM THE SELLER", text: order.merchantNote });
  } else if (order.buyerNote) notes.push({ heading: "NOTE FROM THE BUYER", text: order.buyerNote });

  const pdf = await renderDocument({
    infoTitle: `${sales ? "Sales" : "Purchase"} order ${order.number}`,
    author: seller.name,
    title: sales ? "SALES ORDER" : "PURCHASE ORDER",
    notices: [{ text: "This is not a tax invoice", color: "#5f6368", size: 8 }],
    logo: images.logo,
    seller: { name: seller.name, ...sellerLines(seller) },
    meta: [
      [sales ? "Sales order no." : "Order no.", `${order.number}${sales && order.version > 1 ? ` (revision ${order.version})` : ""}`],
      ["Date", date(order.createdAt)],
      ...(sales && order.validUntil ? [["Valid until", date(order.validUntil)] as [string, string]] : []),
      ...(order.buyerPoNumber ? [["Buyer PO no.", order.buyerPoNumber] as [string, string]] : []),
    ],
    parties: [party("BILLED TO", data.billing ?? order.shippingAddress), party("SHIPPED TO", order.shippingAddress)],
    columns: [
      { title: "#", x: 48, w: 14 },
      { title: "Item", x: 66, w: 262 },
      { title: "Qty", x: 336, w: 40, align: "right" },
      { title: "Rate", x: 386, w: 70, align: "right" },
      { title: "Amount", x: 466, w: PDF_RIGHT - 474, align: "right" },
    ],
    rows: lines.map((l, i) => {
      const detail = [l.variantTitle && l.variantTitle !== "Default Title" ? l.variantTitle : null, l.sku ? `SKU: ${l.sku}` : null].filter(Boolean).join(" | ");
      return { cells: [String(i + 1), l.productTitle, String(l.qty), l.rate === 0 ? "Free" : plain(l.rate), plain(l.rate * l.qty)], details: detail ? { 1: detail } : {} };
    }),
    totals,
    grand: { label: sales ? "Total" : "Goods total", value: money(total), words: order.currency.toUpperCase() === "INR" ? rupeesInWords(total) : null },
    notes,
    signatory: null,
    footer: sales
      ? "This is not a tax invoice. The GST invoice is issued when the goods are dispatched."
      : "This is not a tax invoice. Shipping, other charges and tax are added by the seller in the sales order.",
  });
  return { pdf, number: `${sales ? "SO" : "PO"}-${order.number}` };
}

/** A trade buyer's copy: only their own company's orders. */
export function salesOrderPdf(rt: Runtime, tenantId: string, buyer: Buyer, id: string, kind: TradeDocumentKind = "sales_order") {
  return render(rt, tenantId, id, kind, buyer.company.id);
}

export function tradeOrderPdf(rt: Runtime, ctx: TenantContext, id: string, kind: TradeDocumentKind) {
  assertPermission(ctx, "orders.read");
  return render(rt, ctx.tenantId, id, kind, null);
}
