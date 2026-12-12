# Agent readiness: audit, real 404s, Google product feed, AI signals

- **Date:** 2026-12-12
- **Agent:** claude
- **Branch:** `feat/agent-readiness` (merged in #406, a5d6180a)
- **Area:** domain, web, docs, scripts
- **Type:** feature
- **Supersedes:** none

## Summary
Adds a store agent readiness checklist and read-only audit script, and fixes what the first audit (ricwell.com) and the plan showed: missing storefront addresses answered 200, menus could link to unpublished policies, and there was no product feed for Google.

## What changed
- A missing product, category, collection, page or policy now answers 404 (`storefront/missing-pages.ts`, evaluate route, middleware).
- `/feeds/google.xml` per store (`storefront/product-feed.ts`).
- `robots.txt` carries `Content-Signal`, restating the merchant's AI crawler switches. The store home sends a `Link` header to `llms.txt`.
- Missing blog posts and categories also answer 404 (signed previews are not checked).
- `llms.txt` states payment options, delivery charges and times, and returns, from the store's settings.
- Settings > SEO health shows the feed address with Merchant Center steps (`productFeed` in `SeoHealthView`).
- The audit script checks the feed (S1).
- Theme and built-in header and footer links to unpublished policies are left out.
- `docs/AGENT-READINESS-CHECKLIST.md`, `docs/AGENT-READINESS-PLAN.md`, `scripts/agent-audit.mjs` and its test, the ricwell audit report.
- No migration, env var or job.

## Decisions and trade-offs
- Owner, 2026-12-12: merchant stores only; `bcom.si` out of scope; skip what is not usable in India.
- The feed has no merchant switch (the plan first said it would): it exposes nothing the product pages do not.
- A preorder with no shipping date is sent as out of stock, because Google requires a date.
- The 404 check is deliberately looser than the pages (base market, fail open), so a doubt never hides a live page.

## Release note
Your store now has a Google product feed; find its address and the setup steps in Settings > SEO health. AI assistants can read your payment, delivery and return terms. Deleted pages report "not found" properly, and links to policies you have not published are hidden.

## Verification
- Ran: see the session report for typecheck, lint, fast and domain integration tests, `pnpm docs:check`, `next build`.
- Exercised on a production build against the local demo store: real addresses 200; missing ones 404 with the store's not-found page (also for RSC requests); feed with 28 items; `Content-Signal` and `Link`; with `settings.policies` on, unpublished policies 404 and no footer links (flag removed afterwards).
- NOT verified: the feed in Merchant Center; a multi-market store; the e2e suite (runs on `main`).
- Admin SEO health card driven in Edge against the local admin: desktop and 375 px (no sideways scroll), copy by keyboard, clipboard holds the feed address.
- Modern Web Guidance: guide `copy-button` (status line outside the button, failure shown, stable `aria-label`); a React click handler is used instead of Invoker Commands. `legacy-scan` of `components/storefront` and admin `settings` run.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (section 9)
- [ ] ADR: not needed; the shopper connection will need one
- [ ] `DEPLOYMENT.md` / RUNBOOK: not needed
- [x] `progress.md` (in flight)

## Follow-ups and open questions
- `http` answers 302 instead of 301: Cloudflare setting, owner's yes needed.
- B4 (Markdown pages), B5 (shopper connection) not built.
- Notion not updated; do it when this is committed.

## Definition of done
Merged in #406 and deployed 2026-12-12.
