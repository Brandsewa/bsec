-- Refund details (ADR-055 phases 3 and 4). Expand-only: two nullable columns.
ALTER TABLE "refunds" ADD COLUMN "reason_category" text;
--> statement-breakpoint
ALTER TABLE "refunds" ADD COLUMN "bank_reference" text;
