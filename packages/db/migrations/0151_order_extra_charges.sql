-- Extra charges on an order (owner request 2026-12-16): packaging, handling or any other named charge a seller adds to a
-- B2B sales order, shown as its own lines below shipping. [{ "label": "Packaging", "amount": 10000 }], money in minor units.
-- They stay inside orders.shipping_total, so tax, invoices and the books treat them exactly like shipping; this column
-- only says how that figure splits. Expand-only: a constant default is a metadata change in Postgres.
ALTER TABLE "orders" ADD COLUMN "extra_charges" jsonb DEFAULT '[]'::jsonb NOT NULL;
