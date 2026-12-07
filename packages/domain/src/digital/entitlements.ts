import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { schema, withTenant, QUEUE_NAMES, type Db } from "@bs/db";
import { decryptSecret } from "@bs/payments";
import {
  parseDigitalSettings,
  resolveDigitalTerms,
  DigitalProductOverrides,
  type DigitalEntitlementRow,
  type DigitalLibraryItem,
} from "@bs/contracts/digital";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { checkRateLimit } from "../system/rate-limit.ts";
import { dispatchTransactionalEmailOrThrow } from "../jobs.ts";
import type { Logger } from "../logger.ts";
import { digitalRichToEmailHtml, digitalRichToPlain, fillPlaceholders, readDigitalRich } from "./rich.ts";
import { isOwnDigitalKey, presignDigitalDownload, type DigitalStorageOptions } from "./storage.ts";

const bad = (m: string) => new Error(`Bad Request: ${m}`);
const notFound = (m: string) => new Error(`Not Found: ${m}`);

type Tx = Parameters<Parameters<typeof withTenant>[2]>[0];

/** More than this many different networks on one purchase in a day is flagged for staff to look at (never auto-blocked). */
export const FLAG_DISTINCT_IPS = 5;

/** Orders whose money has arrived. COD never grants (it is refused at checkout); a staff-marked "paid" order does. */
const GRANTING_PAYMENT = ["paid", "partially_refunded"] as const;

async function auditTx(tx: Tx, tenantId: string, actor: { type: string; id: string | null }, action: string, targetId: string, diff: Record<string, unknown> = {}) {
  await tx.insert(schema.auditLogs).values({ tenantId, actorType: actor.type, actorId: actor.id, action, targetType: "digital_entitlement", targetId, diff });
}
const actorOf = (ctx: TenantContext) => ({ type: ctx.actor.type, id: ctx.actor.type === "staff" || ctx.actor.type === "agent" ? ctx.actor.userId : null });

// --- Applicable deliverables ---------------------------------------------------------------------------------------

/** Active deliverables that belong to an entitlement: the product's, either for every variant or for the bought one. */
async function assetsFor(tx: Tx, tenantId: string, productId: string | null, variantId: string | null) {
  if (!productId) return [];
  const rows = await tx
    .select()
    .from(schema.digitalAssets)
    .where(and(eq(schema.digitalAssets.tenantId, tenantId), eq(schema.digitalAssets.productId, productId), eq(schema.digitalAssets.status, "active")))
    .orderBy(asc(schema.digitalAssets.position), asc(schema.digitalAssets.createdAt));
  return rows.filter((a) => a.variantId === null || a.variantId === variantId);
}

// --- Licence keys -----------------------------------------------------------------------------------------------

/**
 * Gives an entitlement one key per unit bought for each licence deliverable it is missing keys for. Takes keys with
 * SKIP LOCKED so two simultaneous grants never hand out the same key. Returns how many units are still without a key.
 */
async function assignKeys(tx: Tx, tenantId: string, ent: { id: string; productId: string | null; variantId: string | null }, quantity: number): Promise<number> {
  const licenseAssets = (await assetsFor(tx, tenantId, ent.productId, ent.variantId)).filter((a) => a.kind === "license");
  let missing = 0;
  for (const a of licenseAssets) {
    const [have] = await tx.select({ n: sql<number>`count(*)::int` }).from(schema.digitalLicenseKeys).where(and(eq(schema.digitalLicenseKeys.tenantId, tenantId), eq(schema.digitalLicenseKeys.entitlementId, ent.id), eq(schema.digitalLicenseKeys.assetId, a.id), eq(schema.digitalLicenseKeys.status, "assigned")));
    const need = Math.max(0, quantity - Number(have?.n ?? 0));
    if (need === 0) continue;
    const res = await tx.execute<{ id: string }>(sql`
      UPDATE digital_license_keys SET status = 'assigned', entitlement_id = ${ent.id}, assigned_at = now()
      WHERE id IN (
        SELECT id FROM digital_license_keys
        WHERE tenant_id = ${tenantId} AND asset_id = ${a.id} AND status = 'available'
        ORDER BY created_at LIMIT ${need} FOR UPDATE SKIP LOCKED
      ) RETURNING id`);
    missing += need - res.rows.length;
  }
  return missing;
}

// --- Grant ----------------------------------------------------------------------------------------------------

export interface GrantResult {
  granted: number;
  /** Entitlements created in this call (the ones to email). */
  newEntitlementIds: string[];
  keysShort: number;
}

/**
 * Creates the entitlements for a paid order's digital lines (ADR-060). Idempotent: one entitlement per order line,
 * so a second webhook, the job and the sweep can all call it. Run after payment is confirmed, never before.
 */
export async function grantDigitalForOrder(db: Db, tenantId: string, orderId: string): Promise<GrantResult> {
  return withTenant(db, tenantId, async (tx) => {
    const [order] = await tx
      .select({ id: schema.orders.id, status: schema.orders.status, paymentStatus: schema.orders.paymentStatus, customerId: schema.orders.customerId, email: schema.orders.email, number: schema.orders.number })
      .from(schema.orders)
      .where(and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.id, orderId)))
      .limit(1);
    const none: GrantResult = { granted: 0, newEntitlementIds: [], keysShort: 0 };
    if (!order || order.status === "cancelled") return none;
    if (!(GRANTING_PAYMENT as readonly string[]).includes(order.paymentStatus)) return none;

    const lines = await tx
      .select({
        itemId: schema.orderItems.id,
        variantId: schema.orderItems.variantId,
        title: schema.orderItems.productTitle,
        variantTitle: schema.orderItems.variantTitle,
        quantity: schema.orderItems.quantity,
        productId: schema.products.id,
        overrides: schema.products.digitalSettings,
      })
      .from(schema.orderItems)
      .innerJoin(schema.variants, and(eq(schema.variants.tenantId, schema.orderItems.tenantId), eq(schema.variants.id, schema.orderItems.variantId)))
      .innerJoin(schema.products, and(eq(schema.products.tenantId, schema.variants.tenantId), eq(schema.products.id, schema.variants.productId)))
      .where(and(eq(schema.orderItems.tenantId, tenantId), eq(schema.orderItems.orderId, orderId), eq(schema.products.kind, "digital")));
    if (lines.length === 0) return none;

    // The buyer must have an account (owner decision). An order without one waits and is picked up once it has one.
    let customerId = order.customerId;
    if (!customerId && order.email) {
      const [c] = await tx.select({ id: schema.customers.id }).from(schema.customers).where(and(eq(schema.customers.tenantId, tenantId), eq(schema.customers.email, order.email.toLowerCase()))).limit(1);
      customerId = c?.id ?? null;
    }
    if (!customerId) return none;

    const [st] = await tx.select({ s: schema.storeSettings.digitalSettings }).from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, tenantId)).limit(1);
    const store = parseDigitalSettings(st?.s);

    const result: GrantResult = { granted: 0, newEntitlementIds: [], keysShort: 0 };
    for (const line of lines) {
      const parsed = DigitalProductOverrides.safeParse(line.overrides ?? {});
      const terms = resolveDigitalTerms(store, parsed.success ? parsed.data : {});
      const expiresAt = terms.accessDays ? new Date(Date.now() + terms.accessDays * 86_400_000) : null;
      const [created] = await tx
        .insert(schema.digitalEntitlements)
        .values({
          tenantId,
          orderId,
          orderItemId: line.itemId,
          customerId,
          productId: line.productId,
          variantId: line.variantId,
          productTitle: line.title,
          variantTitle: line.variantTitle,
          expiresAt,
          downloadLimit: terms.downloadLimit,
        })
        .onConflictDoNothing()
        .returning({ id: schema.digitalEntitlements.id });
      if (!created) continue;
      result.granted += 1;
      result.newEntitlementIds.push(created.id);
      result.keysShort += await assignKeys(tx, tenantId, { id: created.id, productId: line.productId, variantId: line.variantId }, line.quantity);
      await tx.update(schema.orderItems).set({ fulfilledQty: line.quantity }).where(and(eq(schema.orderItems.tenantId, tenantId), eq(schema.orderItems.id, line.itemId)));
    }
    if (result.granted === 0) return result;

    // The order is fulfilled when every line is digital and delivered; a mixed order keeps waiting for its parcels.
    const [counts] = await tx
      .select({ total: sql<number>`count(*)::int`, digital: sql<number>`count(*) FILTER (WHERE ${schema.orderItems.fulfilledQty} >= ${schema.orderItems.quantity} AND ${schema.orderItems.id} IN (SELECT order_item_id FROM digital_entitlements WHERE tenant_id = ${tenantId} AND order_id = ${orderId}))::int` })
      .from(schema.orderItems)
      .where(and(eq(schema.orderItems.tenantId, tenantId), eq(schema.orderItems.orderId, orderId)));
    const allDigital = Number(counts?.total ?? 0) > 0 && Number(counts?.total) === Number(counts?.digital);
    if (allDigital) await tx.update(schema.orders).set({ fulfillmentStatus: "fulfilled", updatedAt: new Date() }).where(and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.id, orderId)));

    await tx.insert(schema.orderEvents).values({
      tenantId,
      orderId,
      type: "digital.delivered",
      message: `Digital access granted for ${result.granted} item${result.granted === 1 ? "" : "s"}.${result.keysShort > 0 ? ` ${result.keysShort} licence key${result.keysShort === 1 ? "" : "s"} could not be assigned yet (the pool is empty).` : ""}`,
      data: { entitlementIds: result.newEntitlementIds },
      actorType: "system",
      actorId: null,
    });
    return result;
  });
}

/** Grants, then queues the delivery email for what was newly granted. Used by the job and the sweep. */
export async function grantAndAnnounce(rt: { _db: { db: Db }; _jobs?: Runtime["_jobs"] }, tenantId: string, orderId: string): Promise<GrantResult> {
  const r = await grantDigitalForOrder(rt._db.db, tenantId, orderId);
  if (r.newEntitlementIds.length > 0) {
    if (rt._jobs) await rt._jobs.send(QUEUE_NAMES.DIGITAL_DELIVER, { tenantId, orderId, kind: "delivery" });
  }
  return r;
}

/** Paid orders with digital lines that still have no access: the safety net behind the event-driven grant. */
export async function findOrdersAwaitingGrant(db: Db, tenantId: string, limit = 50): Promise<string[]> {
  const res = await withTenant(db, tenantId, (tx) =>
    tx.execute<{ id: string }>(sql`
      SELECT DISTINCT o.id FROM orders o
      JOIN order_items oi ON oi.tenant_id = o.tenant_id AND oi.order_id = o.id
      JOIN variants v ON v.tenant_id = oi.tenant_id AND v.id = oi.variant_id
      JOIN products p ON p.tenant_id = v.tenant_id AND p.id = v.product_id AND p.kind = 'digital'
      WHERE o.tenant_id = ${tenantId} AND o.payment_status IN ('paid', 'partially_refunded') AND o.status <> 'cancelled'
        AND o.created_at > now() - interval '30 days'
        AND NOT EXISTS (SELECT 1 FROM digital_entitlements e WHERE e.tenant_id = o.tenant_id AND e.order_item_id = oi.id)
      LIMIT ${limit}`),
  );
  return res.rows.map((r) => r.id);
}

/** Entitlements whose licence deliverable is still short of keys (the pool was empty at grant time). Tops them up. */
export async function topUpPendingKeys(db: Db, tenantId: string): Promise<number> {
  return withTenant(db, tenantId, async (tx) => {
    const res = await tx.execute<{ id: string; product_id: string | null; variant_id: string | null; quantity: number }>(sql`
      SELECT e.id, e.product_id, e.variant_id, oi.quantity
      FROM digital_entitlements e JOIN order_items oi ON oi.tenant_id = e.tenant_id AND oi.id = e.order_item_id
      WHERE e.tenant_id = ${tenantId} AND e.revoked_at IS NULL
        AND EXISTS (SELECT 1 FROM digital_assets a WHERE a.tenant_id = e.tenant_id AND a.product_id = e.product_id AND a.kind = 'license' AND a.status = 'active' AND (a.variant_id IS NULL OR a.variant_id = e.variant_id))
        AND (SELECT count(*) FROM digital_license_keys k WHERE k.tenant_id = e.tenant_id AND k.entitlement_id = e.id AND k.status = 'assigned') < oi.quantity
        AND EXISTS (SELECT 1 FROM digital_license_keys k WHERE k.tenant_id = e.tenant_id AND k.status = 'available')
      LIMIT 100`);
    let n = 0;
    for (const r of res.rows) {
      const short = await assignKeys(tx, tenantId, { id: r.id, productId: r.product_id, variantId: r.variant_id }, r.quantity);
      if (short < r.quantity) n += 1;
    }
    return n;
  });
}

// --- Email ----------------------------------------------------------------------------------------------------

/** Sends the delivery (or "files updated") email for an order's, or one entitlement's, digital items. */
export async function sendDigitalEmail(db: Db, log: Logger, data: { tenantId: string; orderId?: string | undefined; entitlementId?: string | undefined; kind: "delivery" | "updated"; resendNonce?: string | undefined }): Promise<void> {
  const { tenantId } = data;
  const info = await withTenant(db, tenantId, async (tx) => {
    const ents = await tx
      .select({ id: schema.digitalEntitlements.id, orderId: schema.digitalEntitlements.orderId, title: schema.digitalEntitlements.productTitle, variant: schema.digitalEntitlements.variantTitle, revokedAt: schema.digitalEntitlements.revokedAt, customerId: schema.digitalEntitlements.customerId })
      .from(schema.digitalEntitlements)
      .where(and(eq(schema.digitalEntitlements.tenantId, tenantId), data.entitlementId ? eq(schema.digitalEntitlements.id, data.entitlementId) : eq(schema.digitalEntitlements.orderId, data.orderId as string)));
    const live = ents.filter((e) => !e.revokedAt);
    const first = live[0];
    if (!first) return null;
    const orderId = first.orderId;
    const [o] = await tx.select({ email: schema.orders.email, number: schema.orders.number }).from(schema.orders).where(and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.id, orderId))).limit(1);
    const [c] = await tx.select({ email: schema.customers.email }).from(schema.customers).where(and(eq(schema.customers.tenantId, tenantId), eq(schema.customers.id, first.customerId))).limit(1);
    const [cn] = await tx.select({ name: schema.customers.name }).from(schema.customers).where(and(eq(schema.customers.tenantId, tenantId), eq(schema.customers.id, first.customerId))).limit(1);
    const [st] = await tx.select({ s: schema.storeSettings.digitalSettings, storeName: schema.storeSettings.storeName }).from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, tenantId)).limit(1);
    const settings = parseDigitalSettings(st?.s);
    return { orderId, number: o?.number ?? "", to: c?.email ?? o?.email ?? null, items: live.map((e) => ({ title: e.title, variant: e.variant })), ids: live.map((e) => e.id), emailOn: settings.emailOnDelivery, template: settings.deliveryEmail, customerName: cn?.name ?? "", storeName: st?.storeName ?? "" };
  });
  if (!info || !info.to) return;
  // A delivery email follows the store switch; a staff resend or an update notice is always sent.
  if (data.kind === "delivery" && !data.resendNonce && !info.emailOn) return;
  // The merchant's own wording (Settings > Digital products) replaces our default intro of the delivery email.
  const vars = { name: info.customerName.trim() || "there", order: info.number, product: info.items.map((i) => i.title).join(", "), store: info.storeName };
  const tplBlocks = data.kind === "delivery" ? readDigitalRich(info.template.body)?.blocks : undefined;
  const customIntro = tplBlocks && tplBlocks.length > 0 ? { html: digitalRichToEmailHtml(tplBlocks, vars), text: digitalRichToPlain(tplBlocks, vars) } : null;
  const eventRef = `digital_${data.kind}_${data.entitlementId ?? info.orderId}${data.resendNonce ? `_${data.resendNonce}` : ""}`;
  // A retried or duplicated job must not email twice.
  const [sent] = await withTenant(db, tenantId, (tx) => tx.select({ id: schema.emailLog.id }).from(schema.emailLog).where(and(eq(schema.emailLog.tenantId, tenantId), eq(schema.emailLog.eventRef, eventRef), eq(schema.emailLog.status, "sent"))).limit(1));
  if (sent) return;
  await dispatchTransactionalEmailOrThrow(db, log, {
    tenantId,
    template: data.kind === "delivery" ? "digital_delivery" : "digital_updated",
    toEmail: info.to,
    subject: data.kind === "delivery" ? fillPlaceholders(info.template.subject.trim() || "Your download is ready (order {{order}})", vars) : `Updated files for your purchase (order ${info.number})`,
    data: { orderId: info.orderId, orderNumber: info.number, digitalItems: info.items, ...(customIntro ? { customIntro } : {}) },
    eventRef,
  });
}

// --- Customer library and download ---------------------------------------------------------------------------------

type EntRow = typeof schema.digitalEntitlements.$inferSelect;

export function entitlementState(e: Pick<EntRow, "revokedAt" | "expiresAt">, now = new Date()): "active" | "expired" | "revoked" {
  if (e.revokedAt) return "revoked";
  if (e.expiresAt && e.expiresAt.getTime() <= now.getTime()) return "expired";
  return "active";
}

async function usedByAsset(tx: Tx, tenantId: string, entIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (entIds.length === 0) return out;
  const res = await tx.execute<{ entitlement_id: string; asset_id: string; n: number }>(sql`
    SELECT ev.entitlement_id, ev.asset_id, count(*)::int AS n
    FROM digital_download_events ev JOIN digital_entitlements e ON e.tenant_id = ev.tenant_id AND e.id = ev.entitlement_id
    WHERE ev.tenant_id = ${tenantId} AND ev.entitlement_id IN (${sql.join(entIds.map((id) => sql`${id}::uuid`), sql`, `)}) AND ev.outcome = 'ok'
      AND (e.downloads_reset_at IS NULL OR ev.at > e.downloads_reset_at)
    GROUP BY ev.entitlement_id, ev.asset_id`);
  for (const r of res.rows) out.set(`${r.entitlement_id}:${r.asset_id}`, r.n);
  return out;
}

/** Everything a signed-in buyer has bought digitally. Links, messages and keys appear only while access is live. */
export async function listCustomerLibrary(db: Db, tenantId: string, customerId: string): Promise<DigitalLibraryItem[]> {
  return loadLibrary(db, tenantId, eq(schema.digitalEntitlements.customerId, customerId));
}

/**
 * What the order page may show right after payment: only the links and messages of live access (the merchant's "show on the success
 * page" content). Files need a sign-in and the download route; licence keys stay in the signed-in library.
 */
export async function listOrderDeliveryContent(db: Db, tenantId: string, orderId: string): Promise<DigitalLibraryItem[]> {
  const items = await loadLibrary(db, tenantId, eq(schema.digitalEntitlements.orderId, orderId));
  return items
    .filter((i) => i.state === "active")
    .map((i) => ({ ...i, assets: i.assets.filter((a) => (a.kind === "link" && a.url) || (a.kind === "message" && (a.body || a.bodyRich))).map((a) => ({ ...a, licenseKey: null })) }))
    .filter((i) => i.assets.length > 0);
}

async function loadLibrary(db: Db, tenantId: string, scope: ReturnType<typeof eq>): Promise<DigitalLibraryItem[]> {
  return withTenant(db, tenantId, async (tx) => {
    const ents = await tx
      .select({ e: schema.digitalEntitlements, orderNumber: schema.orders.number })
      .from(schema.digitalEntitlements)
      .innerJoin(schema.orders, and(eq(schema.orders.tenantId, schema.digitalEntitlements.tenantId), eq(schema.orders.id, schema.digitalEntitlements.orderId)))
      .where(and(eq(schema.digitalEntitlements.tenantId, tenantId), scope))
      .orderBy(desc(schema.digitalEntitlements.grantedAt))
      .limit(200);
    const used = await usedByAsset(tx, tenantId, ents.map((r) => r.e.id));
    const keyRows = ents.length
      ? await tx
          .select({ entitlementId: schema.digitalLicenseKeys.entitlementId, assetId: schema.digitalLicenseKeys.assetId, ciphertext: schema.digitalLicenseKeys.keyCiphertext })
          .from(schema.digitalLicenseKeys)
          .where(and(eq(schema.digitalLicenseKeys.tenantId, tenantId), eq(schema.digitalLicenseKeys.status, "assigned"), inArray(schema.digitalLicenseKeys.entitlementId, ents.map((r) => r.e.id))))
      : [];
    const items: DigitalLibraryItem[] = [];
    for (const { e, orderNumber } of ents) {
      const state = entitlementState(e);
      const assets = await assetsFor(tx, tenantId, e.productId, e.variantId);
      items.push({
        entitlementId: e.id,
        orderNumber,
        productTitle: e.productTitle,
        variantTitle: e.variantTitle,
        grantedAt: e.grantedAt.toISOString(),
        expiresAt: e.expiresAt ? e.expiresAt.toISOString() : null,
        state,
        assets: assets.map((a) => {
          const live = state === "active";
          const allowed = e.downloadLimit === null ? null : e.downloadLimit + e.extraDownloads;
          const left = a.kind === "file" && allowed !== null ? Math.max(0, allowed - (used.get(`${e.id}:${a.id}`) ?? 0)) : null;
          const keys = a.kind === "license" && live ? keyRows.filter((k) => k.entitlementId === e.id && k.assetId === a.id).map((k) => revealKey(k.ciphertext)) : [];
          return {
            id: a.id,
            kind: a.kind as "file" | "link" | "message" | "license",
            name: a.name,
            filename: a.filename,
            bytes: a.bytes,
            mime: a.mime,
            url: live && a.kind === "link" ? a.url : null,
            body: live && a.kind === "message" ? a.body : null,
            bodyRich: live && a.kind === "message" ? readDigitalRich(a.bodyRich) : null,
            linkMode: a.linkMode === "redirect" ? "redirect" : "show",
            licenseKey: keys.length > 0 ? keys.join("\n") : null,
            downloadsLeft: live ? left : 0,
          };
        }),
      });
    }
    return items;
  });
}

function revealKey(stored: string): string {
  const [iv, ciphertext] = stored.split(":");
  if (!iv || !ciphertext) return "";
  try {
    return decryptSecret({ iv, ciphertext });
  } catch {
    return "";
  }
}

export type DownloadDecision =
  | { ok: true; url: string; filename: string | null }
  | { ok: false; reason: "not_found" | "revoked" | "expired" | "limit" | "rate_limited" | "unavailable" };

const hashIp = (ip: string | null | undefined, tenantId: string) => (ip ? createHash("sha256").update(`${tenantId}:${ip}`).digest("hex").slice(0, 32) : null);

/**
 * The one door to a file. Checks the buyer owns the entitlement, that it is live, that the file belongs to it and that
 * the per-file limit is not used up, records the attempt, and only then signs a one-minute link. Refusals are recorded too.
 */
export async function authorizeDownload(
  db: Db,
  input: { tenantId: string; customerId: string; entitlementId: string; assetId: string; ip?: string | null | undefined; userAgent?: string | null | undefined },
  opts?: DigitalStorageOptions,
): Promise<DownloadDecision> {
  const { tenantId } = input;
  const rl = await checkRateLimit(db, { key: `digital:dl:${tenantId}:${input.customerId}`, limit: 30, windowSeconds: 60 });
  if (!rl.allowed) return { ok: false, reason: "rate_limited" };

  const decision = await withTenant(db, tenantId, async (tx): Promise<DownloadDecision & { key?: string | undefined; mime?: string | null | undefined }> => {
    // Lock the purchase so two simultaneous clicks cannot both take the last download.
    const locked = await tx.execute<{ id: string }>(sql`SELECT id FROM digital_entitlements WHERE tenant_id = ${tenantId} AND id = ${input.entitlementId} AND customer_id = ${input.customerId} FOR UPDATE`);
    if (locked.rows.length === 0) return { ok: false, reason: "not_found" };
    const [e] = await tx.select().from(schema.digitalEntitlements).where(and(eq(schema.digitalEntitlements.tenantId, tenantId), eq(schema.digitalEntitlements.id, input.entitlementId))).limit(1);
    if (!e) return { ok: false, reason: "not_found" };
    const assets = await assetsFor(tx, tenantId, e.productId, e.variantId);
    const asset = assets.find((a) => a.id === input.assetId && a.kind === "file");
    if (!asset || !asset.storageKey || !isOwnDigitalKey(asset.storageKey, tenantId)) return { ok: false, reason: "not_found" };

    const log = (outcome: string) =>
      tx.insert(schema.digitalDownloadEvents).values({ tenantId, entitlementId: e.id, assetId: asset.id, outcome, ipHash: hashIp(input.ip, tenantId), userAgent: input.userAgent ? input.userAgent.slice(0, 200) : null });

    const state = entitlementState(e);
    if (state !== "active") {
      await log(state);
      return { ok: false, reason: state };
    }
    if (e.downloadLimit !== null) {
      const used = (await usedByAsset(tx, tenantId, [e.id])).get(`${e.id}:${asset.id}`) ?? 0;
      if (used >= e.downloadLimit + e.extraDownloads) {
        await log("limit");
        return { ok: false, reason: "limit" };
      }
    }
    await log("ok");
    return { ok: true, url: "", filename: asset.filename, key: asset.storageKey, mime: asset.mime };
  });

  if (!decision.ok) return decision;
  try {
    const url = await presignDigitalDownload({ storageKey: decision.key as string, filename: decision.filename, mime: decision.mime ?? null }, opts);
    return { ok: true, url, filename: decision.filename };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

// --- Staff: order panel and actions ----------------------------------------------------------------------------------

export async function listOrderEntitlements(rt: Runtime, ctx: TenantContext, orderId: string): Promise<{ items: DigitalEntitlementRow[] }> {
  assertPermission(ctx, "orders.read");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const ents = await tx.select().from(schema.digitalEntitlements).where(and(eq(schema.digitalEntitlements.tenantId, ctx.tenantId), eq(schema.digitalEntitlements.orderId, orderId))).orderBy(asc(schema.digitalEntitlements.createdAt));
    if (ents.length === 0) return { items: [] };
    const stats = await tx.execute<{ entitlement_id: string; used: number; last_at: Date | null; ips: number }>(sql`
      SELECT e.id AS entitlement_id,
        count(ev.id) FILTER (WHERE ev.outcome = 'ok' AND (e.downloads_reset_at IS NULL OR ev.at > e.downloads_reset_at))::int AS used,
        max(ev.at) FILTER (WHERE ev.outcome = 'ok') AS last_at,
        count(DISTINCT ev.ip_hash) FILTER (WHERE ev.at > now() - interval '24 hours')::int AS ips
      FROM digital_entitlements e LEFT JOIN digital_download_events ev ON ev.tenant_id = e.tenant_id AND ev.entitlement_id = e.id
      WHERE e.tenant_id = ${ctx.tenantId} AND e.order_id = ${orderId} GROUP BY e.id`);
    const by = new Map(stats.rows.map((r) => [r.entitlement_id, r]));
    return {
      items: ents.map((e) => {
        const s = by.get(e.id);
        return {
          id: e.id,
          orderId: e.orderId,
          orderItemId: e.orderItemId,
          productTitle: e.productTitle,
          variantTitle: e.variantTitle,
          grantedAt: e.grantedAt.toISOString(),
          expiresAt: e.expiresAt ? e.expiresAt.toISOString() : null,
          downloadLimit: e.downloadLimit,
          extraDownloads: e.extraDownloads,
          downloadsUsed: Number(s?.used ?? 0),
          lastDownloadAt: s?.last_at ? new Date(s.last_at).toISOString() : null,
          revokedAt: e.revokedAt ? e.revokedAt.toISOString() : null,
          revokeReason: e.revokeReason,
          distinctIps24h: Number(s?.ips ?? 0),
          flagged: Number(s?.ips ?? 0) >= FLAG_DISTINCT_IPS,
        };
      }),
    };
  });
}

export async function listDownloadLog(rt: Runtime, ctx: TenantContext, entitlementId: string) {
  assertPermission(ctx, "orders.read");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const rows = await tx
      .select({ at: schema.digitalDownloadEvents.at, outcome: schema.digitalDownloadEvents.outcome, name: schema.digitalAssets.name })
      .from(schema.digitalDownloadEvents)
      .leftJoin(schema.digitalAssets, and(eq(schema.digitalAssets.tenantId, schema.digitalDownloadEvents.tenantId), eq(schema.digitalAssets.id, schema.digitalDownloadEvents.assetId)))
      .where(and(eq(schema.digitalDownloadEvents.tenantId, ctx.tenantId), eq(schema.digitalDownloadEvents.entitlementId, entitlementId)))
      .orderBy(desc(schema.digitalDownloadEvents.at))
      .limit(100);
    return { items: rows.map((r) => ({ at: r.at.toISOString(), assetName: r.name ?? "(removed file)", outcome: r.outcome })) };
  });
}

async function mustFind(tx: Tx, tenantId: string, id: string): Promise<EntRow> {
  const [e] = await tx.select().from(schema.digitalEntitlements).where(and(eq(schema.digitalEntitlements.tenantId, tenantId), eq(schema.digitalEntitlements.id, id))).limit(1);
  if (!e) throw notFound("Digital access not found");
  return e;
}

export async function resendDigitalEmail(rt: Runtime, ctx: TenantContext, id: string): Promise<{ ok: true }> {
  assertPermission(ctx, "orders.write");
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const e = await mustFind(tx, ctx.tenantId, id);
    if (e.revokedAt) throw bad("Access is revoked. Restore it first.");
    await auditTx(tx, ctx.tenantId, actorOf(ctx), "digital.resend", id);
  });
  const nonce = Date.now().toString(36);
  if (rt._jobs) await rt._jobs.send(QUEUE_NAMES.DIGITAL_DELIVER, { tenantId: ctx.tenantId, entitlementId: id, kind: "delivery", resendNonce: nonce });
  else throw bad("Email delivery is not running right now.");
  return { ok: true };
}

export async function resetDownloads(rt: Runtime, ctx: TenantContext, id: string): Promise<{ ok: true }> {
  assertPermission(ctx, "orders.write");
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await mustFind(tx, ctx.tenantId, id);
    await tx.update(schema.digitalEntitlements).set({ downloadsResetAt: new Date() }).where(and(eq(schema.digitalEntitlements.tenantId, ctx.tenantId), eq(schema.digitalEntitlements.id, id)));
    await auditTx(tx, ctx.tenantId, actorOf(ctx), "digital.reset_downloads", id);
  });
  return { ok: true };
}

export async function extendAccess(rt: Runtime, ctx: TenantContext, input: { id: string; days?: number | undefined; extraDownloads?: number | undefined }): Promise<{ ok: true }> {
  assertPermission(ctx, "orders.write");
  if (!input.days && !input.extraDownloads) throw bad("Choose how many days or downloads to add.");
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const e = await mustFind(tx, ctx.tenantId, input.id);
    const set: Partial<typeof schema.digitalEntitlements.$inferInsert> = {};
    if (input.days) {
      const base = e.expiresAt && e.expiresAt.getTime() > Date.now() ? e.expiresAt.getTime() : Date.now();
      set.expiresAt = new Date(base + input.days * 86_400_000);
    }
    if (input.extraDownloads) set.extraDownloads = e.extraDownloads + input.extraDownloads;
    await tx.update(schema.digitalEntitlements).set(set).where(and(eq(schema.digitalEntitlements.tenantId, ctx.tenantId), eq(schema.digitalEntitlements.id, input.id)));
    await auditTx(tx, ctx.tenantId, actorOf(ctx), "digital.extend", input.id, { days: input.days ?? null, extraDownloads: input.extraDownloads ?? null });
  });
  return { ok: true };
}

export async function revokeAccess(rt: Runtime, ctx: TenantContext, input: { id: string; reason: string }): Promise<{ ok: true }> {
  assertPermission(ctx, "orders.write");
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await mustFind(tx, ctx.tenantId, input.id);
    await tx.update(schema.digitalEntitlements).set({ revokedAt: new Date(), revokeReason: "staff" }).where(and(eq(schema.digitalEntitlements.tenantId, ctx.tenantId), eq(schema.digitalEntitlements.id, input.id)));
    await auditTx(tx, ctx.tenantId, actorOf(ctx), "digital.revoke", input.id, { reason: input.reason });
  });
  return { ok: true };
}

export async function restoreAccess(rt: Runtime, ctx: TenantContext, id: string): Promise<{ ok: true }> {
  assertPermission(ctx, "orders.write");
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await mustFind(tx, ctx.tenantId, id);
    await tx.update(schema.digitalEntitlements).set({ revokedAt: null, revokeReason: null }).where(and(eq(schema.digitalEntitlements.tenantId, ctx.tenantId), eq(schema.digitalEntitlements.id, id)));
    await auditTx(tx, ctx.tenantId, actorOf(ctx), "digital.restore", id);
  });
  return { ok: true };
}

/** Tells every buyer who still has live access to a product that its files changed. */
export async function notifyProductBuyers(rt: Runtime, ctx: TenantContext, productId: string): Promise<{ queued: number }> {
  assertPermission(ctx, "products.write");
  if (!rt._jobs) throw bad("Email delivery is not running right now.");
  const ids = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const rows = await tx
      .select({ id: schema.digitalEntitlements.id, expiresAt: schema.digitalEntitlements.expiresAt })
      .from(schema.digitalEntitlements)
      .where(and(eq(schema.digitalEntitlements.tenantId, ctx.tenantId), eq(schema.digitalEntitlements.productId, productId), sql`${schema.digitalEntitlements.revokedAt} IS NULL`));
    await auditTx(tx, ctx.tenantId, actorOf(ctx), "digital.notify_buyers", productId, { buyers: rows.length });
    return rows.filter((r) => entitlementState({ revokedAt: null, expiresAt: r.expiresAt }) === "active").map((r) => r.id);
  });
  const batch = Date.now().toString(36);
  for (const id of ids) await rt._jobs.send(QUEUE_NAMES.DIGITAL_DELIVER, { tenantId: ctx.tenantId, entitlementId: id, kind: "updated", resendNonce: batch });
  return { queued: ids.length };
}
