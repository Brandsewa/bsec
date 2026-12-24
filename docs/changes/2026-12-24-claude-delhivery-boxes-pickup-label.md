# Delhivery: several boxes per shipment, pickup fix, compact label

- **Date:** 2026-12-24
- **Agent:** claude
- **Branch:** `feat/shipping-and-integrations` (not merged yet)
- **Area:** db, domain, shipping, contracts, admin
- **Type:** feature, fix
- **Supersedes:** none

## Summary
The owner asked for several cartons in one Delhivery shipment, reported pickup requests failing with a wallet error, and reported a label with a stretched logo. Also records that Delhivery is only one courier (ADR-070) and adds the shipping map (`docs/SHIPPING-MAP.md`).

## Release note
You can now send one Delhivery shipment as up to five boxes: give each box its weight and size when creating an order or booking, and print one label per box. The label is compact and laid out like Delhivery's. One pickup request now covers every parcel waiting, and if your Delhivery wallet is too low you are told how much is needed.

## What changed
- "Add another box" on Create order (Delhivery rate) and in the booking dialog.
- Booking sends a multi-package shipment with one tracking number per box; cancel cancels every box and says which Delhivery did not confirm.
- Pickup: counts and marks every booked box waiting at the address (was always 1). Low-wallet refusal explained.
- Label: redrawn; one page per box; SKU, first 4 products, "+ N more SKUs", item total. `admin.delhivery.labelPdf` and `labelPdfLink` removed.
- Migration `0169_courier_boxes` (`extra_boxes` on `courier_bookings` and `courier_quotes`).

## Decisions and trade-offs
- **The wallet check is Delhivery's**, not ours: the error is their reply to the pickup call. It cannot be skipped from our side.
- **The stretched logo came from Delhivery's PDF** (their packing slip `pdf` option), which the label page redirected to. We now always draw our own.
- Amount is printed on the master label only, so cash is not asked for twice.
- ADR-070: courier-neutral data; the service interface refactor waits for a second courier.

## Verification
- Ran: `pnpm typecheck`, shipping tests, `delhivery.int.test.ts` (10 pass, stand-in courier); the full gate result is in the PR.
- Exercised by hand (local, test mode, stand-in courier for seeding): two-box label, booking dialog at desktop and 375 px, Create order box fields.
- NOT verified: anything against Delhivery. **The MPS field names are not in their public reference**; rate for several boxes, pickup acceptance and a printed/scanned label are untested.
- Modern Web Guidance: searched print layout and repeating form rows; followed `forms` (labelled inputs, fieldset per box). `legacy-scan` of both touched folders: 0 findings.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (20a)
- [x] ADR 070
- [ ] `DEPLOYMENT.md` not needed
- [x] `progress.md`, `CHANGELOG.md`, `docs/DELHIVERY-PLAN.md`

## Follow-ups and open questions
- First live multi-box booking: use a prepaid order, check in Delhivery One that it shows as one shipment with all boxes and the charge matches.
- Ask Delhivery for the MPS payload reference.

## Definition of done
Gate and CI per the PR; tests added; docs updated; no secrets or generated files.
