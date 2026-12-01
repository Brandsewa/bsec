/**
 * Speculation rules for storefront pages (Modern Web Guidance `improve-next-page-load-performance`). Chromium prefetches the
 * product, collection and category page a shopper is about to open, on hover or pointer-down ("moderate"), so the click
 * lands on HTML that is already loaded. Other browsers ignore the script.
 *
 * Only links inside server-rendered block markup (`.bsb`) are speculated: those are plain <a> links that load a new
 * document. Next.js <Link> clicks navigate on the client and would throw a prefetched document away. Prefetch, not
 * prerender: pages carry cart and market state, and a prerendered page would run its scripts before the shopper arrives.
 * Pages that change state (cart, checkout, account, API) are never matched.
 */
const SECTIONS = ["products", "collections", "categories"] as const;

export const STOREFRONT_SPECULATION_RULES = {
  prefetch: [
    {
      tag: "bs-catalog",
      where: {
        and: [
          { or: SECTIONS.flatMap((s) => [{ href_matches: `/${s}/*` }, { href_matches: `/*/${s}/*` }]) },
          { selector_matches: ".bsb a" },
          { not: { href_matches: "/api/*" } },
          // Any URL with a query string (filters, sorts, variants): the backslash makes "?" literal in the URL pattern.
          { not: { href_matches: "/*\\?*" } },
          { not: { selector_matches: "[rel~=nofollow]" } },
        ],
      },
      eagerness: "moderate",
    },
  ],
} as const;

/** The rules as script text; nothing in them comes from a merchant, so no escaping is needed beyond JSON. */
export const storefrontSpeculationRulesJson = (): string => JSON.stringify(STOREFRONT_SPECULATION_RULES);
