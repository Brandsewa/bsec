-- ADR-058: six editable system roles. Stored permission arrays become authoritative, so write out everything that was
-- implied or topped up at check time before (settings.write catch-all, finance.* from the role name). Data only.
-- roles is a tenant table under forced RLS, so visit each tenant under its own context.
DO $$
DECLARE
  t uuid;
BEGIN
  FOR t IN SELECT id FROM tenants LOOP
    PERFORM set_config('app.tenant_id', t::text, true);
    -- 1. settings.write used to satisfy these families.
    UPDATE roles SET permissions = ARRAY(SELECT DISTINCT unnest(permissions || ARRAY['settings.read', 'settings.manage', 'branding.manage', 'storefront.manage', 'checkout.manage', 'shipping.manage', 'taxes.manage', 'orders.settings.manage', 'returns.manage', 'notifications.manage', 'domains.manage', 'policies.manage', 'privacy.manage', 'audit.read', 'markets.manage', 'apps.manage']::text[])), updated_at = now()
    WHERE tenant_id = t AND 'settings.write' = ANY (permissions);
    -- 2. Cancelling was part of orders.write; plan and billing was visible with settings.read.
    UPDATE roles SET permissions = array_append(permissions, 'orders.cancel'), updated_at = now()
    WHERE tenant_id = t AND 'orders.write' = ANY (permissions) AND NOT 'orders.cancel' = ANY (permissions);
    UPDATE roles SET permissions = array_append(permissions, 'billing.read'), updated_at = now()
    WHERE tenant_id = t AND 'settings.read' = ANY (permissions) AND NOT 'billing.read' = ANY (permissions);
    -- 3. The admin role keeps every permission except payments.manage (finance.* were topped up from the role name).
    UPDATE roles SET permissions = ARRAY(SELECT DISTINCT unnest(permissions || ARRAY['products.read', 'products.write', 'orders.read', 'orders.write', 'orders.refund', 'orders.delete', 'customers.read', 'customers.write', 'discounts.write', 'content.write', 'theme.publish', 'settings.write', 'staff.manage', 'analytics.read', 'exports.run', 'finance.read', 'finance.write', 'settings.read', 'settings.manage', 'branding.manage', 'storefront.manage', 'checkout.manage', 'shipping.manage', 'taxes.manage', 'orders.settings.manage', 'returns.manage', 'notifications.manage', 'domains.manage', 'policies.manage', 'privacy.manage', 'audit.read', 'markets.manage', 'apps.manage', 'ai.manage', 'orders.cancel', 'inventory.write', 'discounts.read', 'leads.read', 'taxes.read', 'billing.read']::text[])), updated_at = now()
    WHERE tenant_id = t AND name = 'store_admin' AND is_system = true;
    -- 4. The finance role gains refunds and the reads it needs.
    UPDATE roles SET permissions = ARRAY(SELECT DISTINCT unnest(permissions || ARRAY['finance.read', 'finance.write', 'orders.read', 'orders.refund', 'analytics.read', 'taxes.read']::text[])), updated_at = now()
    WHERE tenant_id = t AND name = 'store_finance' AND is_system = true;
    -- 5. Create the roles the store does not have yet.
    INSERT INTO roles (tenant_id, name, is_system, permissions) VALUES
      (t, 'store_finance', true, ARRAY['finance.read', 'finance.write', 'orders.read', 'orders.refund', 'analytics.read', 'taxes.read']::text[]),
      (t, 'store_staff', true, ARRAY['orders.read', 'orders.write', 'orders.cancel', 'products.read', 'inventory.write', 'customers.read', 'customers.write', 'discounts.read']::text[]),
      (t, 'store_marketer', true, ARRAY['products.read', 'discounts.write', 'content.write', 'analytics.read', 'leads.read']::text[]),
      (t, 'store_developer', true, ARRAY['products.read', 'products.write', 'content.write', 'theme.publish', 'analytics.read', 'settings.read', 'branding.manage', 'storefront.manage', 'checkout.manage', 'shipping.manage', 'taxes.manage', 'domains.manage', 'apps.manage']::text[])
    ON CONFLICT (tenant_id, name) DO NOTHING;
  END LOOP;
  PERFORM set_config('app.tenant_id', '', true);
END $$;
