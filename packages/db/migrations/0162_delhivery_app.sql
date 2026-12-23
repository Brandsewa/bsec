-- Delhivery courier app (docs/DELHIVERY-PLAN.md, ADR-067). Expand-only: two new tenant tables, one new nullable column.
-- The app is private with no allowed stores: Super Admin > Marketplace chooses who sees it.
CREATE TABLE "courier_pickup_points" (
	"tenant_id" uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"provider" text NOT NULL,
	"location_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "courier_pickup_points_tenant_id_uniq" UNIQUE ("tenant_id","id"),
	CONSTRAINT "courier_pickup_points_name_uniq" UNIQUE ("tenant_id","provider","name"),
	CONSTRAINT "courier_pickup_points_location_uniq" UNIQUE ("tenant_id","provider","location_id")
);
--> statement-breakpoint
CREATE TABLE "courier_bookings" (
	"tenant_id" uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"provider" text NOT NULL,
	"order_id" uuid NOT NULL,
	"fulfillment_id" uuid,
	"status" text DEFAULT 'booking' NOT NULL,
	"reference" text NOT NULL,
	"waybill" text,
	"pickup_name" text NOT NULL,
	"items" jsonb NOT NULL,
	"weight_grams" integer NOT NULL,
	"length_cm" integer NOT NULL,
	"breadth_cm" integer NOT NULL,
	"height_cm" integer NOT NULL,
	"shipping_mode" text NOT NULL,
	"payment_mode" text NOT NULL,
	"cod_amount" bigint DEFAULT 0 NOT NULL,
	"notify" boolean DEFAULT true NOT NULL,
	"sort_code" text,
	"courier_status" text,
	"courier_status_type" text,
	"pickup_id" text,
	"last_error" text,
	"next_poll_at" timestamp with time zone,
	"last_synced_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "courier_bookings_tenant_id_uniq" UNIQUE ("tenant_id","id"),
	CONSTRAINT "courier_bookings_reference_uniq" UNIQUE ("tenant_id","provider","reference"),
	CONSTRAINT "courier_bookings_status_chk" CHECK ("status" in ('booking', 'unknown', 'booked', 'failed', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "tracking_events" ADD COLUMN "external_key" text;
--> statement-breakpoint
CREATE UNIQUE INDEX "tracking_events_external_uniq" ON "tracking_events" ("tenant_id","fulfillment_id","external_key");
--> statement-breakpoint
ALTER TABLE "courier_pickup_points" ADD CONSTRAINT "courier_pickup_points_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "courier_pickup_points" ADD CONSTRAINT "courier_pickup_points_location_fk" FOREIGN KEY ("tenant_id","location_id") REFERENCES "locations"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "courier_bookings" ADD CONSTRAINT "courier_bookings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "courier_bookings" ADD CONSTRAINT "courier_bookings_order_fk" FOREIGN KEY ("tenant_id","order_id") REFERENCES "orders"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "courier_bookings" ADD CONSTRAINT "courier_bookings_fulfillment_fk" FOREIGN KEY ("tenant_id","fulfillment_id") REFERENCES "fulfillments"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
CREATE INDEX "courier_bookings_order_idx" ON "courier_bookings" ("tenant_id","order_id");
--> statement-breakpoint
CREATE INDEX "courier_bookings_poll_idx" ON "courier_bookings" ("tenant_id","next_poll_at");
--> statement-breakpoint
ALTER TABLE "courier_pickup_points" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "courier_pickup_points" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "courier_pickup_points" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "courier_bookings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "courier_bookings" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "courier_bookings" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
INSERT INTO "platform_apps" ("key","name","description","icon","category","visibility","enabled","sort") VALUES
  ('delhivery','Delhivery','Book parcels with your own Delhivery account, print labels and follow tracking automatically. Test mode only.','truck','shipping','private',true,2)
ON CONFLICT ("key") DO NOTHING;
