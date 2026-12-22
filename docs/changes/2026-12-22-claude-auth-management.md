# Auth management: Super Admin Access page, suspension, e-mail sign-in link

- **Date:** 2026-12-22
- **Agent:** claude
- **Branch:** `feat/auth-management` (not merged yet)
- **Area:** auth, db, domain, contracts, platform, superadmin, web, admin
- **Type:** feature
- **Supersedes:** none

## Summary
Platform staff now have one page for who can sign in, their devices, connected AI apps and security events, and can sign someone out, suspend them or reset a lost authenticator. Shoppers and store staff can sign in with an e-mailed link. Two weaknesses found on the way are fixed. Owner request 2026-12-22; plan `docs/AUTH-MANAGEMENT-PLAN.md`, decision ADR-066.

## Release note
You and your shoppers can now sign in with a one-time link sent by email, from the sign-in page. Accounts protected by an authenticator app still use it. We also closed a gap that let Google sign-in skip the authenticator on store accounts.

## What changed
- Super Admin > Administration > **Access** (`platform_admin` and above).
- Migration `0162_auth_suspension`: `users.suspended_at`, `users.suspended_reason`, index on `security_events.created_at`.
- A suspended person gets no new session by any method; live sessions end and their AI connections are revoked.
- E-mail sign-in link (15 minutes, single use) for shoppers and store staff; `/api/public/email-link` tells the admin whether to offer it. Not for platform staff.
- **Fix:** behind a proxy chain Better Auth could not tell the client address, so platform sign-ins shared one rate-limit bucket and sessions stored no address. Whether production's headers triggered this was not checked.
- **Fix:** store staff with an authenticator could sign in with Google and skip it.

## Decisions and trade-offs
- No Better Auth Infrastructure dashboard (paid, hosted) and no `admin`/`organization` plugin (second role system). ADR-066.
- Shopper accounts are not in the platform view.
- Using a sign-in link on a never-verified staff address removes its password (Better Auth's protection, same rule as Google linking).
- No new dependency, service or queue.

## Verification
- `pnpm typecheck`, `pnpm lint`, `pnpm test:fast`: pass. `pnpm build`: pass (the first web build failed fetching Google Fonts; the rerun passed).
- Database tests: `@bs/db` 28 pass; new `apps/platform/test/access.int.test.ts` and `magic-link.int.test.ts`; `rbac` and `audit-coverage` pass. Related `@bs/domain` suites: 2621 pass, 37 skipped, 10 failures plus 5 files that did not load when run together against one shared container; those five files pass when run one at a time.
- By hand, local: Access page at desktop and 375 px (people, person panel, security events); storefront sign-in button, request and an invalid link; admin link landing page. The new suspend and revoke buttons were not clicked in the browser (covered by tests).
- NOT verified: the admin sign-in page button in a browser (a local session was already signed in); a real e-mail delivery; anything on production; the heavy suites of untouched packages.
- Modern Web Guidance: searched `responsive data table`; reused the shared DataTable (cards on phones), ConfirmDialog, Sheet and Pagination. `legacy-scan` on `Access.tsx`: 0 findings; not run on the other touched folders.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (header, section 12, ADR list)
- [x] ADR 066
- [x] `DEPLOYMENT.md` not needed: no new variable or service
- [x] `progress.md` (in flight)

## Follow-ups and open questions
- **Merge order:** `feat/owner-batch-2026-12-22` holds migrations 0160 and 0161. If this branch merges first, those two would be skipped, so they must merge first or this one's journal entry must be re-stamped.
- The link needs platform e-mail switched on in Super Admin; confirm with "Send test email".
- Later: passkeys, phone sign-in, sign-in charts, security event retention, suspicious sign-in detection.

## Definition of done
Gate as above; tests added; docs updated; no secrets or generated files. Notion: see the session report.
