/**
 * Does a storefront address point at nothing? (docs/AGENT-READINESS-PLAN.md B0.)
 *
 * With Cache Components a page's `notFound()` runs after the response has started, so it answers 200. The middleware asks
 * this first, through the status evaluate route, and answers a real 404. Each rule must be no stricter than its page: a
 * wrong "missing" would take a live page down, so anything unknown counts as present and the page decides.
 *
 * Lookups are unscoped (the base market): a row hidden only in another market still counts as present.
 */
import { and, eq, inArray, isNull, notInArray } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { isFeatureEnabled } from "../features.ts";
import { THEME_SYSTEM_PAGE_TYPES } from "../themes/system-pages.ts";
import type { PolicyHandle } from "../policies/starters.ts";
import { isBlogPathMissing } from "../blog/queries.ts";
import { DIRECT_PRODUCT_STATUSES } from "./product-status.ts";

const POLICY_HANDLES: readonly PolicyHandle[] = ["privacy", "terms", "refund", "shipping", "legal_notice"];

/** Policy addresses that answer "not found" for this store: unpublished ones, while the policies feature is on (ADR-011). */
export async function getUnpublishedPolicyPaths(rt: Runtime, tenantId: string): Promise<string[]> {
  const db = rt._db.db;
  if (!(await isFeatureEnabled(db, tenantId, "settings.policies"))) return [];
  const published = await withTenant(db, tenantId, (tx) =>
    tx
      .select({ handle: schema.storePolicies.handle, versionId: schema.storePolicies.publishedVersionId })
      .from(schema.storePolicies)
      .where(eq(schema.storePolicies.tenantId, tenantId)),
  );
  const live = new Set(published.filter((p) => p.versionId).map((p) => p.handle));
  return POLICY_HANDLES.filter((h) => !live.has(h)).map((h) => `/policies/${h}`);
}

/** `path` is the address without the market prefix or query string, for example `/products/green-tea`. */
export async function isStorefrontPathMissing(rt: Runtime, tenantId: string, path: string): Promise<boolean> {
  let parts: string[];
  try {
    parts = path.split("/").filter(Boolean).map((p) => decodeURIComponent(p));
  } catch {
    return false;
  }
  const [area, slug] = parts;
  if (area === "blog") return isBlogPathMissing(rt, tenantId, parts);
  if (!area || !slug) return false;
  const db = rt._db.db;

  if (area === "policies" && parts.length === 2) {
    if (!(POLICY_HANDLES as readonly string[]).includes(slug)) return true;
    return (await getUnpublishedPolicyPaths(rt, tenantId)).includes(`/policies/${slug}`);
  }

  if (area === "pages") {
    // The page route resolves the last segment and redirects a wrong parent chain to the right one.
    const target = (parts[parts.length - 1] ?? slug).toLowerCase().trim();
    const [row] = await withTenant(db, tenantId, (tx) =>
      tx
        .select({ type: schema.pages.type, versionId: schema.pages.publishedVersionId })
        .from(schema.pages)
        .where(
          and(
            eq(schema.pages.tenantId, tenantId),
            eq(schema.pages.slug, target),
            eq(schema.pages.status, "published"),
            notInArray(schema.pages.type, [...THEME_SYSTEM_PAGE_TYPES]),
          ),
        )
        .limit(1),
    );
    return !row || !row.versionId || row.type === "home";
  }

  if (parts.length !== 2) return false;
  if (area !== "products" && area !== "categories" && area !== "collections") return false;
  // `/products/all` is the built-in listing, not a product.
  if (area === "products" && slug === "all") return false;
  if (!(await isFeatureEnabled(db, tenantId, "catalog"))) return true;

  const rows = await withTenant(db, tenantId, (tx) => {
    if (area === "products") {
      return tx
        .select({ id: schema.products.id })
        .from(schema.products)
        .where(
          and(
            eq(schema.products.tenantId, tenantId),
            eq(schema.products.slug, slug),
            inArray(schema.products.status, [...DIRECT_PRODUCT_STATUSES]),
            isNull(schema.products.deletedAt),
          ),
        )
        .limit(1);
    }
    if (area === "categories") {
      return tx
        .select({ id: schema.categories.id })
        .from(schema.categories)
        .where(and(eq(schema.categories.tenantId, tenantId), eq(schema.categories.slug, slug)))
        .limit(1);
    }
    return tx
      .select({ id: schema.collections.id })
      .from(schema.collections)
      .where(and(eq(schema.collections.tenantId, tenantId), eq(schema.collections.slug, slug), eq(schema.collections.published, true)))
      .limit(1);
  });
  return rows.length === 0;
}

/**
 * Drops links to the given addresses from a theme document or its render data: any list entry whose `href` or `url` is one
 * of them. Used so a footer or menu never offers a policy the store has not published.
 */
export function withoutLinksTo<T>(value: T, paths: readonly string[]): T {
  if (paths.length === 0) return value;
  const dead = new Set(paths);
  const isDead = (item: unknown): boolean => {
    if (!item || typeof item !== "object") return false;
    const { href, url } = item as { href?: unknown; url?: unknown };
    const link = typeof href === "string" ? href : typeof url === "string" ? url : "";
    return dead.has((link.split(/[?#]/)[0] ?? "").replace(/\/$/, ""));
  };
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.filter((item) => !isDead(item)).map(walk);
    if (node && typeof node === "object" && Object.getPrototypeOf(node) === Object.prototype) {
      return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, walk(v)]));
    }
    return node;
  };
  return walk(value) as T;
}
