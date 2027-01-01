# Check Discounts admin UI in a browser (BUILD-10)

- **Date:** 2027-01-01
- **Agent:** antigravity
- **Branch:** `test/discounts-admin-ui` (open, pending Agent Hub verifier approval)
- **Area:** `apps/admin` (discounts list, create, edit, single-use code list, performance report), `analytics`
- **Type:** test
- **Supersedes:** none

## Summary
The Discounts engine and admin screens shipped in PR #243 (`docs/changes/2026-11-07-claude-discounts-engine.md`) without being opened in a browser. This change records a live browser walkthrough of the Discounts admin UI (`BUILD-10`) against the local dev store (`http://localhost:5173` + `http://localhost:3000` + `bsec-dev-postgres-1`) across desktop (`1440×900`) and mobile (`375×812`) viewports.

All five offer types (plus single-use code lists, tiers, edits, and the Performance report) created, loaded, edited, and rendered cleanly with zero page errors and zero horizontal overflow. Several concrete UI/copy bugs and polish items were found and recorded below for follow-up.

## Release note
Internal only. Browser QA check of the merchant Discounts screens with findings recorded.

## What changed
- Added this change record (`docs/changes/2027-01-01-antigravity-discounts-ui-check.md`).
- No production code was modified.
- Six temporary `QA B10` test discounts and five generated `QAB10-*` single-use codes were created during testing and deleted from the local dev database afterwards (original discount count restored to 3).

## Findings

### Functional / copy bugs
1. **Edit page Summary drops tiers (`apps/admin/src/routes/_store/discounts_.$id.tsx`).**
   When a discount has quantity or spend tiers enabled, `/discounts/new` correctly summarizes them (e.g. `Buy 2, get 10% off · Buy 4, get 20% off.`), while `/discounts/$id` renders only the disabled base value (e.g. `15% off.`). Confirmed live on `QAB10PROD`.
2. **Code-list discounts show `"Automatic discount"` in Summary and auto-apply copy (`apps/admin/src/routes/_store/discounts_.$id.tsx`, `discounts_.new.tsx`).**
   When `usesCodeList` is true, the code input is hidden, yet the Summary card renders `{code || "Automatic discount"}` and the Discount card description still reads `"Leave the code empty to apply the discount automatically."`.
3. **Mobile card view omits `storeCurrency` (`apps/admin/src/routes/_store/discounts.tsx`, `renderCard`).**
   Desktop calls `benefit(d, storeCurrency)`, while `renderCard` calls `benefit(d)` and falls back to `"INR"`.
4. **Mobile card code badge is not a link (`apps/admin/src/routes/_store/discounts.tsx`, `renderCard`).**
   On desktop the code badge links to `/discounts/$id`; on 375 px it is a plain `<span>`, requiring the `…` menu to edit.

### Polish / layout issues
5. **Summary card is not sticky on desktop (`discounts_.new.tsx`, `discounts_.$id.tsx`).**
   The form spans 7–9 cards, so Summary and Save scroll out of view while editing lower cards.
6. **Standalone `"Leave out items that are already on sale"` card (`apps/admin/src/components/discount/discount-scope.tsx`).**
   For Buy X get Y and Bundle price, that checkbox renders alone in an untitled card.
7. **Discount code placeholder is uppercased (`discounts_.new.tsx`, `discounts_.$id.tsx`).**
   `"e.g. SUMMER50"` renders as `"E.G. SUMMER50"` due to `uppercase` without `placeholder:normal-case`.
8. **3 KPI cards leave an orphan slot at 375 px (`discounts.tsx`).**
   `grid-cols-2 lg:grid-cols-3` leaves `Total Vouchers` alone on row 2.
9. **Mobile Status tabs clip `"Archived"` at 375 px without a scroll hint (`ScrollTabs` on `/discounts`).**
10. **Summary copy for Buy X get Y and Bundle is generic** (`"Chosen in the offer"` / `"Buy X get Y."` / `"Bundle price."`).
11. **Automated-test note (Base UI Checkbox):** `<input tabindex="-1" type="checkbox" aria-hidden="true" id="discount-tiers"/>` sits offscreen behind the sidebar header; clicking `<label for="…">` works as expected for users.

## Decisions and trade-offs
- Ran against the real local stack (no mocked RPCs) and signed in with the local dev owner account from `.env.dev`.
- Kept this task strictly to testing and recording findings (no code fixes bundled), matching the `BUILD-10` acceptance criteria so fixes can be tracked and verified separately.

## Verification
- **Ran:** live Playwright (`chromium`, headless) walkthrough against `http://localhost:5173` and `http://localhost:3000` (local dev Postgres `bsec-dev-postgres-1`, `demo` tenant):
  - Sign-in flow (`/login`): **PASS**
  - `/discounts` list at 1440 px & 375 px: **PASS** (no horizontal overflow; initial rows=1 empty state, 6 rows after creating QA discounts)
  - `/discounts/new` at 1440 px & 375 px: **PASS** (no horizontal overflow)
  - Create **Amount off products** (percent + tiers + cap + exclude on sale): **PASS** (`200`, Summary shows tiers on create)
  - Create **Amount off order** (fixed ₹250, min ₹1000): **PASS** (`200`)
  - Create **Buy X get Y** (buy 2 get 1 free, auto-add enabled): **PASS** (`200`)
  - Create **Bundle price** (3 for ₹999): **PASS** (`200`)
  - Create **Free shipping** (cap ₹150): **PASS** (`200`)
  - Create **Single-use code list** + `new_customers` audience -> redirect to `/discounts/$id` -> generate 5 `QAB10-*` codes: **PASS** (`200`, 5 codes rendered, 1440 px & 375 px no overflow)
  - Edit & **Performance** card load + save edit for all 5 offer types: **PASS** (`200` on all updates; confirmed Summary tiers bug on `discounts_.$id.tsx`)
  - `/discounts/$id` Buy X get Y at 375 px: **PASS** (no horizontal overflow)
  - `/analytics` Discounts metric: **PASS** (visible)
  - List search `QA B10` at 1440 px & 375 px: **PASS** (6 rows found, no horizontal overflow)
  - Console/network: **0 page errors**; 2 expected unauthenticated requests on initial `/login` load (`401`/`404`). Cleanup via raw `fetch` without `x-store-id` returned `400`, so the 6 test rows and 5 codes were cleaned up directly in local dev Postgres.
- **NOT verified:**
  - Orders that actually redeemed a discount (Performance card tested in empty `"Not used on an order yet."` state; redemption/stats aggregation is covered by `discounts-engine.int.test.ts`).
  - Specific-product picker dialog (`ProductPickerDialog`), tag/customer/segment audience pickers, and CSV download file contents.
  - Dark mode visual inspection.
- **Modern Web Guidance:** not applicable (no UI, CSS, or browser JS code changed in this branch).

## Docs updated
- [ ] `docs/ARCHITECTURE.md` (not needed — no architecture change)
- [ ] ADR (not needed)
- [ ] `DEPLOYMENT.md` / RUNBOOK (not needed)
- [ ] `progress.md` (not needed — tracked in Agent Hub `BUILD-10`)

## Follow-ups and open questions
- Open a follow-up bug/polish task for findings #1–#4 (especially Edit Summary missing tiers, code-list `"Automatic discount"` label, and mobile `storeCurrency` / tap-to-edit link).
- Consider findings #5–#10 as low-priority UX polish.

## Definition of done
- Change record written and follows `docs/changes/TEMPLATE.md`.
- `pnpm docs:check` passes (run before push).
- No secrets, `.env*`, screenshots, or generated files committed.
- Branch `test/discounts-admin-ui` kept open until approved by the Agent Hub verifier.
