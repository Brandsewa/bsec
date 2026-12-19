# Saved forms: create a form once, use it on any page

- **Date:** 2026-12-19
- **Agent:** claude
- **Branch:** `feat/saved-forms` (not merged yet)
- **Area:** db, contracts, domain, blocks, block-editor, web, admin
- **Type:** feature
- **Supersedes:** none (the Contact form block stays until the planned migration, plan phase 3)

## Summary
Every page that needed a form carried its own copy of the Contact form block's settings, and the footer and blog subscribe boxes were separate code. Forms can now be created once under Admin > Forms and picked in the theme builder with a new `Form` block, inline or behind a button that opens a pop-up. Three kinds give sensible starting settings: contact, newsletter signup (adds a consented customer) and lead (free download after sending). Plan and decisions: `docs/FORMS-LIBRARY-PLAN.md`.

## Release note
You can now create forms once under Forms in your admin and show the same form on as many pages as you like, either on the page or as a pop-up opened by a button. Choose a contact form, a newsletter signup, or a lead form that gives visitors a free download after they send it. Change the form in one place and every page updates. Your existing Contact form blocks keep working as they are.

## What changed
- New table `forms` and nullable `form_submissions.form_id` (migration `0155_saved_forms`, expand-only).
- `packages/contracts/src/saved-forms.ts`: versioned config schema (fixed fields in v1), kind defaults, `admin.savedForms.*` contract.
- `packages/domain/src/admin/forms.ts` (CRUD, audit rows, cache invalidation `forms_changed`) and `storefront/saved-forms.ts` (`submitSavedForm`, `loadFormsForBlocks`). `themes/block-data.ts` resolves `Form` blocks with the page.
- Block `Form` (`packages/blocks`), editor picker `FormField`, host `listForms` in the admin page editor.
- Storefront `SavedFormClient`/`SavedFormLazy` (pop-up uses `ModalDialog`), `POST /api/storefront/forms/saved`.
- Admin: `/forms` list and `/forms/$id` editor; Form submissions page filters by form and shows email when no name was asked; "Forms" in the sidebar.
- Tests: `packages/domain/test/saved-forms.int.test.ts` (real Postgres), `admin.savedForms.*` mapped in `isolation.int.test.ts`.

## Decisions and trade-offs
- Separate block type `Form`, not a change to `ContactForm`: the old forms keep working and are migrated later, then removed only after every store is converted and the owner says so.
- Fixed fields in v1; `config.version` and the jsonb column leave room for custom fields (submissions will then need a `data jsonb` column).
- The recipient, required fields, newsletter option and download come only from the saved form; the browser sends answers only. This removes the older "scan page versions for the address" check for new forms.
- The download is the media file's public link, shown after sending. It is not a protected download; the editor says so.
- Editing or deleting a form invalidates the `theme` and `store-shell` tags (all pages) because pages cache the resolved form.
- Deleting a form sets `form_submissions.form_id` to null (`ON DELETE SET NULL (form_id)`), keeping submissions and the `form_name` snapshot.

## Verification
- Ran: `pnpm typecheck` pass (19 tasks); `pnpm build` pass (6 tasks); `pnpm docs:check` ok; `pnpm lint` 0 errors (7 existing warnings in files I did not touch); `vitest` `saved-forms.int.test.ts` 6 pass; with `isolation.int.test.ts`, `cache-invalidation.test.ts`, `contact-form.int.test.ts` 2424 pass (real Postgres 18, local Docker).
- Exercised by hand on local Docker (demo store): created a lead form in Admin > Forms; seeded a page with a newsletter form, a pop-up lead form and a contact form; submitted the newsletter form (customer `subscribed`, submission linked to the form) and the pop-up lead form (download link shown, Escape closes the dialog, pop-up checked at 375 px); opened the page in the theme builder: `Form` block listed, "Saved form" picker lists the store's forms.
- NOT verified: `pnpm build`, `pnpm docs:check` (see below if run), the form editor Save button end to end in the browser, the contact-kind form submit in the browser (covered by the real-database test), production build and CSP check, email delivery (not live), the footer and blog subscribe boxes (unchanged).
- Modern Web Guidance (section 3a): reused `ModalDialog` (native `<dialog>`), `useUserInvalidAria` and the existing field pattern; `legacy-scan` on `apps/web/src/components/blocks` found 0; on `packages/blocks`, `packages/block-editor`, `apps/admin/src/routes/_store` found 1 existing item (`structuredClone`, `section-clipboard.ts`, not part of this change). No guide search was run for the pop-up beyond the existing `ModalDialog` primitive.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (schema table, migration 0155, blocks note, last verified)
- [x] ADR: not needed (extends existing block and tenant-table patterns)
- [x] `DEPLOYMENT.md` / RUNBOOK: not needed (no env, service or pipeline change)
- [x] `progress.md` (in flight), `CHANGELOG.md`

## Follow-ups and open questions
- Phase 2: trial beside the old forms on a few stores. Phase 3: converter for old `ContactForm` blocks, footer and blog subscribe boxes switching to a chosen subscribe form, then removal of the old block, route and code (owner's yes first).
- Later: custom fields; an "Edit form" link from the block panel; per-form spam options.
- Notion: Release Notes Draft row and Change Log row not added in this session.

## Definition of done
Not complete: Notion rows and merge are still open; the pre-push gate (`gate:quick`) was not run. No secrets or generated files are in the diff.
