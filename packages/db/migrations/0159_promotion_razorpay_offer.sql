-- Percent-off promotions on Razorpay (owner request 2026-12-22): Razorpay discounts a subscription only through an offer made in
-- its Dashboard (no API), so the promotion records the offer id for each mode. Expand-only.
ALTER TABLE "promotions" ADD COLUMN "razorpay_offer_id_test" text;
--> statement-breakpoint
ALTER TABLE "promotions" ADD COLUMN "razorpay_offer_id_live" text;
