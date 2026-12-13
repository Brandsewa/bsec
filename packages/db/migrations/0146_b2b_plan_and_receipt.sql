-- B2B is included from the Growth plan and above (owner decision 2026-12-13), read like custom_fields and ai_access from
-- plans.features, so Super Admin can change plans without code. Stores on other plans keep their B2B data but cannot use it.
UPDATE "plans" SET "features" = "features" || '{"b2b": false}'::jsonb WHERE "code" = 'starter';--> statement-breakpoint
UPDATE "plans" SET "features" = "features" || '{"b2b": true}'::jsonb WHERE "code" IN ('growth', 'pro');--> statement-breakpoint
-- The buyer's confirmation that the goods arrived. Expand-only: two nullable columns on an existing tenant table, so no new RLS.
ALTER TABLE "b2b_orders" ADD COLUMN "received_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "b2b_orders" ADD COLUMN "received_by" uuid;
