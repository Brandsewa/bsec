-- Lookbook app (ADR-079). Expand-only: one tenant table, one more media owner type, one private app.
CREATE TABLE "lookbooks" (
	"tenant_id" uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL,
	"handle" text NOT NULL,
	"kind" text NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lookbooks_tenant_id_uniq" UNIQUE ("tenant_id","id"),
	CONSTRAINT "lookbooks_tenant_handle_uniq" UNIQUE ("tenant_id","handle"),
	CONSTRAINT "lookbooks_kind_chk" CHECK ("kind" in ('looks', 'rail'))
);
--> statement-breakpoint
ALTER TABLE "lookbooks" ADD CONSTRAINT "lookbooks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "lookbooks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "lookbooks" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "lookbooks" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "media_usages" DROP CONSTRAINT "media_usages_owner_type_chk";
--> statement-breakpoint
ALTER TABLE "media_usages" ADD CONSTRAINT "media_usages_owner_type_chk" CHECK ("owner_type" in ('product', 'variant', 'collection', 'category', 'brand', 'page', 'theme', 'store_branding', 'blog_post', 'blog_category', 'lookbook'));
--> statement-breakpoint
INSERT INTO "platform_apps" ("key","name","description","icon","category","visibility","enabled","sort") VALUES
  ('lookbook','Lookbook','Show styled looks and a clothing rail on your store, and let shoppers add the pieces to their cart.','shirt','storefront','private',true,5)
ON CONFLICT ("key") DO NOTHING;
