# B2B: open items and their resolution (13 December 2026)

> **Archived 2027-01-01.** History only: status lines and unticked boxes below may be out of date. What exists now: [feature register](../../01-product/feature-register.md).

Status: done and live (#421, #423).

Sources: the test round of 13 December, the GST research (CGST Act as on 31.08.2021 and CGST Rules from CBIC, Notification 66/2017-Central Tax; later amendments from commentary) and Tally/CSV practice from vendor and community pages. A CA should confirm the tax points.

| # | Item | Resolution | Basis |
|---|---|---|---|
| 1 | Claim credit note has no GST when "GST breakdown" is off | Build the note from the tax invoice's own stored lines, so it always reverses what was charged | s.34(1) |
| 2 | Credit note after the time limit | After 30 November following the invoice's financial year, issue it with no GST adjustment | s.34(2) as amended (commentary) |
| 3 | Seller's tax reduces only if the buyer reverses credit | Tell the merchant on the claim to check the buyer accepted the note in IMS | s.34(2) proviso (commentary) |
| 4 | No receipt voucher for advances | Number and provide a receipt voucher for money received before the tax invoice, and a refund voucher when such money is returned | s.31(3)(d), (e); rules 50, 51 |
| 5 | One bad CSV cell rejects the file | Show it as an error on that row, naming the column | |
| 6 | CSV without some columns clears settings | A missing column keeps what is there; a blank cell clears it; the preview says what will be removed | Shopify treats blank cells as removal |
| 7 | Order times shown in UTC | India time on the server, the visitor's own time in the browser | |
| 8 | Tally receipt numbers change with the date range | A fixed number per payment and a fixed remote id per voucher, so a re-import updates instead of duplicating | Tally practitioner reports |
| 9 | Sales order PDF | Seller GSTIN, rows kept whole, headings repeated, page numbers, "Free" on free goods | |
| 10 | Messages and dates | Pasted-list problems one per line; statement dates as "12 Dec 2026" | |
| 11 | Freight on mixed-rate orders | No change: the highest rate on the order never underpays. CA to confirm | s.8, s.15(2)(c) |

Not fixed here: import into TallyPrime (needs TallyPrime); the React error seen once (not reproducible); the command search error in Sentry (not B2B). Deferred by the owner: several shipments per order, replacements, other countries, carrying a claim amount forward, claims in Finance.
