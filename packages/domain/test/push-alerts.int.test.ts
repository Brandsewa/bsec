import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { createDb, type DbHandle } from "@bs/db";
import {
  createRuntime,
  dispatchNotification,
  getPushConfig,
  isAllowedPushEndpoint,
  removePushSubscription,
  revokeOtherSessions,
  saveAppPushDevice,
  savePushSubscription,
  sendPushToUsers,
  type PushSender,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";

/** Phone push alerts against a real database (ADR-063): who is pushed, to which devices, and what a sender may receive. */

let env: TestDb;
let rt: Runtime;
let rwDb: DbHandle;

const run = randomUUID().slice(0, 8);
const orgId = randomUUID();
const tenantA = randomUUID();
const tenantB = randomUUID();
const ownerA = randomUUID();
const ownerB = randomUUID();
const endpoint = (name: string) => `https://fcm.googleapis.com/fcm/send/${name}-${run}`;

const ctxFor = (tenantId: string, userId: string): TenantContext =>
  ({ tenantId, actor: { type: "staff", userId }, roles: ["store_owner"], permissions: ["orders.read"] }) as unknown as TenantContext;

async function sql(text: string, params: unknown[] = []) {
  const c = new pg.Client({ connectionString: env.superUrl });
  await c.connect();
  try {
    return await c.query(text, params);
  } finally {
    await c.end();
  }
}

function recorder(outcome: "sent" | "gone" = "sent") {
  const calls: Array<{ endpoint: string; payload: { title: string; body: string; url: string } }> = [];
  const sender: PushSender = async (device, payload) => {
    calls.push({ endpoint: device.endpoint, payload: JSON.parse(payload) });
    return outcome;
  };
  return { calls, sender };
}

const order = (tenantId: string, ref: string) => ({ eventKey: "store_new_order", tenantId, eventRef: ref, title: "New order ORD-1", body: "Asha placed an order", link: "/orders/1" });

beforeAll(async () => {
  env = await startTestDb();
  rwDb = createDb(env.as("app_rw"), { max: 5 });
  rt = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 5 });
  await sql(`UPDATE platform_email_settings SET enabled = false`);
  await sql(`INSERT INTO organizations (id, name) VALUES ($1, 'Push Org')`, [orgId]);
  for (const [tenant, user, name] of [[tenantA, ownerA, "a"], [tenantB, ownerB, "b"]] as const) {
    const roleId = randomUUID();
    await sql(`INSERT INTO tenants (id, organization_id, slug, name) VALUES ($1, $2, $3, $4)`, [tenant, orgId, `push-${name}-${run}`, `Store ${name}`]);
    await sql(`INSERT INTO users (id, email, name, email_verified) VALUES ($1, $2, $3, true)`, [user, `push-${name}-${run}@push.test`, `Push ${name}`]);
    await sql(`INSERT INTO roles (id, tenant_id, name, is_system, permissions) VALUES ($1, $2, 'store_owner', true, '{}')`, [roleId, tenant]);
    await sql(`INSERT INTO memberships (tenant_id, user_id, role_id, status) VALUES ($1, $2, $3, 'active')`, [tenant, user, roleId]);
  }
}, 180_000);

afterAll(async () => {
  await rwDb?.close?.();
  await rt?.close();
  await env?.stop();
});

describe("push endpoints", () => {
  it("accepts only the browser vendors' push services, so the worker cannot be pointed elsewhere", () => {
    expect(isAllowedPushEndpoint("https://web.push.apple.com/abc")).toBe(true);
    expect(isAllowedPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/x")).toBe(true);
    for (const bad of [
      "http://fcm.googleapis.com/x",
      "https://fcm.googleapis.com.evil.test/x",
      "https://evilpush.apple.com/x",
      "https://127.0.0.1/x",
      "https://user@fcm.googleapis.com/x",
      "https://fcm.googleapis.com:8443/x",
      "not a url",
    ]) expect(isAllowedPushEndpoint(bad), bad).toBe(false);
  });
});

describe("push alerts", () => {
  it("pushes a new order to the store's own owner once, and never to another store's", async () => {
    await savePushSubscription(rt, ctxFor(tenantA, ownerA), { endpoint: endpoint("a"), p256dh: "p", auth: "a" });
    await savePushSubscription(rt, ctxFor(tenantB, ownerB), { endpoint: endpoint("b"), p256dh: "p", auth: "a" });
    const { calls, sender } = recorder();

    const first = await dispatchNotification(rwDb.db, order(tenantA, `push-1-${run}`), { pushSender: sender });
    const retry = await dispatchNotification(rwDb.db, order(tenantA, `push-1-${run}`), { pushSender: sender });

    expect(first.pushed).toBe(1);
    expect(retry.pushed).toBe(0);
    expect(calls.map((c) => c.endpoint)).toEqual([endpoint("a")]);
    expect(calls[0]?.payload.url).toBe(`/orders/1?store=${tenantA}`);
    expect(calls[0]?.payload.body).toContain("Store a");
  });

  it("refuses an unknown push service", async () => {
    await expect(savePushSubscription(rt, ctxFor(tenantA, ownerA), { endpoint: "https://internal.test/x", p256dh: "p", auth: "a" })).rejects.toThrow(/not supported/i);
  });

  it("keeps the Android app's token beside browser devices, and refuses anything that is not a token", async () => {
    const token = `app-${run}:APA91bExampleTokenValue`;
    await saveAppPushDevice(rt, ctxFor(tenantB, ownerB), { token });
    const { calls, sender } = recorder();
    await sendPushToUsers(rwDb.db, [ownerB], { tenantId: tenantB, title: "t", body: "", tag: "t" }, sender);
    expect(calls.map((c) => c.endpoint)).toContain(`fcm:${token}`);
    await expect(saveAppPushDevice(rt, ctxFor(tenantB, ownerB), { token: "https://internal.test/x" })).rejects.toThrow(/not an app alert token/i);
    await removePushSubscription(rt, ctxFor(tenantB, ownerB), `fcm:${token}`);
  });

  it("moves a shared phone to whoever turned alerts on last, and only its owner can remove it", async () => {
    await savePushSubscription(rt, ctxFor(tenantA, ownerA), { endpoint: endpoint("shared"), p256dh: "p", auth: "a" });
    await savePushSubscription(rt, ctxFor(tenantB, ownerB), { endpoint: endpoint("shared"), p256dh: "p", auth: "a" });
    await removePushSubscription(rt, ctxFor(tenantA, ownerA), endpoint("shared"));
    const { calls, sender } = recorder();
    await sendPushToUsers(rwDb.db, [ownerB], { tenantId: tenantB, title: "t", body: "", tag: "t" }, sender);
    expect(calls.map((c) => c.endpoint)).toContain(endpoint("shared"));
  });

  it("forgets a device the push service says is gone", async () => {
    const gone = recorder("gone");
    await sendPushToUsers(rwDb.db, [ownerB], { tenantId: tenantB, title: "t", body: "", tag: "t" }, gone.sender);
    expect(gone.calls.length).toBeGreaterThan(0);
    const after = recorder();
    expect(await sendPushToUsers(rwDb.db, [ownerB], { tenantId: tenantB, title: "t", body: "", tag: "t" }, after.sender)).toBe(0);
  });

  it("stops pushing every device when the person signs other devices out", async () => {
    await savePushSubscription(rt, ctxFor(tenantA, ownerA), { endpoint: endpoint("old"), p256dh: "p", auth: "a" });
    const sessionId = randomUUID();
    await sql(`INSERT INTO sessions (id, user_id, token, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')`, [sessionId, ownerA, `tok-${run}`]);
    await revokeOtherSessions(rt, ownerA, randomUUID());
    const { sender } = recorder();
    expect(await sendPushToUsers(rwDb.db, [ownerA], { tenantId: tenantA, title: "t", body: "", tag: "t" }, sender)).toBe(0);
  });

  it("offers alerts only to the roles that receive them", async () => {
    expect((await getPushConfig(rt, ctxFor(tenantA, ownerA))).eligible).toBe(true);
    expect((await getPushConfig(rt, ctxFor(tenantA, ownerB))).eligible).toBe(false);
  });
});
