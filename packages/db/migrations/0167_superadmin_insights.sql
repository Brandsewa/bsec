-- Super Admin redesign (docs/SUPERADMIN-IMPROVEMENT-PLAN.md). Expand-only.
--   platform_daily_metrics  one row per IST day with that day's recurring revenue and store counts, so the Overview can show a trend.
--                           Written by the hourly trial sweep (app_saas); only platform staff read it.
--   tenant_notes.pinned_at  a pinned staff note stays on top of a store's notes.
--   platform_apps           Delhivery's description still said "Test mode only", although a store may use its own live account (ADR-067).
CREATE TABLE "platform_daily_metrics" (
	"day" date PRIMARY KEY NOT NULL,
	"mrr_paise" bigint DEFAULT 0 NOT NULL,
	"mrr_usd_cents" bigint DEFAULT 0 NOT NULL,
	"paid_stores" integer DEFAULT 0 NOT NULL,
	"trial_stores" integer DEFAULT 0 NOT NULL,
	"past_due_stores" integer DEFAULT 0 NOT NULL,
	"free_stores" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
REVOKE ALL ON TABLE "platform_daily_metrics" FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON TABLE "platform_daily_metrics" FROM "app_rw";
--> statement-breakpoint
GRANT ALL ON TABLE "platform_daily_metrics" TO "app_platform";
--> statement-breakpoint
ALTER TABLE "tenant_notes" ADD COLUMN "pinned_at" timestamp with time zone;
--> statement-breakpoint
UPDATE "platform_apps" SET "description" = 'Book parcels with your own Delhivery account, print labels and follow tracking automatically.'
WHERE "key" = 'delhivery' AND "description" = 'Book parcels with your own Delhivery account, print labels and follow tracking automatically. Test mode only.';
