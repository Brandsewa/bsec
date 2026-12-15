# SEO platform gaps from the ricwell audit (slices 1 to 7)

- **Date:** 2026-12-15
- **Agent:** claude
- **Branch:** `feat/seo-platform-gaps`  (not merged yet)
- **Area:** web, domain, blocks, contracts, admin, docs
- **Type:** feature
- **Supersedes:** none

## Summary
Two independent audits of ricwell.com found problems that belong to the platform, not the merchant. `docs/SEO-PLATFORM-GAPS-PLAN.md` lists them (G1 to G14) and its section 6 gives the status of each slice. This change builds slices 1 to 5 and 7, the category level in product breadcrumbs, and the mobile Filter and Sort bar fix. The carousel dots were skipped by decision.

## Release note
- Product lists show page numbers under "Load more" from the first page on, so search engines can find every product in a category.
- Settings > SEO now checks search titles and descriptions (length, duplicates), pages without a main heading, and several contact emails on your pages.
- "Links that lead nowhere" now also reads product, collection and category descriptions, suggests the page an old link probably meant, and can save a redirect in one click.
- Your Collections and Categories pages no longer share the same search description, and generated descriptions no longer end in filler text.
- Your store address now appears in the information search engines read about your business.
- Blog posts can contain tables: an Insert table button in the blog editor, and tables show on the storefront with borders and a caption.
- Product pages show Home, category, product in the breadcrumb (and in what search engines read).
- On phones, the end of a product list is no longer hidden behind the Filter and Sort bar.
- Pictures in product lists, collection cards, product showcases and multi-card blocks reserve their space while loading, and only the first slider on a page is loaded with high priority.

## What changed
- `apps/web/src/components/catalog/CollectionListingSection.tsx`: numbered links always rendered when there is more than one page; default page size left out of the link.
- `packages/domain/src/admin/link-rules.ts`, `link-health.ts`, `packages/contracts/src/admin.ts`: `suggestTarget`, `from` and `suggestion` on broken links, new link sources (`product`, `collection`, `category`), links found inside HTML strings. `apps/admin/src/routes/_store/settings/seo.tsx`: one-click redirect (uses the existing `admin.redirects.create`, which writes its own audit row).
- `packages/domain/src/admin/seo-meta-rules.ts` (new), `seo-health.ts`: five new checks; `getSeoHealth` reads the merchant's SEO title and description fields, page documents and the support email.
- `apps/web/src/lib/archive-meta.ts`: the theme's stock subtitle is no longer used as the description.
- `packages/blocks/src/media-image.ts`, `views.tsx`, `views-multi-card.tsx`: `width`/`height` from the stored media size; slider asks for high priority only when it is the page's first large picture (`claimLcp`).
- `packages/domain/src/storefront/seo.ts`, `apps/web/src/app/page.tsx`: Organization `PostalAddress`; filler removed from generated category and collection descriptions.
- Tests: `catalog-listing`, `archive-meta`, `link-health`, `seo-meta-rules` (new), `storefront-seo-phase2`, `layout-blocks`.
- Blog tables: `packages/content-admin/src/blog/BlogEditor.tsx` (Table, TableRow, TableHeader, TableCell, toolbar), `packages/blocks/src/sanitize.ts` (table tags, spans clamped to 1 to 10), `blocks.css` (`.bsb-prose` table rules).
- Breadcrumb: `StorefrontProductDetail.category` in `packages/domain/src/storefront/catalog.ts`; `apps/web/src/app/products/[slug]/page.tsx`; `ProductDetailSection.tsx`.
- Product list card pictures: `apps/web/src/components/catalog/ProductCard.tsx`.
- Mobile: `FacetedFilters.tsx` (class `bs-mobile-filterbar`), `globals.css`.
- No migration, no env var. **New dependency:** `@tiptap/extension-table` 3.35.1 (pinned, same version as the other Tiptap packages; lockfile +14 lines). Needed because the editor had no table support; approved by the owner.

## Decisions and trade-offs
- Only what the merchant typed is judged for title and description length; the storefront's generated fallbacks are not the merchant's to fix.
- Email mismatch only (phone and postal-code formats vary too much to compare safely); it warns and says "if one is old", because stores can have `info@` and `support@` on purpose.
- Width and height are written only when both are stored; CSS still sets the drawn size, so layouts do not change.
- The one-click redirect is a 301 from the address without trailing slash or query, to the suggested page. It is only offered when a suggestion exists.
- Not built: named author link; carousel dots (skipped by decision). Product pages cached before this deploy have no category in their data and show the old two-level trail until the cache refreshes.

## Verification
- Ran: `pnpm docs:check` ok; `pnpm --filter @bs/domain typecheck`, `@bs/web typecheck`, `@bs/admin typecheck`, `@bs/blocks` tsc, all pass. `pnpm --filter ... lint` for domain, blocks, web, admin, contracts: 0 errors (7 existing warnings in files not touched). `@bs/domain test:fast` 915 pass. `@bs/blocks` vitest 334 pass. `@bs/web` vitest 334 pass, 3 fail: `perf-budget-bundle.int.test.ts` needs a production build (`.next`), not run here.
- Real database (`pnpm test:heavy:local`, whole domain suite ran): 3910 pass, 1 fail: `preorders.int.test.ts` "enforces preorder hold" (shipping was allowed before the promised date). Not touched by this change; probably depends on today's date, not checked against `main`.
- Browser (local dev stack: web on 3000, admin on 5180, demo store, desktop and 375 px): `/products/all` shows page links 2 and 3 under "Load more" (`?page=2`, no limit parameter); Settings > SEO shows the five new checks and, for broken links, "Redirect /demo-about-us to /pages/demo-about-us", which saved a redirect; the blog editor shows Insert table, a row and column toolbar, saves a table that the server keeps as plain structure (no style or colgroup); a table injected into a blog page renders with borders, header, caption and wrapping (a first version broke words mid-word and was fixed); a product page shows Home / Apparel / Rock Salt in the page and in the schema; at 375 px the Filter and Sort bar hid about 49 px of the footer (reproduced), fixed and re-measured (footer ends 7 px above the bar).
- Real database: `storefront-product-category.int.test.ts` 2 pass (run directly against the test database).
- NOT verified: Settings > SEO check wording on a store with real titles, picture size attributes on real uploads (Settings > SEO, category page under "Load more", collection cards); a real-database test written for the new link-health queries (the browser check exercised them on the demo store); `pnpm build`; admin tests; the effect on ricwell.com (needs deploy and a re-audit).
- Modern Web Guidance: guide lookup could not be run (`npx` fails on this machine with the `C:\Program` path error); `legacy-scan` not run. The change reuses the existing `Pagination` and `Button` components and adds no new CSS or browser JavaScript.

## Docs updated
- [ ] `docs/ARCHITECTURE.md`: not updated (no structure change; link health sources and SEO health checks could be mentioned)
- [x] `docs/SEO-PLATFORM-GAPS-PLAN.md` (status section 6)
- [ ] ADR: not needed
- [ ] `DEPLOYMENT.md`: not needed
- [x] `progress.md` (in-flight line)

## Follow-ups and open questions
- Notion (Change Log row, Feature, Work Item) not updated in this session.
- Run the audit tool again on ricwell after deploy and check the platform-owned list.
- Pictures in the blog, product page gallery and reviews still have no stored size attributes.
- Named author link on blog posts is not built.
- Product pages cached before the deploy have no category in their data; the new breadcrumb shows after the cache refreshes (edit or wait).
- The browser check used the seeded demo store, which has placeholder pictures only, so the picture size attributes are covered by unit tests, not seen live.

## Definition of done
Not complete: `pnpm build` and Notion are outstanding.
