import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { assertPermission, type TenantContext } from "../context.ts";
import type { Runtime } from "../runtime.ts";
import { bad, dbOf, notFound, rupees, type Tx } from "./common.ts";
import { assignId } from "./ids.ts";
import { balanceDueDate, computeMoney, istDay, loadClaims, loadDelivery, loadPayments, type B2bOrderRow } from "./money.ts";

/**
 * A company's running account (plan "Later": credit limit, overdue blocking, statements). Worked out from the orders,
 * the checked payments and the accepted claims each time, so there is no second balance that could drift.
 */
export interface StatementEntry {
  /** Fixed id of this line (BCTX-000001). */
  entryNo: string;
  orderId: string;
  /** Bank UTR, gateway payment id, cheque or cash reference. */
  transactionId: string | null;
  /** Invoice, receipt voucher or credit note number, where there is one. */
  document: string | null;
  date: string;
  kind: "order" | "payment" | "refund" | "credit";
  reference: string;
  /** Adds to what the company owes. */
  debit: number;
  credit: number;
  balance: number;
}

export interface CompanyAccount {
  /** Still to be paid on placed orders. */
  outstanding: number;
  /** The part of it whose due day has passed. */
  overdue: number;
  overdueOrders: string[];
  creditLimit: number | null;
  holdWhenOverdue: boolean;
  entries: StatementEntry[];
}

export async function companyAccount(tx: Tx, tenantId: string, companyId: string): Promise<CompanyAccount> {
  const [company] = await tx.select().from(schema.b2bCompanies).where(and(eq(schema.b2bCompanies.tenantId, tenantId), eq(schema.b2bCompanies.id, companyId))).limit(1);
  if (!company) throw notFound("Company");
  const orders = await tx.select().from(schema.b2bOrders).where(and(eq(schema.b2bOrders.tenantId, tenantId), eq(schema.b2bOrders.companyId, companyId), eq(schema.b2bOrders.status, "placed")));

  type Source = { which: "orderEntry" | "paymentEntry" | "claimEntry"; rowId: string; stored: string | null };
  const rows: Array<Omit<StatementEntry, "balance" | "date" | "entryNo"> & Source & { at: Date }> = [];
  const documents = await tx
    .select({ id: schema.invoices.id, orderId: schema.invoices.orderId, type: schema.invoices.type, number: schema.invoices.number })
    .from(schema.invoices)
    .innerJoin(schema.b2bOrders, and(eq(schema.b2bOrders.tenantId, schema.invoices.tenantId), eq(schema.b2bOrders.orderId, schema.invoices.orderId)))
    .where(and(eq(schema.invoices.tenantId, tenantId), eq(schema.b2bOrders.companyId, companyId)));
  // A tax invoice is found by its order, a credit note by its own id.
  const numbers = new Map(documents.map((i) => [i.type === "invoice" ? i.orderId : i.id, i.number]));
  let outstanding = 0;
  let overdue = 0;
  const overdueOrders: string[] = [];
  const today = istDay(new Date());

  for (const order of orders) {
    const payments = await loadPayments(tx, tenantId, order.id);
    const claims = await loadClaims(tx, tenantId, order.id);
    const delivery = await loadDelivery(tx, tenantId, order.orderId);
    const cancelled = delivery?.orderStatus === "cancelled";
    const due = balanceDueDate(order, delivery);
    const money = computeMoney(order, payments, claims, delivery?.orderStatus ?? null, due);
    outstanding += money.owed;
    const late = money.owed - money.openClaim;
    if (due && late > 0 && istDay(due) < today) {
      overdue += late;
      overdueOrders.push(order.number);
    }
    if (!cancelled) rows.push({ which: "orderEntry", rowId: order.id, stored: order.entryNo, orderId: order.id, transactionId: null, document: (order.orderId && numbers.get(order.orderId)) || null, at: order.createdAt, kind: "order", reference: order.number, debit: order.grandTotal, credit: 0 });
    for (const p of payments) {
      if (p.status !== "verified") continue;
      const refund = p.method === "refund";
      rows.push({ which: "paymentEntry", rowId: p.id, stored: p.entryNo, orderId: order.id, transactionId: p.reference ?? p.providerPaymentId, document: p.voucherNumber, at: p.verifiedAt ?? p.createdAt, kind: refund ? "refund" : "payment", reference: order.number, debit: refund ? p.amount : 0, credit: refund ? 0 : p.amount });
    }
    for (const c of claims) {
      if (cancelled || c.acceptedAmount <= 0 || (c.status !== "accepted" && c.status !== "partly_accepted")) continue;
      rows.push({ which: "claimEntry", rowId: c.id, stored: c.entryNo, orderId: order.id, transactionId: null, document: (c.creditNoteId && numbers.get(c.creditNoteId)) || null, at: c.decidedAt ?? c.createdAt, kind: "credit", reference: order.number, debit: 0, credit: c.acceptedAmount });
    }
  }

  rows.sort((a, z) => a.at.getTime() - z.at.getTime());
  let balance = 0;
  const entries: StatementEntry[] = [];
  for (const { at, which, rowId, stored, ...row } of rows) {
    balance += row.debit - row.credit;
    // Numbered the first time it appears, oldest first, and kept from then on.
    const entryNo = stored ?? (await assignId(tx, tenantId, which, rowId));
    entries.push({ ...row, entryNo, date: istDay(at), balance });
  }
  return { outstanding, overdue, overdueOrders, creditLimit: company.creditLimit, holdWhenOverdue: company.holdWhenOverdue, entries };
}

/** Why the company may not take this much more on credit, or null. */
export function creditProblem(account: Pick<CompanyAccount, "outstanding" | "overdueOrders" | "creditLimit" | "holdWhenOverdue">, onCredit: number): string | null {
  if (onCredit <= 0) return null;
  if (account.holdWhenOverdue && account.overdueOrders.length > 0) return `Payment is overdue on ${account.overdueOrders.join(", ")}. Clear it, or pay this order in full now.`;
  if (account.creditLimit !== null && account.outstanding + onCredit > account.creditLimit) {
    return `This order would take the unpaid balance over the credit limit of ${rupees(account.creditLimit)}. Pay at least ${rupees(account.outstanding + onCredit - account.creditLimit)} more now.`;
  }
  return null;
}

/** Called before a sales order is accepted. `payingNow` is what the buyer pays with this step. */
export async function assertCreditAllowed(tx: Tx, tenantId: string, order: B2bOrderRow, payingNow: number) {
  // The company row is locked so two acceptances cannot both read the same balance.
  await tx.select({ id: schema.b2bCompanies.id }).from(schema.b2bCompanies).where(and(eq(schema.b2bCompanies.tenantId, tenantId), eq(schema.b2bCompanies.id, order.companyId))).for("update");
  const already = (await loadPayments(tx, tenantId, order.id)).reduce((sum, p) => sum + (p.status === "verified" || p.status === "submitted" ? p.amount : 0), 0);
  const problem = creditProblem(await companyAccount(tx, tenantId, order.companyId), order.grandTotal - already - payingNow);
  if (problem) throw bad(problem);
}

export async function getCompanyStatement(rt: Runtime, ctx: TenantContext, input: { id: string }) {
  assertPermission(ctx, "customers.read");
  return withTenant(dbOf(rt), ctx.tenantId, (tx) => companyAccount(tx, ctx.tenantId, input.id));
}

export async function getBuyerStatement(rt: Runtime, tenantId: string, companyId: string) {
  return withTenant(dbOf(rt), tenantId, (tx) => companyAccount(tx, tenantId, companyId));
}
