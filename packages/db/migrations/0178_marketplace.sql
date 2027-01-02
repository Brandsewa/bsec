-- Marketplace, phase 1 (ADR-080, ADR-081). Expand-only: six new tables and one private app. Data shared between stores:
-- tenant_id is the owner; other stores read through the policies below. No bypass role serves store requests.
CREATE TABLE "marketplace_categories" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
INSERT INTO "marketplace_categories" ("code","name","sort") VALUES
  ('food','Food and grocery',1),('beverages','Tea, coffee and drinks',2),('beauty','Beauty and personal care',3),
  ('health','Health and wellness',4),('apparel','Clothing and footwear',5),('accessories','Jewellery and accessories',6),
  ('home','Home and kitchen',7),('electronics','Electronics',8),('crafts','Handicrafts and gifts',9),('other','Other',99);
--> statement-breakpoint
REVOKE ALL ON TABLE "marketplace_categories" FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON TABLE "marketplace_categories" FROM "app_rw";
--> statement-breakpoint
GRANT SELECT ON TABLE "marketplace_categories" TO "app_rw";
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "marketplace_categories" TO "app_platform";
--> statement-breakpoint
CREATE TABLE "marketplace_sellers" (
	"tenant_id" uuid PRIMARY KEY NOT NULL REFERENCES "tenants"("id") ON DELETE restrict,
	"display_name" text NOT NULL,
	"about" text DEFAULT '' NOT NULL,
	"city" text DEFAULT '' NOT NULL,
	"state" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"reason" text,
	"store_number" integer NOT NULL,
	"fssai_number" text,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_at" timestamp with time zone,
	"reviewed_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_sellers_status_chk" CHECK ("status" in ('pending', 'approved', 'rejected', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE "marketplace_listings" (
	"tenant_id" uuid NOT NULL REFERENCES "marketplace_sellers"("tenant_id") ON DELETE cascade,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"price_list_id" uuid NOT NULL,
	"mode" text NOT NULL,
	"join_policy" text DEFAULT 'open' NOT NULL,
	"status" text DEFAULT 'published' NOT NULL,
	"terms" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"min_order_value" integer,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_listings_tenant_id_uniq" UNIQUE ("tenant_id","id"),
	CONSTRAINT "marketplace_listings_mode_uniq" UNIQUE ("tenant_id","mode"),
	CONSTRAINT "marketplace_listings_price_list_uniq" UNIQUE ("tenant_id","price_list_id"),
	CONSTRAINT "marketplace_listings_mode_chk" CHECK ("mode" in ('wholesale', 'private_label', 'dropship')),
	CONSTRAINT "marketplace_listings_join_chk" CHECK ("join_policy" in ('open', 'request')),
	CONSTRAINT "marketplace_listings_status_chk" CHECK ("status" in ('published', 'unpublished'))
);
--> statement-breakpoint
ALTER TABLE "marketplace_listings" ADD CONSTRAINT "marketplace_listings_price_list_fk" FOREIGN KEY ("tenant_id","price_list_id") REFERENCES "price_lists"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
CREATE TABLE "marketplace_listing_products" (
	"tenant_id" uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"listing_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"category_code" text DEFAULT 'other' NOT NULL REFERENCES "marketplace_categories"("code"),
	"title" text NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"image_url" text,
	"in_stock" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_listing_products_tenant_id_uniq" UNIQUE ("tenant_id","id"),
	CONSTRAINT "marketplace_listing_products_uniq" UNIQUE ("tenant_id","listing_id","product_id"),
	CONSTRAINT "marketplace_listing_products_listing_fk" FOREIGN KEY ("tenant_id","listing_id") REFERENCES "marketplace_listings"("tenant_id","id") ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX "marketplace_listing_products_category_idx" ON "marketplace_listing_products" ("category_code");
--> statement-breakpoint
CREATE TABLE "marketplace_listing_prices" (
	"tenant_id" uuid NOT NULL,
	"listing_id" uuid NOT NULL,
	"listing_product_id" uuid PRIMARY KEY NOT NULL,
	"from_price" bigint NOT NULL,
	"min_qty" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "marketplace_listing_prices_product_fk" FOREIGN KEY ("tenant_id","listing_product_id") REFERENCES "marketplace_listing_products"("tenant_id","id") ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE "marketplace_memberships" (
	"tenant_id" uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"reseller_tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE restrict,
	"listing_id" uuid NOT NULL,
	"mode" text NOT NULL,
	"status" text NOT NULL,
	"reseller_name" text NOT NULL,
	"reseller_gstin" text,
	"reseller_state" text DEFAULT '' NOT NULL,
	"contact_name" text DEFAULT '' NOT NULL,
	"contact_email" text NOT NULL,
	"company_id" uuid,
	"created_company" boolean DEFAULT false NOT NULL,
	"terms_accepted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_memberships_pair_uniq" UNIQUE ("tenant_id","reseller_tenant_id"),
	CONSTRAINT "marketplace_memberships_self_chk" CHECK ("tenant_id" <> "reseller_tenant_id"),
	CONSTRAINT "marketplace_memberships_status_chk" CHECK ("status" in ('requested', 'active', 'rejected', 'blocked', 'left')),
	CONSTRAINT "marketplace_memberships_listing_fk" FOREIGN KEY ("tenant_id","listing_id") REFERENCES "marketplace_listings"("tenant_id","id") ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX "marketplace_memberships_reseller_idx" ON "marketplace_memberships" ("reseller_tenant_id");
--> statement-breakpoint
-- Only Super Admin approves a seller, and only Super Admin lifts a suspension.
CREATE FUNCTION marketplace_seller_status_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user NOT IN ('app_platform', 'app_owner') THEN
    IF TG_OP = 'INSERT' AND NEW.status <> 'pending' THEN
      RAISE EXCEPTION 'A new marketplace seller starts as pending';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status AND (NEW.status <> 'pending' OR OLD.status = 'suspended') THEN
      RAISE EXCEPTION 'Only platform staff change a marketplace seller status';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER marketplace_sellers_status_guard BEFORE INSERT OR UPDATE ON "marketplace_sellers" FOR EACH ROW EXECUTE FUNCTION marketplace_seller_status_guard();
--> statement-breakpoint
ALTER TABLE "marketplace_sellers" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_sellers" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_listings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_listings" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_listing_products" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_listing_products" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_listing_prices" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_listing_prices" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_memberships" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_memberships" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "owner" ON "marketplace_sellers" FOR ALL USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "listed" ON "marketplace_sellers" FOR SELECT USING (status = 'approved' AND nullif(current_setting('app.tenant_id', true), '') IS NOT NULL);
--> statement-breakpoint
CREATE POLICY "owner" ON "marketplace_listings" FOR ALL USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "listed" ON "marketplace_listings" FOR SELECT USING (status = 'published' AND EXISTS (SELECT 1 FROM marketplace_sellers s WHERE s.tenant_id = marketplace_listings.tenant_id AND s.status = 'approved'));
--> statement-breakpoint
CREATE POLICY "owner" ON "marketplace_listing_products" FOR ALL USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
-- The subquery is itself filtered by the listing policies, so only published listings of approved sellers pass.
CREATE POLICY "listed" ON "marketplace_listing_products" FOR SELECT USING (EXISTS (SELECT 1 FROM marketplace_listings l WHERE l.tenant_id = marketplace_listing_products.tenant_id AND l.id = marketplace_listing_products.listing_id));
--> statement-breakpoint
CREATE POLICY "owner" ON "marketplace_listing_prices" FOR ALL USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "open_or_member" ON "marketplace_listing_prices" FOR SELECT USING (EXISTS (
  SELECT 1 FROM marketplace_listings l
   WHERE l.tenant_id = marketplace_listing_prices.tenant_id AND l.id = marketplace_listing_prices.listing_id AND l.status = 'published'
     AND (l.join_policy = 'open' OR EXISTS (
       SELECT 1 FROM marketplace_memberships m
        WHERE m.tenant_id = l.tenant_id AND m.listing_id = l.id AND m.status = 'active'
          AND m.reseller_tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid))));
--> statement-breakpoint
CREATE POLICY "seller" ON "marketplace_memberships" FOR ALL USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "reseller_read" ON "marketplace_memberships" FOR SELECT USING (reseller_tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "reseller_join" ON "marketplace_memberships" FOR INSERT WITH CHECK (
  reseller_tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND company_id IS NULL AND NOT created_company
  AND EXISTS (SELECT 1 FROM marketplace_listings l WHERE l.tenant_id = marketplace_memberships.tenant_id AND l.id = marketplace_memberships.listing_id
      AND l.mode = marketplace_memberships.mode AND (marketplace_memberships.status = 'requested' OR (marketplace_memberships.status = 'active' AND l.join_policy = 'open'))));
--> statement-breakpoint
CREATE POLICY "reseller_change" ON "marketplace_memberships" FOR UPDATE
  USING (reseller_tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND status <> 'blocked')
  WITH CHECK (reseller_tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND (status IN ('requested', 'left')
    OR (status = 'active' AND EXISTS (SELECT 1 FROM marketplace_listings l WHERE l.tenant_id = marketplace_memberships.tenant_id
          AND l.id = marketplace_memberships.listing_id AND l.mode = marketplace_memberships.mode AND l.join_policy = 'open'))));
--> statement-breakpoint
INSERT INTO "platform_apps" ("key","name","description","icon","category","visibility","enabled","sort") VALUES
  ('marketplace','Marketplace','Sell your B2B price lists to other stores, or find sellers to buy from.','store','sales','private',true,6)
ON CONFLICT ("key") DO NOTHING;
