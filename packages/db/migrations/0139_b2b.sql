-- ADR-062: B2B price lists, companies, purchase and sales orders, payments and claims. New tables only.
CREATE TABLE "b2b_settings" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"payment_terms" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"default_term_id" text,
	"allow_online" boolean DEFAULT false NOT NULL,
	"allow_bank_transfer" boolean DEFAULT true NOT NULL,
	"bank_details" text DEFAULT '' NOT NULL,
	"claim_window_days" integer DEFAULT 7 NOT NULL,
	"validity_days" integer DEFAULT 7 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "b2b_settings_tenant_uniq" UNIQUE("tenant_id")
);
--> statement-breakpoint
CREATE TABLE "price_lists" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"base_price_list_id" uuid,
	"adjustment_bps" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "price_lists_tenant_id_uniq" UNIQUE("tenant_id","id"),
	CONSTRAINT "price_lists_tenant_name_uniq" UNIQUE("tenant_id","name"),
	CONSTRAINT "price_lists_adjustment_chk" CHECK ("adjustment_bps" between -10000 and 100000)
);
--> statement-breakpoint
CREATE TABLE "price_list_items" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"price_list_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"fixed_price" bigint,
	"min_qty" integer,
	"step" integer,
	"hidden" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "price_list_items_tenant_list_variant_uniq" UNIQUE("tenant_id","price_list_id","variant_id"),
	CONSTRAINT "price_list_items_values_chk" CHECK (coalesce("fixed_price", 0) >= 0 and coalesce("min_qty", 1) >= 1 and coalesce("step", 1) >= 1)
);
--> statement-breakpoint
CREATE TABLE "price_list_breaks" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"price_list_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"min_qty" integer NOT NULL,
	"unit_price" bigint NOT NULL,
	CONSTRAINT "price_list_breaks_uniq" UNIQUE("tenant_id","price_list_id","variant_id","min_qty"),
	CONSTRAINT "price_list_breaks_values_chk" CHECK ("min_qty" >= 2 and "unit_price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "b2b_companies" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"gstin" text,
	"status" text DEFAULT 'active' NOT NULL,
	"price_list_id" uuid,
	"term_id" text,
	"shipping_address" jsonb,
	"billing_address" jsonb,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "b2b_companies_tenant_id_uniq" UNIQUE("tenant_id","id"),
	CONSTRAINT "b2b_companies_status_chk" CHECK ("status" in ('active', 'inactive'))
);
--> statement-breakpoint
CREATE TABLE "b2b_contacts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "b2b_contacts_tenant_customer_uniq" UNIQUE("tenant_id","customer_id")
);
--> statement-breakpoint
CREATE TABLE "b2b_orders" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"number" text NOT NULL,
	"company_id" uuid NOT NULL,
	"customer_id" uuid,
	"status" text DEFAULT 'po_submitted' NOT NULL,
	"buyer_po_number" text,
	"buyer_note" text,
	"merchant_note" text,
	"decline_reason" text,
	"change_note" text,
	"version" integer DEFAULT 0 NOT NULL,
	"shipping_amount" bigint DEFAULT 0 NOT NULL,
	"packaging_amount" bigint DEFAULT 0 NOT NULL,
	"other_amount" bigint DEFAULT 0 NOT NULL,
	"other_label" text,
	"term_name" text,
	"advance_percent" integer DEFAULT 100 NOT NULL,
	"balance_due" text DEFAULT 'before_dispatch' NOT NULL,
	"balance_days" integer DEFAULT 0 NOT NULL,
	"allow_online" boolean DEFAULT false NOT NULL,
	"allow_bank_transfer" boolean DEFAULT true NOT NULL,
	"valid_until" timestamp with time zone,
	"currency" text DEFAULT 'INR' NOT NULL,
	"subtotal" bigint DEFAULT 0 NOT NULL,
	"tax_total" bigint DEFAULT 0 NOT NULL,
	"grand_total" bigint DEFAULT 0 NOT NULL,
	"shipping_address" jsonb NOT NULL,
	"billing_address" jsonb,
	"order_id" uuid,
	"sent_at" timestamp with time zone,
	"placed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "b2b_orders_tenant_id_uniq" UNIQUE("tenant_id","id"),
	CONSTRAINT "b2b_orders_tenant_number_uniq" UNIQUE("tenant_id","number"),
	CONSTRAINT "b2b_orders_tenant_order_uniq" UNIQUE("tenant_id","order_id"),
	CONSTRAINT "b2b_orders_status_chk" CHECK ("status" in ('po_submitted', 'so_sent', 'change_requested', 'placing', 'placed', 'declined', 'expired', 'cancelled')),
	CONSTRAINT "b2b_orders_advance_chk" CHECK ("advance_percent" between 0 and 100),
	CONSTRAINT "b2b_orders_balance_chk" CHECK ("balance_due" in ('before_dispatch', 'on_delivery', 'after_delivery', 'after_invoice'))
);
--> statement-breakpoint
CREATE TABLE "b2b_order_lines" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"b2b_order_id" uuid NOT NULL,
	"variant_id" uuid,
	"position" integer DEFAULT 0 NOT NULL,
	"product_title" text NOT NULL,
	"variant_title" text,
	"sku" text,
	"requested_qty" integer NOT NULL,
	"quantity" integer NOT NULL,
	"list_unit_price" bigint NOT NULL,
	"unit_price" bigint NOT NULL,
	"price_reason" text,
	CONSTRAINT "b2b_order_lines_values_chk" CHECK ("quantity" >= 0 and "requested_qty" >= 0 and "unit_price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "b2b_order_versions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"b2b_order_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "b2b_order_versions_uniq" UNIQUE("tenant_id","b2b_order_id","version")
);
--> statement-breakpoint
CREATE TABLE "b2b_payments" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"b2b_order_id" uuid NOT NULL,
	"amount" bigint NOT NULL,
	"method" text NOT NULL,
	"status" text NOT NULL,
	"reference" text,
	"short_reason" text,
	"short_note" text,
	"provider_order_id" text,
	"provider_payment_id" text,
	"submitted_by" text NOT NULL,
	"verified_by" uuid,
	"verified_at" timestamp with time zone,
	"reject_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "b2b_payments_tenant_id_uniq" UNIQUE("tenant_id","id"),
	CONSTRAINT "b2b_payments_tenant_provider_order_uniq" UNIQUE("tenant_id","provider_order_id"),
	CONSTRAINT "b2b_payments_amount_chk" CHECK ("amount" > 0),
	CONSTRAINT "b2b_payments_method_chk" CHECK ("method" in ('online', 'bank_transfer', 'cash', 'cheque', 'other', 'refund')),
	CONSTRAINT "b2b_payments_status_chk" CHECK ("status" in ('started', 'submitted', 'verified', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "b2b_claims" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"b2b_order_id" uuid NOT NULL,
	"type" text NOT NULL,
	"lines" jsonb NOT NULL,
	"amount" bigint NOT NULL,
	"note" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"accepted_amount" bigint DEFAULT 0 NOT NULL,
	"decision_note" text,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"credit_note_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "b2b_claims_tenant_id_uniq" UNIQUE("tenant_id","id"),
	CONSTRAINT "b2b_claims_status_chk" CHECK ("status" in ('open', 'accepted', 'partly_accepted', 'rejected')),
	CONSTRAINT "b2b_claims_amount_chk" CHECK ("amount" > 0 and "accepted_amount" between 0 and "amount")
);
--> statement-breakpoint
ALTER TABLE "b2b_settings" ADD CONSTRAINT "b2b_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "price_lists" ADD CONSTRAINT "price_lists_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "price_list_items" ADD CONSTRAINT "price_list_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "price_list_breaks" ADD CONSTRAINT "price_list_breaks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "b2b_companies" ADD CONSTRAINT "b2b_companies_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "b2b_contacts" ADD CONSTRAINT "b2b_contacts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "b2b_orders" ADD CONSTRAINT "b2b_orders_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "b2b_order_lines" ADD CONSTRAINT "b2b_order_lines_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "b2b_order_versions" ADD CONSTRAINT "b2b_order_versions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "b2b_payments" ADD CONSTRAINT "b2b_payments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "b2b_claims" ADD CONSTRAINT "b2b_claims_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "price_lists" ADD CONSTRAINT "price_lists_base_fk" FOREIGN KEY ("tenant_id","base_price_list_id") REFERENCES "price_lists"("tenant_id","id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "price_list_items" ADD CONSTRAINT "price_list_items_list_fk" FOREIGN KEY ("tenant_id","price_list_id") REFERENCES "price_lists"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "price_list_items" ADD CONSTRAINT "price_list_items_variant_fk" FOREIGN KEY ("tenant_id","variant_id") REFERENCES "variants"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "price_list_breaks" ADD CONSTRAINT "price_list_breaks_list_fk" FOREIGN KEY ("tenant_id","price_list_id") REFERENCES "price_lists"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "price_list_breaks" ADD CONSTRAINT "price_list_breaks_variant_fk" FOREIGN KEY ("tenant_id","variant_id") REFERENCES "variants"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "b2b_companies" ADD CONSTRAINT "b2b_companies_price_list_fk" FOREIGN KEY ("tenant_id","price_list_id") REFERENCES "price_lists"("tenant_id","id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "b2b_contacts" ADD CONSTRAINT "b2b_contacts_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "b2b_companies"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "b2b_contacts" ADD CONSTRAINT "b2b_contacts_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "customers"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "b2b_orders" ADD CONSTRAINT "b2b_orders_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "b2b_companies"("tenant_id","id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "b2b_orders" ADD CONSTRAINT "b2b_orders_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "customers"("tenant_id","id") ON DELETE SET NULL ("customer_id");
--> statement-breakpoint
ALTER TABLE "b2b_orders" ADD CONSTRAINT "b2b_orders_order_fk" FOREIGN KEY ("tenant_id","order_id") REFERENCES "orders"("tenant_id","id") ON DELETE SET NULL ("order_id");
--> statement-breakpoint
ALTER TABLE "b2b_order_lines" ADD CONSTRAINT "b2b_order_lines_order_fk" FOREIGN KEY ("tenant_id","b2b_order_id") REFERENCES "b2b_orders"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "b2b_order_lines" ADD CONSTRAINT "b2b_order_lines_variant_fk" FOREIGN KEY ("tenant_id","variant_id") REFERENCES "variants"("tenant_id","id") ON DELETE SET NULL ("variant_id");
--> statement-breakpoint
ALTER TABLE "b2b_order_versions" ADD CONSTRAINT "b2b_order_versions_order_fk" FOREIGN KEY ("tenant_id","b2b_order_id") REFERENCES "b2b_orders"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "b2b_payments" ADD CONSTRAINT "b2b_payments_order_fk" FOREIGN KEY ("tenant_id","b2b_order_id") REFERENCES "b2b_orders"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "b2b_claims" ADD CONSTRAINT "b2b_claims_order_fk" FOREIGN KEY ("tenant_id","b2b_order_id") REFERENCES "b2b_orders"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
CREATE INDEX "price_list_items_tenant_variant_idx" ON "price_list_items" ("tenant_id","variant_id");
--> statement-breakpoint
CREATE INDEX "b2b_companies_tenant_name_idx" ON "b2b_companies" ("tenant_id","name");
--> statement-breakpoint
CREATE INDEX "b2b_contacts_tenant_company_idx" ON "b2b_contacts" ("tenant_id","company_id");
--> statement-breakpoint
CREATE INDEX "b2b_orders_tenant_status_idx" ON "b2b_orders" ("tenant_id","status","created_at");
--> statement-breakpoint
CREATE INDEX "b2b_orders_tenant_company_idx" ON "b2b_orders" ("tenant_id","company_id");
--> statement-breakpoint
CREATE INDEX "b2b_order_lines_tenant_order_idx" ON "b2b_order_lines" ("tenant_id","b2b_order_id");
--> statement-breakpoint
CREATE INDEX "b2b_payments_tenant_order_idx" ON "b2b_payments" ("tenant_id","b2b_order_id");
--> statement-breakpoint
CREATE INDEX "b2b_payments_tenant_status_idx" ON "b2b_payments" ("tenant_id","status");
--> statement-breakpoint
CREATE INDEX "b2b_claims_tenant_order_idx" ON "b2b_claims" ("tenant_id","b2b_order_id");
--> statement-breakpoint
ALTER TABLE "b2b_settings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "b2b_settings" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "b2b_settings" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "price_lists" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "price_lists" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "price_lists" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "price_list_items" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "price_list_items" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "price_list_items" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "price_list_breaks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "price_list_breaks" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "price_list_breaks" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "b2b_companies" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "b2b_companies" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "b2b_companies" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "b2b_contacts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "b2b_contacts" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "b2b_contacts" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "b2b_orders" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "b2b_orders" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "b2b_orders" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "b2b_order_lines" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "b2b_order_lines" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "b2b_order_lines" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "b2b_order_versions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "b2b_order_versions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "b2b_order_versions" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "b2b_payments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "b2b_payments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "b2b_payments" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "b2b_claims" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "b2b_claims" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "b2b_claims" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
