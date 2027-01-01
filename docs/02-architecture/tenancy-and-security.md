# Tenancy and security

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01. Moved from `docs/ARCHITECTURE.md`; statements not named in the [issue log](../ISSUE-LOG.md) were moved as written, not re-verified.

## 6. Tenancy and security model

- **Automatic category and collection conditions (2026-12-16):** the rules of an automated category or collection are built by `buildRulesCondition` (`storefront/catalog.ts`), used by the category page, the categories archive, the collection page, discount scopes and the sitemap. Category, collection and brand rules accept an id, a slug, a pasted page address or a name; a category or collection rule on an automated one counts the products its own rules pick (loops are cut); a rule that cannot be evaluated matches nothing (before, it was ignored and could match everything). New rule field `collection`; `is_set` and `is_not_set` work for tag, product type and brand. The editor offers only the operators each field supports.

Read ADR-002 before touching anything here. The invariants:

1. **Every tenant table is declared with `tenantTable()`** (`packages/db/src/tenant-table.ts`): adds `tenant_id`, enables RLS and the `tenant_isolation` policy using `nullif(current_setting('app.tenant_id', true), '')::uuid`. The migration for the table must also run `forceRlsSql(name)` (drizzle-kit cannot emit `FORCE ROW LEVEL SECURITY`); the isolation suite asserts `relforcerowsecurity` for every tenant table.
2. **Composite foreign keys** between tenant tables (`tenantForeignKey`: `(tenant_id, col) -> (tenant_id, id)`) so a row can never reference another tenant's row.
3. **Only `packages/db` and `packages/domain` may import `@bs/db`, `drizzle-orm`, `pg` or `postgres`.** Everything else calls a domain service. Enforced by ESLint (`no-restricted-imports` in `packages/config/eslint/index.js`).
4. **Cache tags are tenant-prefixed**: `tenantTag(ctx, kind, id?)` -> `t:{tenantId}:{kind}[:{id}]`. Kinds: product, collection, category, page, theme, nav, store-shell, seo, storage, blog. Rule `bs/tenant-cache-tag`.
5. **No merchant code runs on our servers** (ADR-010): themes and pages are validated JSON blocks with enumerated props, safe links and allow-listed video hosts. No custom JS/CSS/Liquid.
6. **Secrets**: tenant provider credentials are AES-256-GCM encrypted in `tenant_secrets` (`TENANT_SECRETS_KEY`, alias `ENCRYPTION_KEY`) and never returned to a browser (UI sees set/not-set).
7. **Platform isolation**: platform session cookie is host-only; only `SUPERADMIN_ORIGINS` may call it with credentials; MFA required unless the platform owner turns it off in the Super Admin (Platform Staff page; `platform_settings.require_staff_mfa`, audited `platform_settings.update` — absence of the row means required in production, optional when `APP_ENV=local`, so local stacks skip the authenticator dance); support access to a store needs the merchant's consent (`support_sessions`, standing consent).
8. **Quotas and rate limits** (ADR-013, ADR-015): per-tenant quotas, size tiers, `rate_limit_counters`; login failure limiter for admin.
9. **Browser headers**: nosniff, referrer policy, permissions policy and HSTS on every response (`apps/web/next.config.ts`). An **enforced, nonce-based strict Content-Security-Policy** on every page (ADR-052): `src/middleware.ts` makes a fresh nonce per request, `src/lib/csp.ts` builds the policy (`'nonce-…' 'strict-dynamic'`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors` self plus `ADMIN_ORIGINS`), Next puts the nonce on its scripts and `getNonce()` (`src/lib/nonce.ts`) on ours. Trusted Types is report-only. Pages are rendered per request because of the nonce. CDN scripts carry Subresource Integrity (Ruttl).
10. Tests that guard this: `packages/domain/test/isolation.int.test.ts` (525+ cases), `storefront-isolation.int.test.ts`, `apps/platform/test/rbac.int.test.ts`, `audit-coverage.int.test.ts`.

---

**Store states** (`system/tenant-lifecycle.ts`): provisioning, trial, active, past_due, suspended, archived, closed, deletion_requested, deleted. `closed` is the owner closing their own store (ADR-075, `saas/store-closure.ts`, `admin.storeClosure.*`): storefront 503 and noindex, admin read-only except billing and reactivation, data kept at least 90 days, deletion only by the platform owner.

**Changelog** (ADR-076, `packages/domain/src/changelog`): written in Super Admin (`platform.changelog.*`), read by `/changelog` on the platform site or its own host (`CHANGELOG_HOST`, noindex) and by the dashboard's "What's new" (`admin.account.whatsNew`).

**Business compliance** (ADR-077, `packages/domain/src/compliance`): GSTIN and FSSAI with private certificates, reviewed in Super Admin; `admin.compliance.*`, `platform.compliance.*`.
