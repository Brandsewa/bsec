import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { seedPlatformStaff } from "@bs/db/test-fixtures";
import { STORE_PERMISSIONS } from "@bs/auth";
import {
  createRuntime,
  listAdminRefunds,
  markRefundPaid,
  resolveProcessingRefund,
  cancelPendingRefund,
  cancelAdminOrder,
  getAdminRefund,
  getAdminRefundSummary,
  updateRefundReference,
  addRefundNote,
  resendRefundEmail,
  checkRefundStatus,
  sendPendingRefund,
  approveRefund,
  updateOrderSettings,
  applyGatewayRefund,
  gatewayRefundNews,
  provisionTenant,
  refundAdminOrder,
  saveRazorpayCredentials,
  saveStripeCredentials,
  updatePlatformPaymentProvider,
  type Runtime,
  type TenantContext,
} from "../src/index.ts";

// Admin refunds of online payments go back through the gateway with the store's own keys, or not at all.
let env: TestDb;
let rt: Runtime;
let ctx: TenantContext;

function ctxFor(t: { tenantId: string; ownerId: string }): TenantContext {
  return { tenantId: t.tenantId, storeStatus: "live", actor: { type: "staff", userId: t.ownerId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: "req-refund-gw" };
}

/** A paid order whose online payment was captured (the gateway payment id sits on the captured attempt). */
async function seedPaid(provider: "razorpay" | "stripe" | "manual", providerPaymentId: string | null, amount = 20000) {
  const orderId = crypto.randomUUID();
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await tx.insert(schema.orders).values({
      id: orderId,
      tenantId: ctx.tenantId,
      number: `RF-${orderId.slice(0, 6)}`,
      email: "buyer@example.com",
      phone: "9876543210",
      status: "confirmed",
      paymentStatus: "paid",
      subtotal: amount,
      grandTotal: amount,
      shippingAddress: { name: "Buyer" },
    });
    const [intent] = await tx.insert(schema.paymentIntents).values({ tenantId: ctx.tenantId, orderId, provider, amount, currency: "INR", status: "captured" }).returning();
    if (providerPaymentId) {
      await tx.insert(schema.paymentAttempts).values({ tenantId: ctx.tenantId, intentId: intent!.id, providerPaymentId, method: provider, status: "captured", raw: {} });
    }
  });
  return orderId;
}

const refundsOf = (orderId: string) =>
  withTenant(rt._db.db, ctx.tenantId, (tx) => tx.select().from(schema.refunds).where(and(eq(schema.refunds.tenantId, ctx.tenantId), eq(schema.refunds.orderId, orderId))));
const orderOf = (orderId: string) =>
  withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [o] = await tx.select().from(schema.orders).where(and(eq(schema.orders.tenantId, ctx.tenantId), eq(schema.orders.id, orderId)));
    return o;
  });

beforeAll(async () => {
  env = await startTestDb();
  const platform = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  rt = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 5 });
  const adminId = (await seedPlatformStaff(platform._db.db, { email: "refund-gw@platform.test", role: "platform_admin" })).userId;
  const t = await provisionTenant(platform, { storeName: "Refund GW", slug: "refund-gw", owner: { email: "o@refund-gw.test", name: "O" }, planCode: "starter", source: "platform_admin" });
  ctx = ctxFor(t);
  await updatePlatformPaymentProvider(platform, adminId, { provider: "razorpay", enabled: true, liveModeAllowed: true });
  await updatePlatformPaymentProvider(platform, adminId, { provider: "stripe", enabled: true });
  await saveRazorpayCredentials(rt, ctx, { keyId: "rzp_live_REFUND123456", keySecret: "refund-secret-value-1" });
  await saveStripeCredentials(rt, ctx, { secretKey: "sk_test_51RefundSecretKey1234567890", webhookSecret: "whsec_refundtestsecret1" });
  await platform.close();
}, 240_000);

afterAll(async () => {
  await rt?.close();
  await env?.stop();
});

describe("admin refund of an online payment (real DB, faked gateways)", () => {
  it("Razorpay: refunds the captured payment at Razorpay and records its refund id", async () => {
    const orderId = await seedPaid("razorpay", "pay_RF1");
    const seen: Array<{ id: string; body: Record<string, unknown> }> = [];
    const client = {
      payments: {
        refund: async (id: string, body: Record<string, unknown>) => {
          seen.push({ id, body });
          return { id: "rfnd_1", status: "processed", amount: 20000 };
        },
      },
    };
    await refundAdminOrder(rt, ctx, { id: orderId, amount: 20000, reason: "Customer asked" }, { razorpayClient: client });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ id: "pay_RF1", body: { amount: 20000 } });
    const [r] = await refundsOf(orderId);
    expect(r).toMatchObject({ providerRefundId: "rfnd_1", method: "original_payment_method", status: "succeeded", amount: 20000 });
    expect((await orderOf(orderId))?.paymentStatus).toBe("refunded");
  });

  it("Razorpay refusing the refund records a failed attempt and moves nothing", async () => {
    const orderId = await seedPaid("razorpay", "pay_RF2");
    const client = {
      payments: {
        refund: async () => {
          throw Object.assign(new Error("The payment has been fully refunded already"), { statusCode: 400 });
        },
      },
    };
    await expect(refundAdminOrder(rt, ctx, { id: orderId, amount: 20000 }, { razorpayClient: client })).rejects.toThrow(/Razorpay could not refund/);
    expect(await refundsOf(orderId)).toEqual([expect.objectContaining({ status: "failed" })]);
    expect((await orderOf(orderId))?.paymentStatus).toBe("paid");
  });

  it("Stripe: refunds the payment intent with the amount and a stable idempotency key", async () => {
    const orderId = await seedPaid("stripe", "pi_RF3");
    const calls: Array<{ url: string; body: URLSearchParams; key: string }> = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: new URLSearchParams(String(init.body)), key: (init.headers as Record<string, string>)["Idempotency-Key"] ?? "" });
      return new Response(JSON.stringify({ id: "re_1", status: "succeeded", amount: 20000 }), { status: 200, headers: { "Content-Type": "application/json" } });
    }) as unknown as typeof fetch;
    await refundAdminOrder(rt, ctx, { id: orderId, amount: 20000 }, { fetchFn });
    expect(calls[0]!.url).toBe("https://api.stripe.com/v1/refunds");
    expect(calls[0]!.body.get("payment_intent")).toBe("pi_RF3");
    expect(calls[0]!.body.get("amount")).toBe("20000");
    expect(calls[0]!.key).toContain("bsec-refund-");
    expect((await refundsOf(orderId))[0]).toMatchObject({ providerRefundId: "re_1" });
  });

  it("Stripe declining records a failed attempt", async () => {
    const orderId = await seedPaid("stripe", "pi_RF4");
    const fetchFn = (async () => new Response(JSON.stringify({ error: { message: "charge_already_refunded" } }), { status: 400, headers: { "Content-Type": "application/json" } })) as unknown as typeof fetch;
    await expect(refundAdminOrder(rt, ctx, { id: orderId, amount: 20000 }, { fetchFn })).rejects.toThrow(/Stripe could not refund/);
    expect(await refundsOf(orderId)).toEqual([expect.objectContaining({ status: "failed" })]);
  });

  it("a manual payment, or one with no gateway payment id, is recorded without calling any gateway", async () => {
    const manual = await seedPaid("manual", null, 5000);
    const noPayment = await seedPaid("razorpay", null, 5000);
    const never = {
      payments: {
        refund: async () => {
          throw new Error("must not be called");
        },
      },
    };
    const fetchFn = (async () => {
      throw new Error("must not be called");
    }) as unknown as typeof fetch;
    await refundAdminOrder(rt, ctx, { id: manual, amount: 5000 }, { razorpayClient: never, fetchFn });
    await refundAdminOrder(rt, ctx, { id: noPayment, amount: 5000 }, { razorpayClient: never, fetchFn });
    expect((await refundsOf(manual))[0]?.providerRefundId).toBeNull();
    expect((await refundsOf(noPayment))[0]?.providerRefundId).toBeNull();
  });
});

describe("refund log (real DB)", () => {
  it("lists this store's refunds with their order and filters them", async () => {
    const orderId = await seedPaid("manual", null);
    await refundAdminOrder(rt, ctx, { id: orderId, amount: 500, reason: "log check" });
    const number = `RF-${orderId.slice(0, 6)}`;

    const found = await listAdminRefunds(rt, ctx, { search: number });
    expect(found.items).toEqual([expect.objectContaining({ orderId, orderNumber: number, amount: 500, status: "pending", provider: "manual" })]);
    expect((await listAdminRefunds(rt, ctx, { search: number, status: "failed" })).total).toBe(0);
    await expect(listAdminRefunds(rt, { ...ctx, permissions: [] })).rejects.toThrow(/Forbidden/);
  });
});

describe("refund lifecycle (real DB, ADR-055)", () => {
  const only = async (orderId: string) => (await refundsOf(orderId))[0]!;

  it("an offline refund stays pending, reserves the amount and moves payment status only when marked paid", async () => {
    const orderId = await seedPaid("manual", null, 10000);
    await expect(refundAdminOrder(rt, ctx, { id: orderId, amount: 4000 })).resolves.toMatchObject({ status: "pending" });
    expect((await orderOf(orderId))?.paymentStatus).toBe("paid");
    await expect(refundAdminOrder(rt, ctx, { id: orderId, amount: 7000 })).rejects.toThrow(/left to refund/);

    const { id } = await only(orderId);
    await expect(markRefundPaid(rt, { ...ctx, permissions: ["orders.read"] }, { id, method: "cash" })).rejects.toThrow(/Forbidden/);
    await markRefundPaid(rt, ctx, { id, method: "upi", reference: "UTR1" });
    expect(await only(orderId)).toMatchObject({ status: "succeeded", method: "upi", reference: "UTR1" });
    expect((await orderOf(orderId))?.paymentStatus).toBe("partially_refunded");
    await expect(markRefundPaid(rt, ctx, { id, method: "cash" })).rejects.toThrow(/no longer pending/);

    // A second partial and then the rest.
    for (const amount of [1000, 5000]) {
      const next = await refundAdminOrder(rt, ctx, { id: orderId, amount });
      await markRefundPaid(rt, ctx, { id: next.refundId, method: "cash" });
    }
    expect((await orderOf(orderId))?.paymentStatus).toBe("refunded");
  });

  it("cancelling a pending refund frees the amount", async () => {
    const orderId = await seedPaid("manual", null, 3000);
    const first = await refundAdminOrder(rt, ctx, { id: orderId, amount: 3000 });
    await cancelPendingRefund(rt, ctx, { id: first.refundId });
    await expect(refundAdminOrder(rt, ctx, { id: orderId, amount: 3000 })).resolves.toMatchObject({ status: "pending" });
  });

  it("a gateway refund without a clear answer stays processing until settled", async () => {
    const orderId = await seedPaid("razorpay", "pay_LC1");
    const slow = { payments: { refund: async () => ({ id: "rfnd_slow", status: "pending", amount: 5000 }) } };
    await expect(refundAdminOrder(rt, ctx, { id: orderId, amount: 5000 }, { razorpayClient: slow })).resolves.toMatchObject({ status: "processing" });
    expect((await orderOf(orderId))?.paymentStatus).toBe("paid");
    await expect(refundAdminOrder(rt, ctx, { id: orderId, amount: 5000 }, { razorpayClient: slow })).rejects.toThrow(/still processing/);
    await resolveProcessingRefund(rt, ctx, { id: (await only(orderId)).id, outcome: "succeeded" });
    expect(await only(orderId)).toMatchObject({ status: "succeeded", providerRefundId: "rfnd_slow" });
    expect((await orderOf(orderId))?.paymentStatus).toBe("partially_refunded");

    const timeout = await seedPaid("razorpay", "pay_LC2");
    const dead = {
      payments: {
        refund: async () => {
          throw new Error("socket hang up");
        },
      },
    };
    await expect(refundAdminOrder(rt, ctx, { id: timeout, amount: 20000 }, { razorpayClient: dead })).resolves.toMatchObject({ status: "processing" });
  });
});

describe("refund detail, references and gateway news (real DB)", () => {
  const only = async (orderId: string) => (await refundsOf(orderId))[0]!;

  it("a hand payment needs no transaction ID, which can be added later with notes, and shows in the timeline", async () => {
    const orderId = await seedPaid("manual", null, 8000);
    const { refundId: id } = await refundAdminOrder(rt, ctx, { id: orderId, amount: 8000, reasonCategory: "damaged_or_wrong" });
    await markRefundPaid(rt, ctx, { id, method: "upi" });
    expect(await only(orderId)).toMatchObject({ status: "succeeded", reference: null, reasonCategory: "damaged_or_wrong" });

    await updateRefundReference(rt, ctx, { id, reference: "QR-778" });
    await addRefundNote(rt, ctx, { id, note: "Paid by QR code" });
    await resendRefundEmail(rt, ctx, { id });

    const detail = await getAdminRefund(rt, ctx, { id });
    expect(detail).toMatchObject({ reference: "QR-778", status: "succeeded", order: { id: orderId, paid: 8000, refunded: 8000, left: 0 } });
    expect(detail.timeline.map((e) => e.action)).toEqual(expect.arrayContaining(["created", "succeeded", "reference", "note", "email_requested"]));

    const summary = await getAdminRefundSummary(rt, ctx);
    const done = summary.items.find((i) => i.status === "succeeded" && i.currency === "INR");
    expect(done!.monthTotal).toBeGreaterThanOrEqual(8000);
    await expect(updateRefundReference(rt, { ...ctx, permissions: ["orders.read"] }, { id, reference: "X" })).rejects.toThrow(/Forbidden/);
    await expect(addRefundNote(rt, { ...ctx, permissions: ["orders.read"] }, { id, note: "x" })).rejects.toThrow(/Forbidden/);
  });

  it("Check status settles a processing refund and keeps the bank reference", async () => {
    const orderId = await seedPaid("razorpay", "pay_CS1");
    const client = {
      payments: { refund: async () => ({ id: "rfnd_cs1", status: "pending", amount: 20000 }) },
      refunds: { fetch: async () => ({ id: "rfnd_cs1", status: "processed", acquirer_data: { arn: "ARN123" } }) },
    };
    const { refundId: id } = await refundAdminOrder(rt, ctx, { id: orderId, amount: 20000 }, { razorpayClient: client });
    await expect(checkRefundStatus(rt, ctx, { id }, { razorpayClient: client })).resolves.toMatchObject({ status: "succeeded" });
    expect(await only(orderId)).toMatchObject({ status: "succeeded", bankReference: "ARN123" });
    expect((await orderOf(orderId))?.paymentStatus).toBe("refunded");
    await expect(updateRefundReference(rt, ctx, { id, reference: "mine" })).rejects.toThrow(/Bad Request/);
  });

  it("a gateway webhook settles the refund once, and only inside its own store", async () => {
    const orderId = await seedPaid("razorpay", "pay_WH1");
    const slow = { payments: { refund: async () => ({ id: "rfnd_wh1", status: "pending", amount: 20000 }) } };
    await refundAdminOrder(rt, ctx, { id: orderId, amount: 20000 }, { razorpayClient: slow });
    const news = gatewayRefundNews("razorpay", { event: "refund.processed", payload: { refund: { entity: { id: "rfnd_wh1", status: "processed", acquirer_data: { rrn: "RRN9" } } } } });
    expect(news).not.toBeNull();

    await applyGatewayRefund(rt._db.db, crypto.randomUUID(), news!);
    expect(await only(orderId)).toMatchObject({ status: "processing" });
    await applyGatewayRefund(rt._db.db, ctx.tenantId, news!);
    await applyGatewayRefund(rt._db.db, ctx.tenantId, news!);
    expect(await only(orderId)).toMatchObject({ status: "succeeded", bankReference: "RRN9" });
    expect((await orderOf(orderId))?.paymentStatus).toBe("refunded");
  });

  it("cancelling a paid order leaves the refund pending until someone pays it", async () => {
    const orderId = await seedPaid("manual", null, 2500);
    await cancelAdminOrder(rt, ctx, { id: orderId, reason: "Out of stock" });
    expect(await only(orderId)).toMatchObject({ status: "pending", amount: 2500, reasonCategory: "order_cancelled" });
    expect((await orderOf(orderId))?.paymentStatus).toBe("paid");
    await markRefundPaid(rt, ctx, { id: (await only(orderId)).id, method: "other", reference: "QR-1" });
    expect((await orderOf(orderId))?.paymentStatus).toBe("refunded");
  });

  it("send and check are refused for a refund with no online payment", async () => {
    const orderId = await seedPaid("manual", null, 1000);
    const { refundId: id } = await refundAdminOrder(rt, ctx, { id: orderId, amount: 1000 });
    await expect(sendPendingRefund(rt, ctx, { id })).rejects.toThrow(/no online payment/);
    await expect(checkRefundStatus(rt, ctx, { id })).rejects.toThrow(/Bad Request/);
  });
});

describe("admin approval of large refunds (real DB)", () => {
  const staff = (): TenantContext => ({ ...ctx, roles: ["order_manager"] });

  it("holds a staff refund above Rs 5,000 until an admin approves it", async () => {
    const orderId = await seedPaid("manual", null, 1_500_000);
    const made = await refundAdminOrder(rt, staff(), { id: orderId, amount: 600_000 });
    expect(made.status).toBe("pending");
    await expect(markRefundPaid(rt, staff(), { id: made.refundId, method: "upi" })).rejects.toThrow(/approve/);
    await expect(approveRefund(rt, staff(), { id: made.refundId })).rejects.toThrow(/admin/);
    expect((await getAdminRefund(rt, staff(), { id: made.refundId })).awaitingApproval).toBe(true);
    await approveRefund(rt, ctx, { id: made.refundId });
    await markRefundPaid(rt, staff(), { id: made.refundId, method: "upi" });
    expect((await getAdminRefund(rt, ctx, { id: made.refundId })).status).toBe("succeeded");
  });

  it("counts earlier refunds on the order, so splitting does not avoid approval", async () => {
    const orderId = await seedPaid("manual", null, 1_500_000);
    const first = await refundAdminOrder(rt, staff(), { id: orderId, amount: 500_000 });
    await markRefundPaid(rt, staff(), { id: first.refundId, method: "cash" });
    const second = await refundAdminOrder(rt, staff(), { id: orderId, amount: 100 });
    await expect(markRefundPaid(rt, staff(), { id: second.refundId, method: "cash" })).rejects.toThrow(/approve/);
  });

  it("does not send a large online refund to the gateway for staff", async () => {
    const orderId = await seedPaid("razorpay", "pay_held_1", 900_000);
    const made = await refundAdminOrder(rt, staff(), { id: orderId, amount: 900_000 });
    expect(made.status).toBe("pending");
    await expect(sendPendingRefund(rt, staff(), { id: made.refundId })).rejects.toThrow(/approve/);
  });

  it("finds a refund by its RF- code and lets only an admin change the limit", async () => {
    const orderId = await seedPaid("manual", null);
    const made = await refundAdminOrder(rt, ctx, { id: orderId, amount: 100 });
    const code = `RF-${made.refundId.replace(/-/g, "").slice(-6).toUpperCase()}`;
    const found = await listAdminRefunds(rt, ctx, { search: code });
    expect(found.items.map((r) => r.id)).toContain(made.refundId);
    await expect(updateOrderSettings(rt, staff(), { refundApprovalAbovePaise: 0 })).rejects.toThrow(/admin/);
    expect((await updateOrderSettings(rt, ctx, { refundApprovalAbovePaise: 100_000 })).refundApprovalAbovePaise).toBe(100_000);
  });
});
