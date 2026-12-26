-- Supplier apps (docs/SUPPLIER-APPS-PLAN.md, ADR-078). Expand-only: three new tenant tables and two private apps.
CREATE TABLE "supplier_products" (
	"tenant_id" uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"provider" text NOT NULL,
	"external_product_id" text NOT NULL,
	"external_variant_id" text NOT NULL,
	"product_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"supplier_sku" text NOT NULL,
	"name" text NOT NULL,
	"cost_minor" bigint,
	"cost_currency" text,
	"cost_written" bigint,
	"artwork_url" text,
	"available" boolean DEFAULT true NOT NULL,
	"stock_qty" integer,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_products_tenant_id_uniq" UNIQUE ("tenant_id","id"),
	CONSTRAINT "supplier_products_external_uniq" UNIQUE ("tenant_id","provider","external_variant_id"),
	CONSTRAINT "supplier_products_variant_uniq" UNIQUE ("tenant_id","variant_id")
);
--> statement-breakpoint
CREATE TABLE "supplier_orders" (
	"tenant_id" uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"provider" text NOT NULL,
	"order_id" uuid NOT NULL,
	"status" text NOT NULL,
	"test" boolean DEFAULT true NOT NULL,
	"items" jsonb NOT NULL,
	"request" text,
	"revision" integer DEFAULT 1 NOT NULL,
	"external_order_id" text,
	"supplier_status" text,
	"problem" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone,
	"next_poll_at" timestamp with time zone,
	"cancel_requested" boolean DEFAULT false NOT NULL,
	"approved_by" uuid,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_orders_tenant_id_uniq" UNIQUE ("tenant_id","id"),
	CONSTRAINT "supplier_orders_order_uniq" UNIQUE ("tenant_id","provider","order_id"),
	CONSTRAINT "supplier_orders_status_chk" CHECK ("status" in ('pending_approval', 'queued', 'sending', 'sent', 'completed', 'failed', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "supplier_shipments" (
	"tenant_id" uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"supplier_order_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"fulfillment_id" uuid,
	"carrier" text,
	"tracking_number" text,
	"tracking_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_shipments_tenant_id_uniq" UNIQUE ("tenant_id","id"),
	CONSTRAINT "supplier_shipments_external_uniq" UNIQUE ("tenant_id","supplier_order_id","external_id")
);
--> statement-breakpoint
ALTER TABLE "supplier_products" ADD CONSTRAINT "supplier_products_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "supplier_orders" ADD CONSTRAINT "supplier_orders_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "supplier_shipments" ADD CONSTRAINT "supplier_shipments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "supplier_products" ADD CONSTRAINT "supplier_products_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "products"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "supplier_products" ADD CONSTRAINT "supplier_products_variant_fk" FOREIGN KEY ("tenant_id","variant_id") REFERENCES "variants"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "supplier_orders" ADD CONSTRAINT "supplier_orders_order_fk" FOREIGN KEY ("tenant_id","order_id") REFERENCES "orders"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "supplier_shipments" ADD CONSTRAINT "supplier_shipments_order_fk" FOREIGN KEY ("tenant_id","supplier_order_id") REFERENCES "supplier_orders"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "supplier_shipments" ADD CONSTRAINT "supplier_shipments_fulfillment_fk" FOREIGN KEY ("tenant_id","fulfillment_id") REFERENCES "fulfillments"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
CREATE INDEX "supplier_products_product_idx" ON "supplier_products" ("tenant_id","product_id");
--> statement-breakpoint
CREATE INDEX "supplier_orders_status_idx" ON "supplier_orders" ("tenant_id","status");
--> statement-breakpoint
CREATE INDEX "supplier_orders_poll_idx" ON "supplier_orders" ("tenant_id","next_poll_at");
--> statement-breakpoint
ALTER TABLE "supplier_products" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "supplier_products" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "supplier_products" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "supplier_orders" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "supplier_orders" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "supplier_orders" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "supplier_shipments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "supplier_shipments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "supplier_shipments" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
INSERT INTO "platform_apps" ("key","name","description","icon","category","visibility","enabled","sort") VALUES
  ('supliful','Supliful','Import your Supliful products and send paid orders to Supliful to pack and ship.','package','suppliers','private',true,3),
  ('roastify','Roastify','Import your Roastify coffee products and send paid orders to Roastify to roast and ship.','package','suppliers','private',true,4)
ON CONFLICT ("key") DO NOTHING;
