# Form builder: problems only when saving, on the tab they belong to; smaller row icons

- **Date:** 2026-12-19
- **Agent:** claude
- **Branch:** `fix/form-builder-errors` (merged in #457, 3ed4eaa6)
- **Area:** admin
- **Type:** fix
- **Supersedes:** none

## Summary
The "choose a file or enter a download link" message showed on every tab while the Response tab was incomplete. Problems with the form settings are now checked when Save is pressed: the builder jumps to the tab the problem belongs to and shows the message there (and as a notice), and typing clears it. The up, down, settings and delete icons on each form element are smaller.

## Release note
In the form builder, a missing setting is now reported only when you press Save form, on the tab where you need to fix it, instead of showing on every tab. The small icons on each form field are more compact.

## What changed
- `apps/admin/src/routes/_store/forms_.$id.tsx`: no live problem banner; Save runs the same rules, switches to the relevant tab (fields, response or notifications) and shows the message there; any edit clears it. Save is enabled whenever there are changes.
- `apps/admin/src/components/forms/form-builder.tsx`: row buttons 24px with 12px icons, tighter rows.

## Decisions and trade-offs
- The server and service still validate the whole config, so nothing invalid can be saved.

## Verification
- Ran: admin typecheck and lint pass. Not exercised in a browser in this change.

## Docs updated
- [x] No architecture, ADR or deployment change; `docs/changes` only.

## Follow-ups and open questions
- None.

## Definition of done
Notion rows added 2026-12-24 (Feature, Change Log, Release Notes draft).
