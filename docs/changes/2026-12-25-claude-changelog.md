# A public changelog for merchants, with "What's new" in the dashboard

- **Date:** 2026-12-25
- **Agent:** claude
- **Branch:** `feat/dec-25-round` (combined pull request, not merged yet); built on `feat/changelog-site`
- **Area:** db, domain, contracts, web, admin, superadmin, platform
- **Type:** feature
- **Supersedes:** none

## Summary
Staff write product updates in Super Admin (BCOM website, Changelog). Published ones appear on a public, unindexed changelog site and in a "What's new" panel in the merchant dashboard with an unread dot (ADR-076).

## Release note
See what has changed in BCOM: press the gift icon at the top of your dashboard. A dot shows when something is new, and "See all updates" opens the full list, which you can search and filter.

## What changed
- Migration `0173_changelog`: `changelog_entries`, `changelog_reads`, and 13 draft entries from December's `CHANGELOG.md`. **Drafts only; nothing is published until the owner does it.**
- `packages/domain/src/changelog`, `packages/contracts/src/changelog.ts`, `platform.changelog.*`, `admin.account.whatsNew|markWhatsNewSeen`.
- Web: `/changelog`, `/changelog/[slug]`, the changelog host in the middleware, `robots.txt` and `sitemap.xml`.
- Env (optional): `CHANGELOG_HOST`, `CHANGELOG_URL`.

## Decisions and trade-offs
ADR-076 (own table, not blog posts; plain structured text).

## Verification
- Ran: `pnpm lint` 19/19 and `pnpm typecheck` 19/19; `pnpm build` 6/6; `pnpm docs:check` ok.
- Tests: platform 256, web 343 (including the bundle budget), domain changelog, isolation, platform reset and deletion 2596; db grants 6; admin 187.
- Browser, scratch database, web as a production build: wrote, previewed and published an entry in Super Admin; the 13 seeded entries stay drafts; public list, entry page and search at desktop and 375 px (no sideways scroll, `noindex` meta and header, no console errors); "What's new" dot shows, panel opens, dot clears.
- Second walk, after a rebuild of this branch: the Super Admin list and new-entry drawer at 375 px (published from there), the open "What's new" panel at 375 px, and "Try it" opening Orders.
- NOT verified: a picture upload, scheduling in the browser, keyboard-only and reduced-motion passes, the changelog's own host, e2e.
- Legacy scan: clear for the new files; one finding in the untouched `form-builder.tsx`.

## Docs updated
- [x] `docs/ARCHITECTURE.md`
- [x] ADR 076
- [x] `DEPLOYMENT.md`, `.env.example`
- [x] `progress.md`, `CHANGELOG.md`

## Follow-ups and open questions
- Owner: review and publish the drafts; set up DNS and Coolify for `changelog.bcom.si` (steps in `DEPLOYMENT.md`).
- Pictures need the platform website to be set up (Super Admin, BCOM website), as the other website media does.

## Definition of done
See the verification section.
