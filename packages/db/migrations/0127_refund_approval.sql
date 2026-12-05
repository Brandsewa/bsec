-- Admin approval of large refunds (ADR-055). Expand-only: one nullable column.
ALTER TABLE "refunds" ADD COLUMN "approved_at" timestamp with time zone;
