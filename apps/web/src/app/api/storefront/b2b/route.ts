import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  CLAIM_TYPES,
  finishClaimPhoto,
  getB2bDraft,
  getBuyerOrderCatalog,
  saveB2bDraft,
  deleteB2bDraft,
  postBuyerB2bMessage,
  startClaimPhoto,
  confirmB2bOnlinePayment,
  confirmSalesOrder,
  confirmGoodsReceived,
  getOrCreateCart,
  removeCartItem,
  type Runtime,
  getB2bBuyer,
  raiseB2bClaim,
  replyToSalesOrder,
  reportBankPayment,
  SHORT_REASONS,
  startB2bOnlinePayment,
  submitPurchaseOrder,
} from "@bs/domain";
import { customerApi, errorResponse } from "@/server/customer-session.ts";
import { CART_COOKIE_NAME } from "@/app/api/storefront/cart/route.ts";
import { server } from "@/server/runtime.ts";

const id = z.string().uuid();
const amount = z.number().int().positive().max(1_000_000_000);
const text = (max: number) => z.string().trim().max(max);
const payment = { id, amount, shortReason: z.enum(SHORT_REASONS).optional(), shortNote: text(1000).optional() };

const lines = z.array(z.object({ variantId: id, quantity: z.number().int().min(1).max(100_000) })).min(1).max(200);
const shippingAddress = z
  .object({ companyName: text(160).optional(), fullName: text(120), phone: text(20), addressLine1: text(200), addressLine2: text(200).optional(), city: text(100), state: z.string().trim().max(100), pincode: z.string().trim().max(12), country: text(60).optional() })
  .optional();
// What a buyer may set on a purchase order. The seller's charges are deliberately not here.
const order = { id: id.optional(), lines, poNumber: text(60).optional(), note: text(2000).optional(), shippingAddress };

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("draft"), ...order, fromCart: z.boolean().optional() }),
  z.object({ action: z.literal("draftDelete"), id }),
  z.object({ action: z.literal("draftGet"), id }),
  z.object({ action: z.literal("catalog"), q: text(100).optional(), page: z.number().int().min(1).max(500).optional() }),
  z.object({ action: z.literal("message"), id, body: text(2000).min(1) }),
  z.object({
    action: z.literal("submit"),
    ...order,
    fromCart: z.boolean().optional(),
  }),
  z.object({ action: z.literal("photo"), id, filename: text(255).min(1), mime: text(100).min(1), bytes: z.number().int().min(1).max(5 * 1024 * 1024) }),
  z.object({ action: z.literal("photoDone"), id, mediaId: id, storageKey: z.string().min(1).max(500) }),
  z.object({ action: z.literal("confirm"), id, version: z.number().int().positive() }),
  z.object({ action: z.literal("received"), id }),
  z.object({ action: z.literal("reply"), id, reply: z.enum(["change", "decline"]), note: text(2000).min(1) }),
  z.object({ action: z.literal("bank"), ...payment, reference: text(100).min(4) }),
  z.object({ action: z.literal("online"), ...payment }),
  z.object({ action: z.literal("verify"), id, razorpayOrderId: text(100), razorpayPaymentId: text(100), razorpaySignature: text(200) }),
  z.object({
    action: z.literal("claim"),
    id,
    type: z.enum(CLAIM_TYPES),
    note: text(2000).min(1),
    lines: z.array(z.object({ orderItemId: id, quantity: z.number().int().positive(), amount })).min(1).max(200),
    photos: z.array(id).max(5).optional(),
  }),
]);

/** Removes what was ordered and returns how many items are still in the cart. */
async function takeOrderedFromCart(rt: Runtime, tenantId: string, token: string, variantIds: string[]): Promise<number> {
  const ctx = { tenantId, storeStatus: "live" as const, actor: { type: "system" as const }, roles: [], permissions: [], requestId: crypto.randomUUID(), tradeBuyer: true };
  let cart = await getOrCreateCart(rt, ctx, token);
  for (const item of cart.items.filter((i) => variantIds.includes(i.variantId))) cart = await removeCartItem(rt, ctx, { token, itemId: item.id });
  return cart.itemCount;
}

/** Everything a signed-in trade buyer can do (ADR-062). Prices and amounts are always worked out on the server. */
export async function POST(req: Request) {
  try {
    const guard = await customerApi(req);
    if (guard instanceof NextResponse) return guard;
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Check the details and try again" }, { status: 400 });
    // The store runtime carries the job queue, so emails and alerts are queued.
    const { rt } = server();
    const tenantId = guard.store.tenantId;
    const buyer = await getB2bBuyer(rt, tenantId, guard.customer.id);
    if (!buyer) return NextResponse.json({ error: "Trade ordering is not available for this account" }, { status: 403 });
    const input = parsed.data;
    switch (input.action) {
      case "draft":
      case "submit": {
        const order = input.action === "draft" ? await saveB2bDraft(rt, tenantId, buyer, input) : await submitPurchaseOrder(rt, tenantId, buyer, input);
        const token = input.fromCart ? (await cookies()).get(CART_COOKIE_NAME)?.value : undefined;
        if (!token) return NextResponse.json(order);
        // The order exists now: a cart that fails to empty must not make the buyer send it twice.
        const left = await takeOrderedFromCart(rt, tenantId, token, input.lines.map((l) => l.variantId)).catch(() => null);
        const response = NextResponse.json(order);
        if (left !== null) response.cookies.set({ name: "bs_cart_count", value: String(left), path: "/", sameSite: "lax", secure: process.env.NODE_ENV === "production" });
        return response;
      }
      case "draftDelete":
        await deleteB2bDraft(rt, tenantId, buyer, input);
        break;
      case "draftGet":
        return NextResponse.json(await getB2bDraft(rt, tenantId, buyer, input.id));
      case "catalog":
        return NextResponse.json(await getBuyerOrderCatalog(rt, tenantId, buyer, input));
      case "message":
        await postBuyerB2bMessage(rt, tenantId, buyer, input);
        break;
      case "photo":
        return NextResponse.json(await startClaimPhoto(rt, tenantId, buyer, input));
      case "photoDone":
        return NextResponse.json(await finishClaimPhoto(rt, tenantId, buyer, input));
      case "confirm":
        await confirmSalesOrder(rt, tenantId, buyer, input);
        break;
      case "received":
        await confirmGoodsReceived(rt, tenantId, buyer, input);
        break;
      case "reply":
        await replyToSalesOrder(rt, tenantId, buyer, input);
        break;
      case "bank":
        await reportBankPayment(rt, tenantId, buyer, input);
        break;
      case "online":
        return NextResponse.json(await startB2bOnlinePayment(rt, tenantId, buyer, input));
      case "verify":
        await confirmB2bOnlinePayment(rt, tenantId, buyer, input);
        break;
      case "claim":
        await raiseB2bClaim(rt, tenantId, buyer, input);
        break;
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err, "Something went wrong. Please try again.");
  }
}
