# Wishlist: plan

> **Archived 2027-01-01.** History only: status lines and unticked boxes below may be out of date. What exists now: [feature register](../../01-product/feature-register.md).

Status: **draft for owner review** (Claude, 2026-12-05). Nothing is built. ADR-056 is written at the start of Phase 1.

## 1. Goal

Shoppers save any product with a heart, find it again from the header and in their account, and buy from there. Merchants see what is wanted. Works for every store and every product, without slowing the storefront.

Assumption to confirm: in the request, "the merchant should be able to wish list products" is read as "**shoppers** save products, they show in the shopper's account, and the **merchant** sees the results in the admin".

## 2. Audit of what exists

| Item | State |
|---|---|
| `wishlist_items` table (`packages/db/src/schema/customers.ts`) | Exists since migration 0006: tenant table with forced RLS, unique `(tenant, customer, variant)` |
| Domain service (`packages/domain/src/customers/wishlist.ts`) | `get`, `add`, `remove` only, with one integration test |
| API routes, storefront UI, account page, admin view | None |
| Account deletion (`admin/customers.ts`) | Removes wishlist rows |

Gaps to fix before building on it:

1. `variant_id` is required, so a heart on a card cannot save a product that has several variants.
2. Deleting a variant cascades and silently removes the shopper's saved item.
3. `product_id` has no foreign key, and `addToWishlist` does not check that the variant belongs to that product.
4. No item limit, no ordering in `getWishlist`.
5. The privacy data export (`privacy/service.ts`) does not include the wishlist.

Constraints the design must respect:

- **Two card renderers:** `components/catalog/ProductCard.tsx` (collections, search) and `ShowcaseCard` in `packages/blocks/src/views.tsx` (theme blocks). Both need the heart.
- **Two headers:** the block header (`views.tsx`, `renderCart` / `renderAccount` hooks in `ThemeChrome.tsx`) and the fallback `StoreHeader.tsx`.
- **JS budget:** product page limit 50 KB gzip, about 35 KB used at the last measurement (2026-11-26).
- **Cached pages:** product and listing pages are shared between visitors, so saved state must never be rendered into them.
- **Prices vary** by market and by Indian state, and some products are "price on request".
- **Strict CSP** and no merchant code (ADR-052, ADR-010).

## 3. References

| Source | What we take from it |
|---|---|
| [NN/g, cart or wishlist](https://www.nngroup.com/articles/wishlist-or-cart/) (2018) | No login wall to save. Saved items must be easy to find again. "Wishlist" can read as gift list; "Favourites" avoids that |
| [Baymard, product page research](https://baymard.com/blog/current-state-ecommerce-product-page-ux) | Saving should work for guests. The detailed guideline is paywalled and was not read |
| [Adobe Commerce wishlist](https://experienceleague.adobe.com/en/tools/commerce-storefront/dropins/wishlist/index.html) | Guest and customer lists, sync at sign-in, move to cart both ways |
| [Swym Wishlist Plus](https://apps.shopify.com/swym-relay) | The mature feature set: guest lists, multiple lists, sharing, price-drop and stock alerts, conversion analytics |
| [MDN, aria-pressed](https://developer.mozilla.org/docs/Web/Accessibility/ARIA/Reference/Attributes/aria-pressed) | A toggle button keeps the same label; only its pressed state changes |
| [WebKit tracking prevention](https://webkit.org/blog/8613/intelligent-tracking-) | Safari can delete script-written storage after 7 days of use without a visit to the site |

Myntra, Nykaa and Amazon publish no design documentation for their wishlists; they were not tested.

## 4. Experience

**Header:** heart icon with a count, between search and account, on desktop and phone. Opens `/wishlist`. Theme header gets a "Show wishlist" switch like search, cart and account. The phone bottom bar stays as it is.

**Product cards:** round heart button, top right of the image, at least 44 px touch area. The "Save x%" badge currently sits top right, so it moves to top left under "Featured". Outline when not saved, filled when saved. Always visible (no hover-only).

**Product page:** heart button beside Add to cart (secondary style), next to Share. Saves the selected variant. The phone sticky buy bar is unchanged unless testing at 375 px shows room.

**Cart:** "Move to wishlist" on each line (Phase 2).

**Wishlist page `/wishlist`** (guests and customers, `noindex`), also linked from the account menu and account navigation:

- Grid with image, title, current price, saved variant, stock state, remove, "Move to cart" (opens quick buy if a choice is still needed).
- Removing shows "Removed · Undo".
- Sold out items stay, marked. Unpublished or deleted products show "No longer available" with remove.
- Empty state with a link to shop. Guests see one line: "Sign in to keep this list on all your devices".

**Feedback:** the heart changes at once; if the request fails it reverts and says why. A polite live region announces "Saved to wishlist" / "Removed".

## 5. Design

### 5.1 Guests and customers

| | Guest | Signed in |
|---|---|---|
| Stored in | `localStorage` (product and variant ids only) | `wishlist_items` |
| Server writes | None | Yes |
| At sign-in | Merged into the account (union, duplicates ignored), then cleared locally | |
| At sign-out | | Local cache cleared (shared devices) |

Why not a server-side guest list: it lets anonymous traffic and bots write rows, needs cleanup jobs and a new identifier. The cost of this choice is that Safari may drop a guest list after a period without visits. If that proves a problem, a server-side guest list can be added later behind the same client interface.

### 5.2 Data model (one expand-only migration)

- `variant_id` becomes nullable ("any variant").
- Add unique `(tenant_id, customer_id, product_id)`: one entry per product, remembering the last chosen variant.
- Add the composite foreign key on `product_id` (cascade).
- Change the variant key to `ON DELETE SET NULL (variant_id)` so a deleted variant keeps the saved product. Hand-written SQL.
- Add `price_at_save`, `currency`, `market_id` (nullable) for later price-drop alerts, and an index `(tenant_id, product_id)` for merchant counts.
- Check production for existing rows before adding the unique key (expected none, since nothing writes to the table). That read needs the owner's yes.
- Limit: 200 items per customer, enforced in the domain service.

### 5.3 API (thin routes under `api/storefront/wishlist`)

| Route | Purpose |
|---|---|
| `GET` | Saved ids for the signed-in customer |
| `POST`, `DELETE` | Add, remove (idempotent) |
| `POST /merge` | Guest list at sign-in |
| `POST /items` | Ids in, current product summaries out; used by `/wishlist` for guests and customers |

Same origin check, session handling and rate limit as the other customer routes. `/items` reuses `buildProductSummaries` and the same market and state pricing path as listings, so prices always match the rest of the store. It returns only published products visible in that market.

### 5.4 Performance

- Servers render a plain `<button data-wish="<productId>" aria-pressed="false">`. **No React component per card.**
- **One** small client island handles all clicks by delegation and marks saved hearts, including cards added later. This follows the existing `data-psc-add` pattern.
- Target: **2 KB gzip or less** added to any page, checked by `perf-budget-bundle.int.test.ts`.
- Anonymous visitors make **no** wishlist request while browsing. Signed-in visitors fetch ids once, after the page is idle, then use the cache.
- The icon is inline SVG; the button has a fixed size so nothing shifts. Count badge appears without moving the header.
- Product and listing pages stay fully cached. No new cache layer.

### 5.5 Store settings

A per-store wishlist setting: on or off, and the label ("Wishlist" or "Favourites"). Off removes every heart, the header icon and the routes. Rolled out behind a feature flag (ADR-011).

### 5.6 Customer insights for the merchant (owner request 2026-12-05)

The wishlist is also a record of what shoppers want, for marketing and buying decisions.

**On the customer profile** (admin customer page), a "Wishlist" card:
- Number of saved products, and when the shopper last saved something.
- Each item: image, title, variant, date saved, price then and now, stock, and whether they later bought it.
- History: saved, removed, moved to cart, bought.
- Interests: the categories, collections and brands they save most.

**In the customer list:** a sortable "Wishlist" count.

**Product popularity** (report, plus a count on the product page in the admin): customers who have it saved now, saves in the last 30 days, share of savers who bought, stock level.

**Segments** (extends the existing rules in `segments/rules.ts`): `wishlisted_product`, `wishlisted_collection`, `wishlist_count`, `wishlisted_within_days`. Combined with existing rules this gives, for example, "saved this product, has not bought it, subscribed to email".

**Offers:** discounts can already target customer tags or up to 500 named customers, but not a segment. Add a `segment` eligibility type to the discount rules, so an offer can go to a wishlist segment. Sending the message itself is separate: no campaign sender was found in this audit.

**Data kept for this:** `wishlist_items` holds the current list only, so add a tenant table `wishlist_events` (customer, product, variant, action, price, currency, time), written in the same transaction as the change. "Bought" is derived from orders, not stored twice. Keep events for 24 months, delete them with the customer, and include them in the privacy export.

**Limits and consent:**
- Names appear only for signed-in customers. Guest saves are anonymous totals through an `add_to_wishlist` analytics event, shown separately. A guest list that merges at sign-in becomes visible on that profile, dated at the merge.
- Seeing preferences is not permission to message. Marketing uses only customers who consented, per channel (email, SMS, WhatsApp).
- The privacy policy text of each store must say that saved items are visible to the store and used to personalise offers. A lawyer should confirm the wording under DPDP.
- Viewing needs the customer read permission, checked in the domain service.

### 5.7 Privacy and safety

Include the wishlist in the privacy export. Add `/wishlist` to the robots disallow list. Alerts are sent only with the shopper's consent, with unsubscribe.

## 6. Phases

| Phase | Delivers | Done when |
|---|---|---|
| 1. Save | Migration (including `wishlist_events`, so history starts on day one), domain and API, hearts on both card types and product page, header icon, `/wishlist`, account links, merge, setting and flag, privacy export | Real-database tests for isolation, ownership, merge, limit, deleted variant; budget test passes; keyboard, 375 px and desktop walkthrough |
| 2. Merchant and cart | Customer profile card, customer list count, popularity report, segment rules, segment discount eligibility, analytics event, "Move to wishlist" in cart | Counts match the rows in tests; permissions tested |
| 3. Alerts | Back-in-stock and price-drop emails through pg-boss and the notification manager, with frequency cap | Consent and unsubscribe tested; email delivery confirmed working in production |
| 4. Sharing | Read-only share link, revocable, shows no personal details, `noindex` | Link cannot reveal or change anything else |

Not planned: multiple named lists, gift registries, "123 people saved this" counters.

Alerts caveat: price depends on market and state, so price-drop compares in the market and currency recorded at save. `AGENTS.md` section 8 says email delivery is not live; verify before Phase 3.

## 7. Build rules to follow

- Modern Web Guidance (AGENTS.md section 3a) before UI code, and `legacy-scan` before the PR.
- Read the bundled Next.js docs before storefront code.
- Header block schema change needs a version bump (ADR-009).
- Update `docs/ARCHITECTURE.md`, add a change record, claim in `progress.md`, update Notion.
- Own branch and worktree. Merge to `main` deploys.

## 8. Owner decisions (recommendation first)

1. Label: **"Wishlist"** by default, merchant can choose "Favourites".
2. Default for existing stores: **off until the merchant turns it on**, so no live storefront changes by surprise.
3. Guests: **saved on their device, no login required**.
4. Plan limits: **available on every plan**; alerts may become a paid feature later.
5. Scope of the first release: **Phases 1 and 2**.
