-- Marketplace dropship (ADR-080): held units the reseller left out of a request because they were refunded. Expand-only.
ALTER TABLE "marketplace_dispatches" ADD COLUMN "declined" jsonb DEFAULT '[]' NOT NULL;
