-- Bookings app (ADR-073, docs/BOOKINGS-PLAN.md). Expand-only: three new tenant tables and the app's catalog row.
CREATE TABLE "booking_classes" (
	"tenant_id" uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"product_id" uuid NOT NULL,
	"pass_variant_id" uuid,
	"join_url" text NOT NULL,
	"duration_minutes" integer NOT NULL,
	"capacity" integer NOT NULL,
	"timezone" text NOT NULL,
	"weekly_time" text,
	"starts_on" date,
	"ends_on" date,
	"weekdays" integer[] DEFAULT '{}'::integer[] NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_classes_tenant_id_uniq" UNIQUE ("tenant_id","id"),
	CONSTRAINT "booking_classes_tenant_product_uniq" UNIQUE ("tenant_id","product_id"),
	CONSTRAINT "booking_classes_status_chk" CHECK ("status" in ('active', 'archived')),
	CONSTRAINT "booking_classes_numbers_chk" CHECK ("capacity" between 1 and 10000 and "duration_minutes" between 5 and 1440)
);
--> statement-breakpoint
CREATE TABLE "class_sessions" (
	"tenant_id" uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"class_id" uuid NOT NULL,
	"local_date" date,
	"starts_at" timestamp with time zone NOT NULL,
	"duration_minutes" integer NOT NULL,
	"capacity" integer NOT NULL,
	"taken" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "class_sessions_tenant_id_uniq" UNIQUE ("tenant_id","id"),
	CONSTRAINT "class_sessions_weekly_uniq" UNIQUE ("tenant_id","class_id","local_date"),
	CONSTRAINT "class_sessions_status_chk" CHECK ("status" in ('scheduled', 'cancelled')),
	CONSTRAINT "class_sessions_taken_chk" CHECK ("taken" >= 0)
);
--> statement-breakpoint
CREATE TABLE "class_bookings" (
	"tenant_id" uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"session_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"order_item_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"places" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'held' NOT NULL,
	"hold_expires_at" timestamp with time zone,
	"pass_id" uuid,
	"pass_ends_at" timestamp with time zone,
	"amount" bigint DEFAULT 0 NOT NULL,
	"shopper_timezone" text NOT NULL,
	"refund_status" text DEFAULT 'none' NOT NULL,
	"cancelled_by" text,
	"reschedule_count" integer DEFAULT 0 NOT NULL,
	"confirmation_sent_at" timestamp with time zone,
	"reminder_sent_at" timestamp with time zone,
	"notice_due" text,
	"renewal_sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "class_bookings_tenant_id_uniq" UNIQUE ("tenant_id","id"),
	CONSTRAINT "class_bookings_status_chk" CHECK ("status" in ('held', 'confirmed', 'cancelled')),
	CONSTRAINT "class_bookings_refund_chk" CHECK ("refund_status" in ('none', 'requested', 'approved', 'declined')),
	CONSTRAINT "class_bookings_places_chk" CHECK ("places" > 0)
);
--> statement-breakpoint
ALTER TABLE "booking_classes" ADD CONSTRAINT "booking_classes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "booking_classes" ADD CONSTRAINT "booking_classes_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "products"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "class_sessions" ADD CONSTRAINT "class_sessions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "class_sessions" ADD CONSTRAINT "class_sessions_class_fk" FOREIGN KEY ("tenant_id","class_id") REFERENCES "booking_classes"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "class_bookings" ADD CONSTRAINT "class_bookings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "class_bookings" ADD CONSTRAINT "class_bookings_session_fk" FOREIGN KEY ("tenant_id","session_id") REFERENCES "class_sessions"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "class_bookings" ADD CONSTRAINT "class_bookings_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "customers"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
CREATE INDEX "class_sessions_tenant_start_idx" ON "class_sessions" ("tenant_id","starts_at");
--> statement-breakpoint
CREATE INDEX "class_bookings_session_idx" ON "class_bookings" ("tenant_id","session_id");
--> statement-breakpoint
CREATE INDEX "class_bookings_order_idx" ON "class_bookings" ("tenant_id","order_id");
--> statement-breakpoint
CREATE INDEX "class_bookings_customer_idx" ON "class_bookings" ("tenant_id","customer_id");
--> statement-breakpoint
ALTER TABLE "booking_classes" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "booking_classes" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "booking_classes" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "class_sessions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "class_sessions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "class_sessions" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "class_bookings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "class_bookings" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "class_bookings" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
INSERT INTO "platform_apps" ("key","name","description","icon","category","visibility","enabled","sort") VALUES
  ('bookings','Bookings','Sell online classes: weekly or one-off sessions with limited places, monthly passes, reminders and calendar invites.','calendar','sales','public',true,3)
ON CONFLICT ("key") DO NOTHING;
