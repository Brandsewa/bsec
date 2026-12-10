-- Form submissions get a short reference and remember the dropdown's label. Expand-only.
-- The default is volatile, so adding the column also gives every existing row its own value (no backfill under RLS).
ALTER TABLE "form_submissions" ADD COLUMN "reference" text DEFAULT upper(substr(md5((gen_random_uuid())::text), 1, 8)) NOT NULL;
--> statement-breakpoint
ALTER TABLE "form_submissions" ADD COLUMN "choice_label" text;
