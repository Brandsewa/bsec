import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import type { Transporter } from "nodemailer";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { STORE_PERMISSIONS } from "@bs/auth";
import { encryptSecret } from "@bs/payments";
import {
  createRuntime,
  deliverRecoveryMessage,
  getAbandonedRecoveryLink,
  getAdminAbandonedCheckoutStats,
  getRecoveryUnsubscribeView,
  listAbandonedRecoveryMessages,
  markRecoverySource,
  provisionTenant,
  restoreRecoveryCart,
  saveCartContact,
  sendAbandonedRecoveryMessage,
  signRecoveryToken,
  sweepAbandonedCarts,
  unsubscribeFromRecovery,
  updateCheckoutSettings,
  verifyRecoveryToken,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";
import { setPlatformEmailTransportFactory } from "../src/system/platform-mailer.ts";
import { addToCart, getOrCreateCart } from "../src/storefront/cart.ts";
import { createActiveProduct } from "./helpers/factories.ts";

let env: TestDb;
let rt: Runtime;
let rtWeb: Runtime;
let ctxA: TenantContext;
let ctxB: TenantContext;
let variantId: string;
const mails: Array<Record<string, unknown>> = [];
let smtpBroken = false;

const HOUR = 3600_000;
const later = (hours: number) => new Date(Date.now() + hours * HOUR);

async function store(label: string): Promise<TenantContext> {
  const rand = Math.random().toString(36).slice(2, 7);
  const t = await provisionTenant(rt, {
    storeName: `Recovery ${label}`,
    slug: `recovery-${label}-${rand}`,
    owner: { email: `owner-${rand}@recovery.test`, name: "Owner" },
    planCode: "starter",
    source: "platform_admin",
  });
  return { tenantId: t.tenantId, storeStatus: "live", actor: { type: "staff", userId: t.ownerId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: `req-${label}` };
}

/** Saves the checkout settings the way the admin screen does, then backdates when reminders were switched on. */
async function configure(enabled: boolean, enabledDaysAgo = 30, steps = [{ delayHours: 1 }, { delayHours: 24 }, { delayHours: 168 }]) {
  await updateCheckoutSettings(rtWeb, ctxA, { abandoned: { detectAfterMinutes: 60, recoveryEnabled: enabled, steps } });
  if (!enabled) return;
  await withTenant(rtWeb._db.db, ctxA.tenantId, async (tx) => {
    await tx.execute(
      sql`UPDATE store_settings SET checkout = jsonb_set(checkout, '{abandoned,enabledAt}', to_jsonb(${new Date(Date.now() - enabledDaysAgo * 24 * HOUR).toISOString()}::text)) WHERE tenant_id = ${ctxA.tenantId}`,
    );
  });
}

/** An abandoned cart with two of the product, last touched `idleHours` ago. */
async function seedCart(email: string | null, idleHours = 1.5) {
  const cart = await getOrCreateCart(rtWeb, ctxA);
  await addToCart(rtWeb, ctxA, { token: cart.token, variantId, quantity: 2 });
  await withTenant(rtWeb._db.db, ctxA.tenantId, async (tx) => {
    await tx
      .update(schema.carts)
      .set({ email, shippingAddress: { fullName: "Asha Rao", addressLine1: "12 Lake Road" }, lastActivityAt: new Date(Date.now() - idleHours * HOUR) })
      .where(eq(schema.carts.id, cart.id));
  });
  return { id: cart.id, token: cart.token };
}

const sweep = (now?: Date) => sweepAbandonedCarts(rtWeb._db.db, ctxA.tenantId, now ? { now } : {});
const rows = (cartId: string) =>
  withTenant(rtWeb._db.db, ctxA.tenantId, (tx) =>
    tx.select().from(schema.cartRecoveryMessages).where(eq(schema.cartRecoveryMessages.cartId, cartId)).orderBy(schema.cartRecoveryMessages.createdAt),
  );
const mailsTo = (email: string) => mails.filter((m) => m.to === email);

async function placeFakeOrder(email: string, cartId: string | null) {
  await withTenant(rtWeb._db.db, ctxA.tenantId, async (tx) => {
    await tx.insert(schema.orders).values({
      tenantId: ctxA.tenantId,
      number: `ORD-${Math.random().toString(36).slice(2, 8)}`,
      email,
      phone: "+919876543210",
      status: "confirmed",
      paymentStatus: "paid",
      subtotal: 100000,
      grandTotal: 100000,
      shippingAddress: { fullName: "Asha Rao" },
      cartId,
      placedAt: new Date(),
    });
    if (cartId) await markRecoverySource(tx, ctxA.tenantId, cartId);
  });
}

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  rtWeb = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 5 });
  const secret = encryptSecret("mock-smtp-password");
  await rt._db.db.execute(sql`
    INSERT INTO platform_email_settings (id, provider, host, port, secure_mode, username, password_ciphertext, password_iv, key_version, from_email, from_name, reply_to, enabled)
    VALUES ('default', 'zoho_zeptomail', 'smtp.example.test', 587, 'starttls', 'u', ${secret.ciphertext}, ${secret.iv}, 1, 'no-reply@example.test', 'BCom', 'support@example.test', true)
    ON CONFLICT (id) DO UPDATE SET password_ciphertext = EXCLUDED.password_ciphertext, password_iv = EXCLUDED.password_iv, enabled = true`);
  ctxA = await store("a");
  ctxB = await store("b");
  variantId = (await createActiveProduct(rtWeb, ctxA, { title: "Cotton Shirt", sku: "REC-1", price: 50000, stock: 1000 })).variantId;
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await rtWeb?.close();
  await env?.stop();
});

beforeEach(async () => {
  mails.length = 0;
  smtpBroken = false;
  setPlatformEmailTransportFactory(
    () =>
      ({
        sendMail: async (opts: Record<string, unknown>) => {
          if (smtpBroken) throw new Error("SMTP connection timeout");
          mails.push(opts);
          return { messageId: "msg_1" };
        },
      }) as unknown as Transporter,
  );
  // Carts from earlier tests must not be picked up again.
  await withTenant(rtWeb._db.db, ctxA.tenantId, (tx) => tx.update(schema.carts).set({ status: "converted" }).where(eq(schema.carts.tenantId, ctxA.tenantId)));
});

afterEach(() => setPlatformEmailTransportFactory(null));

describe("automatic reminders", () => {
  it("sends the three steps in turn, each once, with a recovery link and a stop link and no personal data in them", async () => {
    await configure(true);
    const cart = await seedCart("steps@example.com");

    await sweep();
    await sweep(later(0.25));
    expect(mailsTo("steps@example.com")).toHaveLength(1);
    const first = mailsTo("steps@example.com")[0]!;
    const html = String(first.text);
    const link = /https:\/\/\S+\/api\/storefront\/cart\/recover\/(\S+)/.exec(html);
    expect(link).not.toBeNull();
    expect(verifyRecoveryToken(ctxA.tenantId, "restore", link![1]!)).toBe(cart.id);
    expect(link![0]).not.toContain("steps@");
    expect(link![0]).not.toContain(cart.token);
    expect(html).toContain("Stop cart reminders:");
    expect(JSON.stringify(first.headers)).toContain("/api/storefront/cart/reminders/");

    await sweep(later(23));
    await sweep(later(24));
    await sweep(later(167));
    await sweep(later(168));
    expect(mailsTo("steps@example.com")).toHaveLength(3);
    expect((await rows(cart.id)).map((r) => [r.step, r.status])).toEqual([[0, "sent"], [1, "sent"], [2, "sent"]]);
  });

  it("uses the merchant's subject and message as plain text", async () => {
    await configure(true, 30, [{ delayHours: 1, subject: "Come back", message: "We kept it <b>for you</b>." } as { delayHours: number }]);
    await seedCart("words@example.com");
    await sweep();
    const mail = mailsTo("words@example.com")[0]!;
    expect(mail.subject).toBe("Come back");
    expect(String(mail.html)).toContain("We kept it &lt;b&gt;for you&lt;/b&gt;.");
  });

  it("does not email carts left before it was switched on, or anything when it is off", async () => {
    await configure(false);
    await seedCart("off@example.com");
    await sweep();
    // Switched on now: the cart above was left earlier.
    await updateCheckoutSettings(rtWeb, ctxA, { abandoned: { detectAfterMinutes: 60, recoveryEnabled: true, steps: [{ delayHours: 1 }] } });
    await sweep(later(2));
    expect(mails).toHaveLength(0);
  });

  it("sends only the newest due step after a gap, and nothing once it is long overdue", async () => {
    await configure(true);
    const behind = await seedCart("behind@example.com", 25);
    const ancient = await seedCart("ancient@example.com", 24 * 12);
    await sweep();
    expect((await rows(behind.id)).map((r) => r.step)).toEqual([1]);
    expect(await rows(ancient.id)).toEqual([]);
  });

  it("stops once the shopper orders, even from another cart, including for a reminder already waiting", async () => {
    await configure(true);
    const cart = await seedCart("buyer@example.com");
    await placeFakeOrder("buyer@example.com", null);
    await sweep();
    expect(mails).toHaveLength(0);
    expect(await rows(cart.id)).toEqual([]);

    const other = await seedCart("late@example.com");
    const jobs: Array<{ queue: string; data: { messageId?: string } }> = [];
    await sweepAbandonedCarts(rtWeb._db.db, ctxA.tenantId, { jobs: { send: async (queue, data) => void jobs.push({ queue, data }) } });
    const job = jobs.find((j) => j.queue === "cart.recovery_email")!;
    await placeFakeOrder("late@example.com", null);
    expect(await deliverRecoveryMessage(rtWeb._db.db, ctxA.tenantId, job.data.messageId!)).toBe("skipped");
    expect(mails).toHaveLength(0);
    expect((await rows(other.id))[0]!.status).toBe("skipped");
  });

  it("stops when the account behind the cart's email orders with another address, and not for a stranger's order", async () => {
    await configure(true);
    const mine = await seedCart("account@example.com");
    const other = await seedCart("unrelated@example.com");
    await withTenant(rtWeb._db.db, ctxA.tenantId, async (tx) => {
      const [customer] = await tx.insert(schema.customers).values({ tenantId: ctxA.tenantId, email: "account@example.com" }).returning({ id: schema.customers.id });
      await tx.insert(schema.orders).values({
        tenantId: ctxA.tenantId,
        number: "ORD-OTHER-MAIL",
        email: "work@example.com",
        phone: "+919876543210",
        customerId: customer!.id,
        subtotal: 100,
        grandTotal: 100,
        shippingAddress: { fullName: "Asha Rao" },
        placedAt: new Date(),
      });
    });
    await sweep();
    expect(await rows(mine.id)).toEqual([]);
    expect(mailsTo("unrelated@example.com")).toHaveLength(1);
    expect(await rows(other.id)).toHaveLength(1);
  });

  it("sends one email for two deliveries of the same job, and retries a failed send", async () => {
    await configure(true);
    const cart = await seedCart("retry@example.com");
    smtpBroken = true;
    await sweep();
    let [row] = await rows(cart.id);
    expect(row).toMatchObject({ status: "queued", attempts: 1 });

    smtpBroken = false;
    expect(await deliverRecoveryMessage(rtWeb._db.db, ctxA.tenantId, row!.id)).toBe("sent");
    expect(await deliverRecoveryMessage(rtWeb._db.db, ctxA.tenantId, row!.id)).toBe("not_claimed");
    expect(mailsTo("retry@example.com")).toHaveLength(1);
    [row] = await rows(cart.id);
    expect(row!.status).toBe("sent");
  });
});

describe("opting out", () => {
  it("stops further reminders to that address, and only through a genuine link for this store", async () => {
    await configure(true);
    const cart = await seedCart("stop@example.com");
    const token = signRecoveryToken(ctxA.tenantId, "unsubscribe", cart.id);
    const db = rtWeb._db.db;

    expect(await unsubscribeFromRecovery(db, ctxB.tenantId, token)).toBe(false);
    expect(await unsubscribeFromRecovery(db, ctxA.tenantId, `${token}x`)).toBe(false);
    expect(await unsubscribeFromRecovery(db, ctxA.tenantId, signRecoveryToken(ctxA.tenantId, "restore", cart.id))).toBe(false);
    expect(await getRecoveryUnsubscribeView(db, ctxA.tenantId, token)).toBe("subscribed");
    expect(await unsubscribeFromRecovery(db, ctxA.tenantId, token)).toBe(true);
    expect(await unsubscribeFromRecovery(db, ctxA.tenantId, token)).toBe(true);
    expect(await getRecoveryUnsubscribeView(db, ctxA.tenantId, token)).toBe("unsubscribed");

    await sweep();
    expect(mails).toHaveLength(0);
    await expect(sendAbandonedRecoveryMessage(rtWeb, ctxA, { cartId: cart.id, subject: "Hi", message: "Still here" })).rejects.toThrow(/asked not to/);
  });

  it("rejects an expired link", () => {
    const old = signRecoveryToken(ctxA.tenantId, "restore", "0199a0e1-0000-7000-8000-000000000040", Date.now() - 31 * 24 * HOUR);
    expect(verifyRecoveryToken(ctxA.tenantId, "restore", old)).toBeNull();
  });
});

describe("recovery link", () => {
  const visitor = (): TenantContext => ({ tenantId: ctxA.tenantId, storeStatus: "live", actor: { type: "system" }, roles: ["store_admin"], permissions: ["products.read"], requestId: "v" });

  it("brings the items back on another device without the email or address, and keeps the cart on the same one", async () => {
    await configure(true);
    const cart = await seedCart("device@example.com");
    await sweep();
    const token = signRecoveryToken(ctxA.tenantId, "restore", cart.id);

    const same = await restoreRecoveryCart(rtWeb, visitor(), { token, currentCartToken: cart.token });
    expect(same).toEqual({ cartToken: cart.token, itemCount: 2 });

    const elsewhere = (await restoreRecoveryCart(rtWeb, visitor(), { token }))!;
    expect(elsewhere.cartToken).not.toBe(cart.token);
    expect(elsewhere.itemCount).toBe(2);
    const [copy] = await withTenant(rtWeb._db.db, ctxA.tenantId, (tx) => tx.select().from(schema.carts).where(eq(schema.carts.token, elsewhere.cartToken)));
    expect(copy).toMatchObject({ email: null, shippingAddress: null, recoveredFromCartId: cart.id });

    // Opening it again does not add the items twice.
    expect((await restoreRecoveryCart(rtWeb, visitor(), { token, currentCartToken: elsewhere.cartToken }))!.itemCount).toBe(2);

    // Ordering from the copy marks the abandoned checkout recovered, and counts as recovered by email.
    const before = await getAdminAbandonedCheckoutStats(rtWeb, ctxA);
    await placeFakeOrder("someone-else@example.com", copy!.id);
    const [source] = await withTenant(rtWeb._db.db, ctxA.tenantId, (tx) => tx.select().from(schema.carts).where(eq(schema.carts.id, cart.id)));
    expect(source!.recoveredAt).not.toBeNull();
    const after = await getAdminAbandonedCheckoutStats(rtWeb, ctxA);
    expect(after.recoveredOrders).toBe(before.recoveredOrders + 1);
    expect(after.recoveredValue).toBe(before.recoveredValue + 100000);
  });

  it("opens nothing for a forged link or another store", async () => {
    const cart = await seedCart("forged@example.com");
    const token = signRecoveryToken(ctxA.tenantId, "restore", cart.id);
    expect(await restoreRecoveryCart(rtWeb, visitor(), { token: `${token}x` })).toBeNull();
    expect(await restoreRecoveryCart(rtWeb, { ...visitor(), tenantId: ctxB.tenantId }, { token })).toBeNull();
    expect(await restoreRecoveryCart(rtWeb, { ...visitor(), tenantId: ctxB.tenantId }, { token: signRecoveryToken(ctxB.tenantId, "restore", cart.id) })).toBeNull();
  });
});

describe("merchant actions", () => {
  it("sends a written message once, records it, and checks permission and store", async () => {
    await configure(false);
    const cart = await seedCart("manual@example.com");
    await withTenant(rtWeb._db.db, ctxA.tenantId, (tx) => tx.update(schema.carts).set({ status: "abandoned" }).where(eq(schema.carts.id, cart.id)));
    const input = { cartId: cart.id, subject: "About your cart", message: "Can we help?" };

    await expect(sendAbandonedRecoveryMessage(rtWeb, { ...ctxA, permissions: ["orders.read"] }, input)).rejects.toThrow(/orders\.write/);
    await expect(sendAbandonedRecoveryMessage(rtWeb, ctxB, input)).rejects.toThrow(/Not Found/);
    await expect(getAbandonedRecoveryLink(rtWeb, ctxB, { cartId: cart.id })).rejects.toThrow(/Not Found/);
    await expect(sendAbandonedRecoveryMessage(rtWeb, ctxA, { ...input, discountCode: "NOPE" })).rejects.toThrow(/no active discount/);

    const { messageId } = await sendAbandonedRecoveryMessage(rtWeb, ctxA, input);
    await expect(sendAbandonedRecoveryMessage(rtWeb, ctxA, input)).rejects.toThrow(/Conflict/);
    // With automatic reminders off the sweep still sends what the merchant wrote.
    await sweep(later(0.25));
    expect(mailsTo("manual@example.com")).toHaveLength(1);
    expect(await listAbandonedRecoveryMessages(rtWeb, ctxA, { cartId: cart.id })).toMatchObject([{ id: messageId, kind: "manual", status: "sent" }]);
    expect(await listAbandonedRecoveryMessages(rtWeb, ctxB, { cartId: cart.id })).toEqual([]);

    const { url } = await getAbandonedRecoveryLink(rtWeb, ctxA, { cartId: cart.id });
    expect(verifyRecoveryToken(ctxA.tenantId, "restore", url.split("/recover/")[1]!)).toBe(cart.id);
    const audits = await withTenant(rtWeb._db.db, ctxA.tenantId, (tx) =>
      tx.select().from(schema.auditLogs).where(and(eq(schema.auditLogs.action, "abandoned_checkout.message_sent"), eq(schema.auditLogs.targetId, cart.id))),
    );
    expect(audits).toHaveLength(1);
  });

  it("refuses a reminder step with a discount code that does not exist", async () => {
    await expect(
      updateCheckoutSettings(rtWeb, ctxA, { abandoned: { detectAfterMinutes: 60, recoveryEnabled: true, steps: [{ delayHours: 1, discountCode: "GHOST" } as { delayHours: number }] } }),
    ).rejects.toThrow(/no active discount/);
  });

  it("saves checkout contact only for an open cart with items when recovery is enabled (2-F2)", async () => {
    await configure(true);
    const cartA = await getOrCreateCart(rtWeb, ctxA);
    await addToCart(rtWeb, ctxA, { token: cartA.token, variantId, quantity: 1 });

    // Other store's cart untouched (even if queried with the same token).
    const cartB = await getOrCreateCart(rtWeb, ctxB);

    const res = await saveCartContact(rtWeb, ctxA, { token: cartA.token, email: "shopper@example.com", phone: "+919876543210" });
    expect(res).toEqual({ ok: true });
    expect(JSON.stringify(res)).not.toContain("shopper@example.com");

    const [rowA] = await withTenant(rtWeb._db.db, ctxA.tenantId, (tx) =>
      tx.select({ email: schema.carts.email, phone: schema.carts.phone }).from(schema.carts).where(eq(schema.carts.id, cartA.id)),
    );
    expect(rowA).toEqual({ email: "shopper@example.com", phone: "+919876543210" });

    const [rowB] = await withTenant(rtWeb._db.db, ctxB.tenantId, (tx) =>
      tx.select({ email: schema.carts.email }).from(schema.carts).where(eq(schema.carts.id, cartB.id)),
    );
    expect(rowB?.email).toBeNull();

    // Another store using cartA's token cannot overwrite cartA.
    await saveCartContact(rtWeb, ctxB, { token: cartA.token, email: "other-store@example.com" });
    const [afterCross] = await withTenant(rtWeb._db.db, ctxA.tenantId, (tx) =>
      tx.select({ email: schema.carts.email }).from(schema.carts).where(eq(schema.carts.id, cartA.id)),
    );
    expect(afterCross?.email).toBe("shopper@example.com");

    // Bad email refused.
    await expect(saveCartContact(rtWeb, ctxA, { token: cartA.token, email: "not-an-email" })).rejects.toThrow(/Bad Request/);

    // Converted cart is untouched.
    await withTenant(rtWeb._db.db, ctxA.tenantId, (tx) =>
      tx.update(schema.carts).set({ status: "converted" }).where(eq(schema.carts.id, cartA.id)),
    );
    await saveCartContact(rtWeb, ctxA, { token: cartA.token, email: "changed@example.com" });
    const [afterConv] = await withTenant(rtWeb._db.db, ctxA.tenantId, (tx) =>
      tx.select({ email: schema.carts.email }).from(schema.carts).where(eq(schema.carts.id, cartA.id)),
    );
    expect(afterConv?.email).toBe("shopper@example.com");

    // Recovery off saves nothing (and still returns ok).
    await configure(false);
    const cartOff = await getOrCreateCart(rtWeb, ctxA);
    await addToCart(rtWeb, ctxA, { token: cartOff.token, variantId, quantity: 1 });
    expect(await saveCartContact(rtWeb, ctxA, { token: cartOff.token, email: "off@example.com" })).toEqual({ ok: true });
    const [rowOff] = await withTenant(rtWeb._db.db, ctxA.tenantId, (tx) =>
      tx.select({ email: schema.carts.email }).from(schema.carts).where(eq(schema.carts.id, cartOff.id)),
    );
    expect(rowOff?.email).toBeNull();
  });
});
