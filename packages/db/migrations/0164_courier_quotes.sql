-- A courier rate fetched while staff type a manual order (ADR-067). The order is created from this stored figure, never
-- from a number sent by the browser, and the parcel size is kept for booking later. Expand-only.
CREATE TABLE "courier_quotes" (
	"tenant_id" uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"provider" text NOT NULL,
	"environment" text NOT NULL,
	"order_id" uuid,
	"pickup_point_id" uuid NOT NULL,
	"destination_pincode" text NOT NULL,
	"payment_mode" text NOT NULL,
	"shipping_mode" text NOT NULL,
	"weight_grams" integer NOT NULL,
	"length_cm" integer NOT NULL,
	"breadth_cm" integer NOT NULL,
	"height_cm" integer NOT NULL,
	"chargeable_grams" integer NOT NULL,
	"amount_paise" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "courier_quotes_tenant_id_uniq" UNIQUE ("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "courier_quotes" ADD CONSTRAINT "courier_quotes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "courier_quotes" ADD CONSTRAINT "courier_quotes_order_fk" FOREIGN KEY ("tenant_id","order_id") REFERENCES "orders"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
CREATE INDEX "courier_quotes_order_idx" ON "courier_quotes" ("tenant_id","order_id");
--> statement-breakpoint
ALTER TABLE "courier_quotes" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "courier_quotes" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "courier_quotes" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
