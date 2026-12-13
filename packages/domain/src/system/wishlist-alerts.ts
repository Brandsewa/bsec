import { and, eq, inArray, lt } from "drizzle-orm";
import { type Db, schema, withTenant } from "@bs/db";
import { formatMoney } from "@bs/contracts/money";
import { withMarketScope } from "../markets/scope.ts";
import { getWishlistSettings, visibleSummaries } from "../customers/wishlist.ts";
import { sendTransactionalEmail } from "./email.ts";

/** A drop smaller than this is rounding or a currency move, not news. */
const MIN_DROP = 0.05;
const QUIET_MS = 24 * 60 * 60 * 1000;
const HISTORY_MS = 730 * 24 * 60 * 60 * 1000;
const MAX_LINES = 6;

type Item = typeof schema.wishlistItems.$inferSelect;
interface Hit {
  item: Item;
  title: string;
  note: string;
  alertedPrice: number | null;
}

/**
 * Back-in-stock and price-drop emails for one store (ADR-059). Only subscribed customers are written to (the mailer checks
 * again), at most one email per customer per day. Emails are sent outside the reading transaction.
 */
export async function sweepWishlistAlerts(db: Db, tenantId: string, now: Date = new Date()): Promise<{ emailsSent: number }> {
  await withTenant(db, tenantId, (tx) =>
    tx.delete(schema.wishlistEvents).where(and(eq(schema.wishlistEvents.tenantId, tenantId), lt(schema.wishlistEvents.at, new Date(now.getTime() - HISTORY_MS)))),
  );
  const settings = await getWishlistSettings(db, tenantId);
  if (!settings.enabled || (!settings.backInStockAlerts && !settings.priceDropAlerts)) return { emailsSent: 0 };

  const rows = await withTenant(db, tenantId, (tx) =>
    tx
      .select({ item: schema.wishlistItems, email: schema.customers.email, state: schema.customers.marketingState, accepts: schema.customers.acceptsMarketing })
      .from(schema.wishlistItems)
      .innerJoin(schema.customers, and(eq(schema.customers.tenantId, schema.wishlistItems.tenantId), eq(schema.customers.id, schema.wishlistItems.customerId)))
      .where(and(eq(schema.wishlistItems.tenantId, tenantId), eq(schema.customers.status, "active"))),
  );
  if (rows.length === 0) return { emailsSent: 0 };

  // Current price and stock, per market (null = the base market).
  const current = new Map<string, { title: string; price: number | null; inStock: boolean }>();
  const markets = new Set(rows.map((r) => r.item.marketId));
  for (const marketId of markets) {
    const ids = [...new Set(rows.filter((r) => r.item.marketId === marketId).map((r) => r.item.productId))];
    const summaries = await withMarketScope(db, { tenantId, marketId }, (tx) => visibleSummaries(tx, { tenantId, marketId }, ids));
    for (const s of summaries) {
      current.set(`${marketId}:${s.id}`, { title: s.title, price: s.priceOnRequest ? null : s.priceMin, inStock: s.quickAdd?.inStock ?? true });
    }
  }

  const soldOut: string[] = [];
  const perCustomer = new Map<string, { email: string; subscribed: boolean; hits: Hit[]; lastAlert: number }>();
  for (const { item, email, state, accepts } of rows) {
    const entry = perCustomer.get(item.customerId) ?? { email, subscribed: Boolean(accepts) && state === "subscribed", hits: [], lastAlert: 0 };
    perCustomer.set(item.customerId, entry);
    entry.lastAlert = Math.max(entry.lastAlert, item.alertedAt?.getTime() ?? 0);
    const live = current.get(`${item.marketId}:${item.productId}`);
    if (!live) continue;
    if (!live.inStock) {
      if (!item.awaitingRestock) soldOut.push(item.id);
      continue;
    }
    const baseline = item.alertedPrice ?? item.priceAtSave;
    const dropped = settings.priceDropAlerts && live.price !== null && baseline !== null && live.price <= baseline * (1 - MIN_DROP);
    const returned = settings.backInStockAlerts && item.awaitingRestock;
    if (!dropped && !returned) continue;
    const notes = [returned ? "back in stock" : null, dropped ? `now ${formatMoney(live.price as number, item.currency ?? "INR")}` : null];
    entry.hits.push({ item, title: live.title, note: notes.filter(Boolean).join(", "), alertedPrice: dropped ? live.price : item.alertedPrice });
  }

  if (soldOut.length > 0) {
    await withTenant(db, tenantId, (tx) =>
      tx.update(schema.wishlistItems).set({ awaitingRestock: true }).where(and(eq(schema.wishlistItems.tenantId, tenantId), inArray(schema.wishlistItems.id, soldOut))),
    );
  }

  let emailsSent = 0;
  for (const [customerId, entry] of perCustomer) {
    if (!entry.subscribed || entry.hits.length === 0 || now.getTime() - entry.lastAlert < QUIET_MS) continue;
    const result = await sendTransactionalEmail(db, {
      tenantId,
      template: "wishlist_alert",
      toEmail: entry.email,
      subject: "News from your saved products",
      data: { items: entry.hits.slice(0, MAX_LINES).map((h) => ({ title: h.title, note: h.note })) },
      eventRef: `wishlist_${customerId}_${now.toISOString().slice(0, 10)}`,
      eventKey: "wishlist_alert",
    });
    if (result.status === "failed") {
      // Keep the alert pending, but wait a day before the next try instead of logging a failure every hour.
      await withTenant(db, tenantId, (tx) =>
        tx.update(schema.wishlistItems).set({ alertedAt: now }).where(and(eq(schema.wishlistItems.tenantId, tenantId), inArray(schema.wishlistItems.id, entry.hits.map((h) => h.item.id)))),
      );
    }
    if (result.status !== "sent") continue;
    emailsSent += 1;
    await withTenant(db, tenantId, async (tx) => {
      for (const h of entry.hits) {
        await tx
          .update(schema.wishlistItems)
          .set({ awaitingRestock: false, alertedPrice: h.alertedPrice, alertedAt: now })
          .where(and(eq(schema.wishlistItems.tenantId, tenantId), eq(schema.wishlistItems.id, h.item.id)));
      }
    });
  }
  return { emailsSent };
}
