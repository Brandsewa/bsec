# Invoice: tax split only in the totals, amount in words centred

- **Date:** 2026-12-04
- **Agent:** claude
- **Branch:** `fix/invoice-totals` (merged in #366, ee153dbc)
- **Area:** domain
- **Type:** fix
- **Supersedes:** none

## Summary
Owner feedback on a live invoice: the CGST + SGST percentages show only in the totals, not under each item, and the
amount in words is centred vertically in the total band.

## Verification
Invoice unit and real-database tests; sample rendered and checked by eye. Modern Web Guidance: not applicable.

## Definition of done
No secrets or generated files.
