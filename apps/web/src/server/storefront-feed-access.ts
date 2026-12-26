import type { StorefrontAccessResult } from "@bs/domain";

const BLOCKED_MODES = new Set(["coming_soon", "password", "maintenance", "suspended"]);

/**
 * Feeds, sitemap and llms.txt are public listings of a live, indexable store.
 * Refuse whenever storefront access is not allowed (covers suspended, provisioning,
 * closed, coming soon, password and maintenance), or when indexing is turned off.
 */
export function isStorefrontFeedAllowed(
  access: StorefrontAccessResult,
): access is StorefrontAccessResult & { tenantId: string } {
  if (!access.allowed || !access.tenantId) return false;
  if (access.noindex === true) return false;
  if (access.mode && BLOCKED_MODES.has(access.mode)) return false;
  return true;
}

export function feedDeniedResponse(access: StorefrontAccessResult): Response {
  return access.reason === "closed"
    ? new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } })
    : new Response("Not found", { status: 404 });
}
