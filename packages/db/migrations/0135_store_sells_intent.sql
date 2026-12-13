-- What the owner sells, asked at signup (docs/SIGNUP-FLOW-PLAN.md). Expand-only: both default to true, so every existing store is unchanged.
ALTER TABLE "store_settings" ADD COLUMN "sells_physical" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE "store_settings" ADD COLUMN "sells_digital" boolean DEFAULT true NOT NULL;
