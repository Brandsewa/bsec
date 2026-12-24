# Super Admin: gateway settings button, readable webhook names, empty tabs

- **Date:** 2026-12-24
- **Agent:** claude
- **Branch:** `fix/superadmin-gateway-settings-link`  (merged in #486, ac14fc48)
- **Area:** superadmin, domain, contracts
- **Type:** fix
- **Supersedes:** none

## Summary
Round 2 of the owner's revisions (`docs/SUPERADMIN-REVISIONS.md`). From Integrations, Payment gateways there was no way to reach a gateway's own page.

## Release note
Internal only. Super Admin only.

## What changed
- The drawer of Razorpay, Cashfree and PayPal ends with a Settings button to `/billing/settings/<gateway>`. Stripe says why it has none: we do not charge stores with it.
- Webhook deliveries show a readable name with the gateway's code below it. A status change says which status (`lists.billingWebhooks` returns `detail`). Cashfree's `WEBHOOK` is shown as "Test message".
- An empty tab in a list says that nothing is under it, not that nothing exists at all.

## Decisions and trade-offs
- "Test message" follows Cashfree's behaviour as we know it; the code stays visible below the name.

## Verification
- Ran locally: typecheck and lint of the touched packages, `pnpm docs:check`, `pnpm gate:quick` on push.
- **Real-database suites not run locally** (Docker's engine did not start); the extended test in `superadmin-lists.int.test.ts` is proven by CI on the pull request.
- CI on the pull request and on `main` passed. Checked on the live site after the deploy, reading only: Cashfree's Settings button, its delivery names, the empty Past due tab.
- Exercised by hand at desktop width with a stand-in API and made-up data: the drawer for Razorpay and Stripe, the button, the deliveries list, an empty tab. Not checked at 375 px.
- Modern Web Guidance: no new pattern; existing drawer, button and list reused.

## Docs updated
- [x] `progress.md`, `docs/SUPERADMIN-REVISIONS.md`
- [x] `docs/ARCHITECTURE.md`, ADR, `DEPLOYMENT.md`: not needed

## Follow-ups and open questions
- None.
