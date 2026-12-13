-- B2B credit limit and overdue hold (ADR-062). Expand-only: two columns on an existing tenant table, so no new RLS.
ALTER TABLE "b2b_companies" ADD COLUMN "credit_limit" bigint;--> statement-breakpoint
ALTER TABLE "b2b_companies" ADD COLUMN "hold_when_overdue" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "b2b_companies" ADD CONSTRAINT "b2b_companies_credit_limit_chk" CHECK ("credit_limit" IS NULL OR "credit_limit" >= 0);
