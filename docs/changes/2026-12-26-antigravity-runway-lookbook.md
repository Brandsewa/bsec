# Runway Lookbook (v2) block

- **Date:** 2026-12-26
- **Agent:** antigravity
- **Branch:** `feat/dec-25-round` (combined pull request, not merged yet); built on `lookbook_slider_animation`
- **Area:** blocks, block-editor, domain, web
- **Type:** feature
- **Supersedes:** the first `Lookbook` block of `2026-12-25-claude-lookbook-app.md`. The owner asked for it to replace the old one, so Claude removed that block, its code and styles when combining the branches; notes below about the two living side by side describe the state before that

## Summary
Adds **`RunwayLookbook`** ("Lookbook runway (v2)"), a full-bleed depth-of-field editorial lookbook carousel inspired by the Runway reference video. Unlike the original `Lookbook` row/spotlight block (which opens a modal drawer), `RunwayLookbook` uses spring-interpolated circular physics, layered flanking depth-of-field blur, grounded floor shadows, click-to-focus choreographed split-pane view, numbered interactive hotspot pins synced two-way with a sliding "In this look" panel, inline option picking, real catalog sum + "Add full look to bag", and a segmented bottom index scrubber with WCAG 2.2.2 play/pause controls.

## Release note
New Lookbook runway block: showcase styled head-to-toe outfits in a full-screen depth-of-field slider with smooth drag momentum, numbered outfit pins, a slide-out "In this look" shopping panel, inline size picking, and one-click "Add full look to bag." Find it in the theme editor while the Lookbook app is enabled; it reuses your existing looks from Apps > Lookbook.

## What changed
- Merged `feat/lookbook-app` (`9388c801`, cleanly branched from `be4843c5`) into `lookbook_slider_animation` so v2 reuses the existing `lookbooks` table (`kind: "looks"`), `chooser.tsx`, and app gating with zero new migrations.
- `packages/blocks/src/types.ts`: added `"RunwayLookbook"` to `BlockType`, `RunwayLookbookModel`, `RunwayLookbookProduct`, and `renderRunwayLookbook`.
- `packages/blocks/src/registry.ts`: added `RunwayLookbookSchema` (all enumerated ADR-010 safe options: `heading`, `subtitle`, `panelTitle`, `ctaLabel`, `pinHint`, `displayStyle` (`"ring"` | `"queue"`), `background`, `imageBlend`, `showPins`, `autoplay`, `interval`, `depthBlur`, `floorShadow`, `heightMode`, `showPrices`) and `RunwayLookbookBlock`.
- `packages/blocks/src/views-lookbook.tsx`: added `RunwayLookbookView` with scriptless SSR carousel fallback, editor empty guidance, and storefront client handoff.
- `packages/blocks/src/blocks.css`: added `.bsb-rw-*` styles using compositor-only `transform`/`opacity` transitions, `linear()` spring easing with `cubic-bezier` fallback, universal media queries (`960px`/`639px`), mobile bottom sheet, dark studio preset, and full `prefers-reduced-motion` support.
- `apps/web/src/components/lookbook/RunwayLookbookClient.tsx`: circular shortest-arc spring carousel with pointer drag/flick momentum, keyboard navigation (Left/Right/Enter/Escape), two-way pin <-> card highlight sync, Focus Mode split pane (desktop) and bottom sheet (mobile), inline variant option expansion, real catalog sum, and WCAG 2.2.2 autoplay play/pause.
- `apps/web/src/components/lookbook/lazy.tsx`, `apps/web/src/components/blocks/BlockRenderer.tsx`, `apps/web/src/server/cached-storefront.ts`, `packages/domain/src/themes/block-data.ts`: wired lazy loading (zero bytes on product pages), data resolution, and tenant cache tags.
- `packages/block-editor/src/config.tsx`, `packages/block-editor/src/signature.ts`: registered `"Lookbook runway (v2)"` under `APP_BLOCKS` (`lookbook`) and `DATA_TYPES`. Left out of `WRAP_ON_DROP` so it drops full-bleed like `HeroSlider` and `ImageBanner`.
- Tests: added `packages/blocks/test/runway-lookbook.test.tsx`; updated `packages/blocks/test/registry.test.ts` (`53` -> `54`).

## Decisions and trade-offs
- Reuses `lookbooks` (`kind: "looks"`) from ADR-079 rather than creating a second table or duplicating the admin UI.
- Real catalog sum is displayed under "Complete the look" with no fabricated bundle discount percentages (hard rule #12: checkout totals are always server-recomputed).
- Hotspot pins render in a dedicated sibling overlay layer (`.bsb-rw-pin-layer`) outside the transformed/blended slide element so pins stay crisp white even when `imageBlend: "multiply"` is active.
- Desktop Focus Mode shifts `.bsb-rw-stage` and `.bsb-rw-pin-hint` (not `.bsb-rw-stage-wrap`) by `-0.5 * var(--rw-panel-w)` so the top-left `LOOK 0X` header stays pinned on screen.

## Verification
- Ran:
  - `pnpm --filter @bs/blocks test`: 39 files, 344 passed.
  - `pnpm --filter @bs/block-editor test`: 7 files, 46 passed.
  - `pnpm --filter @bs/blocks typecheck`, `@bs/block-editor typecheck`, `@bs/domain typecheck`, `@bs/web typecheck`: all clean.
  - `pnpm --filter @bs/blocks lint`, `@bs/block-editor lint`, `@bs/domain lint`, `@bs/web lint`: 0 errors.
  - `pnpm docs:check`: passed after updating `docs/ARCHITECTURE.md`.
- Exercised by hand (browser subagent against esbuild standalone preview bundling the real `RunwayLookbookClient.tsx` + `packages/blocks/src/blocks.css` with 6 generated studio lookbook cutouts):
  - Desktop `1280x800`: initial Runway Stage, autoplay Pause/Play, Next/Prev spring motion, Focus Mode with pins + right-hand panel + live INR sum, inline `+` size radio pills, synchronized look switching while Focus Mode is open, Close return to stage, dark backdrop preset.
  - Caught & fixed: Focus Mode header clipping on left edge, mobile bottom sheet media query, floor shadow gap under soles, footwear thumbnail framing in demo preview, active backdrop pill contrast in demo header.
  - Mobile `375x812`: **PASS** — Runway Stage fits with zero horizontal overflow (`375px` width) and blurred flanking peeks; Focus Mode opens as a full-width bottom sheet (`position: fixed; bottom: 0; max-height: 76dvh`) with drag handle, mobile close button, 3 product cards, and sticky `Add full look to bag` CTA.
  - Real end-to-end store test (isolated `bsec_runway` DB, `Runway Studio` store, Lookbook app installed, 18 products / 72 variants stocked with 15 units each, 6 looks in `Fall Runway 26`, `@bs/web` on `:3010`, `@bs/admin` on `:5176`):
    - Storefront `http://runway-studio.localhost:3010`: verified real catalog brand eyebrows (`ATELIER` / `STUDIO`), live INR pricing, `/api/storefront/products/<slug>/quick-buy`, inline `S/M/L/XL` option pills, Focus Mode hides `.bs-cart-dock` so it never overlaps `+` buttons, `"All 3 pieces ready"` with exact `₹15,470` total, and `"Add full look"` adds all 3 items cleanly to the real Postgres cart (`+3` count).
    - Theme Builder `http://localhost:5176/online-store/editor/...`: verified `Lookbook runway (v2)` in `BCOM WIDGETS`, all 3 inspector accordions, clean left heading padding, no horizontal scrollbar, and center model aligned with scrubber segment.
  - Zero console errors in our Lookbook code and zero failed media requests.
  - Mobile bottom-sheet docking fix (`2026-12-26`): elevated `.bsb-rw[data-open]` to `z-index: 80` (previously trapped below `MobileBottomNav` and sibling sections by `isolation: isolate`), aligned breakpoints to `1024px` (`lg:hidden`), and docked `.bsb-rw-panel` & `.bsb-rw-backdrop` at `bottom: var(--bottom-nav-h, 0px)`. Verified live at `375×812`: `panelBottom = 752px`, `navTop = 752px` (`diff = 0px`) at open, `+500px` scroll, and `+1000px` scroll.
  - Custom cursor removal (`2026-12-26`): removed `.bsb-rw-cursor`, `cursorMode`, `data-cursor`, `--cx`/`--cy`, and `cursor: none` so hovering the lead model and stage keeps the native cursor consistently. Verified live (`0` `.bsb-rw-cursor` / `[data-cursor]` elements, `@bs/web` typecheck & lint 0 errors).
  - Header collection link (`2026-12-26`): added configurable `collectionLinkLabel` (default `"Shop the Collection"`) and `collectionLinkHref` (default `"/collections"`) to `RunwayLookbookSchema`, `RunwayLookbookModel`, `RunwayLookbookView`, Theme Builder config, and `RunwayLookbookClient`. Styled identically to `RailSlider`'s underlined `"Shop the Collection →"` link on the opposite top-right end, hiding in Focus Mode while the Close button shows. Verified live on desktop (`1280×800`, symmetric `48px` margins), Focus Mode (hidden cleanly), and mobile (`375×812`, wraps cleanly with `0px` overflow); `test/runway-lookbook.test.tsx` 5/5 passed, typechecks clean, lint 0 errors.
  - Compact drawer polish (`2026-12-26`): switched `.bsb-rw-card-thumb` to `72×72` (`1:1` square) with `object-fit: cover; padding: 0;`, tightened `.bsb-lb-pill` (`28.8px` tall), `.bsb-lb-action` (`35.2px` tall, full-width), and tucked `"View full details"` `5.6px` directly beneath the button (`chooser.tsx`). Verified live on desktop & mobile (`@bs/web` typecheck clean, lint 0 errors).
  - Pre-existing unrelated findings noted during live walk (not changed in this branch): Next.js dev warning for uncached `generateMetadata()` on `/`, React missing `key` warning inside `LayoutPreview` in the Theme Builder host, sidebar `"View your store"` points to `bcom.si` instead of local hostname, and `"Go live"` inside the admin To-do drawer leaves the drawer open over `/settings/storefront`.
- NOT verified: full Next.js SSR route against live Postgres + R2 media upload (standalone preview mocked `useChoice` / `useMoney` / `addVariantToCart`), real touch device, Safari/Firefox, screen reader.
- Modern Web Guidance (`AGENTS.md` section 3a): followed `carousel`, `carousel-slide-effects`, `motion`, `physics-based-easing`, `natural-interactions`. `legacy-scan` on `packages/blocks/src/views-lookbook.tsx`, `packages/blocks/src/blocks.css`, and `apps/web/src/components/lookbook/`: **0 findings** across 38 guides (52 rules, 8 files).

## Docs updated
- [x] `docs/ARCHITECTURE.md` (header, section 20c)
- [ ] ADR not needed (extends ADR-079 using the same `lookbooks` table and app model)
- [ ] `DEPLOYMENT.md` not needed (no env vars or migrations)
- [ ] `progress.md` left untouched to avoid conflict with other active branches until ready to merge

## Follow-ups and open questions
- Optional future enhancement: add an explicit bundle discount rule backed by the discount engine if merchants want automatic "Save X% when buying the full look" checkout pricing.
- Optional future enhancement: add transparent background-removal helper in the media upload flow for merchants uploading studio JPEGs (currently `multiply` works cleanly on light backdrops, while transparent PNG/WebP cutouts give crisp overlap on all backdrops including dark).

## Definition of done
Typechecks, lint, unit tests, `legacy-scan`, and `docs:check` pass; no secrets or generated files committed.
