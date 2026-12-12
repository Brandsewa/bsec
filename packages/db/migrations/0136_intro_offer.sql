-- Introductory offer after the free trial (docs/SIGNUP-FLOW-PLAN.md): settings, the gateway plan behind the intro price, and the second
-- (queued) gateway subscription. Expand-only; the offer is off by default.
ALTER TABLE "platform_billing_settings" ADD COLUMN "intro_enabled" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "platform_billing_settings" ADD COLUMN "intro_months" integer DEFAULT 2 NOT NULL;
--> statement-breakpoint
ALTER TABLE "platform_billing_settings" ADD COLUMN "intro_price_paise" integer DEFAULT 9900 NOT NULL;
--> statement-breakpoint
ALTER TABLE "platform_billing_settings" ADD CONSTRAINT "platform_billing_settings_intro_chk" CHECK ("intro_months" BETWEEN 1 AND 12 AND "intro_price_paise" BETWEEN 100 AND 10000000);
--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "queued_provider_subscription_id" text;
--> statement-breakpoint
CREATE TABLE "platform_intro_plans" (
  "id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
  "mode" text NOT NULL,
  "currency" text DEFAULT 'INR' NOT NULL,
  "amount_minor" integer NOT NULL,
  "razorpay_plan_id" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "platform_intro_plans_uniq" UNIQUE("mode","currency","amount_minor")
);
