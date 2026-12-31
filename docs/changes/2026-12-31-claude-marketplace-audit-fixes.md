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
