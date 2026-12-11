# Page builder: image carousel, heading formatting, multi card type, picture fields and toolbar fixes

- **Date:** 2026-12-11
- **Agent:** claude
- **Branch:** `feat/page-builder-fixes` (not merged yet)
- **Area:** blocks, block-editor, web (storefront block islands)
- **Type:** feature
- **Supersedes:** none

## Summary
Eight page builder items from the owner: a new Image carousel widget, formatting in the Heading widget, heading levels and per-screen text sizes in Multi card, and five fixes in the editor and trust strip.

## Release note
The page builder has a new Image carousel widget, with pictures per screen size, auto scroll and optional links and captions. Headings can now have line breaks, bold, italic and links, and Multi card lets you choose heading levels and text sizes for desktop, tablet and phone. New pictures show as soon as you choose them, Save and Publish show that they are working, Preview reuses its open tab, and trust strip icons line up with their text.

## What changed
- **Image carousel** (`ImageCarousel`): `packages/blocks/src/views-image-carousel.tsx`, editor settings in `block-editor/src/config.tsx`. Stores only (not offered on the marketing website).
- **Gallery picture list:** each picture now has caption and link boxes (also used by the Gallery widget).
- **Heading:** multi-line box with Bold, Italic and Link; `parseInlineMarkdownToHtml`; limit raised from 300 to 1000 characters.
- **Multi card:** `titleTag`, `cardHeadingTag`, `fontSizes` (section heading, description, card heading, card text, link).
- **Pictures not appearing until reload:** the editor only refetched for a few field names (`imageMediaId`, `bgMediaId`, `cardBgMediaId` and nested backgrounds were missed).
- **Picture fields:** thumbnail with Replace and Remove, no link or id. Background image picked from the library now stores the media id (so the storefront serves sized images); two writes in a row had kept only the URL, and Remove could leave the id behind. A pasted link is saved when the box is left.
- **Trust strip:** the icon was drawn at 28px inside the chosen size box, so smaller sizes sat low.
- **Toolbar:** spinner and "Saving…" / "Publishing…" / "Opening preview…"; one preview tab per page.
- **Gallery viewer:** opens beside the pictures instead of re-creating them, so focus returns to the picture.

## Decisions and trade-offs
Defaults chosen for the open questions (the owner can change any):
- Carousel: a picture opens its link when it has one, otherwise the full-screen viewer (can be switched off); captions optional; auto scroll moves a page every N seconds, off by default.
- Heading formatting is bold, italic, links and line breaks. No text colour for single words.
- The Multi card section heading follows the level chosen (H1 looks like H1); card headings keep the card size unless a size is typed.
- One preview tab per page.
- Picture and video fields keep a "paste a link" box when empty.
- New fields are additive with defaults, so block versions stay at 1 (ADR-009).

## Verification
- Ran: `pnpm typecheck`, `pnpm lint` (0 errors), `pnpm build`, storefront bundle budgets (3 pass), unit tests for blocks (329), block-editor (44) and web (330, plus the 3 budget tests after the build).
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
