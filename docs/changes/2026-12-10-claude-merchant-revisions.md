# Revisions to the 10 December updates

- **Date:** 2026-12-10
- **Agent:** claude
- **Branch:** `fix/merchant-revisions-dec10` (merged in #399, `a14d4e3`)
- **Area:** domain, web, admin, blocks, block-editor
- **Type:** fix
- **Supersedes:** none (follows `2026-12-10-claude-merchant-updates.md`)

## Summary
The owner's feedback after trying #398. A reused discount code ended in an internal error, quantity levels on "Amount off products" forced a product choice, and the full-width review layout had lost its movement.

## Release note
- Reusing a discount code now tells you which discount already has it.
- "Amount off products" can apply to your entire catalog.
- Shoppers see the percentage beside the discount in the cart and at checkout.
- The full-width reviews layout floats again, with shorter cards. On phones, blog categories open from a picker.

## What changed
- `domain/src/admin/discounts.ts`: `assertCodeFree` on create and edit answers `Conflict` instead of hitting the unique index.
- Discount form: "All products (entire catalog)" under "Choose by".
- Engine and cart expose `percent` (the reached level's; omitted for fixed amounts and when a maximum cut it short). `components/cart/DiscountLabel.tsx`.
- `ReviewsMarquee` grid layout uses the moving wall; one column with every review on narrow screens; body clamped to two lines.
- Multi-select: soft border, no ring after a mouse click, 32 px rows, 14 px boxes.
- `components/blog/MobileJumpMenu.tsx` is shared by the post table of contents and the phone category picker. It replaces the sideways row.

## Decisions and trade-offs
- "All products" is stored as `appliesTo: all`, so it reopens as "Amount off order", and a fixed amount comes off once per order. The form says so.
- Two-line text applies to the full-width layout only; the split layout is unchanged.
- The narrow-screen column repeats the cards in the HTML so that no review is dropped without client script.

## Verification
- `pnpm typecheck` pass. Discount engine, checkout and isolation tests: 2297 pass. Review block and discount label tests pass.
- By hand, local demo store: duplicate code message, checkout percentage, review wall at desktop and 375 px, multi-select, category picker and its bottom bar at 375 px, chips on desktop.
- NOT verified: saving an all-products discount from the form, Safari and Firefox, reduced motion on the new grid wall, production.
- Modern Web Guidance: `content-first-noise-reduction` (disclosure for secondary navigation). Deviation: the picker reuses the existing table-of-contents bar, not a `popover`, because the owner asked for the same design. `legacy-scan` of `apps/web/src/components` and `packages/blocks/src`: 0 findings.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (contact form and review block paragraph)
- [x] `progress.md` (in flight)
- [ ] ADR: not needed
