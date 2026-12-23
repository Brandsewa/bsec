# Sign-in code by email replaces the sign-in link

- **Date:** 2026-12-23
- **Agent:** claude
- **Branch:** `feat/email-sign-in-code` (not merged yet)
- **Area:** auth, domain, web, admin
- **Type:** feature
- **Supersedes:** the sign-in link part of `2026-12-22-claude-auth-management.md`

## Summary
Shoppers and store staff now get a 6-digit code by email and type it on the sign-in page, instead of opening a link. Owner request 2026-12-23. ADR-069 decision 4 is updated.

## Release note
You and your shoppers can sign in without a password: choose "Email me a sign-in code", then type the 6-digit code from the email. Accounts protected by an authenticator app still use it.

## What changed
- Staff: Better Auth `emailOTP` (10 minutes, 5 tries, stored hashed, no sign-up). Only asking for a sign-in code and using it are open; the plugin's password-reset and e-mail change endpoints answer 404.
- Shoppers: `customers/email-code.ts`, `action_tokens` purpose `sign_in_code`; only the newest code works.
- Removed the link pages, routes and `/api/public/email-link` (now `/api/public/email-code`). A link already in an inbox stops working.
- The admin button now also shows in the mobile app, since no link has to open in it.
- `AGENTS.md` quick facts: e-mail delivery is live.
- No migration, no new dependency.

## Decisions and trade-offs
A code can be read out to someone who asks for it, which a link resists a little better; the e-mail says never to share it. Six shopper tries per address per 15 minutes means someone could use them up and delay that shopper's code sign-in; the password still works.

## Verification
- Ran: see the pull request for the gate. `apps/platform/test/email-code.int.test.ts`: 8 pass on real Postgres and real Better Auth.
- By hand, local production build of web, admin dev server: admin and shopper each asked for a code, typed it and were signed in (no mail server locally, so a known code was written to the test database).
- NOT verified: a real delivery of the code e-mail; the screens at 375 px; keyboard-only use; the mobile app.
- Modern Web Guidance: `sms-otp-form` (one input, `inputmode="numeric"`, `autocomplete="one-time-code"`, hint above, real form). Its SMS origin line and WebOTP do not apply to e-mail. `legacy-scan`: see the pull request.

## Docs updated
- [x] `docs/ARCHITECTURE.md`, ADR-069, `docs/AUTH-MANAGEMENT-PLAN.md`, `CHANGELOG.md`, `progress.md`, `AGENTS.md` quick facts

## Follow-ups and open questions
- The end-to-end suite has no sign-in by code.

## Definition of done
Gate as in the pull request; tests added; docs updated; no secrets or generated files.
