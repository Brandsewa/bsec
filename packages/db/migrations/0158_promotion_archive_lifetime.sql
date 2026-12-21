-- Promotions can be archived before they are deleted, and a promotion can be "lifetime free" (owner request 2026-12-21).
-- Expand-only: new nullable/defaulted columns, and the kind checks are widened (no existing row changes).
--   promotions.archived_at              set while a promotion sits in the Archive tab; an archived promotion is always switched off.
--   tenant_promotions.promotion_code    the code at the time of the grant, so history still names it after the promotion is deleted.
--   tenant_promotions.comped_subscription  true when the grant itself moved the store's subscription to "comped" (lifetime free),
--                                       so ending the grant knows to move it back.
ALTER TABLE "promotions" ADD COLUMN "archived_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "tenant_promotions" ADD COLUMN "promotion_code" text;
--> statement-breakpoint
ALTER TABLE "tenant_promotions" ADD COLUMN "comped_subscription" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE "tenant_promotions" tp SET "promotion_code" = p."code" FROM "promotions" p WHERE p."id" = tp."promotion_id";
--> statement-breakpoint
ALTER TABLE "promotions" DROP CONSTRAINT "promotions_kind_chk";
--> statement-breakpoint
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_kind_chk" CHECK ("kind" in ('percent_off', 'free_months', 'lifetime_free'));
--> statement-breakpoint
ALTER TABLE "promotions" DROP CONSTRAINT "promotions_percent_chk";
--> statement-breakpoint
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_percent_chk" CHECK (("kind" = 'percent_off' AND "percent_off" BETWEEN 1 AND 100) OR ("kind" IN ('free_months', 'lifetime_free') AND "percent_off" IS NULL));
--> statement-breakpoint
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_archived_off_chk" CHECK ("archived_at" IS NULL OR "is_active" = false);
--> statement-breakpoint
ALTER TABLE "tenant_promotions" DROP CONSTRAINT "tenant_promotions_kind_chk";
--> statement-breakpoint
ALTER TABLE "tenant_promotions" ADD CONSTRAINT "tenant_promotions_kind_chk" CHECK ("kind" in ('percent_off', 'free_months', 'lifetime_free'));
