# Rail Slider (v2) widget & Lookbook/Slider naming

- **Date:** 2026-12-26
- **Agent:** antigravity
- **Branch:** `feat/dec-25-round` (combined pull request, not merged yet); built on `lookbook_slider_animation`
- **Area:** blocks, block-editor, domain, web, admin
- **Type:** feature
- **Supersedes:** the first `WardrobeRail` block of `2026-12-25-claude-lookbook-app.md`. The owner asked for it to replace the old one, so Claude removed that block, its code and styles when combining the branches; notes below about the two living side by side describe the state before that

## Summary
Adds **`RailSlider`** ("Rail slider (v2)"), a curved brushed-steel wire clothing rail with damped pendulum sway physics, tilted price hang tags, hover-to-turn front view (with automatic neighbor parting), and a full-stage Focus View dialog featuring a 3D `Front` <-> `Back` flip, live variant size pills, and direct add-to-cart. Reuses the existing `lookbooks` table (`kind: "rail"`) with zero new migrations. Also clarifies the **Apps > Lookbook** creation dropdown (`Lookbook (outfits & pins)` vs `Slider (hanging rail — front & back)`).

## Release note
New Rail slider widget inside the Lookbook app: choose **Slider (hanging rail — front & back)** under Apps > Lookbook, connect each hanging garment to a store product with front, side (optional), and back (optional) photos, and place **Rail slider** on any page in the theme editor. Shoppers can drag the curved steel rail with realistic swinging momentum, hover any piece to turn it front-facing, and click to inspect front & back views and add straight to cart.

## What changed
- `packages/blocks/src/types.ts`: added `"RailSlider"` to `BlockType`, `RailSliderModel`, and `renderRailSlider`.
- `packages/blocks/src/registry.ts`: added `RailSliderSchema` (`lookbookHandle`, `eyebrow`, `heading`, `headingAccent`, `caption`, `ctaLabel`, `ctaHref`, `hintText`, `background`, `imageBlend`, `showTags`, `showPrices`, `railStyle` = `"curved" | "straight"`, `curveDepth`) and `RailSliderBlock`.
- `packages/blocks/src/views-lookbook.tsx`: added `RailSliderView` with `railStyle`-aware SVG wire fallback (`1:1` explicit pixel height matching `viewBox` `100 + sag`), side-profile default image (`item.side ?? item.front`), product links, and editor empty hint.
- `packages/blocks/src/blocks.css`: added `.bsb-rs-*` styles (curved/straight steel wire, auto-generated steel hooks & cord-suspended price tags, `mix-blend-mode: multiply` seamless blending, structured side-profile rendering, 3D `Front` / `Back` flip dialog with hanger stem, responsive mobile stacking, and `prefers-reduced-motion`).
- `apps/web/src/components/lookbook/RailSliderClient.tsx`: continuous `rAF` scroll/drag/wheel/page-scroll/arrow inertia + gentle unified damped harmonic sway (`±5.5°` clamp, unified page-scroll phase so garments never overlap), split two-layer brushed-steel hooks (`SteelHookBack` behind wire at `z-index: 1`, `SteelHookFront` opaque above wire at `z-index: 18`/`32` outside `multiply` blend, arch rising snugly above the rail with wire centerline at `y = 11`), removed hanging price tags & threads altogether, and replaced the full-screen popup with a right-side drawer (desktop `>= 1024px`) / bottom peek sheet docked above `--bottom-nav-h` (mobile/tablet `< 1024px`) using `ModalDialog` with optional `Front | Back` tabs, zero-fade midpoint 3D flip, live `useChoice` option pills, prev/next buttons, and `Add to bag`.
- `apps/web/src/components/lookbook/WardrobeRailClient.tsx`: removed `.bsb-rail-tag` price pill per request ("from this and from all sections").
- `apps/web/src/components/lookbook/lazy.tsx`, `apps/web/src/components/blocks/BlockRenderer.tsx`, `apps/web/src/server/cached-storefront.ts`, `packages/domain/src/themes/block-data.ts`: wired lazy loading, data resolution (reusing `kind: "rail"` with brand lookup), and tenant cache invalidation.
- `packages/block-editor/src/config.tsx`, `packages/block-editor/src/signature.ts`: registered `"RailSlider"` under `APP_BLOCKS` (`lookbook`) and `DATA_TYPES`, exposing **`Rail style`** (`Curved rail` / `Straight line rail`) and **`Curve depth (when curved)`**.
- `apps/admin/src/routes/_store/apps/lookbook.tsx`: clarified labels to `Lookbook (outfits & pins)` and `Slider (hanging rail — front & back)`.
- Tests: added `packages/blocks/test/rail-slider.test.tsx`; updated `packages/blocks/test/registry.test.ts` (`54` -> `55`).

## Decisions and trade-offs
- Reuses `kind: "rail"` inside the existing `lookbooks` table (`ADR-079`) with zero migrations. Merchants only need Front + Back images; when no Side image is supplied, the front image hangs angled at `rotateY(64deg) scaleX(0.56)` until hovered.
- Kept the Focus View inside `@bs/blocks/native-dialog` (`ModalDialog`) for native top-layer semantics, Escape handling, focus trap, and focus return.

## Verification
- Automated:
  - `@bs/blocks` (`test/rail-slider.test.tsx`): 4 passed (4 tests); full `@bs/blocks` suite previously 40 files / 349 passed, `@bs/block-editor` 7 files / 46 passed.
  - `@bs/web` typecheck: clean (`next typegen && tsc`).
  - `@bs/web` lint: 0 errors (22 warnings; added missing `count` dependency in `ensureLoop` right after lint).
  - Earlier `pnpm docs:check`: ok (`migrations lock ok (165 recorded)`).
  - Earlier `legacy-scan` on `views-lookbook.tsx`, `blocks.css`, `apps/web/src/components/lookbook/`: 0 findings.
- Live browser verification (`http://runway-studio.localhost:3010` + `http://localhost:5176`, 10 hookless side+front hoodies seeded locally in `bsec_runway`, 6 with back photos & 4 front-only):
  - **Desktop (`1280×800`) wire-to-hook alignment:** `svg.bsb-rs-wire` rendered at `1264.8px × 154px`; all 10 `28px × 54px` steel hooks arch seamlessly over the curved wire from outer edges (`y = 78.08`) to center (`y = 131.68`) with zero gap or double hooks.
  - **Desktop arrow buttons:** `Slide rail right` shifted items smoothly (`idx 0`: `0px` -> `-312.9px / -4.9deg` at `250ms` -> settled at `-315px / 0deg`); `Slide rail left` swung smoothly back (`-6.7px / +9.32deg` at `250ms` -> `0px` near-zero).
  - **Desktop hover-to-turn + neighbor sway + tag clearance:** hovering Pine turned it cleanly face-forward (`STUDIO` logo, wooden hanger apex seated under steel hook), parted/swayed neighbors (`-1.13deg` to `+1.05deg`), and swung the `₹4,490` tag clear to the right of the hood. Unhovering settled all sampled garments strictly to `rotate(0deg)`.
  - **Desktop drag + inertia + settle:** dragging `-240px` imparted staggered sway (`-6.22deg` to `+12.45deg` at `150ms`) and settled strictly to `rotate(0deg)` across all 5 sampled garments by `4500ms`.
  - **Mobile (`375×812`):** `svg.bsb-rs-wire` rendered at `360px × 154px` with zero vertical gap on all 5 visible hooks; `Slide rail right` translated items smoothly with zero horizontal page overflow (`scrollWidth = 360px <= 375px`).
  - **Focus View & Theme Builder (verified previously in same session):** single steel hook + wooden hanger stem, `Front | Back` tabs shown on Pine and `Back` hidden on Slate Blue; Theme Builder **`Rail style`** dropdown switches between `Curved rail` and `Straight line rail`.
  - **Console / network:** zero JS/hydration or network errors on the storefront.
  - **v3 follow-up verification (`2026-12-26`, desktop `1280×800` & mobile `375×812`):**
    - Automated: `@bs/blocks` (`rail-slider`, `runway-lookbook`, `lookbook`, `registry`) 4 files / 26 passed; `@bs/blocks`, `@bs/block-editor`, `@bs/web` typechecks clean; `@bs/web` lint 0 errors (21 warnings).
    - **Steel hooks above wire & zero blend bleed:** all 10 hooks render separate front (`28×66px`) and back SVG layers arching cleanly above the steel wire with daylight inside the loop, opaque metallic shaft, and rear tip hidden behind the wire.
    - **Zero price tags & threads:** `.bsb-rs-tag = 0`, `.bsb-rs-tag-cord = 0`, `.bsb-rail-tag = 0` on desktop and mobile (`showTags` removed from `RailSliderSchema`, `RailSliderModel`, and Theme Builder editor).
    - **Zero-fade hover & gentle sway:** hover shows only `.bsb-rs-front` (zero ghost/fade overlap); page scroll swayed in unified phase (`+0.39°` to `+0.54°`) and `Slide rail right` (`200ms`) peaked at `|1.92°| <= 5.5°` with zero overlap.
    - **RailSlider drawer (desktop + mobile):** right-hand slide-in drawer on desktop (`416px` wide, `Front | Back` tabs, size pills, `Add to cart`, prev/next arrows) and rounded bottom peek sheet on mobile (`drawerBottom = 752px`, `navTop = 752px`, `diff = 0px`, `0px` horizontal overflow).
    - **Note:** `<dialog>::backdrop` slightly dims the bottom nav bar on mobile while the `RailSlider` sheet is open (standard modal behavior); `RunwayLookbook`'s non-modal `<aside>` leaves the bottom nav crisp white.
    - **Compact drawer polish (`2026-12-26`):** square `1:1` `object-fit: cover` thumbnail (`248×248` desktop, `104×104` mobile, removed redundant floating hook stub), smaller option pills (`32×28.8px`), smaller full-width `Choose options` / `Add to cart` button (`35.2px` tall), `"View full details"` tucked `5.6px` directly below (removed empty status `<p>` gap and duplicate `"View product page"` link). Verified live on desktop & mobile (`0.00px` gap above nav bar, `0` errors).
    - **Peek image slider & unoccluded mobile nav (`2026-12-26`):** switched `RailSlider` drawer to a non-modal `<aside>` with backdrop stopping at `bottom: var(--bottom-nav-h, 0px)` (`.bsb-rs[data-open] { z-index: 80; }`), keeping the mobile bottom navbar bright, visible, and clickable underneath. Replaced `Front | Back` tabs with a horizontal swipeable / click-to-slide peek carousel (`Front`, `Back`, `Side`, `84%` active / `~14%` peek + dots). Desktop orders Price → Size → `Choose options` → centered `"View full details"` → optional short description, with centered `←` / `→` arrows in the sticky footer. Mobile hides `.bsb-rs-nav` arrows (`< 640px`), tightens rail-to-caption spacing (`.bsb-rs-stage` `clamp(19rem, 42svh, 22rem)`), and uses a compact `285px` `40/60` bottom sheet with `4/5` image slides (zero gray bottom band) docked flush at `y = 752px` (`0.00px` gap above nav) with footer arrows hidden. Verified live on desktop & mobile.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (section 20c)
- [ ] ADR not needed (extends ADR-079)
- [ ] `DEPLOYMENT.md` not needed

## Definition of done
Zero new dependencies, zero migrations, all props enumerated (ADR-010).
