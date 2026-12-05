-- Tax classes accept any rate from 0 to 100% (docs/TAX-PLAN.md phase 1). Expand-only: the check is widened, so rows and
-- the previous app version stay valid.
ALTER TABLE "tax_classes" DROP CONSTRAINT "tax_classes_rate_bps_chk";
--> statement-breakpoint
ALTER TABLE "tax_classes" ADD CONSTRAINT "tax_classes_rate_bps_chk" CHECK ("rate_bps" BETWEEN 0 AND 10000);
