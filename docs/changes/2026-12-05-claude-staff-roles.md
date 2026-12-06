# Six editable store roles and team management fixes

- **Date:** 2026-12-05
- **Agent:** claude
- **Branch:** `feat/staff-roles` (merged in #382, c8423661; deployed to production, `main` run 47621755217 green)
- **Area:** auth, db, domain, contracts, web API, admin
- **Type:** feature
- **Supersedes:** none

## Summary
Stores had three fixed roles, so anyone doing daily work had to be an admin. There are now six (owner, admin, finance, staff, marketer, developer) and the owner or an admin can tick what each may do (ADR-058, `docs/STAFF-ROLES-PLAN.md`).

## What changed
- New permissions: `orders.cancel`, `inventory.write`, `discounts.read`, `leads.read`, `taxes.read`, `billing.read`.
- The stored role array is authoritative: the `settings.write` catch-all and the `finance.*` top-up are gone for staff and AI apps. Storefront and system contexts keep the catch-all (`context.ts`), because about 30 storefront reads build contexts with `settings.write`.
- Migration `0130_editable_store_roles` (data only): writes explicit permissions into existing roles and creates the missing roles.
- Finance now sees orders and can refund. Return settings need `returns.manage`; plan and billing need `billing.read`.
- Domains: making one primary or removing one needs the owner or admin role.
- Team: role editor, suspend and restore, new invite link, pending invites count against seats, seats rechecked on acceptance, only assignable roles offered.
- Admin menus follow the new permissions; refund, cancel, order status, domain and discount actions are hidden or disabled without permission.

## Decisions and trade-offs
See ADR-058. Developers keep domain add and verify only.

## Verification
Run after merging `origin/main` at 2d13762d (refund approval, GST status):
- `pnpm typecheck`, `pnpm lint` (19/19 each), `pnpm build` (6/6), `pnpm docs:check`: pass.
- Unit tests: auth 16, admin 168, domain fast 869, web 331: pass.
- Domain integration (serial, own Postgres, before the last rebase onto the wishlist merge; CI then ran all shards green on #382): 181 files, 3475 tests, all passed. In the single run two files (`product-export`, `webhook-inbox-retention`) did not load because a Windows worker process crashed; both passed when run alone (7 and 1 tests).
- Migration 0130 ran on a private copy of local dev data (before the merge; the SQL is unchanged apart from the ADR number).
- Browser (local, before the merge): Users screen as owner (role list, select all except finance, save, reset, custom role, own row, keyboard toggle with Space, 375 px without sideways scroll); Marketer menus and a pasted `/orders` link; Developer settings menu and Domains page.
- Found and fixed in the walkthrough: endless loading on pages the role cannot open (now a no-access message), "Create order" shown without permission, "Reset to default" on custom roles, custom roles listed first, Suspend and Remove on your own row.
- Modern Web Guidance: searched checkbox and forms guides (guides were not retrieved); native `fieldset`/`legend` and the shared `Checkbox`; `legacy-scan` of `components/team`, `routes`, `lib`: 0 findings.
- NOT verified: the migration against production-like data; Finance, Staff and Admin in the browser; invite acceptance, suspend and restore in the browser; domain primary/remove buttons with a real custom domain (the demo store has none).

## Docs updated
- [x] `docs/ARCHITECTURE.md` (section 12, package table)
- [x] ADR 058
- [ ] `DEPLOYMENT.md`: not needed
- [x] `progress.md` (in-flight)
- [ ] Notion: not updated

## Follow-ups and open questions
- Migration order: `0130` is dated after `0128`. The migrator silently skips a migration dated earlier than the last applied one, so any other branch's new migration must be dated after `0130`.
- Large refunds (ADR-055 amendment): approval stays with owner and admin; Finance has `orders.refund`, so its large refunds should wait for approval. Covered by that feature's tests, not walked here.
- Not built: invitation email, last-active date, ownership transfer, required two-step sign-in per role, hiding customer contact details, assigning orders to people, merchant-named roles.
- Action hiding covers the main sensitive actions only; other screens still rely on the server to refuse.

## Definition of done
Done: merged in #382 and deployed (the `main` run passed its deploy job). Branch, worktree and stash removed. Not checked live (needs the owner's yes).
