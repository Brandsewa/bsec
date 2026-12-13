import { oc } from "@orpc/contract";
import { z } from "zod";

/** Wishlist (ADR-059): per-store switches and what staff can read. Shopper routes are plain handlers in apps/web. */
export const WISHLIST_LIMIT = 200;

export const WishlistSettings = z.object({
  enabled: z.boolean().default(false),
  label: z.enum(["wishlist", "favourites"]).default("wishlist"),
  backInStockAlerts: z.boolean().default(false),
  priceDropAlerts: z.boolean().default(false),
  sharing: z.boolean().default(false),
});
export type WishlistSettings = z.infer<typeof WishlistSettings>;

/** Anything stored that we cannot read means "off". */
export function parseWishlistSettings(raw: unknown): WishlistSettings {
  const parsed = WishlistSettings.safeParse(raw ?? {});
  return parsed.success ? parsed.data : WishlistSettings.parse({});
}

export const WishlistPopularProduct = z.object({
  productId: z.string(),
  title: z.string(),
  slug: z.string(),
  savedNow: z.number().int(),
  savedLast30Days: z.number().int(),
  /** Customers who ever saved it and later bought it, and the share of all who ever saved it. */
  buyers: z.number().int(),
  savers: z.number().int(),
  stock: z.number().int().nullable(),
});
export type WishlistPopularProduct = z.infer<typeof WishlistPopularProduct>;

export const WishlistCustomerView = z.object({
  count: z.number().int(),
  lastSavedAt: z.string().nullable(),
  items: z.array(
    z.object({
      productId: z.string(),
      title: z.string(),
      slug: z.string(),
      variantTitle: z.string().nullable(),
      imageUrl: z.string().nullable(),
      savedAt: z.string(),
      priceAtSave: z.number().nullable(),
      priceNow: z.number().nullable(),
      currency: z.string(),
      stock: z.number().int().nullable(),
      bought: z.boolean(),
    }),
  ),
  history: z.array(z.object({ at: z.string(), action: z.enum(["saved", "removed", "moved_to_cart"]), productId: z.string(), title: z.string() })),
  interests: z.object({
    categories: z.array(z.object({ name: z.string(), count: z.number().int() })),
    brands: z.array(z.object({ name: z.string(), count: z.number().int() })),
    collections: z.array(z.object({ name: z.string(), count: z.number().int() })),
  }),
});
export type WishlistCustomerView = z.infer<typeof WishlistCustomerView>;

export const adminWishlistContract = {
  getSettings: oc.route({ method: "GET", path: "/admin/wishlist/settings" }).output(WishlistSettings),
  updateSettings: oc.route({ method: "PUT", path: "/admin/wishlist/settings" }).input(WishlistSettings).output(WishlistSettings),
  popular: oc
    .route({ method: "GET", path: "/admin/wishlist/popular" })
    .input(z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(25), productId: z.string().uuid().optional() }))
    .output(z.object({ items: z.array(WishlistPopularProduct), total: z.number().int() })),
  customer: oc.route({ method: "GET", path: "/admin/wishlist/customers/{id}" }).input(z.object({ id: z.string().uuid() })).output(WishlistCustomerView),
  customerCounts: oc
    .route({ method: "POST", path: "/admin/wishlist/customer-counts" })
    .input(z.object({ ids: z.array(z.string().uuid()).max(200) }))
    .output(z.record(z.string(), z.number().int())),
};
