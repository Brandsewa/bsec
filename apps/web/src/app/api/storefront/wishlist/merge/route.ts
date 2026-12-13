import { NextResponse } from "next/server";
import { mergeWishlist } from "@bs/domain";
import { errorResponse } from "@/server/customer-session.ts";
import { WishlistRefsSchema, invalid, signInNeeded, wishlistRequest } from "@/server/wishlist.ts";

/** The browser's guest list joins the account at sign-in. */
export async function POST(req: Request) {
  try {
    const ctx = await wishlistRequest(req);
    if (ctx instanceof NextResponse) return ctx;
    if (!ctx.customer) return signInNeeded();
    const parsed = WishlistRefsSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return invalid();
    const added = await mergeWishlist(ctx.store.rt._db.db, ctx.pricing, ctx.customer.id, parsed.data.items);
    return NextResponse.json({ added });
  } catch (err) {
    return errorResponse(err, "Could not combine your saved items");
  }
}
