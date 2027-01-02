# Privacy and personal data

- **Owner:** whoever changes the area; production actions are the owner's.
- **Status:** draft. **Last checked:** 2027-01-01 (against the repository, not against production).

**Roles (draft terms, not lawyer-reviewed):** the merchant decides what is collected and why; Brand Sewa processes it for them.

## What is held

Shopper names, contact details, addresses, orders, sign-in data, consent history; merchant and staff accounts; store customers' form, quote and booking entries.

## Erasure

Deleting a customer removes them, or anonymises them when they have orders, and ends their sessions. Personal data **remains** in some places, including orders and invoices (kept for tax), mail log, newsletter, form submissions and quote requests. Details: [audit findings](../audit/2026-11-A5-A15-findings.md), A12-01.

## Not set yet

How long each kind of data is kept (only some logs are pruned); a named grievance officer; lawyer review of the terms and data agreement.

## Outside services the code and runbooks use

Hostinger (server), Cloudflare (network, storage, bot check), Zoho ZeptoMail (email), Sentry (errors), Better Stack (uptime), Razorpay, Stripe, PayPal, Cashfree (payments, per store or billing), Delhivery (courier), Google (sign-in, app alerts), Supliful and Roastify (supplier apps). The published list, [`subprocessors.md`](../legal/subprocessors.md), does not match this (issue log F18).
