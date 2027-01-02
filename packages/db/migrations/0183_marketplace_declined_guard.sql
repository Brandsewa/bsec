-- Marketplace dropship (ADR-080): the record of left-out units is the reseller's, like the request's lines.
CREATE OR REPLACE FUNCTION marketplace_dispatch_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor uuid := nullif(current_setting('app.tenant_id', true), '')::uuid;
BEGIN
  IF current_user IN ('app_platform', 'app_owner') THEN RETURN NEW; END IF;
  IF (NEW.tenant_id, NEW.reseller_tenant_id, NEW.reseller_order_id, NEW.ship_to, NEW.lines, NEW.declined) IS DISTINCT FROM (OLD.tenant_id, OLD.reseller_tenant_id, OLD.reseller_order_id, OLD.ship_to, OLD.lines, OLD.declined)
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
