# One address field set and one phone field everywhere

- **Date:** 2026-12-25
- **Agent:** claude
- **Branch:** `feat/dec-25-round` (combined pull request, not merged yet); built on `claude/address-phone-fields-06ddb1`
- **Area:** contracts, domain, ui, admin, superadmin, web, worker
- **Type:** feature, fix
- **Supersedes:** none

## Summary
Every address now starts with the country, offers that country's states where it has them, and follows its postal rules.
Every phone field has a country code selector. Fixes a US store being offered only Indian states when creating a customer.
See [ADR-072](../adr/072-shared-address-and-phone-fields.md).

## Release note
Address and phone fields now work the same everywhere. Pick the country first and you get its states or provinces; phone
numbers have a country code selector. Stores outside India can now add customers and orders with their own states and
postal codes.

## Map of address and phone inputs
| Place | Before | Now |
|---|---|---|
| Admin: new customer (also from create order) | Indian states only, free phone | shared fields |
| Admin: customer profile and address dialog | free text state, India default `KA` | shared fields |
| Admin: create order (shipping, billing) | India only | shared fields |
| Admin: B2B company address, B2B create order | free text | shared fields |
| Admin: locations (new, edit) | free text state, 6-digit PIN only | shared fields |
| Admin: store details (address, support phone) | Indian states, free phone | shared fields (store's country) |
| Admin: account profile, billing phone, Delhivery pickup phone | free text | `PhoneInput` |
| Admin: taxes (GST state), shipping zones | own copy of Indian list | shared list (India-only features, unchanged) |
| Super Admin: account, new store owner, message test | free text | `PhoneInput` |
| Storefront: checkout | +91/+1 prefix only; own Indian list | `PhoneField`, country lists, detected country preselected |
| Storefront: account address book | India only | country, list, `PhoneField` |
| Storefront: address correction link | India only | follows the order's country |
| Storefront: register, phone sign-in, quote request | 10-digit India | `PhoneField` |
| Storefront: contact form block, saved forms | free `tel` | `PhoneField` |
| Storefront: B2B delivery address pop-up | free text | country radios, `PhoneField`, state type-ahead |
| Not changed | pincode-only boxes (state pricing, courier rate, segments), payment-card forms | |

## What changed
- `packages/contracts/src/phone.ts`, `src/addresses/` (new, with data); `packages/domain/src/markets/addresses.ts` now
  re-exports them. `apps/admin/src/lib/india.ts` removed; the storefront checkout's list removed.
- `@bs/ui`: `AddressFields`, `PhoneInput`, `CountrySelect`, `RegionField`, `PostalField`.
- Server: numbers given with `+` are stored as `+digits`; customer matching (checkout, admin, import, phone sign-in, guest
  orders) accepts both forms; `customer_addresses.country` is now set by admin saves (it always read `IN` before; no
  migration, the column existed). State is required only where the country has a list; postal code not where there is none.
- `admin.me` returns each store's `country`.
- Operator step for old numbers: `apps/worker/src/normalise-phones.ts` (`STORE_SLUG=... node dist/normalise-phones.js`,
  dry run; `APPLY=1` writes). **It has not been run on any real data.**
- No migrations, env vars or queues.

## Phone readers checked
| Reader | Result |
|---|---|
| Delhivery booking and pickup (`indianPhone`) | already strips `91`; works with `+91` |
| Shiprocket | not touched (hard rule 14) |
| Meta hashing (`hashedPhone`) | digits only, `+91` keeps its code |
| Order tracking lookup, checkout rate limit | compare the last 10 digits |
| Cashfree payment mandate | already strips `+91` |
| Admin and global search | digit search; typing the code will not find an old number saved without one |
| Customer matching, uniqueness, OTP | changed to `phoneVariants` |

## Decisions and trade-offs
- Pure code lives in `contracts`, not only `domain`, so admin and Super Admin need no new dependency on the domain.
- Saved admin addresses marked `IN` on a non-Indian store, without a 6-digit PIN, are shown in the store's country.
- Account-area dropdowns use `SimpleSelect` (lint rule). That loses browser autofill for the state there. Inside the B2B
  pop-up (a native modal) a portal dropdown would open behind it, so it uses radios and an input with a `datalist`.
- `PhoneField` (storefront, `components/forms/`) uses a native `select` for the code, as checkout fields do; the account
  pages reach it through that shared component, outside the path the lint rule covers.
- Country names in the storefront code list are added after mount (server and browser names differ).

## Verification
- Ran: typecheck (contracts, ui, domain, admin, superadmin, web, worker, platform) pass. Lint: no errors (8 warnings in
  web). An earlier version of this record said lint passed when `PhoneField.tsx` then had one error
  (set-state-in-effect); it is fixed and lint was rerun.
- Tests: contracts 63, ui 84, admin 187, superadmin 3, blocks 336, web 340 (with a production build, including the
  product page budget) and the domain unit tests pass. Real database, on a fresh database: phone-backfill plus checkout,
  customers, markets, account and isolation files, 10 files, 2649 tests pass.
- By hand, scratch database, a US store, 375 px and desktop: new customer (saved `+14155552671`, `US`, `CA`), new order,
  checkout (US fields, phone error after leaving the field), contact form block (stored `+14155552671`). No console errors
  on the storefront.
- Fixed during the walk: the phone box clipped its number in narrow columns; the storefront guessed the country from the
  price currency and showed India on a US store (now from the market's own countries).
- NOT verified: keyboard-only and reduced-motion walk; placing an order in a browser (the scratch store takes no
  payments); account address book, B2B pop-up, saved forms and Super Admin screens in a browser; e2e suite.
- Modern Web Guidance: `autofill-address-form`, `forms`. `legacy-scan` of the four source trees: one finding
  (`ime-safe-enter-submit` in admin grid and form builder files this change does not touch), left as it is.

## Docs updated
- [x] `docs/ARCHITECTURE.md`
- [x] ADR 072
- [ ] `DEPLOYMENT.md` / not needed
- [x] `progress.md`, `CHANGELOG.md`

## Follow-ups and open questions
- Owner: run the old-number step per store (dry run first)? Orders' stored delivery JSON keeps the old form either way.
- Owner: is the `PhoneField` native select acceptable for account pages, or should the lint rule name it as an exception?
- The state list countries follow common practice (31 countries); add more in `addresses/regions/`.

## Definition of done
Gate steps above run per package (not the full `pnpm test:heavy`); no secrets or generated files.
