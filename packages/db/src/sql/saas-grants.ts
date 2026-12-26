/**
 * Extra privileges for app_saas (see roles.ts). Applied after every migration run, not from a one-time
 * migration, so it works whichever order the role and the tables came into existence in. Idempotent.
 *
 * app_saas inherits everything app_rw has (it is a member of app_rw). On top of that it may write the
 * platform-owned tables the self-service paths need. It still cannot touch plans, reserved slugs, quota
 * definitions/overrides, platform staff, feature flags or theme templates, and platform_audit_logs stays
 * insert-only for everyone except app_platform.
 */
export const APP_SAAS_WRITABLE_TABLES = [
  // Self-service signup creates the organization and tenant rows; the tenant runtime (app_rw) cannot.
  "organizations",
  "tenants",
  "signup_leads",
  "slug_reservations",
  "tenant_size_tiers",
  "subscriptions",
  "platform_invoices",
  "quota_events",
  "tenant_owner_invites",
  // Promo codes are redeemed while a store is created (ADR-035).
  "promotions",
  "tenant_promotions",
  // The billing webhook issues gapless invoice numbers and reads the Razorpay plan ids (billing B2, B4).
  "platform_invoice_counters",
] as const;

export const APP_SAAS_GRANTS_SQL = `
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_saas') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ${APP_SAAS_WRITABLE_TABLES.map((t) => `"${t}"`).join(", ")} TO app_saas;
    -- The platform's billing credentials (ADR-036): read-only, for the billing webhook and subscribe paths.
    GRANT SELECT ON TABLE "platform_billing_settings", "platform_razorpay_plans" TO app_saas;
    -- Added in 0170: an owner closes and reactivates their own store (ADR-075). Never deleted by this role.
    IF to_regclass('public.tenant_closures') IS NOT NULL THEN
      GRANT SELECT, INSERT, UPDATE ON TABLE "tenant_closures" TO app_saas;
    END IF;
    -- Added in 0165: stores see their own refunds and credit notes.
    IF to_regclass('public.platform_refunds') IS NOT NULL THEN
      GRANT SELECT ON TABLE "platform_refunds" TO app_saas;
    END IF;
    -- Added in 0167: the trial sweep records the day's recurring revenue and store counts.
    IF to_regclass('public.platform_daily_metrics') IS NOT NULL THEN
      GRANT SELECT, INSERT, UPDATE ON TABLE "platform_daily_metrics" TO app_saas;
    END IF;
    -- Added in 0136: a test that migrates only part-way has no such table yet.
    IF to_regclass('public.platform_intro_plans') IS NOT NULL THEN
      GRANT SELECT ON TABLE "platform_intro_plans" TO app_saas;
    END IF;
  END IF;
END $$;`;
