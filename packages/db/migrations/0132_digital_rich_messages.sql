-- ADR-060: formatted messages and link behaviour for digital deliverables. Expand-only: both columns are nullable or defaulted.
ALTER TABLE "digital_assets" ADD COLUMN "body_rich" jsonb;
--> statement-breakpoint
ALTER TABLE "digital_assets" ADD COLUMN "link_mode" text DEFAULT 'show' NOT NULL;
--> statement-breakpoint
ALTER TABLE "digital_assets" ADD CONSTRAINT "digital_assets_link_mode_chk" CHECK ("link_mode" IN ('show', 'redirect'));
