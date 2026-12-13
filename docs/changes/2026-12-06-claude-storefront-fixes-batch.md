# Market product visibility, platform-address redirect and a batch of storefront fixes

- **Date:** 2026-12-06
- **Agent:** claude
- **Branch:** `fix/storefront-fixes-batch` (merged in #384, 8fa243da)
- **Area:** admin, web, blocks, domain, contracts
- **Type:** fix
- **Supersedes:** none

## Summary
Nine fixes the owner reported, bundled for one push: the market product visibility toggle, text cut-off in the product accordion and Tabs widget, the staging (platform) address staying reachable after a custom domain is primary, right-aligned hero slider buttons on phones, the carousel add-to-cart button, blog post spacing and related posts, the empty reviews section, announcement bar links, and review card styling.

## What changed
- **Market catalog toggle** (`apps/admin/src/components/markets/market-catalog-tab.tsx`): the button hard-coded "currently visible", so it could only hide a product and never showed one again, and it never read the saved state. It is now a Visible/Hidden switch driven by the real state. New read procedure `admin.markets.listProductVisibility` (contract, `listMarketProductVisibility` in `packages/domain/src/markets/service.ts`, handler in `apps/web/src/server/api.ts`, mapped in `isolation.int.test.ts`). A product with no saved row follows the catalog mode.
- **Accordion / Tabs text limit** (`packages/blocks/src/registry.ts`): the product accordion text was capped at 2000 characters and a Tabs panel at 5000; a longer text failed validation and the content disappeared. Both are now 20000. A looser limit needs no block version bump.
- **Platform address redirect** (`packages/domain/src/domains/canonical.ts`, `apps/web/src/middleware.ts`): once a custom domain is primary and live (`active` or `degraded`), requests on `<store>.bcom.si` get a 308 to the primary domain, same path and query. Until then, and for stores with no custom domain, the platform address works as before. A merchant preview/bypass visit is not redirected.
- **Hero slider** (`blocks.css`): on phones the button row is full width whatever the alignment (a right or centre aligned column had shrunk it to its content).
- **Carousel add-to-cart** (`views.tsx`, `blocks.css`, `CardCartButton.tsx`): the carousel now uses the same cart icon as the listing cards; both circles are 36px (were 40px) with a 16px icon.
- **Blog post** (`blocks.css`, `BlogPostSection.tsx`): wider gap between the contents, text and sidebar columns; related posts show the thumbnail and a title cut at two lines, with no date. Featured posts keep their date.
- **Reviews** (`products/[slug]/page.tsx`, `ProductReviewsSection.tsx`, `reviews-shared.tsx`): the section wrappers are `w-full` so the empty state spans the page, with the stars on the left and the button on the right. Review cards use a plain 1px theme border and the theme surface colour (the same as the product highlight cards), no shadow.
- **Announcement bar** (`blocks.css`): with several rotating messages, all were stacked in one grid cell and faded with opacity only, so the invisible last message sat on top and caught every click (every click went to the last message's link). The animation now also toggles `visibility`, so only the visible message is clickable. The arrow after linked text already existed.

## Decisions and trade-offs
- **Redirect, not hide, for the platform address.** Shopify, Squarespace and Wix redirect their default address to the primary domain rather than returning 404. A 404 would break links already shared and lose their search value. The redirect applies only when the primary custom domain is live, so a merchant whose DNS is still pending never loses access. This reverses the earlier "platform address is never redirected" rule in `canonical.ts`; the unit tests were updated to match.
- Review cards take theme tokens instead of new settings, so there is nothing new for the merchant to configure.

## Verification
- Ran: `pnpm --filter @bs/contracts --filter @bs/blocks --filter @bs/domain --filter @bs/admin --filter @bs/web typecheck` pass; lint 0 errors (7 existing warnings); `@bs/blocks` tests 319 pass; `@bs/web` tests 331 pass; `canonical-host.test.ts` 5 pass; `markets-storefront.int.test.ts` 15 pass; `isolation.int.test.ts` 1997 pass (serial).
- Exercised by hand: nothing in a browser. The visual changes (hero buttons, carousel icon and size, blog spacing, reviews layout and card style, announcement click) and the redirect on a real custom domain are NOT verified live.
- Modern Web Guidance: `legacy-scan packages/blocks/src` found no legacy patterns. No new UI primitives were added; the visibility switch reuses `Switch` from `@bs/ui`.

## Docs updated
- [x] `docs/ARCHITECTURE.md`: redirect rule (section 6) and the catalog procedure (section 19)
- [x] ADR not needed
- [x] `DEPLOYMENT.md` not needed
- [x] `progress.md`: nothing in flight for this work

## Follow-ups and open questions
- Run `pnpm gate:quick` and walk the changes at 375 px and desktop before pushing.
- Confirm the platform-address redirect on a real store with a live custom domain after deploy.

## Definition of done
Live redirect verified on two stores after #385 (308 to the primary domain). The other visual changes were not walked in a browser by me. Notion not updated.
