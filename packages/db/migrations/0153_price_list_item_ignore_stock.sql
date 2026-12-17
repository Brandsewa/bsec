-- Quantity override on a price list item (owner request 2026-12-17): buyers on the list may order any quantity of the
-- product, whatever stock the store holds, and the order does not reserve or take stock. Expand-only: a constant default
-- is a metadata change in Postgres.
ALTER TABLE "price_list_items" ADD COLUMN "ignore_stock" boolean DEFAULT false NOT NULL;
