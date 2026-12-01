# Modern web platform plan

Status: **phases 1 to 9 built on `feat/modern-web-platform`, not merged** (2026-12-01); see "Build status" at the end. Owner: Claude Code.

Source: [Modern Web Guidance](https://github.com/GoogleChrome/modern-web-guidance) (Chrome, Edge, Firefox and MDN teams), skill version `2026_11_26-0b45137d`, installed for Claude Code as the `modern-web-guidance@googlechrome` plugin. Each finding names the guide id; read it with `npx -y modern-web-guidance@latest retrieve "<id>"` (on Windows, if `npx` fails with a `C:\Program` error, run the cached `modern-web.mjs` with `node`).

How the audit was done:
1. `legacy-scan --json` over `apps/web/src`, `apps/admin/src`, `apps/superadmin/src`, `packages/ui/src`, `packages/blocks/src`, `packages/block-editor/src`, `apps/web/public` (786 files, 52 deterministic rules, about 20% of the guide catalog). Each finding was checked against its `keepWhen`/`dropWhen` rubric.
2. `search` + `retrieve` for 27 feature areas, then reading our code against each guide's rules.
3. A separate pass over the page builder (Puck) blocks and their storefront output: section B.

Nothing here has been run in a browser yet. Every phase below needs its own branch, change record, gate, and a local walkthrough at 375 px and desktop.

## Browser support policy (owner decision 2026-12-01, now in `AGENTS.md` section 3)

The guides assume "Baseline widely available" features need no fallback and newer ones do. Proposed line for `AGENTS.md`:

> **Browser support:** use Baseline widely available features freely. Newer features only with feature detection and a fallback that adds at most about 20 lines and no new dependency. Storefront JavaScript stays within the product page budget (50 KB gz).

## A. Whole-system findings

### A1. High

| # | Finding | Where | Guide | Fix |
|---|---|---|---|---|
| A1.1 | Checkout fields have no `autocomplete` or `name`, so browsers and password managers cannot fill them | `apps/web/src/components/checkout/CheckoutForm.tsx` `TextField` (line ~931) and `PhoneField` (~959), used at ~514-517, ~663-666, ~1025-1049 | `autofill-address-form`, `autofill-payment-form` | Add `autoComplete`/`name` props; use section tokens (`shipping name`, `email`, `tel-national`, `shipping address-line1`, `address-level2`, `address-level1`, `postal-code`, `country`, `organization`); `inputMode="numeric"` on PIN |
| A1.2 | Every storefront overlay is a hand-rolled `div`: `role="dialog"`, own Escape handler, `body.style.overflow = "hidden"`; the mobile menu has no focus containment | `packages/blocks/src/views-mobile-menu-client.tsx`, `apps/web/src/components/catalog/CardCartButton.tsx`, `FacetedFilters.tsx` (filter and sort sheets), `market/MarketSelectorDialog.tsx`, `market/pincode-gate.tsx`, `blocks/GalleryViewer.tsx`, `product/RequestQuoteDialog.tsx`, `marketing/home/HomeNav.tsx` | `dialog`, `navigation-drawer`, `prevent-page-scroll-under-modal-dialog`, `light-dismiss-a-dialog`, `animate-to-from-top-layer` | Native `<dialog>` + `showModal()` (top layer, inert page, Escape, focus return); scroll lock with `overscroll-behavior` CSS from the guide. Removes JS from the product page |
| A1.3 | Ruttl script loaded from a moving URL (`@main`) with no integrity check | `apps/web/src/components/RuttlWidget.tsx:13` | `secure-external-subresources` | Pin to a commit or self-host; add `integrity`, `crossorigin="anonymous"`, `referrerpolicy="no-referrer"` |
| A1.4 | Enter handlers do not check IME composition, so Hindi/Indic transliteration keyboards submit half-typed words | admin `data-grid/bulk-grid.tsx:163`, `product/rich-field-editor.tsx:74`, `product/variant-builder.tsx:62`; block editor `HexInput.tsx:66`, `ThemeSettings.tsx:492`, `ThemeSettings.tsx:677`, `TrustStripField.tsx:62`, `HeaderFooterPanels.tsx:177` | `ime-safe-enter-submit` | `if (e.nativeEvent.isComposing) return;` before acting on Enter |

### A2. Medium

| # | Finding | Where | Guide | Fix |
|---|---|---|---|---|
| A2.1 | No Content-Security-Policy on storefront pages (only media routes) | `apps/web/next.config.ts`, `apps/web/src/app/layout.tsx` inline scripts | `trusted-types`, `security` | CSP with nonces/hashes for the theme, newsletter and consent inline scripts; Trusted Types later. Plan as its own phase |
| A2.2 | No speculation rules; block links are plain `<a>` so each is a full load with no prefetch | `packages/blocks/src` views (13 plain anchors), `apps/web/src/app/layout.tsx` | `improve-next-page-load-performance` | `<script type="speculationrules">` prefetch, `moderate` eagerness, for `/products/*`, `/collections/*`, `/categories/*` |
| A2.3 | Form errors not deferred until interaction; `aria-invalid` not synced | checkout and account forms | `validate-input-after-interaction`, `required-field-feedback`, `accessible-error-announcement` | `:user-invalid` styling + small `aria-invalid` bridge |
| A2.4 | Carousels miss `overscroll-behavior-x: contain` and settle on `scroll` instead of `scrollend` | `packages/blocks/src/blocks.css` `.bsb-hs-track` (~491), `.bsb-psc-track` (~593); `HeroSliderClient.tsx:131`, `ProductShowcaseClient.tsx:139` | `carousel`, `scroll-snap-state-sync` | Add the property; `scrollend` with debounced `scroll` fallback; check marker buttons are at least 24x24 px |
| A2.5 | `100vh`/`min-h-screen` where the mobile toolbar makes it jump; fixed `px` type on the marketing site | `StoreStatusScreens.tsx`, `blocks.css:286`, `blocks.css:1494`, `marketing.css:9`, admin `settings-layout.tsx`, superadmin `Marketing.tsx`, `TemplateEditor.tsx` | `respect-os-text-scale`, `responsive-design` | `dvh`/`svh`; `rem` type; consider `<meta name="text-scale" content="scale">` (we do not set a root font size, so it is safe) |
| A2.6 | Admin scrollbars styled only with `::-webkit-scrollbar` (Firefox gets the default) | `packages/ui/src/styles/base.css:99-116` | `customize-scrollbar-color-and-thickness` | Add `scrollbar-color`; wrap the webkit rules in `@supports not (scrollbar-color: auto)` |
| A2.7 | Store password field lacks `autocomplete="current-password"` | `apps/web/src/components/storefront/StoreStatusScreens.tsx:174` | `autofill-sign-in-form` | Add it |

### A3. Low / tidy-up

| # | Finding | Where | Guide |
|---|---|---|---|
| A3.1 | Copy-then-sort/reverse instead of `toSorted`/`toReversed` (TS target ES2024 allows them) | admin `account/permissions-tab.tsx:140`; web `account/(dashboard)/returns/[id]/page.tsx:95`, `checkout/page.tsx:88`; blocks `media-image.ts:129` | `js` |
| A3.2 | Block editor dropdown and colour picker reposition on every scroll/resize | `packages/block-editor/src/Dropdown.tsx:66`, `ColorPickerSwatch.tsx:131` | `viewport-aware-dropdowns` (anchor positioning; needs fallback) |
| A3.3 | `select-none` used 39 times: check none is on text people copy (order ids, AWB numbers) | all apps | `browser-ui-theming` |
| A3.4 | Tabs block mobile accordion built in JS | `packages/blocks/src/views-tabs-client.tsx` | `accordion` (exclusive `<details name>`) |

Checked and dropped: `structuredClone` in `block-editor/src/section-clipboard.ts:52` (the JSON round trip intentionally matches what is stored in localStorage).

Already right: OTP field (single input, `inputmode="numeric"`, `one-time-code`), LCP image priority (no lazy + high combos), reduced motion, font fallbacks, analytics via `sendBeacon`/`keepalive`, referrer policy header, server-side HTML sanitising, sign-in autocomplete tokens.

Watch, do not build yet: WebMCP (Chromium flag only), scroll-snap events (`scrollsnapchange`), `::scroll-button`/`::scroll-marker`.

## B. Page builder (Puck) blocks

Scope: the 33 block types in `packages/blocks/src/registry.ts`, their views (`views*.tsx`), the shared stylesheet `blocks.css` (2,119 lines), the storefront client islands in `apps/web/src/components/blocks/` and the product page parts the ProductDetail block hands off to (`apps/web/src/components/product/`). The editor (`packages/block-editor`) is covered in section A.

How blocks reach a store: `renderBlockTree` (`render-tree.tsx`) renders validated JSON server-side; interactivity is a handful of small client islands (`HeroSliderClient`, `ProductShowcaseClient`, `BannerClient`, `GalleryClient`, `ContactFormLazy`, the mobile menu, tabs). This is the right shape and the guides agree with it.

### Already right in the blocks

- Server-rendered markup with small client islands; no merchant code (ADR-010).
- LCP claim (`claimLcp` in `views.tsx`): the first image on a page is `eager` + `fetchpriority="high"`, every later one `lazy`. Responsive `srcset`/`sizes` from media derivatives. Matches `optimize-image-priority`.
- `BgVideo` (`views-bg-video-client.tsx`): poster only in HTML, video attached after idle, skipped for Data Saver and reduced motion, `preload="none"`, `playsInline`, `muted`. Matches `lazy-load-video-and-audio`.
- FaqSection uses exclusive `<details name>` with no heading inside `summary`. Matches `accordion`.
- TabsSection has the full tabs pattern (`tablist`, `aria-selected`, `aria-controls`, roving `tabIndex`, labelled panels). Matches `tabs`.
- CouponDrawer uses the Popover API with `popoverTargetAction="hide"`. Matches `dialog` rule 2 (non-modal panel).
- ReviewsMarquee pauses on hover, focus and an open card, and stops for reduced motion.
- ContactForm: `autocomplete` tokens, `type="email"`/`tel`, labels, honeypot.
- YouTube through `youtube-nocookie.com`; external links get `rel="noopener noreferrer"`; prices through `Intl.NumberFormat`; rich text sanitised server-side.

### B1. High

| # | Block | Finding | Guide | Fix |
|---|---|---|---|---|
| B1.1 | CollectionGrid, CollectionListing/Products, MultiCard, ProductShowcase, CollectionShowcase, BlogShowcase/Listing, section heads | Card grids switch columns on the **viewport** (`@media`, 97 rules; `.bsb-grid` at `blocks.css:67/84`, `.bsb-ccards` 198-199, `.bsb-section-head` 186). The builder lets merchants drop these into Section/Container columns, so a 4-column grid in a half-width column on desktop renders 4 squeezed columns. `blocks.css` has no `container-type` or `@container` at all | `size-aware-styling`, `css-layout`, `responsive-design` | Make block roots `container-type: inline-size` and move intrinsic layout (card columns, section-head stacking) to `@container`. Keep the merchant's explicit per-device settings on media queries (they are a device choice, not a space choice). Container queries are Baseline widely available |
| B1.2 | Video | External embeds: `<iframe>` has no `title` (screen readers announce an unnamed frame); the full YouTube/Vimeo player loads for every embed; responsive variants mount up to three players and hide two with CSS; `autoplayLoop` ignores reduced motion and Data Saver (unlike `BgVideo`) | `lazy-load-video-and-audio`, `accessibility` | Add `title`; render a poster + play button facade and mount the iframe on click; render one variant via `<picture>`-style media choice or mount on match; reuse `BgVideo`'s reduced-motion/Data Saver gate for autoplay (`views.tsx` ~742-830) |
| B1.3 | SiteHeader | Mobile menu is a `div role="dialog"` with body scroll lock and no focus containment (A1.2). Desktop dropdown and mega menus open only on `:hover`/`:focus-within` (`blocks.css:249-270`): the top link is both link and trigger, no `aria-expanded`, Escape does not close, and touch users cannot open a menu whose parent is a link | `navigation-drawer`, `navbar`, `menu`, `interest-triggered-action-previews` | Mobile menu as `<dialog>` drawer per `navigation-drawer`. Desktop: a separate disclosure `<button aria-expanded>` (or `popover` + `interestfor` with fallback) next to the parent link; Escape closes |

### B2. Medium

| # | Block | Finding | Guide | Fix |
|---|---|---|---|---|
| B2.1 | Newsletter (footer, `newsletter-form.tsx:25`) | No `autocomplete="email"`; the placeholder is the only visible label | `forms`, `autofill-sign-up-form` | Add `autocomplete="email"`; visible or visually-hidden `<label>` |
| B2.2 | ProductCoupons (`product/CouponCopy.tsx`) | Swapping `aria-label` to "Copied" is not reliably announced; shows success even when clipboard write is refused (the promise is not awaited); repeat clicks stack timers | `copy-button` | Await `writeText`, show failure too; a separate live-region bubble outside the button; clear the previous timer |
| B2.3 | HeroSlider, ProductShowcase | A2.4 (overscroll, `scrollend`). Autoplay has no visible pause control: it pauses on hover/focus and stops after a touch, which does not satisfy WCAG 2.2.2 for keyboard-less touch users before they interact. Dot buttons are about 10x3 px with a 16x26 px hit area (`blocks.css:562-564`), relying on the spacing exception | `carousel`, `accessibility` | Add a pause/play `<button>` when autoplay is on; enlarge the dot hit area to 24x24 px |
| B2.4 | SiteHeader announcement bar | Rotating messages (`bsb-ann-*` keyframes, `blocks.css:374-383`) have no pause control (reduced motion is handled) | `accessibility` | Pause on hover/focus plus a pause button, or rotate only on interaction |
| B2.5 | ProductDetail (`product/VariantSelector.tsx:138`, `VariantCards.tsx:81`), review form stars (`ProductReviewsSection.tsx:222`) | Single-choice pickers built as `aria-pressed` toggle buttons; screen readers hear N independent toggles, not one choice | `forms`, `custom-select-picker-layouts` | Native `<input type="radio">` group in a `<fieldset>` with `<legend>`, styled as cards/swatches |
| B2.6 | Heading, Text, every block title | No `text-wrap: balance` on headings or `text-wrap: pretty` on body copy (0 uses in `blocks.css`) | `improve-text-layout-and-legibility` | Add to `.bsb-heading` and `.bsb-text`/prose; Baseline, no fallback needed |
| B2.7 | Long builder pages | Below-the-fold sections render up front; no `content-visibility` | `defer-rendering-heavy-content` | `content-visibility: auto` + `contain-intrinsic-size: auto <guess>` on non-first sections; measure INP/LCP before and after, skip if no gain |

### B3. Low

| # | Block | Finding | Guide |
|---|---|---|---|
| B3.1 | TabsSection mobile accordion | Built in JS (`views-tabs-client.tsx`) | `accordion` (A3.4) |
| B3.2 | CollectionShowcase (`views-collection-showcase.tsx:55`), MultiCard (`views-multi-card.tsx:114-122`), brand logo (`brand-logo.tsx:24-26`) | `<img>` without `width`/`height`; check each sits in an `aspect-ratio` box, otherwise layout shift | `optimize-image-priority`, `performance` |
| B3.3 | Gallery viewer | Hand-rolled overlay with body scroll lock | `dialog` (A1.2) |
| B3.4 | ContactForm | Errors not deferred to interaction | `validate-input-after-interaction` (A2.3) |
| B3.5 | `blocks.css` | 97 `!important`, physical margins (80) over logical ones; not a defect for current markets, worth tidying when touching a rule | `css` |

Not checked in this pass: the marketing-site blocks (`views-marketing.tsx`, `marketing.css`; A2.5 covers its fixed `px` type and `100vh`), the cart page and collection filters beyond A1.2, and anything that needs a browser (contrast of text over banner images, real CLS numbers). A browser walk with Lighthouse and axe on a demo store would close those.

## Suggested phases

1. **Quick fixes** (one branch, small): A1.1, A1.3, A1.4, A2.6, A2.7, A3.1, the `dvh` swaps from A2.5.
2. **Native dialogs**: A1.2 (all overlays), with e2e selector updates.
3. **Forms feedback**: A2.3 on checkout and account forms.
4. **Navigation speed**: A2.2 speculation rules (measure before/after).
5. **CSP**: A2.1, its own plan.
6. **Block quick fixes**: B2.1, B2.2, B2.6, B1.2 `title` + autoplay gate, B3.2.
7. **Container queries for blocks**: B1.1 (touches most block CSS; check every block in the editor at each preview width and inside a half-width column).
8. **Header navigation**: B1.3 with A1.2's mobile menu, B2.4.
9. **Pickers and sliders**: B2.3, B2.5, B1.2 facade, B2.7 (measure first).

## Acceptance criteria (per phase)

- The guide's rules for the finding are met (check against `retrieve` output, not memory).
- Gate passes (`AGENTS.md` section 4); product page stays within its JS budget.
- Walked locally at 375 px and desktop, keyboard only and with a screen reader for overlay and form work.
- Change record in `docs/changes/` names the findings closed (by id from this plan).

## Build status (2026-12-01, branch `feat/modern-web-platform`, committed locally, not pushed)

| Finding | Status | Where |
|---|---|---|
| A1.1 checkout autofill | done, test | `CheckoutForm.tsx` (sectioned tokens, pincode number pad) |
| A1.2 native dialogs | done; the phone menu is now the guide's swipeable drawer (full-page dim, swipe, tap outside, Close, Escape) | `ModalDialog` (`@bs/blocks/native-dialog`); 10 overlays converted. Kept: Stripe pay panel (Stripe's 3-D Secure overlay renders outside it and would be inert), pincode gate (server-only, no JS by design), account menu (a menu, not a dialog) |
| A1.3 Ruttl SRI | done | pinned commit + sha384 in `RuttlWidget.tsx` |
| A1.4 IME-safe Enter | done | 8 handlers |
| A2.1 CSP | done: enforced, nonce-based strict policy (ADR-052); Trusted Types report-only | `apps/web/src/lib/csp.ts`, `src/middleware.ts`; checked in a production build |
| A2.2 speculation rules | done, test | `apps/web/src/lib/speculation-rules.ts` (prefetch, moderate, block links only) |
| A2.3 deferred form errors | done for checkout, registration, contact form | `useUserInvalidAria` |
| A2.4 carousel overscroll / scrollend | no change needed | both tracks already contain overscroll; per-frame scroll sync is kept on purpose |
| A2.5 viewport units | done | svh/dvh; marketing px type and the text-scale meta not done |
| A2.6 scrollbars | done | `packages/ui/src/styles/base.css` |
| A2.7 store password autocomplete | done | |
| A3.1 toSorted / toReversed | done | |
| A3.2 anchor positioning in the editor | not done | needs a fallback; low value |
| A3.3 select-none review | not done | |
| A3.4 tabs accordion as details | not done | |
| B1.1 container queries | done, test | `blocks.css`; needs a browser check in a row layout |
| B1.2 video | done | iframe title, click-to-load facade, autoplay only without reduced motion / Data Saver |
| B1.3 header dropdowns | done, test | disclosure button; mobile menu in A1.2 |
| B2.1 newsletter | done, test | |
| B2.2 coupon copy | done, test | |
| B2.3 slider pause / dots | done | pause/play button, 24px dot targets |
| B2.4 announcement pause | done | hover/focus pause |
| B2.5 radio pickers | done | variant pills and cards, quick buy, review stars |
| B2.6 text-wrap | done | |
| B2.7 content-visibility | deferred | measure first |
| B3.2 image dimensions | no change needed | all in aspect-ratio or fixed-height boxes |
| B3.4 contact form errors | done | |
