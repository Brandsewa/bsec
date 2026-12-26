-- Abandoned cart recovery (ADR-074): the reminders sent for each cart, the shoppers who opted out, and where a restored
-- cart came from. Expand-only.
ALTER TABLE "carts" ADD COLUMN "recovered_from_cart_id" uuid;
--> statement-breakpoint
ALTER TABLE "carts" ADD CONSTRAINT "carts_recovered_from_fk" FOREIGN KEY ("tenant_id","recovered_from_cart_id") REFERENCES "carts"("tenant_id","id") ON DELETE SET NULL ("recovered_from_cart_id");
--> statement-breakpoint
CREATE TABLE "cart_recovery_messages" (
	"tenant_id" uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"cart_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"step" integer,
	"subject" text NOT NULL,
	"message" text,
	"discount_code" text,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"error" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "cart_recovery_suppressions" (
	"tenant_id" uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"email_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cart_recovery_suppressions_uniq" UNIQUE("tenant_id","email_hash")
);
--> statement-breakpoint
ALTER TABLE "cart_recovery_messages" ADD CONSTRAINT "cart_recovery_messages_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "cart_recovery_suppressions" ADD CONSTRAINT "cart_recovery_suppressions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "cart_recovery_messages" ADD CONSTRAINT "cart_recovery_messages_cart_fk" FOREIGN KEY ("tenant_id","cart_id") REFERENCES "public"."carts"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "cart_recovery_messages_step_uniq" ON "cart_recovery_messages" ("tenant_id","cart_id","step") WHERE "step" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX "cart_recovery_messages_cart_idx" ON "cart_recovery_messages" ("tenant_id","cart_id");
--> statement-breakpoint
CREATE INDEX "cart_recovery_messages_status_idx" ON "cart_recovery_messages" ("tenant_id","status");
--> statement-breakpoint
ALTER TABLE "cart_recovery_messages" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "cart_recovery_messages" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "cart_recovery_messages" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "cart_recovery_suppressions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "cart_recovery_suppressions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "cart_recovery_suppressions" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
