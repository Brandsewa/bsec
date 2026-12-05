-- ADR-057: the seller's GST status when an order was placed, so later changes never alter its invoice. Expand-only.
ALTER TABLE "orders" ADD COLUMN "gst_status" text;
--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_gst_status_chk" CHECK ("gst_status" IS NULL OR "gst_status" IN ('registered', 'unregistered', 'composition'));
