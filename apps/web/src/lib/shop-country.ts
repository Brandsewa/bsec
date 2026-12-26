"use client";

import { useMarket } from "@/components/market/MarketProvider.tsx";

/** The country phone and address fields start in: from the market's own countries. A store without markets is in India. */
export function useShopCountry(): string {
  return useMarket().country ?? "IN";
}
