import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { assertPermission, type TenantContext } from "../context.ts";
import type { Runtime } from "../runtime.ts";
import { cancelAdminOrder, deleteOrderRecords } from "../admin/orders.ts";
import { audit, bad, dbOf, emailBuyer, staffId, type Tx } from "./common.ts";
import { addMessage, keepThread } from "./messages.ts";
import { buildOrderView, orderRow } from "./views.ts";

/** Cancel, archive and delete B2B orders, one or many (owner decision 2026-12-13). */
export interface B2bBulkResult {
  results: Array<{ id: string; ok: boolean; reason?: string | undefined }>;
  successCount: number;
  skippedCount: number;
}

const FINISHED = ["closed", "declined", "cancelled", "expired"];

/** Why this order cannot be cancelled, or null. */
export function cancelProblem(v: { stage: string; money: { submitted: number }; status: string; dispatched: boolean }): string | null {
  if (v.stage === "cancelled" || v.stage === "declined") return "It is already cancelled";
  if (v.status === "placing") return "It is being placed right now";
  if (v.dispatched || v.stage === "dispatched" || v.stage === "delivered" || v.stage === "closed") return "The goods have been dispatched";
  if (v.money.submitted > 0) return "A payment is waiting for your check: confirm or reject it first";
  return null;
}

/** Why this order cannot be archived, or null. */
export function archiveProblem(v: { stage: string; money: { refundDue: number; openClaim: number }; archived: boolean }): string | null {
  if (v.archived) return "It is already archived";
  if (!FINISHED.includes(v.stage)) return "It is still open: cancel or complete it first";
  if (v.money.refundDue > 0) return "Money is still due back to the buyer";
  if (v.money.openClaim > 0) return "A claim is waiting for your answer";
  return null;
}

const byId = (tenantId: string, id: string) => and(eq(schema.b2bOrders.tenantId, tenantId), eq(schema.b2bOrders.id, id));

async function load(tx: Tx, tenantId: string, id: string) {
  const row = await orderRow(tx, tenantId, id, true);
  if (row.status === "draft") throw new Error("Not Found: Order not found");
  return { row, view: await buildOrderView(tx, tenantId, row) };
}

async function each(ids: string[], act: (id: string) => Promise<string | null>): Promise<B2bBulkResult> {
  const results: B2bBulkResult["results"] = [];
  for (const id of new Set(ids.slice(0, 100))) {
    try {
      const reason = await act(id);
      results.push(reason ? { id, ok: false, reason } : { id, ok: true });
    } catch (err) {
      results.push({ id, ok: false, reason: (err instanceof Error ? err.message : "Failed").replace(/^(Bad Request|Not Found|Precondition|Conflict): /, "") });
    }
  }
  const successCount = results.filter((r) => r.ok).length;
  return { results, successCount, skippedCount: results.length - successCount };
}

export async function cancelB2bOrders(rt: Runtime, ctx: TenantContext, input: { ids: string[]; reason: string }): Promise<B2bBulkResult> {
  assertPermission(ctx, "orders.cancel");
  const reason = input.reason.trim().slice(0, 1000);
  if (!reason) throw bad("Give the buyer a reason");
  const db = dbOf(rt);
  return each(input.ids, async (id) => {
    const found = await withTenant(db, ctx.tenantId, async (tx) => {
      const { row, view } = await load(tx, ctx.tenantId, id);
      const problem = cancelProblem({ stage: view.stage, money: view.money, status: row.status, dispatched: view.stage === "dispatched" });
      const [buyer] = row.customerId ? await tx.select({ email: schema.customers.email }).from(schema.customers).where(and(eq(schema.customers.tenantId, ctx.tenantId), eq(schema.customers.id, row.customerId))).limit(1) : [];
      return { row, problem, email: buyer ? String(buyer.email) : null };
    });
    if (found.problem) return found.problem;
    // A placed order is cancelled the same way as any order, which puts its stock back.
    if (found.row.orderId) await cancelAdminOrder(rt, ctx, { id: found.row.orderId, reason });
    await withTenant(db, ctx.tenantId, async (tx) => {
      const row = await orderRow(tx, ctx.tenantId, id, true);
      await keepThread(tx, ctx.tenantId, row);
      if (!row.orderId) await tx.update(schema.b2bOrders).set({ status: "cancelled", updatedAt: new Date() }).where(byId(ctx.tenantId, id));
      await addMessage(tx, ctx.tenantId, id, { author: "merchant", authorName: "", kind: "cancel", body: reason });
      await audit(tx, ctx, "b2b.order_cancelled", "b2b_order", id, { number: row.number, reason });
    });
    if (found.email) await emailBuyer(rt, ctx.tenantId, { toEmail: found.email, subject: `Order ${found.row.number} was cancelled`, lines: [reason], path: `/account/trade/orders/${id}`, eventRef: `b2b_cancelled_${id}` });
    return null;
  });
}

export async function archiveB2bOrders(rt: Runtime, ctx: TenantContext, input: { ids: string[]; archived: boolean }): Promise<B2bBulkResult> {
  assertPermission(ctx, "orders.write");
  return each(input.ids, (id) =>
    withTenant(dbOf(rt), ctx.tenantId, async (tx) => {
      const { row, view } = await load(tx, ctx.tenantId, id);
      const problem = input.archived ? archiveProblem({ stage: view.stage, money: view.money, archived: Boolean(row.archivedAt) }) : row.archivedAt ? null : "It is not archived";
      if (problem) return problem;
      // Housekeeping only: updatedAt is left alone, so nothing the buyer sees moves.
      await tx.update(schema.b2bOrders).set({ archivedAt: input.archived ? new Date() : null }).where(byId(ctx.tenantId, id));
      await audit(tx, ctx, input.archived ? "b2b.order_archived" : "b2b.order_unarchived", "b2b_order", id, { number: row.number });
      return null;
    }),
  );
}

/**
 * Permanently deletes archived orders. A placed one takes its ordinary order, invoices and money entries with it, the same
 * rule the Orders page has. Order numbers are never issued again.
 */
export async function deleteB2bOrders(rt: Runtime, ctx: TenantContext, input: { ids: string[] }): Promise<B2bBulkResult> {
  assertPermission(ctx, "orders.delete");
  return each(input.ids, (id) =>
    withTenant(dbOf(rt), ctx.tenantId, async (tx) => {
      const { row } = await load(tx, ctx.tenantId, id);
      if (!row.archivedAt) return "Archive it before deleting it";
      if (row.orderId) {
        const [order] = await tx.select().from(schema.orders).where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, row.orderId))).for("update");
        if (order) await deleteOrderRecords(tx, rt, ctx, order);
      }
      await tx.delete(schema.b2bOrders).where(byId(ctx.tenantId, id));
      await tx.insert(schema.auditLogs).values({ tenantId: ctx.tenantId, actorType: ctx.actor.type, actorId: staffId(ctx), action: "b2b.order_deleted", targetType: "b2b_order", targetId: id, diff: { number: row.number, total: row.grandTotal, status: row.status } });
      return null;
    }),
  );
}
