-- Order costs, back-dated orders and short order IDs. Expand-only: old code keeps working against this schema.
-- 1. A cost recorded against an order is an ordinary expense that remembers the order. Deleting the order keeps the money record.
ALTER TABLE "expenses" ADD COLUMN "order_id" uuid;
--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_order_fk" FOREIGN KEY ("tenant_id","order_id") REFERENCES "public"."orders"("tenant_id","id") ON DELETE SET NULL ("order_id");
--> statement-breakpoint
CREATE INDEX "expenses_tenant_order_idx" ON "expenses" ("tenant_id","order_id");
--> statement-breakpoint
-- 2. When a back-dated order was really paid, so the books use that date.
ALTER TABLE "orders" ADD COLUMN "paid_on" timestamp with time zone;
--> statement-breakpoint
-- 3. New order IDs are short random codes. Prefixes the platform filled in by itself ("#", "ORD-", "#ABC-") are cleared so
--    new IDs stay short; a prefix a merchant typed stays. Existing orders keep their numbers.
ALTER TABLE "store_settings" ALTER COLUMN "order_prefix" SET DEFAULT '';
--> statement-breakpoint
-- Both tables are under forced RLS, so visit each tenant under its own context.
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT id FROM tenants LOOP
    PERFORM set_config('app.tenant_id', t.id::text, true);
    UPDATE store_settings SET order_prefix = '', updated_at = now() WHERE order_prefix ~ '^(#|ORD-|#[A-Z0-9-]{1,3}-)$';
    UPDATE number_sequences SET prefix = '', updated_at = now() WHERE kind = 'order' AND prefix ~ '^(#|ORD-|#[A-Z0-9-]{1,3}-)$';
  END LOOP;
  PERFORM set_config('app.tenant_id', '', true);
END $$;
