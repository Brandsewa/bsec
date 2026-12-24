-- A shipment may go as several boxes (ADR-068). The existing weight and size columns describe the first box; the others
-- are listed here, each with its own tracking number once booked. Courier-neutral. Expand-only.
ALTER TABLE "courier_bookings" ADD COLUMN "extra_boxes" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "courier_quotes" ADD COLUMN "extra_boxes" jsonb DEFAULT '[]'::jsonb NOT NULL;
