# 071: The merchant admin has its own theme file

- **Status:** accepted
- **Date:** 2026-12-25

## Context
The owner approved a new look for the merchant admin, based on the free Loopo kit, and wants to change colours and shapes in one place.
`@bs/ui` is shared by the admin, Super Admin and the storefront's account pages.

## Decision
The look lives in `packages/ui/src/styles/themes/merchant.css`, imported only by `apps/admin`. Shared components read new shape tokens
whose defaults keep today's sizes. The admin sign-in screens now follow light and dark, and the store customer's account cards take the
same layout in the store's own colours. Sidebar colours a store has not chosen now follow the theme (light in light mode) instead of always dark.

## Consequences
- Other apps are unchanged, apart from the shared `MetricCard` markup gaining slots.
- "No pill buttons" and the mint accent in the older standards no longer apply to the merchant admin.
- Moving another app to this look means importing the file there and checking its screens.
