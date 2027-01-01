# Lookbook app

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01. Moved from `docs/ARCHITECTURE.md`; statements not named in the [issue log](../../ISSUE-LOG.md) were moved as written, not re-verified.

## 20c. Lookbook app (ADR-079)

`packages/domain/src/lookbook/service.ts` (admin), `resolveLookbookBlock` in `themes/block-data.ts`, blocks `RunwayLookbook` (looks on a runway carousel) and `RailSlider` (garments on a clothing rail) with views `packages/blocks/src/views-lookbook.tsx`, storefront components `apps/web/src/components/lookbook/` (loaded only where the block is), admin `/apps/lookbook`. The theme editor offers the blocks only while the app is on. `RunwayLookbook` reuses `kind: "looks"` and `RailSlider` reuses `kind: "rail"` in the `lookbooks` table.
