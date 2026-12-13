-- B2B design updates: archive and drafts, readable ids, statement entry ids and the conversation on an order.
-- Expand-only: nullable columns, one new tenant table and a wider status check.
ALTER TABLE "b2b_orders" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "b2b_orders" ADD COLUMN "entry_no" text;--> statement-breakpoint
ALTER TABLE "b2b_orders" DROP CONSTRAINT "b2b_orders_status_chk";--> statement-breakpoint
ALTER TABLE "b2b_orders" ADD CONSTRAINT "b2b_orders_status_chk" CHECK ("b2b_orders"."status" in ('draft', 'po_submitted', 'so_sent', 'change_requested', 'placing', 'placed', 'declined', 'expired', 'cancelled'));--> statement-breakpoint
ALTER TABLE "b2b_payments" ADD COLUMN "entry_no" text;--> statement-breakpoint
ALTER TABLE "b2b_claims" ADD COLUMN "entry_no" text;--> statement-breakpoint
ALTER TABLE "b2b_companies" ADD COLUMN "code" text;--> statement-breakpoint
ALTER TABLE "b2b_companies" ADD CONSTRAINT "b2b_companies_tenant_code_uniq" UNIQUE("tenant_id","code");--> statement-breakpoint
ALTER TABLE "price_lists" ADD COLUMN "code" text;--> statement-breakpoint
ALTER TABLE "price_lists" ADD CONSTRAINT "price_lists_tenant_code_uniq" UNIQUE("tenant_id","code");--> statement-breakpoint
CREATE TABLE "b2b_messages" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"b2b_order_id" uuid NOT NULL,
	"author" text NOT NULL,
	"author_name" text DEFAULT '' NOT NULL,
	"kind" text DEFAULT 'message' NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "b2b_messages_author_chk" CHECK ("b2b_messages"."author" in ('merchant', 'buyer')),
	CONSTRAINT "b2b_messages_kind_chk" CHECK ("b2b_messages"."kind" in ('message', 'change', 'note', 'decline', 'cancel'))
);
--> statement-breakpoint
ALTER TABLE "b2b_messages" ADD CONSTRAINT "b2b_messages_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "b2b_messages" ADD CONSTRAINT "b2b_messages_order_fk" FOREIGN KEY ("tenant_id","b2b_order_id") REFERENCES "b2b_orders"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
CREATE INDEX "b2b_messages_tenant_order_idx" ON "b2b_messages" ("tenant_id","b2b_order_id","created_at");
--> statement-breakpoint
ALTER TABLE "b2b_messages" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "b2b_messages" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "b2b_messages" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
