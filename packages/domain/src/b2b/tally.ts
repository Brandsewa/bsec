import { and, asc, eq, gte, inArray, lt } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import type { TenantContext } from "../context.ts";
import { assertCanExportFinance } from "../finance/reports.ts";
import type { InvoiceTotals } from "../orders/invoices.ts";
import type { Runtime } from "../runtime.ts";
import { audit, bad, dbOf, must } from "./common.ts";

/**
 * Trade sales, credit notes and receipts as vouchers for TallyPrime's XML import (plan "Later"). The ledgers named here
 * ("Sales", "CGST", "SGST", "IGST", "Round Off", "Bank" and one per company) must exist in the merchant's Tally books.
 */
interface Voucher {
  type: "Sales" | "Credit Note" | "Receipt" | "Payment";
  date: Date;
  number: string;
  /** Fixed per record, so importing the same voucher again updates it instead of adding a second one. */
  remoteId: string;
  party: string;
  narration: string;
  /** Positive = debit, negative = credit, in paise. */
  entries: Array<[ledger: string, amount: number]>;
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const tallyDate = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10).replaceAll("-", "");

export function tallyXml(vouchers: readonly Voucher[]): string {
  const body = vouchers
    .map((v) => {
      // Tally writes a debit as a negative amount marked "deemed positive".
      const entries = v.entries
        .filter(([, amount]) => amount !== 0)
        .map(([ledger, amount]) => `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${xml(ledger)}</LEDGERNAME><ISDEEMEDPOSITIVE>${amount > 0 ? "Yes" : "No"}</ISDEEMEDPOSITIVE><AMOUNT>${(-amount / 100).toFixed(2)}</AMOUNT></ALLLEDGERENTRIES.LIST>`)
        .join("");
      return `<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER REMOTEID="${xml(v.remoteId)}" VCHTYPE="${v.type}" ACTION="Create"><DATE>${tallyDate(v.date)}</DATE><GUID>${xml(v.remoteId)}</GUID><VOUCHERTYPENAME>${v.type}</VOUCHERTYPENAME><VOUCHERNUMBER>${xml(v.number)}</VOUCHERNUMBER><PARTYLEDGERNAME>${xml(v.party)}</PARTYLEDGERNAME><NARRATION>${xml(v.narration)}</NARRATION>${entries}</VOUCHER></TALLYMESSAGE>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME></REQUESTDESC><REQUESTDATA>\n${body}\n</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>\n`;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function exportTallyVouchers(rt: Runtime, ctx: TenantContext, input: { from: string; to: string }): Promise<{ xml: string; vouchers: number }> {
  assertCanExportFinance(ctx);
  if (!DAY.test(input.from) || !DAY.test(input.to) || input.from > input.to) throw bad("Choose a valid date range");
  // Days are counted in India time.
  const start = new Date(`${input.from}T00:00:00+05:30`);
  const end = new Date(new Date(`${input.to}T00:00:00+05:30`).getTime() + 86_400_000);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw bad("Choose a valid date range");

  return withTenant(dbOf(rt), ctx.tenantId, async (tx) => {
    const companyOf = and(eq(schema.b2bCompanies.tenantId, schema.b2bOrders.tenantId), eq(schema.b2bCompanies.id, schema.b2bOrders.companyId));
    const invoices = await tx
      .select({ id: schema.invoices.id, number: schema.invoices.number, type: schema.invoices.type, issuedAt: schema.invoices.issuedAt, totals: schema.invoices.totals, order: schema.b2bOrders.number, company: schema.b2bCompanies.name })
      .from(schema.invoices)
      .innerJoin(schema.b2bOrders, and(eq(schema.b2bOrders.tenantId, schema.invoices.tenantId), eq(schema.b2bOrders.orderId, schema.invoices.orderId)))
      .innerJoin(schema.b2bCompanies, companyOf)
      .where(and(eq(schema.invoices.tenantId, ctx.tenantId), gte(schema.invoices.issuedAt, start), lt(schema.invoices.issuedAt, end)))
      .orderBy(asc(schema.invoices.issuedAt));
    const payments = await tx
      .select({ id: schema.b2bPayments.id, voucherNumber: schema.b2bPayments.voucherNumber, orderId: schema.b2bPayments.b2bOrderId, amount: schema.b2bPayments.amount, method: schema.b2bPayments.method, reference: schema.b2bPayments.reference, verifiedAt: schema.b2bPayments.verifiedAt, order: schema.b2bOrders.number, company: schema.b2bCompanies.name })
      .from(schema.b2bPayments)
      .innerJoin(schema.b2bOrders, and(eq(schema.b2bOrders.tenantId, schema.b2bPayments.tenantId), eq(schema.b2bOrders.id, schema.b2bPayments.b2bOrderId)))
      .innerJoin(schema.b2bCompanies, companyOf)
      .where(and(eq(schema.b2bPayments.tenantId, ctx.tenantId), eq(schema.b2bPayments.status, "verified"), gte(schema.b2bPayments.verifiedAt, start), lt(schema.b2bPayments.verifiedAt, end)))
      .orderBy(asc(schema.b2bPayments.verifiedAt));

    const vouchers: Voucher[] = invoices.map((i) => {
      const t = i.totals as unknown as InvoiceTotals;
      const credit = i.type === "credit_note";
      // Credit notes are stored negative; the voucher type says which way it goes.
      const sign = credit ? -1 : 1;
      const [total, taxable, cgst, sgst, igst] = [t.grandTotal, t.taxableAmount, t.cgst, t.sgst, t.igst].map((n) => Math.abs(n ?? 0)) as [number, number, number, number, number];
      return {
        type: credit ? "Credit Note" : "Sales",
        date: i.issuedAt,
        number: i.number,
        remoteId: `bsec-${i.id}`,
        party: i.company,
        narration: `Trade order ${i.order}`,
        entries: [
          [i.company, sign * total],
          ["Sales", -sign * taxable],
          ["CGST", -sign * cgst],
          ["SGST", -sign * sgst],
          ["IGST", -sign * igst],
          ["Round Off", -sign * (total - taxable - cgst - sgst - igst)],
        ],
      };
    });
    // Without a voucher number, a payment is numbered by its place among all of its order's payments, never by the range.
    const orderIds = [...new Set(payments.map((p) => p.orderId))];
    const siblings = orderIds.length
      ? await tx.select({ id: schema.b2bPayments.id, orderId: schema.b2bPayments.b2bOrderId }).from(schema.b2bPayments).where(and(eq(schema.b2bPayments.tenantId, ctx.tenantId), inArray(schema.b2bPayments.b2bOrderId, orderIds))).orderBy(asc(schema.b2bPayments.createdAt), asc(schema.b2bPayments.id))
      : [];
    const place = (p: { id: string; orderId: string }) => siblings.filter((s) => s.orderId === p.orderId).findIndex((s) => s.id === p.id) + 1;
    payments.forEach((p) => {
      const refund = p.method === "refund";
      const amount = refund ? -p.amount : p.amount;
      vouchers.push({
        type: refund ? "Payment" : "Receipt",
        date: must(p.verifiedAt),
        number: p.voucherNumber ?? `${p.order}-P${place(p)}`,
        remoteId: `bsec-${p.id}`,
        party: p.company,
        narration: `${refund ? "Refund for" : "Payment for"} ${p.order}${p.reference ? `, ref ${p.reference}` : ""}`,
        entries: [["Bank", amount], [p.company, -amount]],
      });
    });
    await audit(tx, ctx, "b2b.tally_exported", "b2b_export", ctx.tenantId, { from: input.from, to: input.to, vouchers: vouchers.length });
    return { xml: tallyXml(vouchers), vouchers: vouchers.length };
  });
}
