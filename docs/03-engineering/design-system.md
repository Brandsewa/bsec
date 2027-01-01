# Design system

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01.

One design system, `@bs/ui`, for both dashboards and the account pages. Storefronts follow each store's theme.

| For | Read |
|---|---|
| Merchant admin and sign-in look (standing style) | [`MERCHANT-DESIGN-SYSTEM.md`](../MERCHANT-DESIGN-SYSTEM.md) |
| Screen rules for both dashboards | [`admin-ui-standards.md`](../admin-ui-standards.md) |
| Tokens and components | [`design-system.md`](../design-system.md) |

Where they disagree for the merchant admin, the merchant design system wins (for example its 30px controls against the older button sizes).

The short version: tokens only, no hex colours; no native `<select>` or `window.confirm`; no card inside a card; one filled button per screen; every screen works in light and dark and at 375 px.
