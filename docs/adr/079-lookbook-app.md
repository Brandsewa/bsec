# ADR-079: Lookbook app: one set of looks and rails, shown by two blocks

- **Status:** Accepted
- **Date:** 2026-12-25
- **Plan reference:** extends ADR-009 (block registry), ADR-010 (no merchant code), ADR-043 (apps)

## Context
Stores that sell clothing want to show products as styled looks and as a rail of garments to browse. Merchants cannot add scripts or styles (ADR-010), and the storefront has a tight JavaScript budget.

## Decision
- One first-party app `lookbook` with two blocks: **Lookbook** (`RunwayLookbook`) and **Rail slider** (`RailSlider`). They replaced the first two designs (`Lookbook`, `WardrobeRail`) on 2026-12-26, before the app was released. Private until Super Admin shows it to stores.
- Content is data in one tenant table, `lookbooks`: a name, a kind (`looks` or `rail`) and a validated list of items. A block only names which lookbook to show and picks from fixed options.
- A look is a picture, a title and up to eight of the store's products, each with an optional point on the picture (percentages). A rail item is one product with a side picture, a front picture and an optional back picture.
- Product names, prices, options and stock are read at render time from the catalog, so the block never holds a price.
- The effect is two flat pictures turned and cross-faded with CSS transforms and opacity. There is no 3D model or graphics library. Without a side picture the front one is shown narrow and turned.
- The page is rendered on the server and is usable without script; the behaviour is a client chunk loaded only by pages that have the block. Product pages carry none of it.
- An inactive app renders nothing and the editor does not offer the blocks.

## Consequences
- A third style is another block over the same table.
- Looks and rails change independently of theme publishing; editing one changes every page that shows it.

## Alternatives considered
- Items inside block props: every page would hold its own copy, and the admin would have no place to manage them.
- A 3D renderer: far over the JavaScript budget, and merchants have no 3D models.
