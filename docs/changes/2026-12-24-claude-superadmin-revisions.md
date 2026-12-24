# Super Admin revisions, invoice PDFs, and email brand name

- **Date:** 2026-12-24
- **Agent:** claude
- **Branch:** `feat/superadmin-revisions`  (merged in #485, 649254dc)
- **Area:** superadmin, platform, worker, web, domain, contracts, db, ui
- **Type:** feature
- **Supersedes:** none

## Summary
The owner's first round of revisions after the redesign (#484), with the issues found on the live site. The list is `docs/SUPERADMIN-REVISIONS.md`. It also fixes platform invoice and credit note PDFs, which had always failed in the packaged API.

## Release note
Emails about your account and plan (sign-in codes, password changes, invitations, billing) now carry our logo, colours and name. In your dashboard, figures at the top of lists are more compact, the page controls under tables are smaller, and Settings, Email branding groups its options into sections you can open and close.

## What changed
- **Invoice and credit note PDFs.** pdfkit loads its fonts by name at run time, and the single-file bundle has no `node_modules`, so every PDF answered 500. `packages/config/build/bundle-node.js` now inlines the fonts for platform and worker, and stops the build if pdfkit changes how it loads them. `apps/platform/test/bundle-pdf.test.ts` renders an invoice from a real bundle.
- **Errors in plain routes** (PDFs, downloads, uploads) are logged and sent to Sentry (`app.onError`). Before, nobody heard of them.
- **Overview:** greeting, figures and charts on the left (70%), Needs attention as a list on the right. No Create store button.
- **Lists:** a Filter button shows the filters below the search; more space in rows; the badge above the plan name.
- **Shared kit, both dashboards:** `MetricCard` in the style of the store Analytics page, smaller `Pagination`, email branding editor with sections.
- **Gateway page:** tabs for webhook deliveries (paged, searchable), plans and settings; badges beside the name say where the gateway is used. `lists.billingWebhooks` replaces `integrations.billingWebhooks`, which stopped at 25 rows for all gateways together.
- **IDs:** apps are BCAID-0001, themes BCTID-0001. Migration `0168_app_theme_numbers` (expand-only) numbers the existing ones; new ones get the next number from a sequence.
- **Marketplace drawer:** Settings and Active stores tabs; one line per store with its domain.
- **Email branding:** brand name, and a logo from the media library. `platformEmailBrand` applies the branding to every email we send; sign-in codes, password emails used none before.
- **Corrected:** raw dates in Needs attention; "Not sold outside India"; File storage state; PayPal without keys; past-due counts; page widths; wording; browser-tab titles; charts have their figures as a table for screen readers.

## Decisions and trade-offs
- The filters still open by themselves when the address already holds one.
- Subscriptions tabs other than All leave out stores queued for deletion, so they agree with the billing summary.
- The brand name is for our own emails. A store's customer emails keep the store's name. The sender name stays in Email settings.

## Verification
- Ran locally: `pnpm typecheck`, lint of the touched packages, `pnpm docs:check`, `@bs/ui` 62 and `@bs/superadmin` 3 tests, `apps/platform/test/bundle-pdf.test.ts` (fails without the fix, passes with it).
- **Real-database suites were not run locally:** Docker's engine did not start on the owner's computer. New tests in `superadmin-lists.int.test.ts` (paged deliveries, numbers, brand name as `app_rw`, past-due tab) are proven by CI on the pull request only.
- Exercised by hand: 21 pages at 375 px, the changed screens at desktop width in light and dark, email sections by keyboard. This used a stand-in API with made-up data, not a signed-in stack.
- After the deploy, on the live site, reading only: three invoice PDFs open, the overview, IDs, paged deliveries and the email branding page show correctly.
- NOT verified: a real email in the new branding, choosing a logo from the media library, saving from the changed screens.
- Modern Web Guidance: `accordion` followed (native `details`, several may stay open). `legacy-scan` of `apps/superadmin/src` and `packages/ui/src`: 0 findings.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (migration 0168, lists contract, bundling)
- [x] ADR: not needed
- [x] `DEPLOYMENT.md`: not needed, no env, port or pipeline change
- [x] `progress.md` (in flight)

## Follow-ups and open questions
- Owner: add PayPal keys or turn it off; set up an authenticator, then require two-factor.
