# White light theme by default, and loading placeholders that match

- **Date:** 2026-12-25
- **Agent:** claude
- **Branch:** `fix/home-light-headers` (not merged yet)
- **Area:** admin
- **Type:** fix
- **Supersedes:** none

## Summary
Owner: the light theme is now a white menu and white cards on a light grey page, on every page. Home and Analytics loading placeholders follow their real layout.

## Release note
Light mode has a fresher look: white menu and cards on a soft grey background. Home and Analytics now load smoothly without the page jumping.

## What changed
- `merchant.css` light tokens: `--canvas` and cards white, `--background` `#fafafa`, white light buttons and filters; sign-in screens keep their grey frame.
- The page panel uses `--background`; a chosen light page colour keeps cards white.
- The top search box and sidebar plan card take the page colour; report filters share one shape.
- New `components/home/skeletons.tsx` for Home and Analytics.

## Decisions and trade-offs
A store that saved its own colours keeps them. Dark mode is unchanged apart from the search box and plan card.

## Verification
- Ran: `@bs/admin` and `@bs/ui` tests, admin typecheck and lint, `pnpm docs:check`; walked Home, Analytics, Products and Settings locally; saw both loading states.
- NOT verified: sign-in pages after the token change, phone width, every page one by one.
- Modern Web Guidance: theme tokens and skeleton markup only; no new platform feature.

## Docs updated
- [ ] ADR: not needed
- [x] `progress.md`, `CHANGELOG.md`, `docs/MERCHANT-DESIGN-SYSTEM.md`

## Follow-ups and open questions
- Whether other pages should follow.

## Definition of done
Tests pass; no secrets or generated files.
