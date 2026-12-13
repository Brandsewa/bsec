import { and, asc, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { assertPermission, type TenantContext } from "../context.ts";
import type { Runtime } from "../runtime.ts";
import { audit, bad, dbOf, emailBuyer, must, notFound, notifyStore, type Tx } from "./common.ts";
import type { Buyer } from "./companies.ts";
import type { B2bOrderRow } from "./money.ts";

/** The conversation on one deal (owner decision 2026-12-13). Both sides read the same thread. */
export interface B2bMessage {
  id: string;
  author: "merchant" | "buyer";
  authorName: string;
  kind: "message" | "change" | "note" | "decline" | "cancel";
  body: string;
  createdAt: string;
}

type NewMessage = Pick<B2bMessage, "author" | "authorName" | "kind" | "body">;

const inThread = (tenantId: string, orderId: string) => and(eq(schema.b2bMessages.tenantId, tenantId), eq(schema.b2bMessages.b2bOrderId, orderId));

/** What was said before the thread existed, from the single fields that kept only the latest of each. */
function fromFields(o: B2bOrderRow): Array<NewMessage & { createdAt: Date }> {
  const out: Array<NewMessage & { createdAt: Date }> = [];
  if (o.buyerNote) out.push({ author: "buyer", authorName: "", kind: "note", body: o.buyerNote, createdAt: o.createdAt });
  if (o.merchantNote) out.push({ author: "merchant", authorName: "", kind: "note", body: o.merchantNote, createdAt: o.sentAt ?? o.updatedAt });
  if (o.changeNote) out.push({ author: "buyer", authorName: "", kind: o.status === "cancelled" ? "decline" : "change", body: o.changeNote, createdAt: o.updatedAt });
  if (o.declineReason) out.push({ author: "merchant", authorName: "", kind: "decline", body: o.declineReason, createdAt: o.updatedAt });
  return out;
}

export async function threadOf(tx: Tx, tenantId: string, order: B2bOrderRow): Promise<B2bMessage[]> {
  const rows = await tx.select().from(schema.b2bMessages).where(inThread(tenantId, order.id)).orderBy(asc(schema.b2bMessages.createdAt), asc(schema.b2bMessages.id));
  if (rows.length > 0) {
    return rows.map((r) => ({ id: r.id, author: r.author as B2bMessage["author"], authorName: r.authorName, kind: r.kind as B2bMessage["kind"], body: r.body, createdAt: r.createdAt.toISOString() }));
  }
  return fromFields(order)
    .sort((a, z) => a.createdAt.getTime() - z.createdAt.getTime())
    .map((m, i) => ({ ...m, id: `${order.id}-${i}`, createdAt: m.createdAt.toISOString() }));
}

/**
 * Writes the thread down before it is added to, so earlier notes are not lost when a field is later cleared. Call with
 * the row as it was before the change.
 */
export async function keepThread(tx: Tx, tenantId: string, order: B2bOrderRow): Promise<void> {
  const [any] = await tx.select({ id: schema.b2bMessages.id }).from(schema.b2bMessages).where(inThread(tenantId, order.id)).limit(1);
  if (any) return;
  const earlier = fromFields(order);
  if (earlier.length > 0) await tx.insert(schema.b2bMessages).values(earlier.map((m) => ({ tenantId, b2bOrderId: order.id, ...m })));
}

export async function addMessage(tx: Tx, tenantId: string, orderId: string, message: NewMessage) {
  const [row] = await tx.insert(schema.b2bMessages).values({ tenantId, b2bOrderId: orderId, ...message }).returning({ id: schema.b2bMessages.id });
  return must(row).id;
}

const clean = (body: string) => {
  const text = body.trim().slice(0, 2000);
  if (!text) throw bad("Write a message");
  return text;
};

const lockedOrder = async (tx: Tx, tenantId: string, id: string) => {
  const [row] = await tx.select().from(schema.b2bOrders).where(and(eq(schema.b2bOrders.tenantId, tenantId), eq(schema.b2bOrders.id, id))).for("update");
  // A draft is the buyer's own until they send it.
  if (!row || row.status === "draft") throw notFound("Order");
  return row;
};

/** The store writes to the buyer; the buyer is emailed. */
export async function postB2bMessage(rt: Runtime, ctx: TenantContext, input: { id: string; body: string }): Promise<{ ok: true }> {
  assertPermission(ctx, "orders.write");
  const body = clean(input.body);
  const sent = await withTenant(dbOf(rt), ctx.tenantId, async (tx) => {
    const order = await lockedOrder(tx, ctx.tenantId, input.id);
    const [staff] = ctx.actor.type === "staff" ? await tx.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, ctx.actor.userId)).limit(1) : [];
    await keepThread(tx, ctx.tenantId, order);
    const messageId = await addMessage(tx, ctx.tenantId, order.id, { author: "merchant", authorName: staff?.name ?? "", kind: "message", body });
    await audit(tx, ctx, "b2b.message_sent", "b2b_order", order.id, { number: order.number });
    const [buyer] = order.customerId ? await tx.select({ email: schema.customers.email }).from(schema.customers).where(and(eq(schema.customers.tenantId, ctx.tenantId), eq(schema.customers.id, order.customerId))).limit(1) : [];
    return { messageId, number: order.number, email: buyer ? String(buyer.email) : null };
  });
  if (sent.email) {
    await emailBuyer(rt, ctx.tenantId, { toEmail: sent.email, subject: `New message about order ${sent.number}`, lines: [body], path: `/account/trade/orders/${input.id}`, ctaLabel: "Reply", eventRef: `b2b_msg_${sent.messageId}` });
  }
  return { ok: true as const };
}

/** The buyer writes to the store; the team is alerted in the app and by email. */
export async function postBuyerB2bMessage(rt: Runtime, tenantId: string, buyer: Buyer, input: { id: string; body: string }): Promise<{ ok: true }> {
  const body = clean(input.body);
  const sent = await withTenant(dbOf(rt), tenantId, async (tx) => {
    const order = await lockedOrder(tx, tenantId, input.id);
    if (order.companyId !== buyer.company.id) throw notFound("Order");
    await keepThread(tx, tenantId, order);
    const messageId = await addMessage(tx, tenantId, order.id, { author: "buyer", authorName: buyer.name || buyer.email, kind: "message", body });
    return { messageId, number: order.number };
  });
  await notifyStore(rt, tenantId, { eventKey: "store_b2b_reply", eventRef: `b2b_msg_${sent.messageId}`, title: `Message on ${sent.number} from ${buyer.company.name}`, body, b2bOrderId: input.id });
  return { ok: true as const };
}
