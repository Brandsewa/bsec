# Saved forms (form library): plan

Owner request 2026-12-19. Status: phase 1 live (#454 to #458). Phases 2 and later are open.

## Problem
Every page that needs a form carries its own copy of the `ContactForm` block's settings. Five pages, five copies, drift between
them, and the inbox tells forms apart by a typed name. Subscribe boxes (footer, blog) are separate code paths again.

## Goal
Merchants create and manage forms once (Admin > Forms), then pick a saved form in the theme builder on any page. One form can
be shown inline or as a pop-up opened by a button.

## Decisions (owner, 2026-12-19)
1. **Fixed field set in v1** (email always; name, phone, dropdown, message optional). Custom fields come later: submissions will
   then need a `data jsonb` column. Config is a versioned JSON document so that step is additive.
2. **Form kinds**: `contact`, `subscribe` (adds the email to the newsletter with consent), `lead` (optionally gives a free
   download after sending). Kind only sets sensible defaults; every option is a setting, so kinds can be mixed.
3. **Old forms stay as they are.** The `ContactForm` block, `/api/storefront/forms/submit` and the footer/blog subscribe code
   are NOT touched in this change. The new block is a separate block type (`Form`). Migration happens after trial on a few
   stores (phase 2 below).
4. **Pop-up**: the block shows a button; the form opens in the native `<dialog>` (`ModalDialog`, AGENTS.md 3a).

## Design
- Table `forms` (tenant table, RLS): `handle` (unique per store), `name`, `kind`, `status` (active/off), `config` jsonb,
  timestamps. `form_submissions.form_id` nullable (composite FK, `SET NULL (form_id)`); `form_name` stays as a snapshot.
- Domain `admin/forms.ts`: list/get/create/update/duplicate/delete with `assertPermission` and audit rows. Storefront
  `storefront/saved-forms.ts`: `submitSavedForm` (honeypot, rate limit, sanitising, field rules from the SAVED config, never
  from the browser; recipient from config; optional newsletter consent; optional download link in the answer).
- Contracts `admin.savedForms.*`; storefront route `POST /api/storefront/forms/saved`.
- Block `Form`: `formHandle`, `display` (inline | popup), `buttonLabel`, heading, description, look settings. Block data
  `kind: "form"` resolved on the server with the page (same path as menus), so no extra request on load.
- Admin: Forms list + editor (live preview), submissions page gets a form filter.
- Cache: editing a form invalidates pages through the existing tenant tag mechanism.

## Update 2026-12-19: form builder
The first version had a fixed field set and a plain editor. The builder now follows the layout of the owner's CRM form builder
(minus automated actions): 1 Fields and elements (palette, canvas, per-element label, placeholder, width, required), 2 Response and
redirect (thank-you message, free download from the media library or a link, redirect), 3 Style and live preview (accent,
container, field colours, borders, text sizes, desktop and mobile preview), 4 Notifications and newsletter. Config version 2 stores
an element list; answers are kept in `form_submissions.answers`. Custom fields therefore exist already; "later" in decision 1 is done.

## Phases
1. **This change**: table, services, API, admin screens, `Form` block, tests, Docker walk-through.
2. **Trial** on a few stores beside the old forms.
3. **Migration**: a converter turns each distinct old `ContactForm` block (by name + settings) into a saved form and swaps the
   block; footer and blog subscribe boxes switch to a chosen subscribe form. Old block, route and code are removed only after
   every store is converted and the owner says so.
4. **Later**: custom fields, spam protection upgrades, per-form notification rules.

## Acceptance
- Create a contact, a subscribe and a lead form; place one on two pages; edit once, both pages change.
- Pop-up mode opens, traps focus, closes on Escape, works at 375 px.
- Submissions land in the inbox with the right form; subscribe adds a consented customer; lead shows the download.
- A visitor cannot change recipient, required fields or download by tampering with the request.
- Real-database tests for the service, isolation mapping, `pnpm typecheck/lint/build/docs:check` green.
