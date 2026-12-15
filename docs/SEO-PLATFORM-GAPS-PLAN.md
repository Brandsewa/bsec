# SEO platform gaps from the ricwell.com audit (plan)

Source: two independent audits of ricwell.com run on 2026-12-15 (called A and B; B was the fuller crawl: 206 pages, 29 broken internal links). This plan keeps only what the **platform** can fix once for every store. Things only the merchant can fix (wording, facts, certificates, off-site profiles) are in section 5. It extends `docs/SEO-GEO-AEO-PLAN.md` (Phase 1 and 2 are done; this is Phase 3). Status of each item was checked in code on 2026-12-15 unless marked *unconfirmed*.

## 1. Gaps, confirmed in code

| # | Gap | Evidence in code | Slice |
|---|---|---|---|
| G1 | Category and collection pages show "Load more" with no crawlable next-page link below 100 products, so products 13+ are reachable only through `/products/all` or the sitemap. | `apps/web/src/components/catalog/CollectionListingSection.tsx`: `Pagination` renders only when `limit >= 100 || page > 1`. | 1 |
| G2 | Link health scans menus, pages and blog posts only. It does not scan product descriptions, category or collection descriptions, or policy text. Its "did you mean" hint knows Shopify paths only; a WordPress-style link such as `/private-label-tea/` or `/ingredient/cinnamon/` gets the generic hint. There is no one-click redirect and nothing in SEO health. | `packages/domain/src/admin/link-health.ts`, `link-rules.ts`, `legacy-targets.ts`. | 2 |
| G3 | SEO health has no checks for: visible H1, title length, description length, duplicate descriptions, mismatched contact details (schema vs contact page vs policies), a button whose label does not match its target. | `packages/domain/src/admin/seo-health.ts` (the list of checks). | 3 |
| G4 | The platform adds a **visually hidden** H1 when no block supplies one (`apps/web/src/lib/has-h1.ts`). Search engines accept it, but both audits flag it and the merchant is never told. | Plan 4.2 says the editor warning is "not built". | 3 |
| G5 | Block views set `loading="lazy"` or `loading="eager"` without knowing whether the image is above the fold, and most `<img>` tags carry no `width`/`height` although `MediaImageResult` already has both. | `packages/blocks/src/views*.tsx` (many `loading="lazy"` lines); `media-image.ts` returns `width`, `height`. | 4 |
| G6 | Organization and Product schema: no `PostalAddress`, no product `brand` (*unconfirmed: check before building*), breadcrumb on product pages has no category level, blog `BlogPosting.author` is a free text field with no link to a person page. | `packages/domain/src/storefront/seo.ts`; `blog_posts.author_name`. | 5 |
| G7 | Sitemap: no check for URLs it lists that redirect or duplicate another page, or for indexable pages it omits (`/collections` on ricwell). | `packages/domain/src/storefront/seo.ts` sitemap builder. | 5 |
| G8 | Mobile: sticky filter bar and quick-navigation bar can stack (108 px on ricwell); carousel dots and small links are under 24 px. *Unconfirmed in code.* | Theme CSS in `packages/blocks/src/blocks.css`. | 6 |
| G9 | Blog editor has no table block or "answer first" summary field, so AI answers get no tables. | Editor block list. *Unconfirmed.* | 7 |
| G10 | Extras: `llms-full.txt`, markdown negotiation, `/.well-known/ucp`. Audit B notes Google ignores `llms.txt`; low value. | n/a | later |
| G12 | `/collections` and `/categories` used the theme's stock subtitle "Browse everything we sell" as their meta description, so the two pages shared one (found while building slice 3). | `apps/web/src/lib/archive-meta.ts`; `commerce-templates.ts`. | 3 |
| G13 | The generated fallback description for categories, collections and the all-products list ended in the filler "High-quality products and great deals." | `packages/domain/src/storefront/seo.ts`. | 5 |
| G14 | A hero slider far down the page also asked for high fetch priority for its first slide, competing with the real hero. | `packages/blocks/src/views.tsx` (HeroSliderView). | 4 |
| G11 | `Cache-Control: no-store` on public pages. Infra decision (Cloudflare + Next), needs the owner. | `docs/SEO-GEO-AEO-PLAN.md` 4.10 | owner |

## 2. Slices (each is its own small change, in this order)

1. **G1 Crawlable pagination.** Render real `<a href="?page=N">` links on every listing with more than one page, in addition to "Load more" (links hidden only visually when JavaScript is on is not allowed: keep them visible and small). Tests: unit test of the link list; browser check at 375 px and desktop.
2. **G2 Link health v2.** Scan product, category, collection and policy HTML; add WordPress-style trailing-slash and `/ingredient/*` hints; an "Add redirect" action that writes `tenant_redirects` through the existing redirects service (permission and audit log as that service already does); show the count in SEO health.
3. **G3 + G4 SEO health v2.** New checks: pages with only a hidden H1, titles over 60 or under 30 characters, descriptions under 70 or over 160 characters, duplicate descriptions, contact details that differ between Settings, the contact page and policies. Pure functions with unit tests, then wired into `buildSeoHealthChecks`.
4. **G5 Image attributes.** One shared helper decides `loading`/`fetchpriority` (first image of the first block only gets high priority; nothing else above the fold is lazy) and adds `width`/`height` from `MediaImageResult`. Respect the 50 KB product page script budget (no client JS added).
5. **G6 + G7 Schema and sitemap.** Product `brand`, category level in breadcrumbs, `PostalAddress` from store details, a named author with optional page link, sitemap sanity check.
6. **G8 Mobile layout.** After slice 1 to 5, inspect in a browser first; fix only what reproduces.
7. **G9 Blog editor.** Table block and summary field; needs a design decision (ADR-009: schema shape changes bump block versions).

Slices 1, 2, 3 and 4 touch different files and can be built in parallel by separate sessions; 5 follows 3 (shared `seo.ts`).

## 3. Rules that apply

AGENTS.md sections 2 to 4 and 3a: logic in `packages/domain`, tenant-scoped cache tags, audit log on admin mutations (slice 2), Modern Web Guidance lookup before any HTML, CSS or browser JavaScript change, `pending` and `loading` files for new routes, no merchant-controlled code. Each slice needs its own change record in `docs/changes/`.

## 4. How we measure it

- The audit tool (B) is re-run on ricwell.com after each slice ships and its "platform-owned" list is shortened by the items fixed.
- `pnpm seo:audit <url>` is extended where a check is cheap to automate.
- Acceptance per slice is in its change record: the unit tests, the real-database test where data is read, and a browser check at 375 px and desktop.

## 5. Not platform (for the merchant or owner)

Correct phone, email and postal code everywhere; certificate and licence numbers; named authors with credentials; visible homepage headline and buttons; the quote button target; redirects for the 29 old WordPress links (until slice 2 gives a one-click way); title and description rewrites; hero poster image; off-site profiles (LinkedIn, YouTube, Google Business Profile); resolving the name clash with Richwell Teas (Chennai); comparison and pricing tables in blog posts.

## 6. Status after the first build pass (2026-12-15)

| Slice | Result |
|---|---|
| 1 Crawlable pagination (G1) | Built and tested. |
| 2 Link health v2 (G2) | Built: scans product, collection and category descriptions (including links inside rich text), suggests the page an old link meant, one-click 301 redirect in Settings > SEO. Real-database test of the new queries not run. |
| 3 SEO health v2 (G3, G4, G12) | Built: title and description length, duplicate descriptions, pages without an H1 block, several contact emails. Stock archive description no longer used. Phone and postal-code mismatches are not checked (formats vary too much to compare safely). |
| 4 Image attributes (G5, G14) | Built: `width`/`height` on product list cards (the bulk of a store's pictures), collection cards, product showcase cards and multi-card images when the media size is known; only the first slider on a page asks for high priority. Other image views (blog, product page gallery, reviews) not changed yet. |
| 5 Schema and sitemap (G6, G7, G13) | Built: Organization `PostalAddress` from Settings; no more filler in generated descriptions. **Not needed:** product `brand` is already published (audit A was wrong), and the sitemap already lists `/collections` when a store has collections. Category level in product breadcrumbs is built (see below). **Not built:** named author link. |
| 6 Mobile (G8) | Carousel dots: skipped by decision (they already have an enlarged tap area). The stacked Filter and Sort bar was reproduced at 375 px in a browser: the bar covered about 49 px of the footer at the end of every listing page. Fixed with `body:has(.bs-mobile-filterbar)` padding in `globals.css`; the footer now ends above the bar. |
| 7 Blog tables (G9) | Built (owner approved the dependency): `@tiptap/extension-table` 3.35.1 in `@bs/content-admin`, an Insert table button and a row/column toolbar in the blog editor, table tags and cell spans allowed by the blog sanitiser (no style, class or width), table styling in `.bsb-prose`. |
| Breadcrumbs (G6) | Built: the product loader returns the primary category; the visible breadcrumb and the JSON-LD trail are Home, category, product. |
| 10 Extras (G10), caching (G11) | Not started. |
