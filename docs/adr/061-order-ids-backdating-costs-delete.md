# ADR-061: Short order IDs, back-dated orders, order costs, and deleting any archived order

- **Status:** Accepted
- **Date:** 2026-12-08
- **Plan reference:** owner request 2026-12-08. Replaces the refusal checks of ADR-024 section 2 and changes order numbering.

## Context
Sequential order numbers looked like the invoice series in the orders table. Merchants moving to the platform had no way to enter past sales, could not record what an order really cost to fulfil, and could delete only unpaid cancelled orders.

## Decision
1. **Order ID** is the store's optional prefix plus 6 random characters from an alphabet without `0 O 1 I L U`. Uniqueness is checked per store before use. Invoices keep their own financial-year series (ADR-054). Existing orders keep their numbers; auto-generated prefixes are cleared by migration 0133.
2. **Back-dated orders** take an order date that cannot be in the future. Stock is not held unless asked. "Already delivered" writes the delivered state directly, so no customer message is sent. Money is posted on the order date (`orders.paid_on`). Tax uses today's rates and an invoice is dated when it is created.
3. **Order costs** are ordinary expenses with `expenses.order_id`, so ledger, reports and exports need no second path. Profit is computed on read: total less tax and refunds, minus product cost and these expenses.
4. **Delete** needs only that the order is archived (and `orders.delete`). The ledger stays append-only (ADR-022): every entry of the order is reversed. Invoices, refunds, returns and shipments are removed; their numbers and totals go to the audit log and are not reused. Expenses stay, unlinked.

## Consequences
- A deleted order leaves a gap in the invoice series. Indian GST rules expect issued invoices to be retained, so the merchant is warned in the delete dialog and carries that choice.
- Order IDs no longer say which order came first; lists sort by date.
- Anything that adds a table pointing at orders must handle it in `deleteOrders`.

## Alternatives considered
- Keep sequential IDs and only add the invoice column: the two still read alike, and the owner asked for short alphanumeric IDs.
- A separate order-cost table: would need its own ledger posting and report path.
- Soft delete: the owner asked for the order to be gone; the audit log keeps the trace.
