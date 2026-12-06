# Staff roles and permissions plan

Decision: [ADR-058](adr/058-editable-store-roles.md). Branch: `feat/staff-roles`. Agent: Claude.

## References
- Shopify roles: https://help.shopify.com/en/manual/your-account/users/roles (predefined roles that can be edited, a protected owner).
- BigCommerce user permissions: https://support.bigcommerce.com/articles/en_US/Knowledge/User-Permissions (presets plus per-permission toggles; high-risk grants limited to the owner).
- Principle used: least privilege; money, access and exports stay with very few people.

## Default access
| Area | Admin | Finance | Staff | Marketer | Developer |
|---|---|---|---|---|---|
| Orders | view, process, cancel, delete, refund | view, refund | view, process, cancel | none | none |
| Products / stock | manage | none | view / manage stock | view | manage |
| Customers | manage | none | manage | segments and leads | none |
| Discounts | manage | none | view | manage | none |
| Content and media | manage | none | none | manage | manage |
| Theme publish | yes | no | no | no | yes |
| Apps, shipping, checkout, branding, storefront | manage | none | none | none | manage |
| Taxes | manage | view | none | none | manage |
| Domains | manage | none | none | none | add and verify |
| Analytics | view | view | none | view | view |
| Finance books | manage | manage | none | none | none |
| Exports | yes | no | no | no | no |
| Team | limited | none | none | none | none |
| Plan and billing | view | none | none | none | none |

Owner holds everything.

## Phases and acceptance criteria
### 1. Permission model and data
- New permissions: `orders.cancel`, `inventory.write` (included in `products.write`), `discounts.read` (included in `discounts.write`), `leads.read` (included in `customers.read`), `taxes.read` (included in `taxes.manage`), `billing.read`.
- Migration writes explicit permissions into existing roles and creates the three new roles for every store; new stores get all six.
- No existing member loses access they had.
- Real-database tests for each default role.

### 2. Role editing
- List roles with member counts, update a role, reset to default. Audited, guard rails from ADR-058 tested.
- Settings > Users > Roles: choose a role, grouped permissions, select all (except finance), per group, clear, reset.

### 3. Admin screens
- Menus, settings sections and action buttons follow permissions. No-access state for pasted links.

### 4. Team management
- Role names and descriptions; admins only offered roles they may assign.
- Seat limit counts pending invites and is checked again on acceptance.
- New invite link (resend), suspend and reactivate.

### Later (not in this branch unless stated in the change record)
- Invitation email and last-active date.
- Ownership transfer with re-authentication (ADR-020 section on ownership).
- Required two-step sign-in per role.
- Hiding customer contact details from roles that see orders.
- Assigning individual orders to a person.
- Several roles per member, and merchant-named roles.

## Coordination
Rebased onto `main` after refund approval and GST status merged (GST took ADR-057, so this is ADR-058). Refund approval stays with owner and admin.
