# Page builder: image carousel, heading formatting, multi card type, picture fields and toolbar fixes

- **Date:** 2026-12-11
- **Agent:** claude
- **Branch:** `feat/page-builder-fixes` (merged in #400, `306e519`)
- **Area:** blocks, block-editor, web (storefront block islands)
- **Type:** feature
- **Supersedes:** none

## Summary
Eight page builder items from the owner: a new Image carousel widget, formatting in the Heading widget, heading levels and per-screen text sizes in Multi card, and five fixes in the editor and trust strip.

## Release note
The page builder has a new Image carousel widget, with pictures per screen size, auto scroll and optional links and captions. Headings can now have line breaks, bold, italic and links, and Multi card lets you choose heading levels and text sizes for desktop, tablet and phone. New pictures show as soon as you choose them, Save and Publish show that they are working, Preview keeps one tab per page, and trust strip icons line up with their text.

## What changed
- **Image carousel** (`ImageCarousel`): `packages/blocks/src/views-image-carousel.tsx`, editor settings in `block-editor/src/config.tsx`. Stores only (not offered on the marketing website).
- **Gallery picture list:** each picture now has caption and link boxes (also used by the Gallery widget).
- **Heading:** multi-line box with Bold, Italic and Link; `parseInlineMarkdownToHtml`; limit raised from 300 to 1000 characters.
- **Multi card:** `titleTag`, `cardHeadingTag`, `fontSizes` (section heading, description, card heading, card text, link).
- **Pictures not appearing until reload:** the editor only refetched for a few field names (`imageMediaId`, `bgMediaId`, `cardBgMediaId` and nested backgrounds were missed).
- **Picture fields:** thumbnail with Replace and Remove, no link or id. Background image picked from the library now stores the media id (so the storefront serves sized images); two writes in a row had kept only the URL, and Remove could leave the id behind. A pasted link is saved when the box is left.
- **Trust strip:** the icon was drawn at 28px inside the chosen size box, so smaller sizes sat low.
- **Toolbar:** spinner and "Saving…" / "Publishing…" / "Opening preview…"; one preview tab per page. The admin cannot navigate or close a tab it has cut off for safety, so it posts the new address to the open tab and the storefront (`PreviewListener`, same-origin addresses only) loads it. The browser does not switch to that tab by itself.
- **Gallery viewer:** opens beside the pictures instead of re-creating them, so focus returns to the picture.

## Decisions and trade-offs
Defaults chosen for the open questions (the owner can change any):
- Carousel: a picture opens its link when it has one, otherwise the full-screen viewer (can be switched off); captions optional; auto scroll moves a page every N seconds, off by default.
- Heading formatting is bold, italic, links and line breaks. No text colour for single words.
- The Multi card section heading follows the level chosen (H1 looks like H1); card headings keep the card size unless a size is typed.
- One preview tab per page. Keeping it cut off from the admin (rather than keeping `opener`, which would also bring the tab to the front) means you switch to the tab yourself.
- Picture and video fields keep a "paste a link" box when empty.
- New fields are additive with defaults, so block versions stay at 1 (ADR-009).

## Verification
- Ran: `pnpm typecheck`, `pnpm lint` (0 errors), `pnpm build`, `pnpm docs:check`, storefront bundle budgets (3 pass), unit tests for blocks (329), block-editor (45) and web (333).
- Exercised in a browser with a temporary harness (the real editor and storefront widgets with fake store data, not the apps): picture shows at once on choosing it (Multi card); "Saving…" with spinner; trust strip icon and text share the same centre at an 18px icon; multi card sizes on desktop and phone; carousel 4 / 1 per screen, no sideways page scroll at 375px, auto scroll with loop, stop and play, viewer opens and closes with focus returning. Preview tab reuse in headless Edge (second preview updates the same tab; a tab sent to another site gets a fresh one), which showed that navigating or closing the old tab directly is refused by the browser.
- NOT verified: Docker was not responding, so nothing ran against a real database or in the real admin and storefront apps (the owner said to skip this; CI runs the database tests). Not checked: keyboard-only pass, reduced motion, animated smooth scrolling, Content-Security-Policy in a production storefront, the Super Admin editors, and the live store.
- Modern Web Guidance: `carousel`, `spinner`. `legacy-scan` on `packages/blocks/src` and `apps/web/src/components/blocks`: clean. `packages/block-editor/src`: one finding, `js/structured-clone` in the untouched `section-clipboard.ts`, where the JSON round trip deliberately normalises the clipboard value.
- Deviations: the carousel reuses the store's existing slider island, so it has page lines rather than one marker per slide, rewinds instead of looping endlessly and has no settled-slide announcement. The spinner is decorative next to a live status text.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (storefront widgets)
- [x] ADR: not needed (no new architectural decision)
- [x] `DEPLOYMENT.md`: not needed
- [x] `progress.md` (in-flight)

## Follow-ups and open questions
- Bring the shared slider island closer to the carousel guide (slide announcements) for every slider.

## Definition of done
Gate, tests and docs as above; no secrets or generated files in the diff.
