import { NextResponse } from "next/server";
import { z } from "zod";
import { checkStorefrontRateLimit, getWishlistSettings, type CustomerRecord, type WishlistPricing } from "@bs/domain";
import { WISHLIST_LIMIT, type WishlistSettings } from "@bs/contracts/wishlist";
import { currentCustomer, errorResponse, resolveStore, sameOrigin, type StoreRequest } from "@/server/customer-session.ts";
import { getMarketContext } from "@/server/market.ts";

export const WishlistRefSchema = z.object({ productId: z.string().uuid(), variantId: z.string().uuid().nullish() });
export const WishlistRefsSchema = z.object({ items: z.array(WishlistRefSchema).max(WISHLIST_LIMIT) });

export interface WishlistRequest {
  store: StoreRequest;
  settings: WishlistSettings;
  customer: CustomerRecord | null;
  pricing: WishlistPricing;
}

/** Guard for every wishlist route (ADR-059): same origin, known store, rate limit, and the store has the feature on. */
export async function wishlistRequest(req: Request): Promise<WishlistRequest | NextResponse> {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const store = await resolveStore(req);
  if (!store) return NextResponse.json({ error: "Store not found" }, { status: 404 });
  try {
    await checkStorefrontRateLimit(store.rt._db.db, store.tenantId);
  } catch (err) {
    return errorResponse(err, "Too many requests");
  }
  const settings = await getWishlistSettings(store.rt._db.db, store.tenantId);
  if (!settings.enabled) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const market = await getMarketContext(store.tenantId);
  return {
    store,
    settings,
    customer: await currentCustomer(store),
    pricing: { tenantId: store.tenantId, marketId: market.marketId, priceRegion: market.region, currency: market.currency },
  };
}

export const signInNeeded = () => NextResponse.json({ error: "Please sign in again" }, { status: 401 });
export const invalid = () => NextResponse.json({ error: "Invalid request" }, { status: 400 });
