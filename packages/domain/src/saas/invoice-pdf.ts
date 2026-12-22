import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { SaasNotConfiguredError, saasDb, type Runtime } from "../runtime.ts";
import { loadInvoiceProfile, type InvoiceProfile } from "../platform/billing-settings.ts";
import { rupeesInWords, stateWithCode } from "../orders/invoice-pdf.ts";
import { renderDocument, PDF_RIGHT } from "../orders/pdf-document.ts";
import { pdfAmount, pdfMoney } from "../orders/pdf-money.ts";

/**
 * GST tax invoice PDF for a platform plan payment (billing B6). Rendered on demand from the invoice row, so nothing is
 * stored and the document always matches the database. The plan price is quoted inclusive of tax: the taxable value is the
 * amount less the tax already recorded on the invoice.
 */

export interface InvoicePdfData {
  number: string;
  issuedAt: Date;
  paidAt: Date | null;
  amountPaise: number;
  taxPaise: number;
  /** Currency of the amounts (minor units). INR gets a GST tax invoice; anything else a plain invoice with no GST. */
  currency?: string;
  /** "trial" marks a no-charge statement for a free or promotional period: no tax, nothing due. */
  status?: string;
  planName: string;
  interval: string;
  seller: InvoiceProfile;
  buyer: { name: string; address: string | null; state: string | null; gstin: string | null; email: string | null };
}

const DEFAULT_PROFILE: InvoiceProfile = { legalName: null, address: null, state: null, gstin: null, sac: null, gstRateBps: 1800 };

export { pdfAmount, pdfMoney };

/** Same state on both sides means CGST plus SGST; otherwise (or when a state is unknown) IGST. */
export function taxSplit(taxPaise: number, sellerState: string | null, buyerState: string | null): Array<{ label: string; paise: number }> {
  const same = Boolean(sellerState && buyerState && sellerState.trim().toLowerCase() === buyerState.trim().toLowerCase());
  if (!same) return [{ label: "IGST", paise: taxPaise }];
  const half = Math.floor(taxPaise / 2);
  return [
    { label: "CGST", paise: half },
    { label: "SGST", paise: taxPaise - half },
  ];
}

/** Super Admin: any store's invoice by id (the caller has already checked the platform staff role). */
export async function loadPlatformInvoicePdfData(rt: Runtime, invoiceId: string): Promise<InvoicePdfData | null> {
  const [inv] = await rt._db.db.select({ tenantId: schema.platformInvoices.tenantId }).from(schema.platformInvoices).where(eq(schema.platformInvoices.id, invoiceId)).limit(1);
  return inv ? loadInvoicePdfData(rt, inv.tenantId, invoiceId) : null;
}

export async function loadInvoicePdfData(rt: Runtime, tenantId: string, invoiceId: string): Promise<InvoicePdfData | null> {
  const db = rt._db.db;
  const [inv] = await db
    .select()
    .from(schema.platformInvoices)
    .where(and(eq(schema.platformInvoices.id, invoiceId), eq(schema.platformInvoices.tenantId, tenantId)))
    .limit(1);
  if (!inv) return null;

  let planName = "Subscription";
  let interval = "monthly";
  if (inv.subscriptionId) {
    const [sub] = await db.select().from(schema.subscriptions).where(eq(schema.subscriptions.id, inv.subscriptionId)).limit(1);
    if (sub) {
      interval = sub.interval;
      if (sub.planId) {
        const [plan] = await db.select({ name: schema.plans.name }).from(schema.plans).where(eq(schema.plans.id, sub.planId)).limit(1);
        if (plan) planName = plan.name;
      }
    }
  }

  let seller = DEFAULT_PROFILE;
  try {
    seller = await loadInvoiceProfile(saasDb(rt));
  } catch (e) {
    if (!(e instanceof SaasNotConfiguredError)) throw e;
  }

  const buyer = await withTenant(db, tenantId, async (tx) => {
    const [s] = await tx.select().from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, tenantId)).limit(1);
    const address = (s?.address ?? null) as { line1?: string; city?: string; state?: string; pincode?: string } | null;
    const cfg = (s?.checkout ?? null) as { tax?: { gstin?: string | null; gstStatus?: string } } | null;
    return {
      name: s?.legalName || s?.storeName || "Store",
      address: address ? [address.line1, address.city, address.pincode].filter(Boolean).join(", ") || null : null,
      state: address?.state ?? null,
      gstin: cfg?.tax?.gstStatus === "unregistered" ? null : (cfg?.tax?.gstin ?? null),
      email: s?.supportEmail ? String(s.supportEmail) : null,
    };
  });

  return { number: inv.number, issuedAt: inv.issuedAt, paidAt: inv.paidAt, amountPaise: inv.amountPaise, taxPaise: inv.taxPaise, currency: inv.currency, status: inv.status, planName, interval, seller, buyer };
}

export function renderPlatformInvoicePdf(d: InvoicePdfData): Promise<Buffer> {
  const date = (x: Date) => x.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
  const currency = (d.currency ?? "INR").toUpperCase();
  const trial = d.status === "trial";
  const gst = currency === "INR" && !trial;
  const money = (minor: number) => pdfAmount(minor, currency);
  const sellerName = d.seller.legalName ?? "Brand Sewa";
  const taxable = d.amountPaise - d.taxPaise;
  const split = taxSplit(d.taxPaise, d.seller.state, d.buyer.state);
  const rate = d.seller.gstRateBps / (split.length === 2 ? 200 : 100);

  return renderDocument({
    infoTitle: `Invoice ${d.number}`,
    author: sellerName,
    title: gst ? "TAX INVOICE" : "INVOICE",
    notices: [{ text: trial ? "No payment due" : d.paidAt ? "Paid" : "Issued", color: "#5f6368" }],
    seller: {
      name: sellerName,
      lines: [...(d.seller.address ? [d.seller.address] : []), ...(d.seller.state ? [`State: ${stateWithCode(d.seller.state)}`] : [])],
      boldLines: d.seller.gstin ? [`GSTIN: ${d.seller.gstin}`, `PAN: ${d.seller.gstin.slice(2, 12)}`] : [],
    },
    meta: [["Invoice no.", d.number], ["Invoice date", date(d.issuedAt)], ...(d.paidAt ? [["Paid on", date(d.paidAt)] as [string, string]] : [])],
    parties: [
      {
        heading: "BILLED TO",
        name: d.buyer.name,
        lines: [
          ...(d.buyer.address ? [d.buyer.address] : []),
          ...(gst && d.buyer.state ? [`State (place of supply): ${stateWithCode(d.buyer.state)}`] : []),
          ...(d.buyer.email ? [d.buyer.email] : []),
          ...(gst && d.buyer.gstin ? [{ text: `GSTIN: ${d.buyer.gstin}`, bold: true }] : []),
        ],
      },
    ],
    columns: [
      { title: "#", x: 48, w: 14 },
      { title: "Description", x: 66, w: 270 },
      ...(gst ? [{ title: "SAC", x: 350, w: 70 }] : []),
      { title: "Amount", x: 430, w: PDF_RIGHT - 438, align: "right" as const },
    ],
    rows: [{ cells: ["1", `${d.planName} plan (${d.interval})${trial ? " - free trial period" : ""}`, ...(gst ? [d.seller.sac ?? "-"] : []), money(taxable)] }],
    totals: gst ? [["Taxable value", money(taxable)], ...split.map((t): [string, string] => [`${t.label} (${rate}%)`, money(t.paise)])] : [],
    grand: { label: "Total", value: money(d.amountPaise), words: currency === "INR" && !trial ? rupeesInWords(d.amountPaise) : null },
    notes: [
      {
        heading: "NOTE",
        text: trial
          ? "This is a statement for a free trial or promotional period. Nothing is due and no tax is charged. A tax invoice is issued when a payment is taken."
          : gst
            ? `The plan price includes GST.${d.seller.gstin ? "" : " Seller GST details are not configured yet."}`
            : "No GST is charged on this invoice (export of services).",
      },
    ],
    footer: "This is a computer generated invoice and needs no signature.",
  });
}
