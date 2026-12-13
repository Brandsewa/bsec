# B2B test round: CSV, sales order PDF, buyer screens, Tally, hydration error

- **Date:** 2026-12-13
- **Agent:** claude
- **Branch:** `claude/magical-bose-7b6a31`  (record only; added with `docs/b2b-guide`)
- **Area:** domain, web, admin (no code changed)
- **Type:** test
- **Supersedes:** none

## Summary
Tested the B2B items that had not been tested before. Most were run on the live demo store (brandsewa) on 2026-12-13, about 12:10 to 12:20 IST (06:40 to 06:50 UTC), signed in by the owner. Some edge cases were first run against a throwaway local database (about 12:04 to 12:12 IST); each finding says where it was seen. Another session was fixing other small B2B gaps at the same time, so these results describe the deployed version at the times above.

## Release note
Internal only. A test round; nothing changed for merchants.

## What changed
- No application code. This record only.

## Results by checklist item

| # | Item | Result |
|---|---|---|
| 1 | Price list CSV export and import | **Fail** (D2, D3). Export, row errors for a bad SKU, no change before confirming, and confirmed import all work |
| 2 | Sales order PDF | **Pass with defects** (D5, D6) |
| 3 | Buyer screens at 375 px | **Pass**: no sideways page scroll or console errors on any screen opened (D4 seen here) |
| 4 | Payment reminder email for B2B-0005 | **Pass**: the owner confirmed on 2026-12-13 that it arrived (I did not see the inbox) |
| 5 | Tally XML export | **Pass with a defect** (D7). Well formed; all 8 live vouchers balance. Import into TallyPrime not possible here |
| 6 | React error #418 | **Not reproduced**; cause unconfirmed |

## Defects

### D1. High: claim credit notes carry no GST when "GST breakdown" (`settings.gst_v2`) is off
- **Seen:** local database only. The live demo store has the setting on, and its credit notes correctly carry GST.
- **Steps:** with `settings.gst_v2` off (its seeded default), take a trade order to delivered, raise a claim, accept it.
- **Expected:** the credit note reverses GST in the same proportion as the invoice.
- **Actual:** invoice `INV-2026-27-0001` had taxable 2,372.88 and tax 427.11; its credit note for 33.33 had tax 0. The Tally voucher also has no GST line.
- **Cause (from code):** the flag-off path of `createAdminDraftOrder` stores `taxableValuePaise: null` (`packages/domain/src/admin/orders.ts`, about line 1081); `claimCreditNote` then takes tax as 0 (`packages/domain/src/b2b/claims.ts:77-78`).

### D2. Medium: one bad number rejects the whole CSV with a technical message
- **Seen:** live.
- **Steps:** Price lists > a list > Choose CSV to import, with a row whose Fixed price is `abc` (or negative).
- **Expected:** the preview lists that row with a plain reason, like a bad SKU does.
- **Actual:** no preview. A pop-up reads "Too small: expected number to be >=0 (rows > 0 > fixedPrice)" and the server answers 400 "Input validation failed".
- **Cause:** `cell()` in `apps/admin/src/lib/b2b-price-csv.ts` turns bad text into `-1`, which the API contract rejects before the row checks run.

### D3. Medium: CSV import silently drops or clears settings
- **Seen:** live (test list, since deleted).
- **Steps and actual:**
  - A file with only `SKU, Fixed price` for an item that had minimum 2, step 2 and slab 10:6 previewed as "1 rows are ready" and, on import, removed all three.
  - A slab quantity without a price, `Hidden` = `yse`, and minimum `2.5` were all previewed as ready with no warning. Locally: the half slab is dropped, the word counts as "not hidden" and 2.5 becomes 3.
- **Expected:** missing columns leave values alone, or the preview says what will be cleared; unreadable cells are errors.

### D4. Medium: buyer account shows order times in UTC
- **Seen:** live, `/account/trade/orders`, browser on IST.
- **Actual:** B2B-0007 shows "Dec 13, 2026, 4:13 AM" for `2026-12-13T04:13:29Z`, which is 9:43 AM IST.
- **Cause (from code):** `LocalTime` renders on the server in UTC and `suppressHydrationWarning` keeps that text (`apps/web/src/components/account/LocalTime.tsx`). The component is shared, so other account pages are likely affected (not checked).

### D5. Low: a tall last row of the sales order can split across pages
- **Seen:** local, with a copy of the `row()` code in pdfkit, not through `salesOrderPdf` itself.
- **Steps:** a product name that wraps to about six lines, starting just above y = 760.
- **Actual:** the name moves to page 2 while quantity, rate and amount are placed near the bottom of page 2.
- **Cause:** the page-break check in `packages/domain/src/b2b/sales-order-pdf.ts` ignores the row's height.

### D6. Low: sales order PDF omissions
- No seller GSTIN, even when the store has one (from code); page 2 has no column headings or page number (local, 45 lines). A free-goods line reads as "Rs. 0.00" without the word "Free" (live, B2B-0005).

### D7. Medium: Tally receipt voucher numbers change with the date range
- **Seen:** live.
- **Steps:** Companies > Export for Tally, 01 to 13 Dec, then 13 Dec only.
- **Actual:** the same receipt is `B2B-0005-4` in the first file and `B2B-0005-1` in the second.
- **Expected:** a fixed number per payment, so overlapping imports cannot duplicate or clash.
- **Cause:** the suffix is the row's position in the result (`packages/domain/src/b2b/tally.ts`).

### Cosmetic (live)
- Paste-a-list messages run together ("...as SKU, quantity NOPE-1: no product...").
- The buyer statement shows dates as `2026-12-12`.
- The mini cart drawer still says "Proceed to Checkout" for a trade buyer (the other session is changing this).
- The Ruttl feedback button covers the "Home" tab of the phone bottom bar (third-party widget).

## Hydration error #418
About 20 live page loads as the signed-in buyer (home, listings, product, cart, search, wishlist, about, account and trade pages) logged no #418, and Sentry (read only) shows none in the last 14 days. No cause can be named. One untested guess: a page loaded while a deploy was swapping versions. If it appears again, note the URL and whether a deploy had just run.

## Verification
- Ran (live, built-in browser): the steps above. CSV files were built in the page and handed to the file input; exports were read in the page, so nothing was saved to disk. The PDF of B2B-0005 was read by decoding its text in the page; its layout was judged by eye from locally generated PDFs of the same code.
- Ran (local): a temporary real-database test for the CSV, PDF and Tally edge cases, then deleted with its database container.
- Test data: created price list "Claude test 13 Dec" and deleted it; added one item to the buyer's cart and removed it. No order, claim or payment was created.
- NOT verified: TallyPrime import; the reminder email's wording and link; claim photo upload (not repeated); category pages other than the listings named; signed-out screens.
- Modern Web Guidance: not applicable (no code changed).

## Docs updated
- [ ] `docs/ARCHITECTURE.md` not needed: no code changed
- [ ] ADR not needed
- [ ] `DEPLOYMENT.md` not needed
- [ ] `progress.md` not changed

## Follow-ups and open questions
- Update 13 December 2026: D1 to D7 were fixed in #421.
- Fix D1 first, then D2/D3 together, D4, D7.
- Seen in Sentry, unrelated to B2B: `BSEC-ADMIN-5` (TypeError in the command search, 12 events).
- Notion not updated.

## Definition of done
Test record only: no code, no tests added, no secrets or generated files in the diff.
