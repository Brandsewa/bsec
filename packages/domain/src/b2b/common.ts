import { schema, QUEUE_NAMES, type Db, type withTenant } from "@bs/db";
import type { TenantContext } from "../context.ts";
import type { Runtime } from "../runtime.ts";

export type Tx = Parameters<Parameters<typeof withTenant>[2]>[0];

export const BALANCE_DUE = ["before_dispatch", "on_delivery", "after_delivery", "after_invoice"] as const;
export type BalanceDue = (typeof BALANCE_DUE)[number];

export interface PaymentTerm {
  id: string;
  name: string;
  advancePercent: number;
  balanceDue: BalanceDue;
  balanceDays: number;
}

export const DEFAULT_PAYMENT_TERMS: PaymentTerm[] = [
  { id: "full-advance", name: "Full advance", advancePercent: 100, balanceDue: "before_dispatch", balanceDays: 0 },
  { id: "part-60-delivery", name: "60% now, 40% on delivery", advancePercent: 60, balanceDue: "on_delivery", balanceDays: 0 },
  { id: "net-30", name: "Net 30", advancePercent: 0, balanceDue: "after_invoice", balanceDays: 30 },
  { id: "cod", name: "Cash on delivery", advancePercent: 0, balanceDue: "on_delivery", balanceDays: 0 },
];

export const bad = (message: string) => new Error(`Bad Request: ${message}`);
export const notFound = (what: string) => new Error(`Not Found: ${what} not found`);

export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function staffId(ctx: TenantContext): string | null {
  return ctx.actor.type === "staff" || ctx.actor.type === "agent" ? ctx.actor.userId : null;
}

export async function audit(tx: Tx, ctx: TenantContext, action: string, targetType: string, targetId: string, diff: Record<string, unknown>) {
  await tx.insert(schema.auditLogs).values({ tenantId: ctx.tenantId, actorType: ctx.actor.type, actorId: staffId(ctx), action, targetType, targetId, diff });
}

/** A context for work the store does on its own, such as turning a paid sales order into an order. */
export function systemContext(tenantId: string): TenantContext {
  return { tenantId, storeStatus: "live", actor: { type: "system" }, roles: [], permissions: ["orders.read", "orders.write"], requestId: crypto.randomUUID() };
}

export const dbOf = (rt: Runtime): Db => rt._db.db;

/** Tells the store's team (in-app and email). Queued, so it is sent after the business write (ADR-006). */
export async function notifyStore(rt: Runtime, tenantId: string, input: { eventKey: "store_b2b_po" | "store_b2b_payment" | "store_b2b_claim" | "store_b2b_reply"; eventRef: string; title: string; body: string; b2bOrderId: string }) {
  await rt._jobs?.send(QUEUE_NAMES.NOTIFICATION_DISPATCH, {
    eventKey: input.eventKey,
    tenantId,
    eventRef: input.eventRef,
    title: input.title,
    body: input.body,
    link: `/b2b/orders/${input.b2bOrderId}`,
    ctaLabel: "Open order",
  });
}

/** Emails the buyer about their order. */
export async function emailBuyer(rt: Runtime, tenantId: string, input: { toEmail: string; subject: string; lines: string[]; path: string; ctaLabel?: string; eventRef: string }) {
  await rt._jobs?.send(QUEUE_NAMES.B2B_EMAIL, { tenantId, ...input });
}

/** A row or value that has to be there (for example, what an insert just returned). */
export function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("B2B: expected a value");
  return value;
}
