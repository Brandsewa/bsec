-- Minimum order value per B2B price list, in paise; null means none (owner request 2026-12-22). Expand-only.
ALTER TABLE "price_lists" ADD COLUMN "min_order_value" integer;
