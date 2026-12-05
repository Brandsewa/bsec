import { NextResponse } from "next/server";
import { z } from "zod";
import { addToWishlist, getWishlist, removeFromWishlist } from "@bs/domain";
import { errorResponse } from "@/server/customer-session.ts";
import { WishlistRefSchema, invalid, signInNeeded, wishlistRequest } from "@/server/wishlist.ts";

const RemoveSchema = z.object({ productId: z.string().uuid(), reason: z.enum(["removed", "moved_to_cart"]).default("removed") });

/** The signed-in shopper's saved items. Guests keep their list in the browser and never call this. */
export async function GET(req: Request) {
  try {
    const ctx = await wishlistRequest(req);
    if (ctx instanceof NextResponse) return ctx;
    if (!ctx.customer) return signInNeeded();
    const items = await getWishlist(ctx.store.rt._db.db, ctx.store.tenantId, ctx.customer.id);
    return NextResponse.json({ items: items.map((i) => ({ productId: i.productId, variantId: i.variantId })) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return errorResponse(err, "Could not load your saved items");
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await wishlistRequest(req);
    if (ctx instanceof NextResponse) return ctx;
    if (!ctx.customer) return signInNeeded();
    const parsed = WishlistRefSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return invalid();
    await addToWishlist(ctx.store.rt._db.db, ctx.pricing, ctx.customer.id, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err, "Could not save the product");
  }
}

export async function DELETE(req: Request) {
  try {
    const ctx = await wishlistRequest(req);
    if (ctx instanceof NextResponse) return ctx;
    if (!ctx.customer) return signInNeeded();
    const parsed = RemoveSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return invalid();
    await removeFromWishlist(ctx.store.rt._db.db, ctx.store.tenantId, ctx.customer.id, parsed.data.productId, parsed.data.reason);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err, "Could not remove the product");
  }
}
