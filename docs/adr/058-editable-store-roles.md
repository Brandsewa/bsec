# ADR-058: Six store roles with permissions the merchant can edit

- **Status:** Accepted (owner direction 2026-12-05)
- **Date:** 2026-12-05
- **Plan reference:** `docs/STAFF-ROLES-PLAN.md`; amends ADR-020 and the finance decision D14

## Context
Stores had three fixed roles (owner, admin, finance). Anyone doing daily work had to be an admin, who can refund, delete, export and change domains. The owner asked for Staff, Marketer and Developer roles, refunds for Finance, and permissions the owner or admin can tick and untick per role.

## Decision
1. Six system roles per store: `store_owner`, `store_admin`, `store_finance`, `store_staff`, `store_marketer`, `store_developer`. One role per member.
2. The stored `roles.permissions` array is authoritative for every role except the owner, who always holds everything. The `finance.*` top-up and the `settings.write` catch-all are removed (the "contract" step of ADR-020). A data migration writes the explicit permissions first.
3. Guard rails, enforced in the domain service:
   - The owner role cannot be edited.
   - `payments.manage` is owner only. `staff.manage` may only be held by owner and admin.
   - Only the owner edits the admin role. Admins edit the other four.
   - Nobody can add or remove a permission they do not hold.
4. Developers add and verify domains. Making a domain primary and removing one needs the owner or admin role (a role rule, not a tickable permission).
5. Plan changes and cancellation are owner only; seeing plan and billing is `billing.read`.
6. "Select all" in the editor leaves out finance and locked permissions.
7. Every future permission ships with a data migration that adds it to the system roles that should hold it, because stored arrays are no longer topped up.

## Consequences
- Finance now sees orders, which includes customer contact details.
- A merchant can widen a role (for example give Developer customer access). The editor marks sensitive permissions.
- Role edits are audited and take effect on the next request.

## Alternatives considered
- Unlimited custom roles: more flexible, not asked for; the tables already allow it later.
- Several roles per member (Shopify combines them): needs a membership schema change.
- Keeping the catch-all with per-role "denied" lists: two sources of truth.
