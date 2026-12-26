import { and, eq, inArray, isNotNull, isNull, lt, lte, gte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { type Db, schema, withTenant } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import type { TenantContext } from "../context.ts";
import { parseCheckoutSettings, type AbandonedCheckoutStepConfig } from "../admin/checkout-config.ts";
import { addToCart, getOrCreateCart } from "../storefront/cart.ts";
import { sendTransactionalEmail } from "./email.ts";
import { recoveryEmailHash, verifyRecoveryToken } from "./cart-recovery-links.ts";

/**
 * Abandoned cart recovery (ADR-074): which reminder is due, sending it once, the recovery link and opting out.
 * A reminder is first written as a `queued` row (one per cart and step), then emailed by the job that claims that row.
 */

const STALE_AFTER_MS = 48 * 3600_000;
const REQUEUE_AFTER_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;
const BATCH = 200;
const DEFAULT_SUBJECTS = ["Did you leave something behind?", "Your cart is still waiting", "A last reminder about your cart"];

export const defaultRecoverySubject = (step: number): string => DEFAULT_SUBJECTS[step] ?? "Did you leave something behind?";

async function readRecoverySettings(tx: Db, tenantId: string) {
  const [row] = await tx
    .select({ checkout: schema.storeSettings.checkout })
    .from(schema.storeSettings)
    .where(eq(schema.storeSettings.tenantId, tenantId))
    .limit(1);
  return parseCheckoutSettings(row?.checkout).abandoned;
}

/**
 * An order placed after the shopper left, from this cart, with the same email, or by the customer account that owns the
 * cart or its email (signed in, they may give another contact address): nothing more should be sent.
 */
async function hasOrderedSince(tx: Db, tenantId: string, cart: { id: string; email: string | null; customerId: string | null; lastActivityAt: Date }): Promise<boolean> {
  const matches = [eq(schema.orders.cartId, cart.id)];
  if (cart.customerId) matches.push(eq(schema.orders.customerId, cart.customerId));
  if (cart.email) {
    matches.push(eq(schema.orders.email, cart.email));
    matches.push(
      sql`${schema.orders.customerId} IN (SELECT c.id FROM customers c WHERE c.tenant_id = ${tenantId} AND c.email = ${cart.email})`,
    );
  }
  const [row] = await tx
    .select({ id: schema.orders.id })
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.tenantId, tenantId),
        gte(schema.orders.placedAt, cart.lastActivityAt),
        sql`${schema.orders.number} NOT LIKE 'PEND-%'`,
        or(...matches),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/** Opted out of reminders from this store, or out of its marketing altogether. */
export async function isRecoverySuppressed(tx: Db, tenantId: string, email: string): Promise<boolean> {
  const [own] = await tx
    .select({ id: schema.cartRecoverySuppressions.id })
    .from(schema.cartRecoverySuppressions)
    .where(and(eq(schema.cartRecoverySuppressions.tenantId, tenantId), eq(schema.cartRecoverySuppressions.emailHash, recoveryEmailHash(email))))
    .limit(1);
  if (own) return true;
  const [customer] = await tx
    .select({ id: schema.customers.id })
    .from(schema.customers)
    .where(and(eq(schema.customers.tenantId, tenantId), eq(schema.customers.email, email.trim().toLowerCase()), eq(schema.customers.marketingState, "unsubscribed")))
    .limit(1);
  return Boolean(customer);
}

/** Minutes after the shopper left at which each step is due. A step is never due before the cart counts as abandoned. */
function dueMinutes(steps: AbandonedCheckoutStepConfig[], detectAfterMinutes: number): number[] {
  return steps.map((s) => Math.max(s.delayHours * 60, detectAfterMinutes));
}

/**
 * Writes the reminders that are due for a store's abandoned carts and returns every row waiting to be sent, including
 * ones whose job was lost. Only the newest due step is sent: a missed earlier one is not sent late on top of it, and a
 * step more than 48 hours overdue is dropped.
 */
export async function queueDueRecoveryMessages(tx: Db, tenantId: string, now = new Date()): Promise<string[]> {
  const settings = await readRecoverySettings(tx, tenantId);
  // A message the merchant wrote is sent (and retried) whether or not automatic reminders are on.
  if (settings.recoveryEnabled) await queueAutomaticSteps(tx, tenantId, settings, now);
  return await waitingMessageIds(tx, tenantId, now);
}

async function queueAutomaticSteps(tx: Db, tenantId: string, settings: Awaited<ReturnType<typeof readRecoverySettings>>, now: Date): Promise<void> {
  // No steps stored = the single reminder stores had before steps existed.
  const steps = settings.steps.length ? settings.steps : [{ delayHours: 1 }];
  const due = dueMinutes(steps, settings.detectAfterMinutes);
  const oldest = new Date(now.getTime() - Math.max(...due) * 60_000 - STALE_AFTER_MS);
  const enabledAt = settings.enabledAt ? new Date(settings.enabledAt) : null;

  const candidates = await tx
    .select({
      id: schema.carts.id,
      email: schema.carts.email,
      customerId: schema.carts.customerId,
      lastActivityAt: schema.carts.lastActivityAt,
      recoverySentAt: schema.carts.recoverySentAt,
    })
    .from(schema.carts)
    .where(
      and(
        eq(schema.carts.tenantId, tenantId),
        eq(schema.carts.status, "abandoned"),
        isNotNull(schema.carts.email),
        isNull(schema.carts.recoveredAt),
        lte(schema.carts.lastActivityAt, new Date(now.getTime() - Math.min(...due) * 60_000)),
        gte(schema.carts.lastActivityAt, enabledAt && enabledAt > oldest ? enabledAt : oldest),
        sql`EXISTS (SELECT 1 FROM ${schema.cartItems} ci WHERE ci.tenant_id = ${tenantId} AND ci.cart_id = "carts"."id")`,
      ),
    )
    .orderBy(schema.carts.lastActivityAt);

  const sentRows = candidates.length
    ? await tx
        .select({ cartId: schema.cartRecoveryMessages.cartId, step: schema.cartRecoveryMessages.step, createdAt: schema.cartRecoveryMessages.createdAt })
        .from(schema.cartRecoveryMessages)
        .where(and(eq(schema.cartRecoveryMessages.tenantId, tenantId), inArray(schema.cartRecoveryMessages.cartId, candidates.map((c) => c.id))))
    : [];

  let queued = 0;
  for (const cart of candidates) {
    if (queued >= BATCH) break;
    const history = sentRows.filter((r) => r.cartId === cart.id);
    // Emailed by the code that kept no history: leave that cart alone.
    if (cart.recoverySentAt && history.length === 0) continue;
    // Never two reminders close together, a message the merchant wrote included.
    if (history.some((r) => now.getTime() - r.createdAt.getTime() < 3600_000)) continue;

    // `due` is ascending, as the steps are: the last one reached is the newest.
    const dueAt = due.map((m) => cart.lastActivityAt.getTime() + m * 60_000).filter((t) => t <= now.getTime());
    const index = dueAt.length - 1;
    const newest = dueAt[index];
    if (newest === undefined || now.getTime() - newest > STALE_AFTER_MS) continue;
    if (history.some((r) => r.step !== null && r.step >= index)) continue;
    const step = steps[index];
    if (!step || !cart.email) continue;
    if ((await hasOrderedSince(tx, tenantId, cart)) || (await isRecoverySuppressed(tx, tenantId, cart.email))) continue;

    const inserted = await tx
      .insert(schema.cartRecoveryMessages)
      .values({
        tenantId,
        cartId: cart.id,
        kind: "auto",
        step: index,
        subject: step.subject ?? defaultRecoverySubject(index),
        message: step.message ?? null,
        discountCode: step.discountCode ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: schema.cartRecoveryMessages.id });
    queued += inserted.length;
  }
}

/** Rows written just now, and older ones whose job was lost or whose send failed. */
async function waitingMessageIds(tx: Db, tenantId: string, now: Date): Promise<string[]> {
  const waiting = await tx
    .select({ id: schema.cartRecoveryMessages.id })
    .from(schema.cartRecoveryMessages)
    .where(
      and(
        eq(schema.cartRecoveryMessages.tenantId, tenantId),
        eq(schema.cartRecoveryMessages.status, "queued"),
        sql`(${schema.cartRecoveryMessages.attempts} = 0 AND ${schema.cartRecoveryMessages.createdAt} >= ${now.toISOString()}::timestamptz
             OR ${schema.cartRecoveryMessages.updatedAt} < ${new Date(now.getTime() - REQUEUE_AFTER_MS).toISOString()}::timestamptz)`,
        lt(schema.cartRecoveryMessages.attempts, MAX_ATTEMPTS),
      ),
    )
    .limit(BATCH);
  return waiting.map((r) => r.id);
}

export type RecoveryDelivery = "sent" | "skipped" | "failed" | "retry" | "not_claimed";

/**
 * Sends one queued reminder. The row is claimed first, so two jobs for it send one email; a crash after the claim leaves
 * it unsent rather than risking a second copy. Everything that can stop a reminder is checked again here.
 */
export async function deliverRecoveryMessage(db: Db, tenantId: string, messageId: string): Promise<RecoveryDelivery> {
  const m = schema.cartRecoveryMessages;
  const claimed = await withTenant(db, tenantId, async (tx) => {
    const [row] = await tx
      .update(m)
      .set({ status: "sending", updatedAt: new Date() })
      .where(and(eq(m.tenantId, tenantId), eq(m.id, messageId), eq(m.status, "queued")))
      .returning();
    if (!row) return null;
    const [cart] = await tx.select().from(schema.carts).where(and(eq(schema.carts.tenantId, tenantId), eq(schema.carts.id, row.cartId))).limit(1);
    const stop = !cart?.email
      ? "no email address"
      : cart.status === "converted" || cart.recoveredAt || (await hasOrderedSince(tx, tenantId, cart))
        ? "the shopper has ordered"
        : (await isRecoverySuppressed(tx, tenantId, cart.email))
          ? "the shopper opted out"
          : row.kind === "auto" && !(await readRecoverySettings(tx, tenantId)).recoveryEnabled
            ? "automatic reminders are off"
            : null;
    if (stop) {
      await tx.update(m).set({ status: "skipped", error: stop, updatedAt: new Date() }).where(eq(m.id, row.id));
      return { row, email: null };
    }
    return { row, email: cart?.email ?? null };
  });

  if (!claimed) return "not_claimed";
  if (!claimed.email) return "skipped";
  const { row, email } = claimed;

  const result = await sendTransactionalEmail(db, {
    tenantId,
    template: "abandoned_cart_recovery",
    toEmail: email,
    subject: row.subject,
    data: { cartId: row.cartId, message: row.message, discountCode: row.discountCode },
    eventRef: `cart_recovery_${row.id}`,
  });

  const attempts = row.attempts + 1;
  const outcome: RecoveryDelivery =
    result.status === "sent"
      ? "sent"
      : result.status === "failed"
        ? attempts < MAX_ATTEMPTS && !result.error?.toLowerCase().includes("not configured")
          ? "retry"
          : "failed"
        : "skipped";

  await withTenant(db, tenantId, async (tx) => {
    await tx
      .update(m)
      .set({
        status: outcome === "retry" ? "queued" : outcome,
        attempts,
        error: result.error?.slice(0, 500) ?? (outcome === "skipped" ? result.status : null),
        sentAt: outcome === "sent" ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(eq(m.id, row.id));
    if (outcome === "sent") {
      await tx
        .update(schema.carts)
        .set({ recoverySentAt: sql`coalesce(${schema.carts.recoverySentAt}, now())` })
        .where(and(eq(schema.carts.tenantId, tenantId), eq(schema.carts.id, row.cartId)));
    }
  });
  return outcome;
}

/** Called when a cart becomes an order: if it was restored from an abandoned one, that one is now recovered. */
export async function markRecoverySource(tx: Db, tenantId: string, cartId: string): Promise<void> {
  await tx
    .update(schema.carts)
    .set({ recoveredAt: sql`coalesce(${schema.carts.recoveredAt}, now())` })
    .where(
      and(
        eq(schema.carts.tenantId, tenantId),
        sql`${schema.carts.id} = (SELECT c.recovered_from_cart_id FROM carts c WHERE c.tenant_id = ${tenantId} AND c.id = ${cartId})`,
      ),
    );
}

/**
 * Puts an abandoned cart's items back in front of whoever opened the link. On the shopper's own device their cart is used
 * as it is. Anywhere else the items are copied into a new (or their current) cart: the abandoned one holds an email and
 * perhaps an address, so its token is never handed out. Returns null when the link is no good.
 */
export async function restoreRecoveryCart(
  rt: Runtime,
  ctx: TenantContext,
  input: { token: string; currentCartToken?: string | undefined; discountCode?: string | undefined; marketId?: string | null | undefined },
): Promise<{ cartToken: string; itemCount: number } | null> {
  const cartId = verifyRecoveryToken(ctx.tenantId, "restore", input.token);
  if (!cartId) return null;
  const db = rt._db.db;

  const source = await withTenant(db, ctx.tenantId, async (tx) => {
    const [cart] = await tx.select().from(schema.carts).where(and(eq(schema.carts.tenantId, ctx.tenantId), eq(schema.carts.id, cartId))).limit(1);
    if (!cart) return null;
    const items = await tx.select().from(schema.cartItems).where(and(eq(schema.cartItems.tenantId, ctx.tenantId), eq(schema.cartItems.cartId, cartId)));
    const [current] = input.currentCartToken
      ? await tx
          .select({ token: schema.carts.token, status: schema.carts.status })
          .from(schema.carts)
          .where(and(eq(schema.carts.tenantId, ctx.tenantId), eq(schema.carts.token, input.currentCartToken)))
          .limit(1)
      : [];
    return { cart, items, current };
  });
  if (!source) return null;

  const usable = source.current && source.current.status !== "converted" ? source.current.token : undefined;
  let target = await getOrCreateCart(rt, ctx, usable, undefined, input.marketId ?? source.cart.marketId);

  if (target.id !== source.cart.id && source.cart.status !== "converted") {
    const have = new Set(target.items.map((i) => i.variantId));
    for (const item of source.items) {
      const quantity = item.quantity - item.autoFreeQty;
      if (quantity <= 0 || have.has(item.variantId)) continue;
      try {
        target = await addToCart(rt, ctx, {
          token: target.token,
          variantId: item.variantId,
          quantity,
          ...(item.properties ? { properties: item.properties as Record<string, unknown> } : {}),
        });
      } catch {
        // No longer sold, or not sold where this shopper is: the rest of the cart still comes back.
      }
    }
    await withTenant(db, ctx.tenantId, async (tx) => {
      await tx.update(schema.carts).set({ recoveredFromCartId: source.cart.id }).where(and(eq(schema.carts.tenantId, ctx.tenantId), eq(schema.carts.id, target.id)));
    });
  }

  // The same as typing the code in the cart: the discount engine decides whether it applies.
  const code = input.discountCode?.trim().slice(0, 60);
  if (code) {
    await withTenant(db, ctx.tenantId, async (tx) => {
      await tx
        .update(schema.carts)
        .set({ discountCodes: sql`CASE WHEN ${code} = ANY(${schema.carts.discountCodes}) THEN ${schema.carts.discountCodes} ELSE array_append(${schema.carts.discountCodes}, ${code}) END` })
        .where(and(eq(schema.carts.tenantId, ctx.tenantId), eq(schema.carts.id, target.id)));
    });
  }

  return { cartToken: target.token, itemCount: target.itemCount };
}

/** Read-only look at an opt-out link, for the confirmation page. Nothing changes on GET. */
export async function getRecoveryUnsubscribeView(db: Db, tenantId: string, token: string): Promise<"subscribed" | "unsubscribed" | "invalid"> {
  const cartId = verifyRecoveryToken(tenantId, "unsubscribe", token);
  if (!cartId) return "invalid";
  return await withTenant(db, tenantId, async (tx) => {
    const [cart] = await tx.select({ email: schema.carts.email }).from(schema.carts).where(and(eq(schema.carts.tenantId, tenantId), eq(schema.carts.id, cartId))).limit(1);
    if (!cart?.email) return "invalid";
    return (await isRecoverySuppressed(tx, tenantId, cart.email)) ? "unsubscribed" : "subscribed";
  });
}

/** Stops cart reminders to the address behind the link. Safe to repeat; false for a bad or another store's link. */
export async function unsubscribeFromRecovery(db: Db, tenantId: string, token: string): Promise<boolean> {
  const cartId = verifyRecoveryToken(tenantId, "unsubscribe", token);
  if (!cartId) return false;
  return await withTenant(db, tenantId, async (tx) => {
    const [cart] = await tx.select({ email: schema.carts.email }).from(schema.carts).where(and(eq(schema.carts.tenantId, tenantId), eq(schema.carts.id, cartId))).limit(1);
    if (!cart?.email) return false;
    await tx.insert(schema.cartRecoverySuppressions).values({ tenantId, emailHash: recoveryEmailHash(cart.email) }).onConflictDoNothing();
    return true;
  });
}

const CartContactSchema = z.object({
  email: z.string().trim().email().max(254),
  phone: z.string().trim().max(30).optional(),
});

/** Saves the shopper's contact details on an open cart with items while cart recovery is enabled. Never returns or logs the email. */
export async function saveCartContact(
  rt: Runtime,
  ctx: TenantContext,
  input: { token: string; email: string; phone?: string | undefined },
): Promise<{ ok: true }> {
  const parsed = CartContactSchema.safeParse({ email: input.email, phone: input.phone });
  if (!parsed.success) {
    throw new Error("Bad Request: Enter a valid email address.");
  }
  const email = parsed.data.email.toLowerCase();
  const phone = parsed.data.phone ? parsed.data.phone.slice(0, 30) : undefined;

  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const settings = await readRecoverySettings(tx, ctx.tenantId);
    if (!settings.recoveryEnabled) return;

    await tx
      .update(schema.carts)
      .set({
        email,
        ...(phone !== undefined ? { phone } : {}),
        lastActivityAt: new Date(),
      })
      .where(
        and(
          eq(schema.carts.tenantId, ctx.tenantId),
          eq(schema.carts.token, input.token),
          eq(schema.carts.status, "active"),
          sql`EXISTS (SELECT 1 FROM ${schema.cartItems} ci WHERE ci.tenant_id = ${ctx.tenantId} AND ci.cart_id = ${schema.carts.id})`,
        ),
      );
  });

  return { ok: true };
}
