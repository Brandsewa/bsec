# Delhivery Test/Live switch

- **Date:** 2026-12-22
- **Agent:** Claude Code
- **Branch:** `feat/delhivery-live` (merged in #470, 939d815b)
- **Type:** feature
- **Area:** shipping, apps, orders, admin

## Summary

Stores can switch their Delhivery app to live, on the owner's decision (accepting that live bookings can cost real money). Test stays the default. Separate tokens, client names and pickup addresses; each parcel stays in the environment it was booked in; warnings on the app page and booking dialog; test labels are marked. `AGENTS.md` rule 14 amended: agents still never enter a live token, book a live parcel or call the live host. Migration `0163_delhivery_environment` adds two columns and replaces two unique constraints on the new pickup table. Design: [ADR-067](../adr/067-delhivery-courier-app.md).

Also closes the docs for #469 (its record's branch line, the old "In flight" line). Its branch and local worktree are kept at the owner's request while they test.

## Verification

- `@bs/shipping` tests, `delhivery.int` 8/8 (includes test and live separation), `isolation.int` 2512/2512, typecheck, lint, docs check.
- Browser, stand-in courier: switched to live with the confirmation, saw the live warning and empty live account.
- Not verified: anything against Delhivery, live or test. The live booking screen and the label were not walked for this change.

## Open questions

- Making the app public lets every store go live. Decide then whether Super Admin needs its own live switch.

## Release note

Internal only.
