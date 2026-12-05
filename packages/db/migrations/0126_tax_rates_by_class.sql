-- ADR-056: rate rows can target a tax class and replace the country-wide rows; stores keep registration numbers;
-- order lines keep the tax they were charged. Expand-only.
ALTER TABLE "market_tax_rules" ADD COLUMN "tax_class_id" uuid;
--> statement-breakpoint
ALTER TABLE "market_tax_rules" ADD COLUMN "mode" text DEFAULT 'add' NOT NULL;
--> statement-breakpoint
ALTER TABLE "market_tax_rules" ADD CONSTRAINT "market_tax_rules_mode_chk" CHECK ("mode" in ('add', 'replace'));
--> statement-breakpoint
ALTER TABLE "market_tax_rules" ADD CONSTRAINT "market_tax_rules_class_fk" FOREIGN KEY ("tenant_id","tax_class_id") REFERENCES "tax_classes"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "tax_lines" jsonb;
--> statement-breakpoint
CREATE TABLE "tax_registrations" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"country" text NOT NULL,
	"region" text DEFAULT '*' NOT NULL,
	"number" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tax_registrations_tenant_place_uniq" UNIQUE("tenant_id","country","region"),
	CONSTRAINT "tax_registrations_number_chk" CHECK (char_length("number") BETWEEN 1 AND 40)
);
--> statement-breakpoint
ALTER TABLE "tax_registrations" ADD CONSTRAINT "tax_registrations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "tax_registrations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "tax_registrations" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "tax_registrations" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
