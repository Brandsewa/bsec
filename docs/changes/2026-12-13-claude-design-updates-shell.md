# Admin sidebar, sign-in screen and sign-up page design updates

- **Date:** 2026-12-13
- **Agent:** claude
- **Branch:** `feat/design-updates-shell` (merged in #420, 98524bd9)
- **Area:** admin, web, ui
- **Type:** feature, fix
- **Supersedes:** none

## Summary
Owner's design round. The store admin sidebar is dark by default in both colour modes and everything inside it follows the sidebar's colours, the sign-in screens have a dark form side, and `/get-started` sits inside the website's header and footer. It also fixes the sign-in side panel never showing what was saved in Super Admin.

## Release note
The admin sidebar has a new dark look with clearer menu arrows, and your own sidebar colours now apply to everything in it, including the theme switch. You can still change the colours in Settings > Branding.

## What changed
- Sidebar defaults (both modes): `#18181b`, text `#fafafa`, hover `#38383a`. One resolver, `apps/admin/src/lib/admin-theme-tokens.ts`, drives the sidebar and the Branding preview. If a store chose only one of sidebar or text colour, the other is picked to stay readable.
- Everything inside `[data-sidebar="sidebar"]` takes its tokens from the sidebar (`apps/admin/src/index.css`): neutral dividers instead of white lines, theme switch and account card readable, a closed group holding the current page no longer turns black.
- Platform (bcom) logo in place of the store name; the icon on the collapsed rail; the version follows the sidebar colour. The phone top bar still shows the store name.
- Sidebar 10px narrower; group arrows point down when closed and up when open.
- Sign-in, forgot, reset and invite screens: dark form side; logo moved down next to the form.
- **Bug:** `GET /api/public/login-panel` answered 404 "Store Not Found" on the live platform root host, so the panel always showed the built-in text. Added to the middleware's public list, with a test.
- `/get-started`: website header and footer, side text removed, one centred card, progress steps at the bottom. The flow moved to `get-started-flow.tsx`. The "coming soon" hold does not hide it (as before).

## Decisions and trade-offs
- The raw-hex lint rule exempts theme-token files; the new resolver holds the default tokens and is named to match.
- `SidebarMenuSubButton` (`packages/ui`) no longer forces icons to the hover text colour (also affects Super Admin: icons now follow the row's text).

## Verification
- Ran: `pnpm typecheck` and `pnpm lint` pass; admin tests 178 pass; ui 61 pass; web 331 pass, with the 3 bundle-budget tests rerun after `pnpm build`.
- Exercised by hand (local, demo store, platform logos copied from the public brand endpoint): sign-in; sidebar collapsed, expanded, phone drawer, light and dark, a custom white sidebar saved and reset; Branding preview; `/get-started` email step and store step, desktop and phone, light and dark.
- NOT verified: keyboard-only walk, reduced-motion walk, collapsed-rail flyouts, Google button on `/get-started`, sign-in with a real Google account, the live site.
- Modern Web Guidance: `color`, `component-specific-light-dark-theme` (`color-scheme` set on the sidebar and form side, which both have backgrounds). `legacy-scan` of `apps/admin/src/components`, `apps/admin/src/lib`, `apps/web/src/app/get-started`: 0 findings.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (login panel public route, `/get-started`)
- [x] ADR not needed
- [x] `DEPLOYMENT.md` not needed
- [x] `progress.md` (in-flight)

## After deploy
- Deploy job passed; the live `/api/public/login-panel` returns the saved text. `/get-started` checked live: the published website theme (`.mk.mk.mk h2`) outranked the card heading size, fixed in `fix/get-started-heading`.

## Follow-ups and open questions
- `oauth.authorize` (AI app consent) still uses the light shared auth card.

## Definition of done
Gate passes, tests added, docs updated, no secrets or generated files in the diff.
