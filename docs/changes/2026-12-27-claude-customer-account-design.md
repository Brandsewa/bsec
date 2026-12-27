# Customer account in the dashboard design

- **Date:** 2026-12-27
- **Agent:** claude
- **Branch:** `feat/superadmin-merchant-style` (merged in #502, 003b4c84; deployed 2026-12-27)
- **Area:** web
- **Type:** feat
- **Supersedes:** none

## Summary
Owner: give the shopper's account the same design as the store admin.

## Release note
Your customers' account area has a new look: a clear menu, an overview with their orders and anything waiting for them, and tidier order and B2B pages.

## What changed
- `app/account/account.css` (scoped to the signed-in account): white menu, rounded grey panel, white cards, card-style table heads, compact controls, segmented tabs.
- Menu grouped into Shopping, Business and Account.
- Dashboard: greeting, four figures (B2B amount due for trade buyers), latest orders and "Needs attention".
- Orders: status tabs. Every page has a title. New loading placeholder.

- Order, sales order and purchase order pages rebuilt in compact sections; the emailed order link keeps its old layout.
- Phones: cards for the B2B order list and statement, menu keeps the open page in view, purchase order pop-up no longer overlaps or runs off the side.

- Phone follow-ups (owner): smaller menu buttons, section switches in the same style, no "Continue shopping", bolder card labels, items not repeated in the tracking card for a single parcel, compact "Create purchase order".

## Decisions and trade-offs
Light only and inside the store's header and footer, with the store's brand colour, as decided before (2026-10-05, 2026-10-20).
"B2B amount due" adds the newest 100 B2B orders.

## Verification
- Ran: see the pull request. Walked the account locally at desktop and phone width with seeded retail and B2B orders.
- NOT verified: keyboard only, the return request and address pop-ups, a real phone, bookings and downloads with data, a store with a dark brand colour.
- Modern Web Guidance: layout and theming only; no new platform feature.

## Docs updated
- [x] this record, `CHANGELOG.md`
- [ ] ADR: not needed

## Follow-ups and open questions
- Independent audit on the Quality Board.

## Definition of done
Gate passes; no secrets or generated files.
