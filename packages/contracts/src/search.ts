/**
 * Record search for the two dashboards (docs/ADMIN-SEARCH-*-PLAN.md). Two separate contracts: a store searches its own
 * records, the platform searches stores and platform records. POST keeps emails and phones out of URLs and access logs.
 */
import { oc } from "@orpc/contract";
import { z } from "zod";

/** Primary types are searched first so common results are not delayed by the rest. */
export const ADMIN_SEARCH_PRIMARY = ["order", "customer", "product", "return", "quote", "abandoned_checkout", "discount", "collection", "category"] as const;
export const ADMIN_SEARCH_SECONDARY = ["brand", "location", "review", "segment", "lead", "form_submission", "page", "post", "menu", "media", "redirect", "expense", "member"] as const;
export const AdminSearchType = z.enum([...ADMIN_SEARCH_PRIMARY, ...ADMIN_SEARCH_SECONDARY]);
export type AdminSearchType = z.infer<typeof AdminSearchType>;

export const PLATFORM_SEARCH_TYPES = ["tenant", "domain", "invoice", "support_session", "signup", "theme", "promotion", "staff"] as const;
export const PlatformSearchType = z.enum(PLATFORM_SEARCH_TYPES);
export type PlatformSearchType = z.infer<typeof PlatformSearchType>;

const q = z.string().trim().min(2).max(100);
const limit = z.number().int().min(1).max(10).default(5);
const money = z.object({ amount: z.number().int(), currency: z.string() }).nullable();

const AdminSearchHit = z.object({
  /** A menu's handle; every other type's row id. */
  id: z.string(),
  title: z.string(),
  subtitle: z.string().nullable(),
  status: z.string().nullable(),
  money,
  exact: z.boolean(),
});
export type AdminSearchHit = z.infer<typeof AdminSearchHit>;

export const AdminSearchResult = z.object({
  groups: z.array(z.object({ type: AdminSearchType, hasMore: z.boolean(), items: z.array(AdminSearchHit) })),
});
export type AdminSearchResult = z.infer<typeof AdminSearchResult>;

export const adminSearchContract = {
  global: oc
    .route({ method: "POST", path: "/admin/search" })
    .input(z.object({ q, types: z.array(AdminSearchType).min(1).max(AdminSearchType.options.length), limit }))
    .output(AdminSearchResult),
};

const PlatformSearchHit = z.object({
  /** A theme's code; every other type's row id. */
  id: z.string(),
  tenantId: z.string().nullable(),
  title: z.string(),
  subtitle: z.string().nullable(),
  status: z.string().nullable(),
  money,
  /** A store's storefront address, for "Open storefront". */
  primaryHostname: z.string().nullable(),
  exact: z.boolean(),
});
export type PlatformSearchHit = z.infer<typeof PlatformSearchHit>;

export const PlatformSearchResult = z.object({
  groups: z.array(z.object({ type: PlatformSearchType, hasMore: z.boolean(), items: z.array(PlatformSearchHit) })),
});
export type PlatformSearchResult = z.infer<typeof PlatformSearchResult>;

export const platformSearchContract = {
  global: oc
    .route({ method: "POST", path: "/platform/search" })
    .input(z.object({ q, types: z.array(PlatformSearchType).min(1).max(PLATFORM_SEARCH_TYPES.length), limit }))
    .output(PlatformSearchResult),
};
