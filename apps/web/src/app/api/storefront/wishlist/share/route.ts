import { NextResponse } from "next/server";
import { createWishlistShare, revokeWishlistShare } from "@bs/domain";
import { errorResponse } from "@/server/customer-session.ts";
import { signInNeeded, wishlistRequest } from "@/server/wishlist.ts";

export async function POST(req: Request) {
  try {
    const ctx = await wishlistRequest(req);
    if (ctx instanceof NextResponse) return ctx;
    if (!ctx.settings.sharing) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (!ctx.customer) return signInNeeded();
    const token = await createWishlistShare(ctx.store.rt._db.db, ctx.store.tenantId, ctx.customer.id);
    return NextResponse.json({ path: `/wishlist/shared/${token}` });
  } catch (err) {
    return errorResponse(err, "Could not create the link");
  }
}

export async function DELETE(req: Request) {
  try {
    const ctx = await wishlistRequest(req);
    if (ctx instanceof NextResponse) return ctx;
    if (!ctx.customer) return signInNeeded();
    await revokeWishlistShare(ctx.store.rt._db.db, ctx.store.tenantId, ctx.customer.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err, "Could not turn off the link");
  }
}
