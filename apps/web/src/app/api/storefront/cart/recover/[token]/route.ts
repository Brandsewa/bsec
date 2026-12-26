import { NextResponse } from "next/server";
import { checkStorefrontRateLimit, restoreRecoveryCart } from "@bs/domain";
import { CART_COOKIE_MAX_AGE, CART_COOKIE_NAME, getCookieValue } from "@/app/api/storefront/cart/route.ts";
import { errorResponse, resolveStore } from "@/server/customer-session.ts";
import { getMarketContext } from "@/server/market.ts";
import { publicUrl } from "@/lib/request-origin.ts";

/** The link in a cart reminder (ADR-074): puts the items back in the visitor's cart and shows it. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const store = await resolveStore(req);
    if (!store) return NextResponse.json({ error: "Store not found" }, { status: 404 });
    await checkStorefrontRateLimit(store.rt._db.db, store.tenantId);

    const market = await getMarketContext(store.tenantId);
    const restored = await restoreRecoveryCart(
      store.rt,
      {
        tenantId: store.tenantId,
        storeStatus: "live",
        actor: { type: "system" },
        roles: ["store_admin"],
        permissions: ["products.read"],
        requestId: crypto.randomUUID(),
        priceRegion: market.region,
        tradeBuyer: Boolean(market.trade),
      },
      {
        token,
        currentCartToken: await getCookieValue(CART_COOKIE_NAME, req),
        discountCode: new URL(req.url).searchParams.get("code") ?? undefined,
        marketId: market.marketId,
      },
    );

    // An old or broken link just opens the cart: there is nothing the shopper could do with an error.
    const res = NextResponse.redirect(publicUrl(req.headers, "/cart"), 303);
    res.headers.set("Cache-Control", "no-store");
    res.headers.set("Referrer-Policy", "no-referrer");
    if (restored) {
      const secure = process.env.NODE_ENV === "production";
      res.cookies.set({ name: CART_COOKIE_NAME, value: restored.cartToken, path: "/", httpOnly: true, secure, sameSite: "lax", maxAge: CART_COOKIE_MAX_AGE });
      res.cookies.set({ name: "bs_cart_count", value: String(restored.itemCount), path: "/", secure, sameSite: "lax", maxAge: CART_COOKIE_MAX_AGE });
    }
    return res;
  } catch (err) {
    return errorResponse(err, "Could not open your cart right now");
  }
}
