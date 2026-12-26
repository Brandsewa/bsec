# Lookbook app: slider and wardrobe rail

- **Date:** 2026-12-25
- **Agent:** claude
- **Branch:** `feat/dec-25-round` (combined pull request, not merged yet); built on `feat/lookbook-app`
- **Area:** db, domain, contracts, blocks, block-editor, web, admin
- **Type:** feature
- **Supersedes:** none. Its two blocks were replaced before release by `RunwayLookbook` and `RailSlider` (`2026-12-26-antigravity-runway-lookbook.md`, `2026-12-26-antigravity-rail-slider.md`); the table, admin pages and app stay

## Summary
A first-party Lookbook app (ADR-079) with two blocks: a slider of styled looks with their products, and a rail of garments on hangers that turn to face the shopper. Content is managed under Apps > Lookbook.

## Release note
Internal only. The two widgets are announced in the records of 2026-12-26.

## What changed
- `packages/domain/src/lookbook/`, migration `0176_lookbook` (`lookbooks` table with forced RLS, `lookbook` media owner type, the app, private with no allowed stores). No settings, no env vars, no new dependency.
- Blocks `Lookbook` (row or spotlight layout) and `WardrobeRail`; server-rendered pictures and links, replaced in the browser by components loaded only on pages with the block (`apps/web/src/components/lookbook/`).
- Theme editor: the two blocks are offered only while the app is on. The editor now waits for that answer before it mounts.
- `admin.lookbooks.*`; admin pages `/apps/lookbook` and `/apps/lookbook/:id`.

## Decisions and trade-offs
ADR-079. Two flat pictures turned with CSS, no 3D model. Product names, prices and stock are read at render time.

## Verification
- Ran: `turbo typecheck lint` 38/38, `pnpm build` 6/6, `pnpm docs:check` ok. Fast tests: domain 934, contracts 54, db 28, blocks 340, block-editor 46, admin 187, web 337, all pass. Real database: lookbook, isolation, queue consumers and state pricing suites 2623 pass; `@bs/db` integration 28 pass (serially). `legacy-scan`: 0 findings in the new folders; one existing `js` finding in `packages/block-editor/src/section-clipboard.ts`, a file this change does not touch.
- Walked in the built-in browser against a throwaway database and `next start`: row and spotlight layouts, look panel, size choice, "add the whole look" (both pieces reached the cart), rail, garment card, back view, Escape and focus return, keyboard Tab and Enter on the rail, 375 px (no page scroll sideways), admin list and look editor, theme editor picker. Screenshots: outside the repo.
- Second round (headless Chromium against a local throwaway stack and a production build, 43 of 43 checks): reduced motion (no visible transitions, the card opens without waiting for the turn); keyboard only (open, choose a size, add to cart, front and back, next garment, Escape with focus returned); touch emulated (swipe the spotlight and the rail, tap a garment); 375 px; admin in light mode (the default) with the rail and look editors and both pickers used by hand, saved values read back from the database; no page errors or policy violations.
- Product page JavaScript: 37.50 KB gzipped of entry scripts in the production build, budget 50 KB (`perf-budget-bundle.int.test.ts` 3 pass). The Lookbook code is not downloaded by a product page without the block.
- Found and fixed: the rail editor added only the first of several ticked products; wide editor rows are now allowed to shrink on phones.
- NOT verified: a real touch device, Safari and Firefox, a screen reader, dragging a new block in the theme editor, a deployed host.
- Modern Web Guidance: `carousel`, `animate-to-from-top-layer`, `forms`, `dialog` through `ModalDialog`. Deviations: the slider does not loop (finite, buttons dimmed at the ends); panels close without an exit animation where `overlay` is unsupported.

## Docs updated
- [x] `docs/ARCHITECTURE.md`
- [x] ADR 079
- [ ] `DEPLOYMENT.md` not needed
- [x] `progress.md`

## Follow-ups and open questions
- Owner: the app ships private. Make it public in Super Admin > Marketplace when every store should have it.
- A product's background-removed picture is the merchant's job; nothing cuts it out.
- Later: reuse a lookbook on a product page layout, views and add-to-cart figures.

## Definition of done
Gate results above; tests added; docs updated; no secrets or generated files.
