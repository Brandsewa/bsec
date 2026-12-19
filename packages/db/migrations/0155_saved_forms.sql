-- Saved forms (owner request 2026-12-19, docs/FORMS-LIBRARY-PLAN.md): forms are created once in Admin > Forms and picked in the
-- theme builder. Expand-only: a new tenant table and a nullable form_submissions.form_id. The older Contact form block keeps
-- writing rows with form_id NULL; nothing existing is changed or dropped.
CREATE TABLE "forms" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"handle" text NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'contact' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "forms_tenant_id_uniq" UNIQUE("tenant_id","id"),
	CONSTRAINT "forms_tenant_handle_uniq" UNIQUE("tenant_id","handle"),
	CONSTRAINT "forms_kind_chk" CHECK ("kind" in ('contact', 'subscribe', 'lead')),
	CONSTRAINT "forms_status_chk" CHECK ("status" in ('active', 'off'))
);
--> statement-breakpoint
ALTER TABLE "forms" ADD CONSTRAINT "forms_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "forms" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "forms" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "forms" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "form_submissions" ADD COLUMN "form_id" uuid;
--> statement-breakpoint
ALTER TABLE "form_submissions" ADD CONSTRAINT "form_submissions_form_fk" FOREIGN KEY ("tenant_id","form_id") REFERENCES "forms"("tenant_id","id") ON DELETE SET NULL ("form_id") ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "form_submissions_tenant_form_idx" ON "form_submissions" ("tenant_id","form_id","created_at");
