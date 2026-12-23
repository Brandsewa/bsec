import "server-only";
import { priceCartForTrade, type Runtime, type StorefrontCart } from "@bs/domain";
import type { MarketContext } from "./market.ts";

/** The cart as this shopper sees it: a trade buyer's own prices, everyone else's untouched (ADR-062). */
export async function forShopper(rt: Runtime, tenantId: string, marketCtx: MarketContext, cart: StorefrontCart) {
  if (!marketCtx.trade) return { cart, problems: {} as Record<string, string>, schemes: {} as Record<string, string>, digitalItemIds: [] as string[], minOrderValue: 0 };
  return priceCartForTrade(rt, tenantId, marketCtx.trade, cart);
}
