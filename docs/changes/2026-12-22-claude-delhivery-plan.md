# Delhivery courier app (test mode)

- **Date:** 2026-12-22
- **Agent:** Claude Code
- **Branch:** `feat/delhivery-app` (merged in #469, 366f5a94)
- **Type:** feature
- **Area:** shipping, apps, orders, admin, worker

## Summary

Researched Delhivery and built a first-party courier app: connect an account, register a pickup address, check the charge, book, print a label, request pickup, cancel, and follow tracking. Test host only. The app is seeded private with no stores. Design: [ADR-067](../adr/067-delhivery-courier-app.md), plan: [`docs/DELHIVERY-PLAN.md`](../DELHIVERY-PLAN.md). `AGENTS.md` rule 14 amended by the owner's yes. Migration `0162_delhivery_app` is expand-only.

Existing behaviour changed: order cancel, status revert, delete, manual ship and the shopper's address change are refused while a courier parcel is live or unconfirmed. Stores without the app have no bookings, so nothing changes for them.

## Verification

- `@bs/shipping` tests (connector), `delhivery.int.test.ts` (7, real Postgres, stand-in courier), `isolation.int.test.ts` (2512 passed after merging main), admin `code128.test.ts`.
- Typecheck and lint of the touched packages.
- Walked locally in the browser with a stand-in for Delhivery: install, save account, add pickup address, estimate, book, label, refresh tracking; settings page at 375 px.
- Modern Web Guidance: `forms` and `validate-input-after-interaction`; native `required`, `type`, `inputMode` constraints are used and the browser's own messages shown. `legacy-scan` clear on the touched admin folders. Keyboard-only and reduced-motion were not walked.

Not verified: anything against Delhivery itself (plan section 7), printing on a label printer, barcode scanning with a real scanner, the shopper's tracking page in a browser, the worker sweep in a running worker.

## Open questions

- Going live needs a separate owner decision.
- `privacy` wording shown to merchants is unchanged; the subprocessor list now names Delhivery.

## Release note

Internal only.
