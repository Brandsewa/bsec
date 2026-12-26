import { and, eq, lt, sql } from "drizzle-orm";
import { type Db, withTenant, schema, QUEUE_NAMES } from "@bs/db";
import { deliverRecoveryMessage, queueDueRecoveryMessages } from "./cart-recovery.ts";
import { deleteHeldOrder } from "../orders/held-orders.ts";
import { parseCheckoutSettings } from "../admin/checkout-config.ts";

export interface SweepAbandonedCartsResult {
  abandonedCount: number;
  /** Reminders handed to the email job (or sent directly without one). */
  emailsSentCount: number;
}

/**
 * Sweeps inactive shopping carts and transitions them to 'abandoned' status (PLAN §5.5, §11 domain events).
 * Any active cart with last_activity_at older than the store's `detectAfterMinutes` (Settings > Checkout, default 60)
 * is marked 'abandoned'. Then the store's due recovery reminders are written and, after that commits, handed to the
 * cart.recovery_email job (ADR-074); without a jobs provider they are sent directly.
 */
export async function sweepAbandonedCarts(
  db: Db,
  tenantId: string,
  opts: {
    inactiveThresholdMinutes?: number;
    sendRecoveryEmail?: boolean;
    jobs?: { send: (queue: string, data: object) => Promise<unknown> } | undefined;
    log?: { warn: (obj: object, msg: string) => void } | undefined;
    now?: Date | undefined;
  } = {},
): Promise<SweepAbandonedCartsResult> {
  const now = opts.now ?? new Date();
  const { abandonedCarts, messageIds } = await withTenant(db, tenantId, async (tx) => {
    const [settingsRow] = await tx
      .select({ checkout: schema.storeSettings.checkout })
      .from(schema.storeSettings)
      .where(eq(schema.storeSettings.tenantId, tenantId))
      .limit(1);
    const { detectAfterMinutes } = parseCheckoutSettings(settingsRow?.checkout).abandoned;
    const thresholdDate = new Date(now.getTime() - (opts.inactiveThresholdMinutes ?? detectAfterMinutes) * 60 * 1000);

    // Carts that are 'active' but last_activity_at < thresholdDate become 'abandoned'
    const abandonedCarts = await tx
      .update(schema.carts)
      .set({ status: "abandoned" })
      .where(and(eq(schema.carts.status, "active"), lt(schema.carts.lastActivityAt, thresholdDate)))
      .returning({ id: schema.carts.id, token: schema.carts.token });

    const messageIds = opts.sendRecoveryEmail === false ? [] : await queueDueRecoveryMessages(tx, tenantId, now);

    // Online orders that were never paid (closed tab, no callback) are only holds with a temporary number: after a day, when
    // the gateway can no longer take the payment, they are removed. Their cart is already swept to abandoned above.
    const staleHolds = await tx
      .select({ id: schema.orders.id })
      .from(schema.orders)
      .where(and(sql`${schema.orders.number} LIKE 'PEND-%'`, lt(schema.orders.createdAt, new Date(Date.now() - 24 * 60 * 60 * 1000))));
    for (const h of staleHolds) await deleteHeldOrder(tx, tenantId, h.id);

    return { abandonedCarts, messageIds };
  });

  // Committed. The domain event carries no address: emails come from the reminder rows below.
  let emailsSentCount = 0;
  if (opts.jobs) {
    for (const cart of abandonedCarts) {
      await opts.jobs.send(QUEUE_NAMES.CART_ABANDONED, { tenantId, cartId: cart.id, token: cart.token });
    }
    for (const messageId of messageIds) {
      await opts.jobs.send(QUEUE_NAMES.CART_RECOVERY_EMAIL, { tenantId, messageId });
      emailsSentCount++;
    }
  } else {
    for (const messageId of messageIds) {
      const outcome = await deliverRecoveryMessage(db, tenantId, messageId);
      if (outcome === "sent") emailsSentCount++;
      else if (outcome === "retry" || outcome === "failed") opts.log?.warn({ messageId, status: outcome }, "abandoned-cart recovery email not sent");
    }
  }

  return { abandonedCount: abandonedCarts.length, emailsSentCount };
}
