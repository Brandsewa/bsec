-- What the billing page says about an introductory offer: the flat price, when it ends, and the plan that follows. Expand-only, all nullable.
ALTER TABLE "subscriptions" ADD COLUMN "intro_price_paise" integer;
--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "intro_ends_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "intro_next_plan_code" text;
