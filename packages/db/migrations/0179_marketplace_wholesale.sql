-- Marketplace, phase 2 (ADR-080): purchases, seller reviews, and the reseller's copies and receipts. Expand-only.
ALTER TABLE "marketplace_listing_products" ADD COLUMN "details" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
CREATE TABLE "marketplace_purchases" (
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE restrict,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"reseller_tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE restrict,
	"b2b_order_id" uuid NOT NULL,
	"number" text NOT NULL,
	"stage" text NOT NULL,
	"grand_total" bigint NOT NULL,
	"lines" jsonb NOT NULL,
	"ordered_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_purchases_order_uniq" UNIQUE ("tenant_id","b2b_order_id")
);
--> statement-breakpoint
CREATE INDEX "marketplace_purchases_reseller_idx" ON "marketplace_purchases" ("reseller_tenant_id","ordered_at");
--> statement-breakpoint
CREATE TABLE "marketplace_reviews" (
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE restrict,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"reseller_tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE restrict,
	"b2b_order_id" uuid NOT NULL,
	"reseller_name" text NOT NULL,
	"rating" integer NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"reply" text,
	"hidden" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"replied_at" timestamp with time zone,
	CONSTRAINT "marketplace_reviews_order_uniq" UNIQUE ("tenant_id","b2b_order_id"),
	CONSTRAINT "marketplace_reviews_rating_chk" CHECK ("rating" between 1 and 5)
);
--> statement-breakpoint
CREATE TABLE "marketplace_imports" (
	"tenant_id" uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"seller_tenant_id" uuid NOT NULL,
	"seller_product_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"variant_map" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_imports_source_uniq" UNIQUE ("tenant_id","seller_tenant_id","seller_product_id")
);
--> statement-breakpoint
CREATE TABLE "marketplace_receipts" (
	"tenant_id" uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"seller_tenant_id" uuid NOT NULL,
	"b2b_order_id" uuid NOT NULL,
	"units" integer NOT NULL,
	"received_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_receipts_order_uniq" UNIQUE ("tenant_id","seller_tenant_id","b2b_order_id")
);
--> statement-breakpoint
ALTER TABLE "marketplace_imports" ADD CONSTRAINT "marketplace_imports_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "marketplace_imports" ADD CONSTRAINT "marketplace_imports_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "products"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "marketplace_receipts" ADD CONSTRAINT "marketplace_receipts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
-- A seller answers a review; it never edits or hides what the reseller wrote.
CREATE FUNCTION marketplace_review_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user NOT IN ('app_platform', 'app_owner') AND (NEW.rating, NEW.body, NEW.hidden, NEW.reseller_tenant_id, NEW.reseller_name, NEW.b2b_order_id, NEW.created_at)
      IS DISTINCT FROM (OLD.rating, OLD.body, OLD.hidden, OLD.reseller_tenant_id, OLD.reseller_name, OLD.b2b_order_id, OLD.created_at) THEN
    RAISE EXCEPTION 'Only the reply can be changed';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER marketplace_reviews_guard BEFORE UPDATE ON "marketplace_reviews" FOR EACH ROW EXECUTE FUNCTION marketplace_review_guard();
--> statement-breakpoint
ALTER TABLE "marketplace_purchases" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_purchases" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_reviews" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_reviews" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_imports" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_imports" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_receipts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_receipts" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "marketplace_imports" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "marketplace_receipts" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "owner" ON "marketplace_purchases" FOR ALL USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "reseller_read" ON "marketplace_purchases" FOR SELECT USING (reseller_tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
-- No owner INSERT or DELETE: a seller can neither write its own reviews nor remove one.
CREATE POLICY "owner_read" ON "marketplace_reviews" FOR SELECT USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "owner_reply" ON "marketplace_reviews" FOR UPDATE USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "listed" ON "marketplace_reviews" FOR SELECT USING (NOT hidden AND nullif(current_setting('app.tenant_id', true), '')::uuid IS NOT NULL);
--> statement-breakpoint
CREATE POLICY "author_read" ON "marketplace_reviews" FOR SELECT USING (reseller_tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "author_write" ON "marketplace_reviews" FOR INSERT WITH CHECK (
  reseller_tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND tenant_id <> reseller_tenant_id AND reply IS NULL AND NOT hidden
  AND EXISTS (SELECT 1 FROM marketplace_purchases p WHERE p.tenant_id = marketplace_reviews.tenant_id AND p.b2b_order_id = marketplace_reviews.b2b_order_id
      AND p.reseller_tenant_id = marketplace_reviews.reseller_tenant_id AND p.stage IN ('delivered', 'closed')));
