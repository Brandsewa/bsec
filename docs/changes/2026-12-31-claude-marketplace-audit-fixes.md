# 2026-12-31 · Claude · Marketplace, fixes after the independent audit

- **Date:** 2026-12-31
- **Agent:** claude
- **Branch:** `feat/marketplace-phase-1` (not pushed)
- **Area:** db, domain, contracts, web, admin
- **Type:** fix
- **Supersedes:** none

## Summary
A separate Claude session audited the branch at 04ceb2e4 and found 3 S1, 9 S2 and 5 S3 defects. All 17 are addressed here; the auditor has not retested yet.

## Findings and fixes
| # | Finding | Fix |
|---|---|---|
| F1 | The scheduled dropship job found no store | Stores are listed from `tenants`, then each is read as itself |
| F2 | Leaving a dropship seller hid the money and stock | Leaving waits for parcels, held units and courier money; unfinished pairs stay on both screens; the seller can record that unsold stock went back |
| F3 | Two refunds at once both succeeded | Refunds take the same lock as parcels |
| F4 | A second press recorded a payment twice | Forms clear; a repeated reference is refused |
| F5 | One stopped order blocked all tracking updates | Each parcel is handled on its own; stopped orders are passed over |
| F6 | The seller could ship what the reseller had sent | Such requests are withdrawn |
| F7 | The reseller's product weight set the courier charge | The seller's weight is used |
| F8 | Goods already sent could be held | Refused and not listed; only paid orders since joining are listed |
| F9 | Stock differed after a parcel came back | The reseller is told to add the units back (not automatic, so a return is not counted twice) |
| F10 | Costs hidden before joining | Courier rates, deposit, storage days and label fees are shown |
| F11 | Leaving private label stranded a paid order | Leaving waits for paid orders; the label check covers only orders placed under private label |
| F12 | A suspended seller still took money and parcels | New payments and parcel requests are refused |
| F13 | Two sends at once raised a deadlock | Lock per reseller; each shipment is claimed before it is applied |
| F14 | Later products fell into "Other" | They take the list's category |
| F15 | A reseller could write its company field | Database trigger (migration 0181) |
| F16 | Delivered and Came back acted on one click | Both ask first and state the charge |
| F17 | Republishing wiped terms | The form starts from what is published |

## Decisions the owner may want to change
- Courier rates are the seller's current ones when each parcel is sent, and the profile says so.
- A reseller cannot leave while the seller holds units. The seller releases them once they are sent back.
- A parcel sent within a minute before the reseller ships the same order itself can still go twice.

## Still open (seen by reading, not fixed)
- A partly refunded order still sends the refunded units.
- The same-state courier rate compares state names as text.
- A reseller that left still receives copies of a linked company's orders.

## Verification
- New database tests for F1 to F8, F11 to F13 and F15; none yet for F9, F10, F14, F16 and F17.
- `typecheck`, `lint`, `build`, `docs:check`, `test:fast` pass. Domain marketplace, isolation, B2B and checkout suites 3087, platform audit and role tests 122, db 56. Legacy scan of the admin app: no findings.
- The full domain database suite and the changed screens in a browser were not run again.

## Release note
Internal only.

## Retest of 724c2a4e, and second round of fixes
F11 and F17 were only partly fixed, and there were new faults (N1 to N10). Where this differs from the table above, this is current.

| # | Fix |
|---|---|
| N1 | The scheduled job has the queue, so customers get shipping and delivery emails |
| N2 | Only the reseller can end a hold, by confirming the goods are back |
| N3 | What is owed to a suspended seller can be paid; My sellers shows that seller with a Leave button |
| N4, F11 | Leaving waits for every open order, unpaid ones too. A blocked or left reseller's order can be sent without a proof |
| N5, F17 | Typed terms are kept while switching the way of selling |
| N6 | From an unpublished price list the form picks an unused way, warns before replacing a list and scrolls to itself |
| N7 | The order is marked delivered only when nothing else on it is on its way |
| N8 | A shipment is marked applied only after it is; a run that died is retried after 10 minutes |
| N9 | Units already paid for still ship after a block |
| N10, F9 | A returned parcel offers "Add back to stock" or "Already there", once |
| F16 | A returned parcel shows both courier charges |

### Verification
- `lint`, `build`, `test:fast` pass; domain marketplace, isolation, B2B and checkout suites 3094; platform 122; db 56; legacy scan of the marketplace screens no findings.
- Browser: restock of a returned parcel, the unsold stock dialog, the publish form from both a published and an unpublished list, 375 px.
- Not in a browser: the Leave button for an unlisted seller. The full domain database suite was not run again.

## Second retest (e92d54ea), third round of fixes
| # | Fix |
|---|---|
| R1 | Open orders block leaving for a linked company too, counting orders made since joining |
| R2 | Ending a hold makes the products ordinary again; receiving a later dropship purchase marks them once more |
| R3 | The seller's store gets an audit entry when a reseller ends a hold |
| R4 | The schedule still applies a shipment after the reseller has nothing left to dropship |
| R5 | The chosen price list is kept for each way of selling |
| R6 | The label check follows the reseller whose order it is |
| R7 | The leave message says to get the goods back and confirm it |
| R8 | The database takes a payment report only from a store that joined |

## Third retest (19330148)
R1 to R8 fixed (R5 by reading only). Two new faults:
- **M2 (S4), fixed:** the schedule now also closes a delivered order after the reseller has nothing left to dropship.
- **M1 (S3), warning only:** units taken back share the product with units bought later. The shop counts both, but paid orders go to the seller, who holds only the new ones. The dialog tells the reseller to sell or ship their own units first. Treating their own units as theirs to send is an owner decision.

## M1 decided (owner, 2026-12-31)
A seller is asked only for units it holds and has not already been asked for, oldest order first. The rest of an order is the reseller's to send, and the Dropship tab lists those orders. This replaces the warning-only note above. One request is made per order and seller, so units bought after it are not added to it.

## Check of the split (a25bfe8a) and fixes
| # | Fix |
|---|---|
| A1 | The order page says how many units the seller is sending, and the fulfil dialog starts at the reseller's own |
| A2 | The list names the products |
| A3 | Held stock serves only orders made after it was held |
| A4 | The list says the seller is not sending these, not that it holds too few |
| A5 | Units a suspended seller holds are listed as waiting |
| A6 | A blocked or left pair with nothing held or open becomes ordinary products again |
| A7 | A parcel returned before it reached the order is still recorded as sent |
| A8 | The held stock says how many are set aside for waiting parcels |

Left: an order that the reseller was to send in full can still move to the seller if a cancellation frees stock held before it. "Mark delivered" and bulk actions still send every unit; the order page warns.

Verification: lint, build, `test:fast` pass; marketplace, isolation and B2B suites 3000; platform 122. Browser: order banner, fulfil dialog starting at the reseller's units, partial fulfilment leaving the seller's request in place.

## Partly refunded orders and the suspended seller (B1)
A refund is an amount, so it does not say which units it covers. A partly refunded order (or one with a refund promised) is therefore no longer sent to the seller by itself:
- The order page and the Dropship tab say the seller has not been asked. The reseller chooses the quantity per item, once per order and seller.
- A refund opened after the request, while it is still waiting, withdraws it, and the reseller is asked again.
- New procedure `admin.marketplace.sendRefunded` (`orders.write`, audit `marketplace.refunded_order_sent`).

The order page now also shows units a suspended seller holds, and the fulfil dialog leaves them out.

Left: units the reseller leaves out stay listed as theirs to send. The seller can still ship a waiting parcel in the short time between a refund and the next scheduled run. B2 (a late payment can be left with the reseller) is unchanged.

Verification: typecheck, lint, build, `docs:check`, `test:fast` pass; marketplace 23, isolation 2931, B2B 35, platform audit and RBAC 122. Modern Web Guidance legacy scan of the new component: 0 findings. Not checked in a browser: the new dialog and the new order page notes.

## Audit of 790b38cf (C1 to C8)
| # | Fix |
|---|---|
| C1 | The dialog's grid and rows may shrink; long names wrap and the quantity boxes stay on screen |
| C2 | When refunds (promised or paid) cover the whole order, nothing is asked. The note now says "partial refund" |
| C3 | Held units left out are recorded (`marketplace_dispatches.declined`, migration 0182): not listed as the reseller's to send, not pre-ticked, shown on the order page |
| C4, C6 | Units on an order with a refund stay set aside for it until the reseller chooses |
| C5 | The dialog shows the variant |
| C7 | The send procedure only acts on an order with a refund |
| C8 | The quantity box selects its number on focus |

This replaces "units the reseller leaves out stay listed as theirs to send" above. An order with units left out stays partly fulfilled; the reseller marks it delivered when done. A request withdrawn by a newer refund forgets what was left out and asks again.

Verification: typecheck, lint, build, `docs:check`, `test:fast` pass; marketplace 25, isolation and B2B 2966, db 56, platform audit and RBAC 122; legacy scan 0 findings. The dialog layout (C1, C8) has not been looked at in a browser since the fix.

## Retest of 2d7847e3 (D1 to D3)
| # | Fix |
|---|---|
| D1 | The reseller can send none: the units are recorded as left out and freed. The request row is closed at once, holds no lines and is not shown as a parcel |
| D2 | The dispatch guard covers `declined` (migration 0183) |
| D3 | "Default Title" is not shown in the dialog |

Left, outside this change: the existing "Fulfill items" dialog can overflow with a very long variant name.

Verification: typecheck, lint, build, `docs:check`, `test:fast` pass; marketplace 26, isolation and B2B 2966, db 56, platform audit and RBAC 122; legacy scan 0 findings. Not checked in a browser: the "Send none of these" button.

## Retest of 72ab8eb5 (E1)
**E1, fixed:** each left-out record keeps the refunds that were live when it was made. If one is cancelled or fails, the choice lapses: a waiting request is withdrawn and the units are asked about (or sent) again. No migration.

Left: after a lowered parcel has already been sent, the request cannot be made again (one per order and seller); the remaining units are listed as the reseller's to send, though the seller holds them.

Verification: typecheck, lint, build, `docs:check`, `test:fast` pass; marketplace 27, isolation and B2B 2966, db 56, platform audit and RBAC 122. No screen changed.

## Only stores named in Super Admin (owner, 2026-12-31)
Marketplace was already hidden until a store is added under Super Admin > Marketplace > "Who sees it". Now it also cannot be opened to every store, and removing a store from the list switches it off for that store (`GRANT_ONLY_APPS`).

A removed store's published lists are paused by the worker's next pass, not at once. A removed store can no longer use its Marketplace screens, including shipping dropship parcels and settling courier money, so settle those before removing it.

## Design and function audit (BQA-17, 2027-01-02)

Audit by Antigravity, findings F1 to F5, all fixed.

| # | Fix |
|---|---|
| F1 | A store without the app sees one message with a link to Apps, and no tabs |
| F2 | What is still to do links to its page, names the settings page "GSTIN and FSSAI", and the profile fields share one row |
| F3 | The Open and Manage buttons on Apps no longer raise a console error |
| F4 | Empty states in Find products and Dropship use the same card as the other tabs |
| F5 | The buttons on app cards line up |

Verification: checked in a browser on a temporary local database (a store with the app and one without; 375 px for Selling). Modern Web Guidance legacy scan of the changed folders: no findings. No test was added for these screen changes. Dark mode and keyboard use were not rechecked.

## Second round of the design and function audit (BQA-17, 2027-01-02)

| # | Fix |
|---|---|
| F6 | A join is marked active only after the buyer account in the seller's store is set up; a failure leaves it as a request. Same for joining an open list, and pressing Join again finishes it |
| F7 | The multi-select list is as wide as its button (shared `@bs/ui` component, so every screen that uses it) |
| F8 | Row buttons in Selling and Dropship all have the same bordered style |

Verification: `marketplace.int.test.ts` 29 pass, with a new test for F6. F7 and F8 were not opened in a browser; they are for the retest.
