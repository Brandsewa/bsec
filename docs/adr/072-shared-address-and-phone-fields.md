# ADR-072: One source for addresses and phone numbers; numbers carry a country code

- **Status:** Accepted
- **Date:** 2026-12-25
- **Plan reference:** owner request (task log 2026-12-25, item 4); extends ADR-040

## Context
Forms asked for addresses and phones in different ways. The admin offered only Indian states even on a US store, several
screens took a state as free text, the state lists existed in four copies, and phone numbers were saved as bare digits, so
couriers, sign-in and customer matching each assumed India.

## Decision
- The rules and data live in `packages/contracts` (`src/addresses/`, `src/phone.ts`): the admin apps do not depend on the
  domain, and contracts is already what every app and the server share. `@bs/domain/addresses` re-exports them.
- A state or province list exists for the countries whose addresses name one (IN, US, CA, AU and 27 more); elsewhere the
  field is optional free text. Lists beyond IN, US and CA load per country.
- The stored value of a state is the postal code for US, CA and Australia, and the name elsewhere (India: the GST name).
- A phone number is stored as `+<dial code><number>`. Numbers saved before keep their form; every lookup matches all
  forms (`phoneVariants`). Old numbers get a code only through a manual, per-store, dry-run-first operator step, and only
  when they clearly belong to the store's country and no other customer has the same number.
- Data is MIT licensed and committed (`src/addresses/LICENCES.md`).

## Consequences
- A new form must use `AddressFields` / `PhoneInput` (`@bs/ui`) or, on the storefront, `components/forms/PhoneField` and
  `lib/use-regions`.
- A new reader of phone numbers must accept both forms.
- The dial-code table (about 3 KB) ships wherever a phone field does.

## Alternatives considered
- `libphonenumber-js` at run time: exact validation, but far heavier than the storefront budget allows.
- Rewriting every stored number in a migration: it would run on real data at deploy, with no way to look first.
- Storing the country in a new column beside the number: every reader would have to join the two.
