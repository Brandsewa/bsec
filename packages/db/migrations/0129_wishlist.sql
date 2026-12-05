-- ADR-059: wishlist. Expand-only: the old (tenant, customer, variant) key stays harmless, and variant_id only loosens.
ALTER TABLE "wishlist_items" ALTER COLUMN "variant_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "wishlist_items" ADD COLUMN "price_at_save" bigint;
--> statement-breakpoint
ALTER TABLE "wishlist_items" ADD COLUMN "currency" text;
--> statement-breakpoint
ALTER TABLE "wishlist_items" ADD COLUMN "market_id" uuid;
--> statement-breakpoint
ALTER TABLE "wishlist_items" ADD COLUMN "awaiting_restock" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "wishlist_items" ADD COLUMN "alerted_price" bigint;
--> statement-breakpoint
ALTER TABLE "wishlist_items" ADD COLUMN "alerted_at" timestamp with time zone;
--> statement-breakpoint
-- Rows that could break the new key or the product foreign key (nothing writes this table yet).
DELETE FROM "wishlist_items" w WHERE NOT EXISTS (SELECT 1 FROM "products" p WHERE p.tenant_id = w.tenant_id AND p.id = w.product_id);
--> statement-breakpoint
DELETE FROM "wishlist_items" a USING "wishlist_items" b WHERE a.tenant_id = b.tenant_id AND a.customer_id = b.customer_id AND a.product_id = b.product_id AND a.id > b.id;
--> statement-breakpoint
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_tenant_cust_product_uniq" UNIQUE("tenant_id","customer_id","product_id");
--> statement-breakpoint
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "products"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "wishlist_items" DROP CONSTRAINT "wishlist_items_variant_fk";
--> statement-breakpoint
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_variant_fk" FOREIGN KEY ("tenant_id","variant_id") REFERENCES "variants"("tenant_id","id") ON DELETE SET NULL ("variant_id");
--> statement-breakpoint
CREATE INDEX "wishlist_items_tenant_product_idx" ON "wishlist_items" ("tenant_id","product_id");
--> statement-breakpoint
CREATE TABLE "wishlist_events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"variant_id" uuid,
	"action" text NOT NULL,
	"price" bigint,
	"currency" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wishlist_events_action_chk" CHECK ("action" IN ('saved', 'removed', 'moved_to_cart'))
);
--> statement-breakpoint
CREATE INDEX "wishlist_events_tenant_cust_at_idx" ON "wishlist_events" ("tenant_id","customer_id","at");
--> statement-breakpoint
CREATE INDEX "wishlist_events_tenant_product_at_idx" ON "wishlist_events" ("tenant_id","product_id","at");
--> statement-breakpoint
CREATE TABLE "wishlist_shares" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wishlist_shares_tenant_cust_uniq" UNIQUE("tenant_id","customer_id"),
	CONSTRAINT "wishlist_shares_tenant_token_uniq" UNIQUE("tenant_id","token")
);
--> statement-breakpoint
ALTER TABLE "store_settings" ADD COLUMN "wishlist_settings" jsonb;
--> statement-breakpoint
ALTER TABLE "wishlist_events" ADD CONSTRAINT "wishlist_events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "wishlist_events" ADD CONSTRAINT "wishlist_events_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "customers"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "wishlist_events" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "wishlist_events" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "wishlist_events" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "wishlist_shares" ADD CONSTRAINT "wishlist_shares_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "wishlist_shares" ADD CONSTRAINT "wishlist_shares_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "customers"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "wishlist_shares" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "wishlist_shares" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "wishlist_shares" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "analytics_events" DROP CONSTRAINT "analytics_events_type_chk";
--> statement-breakpoint
ALTER TABLE "analytics_events" ADD CONSTRAINT "analytics_events_type_chk" CHECK ("event_type" IN ('pageview', 'add_to_cart', 'begin_checkout', 'add_to_wishlist'));
