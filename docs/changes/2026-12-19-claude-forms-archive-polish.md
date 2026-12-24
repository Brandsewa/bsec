# Forms list with IDs and archive, builder polish, button options, several recipients

- **Date:** 2026-12-19
- **Agent:** claude
- **Branch:** `feat/forms-archive-polish` (merged in #456, b0069691)
- **Area:** db, contracts, domain, blocks, web, admin
- **Type:** feature
- **Supersedes:** none (extends `2026-12-19-claude-form-builder.md`)

## Summary
Owner feedback after testing the live form builder: the Forms list needs IDs, selection, archive and delete; the builder layout and fields are too large; the "choose a file" message shifted the layout; the style tab is one long list; the button needs width and alignment; extra email recipients should be several addresses shown as pills; and the Form widget in the page builder should add no spacing of its own.

## Release note
The Forms page now shows an ID for every form, lets you tick one or many forms to archive them, and delete archived forms for good (submissions are kept). In the builder the form elements are smaller and tidier, messages appear inside the tab, style settings sit in collapsible groups, and the button can be full width or left, middle or right. A form can email several extra addresses (shown as pills). The Form widget in the page builder has no extra padding and takes its look from the saved form.

## What changed
- Migration `0157_forms_archived_status`: `forms.status` also allows `archived`.
- `admin.savedForms.setArchived` (archive or restore, several at once; restored forms come back switched off) and `delete` (several, archived only, submissions kept). List and detail return `reference` (`FRM-` plus the last six characters of the id).
- Config: `style.buttonWidth` and `style.buttonAlign`; `recipientEmails` (up to 10, validated) beside the older single `recipientEmail`, which is still read. Every address gets the alert and is stored on the submission.
- Admin list: ID column, row and select-all checkboxes, bulk bar, All forms and Archived tabs, confirm before delete. Builder: palette 40% and canvas 60%, compact elements, validation message inside each tab's own card, collapsible style groups (theme, button, container, field colours, text sizes), width labelled "on desktop and tablet" (phones are always full width), email pills.
- `Form` block: defaults of no padding and full width; the editor shows the chosen form's fields and style instead of a placeholder.

## Decisions and trade-offs
- An archived form is hidden everywhere and refuses submissions; restoring brings it back switched off so nothing reappears unexpectedly.
- Delete is only possible for archived forms, enforced by the service, not only by the screen.
- The ID is derived from the form's id, so no new column and it never changes.
- Blocks already saved on pages keep their stored padding and width; only new Form blocks use the plain defaults.

## Verification
- Ran: `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm docs:check`; `saved-forms.int.test.ts`, `isolation.int.test.ts` and `cache-invalidation.test.ts` 2436 pass on real Postgres 18 (new: archive, restore and delete rules, several recipients).
- Exercised by hand on local Docker: list with ID column and checkboxes, bulk archive (All 1, Archived 2), Restore and Delete confirm, builder layout, validation message inside the Response card, style groups, email pills (valid, invalid, remove), full-width centred button saved and shown in the pop-up on the demo store.
- NOT verified: the two-column palette at very wide screens, half-width fields side by side in the live form, drag-free reorder with the keyboard only, production CSP build.
- Modern Web Guidance: native `<details>` for the style groups (no JS), existing primitives otherwise; `legacy-scan` not re-run.

## Docs updated
- [x] `docs/ARCHITECTURE.md`, `CHANGELOG.md`
- [x] ADR not needed; no deployment change
- [ ] `progress.md` (not touched)

## Follow-ups and open questions
- Drag to reorder, hosted link and embed code, per-form stats, migration of the old Contact form block (plan phase 3).

## Definition of done
Notion rows added 2026-12-24 (Feature, Change Log, Release Notes draft).
