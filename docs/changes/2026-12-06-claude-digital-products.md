# Digital products: files, links, messages and licence keys

- **Date:** 2026-12-06
- **Agent:** claude
- **Branch:** `feat/digital-products` (merged in #389, `6eacc73`)
- **Area:** db, contracts, domain, web, admin
- **Type:** feature
- **Supersedes:** none

## Summary
Merchants can sell digital products next to physical ones. A product is `physical` or `digital`; a digital one is delivered from the buyer's account after payment (files, links, messages, licence keys), is paid online only, ships nothing and is not returnable. All phases of `docs/DIGITAL-PRODUCTS-PLAN.md` were built together on the owner's instruction; the owner's decisions are at the top of that plan and in ADR-060.

## What changed
- **Database** (migration `0131_digital_products`, hand-written because `drizzle-kit generate` needs a terminal): `products.kind`, `products.digital_settings`, `store_settings.digital_settings`, tables `digital_assets`, `digital_entitlements`, `digital_download_events`, `digital_license_keys` (forced RLS, composite tenant foreign keys), quotas `digital_storage_mb` and `digital_file_mb` seeded for every tier.
- **Contracts** `packages/contracts/src/digital.ts` (`admin.digital.*`, 19 procedures), `kind` on the product create, update and output schemas.
- **Domain** `packages/domain/src/digital/` (assets, entitlements, storage, revoke, checkout-info); checkout (`orders/checkout.ts`) needs a signed-in customer, refuses COD, records consent, and skips shipping and the address for a digital-only cart; draft orders refuse COD; refunds (full) and cancellation revoke access; jobs `digital.grant`, `digital.deliver`, `digital.sweep`; two email templates; store deletion also removes sold files.
- **Web** `/account/downloads` (library), `/api/storefront/digital/download`, checkout digital mode (country and state only, no shipping step, no COD, sign-in notice, consent box), thank-you link, product page delivery note.
- **Admin** product editor "Product type" and "Files and access" cards (upload with progress, replace, links, messages, licence keys, per-product limits, notify buyers), order page "Digital delivery" card (resend, reset, extend, revoke, restore, download log), Settings > Digital products (defaults and storage use).
- **Env**: none new. Uploads need `R2_PRIVATE_BUCKET_NAME` (already used for return photos); licence keys need `TENANT_SECRETS_KEY`.

## Decisions and trade-offs
See ADR-060. Notable: account required instead of token links; files in `digital/<tenantId>/...` outside the `tenants/` prefix so the return-photo clean-up rule cannot delete them; the download count is a handed-out link, not a finished transfer.

## Verification
- Ran: typecheck for `@bs/db`, `@bs/contracts`, `@bs/domain`, `@bs/web`, `@bs/admin` (clean). `digital.int.test.ts` against real Postgres: 9 pass (COD refusal, sign-in, grant idempotency, limit, extra downloads, reset, expiry, revoke and restore, cancel revokes, licence keys and short pool, tenant isolation). `digital.test.ts`: 8 pass. `isolation.int.test.ts -t digital`: 95 pass (all 19 procedures mapped, permission denial and success).
- That run found two real bugs, fixed: an array parameter that broke the download count query, and duplicate licence keys inside one batch were not counted.
- Gate: `pnpm docs:check` ok; `pnpm lint` 0 errors; `pnpm typecheck` 19/19; `pnpm test:fast` all 18 packages pass (domain 879, web 328, admin 168, blocks 319); `pnpm build` 6/6; heavy: `isolation.int.test.ts` 2152 pass, `@bs/db` int 28 pass, 17 checkout, order, refund, quota, plan, deletion and email suites 126 pass (local shared Postgres, serial).
- Browser walk (2026-12-06, local dev stack: dev Postgres with migration 0131, web on 3000, admin on 5180, desktop and 375 px, throwaway TENANT_SECRETS_KEY in the web process only): Settings > Digital products (defaults, quota bar 50 GB / 2 GB, "uploads not switched on" notice); product type radio group on a new product (toggling hides and shows the returns and shipping cards); saved a digital product; Files and access card: added a licence-key pool, pasted 4 keys with one duplicate ("3 added, 1 already in the pool"), added a message, saw the "TENANT_SECRETS_KEY missing" error before the key was set; storefront product page ("Instant digital delivery" note); digital-only checkout (no shipping address, state only, phone optional, COD gone, clear message when no online method is on); buyer signed in: /account/downloads shows the licence key and message (decrypted); admin order page "Digital delivery" card, Revoke with a required reason, buyer then sees "Access removed". The paid order was seeded with the same domain calls the integration test uses, because a real online payment cannot run locally (rule 14).
- Defects found in the walk and fixed: (1) a digital product showed "Out of stock" because variants default to tracked inventory with no stock row; digital variants are now forced untracked on create, product update, variant create/update and option generation (`digital/untracked.ts`, test "never tracks inventory for a digital product"); (2) the product type cards were crammed side by side in the narrow sidebar, now stacked; (3) the file and message rows overflowed the card at 375 px, now `min-w-0`; (4) the empty payment message now says digital items need online payment.
- Re-ran after the fixes: web and admin typecheck, lint 0 errors, `legacy-scan` 0 findings, and 73 tests across catalog, inventory, export and digital suites pass.
- NOT verified: a real upload to R2 (no private bucket locally; the signed URLs were only built against a fake client), a real online payment end to end (test-mode keys only, rule 14), the delivery emails rendered, keyboard-only use, the Super Admin quota screens, the refund-triggered revoke (covered by the same function the cancel test uses).
- Modern Web Guidance: `legacy-scan` found 0 issues in `apps/admin/src/components/product`, `components/order`, `routes/_store/settings/digital.tsx`, `apps/web/src/components/checkout` and the downloads page. Guides were not searched one by one; applied by hand: native radio group in a fieldset for the product type, a `<label>` on every input, `inputMode` numeric, `role="status"` for upload progress. Deviations: none known. Still to do: keyboard-only pass in a browser.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (tables, migration 0131, queues, routes, new section 27)
- [x] ADR-060
- [x] `DEPLOYMENT.md` (private bucket also holds sold files)
- [x] `progress.md` (in flight)

## Follow-ups and open questions
- **Owner/accountant:** SAC code and place of supply for digital supplies, refund-policy wording for digital items, and live payment keys before real sales.
- Orders list filter "Has digital items", bulk import/export "kind" column, per-variant asset assignment in the admin, and a licence-pool low-stock notice are not built.
- Super Admin quota screens should show the two new quota keys through the existing quota system; not checked in a browser.
- Notion rows for this change are not updated yet.

## Definition of done
The gate and the scanner are done. Not complete until the Notion update and the owner's items above are done.
