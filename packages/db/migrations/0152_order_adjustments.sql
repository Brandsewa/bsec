-- Order adjustments (owner request 2026-12-17): one internal section on the order for shipping, damage and claims, and
-- other add-or-subtract corrections, each with remarks. Signed amounts in the store currency, never shown to the customer.
-- Expand-only: a new tenant table. Existing orders.shipping_adjustment values are copied in as shipping adjustments (the old
-- column is kept and no longer read); order costs recorded as expenses stay as they are and are listed beside the new rows.
CREATE TABLE "order_adjustments" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"type" text NOT NULL,
	"amount" bigint NOT NULL,
	"remarks" text DEFAULT '' NOT NULL,
	"posted" boolean DEFAULT false NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_adjustments_type_chk" CHECK ("order_adjustments"."type" in ('shipping', 'damage_claims', 'other')),
	CONSTRAINT "order_adjustments_amount_chk" CHECK ("order_adjustments"."amount" <> 0)
);
--> statement-breakpoint
ALTER TABLE "order_adjustments" ADD CONSTRAINT "order_adjustments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "order_adjustments" ADD CONSTRAINT "order_adjustments_order_fk" FOREIGN KEY ("tenant_id","order_id") REFERENCES "orders"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
CREATE INDEX "order_adjustments_tenant_order_idx" ON "order_adjustments" ("tenant_id","order_id","created_at");
--> statement-breakpoint
ALTER TABLE "order_adjustments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "order_adjustments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "order_adjustments" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
INSERT INTO "order_adjustments" ("tenant_id", "order_id", "type", "amount", "remarks", "posted")
SELECT "tenant_id", "id", 'shipping', "shipping_adjustment", 'Shipping adjustment', false FROM "orders" WHERE "shipping_adjustment" <> 0;
