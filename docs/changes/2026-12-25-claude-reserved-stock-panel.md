# See what holds reserved stock, and free stock held by cancelled payments

- **Date:** 2026-12-25
- **Agent:** claude
- **Branch:** `feat/dec-25-round` (combined pull request, not merged yet); built on `claude/reserved-stock-panel`
- **Area:** domain, contracts, web, admin
- **Type:** feature
- **Supersedes:** none

## Summary
In Inventory, a Reserved number now opens a side panel listing the holds behind it: order number, customer, quantity, date and hold expiry, linking to the order. Reserved units with no hold are shown as "not linked to an order". While mapping this, a fault was found and fixed: when a shopper cancelled or failed an online payment, the temporary order and its hold were deleted without freeing the units, so they stayed reserved for good.

## Release note
In Inventory, click a reserved number to see which orders are holding that stock. We also fixed a fault where stock could stay reserved after a shopper cancelled an online payment.

## What changed
- `admin.inventory.reservations` (paged; needs products.read and orders.read), `packages/domain/src/admin/reserved-stock.ts`.
- Panel `apps/admin/src/components/inventory/reserved-sheet.tsx`; the Reserved figure is a button for staff who can read orders.
- Fix: `deleteHeldOrder` releases the order's stock before deleting it.

## Decisions and trade-offs
- What reserves stock: checkout and staff or quote orders only, through `reserveInventory`. Refunds, returns and carts do not (checked: no other writer of `inventory_levels.reserved`). Confirming or paying an order moves the units out of on-hand stock, so they leave the list.
- A temporary `PEND-` order is shown as "Online payment in progress" and is not linked.

## Verification
- The held-order test failed before the fix (3 units stayed reserved) and passes after it.
- `turbo run typecheck lint` for contracts, domain, admin, web: pass after one render-purity fix. Real database: `reserved-stock`, `held-order-stock`, `isolation`, `order-cancel-stock`, `queue-consumers` pass (2585 in the combined run before the test file was split; 4 in the two new files).
- Modern Web Guidance (`dialog`, `forms`): the panel is the existing `@bs/ui` `Sheet`; the trigger is a real button with a label.
- Browser walk on 2026-12-25 (production build of the storefront, admin dev server, throwaway database, all three branches merged locally; Chromium at 1280 px and at 375 px with reduced motion): the Reserved figure opens the panel from the keyboard, it lists the order, the payment in progress and the unexplained unit, and closes on Escape; no horizontal scroll. `legacy-scan`: no findings.

## Docs updated
- [x] `docs/ARCHITECTURE.md`
- [ ] ADR: not needed
- [ ] `DEPLOYMENT.md`: not needed
- [x] `progress.md`

## Follow-ups and open questions
- Stock already stuck as reserved by the old fault is not repaired by this change; the panel shows it as "not linked to an order". A one-off correction of production data needs the owner's yes.

## Definition of done
Gate steps run are listed above.

## Stock already stuck in production (not run; owner's yes needed)

**Count, read-only.** Run as `app_platform` (it sees every store) inside a read-only transaction:

```sql
BEGIN TRANSACTION READ ONLY;
WITH held AS (
  SELECT tenant_id, variant_id, location_id, sum(qty) AS held
    FROM inventory_reservations WHERE status = 'active'
   GROUP BY tenant_id, variant_id, location_id
)
SELECT count(*)                                                   AS rows_affected,
       count(DISTINCT l.tenant_id)                                AS stores,
       count(*) FILTER (WHERE l.reserved > coalesce(h.held, 0))   AS rows_too_high,
       coalesce(sum(l.reserved - coalesce(h.held, 0)) FILTER (WHERE l.reserved > coalesce(h.held, 0)), 0) AS units_stuck,
       count(*) FILTER (WHERE l.reserved < coalesce(h.held, 0))   AS rows_too_low
  FROM inventory_levels l
  LEFT JOIN held h USING (tenant_id, variant_id, location_id)
 WHERE l.reserved <> coalesce(h.held, 0);
ROLLBACK;
```

**Safe repair, only after this fix is live** (otherwise new units get stuck again):

1. Owner's yes; take a differential backup with a reason and note the UTC time (`AGENTS.md` section 9, rule 6). Keep the list of affected rows with their old `reserved` value.
2. One short transaction per affected row: `SELECT ... FROM inventory_levels ... FOR UPDATE` first (checkout updates the same row, so it waits), then read the sum of active holds again, and set `reserved` to that sum only if `reserved` is higher. Write one `audit_logs` row with the old and new value. `on_hand` is not touched, so no stock movement is written.
3. Do not change rows that are too low: they mean a different fault and need looking at one by one.
4. Run the count again; `rows_too_high` should be 0.
