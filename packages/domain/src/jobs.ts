import { loadEmailBrand } from "./system/email-context.ts";
import { runB2bReminderSweep } from "./b2b/reminders.ts";
import { PgBoss } from "pg-boss";
import type { ImportImageJob } from "./catalog/bulk-io/import-images.ts";
import type { ImportSupplierImagesJob } from "./suppliers/catalog.ts";
import { formatMoney } from "@bs/contracts/money";
import type { Logger } from "pino";
import { QUEUE_NAMES } from "@bs/db";
import { createDb, type Db, type DbHandle, withTenant } from "@bs/db";
import { expireOldReservations } from "./catalog/inventory-reservations.ts";
import { processWebhookInboxItem } from "./system/webhooks.ts";
import { cleanupExpiredIdempotencyKeys } from "./system/idempotency.ts";
import { sendTransactionalEmail } from "./system/email.ts";
import type { NotifyInput } from "./notifications/dispatcher.ts";
import { sweepWishlistAlerts } from "./system/wishlist-alerts.ts";
import { sweepAbandonedCarts } from "./system/abandoned-carts.ts";
import { deliverRecoveryMessage } from "./system/cart-recovery.ts";
import { schema } from "@bs/db";
import { eq, and, notInArray } from "drizzle-orm";
import { acquireTenantJobSlot, cleanExpiredRateLimits, reapStaleTenantJobSlots, releaseTenantJobSlot } from "./system/rate-limit.ts";
import { runTrialExpirySweep } from "./saas/trial-expiry.ts";
import { sweepPendingCustomDomains } from "./domains/service.ts";
import { isMarketingAllowed } from "./system/tenant-lifecycle.ts";
import { handleFinancePost, runFinanceReconcileSweep } from "./finance/index.ts";
import { readTrackingConfig } from "./admin/order-settings.ts";
import { handleStaffInviteEmailJob, type StaffInviteEmailJob } from "./admin/invite-email.ts";

/**
 * Job runtime (PLAN §11). Queues are created by the migrate step (as app_owner); workers run
 * as app_rw with migrate:false. Every consumer must be idempotent. From M1 domain services
 * enqueue inside their business transaction (transactional outbox).
 */
export interface Jobs {
  isRunning(): boolean;
  stop(): Promise<void>;
  send(queue: string, data: object): Promise<string | null>;
}

/**
 * Dispatches a transactional email and handles failures according to retry semantics.
 * If the error is genuinely un-retryable (e.g. missing API key or killswitch), logs clearly and does NOT throw.
 * Otherwise throws an Error so pg-boss will retry under the queue's exponential backoff policy.
 */
export async function dispatchTransactionalEmailOrThrow(
  db: Db,
  log: Logger,
  input: Parameters<typeof sendTransactionalEmail>[1],
): Promise<void> {
  const result = await sendTransactionalEmail(db, input);
  if (result.status === "failed") {
    // Missing email configuration or disabled service cannot be resolved by immediate retry
    if (
      result.error?.includes("Email service not configured") ||
      result.error?.includes("Email service disabled")
    ) {
      log.warn(
        { template: input.template, toEmail: input.toEmail, error: result.error },
        "Transactional email skipped: email service not configured or disabled",
      );
      return;
    }
    log.error(
      { template: input.template, toEmail: input.toEmail, error: result.error },
      "Transactional email failed, throwing for pg-boss retry",
    );
    throw new Error(`Transactional email [${input.template}] delivery failed: ${result.error}`);
  }
}

/** A B2B email to a buyer (ADR-062): invite, sales order, payment or claim answer. Sent once per event. */
export async function handleB2bEmailJob(
  db: Db,
  log: Logger,
  data: { tenantId: string; toEmail: string; subject: string; lines: string[]; path: string; ctaLabel?: string | undefined; eventRef: string },
): Promise<void> {
  const [done] = await withTenant(db, data.tenantId, (tx) =>
    tx.select({ id: schema.emailLog.id }).from(schema.emailLog).where(and(eq(schema.emailLog.tenantId, data.tenantId), eq(schema.emailLog.eventRef, data.eventRef), eq(schema.emailLog.status, "sent"))).limit(1),
  );
  if (done) return;
  const brand = await loadEmailBrand(db, data.tenantId);
  await dispatchTransactionalEmailOrThrow(db, log, {
    tenantId: data.tenantId,
    template: "notice",
    toEmail: data.toEmail,
    subject: data.subject,
    eventRef: data.eventRef,
    data: { heading: data.subject, lines: data.lines, ctaUrl: `${brand.baseUrl}${data.path}`, ctaLabel: data.ctaLabel ?? "View order" },
  });
}

/** Sends the order confirmation once per order (a retried job finds the email already logged and stops). */
export async function handleOrderCreatedJob(
  db: Db,
  log: Logger,
  data: { tenantId: string; orderId: string; paymentAfterCancel?: boolean | undefined; paymentRequest?: boolean | undefined },
): Promise<void> {
  const { tenantId, orderId } = data;
  const [order] = await withTenant(db, tenantId, async (tx) => {
    return await tx
      .select({ email: schema.orders.email, number: schema.orders.number })
      .from(schema.orders)
      .where(and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.id, orderId)))
      .limit(1);
  });
  // The job is queued while the order is still being committed: if it is not visible yet, fail so pg-boss retries.
  if (!order) throw new Error(`Order ${orderId} not visible yet; retrying`);

  // An order made by the store's team that waits for payment: email the customer a link to pay, once.
  if (data.paymentRequest) {
    const eventRef = `order_pay_link_${orderId}`;
    const [sent] = await withTenant(db, tenantId, (tx) =>
      tx.select({ id: schema.emailLog.id }).from(schema.emailLog).where(and(eq(schema.emailLog.tenantId, tenantId), eq(schema.emailLog.eventRef, eventRef), eq(schema.emailLog.status, "sent"))).limit(1),
    );
    const [unpaid] = await withTenant(db, tenantId, (tx) =>
      tx.select({ paymentStatus: schema.orders.paymentStatus, status: schema.orders.status }).from(schema.orders).where(and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.id, orderId))).limit(1),
    );
    // Paid or cancelled since it was queued: nothing to ask for.
    if (sent || !order.email || unpaid?.paymentStatus !== "pending" || unpaid.status === "cancelled") return;
    await dispatchTransactionalEmailOrThrow(db, log, {
      tenantId,
      template: "order_payment_request",
      toEmail: order.email,
      subject: `Complete your payment for order ${order.number}`,
      eventRef,
      data: { orderId, orderNumber: order.number },
    });
    return;
  }

  // A payment arrived for an order that was already cancelled (audit A4-01): tell the store, send no confirmation to the shopper.
  if (data.paymentAfterCancel) {
    const { dispatchNotification } = await import("./notifications/dispatcher.ts");
    await dispatchNotification(db, {
      eventKey: "store_payment_after_cancel",
      tenantId,
      eventRef: `store_payment_after_cancel_${orderId}`,
      title: `Payment received for cancelled order ${order.number}`,
      body: "A shopper paid after this order was cancelled. The order was not reinstated. Refund the payment or restore the order.",
      link: `/orders/${orderId}`,
      ctaLabel: "View order",
      emailSubject: `Action needed: payment received for cancelled order ${order.number}`,
    });
    return;
  }
  // Digital items are delivered the moment payment is confirmed (ADR-060). Orders without digital lines return at once.
  try {
    const { grantAndAnnounce } = await import("./digital/entitlements.ts");
    await grantAndAnnounce({ _db: { db }, _jobs: undefined }, tenantId, orderId).then(async (r) => {
      if (r.newEntitlementIds.length > 0) {
        const { sendDigitalEmail } = await import("./digital/entitlements.ts");
        await sendDigitalEmail(db, log, { tenantId, orderId, kind: "delivery" });
      }
    });
  } catch (err) {
    // The sweep retries the grant; never block the confirmation email on it.
    log.warn({ err, orderId }, "Digital grant failed, the sweep will retry");
  }

  const eventRef = `order_created_${orderId}`;
  const [alreadySent] = order.email
    ? await withTenant(db, tenantId, async (tx) => {
        return await tx
          .select({ id: schema.emailLog.id })
          .from(schema.emailLog)
          .where(and(eq(schema.emailLog.tenantId, tenantId), eq(schema.emailLog.eventRef, eventRef), eq(schema.emailLog.status, "sent")))
          .limit(1);
      })
    : [undefined];
  if (alreadySent) {
    log.info({ orderId, eventRef }, "Order confirmation already sent, skipping duplicate");
  } else if (order.email) {
    await dispatchTransactionalEmailOrThrow(db, log, {
      tenantId,
      template: "order_confirmation",
      toEmail: order.email,
      subject: `Order ${order.number} confirmed`,
      data: { orderId, orderNumber: order.number },
      eventRef,
    });
  }

  // Store new-order alert through the notification manager: in-app for the owner and admins, email to them, to the
  // store's "also send to" addresses and to the older per-store staff list. Runs even when the shopper left no email.
  try {
    const { readNotificationPreferences } = await import("./admin/notification-settings.ts");
    const { dispatchNotification } = await import("./notifications/dispatcher.ts");
    const prefs = await withTenant(db, tenantId, async (tx) => readNotificationPreferences(tx, tenantId));
    const [fullOrder] = await withTenant(db, tenantId, async (tx) => {
      return await tx
        .select({ number: schema.orders.number, grandTotal: schema.orders.grandTotal, currency: schema.orders.currency, shippingAddress: schema.orders.shippingAddress })
        .from(schema.orders)
        .where(and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.id, orderId)))
        .limit(1);
    });
    const customerName = String((fullOrder?.shippingAddress as Record<string, unknown> | null)?.fullName ?? "A customer");
    const amount = formatMoney(Number(fullOrder?.grandTotal ?? 0), fullOrder?.currency ?? "INR");
    await dispatchNotification(db, {
      eventKey: "store_new_order",
      tenantId,
      eventRef: `store_new_order_${orderId}`,
      title: `New order ${order.number}`,
      body: `${customerName} placed an order for ${amount}.`,
      link: `/orders/${orderId}`,
      ctaLabel: "View order",
      emailSubject: `New order ${order.number} received (${customerName})`,
      legacyExtraEmails: prefs.staff.newOrder.enabled ? prefs.staff.newOrder.recipients : [],
    });
  } catch (err) {
    log.warn({ err, orderId }, "Failed to process the store new-order notification");
  }
}

export async function handleFulfillmentRtoJob(
  db: Db,
  log: Logger,
  data: { tenantId: string; fulfillmentId: string; orderId: string },
): Promise<void> {
  const { tenantId, fulfillmentId, orderId } = data;
  const orderRows = await withTenant(db, tenantId, async (tx) => {
    return await tx
      .select({ email: schema.orders.email, number: schema.orders.number })
      .from(schema.orders)
      .where(and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.id, orderId)))
      .limit(1);
  });

  if (orderRows[0]?.email) {
    await dispatchTransactionalEmailOrThrow(db, log, {
      tenantId,
      template: "order_rto",
      toEmail: orderRows[0].email,
      subject: `Update regarding order ${orderRows[0].number}: Return to Origin Initiated`,
      data: { orderId, orderNumber: orderRows[0].number, fulfillmentId },
      eventRef: `rto_${fulfillmentId}`,
    });
  }
}

export async function handleFulfillmentShippedJob(
  db: Db,
  log: Logger,
  data: { tenantId: string; fulfillmentId: string; orderId: string; awb?: string; carrier?: string },
): Promise<void> {
  const { tenantId, orderId, fulfillmentId } = data;
  // The queue message only carries ids, so the parcel's carrier, number, link and contents are read here.
  const { orderRow, parcel, parcels, items } = await withTenant(db, tenantId, async (tx) => {
    const [orderRow] = await tx
      .select({ email: schema.orders.email, number: schema.orders.number })
      .from(schema.orders)
      .where(and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.id, orderId)))
      .limit(1);
    const live = (
      await tx
        .select({ id: schema.fulfillments.id, status: schema.fulfillments.status, carrier: schema.fulfillments.carrier, awb: schema.fulfillments.awb, trackingUrl: schema.fulfillments.trackingUrl })
        .from(schema.fulfillments)
        .where(and(eq(schema.fulfillments.tenantId, tenantId), eq(schema.fulfillments.orderId, orderId)))
        .orderBy(schema.fulfillments.createdAt)
    ).filter((f) => f.status !== "cancelled");
    // an id that is not a uuid cannot name a parcel (older callers passed placeholders): fall back to the carrier and number in the message
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(fulfillmentId)) return { orderRow, parcel: undefined, parcels: live, items: [] };
    const items = await tx
      .select({ title: schema.orderItems.productTitle, variant: schema.orderItems.variantTitle, quantity: schema.fulfillmentItems.quantity })
      .from(schema.fulfillmentItems)
      .innerJoin(schema.orderItems, and(eq(schema.orderItems.tenantId, schema.fulfillmentItems.tenantId), eq(schema.orderItems.id, schema.fulfillmentItems.orderItemId)))
      .where(and(eq(schema.fulfillmentItems.tenantId, tenantId), eq(schema.fulfillmentItems.fulfillmentId, fulfillmentId)));
    return { orderRow, parcel: live.find((f) => f.id === fulfillmentId), parcels: live, items };
  });
  const tracking = await readTrackingConfig(db, tenantId);

  if (orderRow?.email) {
    const showCarrier = tracking.showCarrierDetails;
    await dispatchTransactionalEmailOrThrow(db, log, {
      tenantId,
      template: "order_shipped",
      toEmail: orderRow.email,
      subject: `Your order ${orderRow.number} has shipped!`,
      data: {
        orderId,
        orderNumber: orderRow.number,
        awb: showCarrier ? (parcel?.awb ?? data.awb) : undefined,
        carrier: showCarrier ? (parcel?.carrier ?? data.carrier) : undefined,
        trackingUrl: showCarrier ? (parcel?.trackingUrl ?? undefined) : undefined,
        parcelItems: items,
        parcelNumber: parcel ? parcels.findIndex((f) => f.id === parcel.id) + 1 : 1,
        parcelCount: Math.max(1, parcels.length),
        estimatedDelivery: tracking.estimatedDeliveryDays
          ? new Date(Date.now() + tracking.estimatedDeliveryDays * 86_400_000).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })
          : undefined,
      },
      eventRef: `fulfillment_${fulfillmentId}`,
    });
  }
}

export async function handleFulfillmentDeliveredJob(
  db: Db,
  log: Logger,
  data: { tenantId: string; fulfillmentId: string; orderId: string },
): Promise<void> {
  const { tenantId, orderId, fulfillmentId } = data;
  const orderRows = await withTenant(db, tenantId, async (tx) => {
    return await tx
      .select({ email: schema.orders.email, number: schema.orders.number })
      .from(schema.orders)
      .where(and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.id, orderId)))
      .limit(1);
  });

  if (orderRows[0]?.email) {
    await dispatchTransactionalEmailOrThrow(db, log, {
      tenantId,
      template: "order_delivered",
      toEmail: orderRows[0].email,
      subject: `Your order ${orderRows[0].number} has been delivered`,
      data: { orderId, orderNumber: orderRows[0].number },
      eventRef: `delivered_${fulfillmentId}`,
    });
  }
}

export async function handleReturnRequestedJob(
  db: Db,
  log: Logger,
  data: { tenantId: string; returnId: string; orderId: string; returnNumber: string },
): Promise<void> {
  const { tenantId, orderId, returnNumber, returnId } = data;
  const orderRows = await withTenant(db, tenantId, async (tx) => {
    return await tx
      .select({ email: schema.orders.email, number: schema.orders.number })
      .from(schema.orders)
      .where(and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.id, orderId)))
      .limit(1);
  });

  if (orderRows[0]?.email) {
    await dispatchTransactionalEmailOrThrow(db, log, {
      tenantId,
      template: "return_requested",
      toEmail: orderRows[0].email,
      subject: `Return request received: ${returnNumber}`,
      data: { orderId, returnNumber, orderNumber: orderRows[0].number },
      eventRef: `return_${returnId}`,
    });
  }
}

export async function handleRefundProcessedJob(
  db: Db,
  log: Logger,
  data: { tenantId: string; orderId: string; refundAmount?: number; refundId?: string; returnId?: string },
): Promise<void> {
  const { tenantId, orderId, refundAmount = 0, refundId, returnId } = data;
  const refundKey = refundId ?? returnId;
  const orderRows = await withTenant(db, tenantId, async (tx) => {
    return await tx
      .select({ email: schema.orders.email, number: schema.orders.number })
      .from(schema.orders)
      .where(and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.id, orderId)))
      .limit(1);
  });

  if (orderRows[0]?.email) {
    const refundRef = `refund_${orderId}_${refundKey ?? "processed"}`;

    // Deduplicate per-refund: if an email was already successfully logged for this refund, skip sending again
    const [alreadySent] = await withTenant(db, tenantId, async (tx) => {
      return await tx
        .select({ id: schema.emailLog.id })
        .from(schema.emailLog)
        .where(
          and(
            eq(schema.emailLog.tenantId, tenantId),
            eq(schema.emailLog.eventRef, refundRef),
            eq(schema.emailLog.status, "sent"),
          ),
        )
        .limit(1);
    });

    if (alreadySent) {
      log.info({ orderId, refundKey, eventRef: refundRef }, "Refund email already sent, skipping duplicate");
      return;
    }

    await dispatchTransactionalEmailOrThrow(db, log, {
      tenantId,
      template: "refund_processed",
      toEmail: orderRows[0].email,
      subject: `Refund processed for order ${orderRows[0].number}`,
      data: { orderId, orderNumber: orderRows[0].number, refundAmount },
      eventRef: refundRef,
    });
  }
}

export async function handleCartAbandonedJob(
  db: Db,
  log: Logger,
  data: { tenantId: string; cartId: string; token: string; email?: string },
): Promise<void> {
  const { tenantId, cartId, token, email } = data;
  if (email) {
    await dispatchTransactionalEmailOrThrow(db, log, {
      tenantId,
      template: "abandoned_cart_recovery",
      toEmail: email,
      subject: "Did you leave something behind?",
      data: { cartToken: token },
      eventRef: `cart_abandoned_${cartId}`,
    });
  }
}

/** Sends one queued recovery reminder (ADR-074). Throws to make pg-boss retry a failed send. */
export async function handleCartRecoveryEmailJob(db: Db, data: { tenantId: string; messageId: string }): Promise<void> {
  if ((await deliverRecoveryMessage(db, data.tenantId, data.messageId)) === "retry") {
    throw new Error("Cart recovery email delivery failed");
  }
}

export async function handleOrderPreorderDateChangedJob(
  db: Db,
  log: Logger,
  data: {
    tenantId: string;
    orderId: string;
    orderNumber: string;
    email: string;
    shipsOn: string;
    reason?: string | null;
  },
): Promise<void> {
  const { tenantId, orderId, orderNumber, email, shipsOn, reason } = data;
  if (!email) return;

  const eventRef = `order_preorder_date_changed_${orderId}_${shipsOn}`;
  const [alreadySent] = await withTenant(db, tenantId, async (tx) => {
    return await tx
      .select({ id: schema.emailLog.id })
      .from(schema.emailLog)
      .where(and(eq(schema.emailLog.tenantId, tenantId), eq(schema.emailLog.eventRef, eventRef), eq(schema.emailLog.status, "sent")))
      .limit(1);
  });
  if (alreadySent) {
    log.info({ orderId, eventRef }, "Pre-order date changed email already sent, skipping duplicate");
    return;
  }

  await dispatchTransactionalEmailOrThrow(db, log, {
    tenantId,
    template: "order_preorder_date_changed",
    toEmail: email,
    subject: `Update on your order ${orderNumber}: New estimated dispatch date`,
    data: {
      orderId,
      orderNumber,
      shipsOn,
      reason: reason ?? null,
    },
    eventRef,
  });
}

export async function runPreorderReminderSweep(
  db: Db,
  log?: Logger,
  tenantId?: string,
): Promise<{ remindersSent: number }> {
  // 2 days before promised ship date: target date is today + 2 days
  const targetDateObj = new Date();
  targetDateObj.setDate(targetDateObj.getDate() + 2);
  const targetDate = targetDateObj.toISOString().slice(0, 10);

  const tenants = tenantId
    ? [{ id: tenantId }]
    : await db.select({ id: schema.tenants.id }).from(schema.tenants);

  let remindersSent = 0;

  for (const t of tenants) {
    await withTenant(db, t.id, async (tx) => {
      const orders = await tx
        .select({
          id: schema.orders.id,
          number: schema.orders.number,
          email: schema.orders.email,
          shipsOn: schema.orders.shipsOn,
          status: schema.orders.status,
        })
        .from(schema.orders)
        .where(
          and(
            eq(schema.orders.tenantId, t.id),
            eq(schema.orders.shipsOn, targetDate),
            notInArray(schema.orders.status, ["shipped", "delivered", "cancelled"]),
          ),
        );

      for (const order of orders) {
        // Idempotency: skip if reminder was already recorded
        const [existingEvent] = await tx
          .select({ id: schema.orderEvents.id })
          .from(schema.orderEvents)
          .where(
            and(
              eq(schema.orderEvents.tenantId, t.id),
              eq(schema.orderEvents.orderId, order.id),
              eq(schema.orderEvents.type, "order.preorder_reminder_sent"),
            ),
          )
          .limit(1);

        if (existingEvent) {
          continue;
        }

        // Record order event for timeline and idempotency
        await tx.insert(schema.orderEvents).values({
          tenantId: t.id,
          orderId: order.id,
          type: "order.preorder_reminder_sent",
          actorType: "system",
          actorId: "system",
          message: `2-day pre-order reminder: promised dispatch date is ${order.shipsOn}.`,
          data: { shipsOn: order.shipsOn },
          visibleToCustomer: true,
        });

        remindersSent++;

        if (order.email) {
          const eventRef = `preorder_reminder_${order.id}_${order.shipsOn}`;
          const fallbackLog = log ?? ({ warn: () => {}, info: () => {}, error: () => {} } as unknown as Logger);
          await dispatchTransactionalEmailOrThrow(db, fallbackLog, {
            tenantId: t.id,
            template: "order_preorder_reminder",
            toEmail: order.email,
            subject: `Your pre-order ${order.number} ships soon`,
            data: {
              orderId: order.id,
              orderNumber: order.number,
              shipsOn: order.shipsOn,
            },
            eventRef,
          }).catch((err) => {
            log?.warn({ err, orderId: order.id }, "Failed to send preorder reminder email");
          });
        }
      }
    });
  }

  return { remindersSent };
}

// Handle customer metrics recalculation (PLAN §0a)
export async function handleCustomerRefreshMetricsJob(
  db: Db,
  log: Logger,
  data: { tenantId: string; customerId: string },
): Promise<void> {
  const { tenantId, customerId } = data;
  const { refreshCustomerMetrics } = await import("./customers/metrics.ts");
  const res = await refreshCustomerMetrics(db, tenantId, customerId);
  if (!res) {
    log.warn({ tenantId, customerId }, "Customer not found for metrics refresh; skipping");
    return;
  }
  log.info({ tenantId, customerId, ordersCount: res.ordersCount, totalSpent: res.totalSpent }, "Customer metrics refreshed");
}

// Refresh cached segment member counts (Customers Segments PLAN §4); scheduled every 6 hours.
export async function handleSegmentRefreshCountsJob(db: Db, log: Logger, data: { tenantId?: string }): Promise<void> {
  const { refreshAllSegmentCounts } = await import("./segments/service.ts");
  const res = await refreshAllSegmentCounts(db, data.tenantId);
  log.info({ processed: res.processed, tenantId: data.tenantId ?? "all" }, "segments.refresh_counts processed");
}

// Handle the CSV customer import for large files (Customers Phase 1, step 1C)
export async function handleCustomerImportJob(
  db: Db,
  log: Logger,
  data: { tenantId: string; rows: { name?: string; email: string; phone?: string; tags?: string[]; marketingConsent?: string }[]; actorId: string | null },
): Promise<void> {
  const { commitImportRows } = await import("./customers/import.ts");
  const res = await commitImportRows(db, data.tenantId, { type: "staff", userId: data.actorId }, data.rows);
  log.info({ tenantId: data.tenantId, created: res.created, updated: res.updated, failed: res.errors.length }, "customers.import processed");
}

// Download and attach the images of one imported product (docs/PRODUCT-BULK-IO-PLAN.md section 4)
export async function handleProductImportImagesJob(db: Db, log: Logger, data: ImportImageJob): Promise<void> {
  const { processImportImageTask } = await import("./catalog/bulk-io/import-images.ts");
  const res = await processImportImageTask(db, data);
  log.info({ tenantId: data.tenantId, runId: data.runId, productId: data.task.productId, ok: res.ok, failed: res.failed }, "products.import_images processed");
}

export async function handleMaintenanceStartJob(
  db: Db,
  log: Logger,
  data: { tenantId: string; startsAt?: string; endsAt?: string },
): Promise<void> {
  const { tenantId } = data;
  await withTenant(db, tenantId, async (tx) => {
    const [row] = await tx
      .select()
      .from(schema.storeStatus)
      .where(eq(schema.storeStatus.tenantId, tenantId))
      .limit(1);

    if (!row) return;
    if (row.mode === "maintenance") {
      log.info({ tenantId }, "maintenance.start: store already in maintenance mode");
      return;
    }

    const currentMode = row.mode;
    const now = new Date();

    await tx
      .update(schema.storeStatus)
      .set({
        mode: "maintenance",
        modeBeforeMaintenance: currentMode,
        changedAt: now,
        changedBy: null,
      })
      .where(eq(schema.storeStatus.id, row.id));

    await tx.insert(schema.storeStatusTransitions).values({
      tenantId,
      fromMode: currentMode,
      toMode: "maintenance",
      reason: "scheduled_start",
      actorType: "system",
      actorId: null,
      at: now,
    });

    await tx.insert(schema.auditLogs).values({
      tenantId,
      actorType: "system",
      actorId: null,
      action: "store_status.scheduled_start",
      targetType: "store_status",
      targetId: row.id,
      diff: {
        mode: { before: currentMode, after: "maintenance" },
        reason: { before: null, after: "scheduled_start" },
      },
    });
  });
}

export async function handleMaintenanceEndJob(
  db: Db,
  log: Logger,
  data: { tenantId: string; endsAt?: string },
): Promise<void> {
  const { tenantId } = data;
  await withTenant(db, tenantId, async (tx) => {
    const [row] = await tx
      .select()
      .from(schema.storeStatus)
      .where(eq(schema.storeStatus.tenantId, tenantId))
      .limit(1);

    if (!row) return;
    const now = new Date();

    if (row.mode !== "maintenance") {
      log.info({ tenantId, mode: row.mode }, "maintenance.end: mode already changed manually during window");
      await tx
        .update(schema.storeStatus)
        .set({
          maintenanceStartsAt: null,
          maintenanceEndsAt: null,
          modeBeforeMaintenance: null,
          changedAt: now,
          changedBy: null,
        })
        .where(eq(schema.storeStatus.id, row.id));
      return;
    }

    const restoreMode = row.modeBeforeMaintenance || "live";
    await tx
      .update(schema.storeStatus)
      .set({
        mode: restoreMode,
        maintenanceStartsAt: null,
        maintenanceEndsAt: null,
        modeBeforeMaintenance: null,
        changedAt: now,
        changedBy: null,
      })
      .where(eq(schema.storeStatus.id, row.id));

    await tx.insert(schema.storeStatusTransitions).values({
      tenantId,
      fromMode: "maintenance",
      toMode: restoreMode,
      reason: "scheduled_end",
      actorType: "system",
      actorId: null,
      at: now,
    });

    await tx.insert(schema.auditLogs).values({
      tenantId,
      actorType: "system",
      actorId: null,
      action: "store_status.scheduled_end",
      targetType: "store_status",
      targetId: row.id,
      diff: {
        mode: { before: "maintenance", after: restoreMode },
        reason: { before: null, after: "scheduled_end" },
      },
    });
  });
}

export async function handleMaintenanceCleanupJob(
  db: Db,
  log: Logger,
  data?: { tenantId?: string },
): Promise<{
  deletedCount: number;
  prunedCounters: number;
  reapedSlots: number;
  prunedEmailLogs: number;
  prunedMessageLogs: number;
  prunedTenantEmailLogs: number;
  prunedReqs: number;
}> {
  const res = await cleanupExpiredIdempotencyKeys(db, data?.tenantId);
  // Same 15-minute maintenance pass: prune expired rate-limit counters, free job slots that a
  // crashed worker never released, and prune platform_email_log and platform_message_log older than 90 days (PLAN §3.1, §6.2).
  const prunedCounters = await cleanExpiredRateLimits(db);
  const reapedSlots = await reapStaleTenantJobSlots(db);
  const { prunePlatformEmailLogs } = await import("./system/platform-mailer.ts");
  const prunedEmailLogs = await prunePlatformEmailLogs(db, 90).catch((err) => {
    log.warn({ err }, "platform_email_log prune failed during maintenance pass");
    return { deletedCount: 0 };
  });
  const { prunePlatformMessageLogs } = await import("./platform/channel-providers.ts");
  const prunedMessageLogs = await prunePlatformMessageLogs(db, 90).catch((err) => {
    log.warn({ err }, "platform_message_log prune failed during maintenance pass");
    return { deletedCount: 0 };
  });
  const { pruneEmailLogs, prunePrivacyRequests, pruneInvalidWebhookInbox } = await import("./system/retention.ts");
  const prunedInvalidWebhooks = await pruneInvalidWebhookInbox(db, 24).catch((err) => {
    log.warn({ err }, "webhook_inbox invalid-signature prune failed during maintenance pass");
    return { deletedCount: 0 };
  });
  if (prunedInvalidWebhooks.deletedCount > 0) log.info({ deleted: prunedInvalidWebhooks.deletedCount }, "deleted invalid-signature webhook requests older than 24 hours");
  const prunedTenantEmailLogs = await pruneEmailLogs(db, 180).catch((err) => {
    log.warn({ err }, "email_log prune failed during maintenance pass");
    return { deletedCount: 0 };
  });
  const prunedReqs = await prunePrivacyRequests(db, 1095).catch((err) => {
    log.warn({ err }, "privacy_requests prune failed during maintenance pass");
    return { deletedCount: 0 };
  });

  return {
    deletedCount: res.deletedCount,
    prunedCounters,
    reapedSlots,
    prunedEmailLogs: prunedEmailLogs.deletedCount,
    prunedMessageLogs: prunedMessageLogs.deletedCount,
    prunedTenantEmailLogs: prunedTenantEmailLogs.deletedCount,
    prunedReqs: prunedReqs.deletedCount,
  };
}

export async function startJobs(opts: {
  databaseUrl: string;
  log: Logger;
  concurrency: number;
  db?: Db | undefined;
  /** app_saas connection for the trial sweep; without it the sweep is skipped with a warning. */
  saasDb?: Db | undefined;
}): Promise<Jobs> {
  const boss = new PgBoss({ connectionString: opts.databaseUrl, max: 3, migrate: false, application_name: "bsec-worker" });
  let running = false;
  boss.on("error", (err) => opts.log.error({ err }, "pg-boss error"));
  await boss.start();
  running = true;

  let localDbHandle: DbHandle | undefined;
  const db = opts.db ?? (() => {
    localDbHandle = createDb(opts.databaseUrl, { max: 2, applicationName: "bsec-worker-jobs" });
    return localDbHandle.db;
  })();

  await boss.work<{ at: string }>("system.ping", { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) opts.log.info({ job_id: job.id, at: job.data.at }, "system.ping");
  });

  // Handle inventory reservation expiration (PLAN §11.3)
  await boss.work<{ tenantId?: string }>(QUEUE_NAMES.RESERVATION_EXPIRY, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      try {
        const res = await expireOldReservations(db, job.data?.tenantId);
        opts.log.info({ job_id: job.id, expiredCount: res.expiredCount }, "reservation.expiry processed");
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "reservation.expiry failed");
        throw err;
      }
    }
  });

  const withTenantJobSlot = async <T>(
    tenantId: string | undefined,
    fn: () => Promise<T>,
  ): Promise<T> => {
    if (!tenantId) {
      return fn();
    }
    const acquired = await acquireTenantJobSlot(db, tenantId);
    if (!acquired) {
      opts.log.warn({ tenantId }, "Tenant job concurrency ceiling reached; deferring job for retry");
      throw new Error(`Tenant job concurrency limit reached for tenant ${tenantId}`);
    }
    try {
      return await fn();
    } finally {
      await releaseTenantJobSlot(db, tenantId);
    }
  };

  await boss.work<Parameters<typeof handleB2bEmailJob>[2]>(QUEUE_NAMES.B2B_EMAIL, { localConcurrency: 2 }, async (batch) => {
    for (const job of batch) await handleB2bEmailJob(db, opts.log, job.data);
  });

  // Trade buyers' balance reminders (ADR-062), once a day.
  await boss.work<{ tenantId?: string }>(QUEUE_NAMES.B2B_REMINDER_SWEEP, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      const res = await runB2bReminderSweep(db, (email) => boss.send(QUEUE_NAMES.B2B_EMAIL, email), job.data?.tenantId);
      opts.log.info({ job_id: job.id, sent: res.sent }, "b2b.reminder_sweep processed");
    }
  });

  // Handle webhook background processing (PLAN §11.4)
  await boss.work<{ inboxId: string; tenantId?: string }>(QUEUE_NAMES.WEBHOOK_PROCESS, { localConcurrency: 2 }, async (batch) => {
    for (const job of batch) {
      try {
        await withTenantJobSlot(job.data?.tenantId, async () => {
          const res = await processWebhookInboxItem(db, job.data.inboxId, { send: (q, d) => boss.send(q, d) });
          opts.log.info({ job_id: job.id, inboxId: job.data.inboxId, success: res.success }, "webhook.process completed");
        });
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "webhook.process failed");
        throw err;
      }
    }
  });

  // Handle idempotency keys cleanup (PLAN §5.10)
  await boss.work<{ tenantId?: string }>(QUEUE_NAMES.IDEMPOTENCY_CLEANUP, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      try {
        const stats = await handleMaintenanceCleanupJob(db, opts.log, job.data);
        opts.log.info(
          {
            job_id: job.id,
            ...stats,
          },
          "idempotency.cleanup processed",
        );
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "idempotency.cleanup failed");
        throw err;
      }
    }
  });

  // Backup freshness check (docs/BACKUP-DR-PLAN.md G4). Pings the heartbeat only when everything is healthy, so a missing
  // ping still alerts when this job, the database or email is down.
  await boss.work(QUEUE_NAMES.BACKUP_CHECK, { localConcurrency: 1 }, async () => {
    const [{ backupDumpLister, pingHeartbeat }, { runBackupChecks }] = await Promise.all([import("./platform/backup-storage.ts"), import("./platform/backups.ts")]);
    const listDumps = backupDumpLister();
    if (!listDumps) {
      opts.log.warn("backup.check skipped: BACKUP_R2_* is not set on the worker, backup monitoring is off");
      return;
    }
    const run = await runBackupChecks(db, { listDumps });
    opts.log.info({ allOk: run.allOk, checks: run.results.map((r) => ({ kind: r.kind, ok: r.ok })), alertsSent: run.alertsSent }, "backup.check processed");
    if (run.allOk) await pingHeartbeat(process.env.BACKUP_HEARTBEAT_URL);
  });

  // Handle order.created domain event (send the order confirmation)
  await boss.work<{ tenantId: string; orderId: string; paymentAfterCancel?: boolean; paymentRequest?: boolean }>(
    QUEUE_NAMES.ORDER_CREATED,
    { localConcurrency: 2 },
    async (batch) => {
      for (const job of batch) {
        try {
          await withTenantJobSlot(job.data.tenantId, async () => {
            await handleOrderCreatedJob(db, opts.log, job.data);
            opts.log.info({ job_id: job.id, orderId: job.data.orderId }, "order.created processed");
            // A late payment on a cancelled order is not a purchase: no conversion event.
            if (job.data.paymentAfterCancel || job.data.paymentRequest) return;
            // The order is confirmed (COD placed, or online payment settled): send its Purchase to Meta and GA4 if the visitor allowed it.
            const tracked = await withTenant(db, job.data.tenantId, (tx) =>
              tx
                .select({ id: schema.orderTracking.id })
                .from(schema.orderTracking)
                .where(and(eq(schema.orderTracking.tenantId, job.data.tenantId), eq(schema.orderTracking.orderId, job.data.orderId)))
                .limit(1),
            );
            if (tracked.length > 0) await boss.send(QUEUE_NAMES.ANALYTICS_CONVERSION, job.data, { singletonKey: job.data.orderId });
          });
        } catch (err) {
          opts.log.error({ err, job_id: job.id }, "order.created failed");
          throw err;
        }
      }
    },
  );

  // Handle fulfillment.created domain event (send shipping notification)
  await boss.work<{ tenantId: string; fulfillmentId: string; orderId: string; awb?: string; carrier?: string }>(
    QUEUE_NAMES.FULFILLMENT_CREATED,
    { localConcurrency: 2 },
    async (batch) => {
      for (const job of batch) {
        try {
          await withTenantJobSlot(job.data.tenantId, async () => {
            await handleFulfillmentShippedJob(db, opts.log, job.data);
            opts.log.info({ job_id: job.id, fulfillmentId: job.data.fulfillmentId }, "fulfillment.created processed");
          });
        } catch (err) {
          opts.log.error({ err, job_id: job.id }, "fulfillment.created failed");
          throw err;
        }
      }
    },
  );

  // Handle fulfillment.delivered domain event
  await boss.work<{ tenantId: string; fulfillmentId: string; orderId: string }>(
    QUEUE_NAMES.FULFILLMENT_DELIVERED,
    { localConcurrency: 2 },
    async (batch) => {
      for (const job of batch) {
        try {
          await withTenantJobSlot(job.data.tenantId, async () => {
            await handleFulfillmentDeliveredJob(db, opts.log, job.data);
            opts.log.info({ job_id: job.id, fulfillmentId: job.data.fulfillmentId }, "fulfillment.delivered processed");
          });
        } catch (err) {
          opts.log.error({ err, job_id: job.id }, "fulfillment.delivered failed");
          throw err;
        }
      }
    },
  );

  // Handle fulfillment.rto domain event (PLAN §11.1 / M5)
  await boss.work<{ tenantId: string; fulfillmentId: string; orderId: string }>(
    QUEUE_NAMES.FULFILLMENT_RTO,
    { localConcurrency: 2 },
    async (batch) => {
      for (const job of batch) {
        try {
          await withTenantJobSlot(job.data.tenantId, async () => {
            await handleFulfillmentRtoJob(db, opts.log, job.data);
            opts.log.info({ job_id: job.id, fulfillmentId: job.data.fulfillmentId }, "fulfillment.rto processed");
          });
        } catch (err) {
          opts.log.error({ err, job_id: job.id }, "fulfillment.rto failed");
          throw err;
        }
      }
    },
  );

  // Handle cart.abandoned domain event (PLAN §5.5, §11 / M5)
  await boss.work<{ tenantId: string; cartId: string; token: string; email?: string }>(
    QUEUE_NAMES.CART_ABANDONED,
    { localConcurrency: 2 },
    async (batch) => {
      for (const job of batch) {
        try {
          await withTenantJobSlot(job.data.tenantId, async () => {
            await handleCartAbandonedJob(db, opts.log, job.data);
            opts.log.info({ job_id: job.id, cartId: job.data.cartId }, "cart.abandoned processed");
          });
        } catch (err) {
          opts.log.error({ err, job_id: job.id }, "cart.abandoned failed");
          throw err;
        }
      }
    },
  );

  // Handle return.requested domain event
  await boss.work<{ tenantId: string; returnId: string; orderId: string; returnNumber: string }>(
    QUEUE_NAMES.RETURN_REQUESTED,
    { localConcurrency: 2 },
    async (batch) => {
      for (const job of batch) {
        try {
          await withTenantJobSlot(job.data.tenantId, async () => {
            await handleReturnRequestedJob(db, opts.log, job.data);
            opts.log.info({ job_id: job.id, returnId: job.data.returnId }, "return.requested processed");
          });
        } catch (err) {
          opts.log.error({ err, job_id: job.id }, "return.requested failed");
          throw err;
        }
      }
    },
  );

  // Handle refund.processed domain event
  await boss.work<{ tenantId: string; orderId: string; refundAmount?: number; refundId?: string; returnId?: string }>(
    QUEUE_NAMES.REFUND_PROCESSED,
    { localConcurrency: 2 },
    async (batch) => {
      for (const job of batch) {
        try {
          await withTenantJobSlot(job.data.tenantId, async () => {
            await handleRefundProcessedJob(db, opts.log, job.data);
            opts.log.info({ job_id: job.id, orderId: job.data.orderId }, "refund.processed processed");
          });
        } catch (err) {
          opts.log.error({ err, job_id: job.id }, "refund.processed failed");
          throw err;
        }
      }
    },
  );

  // Wishlist alerts (ADR-059): back in stock and price drop, and the 24-month history retention.
  await boss.work<{ tenantId?: string }>(QUEUE_NAMES.WISHLIST_ALERT_SWEEP, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      try {
        let tenantIds: string[] = job.data?.tenantId ? [job.data.tenantId] : [];
        if (tenantIds.length === 0) {
          const all = await db.select({ id: schema.tenants.id, status: schema.tenants.status }).from(schema.tenants);
          tenantIds = all.filter((t) => isMarketingAllowed(t.status)).map((t) => t.id);
        }
        let emails = 0;
        for (const tenantId of tenantIds) emails += (await sweepWishlistAlerts(db, tenantId)).emailsSent;
        opts.log.info({ job_id: job.id, emails }, "wishlist.alert_sweep processed");
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "wishlist.alert_sweep failed");
        throw err;
      }
    }
  });

  // Digital products (ADR-060): grant after payment, email, and a safety-net sweep for anything missed.
  await boss.work<{ tenantId: string; orderId: string }>(QUEUE_NAMES.DIGITAL_GRANT, { localConcurrency: 2 }, async (batch) => {
    for (const job of batch) {
      try {
        const { grantDigitalForOrder, sendDigitalEmail } = await import("./digital/entitlements.ts");
        const r = await grantDigitalForOrder(db, job.data.tenantId, job.data.orderId);
        if (r.newEntitlementIds.length > 0) await sendDigitalEmail(db, opts.log, { tenantId: job.data.tenantId, orderId: job.data.orderId, kind: "delivery" });
        opts.log.info({ job_id: job.id, granted: r.granted }, "digital.grant processed");
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "digital.grant failed");
        throw err;
      }
    }
  });
  await boss.work<{ tenantId: string; orderId?: string; entitlementId?: string; kind: "delivery" | "updated"; resendNonce?: string }>(QUEUE_NAMES.DIGITAL_DELIVER, { localConcurrency: 2 }, async (batch) => {
    for (const job of batch) {
      try {
        const { sendDigitalEmail } = await import("./digital/entitlements.ts");
        await sendDigitalEmail(db, opts.log, job.data);
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "digital.deliver failed");
        throw err;
      }
    }
  });
  await boss.work<{ tenantId?: string }>(QUEUE_NAMES.DIGITAL_SWEEP, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      try {
        const { findOrdersAwaitingGrant, grantDigitalForOrder, sendDigitalEmail, topUpPendingKeys } = await import("./digital/entitlements.ts");
        const { sweepAbandonedDigitalUploads } = await import("./digital/assets.ts");
        const all = job.data?.tenantId ? [{ id: job.data.tenantId }] : await db.select({ id: schema.tenants.id }).from(schema.tenants);
        let granted = 0;
        for (const t of all) {
          for (const orderId of await findOrdersAwaitingGrant(db, t.id)) {
            const r = await grantDigitalForOrder(db, t.id, orderId);
            granted += r.granted;
            if (r.newEntitlementIds.length > 0) await sendDigitalEmail(db, opts.log, { tenantId: t.id, orderId, kind: "delivery" });
          }
          await topUpPendingKeys(db, t.id);
          await sweepAbandonedDigitalUploads(db, t.id);
        }
        opts.log.info({ job_id: job.id, granted }, "digital.sweep processed");
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "digital.sweep failed");
        throw err;
      }
    }
  });

  // Bookings (ADR-073): holds, confirmations, reminders and renewals, every minute.
  await boss.work<{ tenantId?: string }>(QUEUE_NAMES.BOOKINGS_SWEEP, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      const { runBookingSweep } = await import("./bookings/sweep.ts");
      const r = await runBookingSweep(db, opts.log, job.data?.tenantId);
      opts.log.info({ job_id: job.id, sent: r.sent }, "bookings.sweep processed");
    }
  });

  await boss.work<{ tenantId?: string }>(QUEUE_NAMES.COURIER_SYNC_SWEEP, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      const { sweepCourierTracking } = await import("./shipping/sync.ts");
      const updated = await sweepCourierTracking(db, opts.log, { jobs: { send: (queue, data) => boss.send(queue, data) } }, job.data?.tenantId);
      opts.log.info({ job_id: job.id, updated }, "courier.sync_sweep processed");
    }
  });

  await boss.work<{ tenantId: string; messageId: string }>(QUEUE_NAMES.CART_RECOVERY_EMAIL, { localConcurrency: 2 }, async (batch) => {
    for (const job of batch) {
      try {
        await handleCartRecoveryEmailJob(db, job.data);
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "cart.recovery_email failed");
        throw err;
      }
    }
  });

  // Supplier apps (ADR-078). Overlapping sweeps are safe: a send is claimed once and a parcel is recorded once.
  await boss.work<{ tenantId?: string }>(QUEUE_NAMES.SUPPLIER_SWEEP, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      const { sweepSuppliers } = await import("./suppliers/sweep.ts");
      const done = await sweepSuppliers(db, opts.log, { jobs: { send: (queue, data) => boss.send(queue, data) } }, job.data?.tenantId);
      opts.log.info({ job_id: job.id, ...done }, "supplier.sweep processed");
    }
  });
  await boss.work<ImportSupplierImagesJob>(QUEUE_NAMES.SUPPLIER_IMPORT_IMAGES, { localConcurrency: 2 }, async (batch) => {
    for (const job of batch) {
      const { importSupplierImages } = await import("./suppliers/images.ts");
      const done = await importSupplierImages(db, job.data, { log: opts.log });
      opts.log.info({ job_id: job.id, ...done }, "supplier.import_images processed");
    }
  });

  // Marketplace (ADR-080): published snapshots follow the seller's price lists.
  await boss.work<{ tenantId?: string }>(QUEUE_NAMES.MARKETPLACE_SYNC_SWEEP, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      const { sweepMarketplace } = await import("./marketplace/sweep.ts");
      const done = await sweepMarketplace(db, opts.log, job.data?.tenantId);
      opts.log.info({ job_id: job.id, ...done }, "marketplace.sync_sweep processed");
    }
  });

  await boss.work<{ tenantId?: string }>(QUEUE_NAMES.MARKETPLACE_DROPSHIP_SWEEP, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      const { sweepDropship } = await import("./marketplace/dropship.ts");
      const done = await sweepDropship(db, opts.log, job.data?.tenantId, { send: (queue, data) => boss.send(queue, data) });
      opts.log.info({ job_id: job.id, ...done }, "marketplace.dropship_sweep processed");
    }
  });

  // Handle cart.recovery_sweep recurring job
  await boss.work<{ tenantId?: string }>(QUEUE_NAMES.CART_RECOVERY_SWEEP, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      try {
        let tenantIds: string[] = [];
        if (job.data?.tenantId) {
          tenantIds = [job.data.tenantId];
        } else {
          // Marketing (recovery e-mails) is paused for stores that are not live (suspended, archived, being deleted)
          const allTenants = await db.select({ id: schema.tenants.id, status: schema.tenants.status }).from(schema.tenants);
          tenantIds = allTenants.filter((t) => isMarketingAllowed(t.status)).map((t) => t.id);
        }

        let totalAbandoned = 0;
        let totalEmails = 0;
        for (const tId of tenantIds) {
          const res = await sweepAbandonedCarts(db, tId, { jobs: boss, log: opts.log });
          totalAbandoned += res.abandonedCount;
          totalEmails += res.emailsSentCount;
        }
        opts.log.info({ job_id: job.id, totalAbandoned, totalEmails }, "cart.recovery_sweep processed");
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "cart.recovery_sweep failed");
        throw err;
      }
    }
  });

  await boss.work<StaffInviteEmailJob>(QUEUE_NAMES.STAFF_INVITE_EMAIL, { localConcurrency: 2 }, async (batch) => {
    for (const job of batch) {
      try {
        await handleStaffInviteEmailJob(db, opts.log, job.data);
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "staff.invite_email failed");
        throw err;
      }
    }
  });

  // Notification manager: one job per event; the dispatcher resolves rules and recipients (ADR-039)
  await boss.work<NotifyInput>(QUEUE_NAMES.NOTIFICATION_DISPATCH, { localConcurrency: 2 }, async (batch) => {
    for (const job of batch) {
      try {
        const { dispatchNotification } = await import("./notifications/dispatcher.ts");
        const res = await dispatchNotification(db, job.data);
        opts.log.info({ job_id: job.id, eventKey: job.data.eventKey, ...res }, "notification.dispatch processed");
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "notification.dispatch failed");
        throw err;
      }
    }
  });

  // A merchant asked to change plan: tell platform staff (the merchant is told that they were).
  await boss.work<{ requestId: string; tenantId: string }>(QUEUE_NAMES.PLAN_CHANGE_REQUESTED, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      try {
        const { planRequestNotice } = await import("./platform/plan-notices.ts");
        const { dispatchNotification } = await import("./notifications/dispatcher.ts");
        const notice = await planRequestNotice(db, job.data);
        const res = notice ? await dispatchNotification(db, notice) : null;
        opts.log.info({ job_id: job.id, requestId: job.data.requestId, inApp: res?.inApp ?? 0 }, "plan.change_requested processed");
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "plan.change_requested failed");
        throw err;
      }
    }
  });

  // "Send a test alert" from the admin app (ADR-063): providers are never called inside the request.
  await boss.work<{ userId: string; tenantId: string }>(QUEUE_NAMES.NOTIFICATION_PUSH_TEST, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      const { sendTestPush } = await import("./notifications/push.ts");
      const sent = await sendTestPush(db, job.data);
      opts.log.info({ job_id: job.id, sent }, "notification.push_test processed");
    }
  });

  // In-app notifications older than the retention window are removed once a day
  await boss.work(QUEUE_NAMES.NOTIFICATION_RETENTION_SWEEP, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      try {
        const { pruneNotifications } = await import("./notifications/service.ts");
        const res = await pruneNotifications(db);
        opts.log.info({ job_id: job.id, ...res }, "notification.retention_sweep processed");
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "notification.retention_sweep failed");
        throw err;
      }
    }
  });

  // Server-side conversion APIs (ADR-047): one Purchase per order to Meta CAPI and GA4, retried with backoff
  await boss.work<{ tenantId: string; orderId: string }>(QUEUE_NAMES.ANALYTICS_CONVERSION, { localConcurrency: 2 }, async (batch) => {
    for (const job of batch) {
      try {
        const { handleAnalyticsConversionJob } = await import("./analytics/conversions.ts");
        await handleAnalyticsConversionJob(db, opts.log, job.data);
      } catch (err) {
        opts.log.warn({ err, job_id: job.id }, "analytics.conversion will retry");
        throw err;
      }
    }
  });

  // Server-side Meta events before an order exists: add to cart and begin checkout (ADR-047, slice 5c)
  await boss.work<{ tenantId: string; id: string }>(QUEUE_NAMES.ANALYTICS_CONVERSION_EVENT, { localConcurrency: 4 }, async (batch) => {
    for (const job of batch) {
      try {
        const { handleServerEventJob } = await import("./analytics/server-events.ts");
        await handleServerEventJob(db, opts.log, job.data);
      } catch (err) {
        opts.log.warn({ err, job_id: job.id }, "analytics.conversion_event will retry");
        throw err;
      }
    }
  });

  // Merchant analytics (ADR-047): hourly traffic rollup for yesterday and today, plus raw-event and rollup retention
  await boss.work(QUEUE_NAMES.ANALYTICS_MAINTENANCE, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      try {
        const { runAnalyticsMaintenance } = await import("./analytics/rollup.ts");
        const res = await runAnalyticsMaintenance(db);
        opts.log.info({ job_id: job.id, ...res }, "analytics.maintenance processed");
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "analytics.maintenance failed");
        throw err;
      }
    }
  });

  // Custom domains: pick up DNS/SSL progress without the merchant pressing "Check status" (ADR-017)
  await boss.work(QUEUE_NAMES.DOMAINS_SWEEP, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      try {
        const res = await sweepPendingCustomDomains(db, { log: opts.log });
        if (res.checked > 0) opts.log.info({ job_id: job.id, ...res }, "domains.sweep processed");
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "domains.sweep failed");
        throw err;
      }
    }
  });

  // Handle subscription trial expiry sweep (PLAN §6.4, §14)
  await boss.work(QUEUE_NAMES.SUBSCRIPTION_TRIAL_EXPIRY_SWEEP, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      try {
        if (!opts.saasDb) {
          opts.log.warn({ job_id: job.id }, "subscription.trial_expiry_sweep skipped: DATABASE_URL_SAAS not configured");
          continue;
        }
        const res = await runTrialExpirySweep(opts.saasDb);
        // Super Admin: today's revenue and store counts for the trend, and an alert to staff before a trial ends. Neither may fail the sweep.
        try {
          const { recordDailyMetrics } = await import("./platform/store-billing.ts");
          await recordDailyMetrics(opts.saasDb);
          const { trialEndingNotices } = await import("./platform/plan-notices.ts");
          for (const notice of await trialEndingNotices(opts.saasDb)) {
            // One job per store and end date per day: the dispatcher drops repeats, this keeps the queue quiet.
            await boss.send(QUEUE_NAMES.NOTIFICATION_DISPATCH, notice, { singletonKey: notice.eventRef, singletonSeconds: 86_400 });
          }
        } catch (err) {
          opts.log.error({ err, job_id: job.id }, "daily platform figures or trial alerts failed");
        }
        opts.log.info({ job_id: job.id, expiredCount: res.expired }, "subscription.trial_expiry_sweep processed");
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "subscription.trial_expiry_sweep failed");
        throw err;
      }
    }
  });

  // Handle order.preorder_date_changed event
  await boss.work<{
    tenantId: string;
    orderId: string;
    orderNumber: string;
    email: string;
    shipsOn: string;
    reason?: string | null;
  }>(QUEUE_NAMES.ORDER_PREORDER_DATE_CHANGED, { localConcurrency: 2 }, async (batch) => {
    for (const job of batch) {
      try {
        await withTenantJobSlot(job.data.tenantId, async () => {
          await handleOrderPreorderDateChangedJob(db, opts.log, job.data);
          opts.log.info({ job_id: job.id, orderId: job.data.orderId }, "order.preorder_date_changed processed");
        });
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "order.preorder_date_changed failed");
        throw err;
      }
    }
  });

  // Handle order.preorder_reminder_sweep recurring job
  await boss.work<{ tenantId?: string }>(QUEUE_NAMES.ORDER_PREORDER_REMINDER_SWEEP, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      try {
        const res = await runPreorderReminderSweep(db, opts.log, job.data?.tenantId);
        opts.log.info({ job_id: job.id, remindersSent: res.remindersSent }, "order.preorder_reminder_sweep processed");
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "order.preorder_reminder_sweep failed");
        throw err;
      }
    }
  });

  // Handle order.return_photo_cleanup recurring / triggered cleanup
  await boss.work<{ tenantId?: string }>(QUEUE_NAMES.ORDER_RETURN_PHOTO_CLEANUP, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      try {
        const { cleanupOrphanedReturnPhotos } = await import("./orders/return-photos.ts");
        const res = await cleanupOrphanedReturnPhotos(db);
        opts.log.info({ job_id: job.id, deletedCount: res.deletedCount }, "order.return_photo_cleanup processed");
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "order.return_photo_cleanup failed");
        throw err;
      }
    }
  });

  // Handle customers.refresh_metrics domain event (PLAN §0a)
  await boss.work<{ tenantId: string; customerId: string }>(
    QUEUE_NAMES.CUSTOMERS_REFRESH_METRICS,
    { localConcurrency: 2 },
    async (batch) => {
      for (const job of batch) {
        try {
          await withTenantJobSlot(job.data.tenantId, async () => {
            await handleCustomerRefreshMetricsJob(db, opts.log, job.data);
            opts.log.info({ job_id: job.id, customerId: job.data.customerId }, "customers.refresh_metrics processed");
          });
        } catch (err) {
          opts.log.error({ err, job_id: job.id }, "customers.refresh_metrics failed");
          throw err;
        }
      }
    },
  );

  // Handle segments.refresh_counts (Customers Segments PLAN §4): recurring every 6 hours.
  await boss.work<{ tenantId?: string }>(QUEUE_NAMES.SEGMENTS_REFRESH_COUNTS, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      try {
        await handleSegmentRefreshCountsJob(db, opts.log, job.data ?? {});
        opts.log.info({ job_id: job.id }, "segments.refresh_counts dispatched");
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "segments.refresh_counts failed");
        throw err;
      }
    }
  });
  // Handle customers.import domain event (Customers Phase 1, step 1C)
  await boss.work<{ tenantId: string; rows: { name?: string; email: string; phone?: string; tags?: string[]; marketingConsent?: string }[]; actorId: string | null }>(
    QUEUE_NAMES.CUSTOMERS_IMPORT,
    { localConcurrency: 1 },
    async (batch) => {
      for (const job of batch) {
        try {
          await withTenantJobSlot(job.data.tenantId, async () => {
            await handleCustomerImportJob(db, opts.log, job.data);
            opts.log.info({ job_id: job.id }, "customers.import dispatched");
          });
        } catch (err) {
          opts.log.error({ err, job_id: job.id }, "customers.import failed");
          throw err;
        }
      }
    },
  );

  // Handle products.import_images (product bulk import): a few products at a time, each product sequentially.
  await boss.work<ImportImageJob>(QUEUE_NAMES.PRODUCTS_IMPORT_IMAGES, { localConcurrency: 3 }, async (batch) => {
    for (const job of batch) {
      try {
        await withTenantJobSlot(job.data.tenantId, async () => {
          await handleProductImportImagesJob(db, opts.log, job.data);
        });
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "products.import_images failed");
        throw err;
      }
    }
  });

  // Handle finance.post job (docs/FINANCE-PLAN.md §3.3, §3.5)
  await boss.work<{ tenantId: string; kind: string; id: string }>(
    QUEUE_NAMES.FINANCE_POST,
    { localConcurrency: 4 },
    async (batch) => {
      for (const job of batch) {
        try {
          await withTenantJobSlot(job.data.tenantId, async () => {
            await withTenant(db, job.data.tenantId, async (tx) => {
              await handleFinancePost(tx, job.data.tenantId, job.data);
            });
            opts.log.info({ job_id: job.id, kind: job.data.kind, id: job.data.id }, "finance.post processed");
          });
        } catch (err) {
          opts.log.error({ err, job_id: job.id }, "finance.post failed");
          // Fire-and-forget: log and continue
        }
      }
    },
  );

  // Handle maintenance.start (Settings Phase 8 / Slice 8B)
  await boss.work<{ tenantId: string; startsAt?: string; endsAt?: string }>(
    QUEUE_NAMES.MAINTENANCE_START,
    { localConcurrency: 2 },
    async (batch) => {
      for (const job of batch) {
        try {
          await handleMaintenanceStartJob(db, opts.log, job.data);
          opts.log.info({ job_id: job.id, tenantId: job.data.tenantId }, "maintenance.start processed");
        } catch (err) {
          opts.log.error({ err, job_id: job.id }, "maintenance.start failed");
          throw err;
        }
      }
    },
  );

  // Handle maintenance.end (Settings Phase 8 / Slice 8B)
  await boss.work<{ tenantId: string; endsAt?: string }>(
    QUEUE_NAMES.MAINTENANCE_END,
    { localConcurrency: 2 },
    async (batch) => {
      for (const job of batch) {
        try {
          await handleMaintenanceEndJob(db, opts.log, job.data);
          opts.log.info({ job_id: job.id, tenantId: job.data.tenantId }, "maintenance.end processed");
        } catch (err) {
          opts.log.error({ err, job_id: job.id }, "maintenance.end failed");
          throw err;
        }
      }
    },
  );

  // blog.publish_due: flips scheduled posts whose time has come (ADR-033)
  await boss.work(QUEUE_NAMES.BLOG_PUBLISH_DUE, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      try {
        const { publishDueBlogPosts } = await import("./blog/due.ts");
        const res = await publishDueBlogPosts(db);
        opts.log.info({ job_id: job.id, ...res }, "blog.publish_due processed");
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "blog.publish_due failed");
        throw err;
      }
    }
  });

  // seo.indexnow_sweep: tells search engines which pages changed (docs/SEO-GEO-AEO-PLAN.md Phase 2). A no-op unless INDEXNOW_ENABLED=true.
  await boss.work(QUEUE_NAMES.SEO_INDEXNOW_SWEEP, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      try {
        const { runIndexNowSweep } = await import("./storefront/indexnow.ts");
        const res = await runIndexNowSweep(db, { log: opts.log });
        if (res.notified > 0 || res.failed > 0) opts.log.info({ job_id: job.id, ...res }, "seo.indexnow_sweep processed");
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "seo.indexnow_sweep failed");
        throw err;
      }
    }
  });

  // Handle maintenance.watchdog_sweep recurring job (Settings Phase 8 / Slice 8B)
  await boss.work(
    QUEUE_NAMES.MAINTENANCE_WATCHDOG_SWEEP,
    { localConcurrency: 1 },
    async (batch) => {
      for (const job of batch) {
        try {
          const { executeMaintenanceWatchdogSweep } = await import("./storefront/lifecycle.ts");
          const res = await executeMaintenanceWatchdogSweep(db);
          opts.log.info({ job_id: job.id, ...res }, "maintenance.watchdog_sweep processed");
        } catch (err) {
          opts.log.error({ err, job_id: job.id }, "maintenance.watchdog_sweep failed");
          throw err;
        }
      }
    },
  );

  // Handle finance.reconcile recurring sweep (docs/FINANCE-PLAN.md §3.5)
  await boss.work(
    QUEUE_NAMES.FINANCE_RECONCILE,
    { localConcurrency: 1 },
    async (batch) => {
      for (const job of batch) {
        try {
          const res = await runFinanceReconcileSweep(db, opts.log);
          opts.log.info({ job_id: job.id, ...res }, "finance.reconcile sweep finished");
        } catch (err) {
          opts.log.error({ err, job_id: job.id }, "finance.reconcile sweep failed");
          throw err;
        }
      }
    },
  );

  // Handle media.purge job (MEDIA-LIBRARY-PLAN §8)
  await boss.work<{
    tenantId: string;
    objects: { storageKey: string; storageConnectionId?: string | null }[];
  }>(QUEUE_NAMES.MEDIA_PURGE, { localConcurrency: 2 }, async (batch) => {
    for (const job of batch) {
      try {
        const { purgeMediaObjects } = await import("./media-services.ts");
        const res = await purgeMediaObjects(db, job.data);
        opts.log.info({ job_id: job.id, purgedCount: res.purged }, "media.purge processed");
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "media.purge failed");
        throw err;
      }
    }
  });

  // Handle media.trash_sweep recurring job (MEDIA-LIBRARY-PLAN §8)
  await boss.work<{ tenantId?: string }>(QUEUE_NAMES.MEDIA_TRASH_SWEEP, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      try {
        const { runMediaTrashSweep } = await import("./media-services.ts");
        const res = await runMediaTrashSweep(db, job.data?.tenantId);
        opts.log.info(
          { job_id: job.id, sweptTenants: res.sweptTenants, deletedCount: res.deletedCount },
          "media.trash_sweep processed",
        );
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "media.trash_sweep failed");
        throw err;
      }
    }
  });

  // Handle media.backfill_usages one-off idempotent backfill job (MEDIA-LIBRARY-PLAN §8, Phase 3 S4)
  await boss.work<{ tenantId?: string }>(QUEUE_NAMES.MEDIA_BACKFILL_USAGES, { localConcurrency: 1 }, async (batch) => {
    for (const job of batch) {
      try {
        const { backfillDocumentMediaUsages } = await import("./media/document-usages.ts");
        const res = await backfillDocumentMediaUsages(db, job.data?.tenantId);
        opts.log.info(
          { job_id: job.id, syncedTenants: res.syncedTenants, syncedPages: res.syncedPages, syncedThemes: res.syncedThemes },
          "media.backfill_usages processed",
        );
      } catch (err) {
        opts.log.error({ err, job_id: job.id }, "media.backfill_usages failed");
        throw err;
      }
    }
  });
  await boss.work<{ tenantId: string; mediaId: string }>(
    QUEUE_NAMES.MEDIA_DERIVE,
    { localConcurrency: 2 },
    async (batch) => {
      for (const job of batch) {
        try {
          const { processMediaDerive } = await import("./media/derivatives.ts");
          const res = await processMediaDerive(db, job.data);
          opts.log.info(
            { job_id: job.id, tenantId: job.data.tenantId, mediaId: job.data.mediaId, derived: res.derived },
            "media.derive processed",
          );
        } catch (err) {
          opts.log.error({ err, job_id: job.id }, "media.derive failed");
          throw err;
        }
      }
    },
  );

  // Handle media.backfill_derivatives job (Phase 4 Plan S2)
  await boss.work<{ tenantId?: string; batchSize?: number }>(
    QUEUE_NAMES.MEDIA_BACKFILL_DERIVATIVES,
    { localConcurrency: 1 },
    async (batch) => {
      for (const job of batch) {
        try {
          const { backfillMediaDerivatives } = await import("./media/derivatives.ts");
          const res = await backfillMediaDerivatives(db, {
            tenantId: job.data?.tenantId,
            batchSize: job.data?.batchSize ?? 50,
            jobs: { send: (queue, data, sendOptions) => boss.send(queue, data, sendOptions ?? {}) },
          });
          opts.log.info(
            { job_id: job.id, processed: res.processed, hasMore: res.hasMore },
            "media.backfill_derivatives processed",
          );
        } catch (err) {
          opts.log.error({ err, job_id: job.id }, "media.backfill_derivatives failed");
          throw err;
        }
      }
    },
  );

  // Handle media.hash job (Phase 4 Plan S4)
  await boss.work<{ tenantId: string; mediaId: string }>(
    QUEUE_NAMES.MEDIA_HASH,
    { localConcurrency: 2 },
    async (batch) => {
      for (const job of batch) {
        try {
          const { processMediaHash } = await import("./media/hashing.ts");
          const res = await processMediaHash(db, job.data);
          opts.log.info(
            { job_id: job.id, tenantId: job.data.tenantId, mediaId: job.data.mediaId, hashed: res.hashed },
            "media.hash processed",
          );
        } catch (err) {
          opts.log.error({ err, job_id: job.id }, "media.hash failed");
          throw err;
        }
      }
    },
  );

  // Handle media.backfill_hashes job (Phase 4 Plan S4)
  await boss.work<{ batchSize?: number; tenantId?: string; afterId?: string }>(
    QUEUE_NAMES.MEDIA_BACKFILL_HASHES,
    { localConcurrency: 1 },
    async (batch) => {
      for (const job of batch) {
        try {
          const { backfillMediaHashes } = await import("./media/hashing.ts");
          const res = await backfillMediaHashes(db, job.data?.batchSize ?? 100, job.data?.tenantId, {
            afterId: job.data?.afterId,
            jobs: { send: (queue, data, sendOptions) => boss.send(queue, data, sendOptions ?? {}) },
          });
          opts.log.info(
            { job_id: job.id, processed: res.processed, errors: res.errors },
            "media.backfill_hashes processed",
          );
        } catch (err) {
          opts.log.error({ err, job_id: job.id }, "media.backfill_hashes failed");
          throw err;
        }
      }
    },
  );

  // Register recurring schedules and proof-of-life sweeps on boot (PLAN §5.10, §11.3)
  try {
    await boss.schedule(QUEUE_NAMES.RESERVATION_EXPIRY, "* * * * *", {});
    await boss.schedule(QUEUE_NAMES.IDEMPOTENCY_CLEANUP, "*/15 * * * *", {});
    await boss.schedule(QUEUE_NAMES.BACKUP_CHECK, "*/30 * * * *", {});
    // Every 15 minutes: the shortest delay a store can choose.
    await boss.schedule(QUEUE_NAMES.CART_RECOVERY_SWEEP, "*/15 * * * *", {});
    await boss.schedule(QUEUE_NAMES.WISHLIST_ALERT_SWEEP, "17 * * * *", {});
    await boss.schedule(QUEUE_NAMES.DIGITAL_SWEEP, "*/5 * * * *", {});
    await boss.schedule(QUEUE_NAMES.BOOKINGS_SWEEP, "* * * * *", {});
    await boss.schedule(QUEUE_NAMES.COURIER_SYNC_SWEEP, "*/5 * * * *", {});
    await boss.schedule(QUEUE_NAMES.SUPPLIER_SWEEP, "* * * * *", {});
    await boss.schedule(QUEUE_NAMES.MARKETPLACE_SYNC_SWEEP, "*/5 * * * *", {});
    await boss.schedule(QUEUE_NAMES.MARKETPLACE_DROPSHIP_SWEEP, "* * * * *", {});
    await boss.schedule(QUEUE_NAMES.SUBSCRIPTION_TRIAL_EXPIRY_SWEEP, "0 * * * *", {});
    await boss.schedule(QUEUE_NAMES.DOMAINS_SWEEP, "*/5 * * * *", {});
    await boss.schedule(QUEUE_NAMES.NOTIFICATION_RETENTION_SWEEP, "30 3 * * *", {});
    await boss.schedule(QUEUE_NAMES.ORDER_PREORDER_REMINDER_SWEEP, "0 6 * * *", {});
    await boss.schedule(QUEUE_NAMES.B2B_REMINDER_SWEEP, "30 4 * * *", {});
    await boss.schedule(QUEUE_NAMES.ORDER_RETURN_PHOTO_CLEANUP, "0 3 * * *", {});
    await boss.schedule(QUEUE_NAMES.SEGMENTS_REFRESH_COUNTS, "0 */6 * * *", {});
    await boss.schedule(QUEUE_NAMES.MAINTENANCE_WATCHDOG_SWEEP, "* * * * *", {});
    await boss.schedule(QUEUE_NAMES.BLOG_PUBLISH_DUE, "* * * * *", {});
    await boss.schedule(QUEUE_NAMES.SEO_INDEXNOW_SWEEP, "*/15 * * * *", {});
    await boss.schedule(QUEUE_NAMES.FINANCE_RECONCILE, "0 4 * * *", {});
    await boss.schedule(QUEUE_NAMES.ANALYTICS_MAINTENANCE, "20 * * * *", {});
    await boss.schedule(QUEUE_NAMES.MEDIA_TRASH_SWEEP, "0 22 * * *", {});
    // The web service has no job queue, so new uploads are found here: derived images within a minute, hashes in minutes.
    await boss.schedule(QUEUE_NAMES.MEDIA_BACKFILL_DERIVATIVES, "* * * * *", {});
    await boss.schedule(QUEUE_NAMES.MEDIA_BACKFILL_HASHES, "*/5 * * * *", {});
    opts.log.info("Registered recurring cron: reservation.expiry, idempotency.cleanup, cart.recovery_sweep, subscription.trial_expiry_sweep, preorder_reminder_sweep, return_photo_cleanup, maintenance.watchdog_sweep, finance.reconcile, blog.publish_due, media.trash_sweep");
  } catch (err) {
    opts.log.warn({ err }, "Could not register recurring cron schedules with pg-boss");
  }

  // A restart (every deploy) kills any job that was running, so any slot still held now is leaked.
  // Single worker instance today; revisit if workers are ever scaled out.
  try {
    const freed = await reapStaleTenantJobSlots(db, 0);
    if (freed > 0) opts.log.warn({ freed }, "released job slots left over from the previous worker");
  } catch (err) {
    opts.log.warn({ err }, "could not release leftover job slots on boot");
  }

  // Proof of life on boot: enqueue one ping and trigger initial maintenance passes
  await boss.send("system.ping", { at: new Date().toISOString() });
  await boss.send(QUEUE_NAMES.RESERVATION_EXPIRY, {});
  await boss.send(QUEUE_NAMES.IDEMPOTENCY_CLEANUP, {});
  await boss.send(QUEUE_NAMES.CART_RECOVERY_SWEEP, {});
  await boss.send(QUEUE_NAMES.SUBSCRIPTION_TRIAL_EXPIRY_SWEEP, {});
  await boss.send(QUEUE_NAMES.MAINTENANCE_WATCHDOG_SWEEP, {});
  await boss.send(QUEUE_NAMES.MEDIA_BACKFILL_USAGES, {}, { singletonKey: "media-backfill-v1" });
  await boss.send(QUEUE_NAMES.MEDIA_BACKFILL_DERIVATIVES, {}, { singletonKey: "media-backfill-derivatives-v1" });
  await boss.send(QUEUE_NAMES.MEDIA_BACKFILL_HASHES, {}, { singletonKey: "media-backfill-hashes-v1" });
  opts.log.info({ concurrency: opts.concurrency }, "worker started");

  return {
    isRunning: () => running,
    send: (queue, data) => boss.send(queue, data),
    stop: async () => {
      running = false;
      await boss.stop({ graceful: true, timeout: 20_000 });
      if (localDbHandle) {
        await localDbHandle.close();
      }
    },
  };
}
