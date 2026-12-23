# ADR-068: Platform refunds, and live billing test plans

**Status:** accepted (owner request, 2026-12-23).

## Context
Live platform billing is about to be tested with real money. There was no way to return money, and no way to test renewals without changing the real plans.

## Decisions
1. **A refund never edits an invoice.** `platform_refunds` holds whole or part refunds of any paid platform invoice; a completed one gets a GST credit note from its own gapless series. Anything charged later (recharges, paid apps) only has to raise a platform invoice to be refundable.
2. **Money safety.** The refund is written `pending` under a lock on the invoice before the gateway is called, so refunds can never exceed what was paid. The refund id is the gateway idempotency key. A refusal fails it; an uncertain answer stays pending and is re-checked. Owner only; every request audited. A manual refund records money returned outside a gateway.
3. **A refund does not cancel or change the subscription** unless the owner asks for the cancellation.
4. **Test plans** are two hidden plans, one per Indian gateway, billed every N days, offered only to chosen stores, charged at once. A lock limits live payments to those stores.
5. **Live keys:** the owner has decided to begin live billing tests. The owner alone enters live keys; agents still never handle them (AGENTS.md rule 14).

## Consequences
Cashfree test cycles other than 1 day are not documented by Cashfree. PayPal subscriptions still do not renew. Refund webhooks are not consumed; pending refunds are polled.
