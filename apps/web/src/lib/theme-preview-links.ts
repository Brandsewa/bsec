/**
 * Where a storefront address leads inside a theme preview: the theme page that draws it, so a shopper's links can be
 * followed without leaving the preview. Content and policy pages keep their path; anything else has no page to show.
 */
export function previewTarget(pathname: string): { page: string; path?: string } {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/") return { page: "home" };
  if (path === "/collections") return { page: "collections" };
  if (path === "/products/all" || /^\/(collections|categories|brands)(\/|$)/.test(path)) return { page: "collection" };
  if (/^\/products\/[^/]+$/.test(path)) return { page: "product" };
  if (path === "/cart") return { page: "cart" };
  if (path === "/blog" || /^\/blog\/(category|page)\//.test(path)) return { page: "blog" };
  if (/^\/blog\/[^/]+$/.test(path)) return { page: "blog-post" };
  if (/^\/(pages|policies)\/./.test(path)) return { page: "content", path };
  if (path === "/about") return { page: "content", path: "/pages/about" };
  return { page: "none", path };
}
