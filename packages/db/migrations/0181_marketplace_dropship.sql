-- Marketplace, phase 4 (ADR-080): dropship. Held stock, the courier balance and dispatch requests. Expand-only.
ALTER TABLE "marketplace_listing_products" ADD COLUMN "storage_days" integer;
--> statement-breakpoint
ALTER TABLE "marketplace_listing_products" ADD COLUMN "warn_days" integer;
--> statement-breakpoint
CREATE TABLE "marketplace_held_stock" (
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE restrict,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"reseller_tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE restrict,
	"b2b_order_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"title" text NOT NULL,
	"quantity" integer NOT NULL,
	"remaining" integer NOT NULL,
	"held_until" date,
	"warn_days" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_held_stock_order_uniq" UNIQUE ("tenant_id","b2b_order_id","variant_id"),
	CONSTRAINT "marketplace_held_stock_qty_chk" CHECK ("remaining" between 0 and "quantity")
);
--> statement-breakpoint
CREATE TABLE "marketplace_courier_entries" (
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE restrict,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"reseller_tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE restrict,
	"kind" text NOT NULL,
	"amount" bigint NOT NULL,
	"status" text NOT NULL,
	"reference" text DEFAULT '' NOT NULL,
	"dispatch_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_courier_entries_kind_chk" CHECK ("kind" in ('deposit', 'charge', 'refund')),
	CONSTRAINT "marketplace_courier_entries_status_chk" CHECK ("status" in ('pending', 'confirmed', 'rejected')),
	CONSTRAINT "marketplace_courier_entries_amount_chk" CHECK ("amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "marketplace_dispatches" (
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE restrict,
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"reseller_tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE restrict,
	"reseller_order_id" uuid NOT NULL,
	"reseller_order_number" text NOT NULL,
	"ship_to" jsonb NOT NULL,
	"lines" jsonb NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"carrier" text,
	"tracking_number" text,
	"tracking_url" text,
	"charge" bigint,
	"shipped_at" timestamp with time zone,
	"applied" boolean DEFAULT false NOT NULL,
	"apply_claimed_at" timestamp with time zone,
	"restocked" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_dispatches_order_uniq" UNIQUE ("tenant_id","reseller_tenant_id","reseller_order_id"),
	CONSTRAINT "marketplace_dispatches_status_chk" CHECK ("status" in ('requested', 'shipped', 'delivered', 'returned', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "marketplace_dropship_variants" (
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE restrict,
	"variant_id" uuid PRIMARY KEY NOT NULL,
	"seller_tenant_id" uuid NOT NULL,
	"seller_variant_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "marketplace_dropship_variants" ADD CONSTRAINT "marketplace_dropship_variants_variant_fk" FOREIGN KEY ("tenant_id","variant_id") REFERENCES "variants"("tenant_id","id") ON DELETE cascade;
--> statement-breakpoint
-- A reseller may ask for a deposit to be counted; only the seller can confirm it or take money from it.
CREATE FUNCTION marketplace_courier_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user IN ('app_platform', 'app_owner') THEN RETURN NEW; END IF;
  IF (NEW.tenant_id, NEW.reseller_tenant_id, NEW.kind, NEW.amount, NEW.dispatch_id) IS DISTINCT FROM (OLD.tenant_id, OLD.reseller_tenant_id, OLD.kind, OLD.amount, OLD.dispatch_id)
     OR OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'A courier entry cannot be rewritten';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER marketplace_courier_entries_guard BEFORE UPDATE ON "marketplace_courier_entries" FOR EACH ROW EXECUTE FUNCTION marketplace_courier_guard();
--> statement-breakpoint
-- The reseller asks (and may withdraw); the seller reports what happened to the parcel.
CREATE FUNCTION marketplace_dispatch_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor uuid := nullif(current_setting('app.tenant_id', true), '')::uuid;
BEGIN
  IF current_user IN ('app_platform', 'app_owner') THEN RETURN NEW; END IF;
  IF (NEW.tenant_id, NEW.reseller_tenant_id, NEW.reseller_order_id, NEW.ship_to, NEW.lines) IS DISTINCT FROM (OLD.tenant_id, OLD.reseller_tenant_id, OLD.reseller_order_id, OLD.ship_to, OLD.lines)
     AND NOT (actor = OLD.reseller_tenant_id AND OLD.status = 'cancelled' AND NEW.status = 'requested') THEN
    RAISE EXCEPTION 'A dispatch request cannot be rewritten';
  END IF;
  IF actor = OLD.reseller_tenant_id THEN
    IF (NEW.carrier, NEW.tracking_number, NEW.tracking_url, NEW.charge, NEW.shipped_at) IS DISTINCT FROM (OLD.carrier, OLD.tracking_number, OLD.tracking_url, OLD.charge, OLD.shipped_at) THEN
      RAISE EXCEPTION 'Only the seller records the shipment';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT ((OLD.status = 'requested' AND NEW.status = 'cancelled') OR (OLD.status = 'cancelled' AND NEW.status = 'requested')) THEN
      RAISE EXCEPTION 'That step is not allowed now';
    END IF;
  ELSIF actor = OLD.tenant_id THEN
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT ((OLD.status = 'requested' AND NEW.status = 'shipped') OR (OLD.status = 'shipped' AND NEW.status IN ('delivered', 'returned'))) THEN
      RAISE EXCEPTION 'That step is not allowed now';
    END IF;
  ELSE
    RAISE EXCEPTION 'Not your dispatch';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER marketplace_dispatches_guard BEFORE UPDATE ON "marketplace_dispatches" FOR EACH ROW EXECUTE FUNCTION marketplace_dispatch_guard();
--> statement-breakpoint
ALTER TABLE "marketplace_held_stock" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_held_stock" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_courier_entries" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_courier_entries" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_dispatches" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_dispatches" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_dropship_variants" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "marketplace_dropship_variants" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "marketplace_dropship_variants" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "seller" ON "marketplace_held_stock" FOR ALL USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "reseller_read" ON "marketplace_held_stock" FOR SELECT USING (reseller_tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "seller" ON "marketplace_courier_entries" FOR ALL USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "reseller_read" ON "marketplace_courier_entries" FOR SELECT USING (reseller_tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "seller" ON "marketplace_dispatches" FOR ALL USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "reseller_read" ON "marketplace_dispatches" FOR SELECT USING (reseller_tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "reseller_deposit" ON "marketplace_courier_entries" FOR INSERT WITH CHECK (reseller_tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND kind = 'deposit' AND status = 'pending' AND dispatch_id IS NULL AND EXISTS (SELECT 1 FROM marketplace_memberships m WHERE m.tenant_id = marketplace_courier_entries.tenant_id AND m.reseller_tenant_id = marketplace_courier_entries.reseller_tenant_id AND m.mode = 'dropship' AND m.status IN ('active', 'blocked', 'left')));
--> statement-breakpoint
CREATE POLICY "reseller_ask" ON "marketplace_dispatches" FOR INSERT WITH CHECK (reseller_tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid AND status = 'requested' AND charge IS NULL AND shipped_at IS NULL AND EXISTS (SELECT 1 FROM marketplace_memberships m WHERE m.tenant_id = marketplace_dispatches.tenant_id AND m.reseller_tenant_id = marketplace_dispatches.reseller_tenant_id AND m.mode = 'dropship' AND (m.status = 'active' OR EXISTS (SELECT 1 FROM marketplace_held_stock h WHERE h.tenant_id = m.tenant_id AND h.reseller_tenant_id = m.reseller_tenant_id AND h.remaining > 0))));
--> statement-breakpoint
CREATE POLICY "reseller_change" ON "marketplace_dispatches" FOR UPDATE USING (reseller_tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (reseller_tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
-- Only the seller decides which B2B company a reseller is.
CREATE FUNCTION marketplace_membership_company_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user IN ('app_platform', 'app_owner') THEN RETURN NEW; END IF;
  IF nullif(current_setting('app.tenant_id', true), '')::uuid = OLD.reseller_tenant_id
     AND (NEW.company_id, NEW.created_company) IS DISTINCT FROM (OLD.company_id, OLD.created_company) THEN
    RAISE EXCEPTION 'Only the seller sets the company';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER marketplace_memberships_company_guard BEFORE UPDATE ON "marketplace_memberships" FOR EACH ROW EXECUTE FUNCTION marketplace_membership_company_guard();
