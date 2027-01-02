# Product bulk import and export

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01. Moved from `docs/ARCHITECTURE.md`; statements not named in the [issue log](../../ISSUE-LOG.md) were moved as written, not re-verified.

## Product bulk export and import (2026-10-31)

Plan: `docs/PRODUCT-BULK-IO-PLAN.md`. Browser-safe code in `packages/contracts/src/product-bulk-io/` (column registry, row parser, description cleaner); server code in `packages/domain/src/catalog/bulk-io/` (`export.ts` paged export, `import.ts` preview, runs and batch save with skip/update/replace policy, `image-fetch.ts` and `image-guard.ts` SSRF-safe downloader, `import-images.ts` worker task). Table `product_import_runs` (migration 0091) holds progress and up to 1,000 problems per run. Procedures `admin.products.exportRows`, `importPreview`, `importStart`, `importBatch`, `importRun`, `importRuns`. The admin dialogs are in `apps/admin/src/components/product/bulk/`. The primary collection column is optional: a blank or unmatched name imports the product without a collection (live products are saved as drafts, and an update never publishes a product that has no collection); the run lists a notice for each. `Other categories` and `Collections` columns (names or slugs separated by `|` or a comma, manual collections only) are optional the same way: update adds, replace sets, unmatched names are skipped with a notice.
