-- Reference ids for marketplace apps (BCAID-0001) and themes (BCTID-0001), like stores and products (0062). Expand-only.
-- The number comes from a sequence, so an app added by a later migration and a theme made by staff get the next one by themselves.
CREATE SEQUENCE "platform_apps_app_number_seq";
--> statement-breakpoint
ALTER TABLE "platform_apps" ADD COLUMN "app_number" integer;
--> statement-breakpoint
UPDATE "platform_apps" a SET "app_number" = n.rn FROM (SELECT key, row_number() OVER (ORDER BY sort, key) AS rn FROM "platform_apps") n WHERE a.key = n.key;
--> statement-breakpoint
SELECT setval('platform_apps_app_number_seq', COALESCE((SELECT max("app_number") FROM "platform_apps"), 0) + 1, false);
--> statement-breakpoint
ALTER TABLE "platform_apps" ALTER COLUMN "app_number" SET DEFAULT nextval('platform_apps_app_number_seq');
--> statement-breakpoint
ALTER TABLE "platform_apps" ALTER COLUMN "app_number" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "platform_apps" ADD CONSTRAINT "platform_apps_app_number_uniq" UNIQUE ("app_number");
--> statement-breakpoint
CREATE SEQUENCE "theme_templates_theme_number_seq";
--> statement-breakpoint
ALTER TABLE "theme_templates" ADD COLUMN "theme_number" integer;
--> statement-breakpoint
UPDATE "theme_templates" t SET "theme_number" = n.rn FROM (SELECT id, row_number() OVER (ORDER BY created_at, code) AS rn FROM "theme_templates") n WHERE t.id = n.id;
--> statement-breakpoint
SELECT setval('theme_templates_theme_number_seq', COALESCE((SELECT max("theme_number") FROM "theme_templates"), 0) + 1, false);
--> statement-breakpoint
ALTER TABLE "theme_templates" ALTER COLUMN "theme_number" SET DEFAULT nextval('theme_templates_theme_number_seq');
--> statement-breakpoint
ALTER TABLE "theme_templates" ALTER COLUMN "theme_number" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "theme_templates" ADD CONSTRAINT "theme_templates_theme_number_uniq" UNIQUE ("theme_number");
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "platform_apps_app_number_seq", "theme_templates_theme_number_seq" TO "app_platform";
