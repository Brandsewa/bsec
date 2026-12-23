-- Platform refunds with GST credit notes, and hidden live-billing test plans (owner request 2026-12-23, ADR-068). Expand-only.
--   platform_refunds        one row per refund of a platform invoice. The invoice is never changed; a processed refund gets a credit note.
--   platform_invoices.*     which gateway took the money, in which mode, and the ids a refund needs (kept here because a
--                           subscription's gateway id is cleared when it is cancelled).
--   plans.test_gateway      set only on a test plan: the one gateway it is charged through, its cycle in days and the stores offered it.
--   live_test_lock          while testing with live keys, only those stores may start a payment.
--   subscriptions.pending_plan_id  the plan a checkout was started for, applied by the first charge (not every gateway echoes it back).
ALTER TABLE "platform_invoices" ADD COLUMN "gateway" text;
--> statement-breakpoint
ALTER TABLE "platform_invoices" ADD COLUMN "gateway_mode" text;
--> statement-breakpoint
ALTER TABLE "platform_invoices" ADD COLUMN "gateway_subscription_id" text;
--> statement-breakpoint
ALTER TABLE "platform_invoices" ADD COLUMN "gateway_payment_id" text;
--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "test_gateway" text;
--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "cycle_days" integer;
--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "test_tenant_ids" uuid[] DEFAULT ARRAY[]::uuid[] NOT NULL;
--> statement-breakpoint
ALTER TABLE "plans" ADD CONSTRAINT "plans_test_chk" CHECK ("test_gateway" IS NULL OR ("test_gateway" IN ('razorpay', 'cashfree') AND "cycle_days" BETWEEN 1 AND 365 AND "is_public" = false));
--> statement-breakpoint
ALTER TABLE "platform_billing_settings" ADD COLUMN "live_test_lock" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "platform_razorpay_plans" ADD COLUMN "cycle_days" integer;
--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "pending_plan_id" uuid;
--> statement-breakpoint
CREATE TABLE "platform_refunds" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"invoice_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"amount_paise" bigint NOT NULL,
	"tax_paise" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	"reason" text NOT NULL,
	"note" text,
	"method" text NOT NULL,
	"reference" text,
	"gateway" text,
	"gateway_refund_id" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"failure_reason" text,
	"credit_note_number" text,
	"requested_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	CONSTRAINT "platform_refunds_credit_note_uniq" UNIQUE("credit_note_number"),
	CONSTRAINT "platform_refunds_amount_chk" CHECK ("amount_paise" > 0 AND "tax_paise" >= 0 AND "tax_paise" <= "amount_paise"),
	CONSTRAINT "platform_refunds_status_chk" CHECK ("status" IN ('pending', 'processed', 'failed')),
	CONSTRAINT "platform_refunds_method_chk" CHECK ("method" IN ('gateway', 'manual'))
);
--> statement-breakpoint
ALTER TABLE "platform_refunds" ADD CONSTRAINT "platform_refunds_invoice_fk" FOREIGN KEY ("invoice_id") REFERENCES "platform_invoices"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "platform_refunds" ADD CONSTRAINT "platform_refunds_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "platform_refunds_invoice_idx" ON "platform_refunds" ("invoice_id");
--> statement-breakpoint
CREATE INDEX "platform_refunds_pending_idx" ON "platform_refunds" ("status") WHERE "status" = 'pending';
--> statement-breakpoint
-- Platform-owned: the default privileges give a new table to app_rw, so take it back. app_saas reads it (saas-grants.ts).
REVOKE ALL ON TABLE "platform_refunds" FROM "app_rw";
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "platform_refunds" TO "app_platform";
--> statement-breakpoint
-- The same price billed on a different cycle is a different Razorpay plan.
ALTER TABLE "platform_razorpay_plans" DROP CONSTRAINT "platform_razorpay_plans_uniq";
--> statement-breakpoint
ALTER TABLE "platform_razorpay_plans" ADD CONSTRAINT "platform_razorpay_plans_uniq" UNIQUE NULLS NOT DISTINCT ("plan_id", "interval", "mode", "currency", "amount_paise", "cycle_days");
