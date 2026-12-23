import { and, eq } from "drizzle-orm";
import { schema } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { rupeesInWords, stateWithCode } from "../orders/invoice-pdf.ts";
import { renderDocument, PDF_RIGHT } from "../orders/pdf-document.ts";
import { pdfAmount } from "../orders/pdf-money.ts";
import { loadInvoicePdfData, taxSplit, type InvoicePdfData } from "./invoice-pdf.ts";

/** GST credit note for a processed platform refund (ADR-068). Rendered on demand, like the invoice it offsets. */

export interface CreditNoteData {
  number: string;
  issuedAt: Date;
  amountPaise: number;
  taxPaise: number;
  reason: string;
  invoice: InvoicePdfData;
}

/** A processed refund's credit note. With `tenantId`, only that store's own. */
export async function loadCreditNoteData(rt: Runtime, refundId: string, tenantId?: string): Promise<CreditNoteData | null> {
  const [r] = await rt._db.db
    .select()
    .from(schema.platformRefunds)
    .where(and(eq(schema.platformRefunds.id, refundId), ...(tenantId ? [eq(schema.platformRefunds.tenantId, tenantId)] : [])))
    .limit(1);
  if (!r || r.status !== "processed" || !r.creditNoteNumber) return null;
  const invoice = await loadInvoicePdfData(rt, r.tenantId, r.invoiceId);
  if (!invoice) return null;
  return { number: r.creditNoteNumber, issuedAt: r.processedAt ?? r.createdAt, amountPaise: r.amountPaise, taxPaise: r.taxPaise, reason: r.reason.replaceAll("_", " "), invoice };
}

export function renderCreditNotePdf(d: CreditNoteData): Promise<Buffer> {
  const { invoice } = d;
  const date = (x: Date) => x.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
  const currency = (invoice.currency ?? "INR").toUpperCase();
  const gst = currency === "INR";
  const money = (minor: number) => pdfAmount(minor, currency);
  const sellerName = invoice.seller.legalName ?? "Brand Sewa";
  const taxable = d.amountPaise - d.taxPaise;
  const split = taxSplit(d.taxPaise, invoice.seller.state, invoice.buyer.state);
  const rate = invoice.seller.gstRateBps / (split.length === 2 ? 200 : 100);

  return renderDocument({
    infoTitle: `Credit note ${d.number}`,
    author: sellerName,
    title: "CREDIT NOTE",
    notices: [{ text: "Refunded", color: "#5f6368" }],
    seller: {
      name: sellerName,
      lines: [...(invoice.seller.address ? [invoice.seller.address] : []), ...(invoice.seller.state ? [`State: ${stateWithCode(invoice.seller.state)}`] : [])],
      boldLines: invoice.seller.gstin ? [`GSTIN: ${invoice.seller.gstin}`, `PAN: ${invoice.seller.gstin.slice(2, 12)}`] : [],
    },
    meta: [["Credit note no.", d.number], ["Date", date(d.issuedAt)], ["Against invoice", invoice.number], ["Invoice date", date(invoice.issuedAt)]],
    parties: [
      {
        heading: "CREDITED TO",
        name: invoice.buyer.name,
        lines: [
          ...(invoice.buyer.address ? [invoice.buyer.address] : []),
          ...(invoice.buyer.email ? [invoice.buyer.email] : []),
          ...(gst && invoice.buyer.gstin ? [{ text: `GSTIN: ${invoice.buyer.gstin}`, bold: true }] : []),
        ],
      },
    ],
    columns: [
      { title: "#", x: 48, w: 14 },
      { title: "Description", x: 66, w: 270 },
      ...(gst ? [{ title: "SAC", x: 350, w: 70 }] : []),
      { title: "Amount", x: 430, w: PDF_RIGHT - 438, align: "right" as const },
    ],
    rows: [{ cells: ["1", `Refund: ${invoice.planName} plan (${d.reason})`, ...(gst ? [invoice.seller.sac ?? "-"] : []), money(taxable)] }],
    totals: gst ? [["Taxable value", money(taxable)], ...split.map((t): [string, string] => [`${t.label} (${rate}%)`, money(t.paise)])] : [],
    grand: { label: "Total credited", value: money(d.amountPaise), words: gst ? rupeesInWords(d.amountPaise) : null },
    notes: [{ heading: "NOTE", text: "This credit note reduces the invoice named above. The amount was returned to the payer." }],
    footer: "This is a computer generated credit note and needs no signature.",
  });
}
