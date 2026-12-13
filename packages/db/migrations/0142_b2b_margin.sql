-- B2B price lists can work from MRP (plan section 3.2). Expand-only: one column with a default.
ALTER TABLE "price_lists" ADD COLUMN "method" text DEFAULT 'percent' NOT NULL;--> statement-breakpoint
ALTER TABLE "price_lists" ADD CONSTRAINT "price_lists_method_chk" CHECK ("method" in ('percent', 'margin_mrp'));
