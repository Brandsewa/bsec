import { NextResponse } from "next/server";
import { getWishlistView } from "@bs/domain";
import { errorResponse } from "@/server/customer-session.ts";
import { WishlistRefsSchema, invalid, wishlistRequest } from "@/server/wishlist.ts";

/** Current cards for a list of saved ids, priced for this visitor. Guests and customers alike. */
export async function POST(req: Request) {
  try {
    const ctx = await wishlistRequest(req);
    if (ctx instanceof NextResponse) return ctx;
    const parsed = WishlistRefsSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return invalid();
    const items = await getWishlistView(ctx.store.rt._db.db, ctx.pricing, parsed.data.items);
    return NextResponse.json({ items }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    return errorResponse(err, "Could not load the products");
  }
}
