-- GSTIN and FSSAI collection and review for stores in India (ADR-077, on top of ADR-057). Expand-only: nothing here changes
-- how a store sells. The certificate files are in the private bucket; only their keys are stored.
ALTER TABLE "store_settings" ADD COLUMN "sells_food" boolean;
--> statement-breakpoint
CREATE TABLE "compliance_documents" (
	"tenant_id" uuid NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"kind" text NOT NULL,
	"number" text NOT NULL,
	"legal_name" text,
	"state" text,
	"fssai_type" text,
	"expires_on" date,
	"certificate_key" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"rejection_reason" text,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_at" timestamp with time zone,
	"reviewed_by" uuid,
	"reminder_days" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "compliance_documents_tenant_kind_uniq" UNIQUE ("tenant_id","kind"),
	CONSTRAINT "compliance_documents_kind_check" CHECK ("kind" in ('gst', 'fssai'))
);
--> statement-breakpoint
ALTER TABLE "compliance_documents" ADD CONSTRAINT "compliance_documents_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict;
--> statement-breakpoint
CREATE INDEX "compliance_documents_status_idx" ON "compliance_documents" ("status","submitted_at");
--> statement-breakpoint
ALTER TABLE "compliance_documents" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "compliance_documents" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "compliance_documents" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
