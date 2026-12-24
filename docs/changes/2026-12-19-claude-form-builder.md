# Form builder: element list, response and redirect, style and live preview

- **Date:** 2026-12-19
- **Agent:** claude
- **Branch:** `feat/form-builder` (merged in #455, 96f5419f)
- **Area:** db, contracts, domain, blocks, web, admin
- **Type:** feature
- **Supersedes:** none (extends `2026-12-19-claude-saved-forms.md`)

## Summary
The first saved-forms editor was a plain page with a fixed set of fields. After the owner compared it with the form builder of their CRM, it is rebuilt as a four-tab builder on the same store of forms: add and order any fields, choose the response after sending (message, download, redirect), style the form with a live desktop and mobile preview, and set notifications and newsletter. Automated actions were left out on purpose.

## Release note
The form editor is now a full builder. Add the fields you need (name, phone, company, dropdown, checkbox, consent and more), put them in order and make them half or full width. Choose what happens after someone sends the form: a thank-you message, a free download, or a redirect to another page. Change colours, borders, corners and text sizes and watch a live preview on desktop and phone sizes. Forms you already made keep working.

## What changed
- Config version 2 (`packages/contracts/src/saved-forms.ts`): `elements`, `response`, `style`, `consentText`, `recipientEmail`, `subscribe`. `normalizeSavedFormConfig` converts stored version 1 forms on read; the next save writes version 2.
- Migration `0156_form_submission_answers`: nullable `form_submissions.answers` jsonb with every answer in order. Name, email, phone, first paragraph answer and first dropdown still fill the old columns, so the inbox list, search and notifications are unchanged.
- `submitSavedForm` takes the visitor's answers by element id, checks each against its element (required, email format, dropdown choices, ticked boxes), builds the answers list, and returns the saved response (message, download link, or redirect address). `updateSavedForm` validates the whole config itself (one email field, https or same-site redirect, https download link, media file of this store).
- Storefront `SavedFormClient`: element list, half and full width, labels and placeholders, style settings (accent, container, field colours, border size, text sizes), redirect and download handling. Style tables shared through `@bs/blocks/form-style` (no zod in the client bundle).
- Admin: `components/forms/form-builder.tsx` and `form-appearance.tsx`, route `forms_.$id.tsx` with four tabs and an unsaved-changes indicator. Submission detail shows the answers of a saved form.

## Decisions and trade-offs
- Arrows instead of drag and drop for reordering (keyboard friendly, no new dependency).
- Empty colours follow the store theme; the preview approximates the live form on a white card.
- "Header visibility" and "container width" from the CRM are not copied: the heading belongs to the Form block and its width setting.
- The download can be a media library file or an https link; redirect accepts https or a path on the store. `javascript:` and similar are refused by schema and service.

## Verification
- Ran: `pnpm typecheck`, `pnpm lint` (0 errors), `pnpm build`, `pnpm docs:check` all pass, `saved-forms.int.test.ts` 8 pass on real Postgres 18, including an older version 1 form still reading and submitting, redirect and download responses, and the one-email-field rule.
- Exercised by hand on local Docker: opened a version 1 form in the new builder (converted), changed the accent in the live preview, added a company field and a dropdown, saved, opened the pop-up on the demo store and submitted (download response, answers stored in order).
- NOT verified: the Response tab with redirect in a browser, checkbox and consent fields in a browser, the Mobile preview toggle, the "two halves side by side" layout visually, and the production CSP build.
- Modern Web Guidance (section 3a): reused `ModalDialog`, `useUserInvalidAria`; radio group built as `role="radiogroup"` buttons; no new web-platform API. `legacy-scan` was not re-run for this change.

## Docs updated
- [x] `docs/ARCHITECTURE.md`, `docs/FORMS-LIBRARY-PLAN.md`, `CHANGELOG.md`
- [x] ADR not needed; no deployment change
- [ ] `progress.md` in-flight line (not touched in this change)

## Follow-ups and open questions
- Drag to reorder; a public hosted form link and embed code (the CRM has both); a stats view per form; the planned migration of old Contact form blocks and footer and blog boxes (plan phase 3).

## Definition of done
Merged; Notion rows added 2026-12-24.
