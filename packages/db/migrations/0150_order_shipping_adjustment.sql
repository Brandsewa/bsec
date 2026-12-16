-- Shipping adjustment (owner request 2026-12-16): what the courier really cost compared with the shipping the customer
-- paid, for the merchant's own records. Signed, in the store's currency: -2000 on a Rs 100 charge means shipping cost Rs 80.
-- Expand-only: a column with a constant default is a metadata change in Postgres, so existing orders read as 0.
ALTER TABLE "orders" ADD COLUMN "shipping_adjustment" bigint DEFAULT 0 NOT NULL;
