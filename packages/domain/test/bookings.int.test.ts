import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { seedPlatformStaff } from "@bs/db/test-fixtures";
import { STORE_PERMISSIONS } from "@bs/auth";
import {
  addClassSession,
  addToCart,
  cancelClassSession,
  cancelMyBooking,
  createRuntime,
  decideBookingRefund,
  getClassOffer,
  getOrCreateCart,
  installApp,
  listClassBookings,
  listClassSessions,
  listMyBookings,
  placeOrder,
  provisionTenant,
  releaseExpiredHolds,
  rescheduleMyBooking,
  runBookingSweep,
  saveBookingClass,
  saveRazorpayCredentials,
  setAppStatus,
  setPaymentProviderActive,
  settleRazorpayPayment,
  testPaymentProviderConnection,
  updateAppSettings,
  updatePlatformPaymentProvider,
  abandonUnpaidOnlineOrder,
  transitionOrder,
  archiveBookingClass,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";
import { createLogger } from "../src/logger.ts";

// Bookings (ADR-073) against a real database: places can never be oversold, and every way out gives them back.
let env: TestDb;
let rtPlatform: Runtime;
let rtWeb: Runtime;
let ctx: TenantContext;
let other: TenantContext;

const log = createLogger("bookings-test");
const okFetch = (async () => new Response("{}", { status: 200 })) as unknown as typeof fetch;

async function store(slug: string): Promise<TenantContext> {
  const t = await provisionTenant(rtPlatform, { storeName: slug, slug, owner: { email: `owner@${slug}.test`, name: "Owner" }, planCode: "starter", source: "platform_admin" });
  return { tenantId: t.tenantId, storeStatus: "live", actor: { type: "staff", userId: t.ownerId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: slug };
}

const inStore = <T>(c: TenantContext, fn: Parameters<typeof withTenant<T>>[2]) => withTenant(rtWeb._db.db, c.tenantId, fn);

async function product(c: TenantContext, slug: string): Promise<{ productId: string; single: string; pass: string }> {
  return inStore(c, async (tx) => {
    const [p] = await tx.insert(schema.products).values({ tenantId: c.tenantId, title: slug, slug, status: "published" }).returning({ id: schema.products.id });
    const variant = async (title: string, price: number) =>
      (await tx.insert(schema.variants).values({ tenantId: c.tenantId, productId: p!.id, sku: `${slug}-${title}`, title, price: BigInt(price) as never }).returning({ id: schema.variants.id }))[0]!.id;
    return { productId: p!.id, single: await variant("Single class", 50_000), pass: await variant("Monthly pass", 180_000) };
  });
}

async function customer(name: string): Promise<{ id: string; email: string }> {
  return inStore(ctx, async (tx) => {
    const email = `${name}@buyers.test`;
    const [row] = await tx.insert(schema.customers).values({ tenantId: ctx.tenantId, email, name }).returning({ id: schema.customers.id });
    return { id: row!.id, email };
  });
}

/** A weekly class on every weekday from tomorrow, so there are plenty of dates. */
async function newClass(capacity: number, slug: string) {
  const p = await product(ctx, slug);
  const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
  const cls = await saveBookingClass(rtWeb, ctx, { productId: p.productId, passVariantId: p.pass, joinUrl: "https://zoom.example/j/42", durationMinutes: 60, capacity, weekly: { time: "18:00", weekdays: [1, 2, 3, 4, 5, 6, 7], startsOn: tomorrow } });
  const offer = (await getClassOffer(rtWeb._db.db, ctx.tenantId, p.productId))!;
  return { ...p, cls, sessions: offer.sessions };
}

async function cartWith(variantId: string, sessionId: string, places = 1): Promise<string> {
  // The store mints the token; one it does not know is never adopted.
  const { token } = await getOrCreateCart(rtWeb, ctx);
  await addToCart(rtWeb, ctx, { token, variantId, quantity: 1, properties: { booking: { timeZone: "Europe/London", sessions: [{ id: sessionId, places }] } } });
  return token;
}

const order = (cartToken: string, buyer: { id: string; email: string } | null, paymentMethod: "razorpay" | "cod" = "razorpay") =>
  placeOrder(rtWeb, ctx, {
    cartToken,
    idempotencyKey: `key_${cartToken}_${paymentMethod}`,
    ...(buyer ? { customerId: buyer.id } : {}),
    email: buyer?.email ?? "guest@buyers.test",
    phone: "9876543210",
    fullName: "Buyer",
    addressLine1: "1 Road",
    city: "Mumbai",
    state: "Maharashtra",
    pincode: "400001",
    paymentMethod,
  });

async function pay(orderId: string): Promise<void> {
  const providerOrderId = `order_${crypto.randomUUID().slice(0, 12)}`;
  const amount = await inStore(ctx, async (tx) => {
    const [intent] = await tx.update(schema.paymentIntents).set({ providerOrderId }).where(and(eq(schema.paymentIntents.tenantId, ctx.tenantId), eq(schema.paymentIntents.orderId, orderId))).returning();
    return Number(intent!.amount);
  });
  expect(await settleRazorpayPayment(rtWeb._db.db, ctx.tenantId, { providerOrderId, providerPaymentId: `pay_${providerOrderId}`, amount, source: "webhook" })).toBe("paid");
  await runBookingSweep(rtWeb._db.db, log, ctx.tenantId);
}

const session = async (id: string) => inStore(ctx, async (tx) => (await tx.select().from(schema.classSessions).where(eq(schema.classSessions.id, id)))[0]!);
const bookingsOf = async (orderId: string) => inStore(ctx, (tx) => tx.select().from(schema.classBookings).where(eq(schema.classBookings.orderId, orderId)));

beforeAll(async () => {
  env = await startTestDb({ ownDatabase: true });
  rtPlatform = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  rtWeb = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 12 });
  const adminId = (await seedPlatformStaff(rtPlatform._db.db, { email: "book-admin@platform.test", role: "platform_admin" })).userId;
  ctx = await store("bookings-a");
  other = await store("bookings-b");
  await updatePlatformPaymentProvider(rtPlatform, adminId, { provider: "razorpay", enabled: true, liveModeAllowed: true });
  await saveRazorpayCredentials(rtWeb, ctx, { keyId: "rzp_live_ABCDEF123456", keySecret: "live-secret-value-123" });
  await testPaymentProviderConnection(rtWeb, ctx, "razorpay", { fetchFn: okFetch });
  await setPaymentProviderActive(rtWeb, ctx, "razorpay", true);
  await installApp(rtWeb, ctx, "bookings");
}, 240_000);

afterAll(async () => {
  await rtPlatform?.close();
  await rtWeb?.close();
  await env?.stop();
});

describe("places", () => {
  it("sells the last place exactly once when many shoppers check out at the same moment", async () => {
    const c = await newClass(1, "last-place");
    const first = c.sessions[0]!.id;
    const buyers = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => customer(`race${n}`)));
    const carts: string[] = [];
    for (let i = 0; i < buyers.length; i++) carts.push(await cartWith(c.single, first));
    const results = await Promise.allSettled(buyers.map((b, i) => order(carts[i]!, b)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results) if (r.status === "rejected") expect(String(r.reason)).toMatch(/full or no longer open/);
    expect((await session(first)).taken).toBe(1);
    await expect(cartWith(c.single, first)).rejects.toThrow(/full or no longer open/);
  }, 60_000);

  it("refuses cash on delivery and guests, and holds nothing for them", async () => {
    const c = await newClass(3, "online-only");
    const first = c.sessions[0]!.id;
    await expect(order(await cartWith(c.single, first), await customer("cod"), "cod")).rejects.toThrow(/paid online/);
    await expect(order(await cartWith(c.single, first), null)).rejects.toThrow(/sign in/);
    expect((await session(first)).taken).toBe(0);
  });

  it("gives an unpaid hold back when it expires, and takes it again if the payment still arrives", async () => {
    const c = await newClass(1, "expiry");
    const first = c.sessions[0]!.id;
    const late = await order(await cartWith(c.single, first), await customer("late"));
    await inStore(ctx, (tx) => tx.update(schema.classBookings).set({ holdExpiresAt: new Date(Date.now() - 1000) }).where(eq(schema.classBookings.orderId, late.orderId)));
    await inStore(ctx, (tx) => releaseExpiredHolds(tx as never, ctx.tenantId));
    expect((await session(first)).taken).toBe(0);
    await pay(late.orderId);
    expect((await bookingsOf(late.orderId))[0]).toMatchObject({ status: "confirmed" });
    // Nothing is left to ship once the place is confirmed.
    expect((await inStore(ctx, (tx) => tx.select().from(schema.orders).where(eq(schema.orders.id, late.orderId))))[0]).toMatchObject({ fulfillmentStatus: "fulfilled" });
    expect((await session(first)).taken).toBe(1);
  });

  it("asks for a refund instead of overselling when the class filled up before a late payment", async () => {
    const c = await newClass(1, "late-full");
    const first = c.sessions[0]!.id;
    const late = await order(await cartWith(c.single, first), await customer("slow"));
    await inStore(ctx, (tx) => tx.update(schema.classBookings).set({ holdExpiresAt: new Date(Date.now() - 1000) }).where(eq(schema.classBookings.orderId, late.orderId)));
    const quick = await order(await cartWith(c.single, first), await customer("quick"));
    await pay(quick.orderId);
    await pay(late.orderId);
    expect((await bookingsOf(late.orderId))[0]).toMatchObject({ status: "cancelled", refundStatus: "requested" });
    expect((await session(first)).taken).toBe(1);
  });

  it("gives a cancelled order's places back", async () => {
    const c = await newClass(1, "cancelled-order");
    const first = c.sessions[0]!.id;
    const bought = await order(await cartWith(c.single, first), await customer("canceller"));
    expect((await session(first)).taken).toBe(1);
    await transitionOrder(rtWeb, ctx, bought.orderId, { type: "order.cancel", reason: "customer_cancelled" });
    expect((await session(first)).taken).toBe(0);
    expect((await bookingsOf(bought.orderId))[0]).toMatchObject({ status: "cancelled" });
  });

  it("lets only one of two shoppers have a place whose hold ran out", async () => {
    const c = await newClass(1, "two-after-expiry");
    const first = c.sessions[0]!.id;
    const gone = await order(await cartWith(c.single, first), await customer("gone"));
    await inStore(ctx, (tx) => tx.update(schema.classBookings).set({ holdExpiresAt: new Date(Date.now() - 1000) }).where(eq(schema.classBookings.orderId, gone.orderId)));
    const [a, b] = [await customer("two-a"), await customer("two-b")];
    const [cartA, cartB] = [await cartWith(c.single, first), await cartWith(c.single, first)];
    const results = await Promise.allSettled([order(cartA, a), order(cartB, b)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await session(first)).taken).toBe(1);
  });

  it("releases the place of a dropped online payment and keeps the date in the cart", async () => {
    const c = await newClass(1, "dropped");
    const first = c.sessions[0]!.id;
    const token = await cartWith(c.single, first);
    const held = await order(token, await customer("dropper"));
    expect(await abandonUnpaidOnlineOrder(rtWeb, ctx.tenantId, held.orderToken, token)).toEqual({ restored: true });
    expect((await session(first)).taken).toBe(0);
    const cart = await getOrCreateCart(rtWeb, ctx, token);
    expect(cart.items[0]?.properties).toMatchObject({ booking: { sessions: [{ id: first, places: 1 }] } });
  });

  it("books every class of a month for a pass, all or none", async () => {
    const c = await newClass(1, "monthly");
    const start = c.sessions[0]!.id;
    const bought = await order(await cartWith(c.pass, start), await customer("member"));
    await pay(bought.orderId);
    const rows = await bookingsOf(bought.orderId);
    expect(rows.length).toBeGreaterThanOrEqual(28);
    expect(new Set(rows.map((r) => r.passId)).size).toBe(1);
    expect(rows.every((r) => r.status === "confirmed" && r.confirmationSentAt)).toBe(true);
    expect(rows.reduce((n, r) => n + r.amount, 0)).toBe(180_000);
    // Every date in the month is now full for a second pass.
    await expect(cartWith(c.pass, c.sessions[1]!.id)).rejects.toThrow(/full/);
  });
});

describe("the shopper's own changes", () => {
  it("moves and cancels up to the limit, asking the merchant for the refund", async () => {
    const c = await newClass(2, "changes");
    const [a, b] = [c.sessions[3]!.id, c.sessions[4]!.id];
    const buyer = await customer("mover");
    const bought = await order(await cartWith(c.single, a), buyer);
    await pay(bought.orderId);
    let mine = (await listMyBookings(rtWeb._db.db, ctx.tenantId, buyer.id)).bookings;
    expect(mine[0]).toMatchObject({ status: "confirmed", canChange: true, joinUrl: "https://zoom.example/j/42" });
    const stranger = await customer("stranger");
    await expect(cancelMyBooking(rtWeb._db.db, ctx.tenantId, stranger.id, mine[0]!.id)).rejects.toThrow(/Not Found/);

    await rescheduleMyBooking(rtWeb._db.db, ctx.tenantId, buyer.id, mine[0]!.id, b);
    expect((await session(a)).taken).toBe(0);
    expect((await session(b)).taken).toBe(1);

    await updateAppSettings(rtWeb, ctx, "bookings", { cancelLimitHours: 720, reminderHours: 24 });
    mine = (await listMyBookings(rtWeb._db.db, ctx.tenantId, buyer.id)).bookings;
    expect(mine[0]!.canChange).toBe(false);
    await expect(cancelMyBooking(rtWeb._db.db, ctx.tenantId, buyer.id, mine[0]!.id)).rejects.toThrow(/720 hours/);

    await updateAppSettings(rtWeb, ctx, "bookings", { cancelLimitHours: 24, reminderHours: 24 });
    expect(await cancelMyBooking(rtWeb._db.db, ctx.tenantId, buyer.id, mine[0]!.id)).toEqual({ refundRequested: true });
    expect((await session(b)).taken).toBe(0);
    const waiting = await listClassBookings(rtWeb, ctx, { refunds: true });
    expect(waiting.bookings.map((x) => x.orderId)).toContain(bought.orderId);
  });
});

describe("the merchant", () => {
  it("cancels a date: places are freed and paid bookings wait for a refund decision", async () => {
    const c = await newClass(5, "called-off");
    const first = c.sessions[2]!.id;
    const bought = await order(await cartWith(c.single, first, 2), await customer("pair"));
    await pay(bought.orderId);
    expect(await cancelClassSession(rtWeb, ctx, first)).toEqual({ cancelledBookings: 1 });
    expect((await bookingsOf(bought.orderId))[0]).toMatchObject({ status: "cancelled", refundStatus: "requested", cancelledBy: "store", places: 2 });
    expect((await session(first)).taken).toBe(0);
  });

  it("refunds through the order's own refund flow, once, and only when approved", async () => {
    const c = await newClass(5, "refunds");
    const bought = await order(await cartWith(c.single, c.sessions[2]!.id), await customer("refundee"));
    await pay(bought.orderId);
    await cancelClassSession(rtWeb, ctx, c.sessions[2]!.id);
    const [row] = await bookingsOf(bought.orderId);
    // Paid outside a gateway, so the refund is recorded for the merchant to pay and no provider is called.
    await inStore(ctx, (tx) => tx.update(schema.paymentIntents).set({ provider: "manual" }).where(eq(schema.paymentIntents.orderId, bought.orderId)));
    const refunds = () => inStore(ctx, (tx) => tx.select().from(schema.refunds).where(eq(schema.refunds.orderId, bought.orderId)));
    expect(await refunds()).toHaveLength(0);
    await decideBookingRefund(rtWeb, ctx, { id: row!.id, approve: true });
    expect((await refunds()).map((r) => Number(r.amount))).toEqual([row!.amount]);
    await expect(decideBookingRefund(rtWeb, ctx, { id: row!.id, approve: true })).rejects.toThrow(/already been decided/);
  });

  it("adds a one-off date in the store's time", async () => {
    const c = await newClass(5, "one-off");
    const { id } = await addClassSession(rtWeb, ctx, { classId: c.cls.id, date: "2031-01-06", time: "18:00" });
    expect((await session(id)).startsAt.toISOString()).toBe("2031-01-06T12:30:00.000Z");
  });

  it("can never see or change another store's classes", async () => {
    await installApp(rtWeb, other, "bookings");
    const c = await newClass(5, "private-class");
    const window = { from: new Date(0).toISOString(), to: new Date(Date.now() + 100 * 86_400_000).toISOString() };
    expect((await listClassSessions(rtWeb, other, window)).sessions).toEqual([]);
    expect((await listClassBookings(rtWeb, other, {})).bookings).toEqual([]);
    expect(await getClassOffer(rtWeb._db.db, other.tenantId, c.productId)).toBeNull();
    await expect(cancelClassSession(rtWeb, other, c.sessions[0]!.id)).rejects.toThrow(/not open/);
    await expect(archiveBookingClass(rtWeb, other, c.cls.id)).rejects.toThrow(/Not Found/);
    await expect(addClassSession(rtWeb, other, { classId: c.cls.id, date: "2031-01-06", time: "10:00" })).rejects.toThrow(/Not Found/);
    await expect(saveBookingClass(rtWeb, other, { productId: c.productId, joinUrl: "https://x.example", durationMinutes: 30, capacity: 1 })).rejects.toThrow(/Not Found/);
  });

  it("with the app switched off, offers no dates and sells no class", async () => {
    const c = await newClass(5, "switched-off");
    await setAppStatus(rtWeb, ctx, "bookings", "disabled");
    expect(await getClassOffer(rtWeb._db.db, ctx.tenantId, c.productId)).toBeNull();
    await expect(cartWith(c.single, c.sessions[0]!.id)).rejects.toThrow(/not open for booking/);
    await setAppStatus(rtWeb, ctx, "bookings", "installed");
  });

  it("refuses a second active class on the same product, allows editing by id, restores archived, and rejects new/changed past start dates (5-F1, 5-F2)", async () => {
    const p = await product(ctx, "dup-class-test");
    const future = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const past = "2025-01-10";

    // 5-F2: past first date refused on create
    await expect(
      saveBookingClass(rtWeb, ctx, { productId: p.productId, joinUrl: "https://zoom.example/1", durationMinutes: 60, capacity: 5, weekly: { time: "18:00", weekdays: [1], startsOn: past } }),
    ).rejects.toThrow(/past/i);

    const first = await saveBookingClass(rtWeb, ctx, { productId: p.productId, joinUrl: "https://zoom.example/1", durationMinutes: 60, capacity: 5, weekly: { time: "18:00", weekdays: [1], startsOn: future } });

    // 5-F1: second active class without id refused
    await expect(
      saveBookingClass(rtWeb, ctx, { productId: p.productId, joinUrl: "https://zoom.example/2", durationMinutes: 30, capacity: 2 }),
    ).rejects.toThrow(/Conflict: This product already has a class\. Edit that one instead\./);

    // Edit by id works
    const edited = await saveBookingClass(rtWeb, ctx, { id: first.id, productId: p.productId, joinUrl: "https://zoom.example/edited", durationMinutes: 45, capacity: 8, weekly: { time: "18:00", weekdays: [1], startsOn: future } });
    expect(edited.id).toBe(first.id);
    expect(edited.joinUrl).toBe("https://zoom.example/edited");

    // A class stays with its product.
    const elsewhere = await product(ctx, "dup-class-other");
    await expect(
      saveBookingClass(rtWeb, ctx, { id: first.id, productId: elsewhere.productId, joinUrl: "https://zoom.example/edited", durationMinutes: 45, capacity: 8 }),
    ).rejects.toThrow(/stays with its product/);

    // Changing startsOn to a past date is refused; keeping an existing past date is allowed
    await expect(
      saveBookingClass(rtWeb, ctx, { id: first.id, productId: p.productId, joinUrl: "https://zoom.example/edited", durationMinutes: 45, capacity: 8, weekly: { time: "18:00", weekdays: [1], startsOn: past } }),
    ).rejects.toThrow(/past/i);

    await inStore(ctx, (tx) => tx.update(schema.bookingClasses).set({ startsOn: past }).where(eq(schema.bookingClasses.id, first.id)));
    const kept = await saveBookingClass(rtWeb, ctx, { id: first.id, productId: p.productId, joinUrl: "https://zoom.example/kept", durationMinutes: 45, capacity: 8, weekly: { time: "18:00", weekdays: [1], startsOn: past } });
    expect(kept.joinUrl).toBe("https://zoom.example/kept");

    // Archived class may be restored without id
    await archiveBookingClass(rtWeb, ctx, first.id);
    const restored = await saveBookingClass(rtWeb, ctx, { productId: p.productId, joinUrl: "https://zoom.example/restored", durationMinutes: 60, capacity: 5 });
    expect(restored.id).toBe(first.id);
    expect(restored.status).toBe("active");
    expect((restored as { restored?: boolean }).restored).toBe(true);
  });
});
