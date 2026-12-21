-- Order adjustments, direction fix (owner decision 2026-12-17). The first version read "add" as a cost and "subtract" as a
-- saving, but merchants think the other way: add is money in (a claim or courier refund), subtract is money out (a cost).
-- The stored amount keeps its meaning (positive = cost to the store); rows entered through the form before this fix were
-- chosen by the merchant's reading, so their sign is turned round, and the books are corrected for them.
-- Rows copied from orders.shipping_adjustment (posted = false, never in the books) were already positive = cost and stay.
-- Each posted row got one entry in the wrong direction; one new entry of twice the amount cancels it and posts the right one.
INSERT INTO "ledger_entries" ("tenant_id", "date", "book", "debit", "credit", "amount", "currency", "source_kind", "source_id", "source_ref", "key", "note")
SELECT a."tenant_id", now(), 'own',
	CASE WHEN a."amount" > 0 THEN 'cash_bank' ELSE 'operating_expense' END,
	CASE WHEN a."amount" > 0 THEN 'operating_expense' ELSE 'cash_bank' END,
	abs(a."amount") * 2, upper(coalesce(t."currency", 'INR')), 'expense', a."id", o."number",
	lower('expense:' || a."id" || ':order-adjustment:direction-fix'),
	'Order adjustment direction corrected (' || a."type" || ')'
FROM "order_adjustments" a
JOIN "orders" o ON o."tenant_id" = a."tenant_id" AND o."id" = a."order_id"
JOIN "tenants" t ON t."id" = a."tenant_id"
WHERE a."posted" = true AND a."amount" <> 0;
--> statement-breakpoint
UPDATE "order_adjustments" SET "amount" = -"amount" WHERE "posted" = true;
