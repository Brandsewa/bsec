# Billing audit fixes, trial statements, Super Admin invoice view and download, tier delete

- **Date:** 2026-12-06
- **Agent:** claude
- **Branch:** `fix/billing-audit-invoices-tiers` (merged in #387, `b1b08b4`)
- **Area:** domain, platform, superadmin, admin, contracts, docs
- **Type:** fix
- **Supersedes:** none

## Summary
An audit of platform billing (read from code) found revenue leaks and wrong numbers. This change fixes the ones with direct impact and adds four owner requests: Razorpay as the default international gateway, no-charge monthly statements for long trials, View and Download for platform invoices in Super Admin, and a Delete action for quota tiers.

## What changed
- **Overdue sweep:** `markOverdueSubscriptionsPastDue` moves an `active` subscription with a gateway id whose paid period ended 3+ days ago (no cancel scheduled) to `past_due`; dunning then limits it. Closes the gap where a lost webhook, or PayPal's one-time orders, left a store on its plan for free forever.
- **Trial statements:** `issueTrialStatements` writes `status = trial`, amount 0, no tax invoices once a trial has run more than 7 days, then every 30 days (own number series `BS-T/yy-yy/nnnnn`, so the GST series stays gapless; one per subscription and month via `provider_payment_id = trial:<sub>:<n>`). They show in the merchant's Invoices tab ("Free trial") and in Super Admin; the PDF says nothing is due.
- **Super Admin invoices:** `GET /api/platform/invoices/:id/pdf` (inline, `?download=1`), View (new tab) and Download links, status filter and paid totals on `/ledger`.
- **Quota tiers:** `quotas.deleteTier` + Delete button. Custom tiers only; XS, S, M, L are refused (plans map to them) and so is any tier with stores. Audited as `quota_tier.deleted`.
- **Gateways:** stores outside India default to Razorpay primary (PayPal backup). PayPal stays selectable.
- **MRR and conversion (Overview):** MRR is per interval (yearly / 12) and per currency (`mrrUsdCents`); conversion compares the same 30-day cohort.
- **Smaller:** dunning email no longer says "Razorpay will retry"; PayPal's generic `verifyWebhookSignature` fails closed; `changeTenantPlan` cancels the gateway subscription it replaces so an old mandate cannot keep charging.
- No migration.

## Decisions and trade-offs
- Trial statements are not GST invoices, so they do not use the BS series. Ask the CA whether a zero-value document is wanted at all.
- INR/USD pricing needed no new structure: each plan already has INR (paise) and optional USD (cents) prices (Super Admin, Plans, edit) and Razorpay USD plans are synced separately. A plan without a USD price still falls back to INR / 80 in several places (`usdCentsOf`, Activate screen); set real USD prices, then that fallback is not used.
- System tiers cannot be deleted; deleting S, M or L would break `tierForPlan`.

## Verification
- Ran: `tsc --noEmit` for contracts, domain, platform, superadmin, admin pass; `pnpm --filter @bs/<pkg> lint` for the same pass.
- Real Postgres (local test DB): new `billing-audit-sweeps.int.test.ts` 4 pass; `platform-billing-*`, `billing-lifecycle`, `b4-billing-webhook`, `quotas-phase3`, `platform-trial-policy`, `trial-expiry` pass; platform `audit-coverage`, `rbac`, `read-endpoints` 149 pass. `platform-billing-gateways` tests updated for the new default.
- `legacy-scan apps/superadmin/src/pages`: 0 findings.
- NOT verified: the Super Admin and Plan and billing screens in a browser, the PDF opening in a new tab against a real session, `pnpm build`, `pnpm docs:check`, the full gate, a real Razorpay USD subscription.
- Modern Web Guidance: plain links with `target="_blank" rel="noopener"` and a native `download` route; no new patterns.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (platform billing paragraph)
- [x] ADR not needed
- [x] `DEPLOYMENT.md` not needed
- [x] `progress.md` In flight

## Follow-ups and open questions
- PayPal still never renews (one-time orders). The overdue sweep now limits those stores; real renewal needs PayPal Subscriptions or a renewal order and pay link.
- No refunds or credit notes in platform billing.
- Notion not updated.
