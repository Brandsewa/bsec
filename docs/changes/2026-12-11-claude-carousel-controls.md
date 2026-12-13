# Image carousel: desktop arrows, auto scroll fix and continuous scroll

- **Date:** 2026-12-11
- **Agent:** claude
- **Branch:** `fix/image-carousel-controls` (not merged yet)
- **Area:** blocks, block-editor, web
- **Type:** fix
- **Supersedes:** none

## Summary
Slider arrows never showed on screens 1024px and wider, and auto scroll could stick on the last page. Both are fixed, and the image carousel can now slide continuously at a chosen speed.

## Release note
Slider arrows now show on desktop (image carousel, product and other sliders that have arrows turned on). Auto scroll no longer stops on the last page. The image carousel has a new continuous scroll style with a speed setting, under Slider controls.

## What changed
- `blocks.css`: a rule written for the Multi card desktop grid hid the arrows of every slider; it is now limited to Multi card.
- `ProductShowcaseClient`: a last page with only a few items now counts as the last page, so auto scroll loops. Focus left by a mouse click no longer holds auto scroll. The stop button is hidden when everything already fits.
- `ImageCarousel`: new `scrollStyle` (`page` default, `continuous`) and `pictureSeconds` (1 to 30, default 4). Continuous mode is CSS only, with no arrows or page lines.
- Carousel arrows sit on the pictures; all slider arrows have a soft shadow.

## Decisions and trade-offs
Continuous mode draws the pictures twice (more when there are very few) and animates the row, so no browser code is added. Keyboard focus and reduced motion turn it into a still row that is scrolled by hand. Its pictures load straight away at low priority, so the moving row has no blank boxes.

## Verification
- Reproduced both faults in headless Edge with the storefront's compiled styles and slider script before changing them.
- After: arrows hidden until hover at 1440px and visible on hover; auto scroll looped; continuous mode moved, paused on hover and with the stop button, opened the viewer, stayed still for keyboard and reduced motion, and fitted 375px.
- NOT verified: a real store page or the signed-in editor, Safari and Firefox, production CSP.
- Modern Web Guidance: `carousel`, `motion`. No new third-party resource. `legacy-scan`: blocks and web blocks clean; block-editor has one finding in `section-clipboard.ts`, not touched here and left as before.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (image carousel line)
- [ ] ADR: not needed
- [ ] `DEPLOYMENT.md`: not needed
- [ ] `progress.md`: no milestone state changed

## Follow-ups and open questions
- A carousel with no more pictures than fit on screen has nothing to page through; use continuous scroll to keep it moving.

## Definition of done
Gate run before push; tests added; no secrets or generated files in the diff.
