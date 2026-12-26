# Fix plan: 25 December test round

**For:** the fixer (role in `docs/QA-WORKFLOW.md`). **Reviewer and orchestrator:** Claude. **Date:** 2026-12-25.
Findings are on the Notion Quality Board, tasks "25 Dec round · 1" to "· 10". `1-F2` means task 1, finding F2.

Tested commit: `44c27701`. 45 findings: 1 S1, 12 S2, 24 S3, 8 S4. Tracing them turned up one more blocker (X1), which is the most
important fix here. Causes marked *not confirmed* must be reproduced before you change anything.

## How to work

1. Read `AGENTS.md`, `docs/QA-WORKFLOW.md`, `docs/MERCHANT-DESIGN-SYSTEM.md`, then this file.
2. Work in your own worktree and branch, cut from `integration/dec-25`:
   `git -C <repo> worktree add -b fix/dec-25-round-1 <fixer worktree> integration/dec-25`, then `pnpm install --frozen-lockfile`.
3. **Step 0.** Merge the earlier redesign fixes: `git merge --no-ff fix/qa-3-admin-redesign`. One conflict is expected, in
   `apps/web/src/app/account/register/page.tsx`: keep this branch's phone field with its country code **and** the QA-3
   accessibility changes. Several layout findings below may already be solved by it; re-check them before writing code.
4. Do the batches in order. One commit per batch at least, imperative subject, your own trailer, files staged by explicit path.
5. For every fix in batches 1 and 2, write the failing test first, see it fail, then fix.
6. Change only what the finding needs. No refactoring, no new dependency, no reformatting. If a fix seems to need a new table, column
   or an owner decision, stop and write the question on the task.
7. Migrations 0170 to 0176 are fixed; never edit them. The only new migration allowed is `0177` (see 7-F2).
8. **Local only.** No push, pull request, merge to `main`, deploy, production, or real keys.
9. Memory is short on this machine: run one heavy command at a time (install, build, typecheck, tests) with `TURBO_CONCURRENCY=1`.
10. On each Notion task: set Status to `Fixing`, and fill the empty `Builder:` line of each finding with one of
    "Fixed in <commit>: what changed", "Not a bug: why", or "Needs a decision: question". Do **not** set `Ready for retest` or
    `Passed`: the orchestrator reviews first.

To see your work: stop the test version, then start it from your worktree after a build.
`powershell -ExecutionPolicy Bypass -File <local notes>/try-dec25.ps1 stop`, then the same with `start -Repo <fixer worktree>`.

## Batch 1: stock and lost customers (S1)

### X1 · S1 · Cash on delivery orders stop holding stock after 30 minutes, and confirming them later never takes the stock out
Found from the tester's note on task 3 and **proven with a real-database test**: 10 in stock, order 2, confirm at once: 8 left. Order 2 more,
let the 30-minute hold run out, then confirm: still 8, should be 6. This is existing behaviour, also on the live site.
- **Cause:** `expireTenantOldReservations` (`packages/domain/src/catalog/inventory-reservations.ts`) expires every active hold past
  `expires_at`, also for real orders. `commitReservation` then finds no `active` row and silently does nothing.
- **Fix, part 1:** the sweep may expire a hold only when it has no order, or its order is still a temporary online hold (number starts with
  `PEND-`). An order that exists for the store (cash on delivery, made by staff, from a quote) keeps its stock until it is confirmed or
  cancelled.
- **Fix, part 2:** when an order is confirmed or paid, `commitReservation` called with an `orderId` must also settle that order's `expired`
  rows: take the quantity from `on_hand` only (its `reserved` part was already given back), mark the row `committed`, write the same
  `sold` movement. Never below zero and never below `reserved`: if there is not enough, take what is there and add an order event telling
  the merchant to check the stock. Must be safe to call twice. A `released` or already `committed` row is never touched.
- **Do not** change the online payment hold: an unpaid online order still frees its stock after the store's hold time.
- **Tests** (new cases in `inventory-reservations.int.test.ts`): COD past the hold time stays reserved; confirm takes it once; cancel returns
  it once; an order whose hold expired before this fix is settled on confirm, once; not enough stock; online hold still expires; staff order
  past the hold time. Run every test file whose name contains `stock`, `reserv`, `cod`, `checkout`, `order`, `b2b`, `quote`.
- **Not part of this:** correcting wrong stock counts on live stores. That is an owner decision.

### 2-F1 · S1 · Checkout settings cannot be saved when a store has no settings row
- **Cause:** `updateCheckoutSettings` (`packages/domain/src/admin/checkout-settings.ts:91`) throws. Stores made by signup have the row, so
  live stores are fine; sample stores are not.
- **Fix:** add one small helper, `ensureStoreSettings(tx, tenantId)`, that inserts the row with the **tenant's own name** when it is missing.
  Use it here and in `setSellsFood` (`packages/domain/src/compliance/index.ts`), which now writes the name "Store". Then list every other
  service that only updates `store_settings`, and use the helper where a missing row makes a save fail or do nothing.
- **Tests:** delete the row, save, read back, for checkout settings and the food question.

### 2-F2 · S2 · The shopper's email is not saved until the order is placed, so almost no cart can be recovered
- **Cause:** nothing stores the typed email. `checkout.ts` writes it only when an online order is placed.
- **Fix, server:** `POST /api/storefront/checkout/contact` with `{ email, phone? }`. The cart comes from the cart cookie, never from the
  request body. Validate the email, use the storefront rate limit, reply `{ ok: true }` and nothing else. New domain function
  `saveCartContact` updates `carts.email`, `carts.phone` and `last_activity_at` for an open cart that has items. It does nothing (and still
  replies ok) when the store's recovery switch is off.
- **Fix, checkout** (`CheckoutForm.tsx`, email field at line 522): when the field loses focus with a valid, changed address, send it once with
  `keepalive`. Never block or show an error to the shopper.
- **Tell the shopper:** only when the store's recovery is on, one line under the email: "If you leave before ordering, we may email you a
  reminder about your cart." Check first whether the checkout terms line already says this; do not say it twice.
- **Tests:** saved for the right cart only; another store's cart untouched; switch off saves nothing; a bad address is refused; a converted cart
  is untouched; the email never appears in a response or log line.

## Batch 2: wrong or missing answers from the server

| Finding | Cause | Fix | Test |
|---|---|---|---|
| **1-F1** S2 Address made with a new customer cannot be edited | `createAdminCustomer` stores type `"shipping"` (`packages/domain/src/admin/customers.ts:917`); the edit form allows only home, work, other | Store `"home"`. When reading or updating an old row, treat any other value as `"other"` so existing addresses can be saved | Create with an address, then update it; update a row holding `shipping` |
| **1-F3** S2 Duplicate phone gives "Something went wrong" | Plain `Error` at `customers.ts:501` and `:881`; the email twin at `:484` has the same flaw | Prefix with `Conflict:`. Message: "Another customer already has this phone number." / "... this email address." Do not repeat the value | Create and update, phone in both spellings, and email |
| **1-F2** S2 A 5-digit phone is accepted | The server checks phones only at checkout; `PhoneInput` (`packages/ui/src/components/address-fields.tsx`) marks the box but shows no text | **Server:** use `phoneValueProblem(value, storeCountry)` in the services behind add and edit customer, customer address, staff order, store details, locations, B2B company, and Super Admin create store. Empty stays allowed where the phone is optional. Validate only a **changed** value, so an old odd number does not block other edits. **Screen:** show the reason under the field after leaving it, linked with `aria-describedby`; when letters are typed, say "Use digits only" | One refused and one accepted case per service; editing the name of a customer with an old odd number still works |
| **1-F5** S2 Taken subdomain gives an error 500 | `provisioning.ts:155` throws a plain `Error`; the form submits although it already shows the message | Prefix `Conflict:`. Keep Create store disabled while the subdomain is known to be taken | Provision twice with one slug. (The link to port 5173 in this finding was the test setup and is already corrected) |
| **1-F4** S2 Super Admin cannot choose a store's country | The API accepts `country`; `StoreCreate.tsx` never offers it | Add a Country field listing the active rows of `platform_countries` (India, United States, Canada), India by default. It also drives the owner phone's code and shows the currency. Say "This cannot be changed later." No country change on an existing store | Create a US store: country, USD, base market and time zone are right |
| **5-F1** S2 A second class on the same product replaces the first | `saveBookingClass` (`packages/domain/src/bookings/admin.ts`) finds the class by product and updates it | Send the class id when editing. Without an id, an existing **active** class on that product is refused: "Conflict: This product already has a class. Edit that one instead." An archived one may be restored, with the message "Class restored" | Add twice is refused and the first is unchanged; edit still works; two stores do not affect each other |
| **5-F2** S3 Class form: silent disabled button, past first date accepted | `ready` only disables Save (`apps/admin/.../apps/bookings.tsx`) | Keep Save enabled; on press show the reason beside each field and move focus to the first. Refuse a **new or changed** first date in the past, on the server too, in the store's time zone. An unchanged past date on a running class stays valid | Server: past date refused on create and change, accepted when unchanged |
| **8-F1** S2 GSTIN and FSSAI are not checked before the upload | `business-details.tsx` asks for the upload address first | Check everything before `requestUpload`, with messages beside the fields. `validateGstin` is in `packages/domain`, which the admin may not import: move the pure function to `packages/contracts` and re-export it from its old place. FSSAI: 14 digits, a type, a date that is not in the past (India time). Keep the server checks | Unit tests for the shared checks; the wrong values listed in the finding never cause a request |
| **8-F2** S3 A wrong file type shows technical text | The file type goes to the server unchecked | Check type and size when the file is chosen: "Choose a PDF, JPG or PNG file." Clear the field | Same screen test |
| **8-F3** S3 Arrow keys on Yes and No | The radio shows the saved answer, so a second press while saving is lost | Keep the chosen answer in local state at once, save in the background, go back only if saving fails | Screen test: right then left returns to Yes |
| **8.9** Review page could not be opened by the test tool | Its address is `/compliance`, a word the tool blocks | Rename the Super Admin route to `/business-documents`, which matches its menu name, and redirect the old address | Update `commands.ts`, router and tests |

## Batch 3: the shop

| Finding | Fix |
|---|---|
| **5-F3** S3 Class quantity buttons fail silently | `CartItemRow.tsx`: for a line with booked dates, show the number without + and −, and a short note "To change places, remove the class and choose again." Also show any failed quantity change to the shopper in a `role="alert"` line: today every error there is swallowed |
| **5-F4** S4 "Your downloads are kept there" for a class | `CheckoutForm.tsx:845`: "Your bookings are kept there" for classes only, "Your downloads" for digital only, "Your purchases" for both |
| **1-F12** S4 Two arrows on the state and code fields | Reproduce at 375 px. The fields have `appearance-none` and our own arrow, so find what still draws the browser's arrow (*not confirmed*) and remove that one |
| **1-F8** S3 No country at checkout | By design when a store sells to one country. Show it as plain text, "Country: India", so it does not look missing. Selector unchanged when there are several |
| **4-F1** S2 Merchant Center feed is empty | **Not a bug:** products without a picture are left out on purpose, because Google refuses them, and the sample products have none. Make it visible: the Merchant Center card says how many products are in the feed and how many are left out, with the reason. Compute this in `packages/domain` with the same rules as the feed, not a second copy |
| **4-F2** S3 `#cookie-settings` in the address does nothing | `apps/web/public/bsc.js`: also open when the page loads with that hash and on `hashchange`. Keep it small |
| **7-F3** S3 Missing changelog entry answers 200 with shop wording | Give `/changelog` its own `not-found.tsx` with a link to all updates. The status must be 404: check what makes it 200 (*not confirmed*, probably the page starts streaming before `notFound()`), and compare with how store pages return a real 404 |
| **7-F4** S3 No "Try it" on the public site | Show "Try it in your dashboard" on the list and entry pages when `tryPath` is set, using the admin address from the environment |
| **7-F5** S3 Changelog filters replace each other | `ChangelogShell.tsx`: links keep the other filters, clicking an active filter removes it, the search form carries them as hidden fields, page number resets, and a "Clear filters" link appears when any is set |

## Batch 4: admin screens

| Finding | Fix |
|---|---|
| **2-F3** S3 Reminder values change silently | `recovery-steps.tsx` and the threshold field: keep what was typed, and show the reason beside the field: whole number, at least 1 hour, at most 30 days, different times, in rising order, threshold 15 to 10,080. In hours mode the limit is 720. Show a counter near the subject limit |
| **2-F4** S3 No sorting on desktop | Give the Abandoned and Total columns the shared table's `sort`, using the sort values the page already has |
| **1-F6** S2 Customers page too wide | Re-check after step 0. The page must not scroll sideways at 1280, 768 and 375; header buttons wrap |
| **3-F1** S3 Reserved column off screen at 768 | Re-check after step 0. Show Reserved before less important columns and hide those first |
| **7-F7** S3 Super Admin changelog table at 768 and 375 | Table scrolls inside its box, filter tabs scroll sideways, no cut words |
| **7-F1** S2 What's new panel see-through in dark mode | *Not confirmed:* the panel uses the shared `SheetContent` with `bg-popover`, like the To do and Reserved panels, which passed. Reproduce, compare the computed background with those two, and fix the difference. If it is the shared sheet, check every panel in dark mode |
| **1-F7** S3 Only India in Store details | By design: a store's country is fixed. Show it as text with the note "Set when the store was created", not as a list with one choice |
| **1-F10** S3 Focus lost after choosing a country by keyboard | `packages/ui/src/components/combobox.tsx`: after a choice, focus returns to the button. Used in many places: test it on three |
| **1-F11** S4 Narrow fields at 375 | Create order: customer search on its own row. Phone code button wide enough for `ZW +263` |
| **6-F1** S3 Double click on Close and Reactivate | Block a second press at once with a ref, not only `isPending`. If the server says the store is already closed or open, treat it as done and reload |
| **6-F2** S3 Export buttons open other pages | Download the CSV directly, reusing the export code of the Products and Reviews pages. With nothing to export, say so |
| **6-F3** S4 Messages in lower case | Start every message in `store-closure.ts` with a capital and end it with a full stop. Update tests |
| **6-F4** S4 No store switcher on the closed screen | Add the existing store switcher when the person has more than one store |
| **7-F2** S2 Draft entries: wrong links, no details | Migration `0177_changelog_draft_fixes`, changing only rows still in `draft`: "A theme library with preview" to `/online-store/theme-library`; "About, Privacy and Terms pages" to `/online-store/pages`; "B2B minimum order value" to `/b2b/orders`; "Customise" to "Customize"; area of "Promo codes apply at payment" to match the billing page. Write two to four plain sentences of details for each of the 13, only from `CHANGELOG.md` and the change records. Add a test that every `try_path` is a real admin route. The owner reviews the texts |
| **7-F6** S3 Publish time | Add a time next to the date, in India time, and say so. Today or a past time must say "Published", never "Scheduled" |
| **9-F1** S3 A look can have no products | Saving stays possible for drafts, but warn on that look: "Shoppers will see this picture without products." |
| **9-F2** S3 Typing Across resets | `lookbook_.$id.tsx` around line 290: hold the typed text locally and apply it on leaving the field; do not write 50 into the other axis until both are set |
| **9-F3** S3 No warning on leaving | Use the existing `useUnsavedGuard` from `components/settings/settings-page.tsx`, for name, looks and rail |
| **5-F4, 9-F5, 10-F3** S4 Uninstall text | `settings/apps.tsx:173`: "The app stops working on your store. What you set up in it is kept and used again if you install it later." |
| **10-F2** S3 Supplier tables at 375 | Show Products and Orders as stacked cards under the width other admin lists use, with the fields the tester lists |
| **10-F3** S4 Supplier wording | Roastify "roasts and ships them". Fix the stray space in "Supliful 's test system". Give Remove key the same button shape as its neighbours |
| **10-F1** S3 "Starts in test mode" failed once | **Not a bug:** the old script read the badge too early; the screenshot and the tester both show it. No change |
| **1-F9** S3 Contact page missing | **Not a bug:** the sample shop has no contact page. The orchestrator adds sample data |

## Batch 5: polish the wardrobe rail (9-F4)

References: `<local notes>/task-log-2026-12-25\1.png` and `2.png`. Take the idea, never the images or code.
CSS is in `packages/blocks/src/blocks.css` (`.bsb-rail*`), the component in `apps/web/src/components/lookbook/WardrobeRailClient.tsx`.
- **Rail:** a slightly thicker metal bar with a small bracket at each end, drawn in CSS.
- **Garments:** space between them, a soft shadow on the wall behind, a hanger hook that meets the bar.
- **Front picture only:** a gentle turn with perspective, not a skewed shape.
- **Price:** a small hang tag by the hanger instead of a pill underneath.
- **Phone:** no visible scrollbar, arrows clear of the garments, a focus ring in the theme's own colour.
- **Open card:** more room around the close button, the product's short description when it has one, and a solid background from the first frame.
- Keep: animations on `transform` and `opacity` only, no movement with reduced motion, no JavaScript added to pages without the block, and
  the product page under its size limit. Works with 1, 2 and 20 garments.
- Save before and after pictures at 1440 and 375 in `<local notes>/lookbook\round-1\`.

## Batch 6: an older problem found on the way

### X2 · S2 · A suspended store still shows `/feeds/google.xml`, `/llms.txt` and `/sitemap.xml`
- **Cause:** `evaluateStorefrontAccess` returns no `mode` and no `noindex` for a store blocked by its status, and these routes check only those two.
- **Fix:** refuse whenever access is not allowed. Put the check in one shared function used by all three routes.
- **Tests:** suspended, being set up, closed, coming soon and password stores get nothing; a live store still gets all three.

## Before you hand back

- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm docs:check`, `pnpm build`: clean.
- [ ] `pnpm --filter @bs/domain test:fast`, and the fast tests of every package you touched.
- [ ] Real-database tests: `isolation.int.test.ts`, everything named under X1, and each file you added or changed. Set
      `TEST_PG_ADMIN_URL=postgres://postgres:postgres@localhost:55432/postgres`.
- [ ] `apps/web/test/perf-budget-bundle.int.test.ts` after the build.
- [ ] New admin procedures mapped in `packages/domain/test/isolation.int.test.ts`.
- [ ] Each fixed screen opened once at 1440, 768 and 375, light and dark.
- [ ] One change record, `docs/changes/2026-12-25-antigravity-dec25-round1-fixes.md`, with test counts and what you did not check.
- [ ] Every finding has its `Builder:` line. Nothing was pushed.

Then report to the owner: branch, commits, test counts, anything not fixed and why, and questions. The orchestrator reviews the code, reruns
the tests, brings it into `integration/dec-25`, and only then asks the tester for a retest.
