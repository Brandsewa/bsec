# Abandoned cart recovery that works

- **Date:** 2026-12-25
- **Agent:** claude
- **Branch:** `feat/dec-25-round` (combined pull request, not merged yet); built on `claude/cart-recovery-9d2f43`
- **Area:** db, contracts, domain, web, admin, worker
- **Type:** feature
- **Supersedes:** none

## Summary
The recovery switch and delay in Settings > Checkout now work, up to three automatic reminders can be set up, the merchant can write to one shopper or copy their recovery link, and the link brings the cart back on any device. The first commit (`fix(carts): recovery emails respect the store's switch and delay`) is the small fix on its own and can be released without the rest.

## Release note
Abandoned checkout emails now work the way you set them. Turn them on in Settings > Checkout and choose up to three reminders (1 hour, 1 day and 7 days to start), with your own wording and a discount code if you like. In Abandoned checkouts you can also write to one shopper or copy their cart link, and see what the emails brought back.

## What changed
- Sweep reads the store's switch and delay (before: fixed 60 minutes, emailed with the switch off). Runs every 15 minutes.
- Steps with subject, message and discount code; presets 1 hour, 1 day, 7 days; off until switched on; only carts left after that.
- Recovery link `/api/storefront/cart/recover/<signed>`; opt-out page `/cart-reminders/<signed>`; `List-Unsubscribe` one-click.
- Admin: "Send recovery email" and "Copy recovery link" replace the disabled items; "Recovered by email" figure; "Failed" email filter; the outdated "email delivery" notice is gone.
- API `admin.abandonedCheckouts.recoveryLink`, `.messages`, `.sendMessage` (orders.write to send or copy, orders.read to list).
- Migration `0170_cart_recovery` (two tenant tables, `carts.recovered_from_cart_id`). Queue `cart.recovery_email`.

## Decisions and trade-offs
See ADR-074.

## Verification
- The two new sweep tests failed on the old code (2 failed, 8 passed) and pass with the fix.
- `turbo run typecheck` for db, contracts, domain, admin, web: pass. `turbo run lint` for db, contracts, domain, admin, web: pass after removing 8 non-null assertions (web has 8 warnings, no errors).
- Real database: `cart-recovery`, `queue-consumers`, `abandoned-checkouts`, `checkout-place-order`, `checkout-cart-revalidation`, `discount-checkout`, `markets-checkout`, `order-cancel-stock`, `checkout-settings`, plus `email-templates` and `checkout-config`: 95 pass. `isolation` with `abandoned-checkouts`: 2588 pass. Admin `checkout-settings.test.tsx`: 2 pass.
- Modern Web Guidance: `dialog`, `forms`, `copy-button`. The admin dialog is the existing `@bs/ui` `Dialog`; the copy action announces through a toast after the clipboard write resolves. Browser walk on 2026-12-25 (production build of the storefront, admin dev server, throwaway database, all three branches merged locally; Chromium at 1280 px and at 375 px with reduced motion): the three preset reminders save and reload; the message dialog takes focus, sends and closes on Escape; the copied link opened in a new browser profile brings the item back with no email or name on the page; a forged link restores nothing; the stop page confirms. The walk found that phones had no row actions, now fixed. `legacy-scan` on the touched folders: no findings. A second message within five minutes was refused, as intended.
- NOT verified: a real email through SMTP; production CSP build; the worker process end to end.

## Docs updated
- [x] `docs/ARCHITECTURE.md`
- [x] ADR 074
- [ ] `DEPLOYMENT.md`: not needed (no new variable or service)
- [x] `progress.md`

## Follow-ups and open questions
- Email only. A guest who orders from another cart with another email address cannot be linked, so they can still get a reminder.
- Opting out of marketing also stops cart reminders (decided 2026-12-25).
- Recovery by a copied link with no email sent is marked recovered but not counted as "Recovered by email".

## Definition of done
Gate steps run are listed above; no secrets or generated files in the diff.
