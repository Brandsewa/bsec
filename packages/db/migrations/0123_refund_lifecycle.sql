-- Refund lifecycle (ADR-055). Expand-only: two nullable columns. Existing rows are succeeded and keep completed_at NULL,
-- so readers use coalesce(completed_at, created_at).
ALTER TABLE "refunds" ADD COLUMN "completed_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "refunds" ADD COLUMN "failure_reason" text;
