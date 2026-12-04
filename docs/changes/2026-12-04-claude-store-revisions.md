# Store revisions: branding errors, negative margins, header logo, footer, descriptions

- **Date:** 2026-12-04
- **Agent:** claude
- **Branch:** `fix/store-revisions` (merged in #362, `e82e341a`)
- **Area:** domain, blocks, block-editor, web, admin
- **Type:** fix
- **Supersedes:** none

## Summary
Five owner-reported problems. Branding uploads failed with "internal error", negative margins failed validation, the Branding logo never reached the storefront header, and the footer and product descriptions did not lay out as wanted. The sixth item (refund manager) is not part of this change.

## What changed
- Branding image rules now return readable messages (`packages/domain/src/brand-services.ts`); each slot in Settings > Branding shows a hint.
- Margins accept negative values per device (`packages/blocks/src/bricks-layout.ts`); padding rules are unchanged.
- The storefront header receives the Branding logo (`apps/web/src/app/layout.tsx`). It wins over an old header picture; logo text still replaces the logo. The theme builder Header tab and block fields no longer offer a header logo upload. The footer logo picker stays.
- "Columns" footer at 1024 px and up: 30 / 15 each / 25. The newsletter field sits above a full-width Subscribe button.
- The product page no longer shows "About this product". The long description appears only where the merchant places the built-in `long_description` field. The short description stays at the top, with Read more only when it is cut off.

## Decisions and trade-offs
- Existing products that have only a long description show no description until the merchant places the field.
- A real custom field with the key `long_description` wins over the built-in one.

## Verification
- Ran: `pnpm typecheck`, `lint`, `build`, `docs:check` pass. Tests: blocks 319, block-editor 41, admin 166, web fast 328, domain `branding` 56.
- Exercised by hand (local): footer columns and header logo at 1280 px; a product page at 375 px (short description shown, no long description, no sideways scroll, newsletter stacked).
- NOT verified: theme builder header panel, saving a negative margin in the editor, the branding error message in the admin (all need an admin sign-in); the long description placed through each of its three routes in a browser.
- Modern Web Guidance: searched "truncated text read more" (`search-hidden-content`: the clamped short text stays in the DOM). `legacy-scan` is clear for `packages/blocks/src`, `apps/web/src/components/product` and admin settings. `packages/block-editor/src` has one finding (`js/structured-clone`, `section-clipboard.ts:52`) in a file this change does not touch; left as is.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (long description placement)
- [ ] ADR: not needed, no architectural decision
- [ ] `DEPLOYMENT.md` / RUNBOOK: not needed
- [x] `progress.md` (in-flight)

## Follow-ups and open questions
- Refund manager: needs a plan and owner decisions.
- Notion not updated for this change, #358 or #359.

## Definition of done
Gate passes (the full gate runs again on push). Tests added for margins, the header logo, long description and branding messages. No secrets or generated files in the diff.
