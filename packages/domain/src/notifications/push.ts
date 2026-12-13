import { and, eq, inArray } from "drizzle-orm";
import webpush from "web-push";
import { QUEUE_NAMES, schema, withTenant, type Db } from "@bs/db";
import { assertPermission, type TenantContext } from "../context.ts";
import type { Runtime } from "../runtime.ts";
import { fcmAccount, sendFcm } from "./fcm.ts";

/**
 * Web push for the admin app (ADR-063). A device is stored against the person, not the store: who receives a store's alert
 * is decided from that store's active members at send time. Browsers need the PUSH_VAPID_* variables; the Android app (ADR-064) needs
 * FCM_SERVICE_ACCOUNT and is stored in the same table with its Firebase token as "fcm:<token>".
 */

/** Store roles the catalog's store events go to. A device of anyone else would never receive anything. */
const ALERT_ROLES = ["store_owner", "store_admin"];
const MAX_DEVICES = 10;
const APP_PREFIX = "fcm:";

/**
 * The worker POSTs to the endpoint, and the browser chooses it, so it is only accepted when it is one of the browser vendors'
 * push services (otherwise any signed-in user could make our servers call an internal address).
 */
const PUSH_HOSTS = ["fcm.googleapis.com", ".push.apple.com", ".push.services.mozilla.com", ".notify.windows.com"];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  return PUSH_HOSTS.some((h) => (h.startsWith(".") ? url.hostname.endsWith(h) : url.hostname === h));
}

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export function vapidKeys(): VapidKeys | null {
  const publicKey = process.env.PUSH_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.PUSH_VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  const subject = process.env.PUSH_VAPID_SUBJECT?.trim() || `https://${process.env.PLATFORM_DOMAIN?.trim() || "bcom.si"}`;
  return { publicKey, privateKey, subject };
}

export interface PushDevice {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Resolves "gone" when the browser dropped the subscription, so the row can be removed. */
export type PushSender = (device: PushDevice, payload: string) => Promise<"sent" | "gone" | "failed">;

const sendToDevice: PushSender = async (device, payload) => {
  if (device.endpoint.startsWith(APP_PREFIX)) {
    const account = fcmAccount();
    if (!account) return "failed";
    const message = JSON.parse(payload) as { title: string; body: string; url: string; tag: string };
    return await sendFcm(account, device.endpoint.slice(APP_PREFIX.length), message);
  }
  const keys = vapidKeys();
  if (!keys) return "failed";
  try {
    await webpush.sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, payload, {
      vapidDetails: keys,
      TTL: 24 * 60 * 60,
      urgency: "high",
      timeout: 10_000,
    });
    return "sent";
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    return status === 404 || status === 410 ? "gone" : "failed";
  }
};

export interface PushMessage {
  tenantId: string;
  title: string;
  body: string;
  /** App-relative path to open, such as /orders/<id>. */
  link?: string | undefined;
  tag: string;
}

export async function sendPushToUsers(db: Db, userIds: string[], message: PushMessage, sender?: PushSender): Promise<number> {
  if (!userIds.length || (!sender && !vapidKeys() && !fcmAccount())) return 0;
  const t = schema.pushSubscriptions;
  const devices = await db.select({ id: t.id, endpoint: t.endpoint, p256dh: t.p256dh, auth: t.auth }).from(t).where(inArray(t.userId, userIds));
  if (!devices.length) return 0;

  const [store] = await withTenant(db, message.tenantId, (tx) => tx.select({ name: schema.tenants.name }).from(schema.tenants).where(eq(schema.tenants.id, message.tenantId)).limit(1));
  // ?store= makes the tap open the store the alert is about, for people with more than one.
  const path = message.link?.startsWith("/") && !message.link.startsWith("//") ? message.link : "/";
  const payload = JSON.stringify({
    title: message.title,
    body: [message.body, store?.name].filter(Boolean).join(" · ").slice(0, 300),
    url: `${path}${path.includes("?") ? "&" : "?"}store=${message.tenantId}`,
    tag: message.tag,
  });

  const send = sender ?? sendToDevice;
  const results = await Promise.all(devices.map(async (d) => ({ id: d.id, outcome: await send(d, payload).catch(() => "failed" as const) })));
  const gone = results.filter((r) => r.outcome === "gone").map((r) => r.id);
  const sent = results.filter((r) => r.outcome === "sent").map((r) => r.id);
  if (gone.length) await db.delete(t).where(inArray(t.id, gone));
  if (sent.length) await db.update(t).set({ lastSuccessAt: new Date() }).where(inArray(t.id, sent));
  return sent.length;
}

/** A person's own id. A platform support session has no devices of its own. */
function staffId(ctx: TenantContext): string {
  if (ctx.actor.type !== "staff") throw new Error("Push alerts need your own sign-in");
  return ctx.actor.userId;
}

export async function getPushConfig(rt: Runtime, ctx: TenantContext): Promise<{ publicKey: string | null; eligible: boolean; appPush: boolean }> {
  assertPermission(ctx, "orders.read");
  if (ctx.actor.type !== "staff") return { publicKey: null, eligible: false, appPush: false };
  const userId = ctx.actor.userId;
  const [row] = await withTenant(rt._db.db, ctx.tenantId, (tx) =>
    tx
      .select({ role: schema.roles.name })
      .from(schema.memberships)
      .innerJoin(schema.roles, and(eq(schema.roles.tenantId, schema.memberships.tenantId), eq(schema.roles.id, schema.memberships.roleId)))
      .where(and(eq(schema.memberships.tenantId, ctx.tenantId), eq(schema.memberships.userId, userId), eq(schema.memberships.status, "active")))
      .limit(1),
  );
  return { publicKey: vapidKeys()?.publicKey ?? null, eligible: ALERT_ROLES.includes(row?.role ?? ""), appPush: fcmAccount() !== null };
}

export async function savePushSubscription(
  rt: Runtime,
  ctx: TenantContext,
  input: { endpoint: string; p256dh: string; auth: string; userAgent?: string | null | undefined },
): Promise<void> {
  assertPermission(ctx, "orders.read");
  const userId = staffId(ctx);
  if (!isAllowedPushEndpoint(input.endpoint)) throw new Error("This browser's push service is not supported");
  await upsertDevice(rt, userId, input);
}

/** The Android app's Firebase token. It never names a host, so there is no address to check. */
export async function saveAppPushDevice(rt: Runtime, ctx: TenantContext, input: { token: string; userAgent?: string | null | undefined }): Promise<void> {
  assertPermission(ctx, "orders.read");
  const userId = staffId(ctx);
  if (!/^[A-Za-z0-9_:-]{20,500}$/.test(input.token)) throw new Error("That is not an app alert token");
  await upsertDevice(rt, userId, { endpoint: `${APP_PREFIX}${input.token}`, p256dh: "", auth: "", userAgent: input.userAgent });
}

async function upsertDevice(rt: Runtime, userId: string, input: { endpoint: string; p256dh: string; auth: string; userAgent?: string | null | undefined }): Promise<void> {
  const t = schema.pushSubscriptions;
  const values = { userId, endpoint: input.endpoint, p256dh: input.p256dh, auth: input.auth, userAgent: input.userAgent?.slice(0, 300) ?? null };
  await rt._db.db.insert(t).values(values).onConflictDoUpdate({ target: t.endpoint, set: values });
  // Old phones pile up; keep the newest few per person.
  const rows = await rt._db.db.select({ id: t.id, endpoint: t.endpoint }).from(t).where(eq(t.userId, userId)).orderBy(t.createdAt);
  const extra = rows.filter((r) => r.endpoint !== input.endpoint).slice(0, Math.max(0, rows.length - MAX_DEVICES));
  if (extra.length) await rt._db.db.delete(t).where(inArray(t.id, extra.map((r) => r.id)));
}

export async function removePushSubscription(rt: Runtime, ctx: TenantContext, endpoint: string): Promise<void> {
  assertPermission(ctx, "orders.read");
  const t = schema.pushSubscriptions;
  await rt._db.db.delete(t).where(and(eq(t.userId, staffId(ctx)), eq(t.endpoint, endpoint)));
}

export async function removeAllPushSubscriptions(db: Db, userId: string): Promise<void> {
  await db.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, userId));
}

export async function requestTestPush(rt: Runtime, ctx: TenantContext): Promise<void> {
  assertPermission(ctx, "orders.read");
  const userId = staffId(ctx);
  await rt._jobs?.send(QUEUE_NAMES.NOTIFICATION_PUSH_TEST, { userId, tenantId: ctx.tenantId });
}

export async function sendTestPush(db: Db, input: { userId: string; tenantId: string }, sender?: PushSender): Promise<number> {
  return await sendPushToUsers(db, [input.userId], { tenantId: input.tenantId, title: "Test alert", body: "Order alerts are working on this device", link: "/", tag: "push-test" }, sender);
}
