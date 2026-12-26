import { NextResponse } from "next/server";
import { z } from "zod";
import { cancelMyBooking, checkStorefrontRateLimit, getClassOffer, rescheduleMyBooking } from "@bs/domain";
import { customerApi, errorResponse, resolveStore } from "@/server/customer-session.ts";

/** The open dates of a class product. Public: it never carries the joining link. */
export async function GET(req: Request) {
  try {
    const store = await resolveStore(req);
    if (!store) return NextResponse.json({ error: "Store not found" }, { status: 404 });
    await checkStorefrontRateLimit(store.rt._db.db, store.tenantId);
    const productId = z.string().uuid().safeParse(new URL(req.url).searchParams.get("productId"));
    if (!productId.success) return NextResponse.json({ error: "Invalid product" }, { status: 400 });
    const offer = await getClassOffer(store.rt._db.db, store.tenantId, productId.data);
    return NextResponse.json({ offer }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err, "Could not load the dates");
  }
}

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("cancel"), id: z.string().uuid() }),
  z.object({ action: z.literal("reschedule"), id: z.string().uuid(), sessionId: z.string().uuid() }),
]);

/** A signed-in shopper cancels or moves their own booking. */
export async function POST(req: Request) {
  try {
    const ctx = await customerApi(req);
    if (ctx instanceof NextResponse) return ctx;
    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    const { db } = ctx.store.rt._db;
    const result =
      parsed.data.action === "cancel"
        ? await cancelMyBooking(db, ctx.store.tenantId, ctx.customer.id, parsed.data.id)
        : await rescheduleMyBooking(db, ctx.store.tenantId, ctx.customer.id, parsed.data.id, parsed.data.sessionId);
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err, "Could not change the booking");
  }
}
