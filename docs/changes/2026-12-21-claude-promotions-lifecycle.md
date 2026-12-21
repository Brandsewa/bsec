# Super Admin promotions: edit, archive, delete, lifetime free, side drawer

- **Date:** 2026-12-21
- **Agent:** claude
- **Branch:** `feat/promotions-lifecycle` (not merged yet)
- **Area:** db, domain, contracts, platform, superadmin
- **Type:** feature
- **Supersedes:** none

## Summary
Super Admin > Promotions could only create a promotion and switch it off. The owner asked for edit, archive and delete (archive first), a "lifetime free" promotion type, and a side drawer instead of the pop-up. Best practice (and the owner's rule) is that terms stores were promised never change, so a promotion is editable only while unused; a used one is switched off, archived, deleted and recreated.

## Release note
Internal only. Super Admin change; merchants are affected only when staff grant a store lifetime free access.

## What changed
- **Edit:** the row menu and a row click open a side drawer (40% wide, the shared `Sheet`). Unused promotion: every field is editable. Used (redeemed or granted at least once): read-only with an explanation; only the on/off switch works. Enforced in `updatePromotion` (domain), not only in the UI.
- **Archive tab:** "Promotions" and "Archived" tabs. Archiving switches the promotion off; an archived promotion cannot be redeemed, granted or edited; Restore brings it back, still off. **Delete** exists only on archived promotions and is refused while a store is still on it. Grants keep their terms and the code (`tenant_promotions.promotion_code`).
- **Lifetime free** (`lifetime_free`): never pays, any plan. Granting (by code at signup or from a store's Billing tab) moves the store's subscription to comped (active, no end, full plan tier) and reopens a store paused only for want of a plan. Cancelling the grant puts the store in the lapsed-trial state (grace period, then paused). Refused for a store paying through a gateway subscription. `subscribeToPlan` refuses a lifetime store ("nothing to pay"). Quotes show the whole term free.
- Platform API: `promotions.update` takes the terms, new `promotions.setArchived` and `promotions.delete` (owner only, audited: `promotion.archived`, `promotion.restored`, `promotion.deleted`). Search shows archived promotions as "archived".
- Migration `0158_promotion_archive_lifetime` (expand only): `promotions.archived_at`, `tenant_promotions.promotion_code` (backfilled), `tenant_promotions.comped_subscription`, kind checks widened, `archived => off` check.
- Files: `packages/domain/src/platform/promotions.ts`, `saas/promotion-math.ts`, `admin/plan-and-billing.ts`, `packages/contracts/src/platform.ts`, `apps/platform/src/app.ts`, `apps/superadmin/src/pages/Promotions.tsx`, `TenantPromotions.tsx`.

## Decisions and trade-offs
- ADR-035 addendum written (lifetime free is the one exception to the 12-month cap; lifecycle rules).
- Lifetime reuses the existing "comped" subscription state instead of a new billing path; the sentinel `ends_at` of 9999-12-31 keeps every `ends_at > now()` check working.
- A used promotion cannot even be renamed (owner rule: edit only if unused).
- Deleting a used promotion is allowed once archived and no store is still on it; history stays on the grants.

## Verification
- Ran: `pnpm --filter` typecheck for db, contracts, domain, platform, superadmin pass; lint domain, platform, superadmin pass.
- Real-database tests: `promotions.int.test.ts` 9 pass (4 new: edit unused vs used, archive and delete, lifetime lifecycle, lifetime refused for a paying store); platform `audit-coverage`, `rbac`, `read-endpoints` 153 pass; billing, signup, owner-account, platform-site suites 54 pass; `promotion-math` unit tests pass.
- Exercised by hand (local dev stack): created a lifetime promotion in the drawer, archived it, saw it in the Archived tab, deleted it with the confirm dialog.
- NOT verified: the used-promotion read-only drawer and edit save in a browser (covered by domain tests only); a lifetime grant through the store's Billing tab in a browser; the merchant admin screens for a comped lifetime store.
- Modern Web Guidance: reused the shared `Sheet` drawer and `DatePicker`; no new browser APIs. Not run separately (no new platform feature).

## Docs updated
- [x] `docs/ARCHITECTURE.md` (migration table, promotions bullet, last verified)
- [x] ADR-035 addendum
- [x] `DEPLOYMENT.md` / RUNBOOK: not needed
- [x] `progress.md`: no milestone item changed

## Follow-ups and open questions
- The merchant billing page has no special "lifetime free" label; a comped store shows as an active plan.

## Definition of done
Gate (typecheck, lint, build, docs:check, tests) per `AGENTS.md` section 4; no secrets or generated files in the diff.
