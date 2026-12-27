# Dashboard polish: spacing, colours, compact Settings pages and notifications

- **Date:** 2026-12-28
- **Agent:** claude
- **Branch:** `feat/admin-nav-tweaks` (pull request open, not merged)
- **Area:** admin, ui, content-admin
- **Type:** feature
- **Supersedes:** none

## Summary
Owner review of the merchant design on the local install: new light-mode colours, adjusted spacing around the frame,
one compact type scale across Settings, and a smaller notification drawer.

## Release note
Your dashboard has been tidied up: clearer menu text, a calmer page colour, more compact Settings pages with fields
side by side, SEO health split into tabs, and a smaller notification panel.

## What changed
- **Frame:** wider gap beside the menu, the page panel runs to the right and bottom edges, top row vertically centred.
- **Colours:** light defaults are sidebar `#ffffff`, text `#1a1919`, hover and page `#f1f4f8`, fields `#f9f9f9`;
  dark cards are `#202022` with `#18181b` fields. Stores with saved colours keep them.
- **Controls:** transparent tab bars, shorter page and Settings scroll bars, Settings rows shaped like the main menu.
- **Settings:** one type scale, card descriptions under titles, `SettingsNote` boxes, two-column forms, SEO health tabs.
- **Notifications:** compact drawer, unread cards tinted `#f2f4f8`, no unread dot (screen readers still hear "Unread").
- `AppShell`, theme and drawer changes are shared, so Super Admin gets them too.

## Decisions and trade-offs
- Search and filter boxes above lists stay white: they sit on the page colour and would disappear.
- Shortening a scroll bar needs the `::-webkit-scrollbar` pseudo-elements, against the guide's standard properties.
  Firefox keeps its standard bar. The short bars have no arrow buttons.
- Shared styles are applied to Settings by CSS under `[data-slot="settings-frame"]`, not page by page.

## Verification
- Ran: `pnpm typecheck`, `lint`, `build`, `docs:check`, admin and ui tests (see the pull request).
- Exercised by hand: all Settings pages in light mode on desktop; 31 at phone width (no sideways scroll, no load
  errors); key pages in dark mode; the notification drawer with sample local data.
- NOT verified: saving the Settings forms, keyboard only, a real phone, Super Admin, Firefox and Safari.
- Modern Web Guidance: `customize-scrollbar-color-and-thickness`, `forms` (deviation above); legacy-scan on the
  touched folders is in the pull request.

## Docs updated
- [ ] `docs/ARCHITECTURE.md` not needed (no structure change)
- [ ] ADR not needed
- [ ] `DEPLOYMENT.md` not needed
- [x] `docs/MERCHANT-DESIGN-SYSTEM.md`, `CHANGELOG.md`, `progress.md`

## Follow-ups and open questions
- Payments, Orders and Shipping only got the shared styling; layout changes there if the owner wants them.
- An independent audit is on the Quality Board.

## Definition of done
Gate passes, the colour defaults test is updated, no secrets or generated files in the diff.
