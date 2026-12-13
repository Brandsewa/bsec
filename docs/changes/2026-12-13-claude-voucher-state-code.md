# Receipt vouchers show the state code

- **Date:** 2026-12-13
- **Agent:** claude
- **Branch:** `fix/voucher-state-code`  (merged in #423, 1c927025)
- **Area:** domain
- **Type:** fix
- **Supersedes:** none

## Summary
The place of supply on receipt and refund vouchers showed the state name without its GST code, which rule 50(i) asks for. It now reads "Maharashtra (27)", using the same helper as the tax invoice. Seen while reading a voucher on the demo store after `fix/b2b-test-defects` was deployed.

## Release note
Internal only. A small correction to vouchers released the same day.

## What changed
- `packages/domain/src/b2b/vouchers.ts`: place of supply uses `stateWithCode`.

## Verification
- Ran: domain typecheck and lint, `b2b.int.test.ts`.
- NOT verified: the voucher after deploy.
- Modern Web Guidance: not applicable.

## Docs updated
- [ ] none needed

## Follow-ups and open questions
- None.

## Definition of done
No secrets or generated files.
