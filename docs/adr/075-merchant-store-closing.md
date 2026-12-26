# ADR-075: A merchant closes their own store

- **Status:** Accepted
- **Date:** 2026-12-25
- **Plan reference:** PLAN §6.4; owner request 2026-12-25

## Context
Only Super Admin could delete a store (30 days, then an approved purge). A merchant could cancel the subscription but not close the store. The owner wants a self-service close with warnings, no money left unpaid, the data kept at least 90 days, reactivation on any day while it exists, and no automatic deletion.

## Decision
1. **A new tenant state `closed`**, not a flag and not `suspended` or `archived`. `suspended` means "we paused you" (503, temporary, read-only admin); `archived` takes the admin away and releases domains; `deletion_requested` starts a pipeline. None says "the owner closed it and may come back". The lifecycle matrix, the single source of truth, gives it: storefront 503 with a neutral page, no checkout, no marketing jobs, a read-only admin that shows only the closed screen and billing.
2. **503 with `noindex`, no sitemap, feeds or `llms.txt`.** A closed store can be reactivated, so it is not "410 Gone", which tells crawlers the address is finished for good. `noindex` keeps the page out of search results and no `Retry-After` is sent, because no return date is known. `/sitemap.xml`, `/feeds/google.xml` and `/llms.txt` answer 404. On reactivation the pages answer 200 again.
3. **A `tenant_closures` table** (platform-owned, no RLS, no access for `app_rw`) holds who closed, why, the previous state and `retain_until` = closed + 90 days. `tenant_deletions` keeps meaning "deletion". The self-service role `app_saas` writes it and `tenants.status`, as it already does for signup and plan payment.
4. **Only the store owner**, with the store name typed and the account password (the step-up of ADR-049), rate limited. An owner who signs in only with Google or an e-mail code sets a password first.
5. **Money first.** Closing is refused while a renewal failed, a plan invoice is unpaid, or an approved payment is still processing. A trial that ended unpaid owes nothing. Future charges stop: a charging subscription ends at the end of the paid period, an uncharged one at once; if the gateway refuses, the store is not closed.
6. **Reactivation** restores the previous state. If the plan lapsed, the owner picks and pays a plan first. Staff suspend, restore and archive refuse a closed store.
7. **Deletion is never automatic.** After 90 days the store is flagged in Super Admin ("Ready for manual deletion") and the platform owner may approve the existing purge. Super Admin's own delete keeps its 30-day rule, but no route purges a closed store before `retain_until`. The hourly sweep sends e-mails only.

## Consequences
- Every new reader of `tenants.status` must treat `closed` (the lifecycle matrix does it for those that use it).
- Shoppers of a closed store cannot reach their account or digital downloads on that storefront. Payment webhooks are unaffected: they resolve the store from the signed payload.
- A future hard requirement for automatic erasure would need a new decision; nothing here erases.

## Alternatives considered
- A `closed_at` column beside the status: every guard would need a second check.
- Reusing `suspended` with a reason string: wrong status code and message, and billing sweeps reopen "suspended for plan" stores.
- Reusing `deletion_requested` with 90 days: it removes admin access, so the owner could not reactivate or pay.
