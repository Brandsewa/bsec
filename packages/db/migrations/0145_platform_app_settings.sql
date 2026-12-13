-- Settings of the platform's own mobile apps (name, icon, colours, release log), edited in Super Admin and read by the
-- app build (ADR-064). Platform-level data, no tenant column, so no tenantTable()/forceRlsSql (same exemption as
-- platform_branding). Created EMPTY: absence means the defaults built into the app.
CREATE TABLE IF NOT EXISTS "platform_app_settings" (
  "id" text PRIMARY KEY NOT NULL,
  "settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "version" integer DEFAULT 0 NOT NULL,
  "updated_by" uuid REFERENCES "users"("id") ON DELETE set null,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
REVOKE ALL ON TABLE "platform_app_settings" FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON TABLE "platform_app_settings" FROM "app_rw";
--> statement-breakpoint
GRANT SELECT ON TABLE "platform_app_settings" TO "app_rw";
--> statement-breakpoint
GRANT ALL ON TABLE "platform_app_settings" TO "app_platform";
