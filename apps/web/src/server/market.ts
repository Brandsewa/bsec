import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { getB2bBuyer, pickMarket, type StorefrontMarket } from "@bs/domain";
import { currentCustomer, resolveStore } from "./customer-session.ts";
import { defaultLocaleForCurrency } from "@bs/contracts/money";
import { getCachedStorefrontMarkets } from "./cached-storefront.ts";
import { MARKET_COOKIE, MARKET_PREFIX_HEADER } from "../lib/market-constants.ts";
import { getRegionContext, type RegionContext } from "./region.ts";

export interface MarketContext {
  /** Every market a shopper can pick (base + active). Empty for a store that has no markets yet. */
  markets: StorefrontMarket[];
  /** The market this request is priced in; null for a store without markets. */
  market: StorefrontMarket | null;
  /** A better-fitting market for the visitor's country, offered as a banner and never applied silently. */
  suggestion: StorefrontMarket | null;
  /** Passed to cached loaders and the cart. null = the base market / no markets (nothing to scope). */
  marketId: string | null;
  currency: string;
  locale: string;
  /** Where address and phone fields start: the visitor's country when the market sells there, else its first one. */
  country?: string | undefined;
  /** "/us" for a prefixed market, "" otherwise: prepend to internal storefront links. */
  prefix: string;
  /** State Pricing app (ADR-044): the state this request is priced for, or null. Only ever set in the base market. */
  region: string | null;
  /** The signed-in trade buyer (ADR-062), base market only. Their cart becomes a purchase order, not a checkout. */
  trade: Awaited<ReturnType<typeof getB2bBuyer>>;
  /** Argument for the cached loaders: market id, "@XX" for a state, "#<id>" for a trade price list; none share a cache entry. */
  scope: string | null;
  /** The app's state of play (active, mode, pincode popup needed). */
  regionState: RegionContext;
}

/** Visitor country from Cloudflare, trusted only when the request really came through Cloudflare (cf-ray is present). */
function visitorCountry(h: Headers): string | null {
  const c = h.get("cf-ipcountry");
  return c && h.get("cf-ray") && /^[A-Za-z]{2}$/.test(c) && c.toUpperCase() !== "XX" ? c.toUpperCase() : null;
}

/** Null for guests and ordinary shoppers. A failure shows retail prices rather than breaking the page. */
async function tradeBuyer(tenantId: string) {
  try {
    const store = await resolveStore();
    if (!store || store.tenantId !== tenantId) return null;
    const customer = await currentCustomer(store);
    return customer ? await getB2bBuyer(store.rt, tenantId, customer.id) : null;
  } catch {
    return null;
  }
}

/** Which market this request is in (plan section 5): URL prefix, then the shopper's saved choice, then the base market. */
export const getMarketContext = cache(async (tenantId: string, fallbackCurrency = "INR"): Promise<MarketContext> => {
  const markets = await getCachedStorefrontMarkets(tenantId).catch(() => [] as StorefrontMarket[]);
  const h = await headers();
  const jar = await cookies();
  const regionState = await getRegionContext(tenantId);
  const trade = await tradeBuyer(tenantId);
  const picked = pickMarket(markets, {
    pathPrefix: h.get(MARKET_PREFIX_HEADER),
    cookieHandle: jar.get(MARKET_COOKIE)?.value ?? null,
    country: visitorCountry(h),
  });
  if (!picked) {
    const region = trade ? null : regionState.region;
    const scope = trade?.company.priceListId ? `#${trade.company.priceListId}` : region ? `@${region}` : null;
    return { markets, market: null, suggestion: null, marketId: null, currency: fallbackCurrency, locale: defaultLocaleForCurrency(fallbackCurrency), prefix: "", region, trade, scope, regionState };
  }
  const m = picked.market;
  const visitor = visitorCountry(h);
  const country = visitor && m.countries.includes(visitor) ? visitor : m.countries[0];
  const marketId = markets.length > 1 ? m.id : null;
  // A state price replaces the price in the base market only; another market keeps its own currency and prices.
  // Trade prices likewise belong to the base market, and take the place of state prices.
  const buyer = m.isBase ? trade : null;
  const region = m.isBase && !buyer ? regionState.region : null;
  const list = buyer?.company.priceListId;
  return {
    markets,
    market: m,
    suggestion: picked.suggestion,
    // A store with a single market has nothing to scope: reads stay exactly as before markets existed.
    marketId,
    currency: m.currency,
    locale: m.locale ?? defaultLocaleForCurrency(m.currency),
    country,
    prefix: m.pathPrefix ?? "",
    region,
    trade: buyer,
    scope: list ? `${marketId ?? ""}#${list}` : region ? `${marketId ?? ""}@${region}` : marketId,
    regionState,
  };
});
