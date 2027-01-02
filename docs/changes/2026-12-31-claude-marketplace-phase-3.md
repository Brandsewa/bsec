# 2026-12-31 · Claude · Marketplace, phase 3: private label

- **Date:** 2026-12-31
- **Agent:** claude
- **Branch:** `feat/marketplace-phase-1` (same branch as phases 1 and 2, not merged yet)
- **Area:** db, domain, contracts, web, admin
- **Type:** feature
- **Supersedes:** none

## Summary
For a private label order the reseller sends brand details and artwork, the seller sends a proof, the reseller approves it and the seller tracks production. The order cannot be dispatched until a proof is approved. Ordering and payment are unchanged B2B.

## What changed
- New page `/apps/marketplace/label/$sellerId/$orderId` for both stores; links from My purchases (reseller) and Selling (seller).
- The publish form asks a private label list for setup fee, production days and label requirements.
- Fulfillment state machine: `assertLabelApproved` blocks dispatch of a private label order without an approved proof.
- Migration `0180_marketplace_private_label`. Files go to the private bucket (`R2_PRIVATE_BUCKET_NAME`), up to 6 per side, PDF, JPG or PNG, 5 MB.

## Decisions taken while building
- The setup fee is information only: the seller adds it to the sales order as an extra charge.
- Each side can change only its own part; the database enforces it, so a seller cannot approve its own proof.
- Approval names the proof version the reseller saw.
- Payment is not tied to proof approval; dispatch is.

## Verification
- `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm test:fast` pass.
- Real database: `marketplace.int.test.ts` (11), `isolation` and `b2b` (2919 together with it), platform `audit-coverage` and `rbac` (122), `packages/db` (56).
- Browser, throwaway local database: the reseller sent a label and approved a proof; the seller saw the order under Selling and started production. Label page at 375 px: no sideways scroll. The proof was added by script.
- **Not checked:** uploading and opening files (no private storage locally; covered by the database test with a stand-in), dark mode, keyboard only, reduced motion.
- **Not done:** no Quality Board task and no Notion rows yet.

## Known gaps
- Sample orders are not built.
- Neither side is notified when the label, proof or decision arrives.
- A new order starts with an empty label; the previous design is not offered again.
- Files replaced by newer ones stay in storage until the store is deleted.
- A design's minimum quantity is the price list's minimum; there is no separate one.

## Release note
Internal only.
