# Search and keyboard shortcuts: Super Admin (`apps/superadmin`)

> **Archived 2027-01-01.** History only: status lines and unticked boxes below may be out of date. What exists now: [feature register](../../01-product/feature-register.md).

Status: S1 to S3 built on `feat/admin-search` (one branch, not one per phase); not merged. Verification and gaps: the change record `changes/2026-12-03-claude-admin-search.md`. Written 2026-12-03 by Claude, re-verified against `35f48348`.
Builder: Claude (owner decision 2026-12-03; no hand-over to another agent). The owner decides every merge.
Companion, a separate product with separate data: [`ADMIN-SEARCH-MERCHANT-PLAN.md`](ADMIN-SEARCH-MERCHANT-PLAN.md).

**Depends on** the shared presentational kit `@bs/ui/command` (phase M0 of the merchant plan, which also defines its
components and the shortcut safety rules). Nothing else is shared.

## 1. Goal and boundary

Platform staff find a store (tenant) and the platform's own records, jump to any section and start platform tasks.

**Never searched:** shoppers, shopper orders, store catalog or content, store payment transactions, tenant notes,
audit-log contents. Platform roles bypass row-level security, so this boundary is enforced by which queries exist.
Store data is reached only through an audited support session.

The palette only navigates or opens a form. It never suspends, deletes, changes plans or starts a support session.

## 2. What exists (checked)

- A basic `Ctrl+K` palette in `pages/Layout.tsx` with a hand-written list that duplicates `navGroups` and misses the
  Storefront pages and others. No record search. The header always says "Ctrl K". `pages/Kit.tsx` also uses it.
- **No list page reads a search term from the URL.** Tenants, Domains, Ledger and Audit log have local search state;
  Signups, Support, Staff, Promotions and Themes have no search box. `TenantDetail` tabs are local state.
- Lists are capped (signups and invoices request 100), so linking to a list can miss an older record.
- **Defect:** the Domains filter does nothing. The page sends `search`, `listPlatformDomains` ignores it, and the page
  does not filter. The page also swaps to a skeleton on each keystroke's refetch.
- `listPlatformTenants` loads every store and filters in memory; do not reuse it for search.
- UI hides Staff and Storefront from `platform_support`; the server requires `platform_admin` for both.

## 3. Experience

Same behaviour as the merchant palette (open with `Ctrl/Cmd+K`, `/` or the header button; local items from 1
character, records from 2; `G` and `C` sequences; `?` help with the single-key switch; phone full screen).

- Scope chips: All, Stores, Domains, Billing, More.
- A store row shows name, slug, status, plan. Its secondary actions (`→` or a button): Overview, Domains, Billing,
  Members, Audit, Open storefront, Copy store ID. `Enter` opens Overview.
- Not mounted in the theme editor, page editor, login or invitation screens.

## 4. Commands

`apps/superadmin/src/lib/commands.ts`: pure `buildCommands(role)` read by sidebar, palette, shortcuts and help.
Delete `commandActions`.

### 4.1 Go to

| Keys | Page | Keys | Page |
|---|---|---|---|
| G H | Overview | G S | Support sessions |
| G T | Tenants | G Y | System and queues |
| G D | Domains | G B | Backups |
| G P | Plans | G A | Audit log |
| G L | Invoices and transactions | G I | Integrations |
| G Q | Quotas and tiers | G F | Feature flags |

Palette only: promotions, marketplace, signups, themes, notifications, every integration sub-page (email, SMS,
WhatsApp, storage, payments, billing, auth), Storefront pages, blog, navigation, media and settings
(`platform_admin`+), staff (`platform_admin`+), sign-in page, branding, my account, password, theme, sign out.

### 4.2 Create (roles read from `apps/platform/src/app.ts` and domain services)

| Keys | Action | Target | Minimum role |
|---|---|---|---|
| C S | Store | `/tenants/create` | `platform_admin` |
| C T | Theme | `/templates?create=1` (new) | `platform_admin` |
| C R | Promotion | `/promotions?create=1` (new) | `platform_owner` |
| C U | Invite staff | `/staff?create=1` (new) | `platform_admin` |
| C B | Platform blog post | `/storefront/blog/new` | `platform_admin` |
| C W | Platform page | `/storefront/pages?create=1` (new) | `platform_admin` |

Existing create buttons shown to roles the server refuses are a separate finding: record it, do not fix it here.

## 5. Record search

### 5.1 What is searched

| Phase | Type | Role | Match on | Opens |
|---|---|---|---|---|
| S2 | `tenant` (`kind = 'store'` only) | any active staff | `name`, `slug`, `storeNumber`, exact `id`, owner name, email, phone, any of its hostnames. Deleted and archived included, badged | `/tenants/$id` |
| S2 | `domain` | any active staff | `hostname` | `/tenants/$id?tab=domains` |
| S2 | `invoice` (platform to store) | any active staff | `platform_invoices.number`, store name | `/ledger?tab=invoices&q=` |
| S2 | `support_session` | any active staff | `ticketRef`, store name or slug | `/support?q=` |
| S3 | `signup` (platform's own leads) | any active staff | `email`, `name`, `businessName`, `desiredSlug`, `phone` | `/signups?q=` |
| S3 | `theme` | any active staff | `name`, `code` | `/templates/$code/editor` |
| S3 | `promotion` | any active staff | `code`, `name` | `/promotions?q=` |
| S3 | `staff` | `platform_admin`+ | user name, email, joined through `platform_staff` only | `/staff?q=` |

### 5.2 Deep links (required, not optional)

- Add `validateSearch` for `q` to Tenants, Domains, Ledger (also `tab`), Support, Signups, Promotions, Staff;
  `tab` to `TenantDetail`. Routes are code-defined in `router.tsx`.
- Pages without a search box get one, with a clear button.
- **Filtering must happen on the server** for capped lists (ledger invoices, signups, support sessions) so a record
  found by search is also found on its page. Add `search` to those contracts and services.
- Fix the Domains filter (honour `search` in `listPlatformDomains`, keep the page mounted while refetching) with a
  test.

### 5.3 API schema

`POST /platform/search`: new `platformSearchContract.global`, added to `platformContract` as `search`.

```ts
const PlatformSearchType = z.enum(["tenant","domain","invoice","support_session","signup","theme","promotion","staff"]);

input: z.object({
  q: z.string().trim().min(2).max(100),
  types: z.array(PlatformSearchType).min(1).max(8),
  limit: z.number().int().min(1).max(10).default(5),
})

output: z.object({
  groups: z.array(z.object({
    type: PlatformSearchType,
    hasMore: z.boolean(),
    items: z.array(z.object({
      id: z.string(),                       // theme: code
      tenantId: z.string().nullable(),
      title: z.string(),
      subtitle: z.string().nullable(),
      status: z.string().nullable(),
      money: z.object({ amount: z.number().int(), currency: z.string() }).nullable(),
      primaryHostname: z.string().nullable(), // tenant: "Open storefront"
      exact: z.boolean(),
    })),
  })),
})
```

### 5.4 Service rules (`packages/domain/src/platform/search.ts`)

- Handler uses `requireStaff()`; the service calls `assertPlatformStaff` and checks the role per type, dropping
  types the caller may not read.
- Search in SQL with `LIMIT`, escaped wildcards, parameters only. Cast `citext` to text where needed.
- Select only the columns in the response: never `select()` a whole row.
- Rank exact, prefix, contains; then newest; then id. `statement_timeout` 2 s.
- No audit row (read only). Add `search.global` to `NOT_AUDITED` in
  `apps/platform/test/audit-coverage.int.test.ts` with the reason.
- Rate limit 240 per 60 s per staff user (`checkRateLimit`; confirm `app_platform` may write the counter).
- Never log `q` or results.
- No migration expected at current scale; measure with 5,000 stores (p95 under 300 ms) before adding any index.

## 6. Front end

`apps/superadmin/src/lib/commands.ts`, `lib/search-routes.ts`, `components/global-search.tsx` (mounted by
`Layout.tsx`). Query key `["platform","search",scope,q]`; debounce, abort and cache settings as in the merchant plan.
Clear the cache on sign out. Recents hold command ids only. When `Kit.tsx` has moved to the new kit, delete the old
`packages/ui/src/components/command-palette.tsx`.

## 7. Phases

| Phase | Scope | Accept when |
|---|---|---|
| **S1** | New palette, registry, shortcuts, create targets | Every row of 4 works; test each of the three roles; support never sees admin-only items; typing never triggers; `Ctrl+B` unaffected; desktop and 375 px |
| **S2** | Tenant, domain, invoice, support search and their deep links; Domains fix | Each match column works; real-database tests: per role, unauthenticated refused, `kind` other than store excluded, literal `%`/`_`; audit coverage passes; every result opens a page that shows it, including records beyond the first 100 |
| **S3** | Signup, theme, promotion, staff search and links; e2e; docs | Support gets no staff results; e2e in `e2e/superadmin.spec.ts`; `ARCHITECTURE.md`, ADR-053, `progress.md` updated; a test asserts the service touches no shopper or catalog table |

## 8. How Claude builds it

Starts after merchant phases M0 to M3. Same method as section 8 of the merchant plan: branch
`feat/search-superadmin-s<N>`, one pull request per phase. `AGENTS.md` in full (rules 2, 3, 4, 6, 9, 15). No new
third-party dependency, no production work.

```bash
pnpm typecheck && pnpm lint && pnpm build && pnpm docs:check
pnpm test:affected
pnpm --filter @bs/domain test:heavy
pnpm --filter @bs/platform test -- --no-file-parallelism
npx -y modern-web-guidance@latest legacy-scan <touched-folder> --json
```

Walk the screens as owner, admin and support. Review the diff to confirm no shopper data can be returned. Merge as in
the merchant plan.

## 9. Owner decisions (defaults)

| Question | Default |
|---|---|
| May Super Admin search shoppers or store orders? | No (owner, 2026-12-03) |
| Include deleted and archived stores? | Yes, badged |
| Include signup leads (names, emails, phones of prospects)? | Yes |
| Fix the Domains filter now rather than wait for S2? | Wait; say if you want it sooner |
