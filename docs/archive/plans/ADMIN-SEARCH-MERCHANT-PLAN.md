# Search and keyboard shortcuts: Merchant Dashboard (`apps/admin`)

> **Archived 2027-01-01.** History only: status lines and unticked boxes below may be out of date. What exists now: [feature register](../../01-product/feature-register.md).

Status: M0 to M3 built on `feat/admin-search` (one branch, not one per phase); not merged. Verification and gaps: the change record `changes/2026-12-03-claude-admin-search.md`. Written 2026-12-03 by Claude, re-verified against `35f48348`.
Builder: Claude (owner decision 2026-12-03; no hand-over to another agent). The owner decides every merge.
Companion, a separate product with separate data: [`ADMIN-SEARCH-SUPERADMIN-PLAN.md`](ADMIN-SEARCH-SUPERADMIN-PLAN.md).

## 1. Goal and boundary

A merchant or staff member finds anything **in their own store** (shopper orders, customers, products and the rest),
jumps to any section and starts any create task, by keyboard or touch.

It never searches other stores or platform data (tenants, platform staff, platform invoices). It never saves, deletes,
refunds or sends: it only navigates or opens a form. Not in scope: storefront search, content-body search, AI search.

The two dashboards are built separately: own plan, command list, API contract, domain service, tests and PRs. The only
shared code is a presentational kit with no data or permission knowledge (phase M0).

## 2. What exists (checked)

- No palette, global search or navigation shortcuts. `Ctrl/Cmd+B` toggles the sidebar (`@bs/ui` sidebar).
- Sidebar and permissions: `nav` in `apps/admin/src/routes/_store.tsx`; settings: `components/settings/settings-nav.ts`.
- **List pages that already read `?q=`:** orders, preorders, quotes, returns, abandoned-checkouts, products, inventory,
  customers, segments, discounts, categories, collections, reviews, finance expenses, blog, media (media also reads
  `selectedId`).
- **No URL search today:** brands, leads, form submissions, redirects (local state only), pages
  (`@bs/content-admin` `PagesScreen`, local state), locations, menus, users.
- `categories.tsx` and `collections.tsx` copy `search.q` into local state once, so a new `?q=` while the page is open
  does not update the box.
- Customer creation exists only as a dialog inside `orders_.new.tsx`; Customers has no create button.
- Entity searches use `ILIKE`; several do not escape `%` and `_`. Only `products.title` has a trigram index.
- List searches that match less than the palette will: products (title only, not SKU or barcode), orders (not invoice
  number or AWB), quotes (not phone or company), discounts (not `discount_codes`), pre-orders (not customer name).
- A support session token is not limited by HTTP method, so it can call a POST search. Every request with that token
  adds one to the session's action count and writes one `platform_audit_logs` row.
- `/settings/team` redirects to `/settings/users`.

## 3. Experience

- **Open:** `Ctrl/Cmd+K` (toggle), `/`, or a header button. Phone: icon button, full-screen palette (`100dvh`).
- **Empty query:** Recent (pages and actions), Create, Go to.
- **1 character:** local items only. **2 or more:** local items plus store records.
- **Scope chips:** All, Orders, Customers, Products, More. A chip limits `types` and raises the per-type limit to 10.
  `Backspace` on an empty input returns to All. Chips are keyboard reachable and only show permitted types.
- **Rows:** icon, title, subtitle, status badge; up to 5 per type; "See all results" opens the list with `?q=`.
- **States:** loading (old results stay), no results (suggest create actions), error with retry, rate limited.
  Local items work in every state.
- **Footer:** `↑↓ move · Enter open · Ctrl/Cmd+Enter new tab · Esc close`.
- Light and dark, theme tokens, reduced motion. Switching store clears palette state and search cache.
- Not mounted in the theme and page editors, login, invite or OAuth screens. Hidden on the payment-required screen.

### Shortcut safety

Ignore a shortcut when: `defaultPrevented`, `repeat`, `isComposing`; the target is `input`, `textarea`, `select`,
`[contenteditable]`, `[role=textbox|combobox|grid]` (bulk editors); a modal dialog is open (except `Ctrl/Cmd+K`
closing the palette); or a character shortcut has Ctrl, Meta or Alt held. `Ctrl/Cmd+K` also works from plain inputs.
Sequences time out after 1500 ms and show a "G then…" hint. `?` opens help with a "Single-key shortcuts" switch
(WCAG 2.1.4; default on; `localStorage` key `bs:shortcuts:single-key`, in `try/catch`). Show `⌘` on Apple, else `Ctrl`.

## 4. Commands

### 4.1 Go to

| Keys | Page | Permission | Keys | Page | Permission |
|---|---|---|---|---|---|
| G H | Home | none | G C | Customers | `customers.read` |
| G A | Analytics | `analytics.read` | G D | Discounts | `discounts.write` |
| G O | Orders | `orders.read` | G F | Finance | `finance.read` |
| G R | Returns | `orders.read` | G T | Themes | `theme.publish` |
| G P | Products | `products.read` | G W | Pages | `content.write` |
| G I | Inventory | `products.read` | G M | Media | `content.write` |
| G L | Collections | `products.read` | G S | Settings | `settings.write` |

Palette only: every other sidebar item (pre-orders, quotes, abandoned checkouts, categories, brands, locations,
reviews, segments, leads, form submissions, expenses, reports, blog, navigation, apps and pinned apps), every
`visibleSettingsGroups` section with keywords (gst, tax, cod, razorpay, dns, domain, delivery, logo, team),
view storefront, switch store, theme, my account, sign out.

### 4.2 Create

| Keys | Action | Target | Permission (from the domain service) |
|---|---|---|---|
| C O | Order | `/orders/new` | `orders.write` |
| C C | Customer | `/customers?create=1` (new) | `customers.write` |
| C P | Product | `/products/new` | `products.write` |
| C D | Discount | `/discounts/new` | `discounts.write` |
| C L | Collection | `/collections/new` | `products.write` |
| C G | Category | `/categories/new` | `products.write` |
| C S | Segment | `/segments/new` | `customers.write` |
| C E | Expense | `/finance/expenses?create=1` (new) | `finance.write` |
| C B | Blog post | `/online-store/blog/new` | `content.write` |
| C W | Page | `/online-store/pages?create=1` (new) | `content.write` |
| palette | Brand | `/brands?create=1` (new) | `products.write` |
| palette | Location | `/locations/new` | `products.write` |
| palette | Review | `/reviews?create=1` (new) | `products.write` |
| palette | Redirect | `/settings/redirects?create=1` (new) | `content.write` |
| palette | Invite team member | `/settings/users?create=1` (new) | `staff.manage` |

Hide create actions when the store is read-only (the context strips non-read permissions) and respect the same gates
as the target page (feature flags, plan limits): the target page shows its own message.

### 4.3 Work needed on targets

- Move the customer dialog to `components/customers/new-customer-dialog.tsx`; use it in the order screen and on
  Customers, which gains an "Add customer" button.
- `?create=1`: parse in `validateSearch`, open the existing form, drop the parameter (`replace: true`) on close, ignore
  without permission, work when already on the page. `PagesScreen` is shared with Super Admin: pass this and `q` in as
  props, do not read router state inside the shared package.
- Add `?q=` to brands, leads, form submissions, redirects and pages. Make categories and collections follow `search.q`.

## 5. Record search

### 5.1 What is searched

M2 = primary, M3 = secondary. Columns checked in `packages/db/src/schema`; confirm routes before coding.

| Phase | Type | Permission | Match on | Opens |
|---|---|---|---|---|
| M2 | `order` (includes pre-orders) | `orders.read` | `number` (with or without `#`), `email`, `phone`, shipping `fullName`, tax `invoices.number`, `fulfillments.awb`. Exclude `PEND-%`; include archived, with a badge | `/orders/$orderId` |
| M2 | `customer` | `customers.read` | `name`, `email`, `phone`; exclude `deletedAt` | `/customers/$customerId` |
| M2 | `product` | `products.read` | `title`, variant `sku`, `barcode`; exclude `deletedAt` | `/products/$id` |
| M2 | `return` | `orders.read` | return `number`, order number | `/returns/$returnId` |
| M2 | `quote` | `orders.read` | `number`, `name`, `email`, `phone`, `company` | `/quotes?q=<number>` |
| M2 | `abandoned_checkout` | `orders.read` | cart `email`, `phone`, using the list's own definition of abandoned | `/abandoned-checkouts?q=` |
| M2 | `discount` | `discounts.write` | `title`, `code`; `discount_codes.code` exact only | `/discounts/$id` |
| M2 | `collection`, `category` | `products.read` | title or name, `slug` | `/collections/$id`, `/categories/$id` |
| M3 | `brand` | `products.read` | `name` | `/brands?q=` |
| M3 | `location` | `products.read` | `name`, `pincode` | `/locations/$id` |
| M3 | `review` | `products.read` | `reviewerName`, `title` | `/reviews?q=` |
| M3 | `segment` | `customers.read` | segment name | `/segments/$segmentId` |
| M3 | `lead`, `form_submission` | `customers.read` | email; name, email, phone | `/leads?q=`, `/form-submissions?q=` |
| M3 | `page`, `post` | `content.write` | title, `slug` | page editor, `/online-store/blog/$id` |
| M3 | `menu` | `content.write` | name, handle | `/online-store/menus/$handle` |
| M3 | `media` | `content.write` | existing `media.search` vector; not trashed | `/online-store/media?selectedId=` |
| M3 | `redirect` | `content.write` | from and to paths | `/settings/redirects?q=` |
| M3 | `expense` | `finance.read` | `description`, `payee` | `/finance/expenses?q=` |
| M3 | `member` | `staff.manage` | user name, email, joined through `memberships` of this store only | `/settings/users` |

Every "See all" list must itself match what the palette matched. In M2, extend the products (SKU, barcode), orders
(invoice number, AWB) and quotes (phone, company) list searches, and the discounts list (`discount_codes`, exact),
with the same wildcard escaping.

### 5.2 API schema

`POST /admin/search`, contract `adminContract.search.global` in `packages/contracts/src/admin.ts`. POST keeps emails
and phone numbers out of URLs and access logs.

```ts
const SearchType = z.enum([ /* the types of 5.1, M2 first; M3 adds the rest */ ]);

input: z.object({
  q: z.string().trim().min(2).max(100),
  types: z.array(SearchType).min(1).max(22),
  limit: z.number().int().min(1).max(10).default(5),     // per type
})

output: z.object({
  groups: z.array(z.object({
    type: SearchType,
    hasMore: z.boolean(),                                // fetch limit+1, never count(*)
    items: z.array(z.object({
      id: z.string(),                                    // menu: handle
      title: z.string(),
      subtitle: z.string().nullable(),
      status: z.string().nullable(),
      money: z.object({ amount: z.number().int(), currency: z.string() }).nullable(),
      exact: z.boolean(),
    })),
  })),
})
```

The app maps `type` + `id` to a typed route; the server returns no URLs. The app sends primary types first and
secondary types in a second request, so common results are not delayed.

### 5.3 Service rules (`packages/domain/src/admin/search.ts`)

- Handler in `apps/web/src/server/api.ts` stays thin.
- Run only types the context may read (`hasPermission`); drop the rest silently. If the caller can read none, throw
  `Forbidden`.
- Inside `withTenant`, **and** filter `tenantId` explicitly in every query and join.
- Escape wildcards (`q.replace(/[\\%_]/g, "\\$&")`); parameterised SQL only.
- Rank exact 0, prefix 1, contains 2; then newest; then id. With 4 or more digits, also compare phone digits only.
- One transaction, `SET LOCAL statement_timeout = '2s'`, queries in sequence.
- No writes except the rate-limit counter; no audit row; no cache.
- `checkRateLimit`: 240 requests per 60 s per user and store; `TOO_MANY_REQUESTS` with `retryAfter`.
- Never log `q` or results; log duration, counts, request id.
- Support sessions get the same permission filtering. The "no audit row" rule above is about the service: the
  support-token audit row per request stays. To keep that trail readable, a support session sends one request (all
  types) instead of two, with a 500 ms debounce.
- Add `admin.search.global` to `packages/domain/test/isolation.int.test.ts` (unmapped procedures fail the suite).

### 5.4 Performance

p95 under 300 ms per request with 50,000 orders, 20,000 customers, 10,000 variants, plus a second large store.
Attach `EXPLAIN (ANALYZE, BUFFERS)` for each query. Add an index only where the budget is missed:
`CREATE INDEX CONCURRENTLY`, one statement per file, per `docs/migrations.md`. If the migration runner cannot run
it outside a transaction, stop and ask the owner.

## 6. Front-end design

| File | Job |
|---|---|
| `packages/ui/src/command/` (M0, subpath `@bs/ui/command`) | Palette view, shortcut hook, local matcher, help dialog. Props only: no fetching, permissions or routes |
| `apps/admin/src/lib/commands.ts` | Pure `buildCommands(permissions)`; sidebar `nav` moves here so the two cannot drift |
| `apps/admin/src/lib/search-routes.ts` | `type` + `id` to typed route and "See all" link |
| `apps/admin/src/components/global-search.tsx` | Query, scope chips, recents; mounted by `_store.tsx` |

- Command shape: `{ id, title, group, keywords?, icon?, shortcut?: [string,string], href?, run? }`.
- `cmdk` (already installed) with `shouldFilter={false}`.
- Modal: `ModalDialog` from `@bs/blocks/native-dialog` (`AGENTS.md` 3a). `@bs/ui` gains that workspace dependency;
  the subpath keeps it out of the storefront. On a cycle or lint boundary, stop and report.
- TanStack Query key `["search", storeId, scope, q]`; 200 ms debounce; abort stale requests; keep previous data;
  `staleTime` 30 s, `gcTime` 60 s; no retry on 4xx.
- Lazy-load the palette. Announce result counts politely.
- Recents hold **command ids only**, never record names or ids (shared computers). Never put `q` in storage,
  analytics or error breadcrumbs.
- Keep the old `CommandPalette` export working until the Super Admin work removes it.

## 7. Phases (one PR each)

| Phase | Scope | Accept when |
|---|---|---|
| **M0** | Shared kit and its tests | Guards (including IME), matcher, dialog focus return and help switch are tested; Super Admin still builds unchanged |
| **M1** | Palette, shortcuts, all commands, create targets, `?q=` gaps | Every row of 4 works; a limited role sees no forbidden item or shortcut; typing in fields, grids and editors never triggers; customer dialog behaves as before from orders; `Ctrl+B` unaffected; desktop and 375 px |
| **M2** | Primary record search | Each type found by each listed column; real-database tests prove store isolation (same order number and email in two stores), each permission, literal `%`/`_`, `PEND-` and deleted exclusions; isolation suite and 429 pass; no stale results across stores; performance met |
| **M3** | Secondary types, scope "More", recents, e2e in `e2e/admin.spec.ts`, docs | Same tests per type; e2e finds an order and creates a customer; `ARCHITECTURE.md`, `admin-ui-standards.md`, ADR-053, `progress.md` updated |

## 8. How Claude builds it

Order across both plans: **M0, M1, M2, M3, then S1, S2, S3.** One branch (`feat/search-merchant-m<N>`) and one pull
request per phase, from the latest `origin/main`, claimed in `progress.md`, with a change record. A phase starts only
after the previous one is merged and its `main` run has deployed. `AGENTS.md` applies in full (rules 2, 3, 4, 10, 15
directly). No new third-party dependency. No storefront, payment, shipping-integration or production work.

Before UI code, search and retrieve the Modern Web Guidance guides: `dialog`, `platform-controls-dismiss-dialog`,
`accessibility`, `forms`, `ime-safe-enter-submit`, `performance`.

```bash
pnpm typecheck && pnpm lint && pnpm build && pnpm docs:check
pnpm test:affected
pnpm --filter @bs/domain test:heavy
npx -y modern-web-guidance@latest legacy-scan <touched-folder> --json
```

Walk the app keyboard-only, desktop and 375 px, light and dark, on local data only. State what was not run. Each
phase also gets a code review of the diff (tenant filters, permissions, escaping, logging) before the PR is offered.
There is no second agent checking the work, so the pull request lists the evidence for each acceptance criterion.
Claude merges only on the owner's go-ahead, with CI green and no `main` run in progress (a merge deploys to production).

## 9. Owner decisions (defaults)

| Question | Default |
|---|---|
| Recently opened records in the palette? | No, pages and actions only |
| Single-key shortcuts on by default? | Yes, with an off switch |
| "Add customer" button on Customers? | Yes |
| Release M1 before record search? | Yes |
| Include archived orders in results? | Yes, badged |

Later: typo tolerance, content-body search, searching by product on an order, list `J`/`K` keys, remappable keys.
