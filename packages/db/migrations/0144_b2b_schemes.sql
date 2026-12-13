-- Trade schemes: buy N, get M free (plan "Later"). Expand-only: two nullable columns.
ALTER TABLE "price_list_items" ADD COLUMN "free_every" integer;--> statement-breakpoint
ALTER TABLE "price_list_items" ADD COLUMN "free_qty" integer;--> statement-breakpoint
ALTER TABLE "price_list_items" ADD CONSTRAINT "price_list_items_scheme_chk" CHECK (("free_every" IS NULL AND "free_qty" IS NULL) OR ("free_every" >= 1 AND "free_qty" >= 1));
