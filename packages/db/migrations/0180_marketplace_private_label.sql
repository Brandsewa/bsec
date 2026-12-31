-- Marketplace, phase 3 (ADR-080): private label. One row per order, written by both stores, each only its own columns.
CREATE TABLE "marketplace_label_jobs" (
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE restrict,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"reseller_tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE restrict,
	"b2b_order_id" uuid NOT NULL,
	"status" text NOT NULL,
	"brand_name" text NOT NULL,
	"contact_line" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"artwork" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"proof" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"proof_note" text DEFAULT '' NOT NULL,
	"proof_version" integer DEFAULT 0 NOT NULL,
	"change_note" text DEFAULT '' NOT NULL,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_label_jobs_order_uniq" UNIQUE ("tenant_id","b2b_order_id"),
	CONSTRAINT "marketplace_label_jobs_status_chk" CHECK ("status" in ('label_sent', 'proof_sent', 'changes_asked', 'approved', 'in_production', 'ready'))
);
--> statement-breakpoint
-- The reseller writes the label and the decision; the seller writes the proof and the progress. Neither can do the
-- other's part, so a proof cannot be approved by the store that made it.
CREATE FUNCTION marketplace_label_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor uuid := nullif(current_setting('app.tenant_id', true), '')::uuid;
BEGIN
  IF current_user IN ('app_platform', 'app_owner') THEN RETURN NEW; END IF;
  IF (NEW.tenant_id, NEW.reseller_tenant_id, NEW.b2b_order_id) IS DISTINCT FROM (OLD.tenant_id, OLD.reseller_tenant_id, OLD.b2b_order_id) THEN
    RAISE EXCEPTION 'A label job cannot be moved';
  END IF;
  IF actor = OLD.reseller_tenant_id THEN
    IF (NEW.proof, NEW.proof_note, NEW.proof_version) IS DISTINCT FROM (OLD.proof, OLD.proof_note, OLD.proof_version) THEN
      RAISE EXCEPTION 'Only the seller changes the proof';
    END IF;
    IF OLD.status IN ('approved', 'in_production', 'ready') THEN RAISE EXCEPTION 'This label is already approved'; END IF;
    IF NEW.status <> 'label_sent' AND NOT (OLD.status = 'proof_sent' AND NEW.status IN ('approved', 'changes_asked')) THEN
      RAISE EXCEPTION 'That step is not allowed now';
    END IF;
  ELSIF actor = OLD.tenant_id THEN
    IF (NEW.brand_name, NEW.contact_line, NEW.notes, NEW.artwork, NEW.change_note, NEW.approved_at)
        IS DISTINCT FROM (OLD.brand_name, OLD.contact_line, OLD.notes, OLD.artwork, OLD.change_note, OLD.approved_at) THEN
      RAISE EXCEPTION 'Only the reseller changes the label and the decision';
    END IF;
    IF NOT ((NEW.status = 'proof_sent' AND OLD.status IN ('label_sent', 'proof_sent', 'changes_asked'))
        OR (NEW.status = 'in_production' AND OLD.status = 'approved') OR (NEW.status = 'ready' AND OLD.status = 'in_production')) THEN
      RAISE EXCEPTION 'That step is not allowed now';
    END IF;
    IF NEW.status <> 'proof_sent' AND (NEW.proof, NEW.proof_version) IS DISTINCT FROM (OLD.proof, OLD.proof_version) THEN
      RAISE EXCEPTION 'An approved proof cannot be replaced';
    END IF;
  ELSE
    RAISE EXCEPTION 'Not your label job';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER marketplace_label_jobs_guard BEFORE UPDATE ON "marketplace_label_jobs" FOR EACH ROW EXECUTE FUNCTION marketplace_label_guard();
--> statement-breakpoint
ALTER TABLE "marketplace_label_jobs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_label_jobs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "seller_read" ON "marketplace_label_jobs" FOR SELECT USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "seller_update" ON "marketplace_label_jobs" FOR UPDATE USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "reseller_read" ON "marketplace_label_jobs" FOR SELECT USING (reseller_tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "reseller_update" ON "marketplace_label_jobs" FOR UPDATE USING (reseller_tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (reseller_tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "reseller_start" ON "marketplace_label_jobs" FOR INSERT WITH CHECK (
  reseller_tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND tenant_id <> reseller_tenant_id AND status = 'label_sent' AND proof = '[]'::jsonb AND proof_version = 0 AND approved_at IS NULL
  AND EXISTS (SELECT 1 FROM marketplace_purchases p WHERE p.tenant_id = marketplace_label_jobs.tenant_id AND p.b2b_order_id = marketplace_label_jobs.b2b_order_id
      AND p.reseller_tenant_id = marketplace_label_jobs.reseller_tenant_id));
