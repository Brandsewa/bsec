-- Theme updates that keep a store's changes (owner request 2026-12-22): the theme as installed, and saved copies the store
-- can publish again. Expand-only: a nullable column and a new tenant table.
ALTER TABLE "themes" ADD COLUMN "base" jsonb;
--> statement-breakpoint
CREATE TABLE "theme_copies" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"template_code" text NOT NULL,
	"template_version" integer NOT NULL,
	"tokens" jsonb NOT NULL,
	"pages" jsonb NOT NULL,
	"base" jsonb,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "theme_copies" ADD CONSTRAINT "theme_copies_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "theme_copies_tenant_created_idx" ON "theme_copies" USING btree ("tenant_id","created_at");
--> statement-breakpoint
ALTER TABLE "theme_copies" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "theme_copies" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "theme_copies" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
