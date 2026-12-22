# Platform refunds with credit notes, live billing test plans, payment notice

- **Date:** 2026-12-23
- **Agent:** claude
- **Branch:** `feat/refunds-billing-test` (not merged yet)
- **Area:** db, domain, contracts, web, platform, superadmin, admin
- **Type:** feature
- **Supersedes:** none

## Summary
Preparation for testing live subscriptions: the platform owner can refund platform payments, and test real renewals on two hidden plans without touching the real ones. ADR-068. Guide: `docs/LIVE-BILLING-TEST-GUIDE.md`.

## Release note
You now get a notice when a plan payment is received. If we refund you, it shows under Plan and billing, Invoices, with a credit note to download.

## What changed
- Migration `0165_platform_refunds_billing_test` (expand only).
- Super Admin **Refunds** (`/refunds`) and **Billing test** (`/billing-test`); Platform API `refunds.*`, `billingTest.*`; hourly check of pending refunds; credit note PDFs for staff and the store.
- Invoices record gateway, mode and ids. Checkouts remember the plan chosen (`pending_plan_id`), which also fixes a Cashfree payment not switching the plan.
- Notices `billing_paid`, `billing_refunded`, `platform_billing_paid`.

## Verification
- Ran: typecheck and lint; domain real-database suite 4183 pass, platform 209, quick suites; new `refunds.int.test.ts` (5).
- By hand (local copy of the database): refunds list, a refused gateway refund with its message, billing test screen.
- NOT verified: any real Razorpay, Cashfree or PayPal call (faked in tests); the emails actually arriving.

## Docs updated
- [x] ARCHITECTURE, ADR-068, guide, CHANGELOG

## Follow-ups and open questions
- First use of each gateway's refund call must be in test mode (guide, section B).
