import { headers } from "next/headers";
import type { WishlistSettings } from "@bs/contracts/wishlist";
import { evaluateStorefrontAccess } from "@bs/domain";
import { server } from "@/server/runtime.ts";
import { getCachedWishlistSettings } from "@/server/cached-storefront.ts";

export const wishlistTitle = (s: WishlistSettings) => (s.label === "favourites" ? "Favourites" : "Wishlist");

/** The store and its wishlist switches for a page render; null when the feature is off. */
export async function wishlistPageContext(): Promise<{ tenantId: string; settings: WishlistSettings } | null> {
  const h = await headers();
  const { rt } = server();
  const access = await evaluateStorefrontAccess(rt, h.get("x-forwarded-host") ?? h.get("host") ?? "localhost", { headers: h });
  if (!access.tenantId) return null;
  const settings = await getCachedWishlistSettings(access.tenantId);
  return settings.enabled ? { tenantId: access.tenantId, settings } : null;
}
