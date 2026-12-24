# Saved forms: labels sit inside the field and shrink to the top on focus

- **Date:** 2026-12-19
- **Agent:** claude
- **Branch:** `feat/form-floating-labels` (merged in #458, 38079202)
- **Area:** web, blocks, admin
- **Type:** feature
- **Supersedes:** none

## Summary
Text-based fields of saved forms now look like the checkout: the label sits inside the field like a placeholder and shrinks to the top edge on focus or once there is text. Applies to text, email, phone, company, job title, short text, paragraph and address fields; dropdowns keep a small label at the top; checkboxes keep their text beside the box.

## Release note
Form fields now behave like the checkout: the field name shows inside the box and moves up when a visitor clicks or types. The form preview and the page-builder picture show the same look.

## What changed
- `apps/web/src/components/blocks/SavedFormClient.tsx`: floating label fields (a custom placeholder appears on focus), label colour and size settings still apply.
- `apps/admin/src/components/forms/form-appearance.tsx` and `packages/blocks/src/views-multi-card.tsx`: preview and editor picture draw the label inside the field.

## Decisions and trade-offs
- Same markup order (field, label, error) so the existing `:user-invalid` error styling and `useUserInvalidAria` keep working.

## Verification
- Ran: web, blocks and admin typecheck and lint pass; CI runs the full gate.
- Exercised by hand on local Docker: the contact form on the demo store: the focused field's label shrinks with its text, the others show the label inside; dropdown shows the label at the top.
- NOT verified: mobile width, the pop-up, label colour and size settings, screen reader announcement.

## Docs updated
- [x] `docs/changes` only; no architecture change.

## Follow-ups and open questions
- None.

## Definition of done
Notion rows added 2026-12-24 (Feature, Change Log, Release Notes draft).
