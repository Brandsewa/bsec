/**
 * How an AI app tells several stores apart. Every store is reached at the same address, so the app's own list can only show
 * the name the server reports or the name the merchant typed. We report a per-store name and suggest the same one in the setup
 * steps. The store itself is always decided by the sign-in, never by this name (ADR-050).
 */

/** A short name safe for config keys and command lines: letters, digits and hyphens, from the store's slug. */
export function mcpServerName(slug: string): string {
  const base = slug.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return `${base || "store"}-store`;
}

/** A readable label: the store name and, when known, its domain. */
export function mcpServerTitle(storeName: string, domain: string | null): string {
  return domain ? `${storeName} (${domain})` : storeName;
}
