import { and, desc, eq, gt, sql } from "drizzle-orm";
import { QUEUE_NAMES, schema, withTenant } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { assertDiscountCodeExists } from "../discounts/code-exists.ts";
import { loadEmailBrand } from "../system/email-context.ts";
import { isRecoverySuppressed } from "../system/cart-recovery.ts";
import { recoveryLinks } from "../system/cart-recovery-links.ts";

/** What the merchant can do for one abandoned cart (ADR-074): copy its recovery link, or write and send a message. */

async function loadCart(tx: Parameters<Parameters<typeof withTenant>[2]>[0], tenantId: string, cartId: string) {
  const [cart] = await tx.select().from(schema.carts).where(and(eq(schema.carts.tenantId, tenantId), eq(schema.carts.id, cartId))).limit(1);
  if (!cart || cart.status === "active") throw new Error("Not Found: that abandoned checkout no longer exists");
  return cart;
}

export async function getAbandonedRecoveryLink(rt: Runtime, ctx: TenantContext, input: { cartId: string }): Promise<{ url: string }> {
  assertPermission(ctx, "orders.write");
  return await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const cart = await loadCart(tx, ctx.tenantId, input.cartId);
    const brand = await loadEmailBrand(tx, ctx.tenantId);
    return { url: recoveryLinks(brand.baseUrl, ctx.tenantId, cart.id).recoveryUrl };
  });
}

export async function listAbandonedRecoveryMessages(rt: Runtime, ctx: TenantContext, input: { cartId: string }) {
  assertPermission(ctx, "orders.read");
  const m = schema.cartRecoveryMessages;
  return await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const rows = await tx
      .select()
      .from(m)
      .where(and(eq(m.tenantId, ctx.tenantId), eq(m.cartId, input.cartId)))
      .orderBy(desc(m.createdAt))
      .limit(20);
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind === "manual" ? ("manual" as const) : ("auto" as const),
      subject: r.subject,
      status: r.status as "queued" | "sending" | "sent" | "failed" | "skipped",
      note: r.error,
      createdAt: r.createdAt.toISOString(),
      sentAt: r.sentAt?.toISOString() ?? null,
    }));
  });
}

export async function sendAbandonedRecoveryMessage(
  rt: Runtime,
  ctx: TenantContext,
  input: { cartId: string; subject: string; message: string; discountCode?: string | undefined },
): Promise<{ messageId: string }> {
  assertPermission(ctx, "orders.write");
  const subject = input.subject.trim().slice(0, 150);
  const message = input.message.trim().slice(0, 1000);
  const discountCode = input.discountCode?.trim().slice(0, 60) || null;
  if (!subject || !message) throw new Error("Bad Request: write a subject and a message");

  const m = schema.cartRecoveryMessages;
  const messageId = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const cart = await loadCart(tx, ctx.tenantId, input.cartId);
    if (!cart.email) throw new Error("Bad Request: this shopper did not leave an email address");
    if (cart.status === "converted" || cart.recoveredAt) throw new Error("Bad Request: this shopper has already ordered");
    const [item] = await tx.select({ id: schema.cartItems.id }).from(schema.cartItems).where(and(eq(schema.cartItems.tenantId, ctx.tenantId), eq(schema.cartItems.cartId, cart.id))).limit(1);
    if (!item) throw new Error("Bad Request: this cart is empty");
    if (await isRecoverySuppressed(tx, ctx.tenantId, cart.email)) throw new Error("Bad Request: this shopper asked not to get these emails");
    if (discountCode) await assertDiscountCodeExists(tx, ctx.tenantId, discountCode);
    // A double click, or two staff at once, must not email the shopper twice.
    const [recent] = await tx
      .select({ id: m.id })
      .from(m)
      .where(and(eq(m.tenantId, ctx.tenantId), eq(m.cartId, cart.id), eq(m.kind, "manual"), gt(m.createdAt, sql`now() - interval '5 minutes'`)))
      .limit(1);
    if (recent) throw new Error("Conflict: a message was just sent to this shopper. Wait a few minutes before sending another.");

    const [row] = await tx
      .insert(m)
      .values({ tenantId: ctx.tenantId, cartId: cart.id, kind: "manual", subject, message, discountCode, createdBy: ctx.actor.type === "staff" ? ctx.actor.userId : ctx.actor.type })
      .returning({ id: m.id });
    if (!row) throw new Error("Failed to save the message");
    await tx.insert(schema.auditLogs).values({
      tenantId: ctx.tenantId,
      actorType: ctx.actor.type === "staff" ? "staff" : "system",
      actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null,
      action: "abandoned_checkout.message_sent",
      targetType: "cart",
      targetId: cart.id,
      diff: { subject, discountCode },
    });
    return row.id;
  });

  // After commit. If the queue is unreachable the sweep picks the queued row up.
  await rt._jobs?.send(QUEUE_NAMES.CART_RECOVERY_EMAIL, { tenantId: ctx.tenantId, messageId });
  return { messageId };
}
