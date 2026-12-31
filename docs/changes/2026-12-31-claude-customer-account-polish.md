# Customer account: no panel, slimmer menu, tabs and B2B tables

- **Date:** 2026-12-31
- **Agent:** claude
- **Branch:** `feat/account-polish` (pull request open, not merged)
- **Area:** web
- **Type:** feature
- **Supersedes:** parts of `2026-12-27-claude-customer-account-design.md`

## Summary
Owner review of the customer account on the local install: less framing and repetition, clearer menu, and easier
tables, on desktop and phone.

## Release note
Your customers' account is cleaner: more room on phones, a slimmer menu, tabs for returns, and B2B tables that are
easier to scan. Sign out is now in the account menu at the top of the store.

## What changed
- No panel behind account pages; cards sit on the store's own background.
- Desktop menu: narrower, darker, no initials or name; Sign out and collapse on a white strip.
- Phones: only the menu row (dark fill on the open page). The name, email and Sign out row is gone.
- The default store header's account icon now opens the account menu when signed in (`AccountLink`, as the theme
  header already did); on phones it shows the icon only. Without this, phones would have had no way to sign out.
- Dashboard shows the shopper's email (never a phone-only stand-in address) instead of the sentence under the greeting.
- Orders tabs sit opposite the title; Returns has two tabs (`?tab=mine`).
- B2B: tabs are Purchase orders (default), Sales orders, Statement; order number is the first column; "Due now" has
  its own column.

## Decisions and trade-offs
- The header change applies to every store on the default header, not only the account pages.

## Verification
- Ran: `pnpm typecheck`, `lint`, `build`, `docs:check`, web tests (results in the pull request).
- Exercised by hand: dashboard, orders, returns, B2B and an order page locally at desktop and phone width; the
  header menu with Logout on a phone.
- NOT verified: signing out from the menu, a theme-header store, keyboard only, a real phone.
- Modern Web Guidance: existing menu and tab patterns reused; no new web-platform feature. `legacy-scan` result in
  the pull request.

## Docs updated
- [ ] `docs/ARCHITECTURE.md` not needed
- [ ] ADR not needed
- [ ] `DEPLOYMENT.md` not needed
- [x] `CHANGELOG.md`, `progress.md`

## Follow-ups and open questions
- Independent audit on the Quality Board.

## Definition of done
Gate passes; no secrets or generated files in the diff.
