-- Forms can be archived before they are deleted (owner request 2026-12-19). Widens the status check only; existing rows are
-- untouched. Expand-only.
ALTER TABLE "forms" DROP CONSTRAINT "forms_status_chk";
--> statement-breakpoint
ALTER TABLE "forms" ADD CONSTRAINT "forms_status_chk" CHECK ("status" in ('active', 'off', 'archived'));
