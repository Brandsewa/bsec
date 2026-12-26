-- A store closed by its own owner (ADR-075). Expand-only. The store row moves to status 'closed'; this table records who
-- closed it, why, where it goes back on reactivation and how long the data is kept. Deletion is never automatic.
-- Platform-owned, no RLS: app_platform manages it and the self-service role (app_saas) writes it (saas-grants.ts).
-- The tenant runtime (app_rw) gets nothing, because the rows belong to every store.
CREATE TABLE "tenant_closures" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"closed_by" uuid,
	"reason_code" text NOT NULL,
	"reason" text,
	"previous_status" text NOT NULL,
	"closed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"retain_until" timestamp with time zone NOT NULL,
	"notice_stage" integer DEFAULT 0 NOT NULL,
	"reactivated_at" timestamp with time zone,
	"reactivated_by" uuid,
	CONSTRAINT "tenant_closures_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade,
	CONSTRAINT "tenant_closures_closed_by_users_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."users"("id") ON DELETE set null,
	CONSTRAINT "tenant_closures_reactivated_by_users_id_fk" FOREIGN KEY ("reactivated_by") REFERENCES "public"."users"("id") ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_closures_open_uniq" ON "tenant_closures" ("tenant_id") WHERE "reactivated_at" IS NULL;
--> statement-breakpoint
REVOKE ALL ON TABLE "tenant_closures" FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON TABLE "tenant_closures" FROM "app_rw";
--> statement-breakpoint
GRANT ALL ON TABLE "tenant_closures" TO "app_platform";
