-- ADR-060: digital products. Expand-only: every new column has a default or is nullable, so the running release is unaffected.
ALTER TABLE "products" ADD COLUMN "kind" text DEFAULT 'physical' NOT NULL;
--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_kind_chk" CHECK ("kind" IN ('physical', 'digital'));
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "digital_settings" jsonb;
--> statement-breakpoint
ALTER TABLE "store_settings" ADD COLUMN "digital_settings" jsonb;
--> statement-breakpoint
CREATE TABLE "digital_assets" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"variant_id" uuid,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"storage_key" text,
	"filename" text,
	"mime" text,
	"bytes" bigint DEFAULT 0 NOT NULL,
	"sha256" text,
	"url" text,
	"body" text,
	"replaces_asset_id" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "digital_assets_tenant_id_uniq" UNIQUE("tenant_id","id"),
	CONSTRAINT "digital_assets_kind_chk" CHECK ("kind" in ('file', 'link', 'message', 'license')),
	CONSTRAINT "digital_assets_status_chk" CHECK ("status" in ('active', 'archived'))
);
--> statement-breakpoint
CREATE INDEX "digital_assets_tenant_product_idx" ON "digital_assets" ("tenant_id","product_id");
--> statement-breakpoint
CREATE TABLE "digital_entitlements" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"order_item_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"product_id" uuid,
	"variant_id" uuid,
	"product_title" text NOT NULL,
	"variant_title" text,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"download_limit" integer,
	"extra_downloads" integer DEFAULT 0 NOT NULL,
	"downloads_reset_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoke_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "digital_entitlements_tenant_item_uniq" UNIQUE("tenant_id","order_item_id"),
	CONSTRAINT "digital_entitlements_tenant_id_uniq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
CREATE INDEX "digital_entitlements_tenant_customer_idx" ON "digital_entitlements" ("tenant_id","customer_id");
--> statement-breakpoint
CREATE INDEX "digital_entitlements_tenant_order_idx" ON "digital_entitlements" ("tenant_id","order_id");
--> statement-breakpoint
CREATE TABLE "digital_download_events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"entitlement_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"outcome" text NOT NULL,
	"ip_hash" text,
	"user_agent" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "digital_download_events_outcome_chk" CHECK ("outcome" in ('ok', 'limit', 'expired', 'revoked', 'rate_limited'))
);
--> statement-breakpoint
CREATE INDEX "digital_download_events_tenant_ent_asset_idx" ON "digital_download_events" ("tenant_id","entitlement_id","asset_id");
--> statement-breakpoint
CREATE INDEX "digital_download_events_tenant_at_idx" ON "digital_download_events" ("tenant_id","at");
--> statement-breakpoint
CREATE TABLE "digital_license_keys" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"key_ciphertext" text NOT NULL,
	"key_hash" text NOT NULL,
	"key_hint" text NOT NULL,
	"status" text DEFAULT 'available' NOT NULL,
	"entitlement_id" uuid,
	"assigned_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "digital_license_keys_tenant_asset_hash_uniq" UNIQUE("tenant_id","asset_id","key_hash"),
	CONSTRAINT "digital_license_keys_status_chk" CHECK ("status" in ('available', 'assigned', 'revoked'))
);
--> statement-breakpoint
CREATE INDEX "digital_license_keys_tenant_asset_status_idx" ON "digital_license_keys" ("tenant_id","asset_id","status");
--> statement-breakpoint
CREATE INDEX "digital_license_keys_tenant_entitlement_idx" ON "digital_license_keys" ("tenant_id","entitlement_id");
--> statement-breakpoint
ALTER TABLE "digital_assets" ADD CONSTRAINT "digital_assets_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "digital_assets" ADD CONSTRAINT "digital_assets_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "products"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "digital_entitlements" ADD CONSTRAINT "digital_entitlements_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "digital_entitlements" ADD CONSTRAINT "digital_entitlements_order_fk" FOREIGN KEY ("tenant_id","order_id") REFERENCES "orders"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "digital_entitlements" ADD CONSTRAINT "digital_entitlements_item_fk" FOREIGN KEY ("tenant_id","order_item_id") REFERENCES "order_items"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "digital_entitlements" ADD CONSTRAINT "digital_entitlements_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "customers"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "digital_download_events" ADD CONSTRAINT "digital_download_events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "digital_download_events" ADD CONSTRAINT "digital_download_events_entitlement_fk" FOREIGN KEY ("tenant_id","entitlement_id") REFERENCES "digital_entitlements"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "digital_license_keys" ADD CONSTRAINT "digital_license_keys_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "digital_license_keys" ADD CONSTRAINT "digital_license_keys_asset_fk" FOREIGN KEY ("tenant_id","asset_id") REFERENCES "digital_assets"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "digital_assets" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "digital_assets" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "digital_assets" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "digital_entitlements" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "digital_entitlements" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "digital_entitlements" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "digital_download_events" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "digital_download_events" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "digital_download_events" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "digital_license_keys" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "digital_license_keys" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "digital_license_keys" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
-- Quota keys (editable per tier and per store by Super Admin): total private digital storage and the largest single file.
INSERT INTO "quota_definitions" ("key", "description", "unit", "enforcement", "tier_xs", "tier_s", "tier_m", "tier_l")
VALUES
  ('digital_storage_mb', 'Private storage for digital product files', 'MB', 'hard', 1024, 10240, 51200, 51200),
  ('digital_file_mb', 'Max size of one digital product file', 'MB', 'hard', 100, 500, 2048, 2048)
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "quota_tier_limits" ("tier_code", "quota_key", "value")
SELECT "code", 'digital_storage_mb', CASE upper("code") WHEN 'XS' THEN 1024 WHEN 'S' THEN 10240 ELSE 51200 END FROM "quota_tiers"
ON CONFLICT ("tier_code", "quota_key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "quota_tier_limits" ("tier_code", "quota_key", "value")
SELECT "code", 'digital_file_mb', CASE upper("code") WHEN 'XS' THEN 100 WHEN 'S' THEN 500 ELSE 2048 END FROM "quota_tiers"
ON CONFLICT ("tier_code", "quota_key") DO NOTHING;
