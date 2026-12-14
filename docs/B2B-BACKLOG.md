# B2B and related: pending work

Logged 13 December 2026 so it can be picked up later. Guide to the feature: [B2B-GUIDE.md](B2B-GUIDE.md). Delete a row when it is done.

## Deferred features (owner, 13 December 2026)
| # | Item | Note |
|---|---|---|
| D1 | Several shipments for one order | Today one dispatch and one invoice per order (ADR-054) |
| D2 | Replacements for damaged goods | Today a claim can only reduce the amount |
| D3 | Countries other than India | Trade prices are excluded in non-base markets |
| D4 | Carry a claim amount forward to the next order | Today: refund it |
| D5 | Post accepted claims to the Finance ledger | ADR-062 consequences |

## Needs the owner or an accountant
| # | Item |
|---|---|
| O1 | Import an exported Tally file into TallyPrime, on a copy of the company; check a second import updates and does not duplicate |
| O2 | CA: which GST rate freight takes on orders with mixed rates (now the highest) |
| O3 | CA: advances taken by composition-scheme sellers (Notification 66/2017 does not cover them) |
| O4 | CA: what proof to keep that a buyer accepted a credit note |
| O5 | CA: confirm the receipt voucher wording and the 30 November rule for credit notes |
| O6 | Mention B2B on the public pricing page (Super Admin > Plans) |
| O7 | Demo store: B2B-0007 is a purchase order waiting for a sales order |

## Known gaps and unchecked
| # | Item |
|---|---|
| G1 | Payments recorded before 13 December 2026 have no receipt voucher number |
| G2 | New buyer screens not checked by keyboard only or with reduced motion |
| G3 | Emails for receipt confirmation and claim answers not seen in an inbox |
| G4 | A React hydration error (#418) was seen once on the storefront and not reproduced |
| G5 | 13-14 December redesign (PRs 425, 427, 429, 430): on the live store, try cancel, archive and delete, the conversation emails, CSV import, the Tally export pop-up and drafts |
| G6 | The purchase order page fixes (PRs 429, 430) were not exercised on a running store, and PRs 427 to 430 had no Modern Web Guidance scan |
| G7 | Buyers and staff can no longer order from a pasted or uploaded SKU list (removed with the redesign); add it to the pop-up if buyers ask |

## Outside B2B, found on the way
| # | Item | What is known |
|---|---|---|
| X1 | Storefront and platform drop for a few seconds during a deploy | PR 416 fixed the admin. Next step, owner-gated: Coolify health check per app with host `127.0.0.1`, platform first |
| X2 | Deploy job fails with "Failed to connect to server.brandsewa.com" (PRs 411, 414, 419) | Rerunning the failed job works. The owner thinks server restarts during other updates are the usual cause; on 419 no other deploy of ours was running. Again on 14 December (PR 430), after six retries over 4.5 minutes. Every failure is a connect timeout from one runner that a new runner minutes later does not see. Now: 10 retries per runner, then a second runner (`docs/changes/2026-12-14-claude-deploy-second-runner.md`). Cause still open: check the server and Hostinger firewall logs for the printed runner address |
| X3 | Command search TypeError in the admin | Sentry `BSEC-ADMIN-5`: Chrome autofill sends a keydown without a key. Fixed in `docs/changes/2026-12-14-claude-deploy-retry-and-shortcut-fix.md`; resolve in Sentry after it is live |
| X4 | A Dependabot update run failed on 13 December | Review with the next dependency batch |

## Demo store test data (brandsewa)
Company "Sleepy Kart (B2B test)", orders B2B-0001 to B2B-0007, receipt voucher RV-2026-27-0001, extra stock on Dalle 200g, test bank details in Settings > B2B. Remove or ignore when testing again.
