# Quantity offers, invitation and form emails, form inbox, storefront fixes

- **Date:** 2026-12-10
- **Agent:** claude
- **Branch:** `feat/merchant-updates-dec10` (merged in #398, bea720b8)
- **Area:** db, domain, contracts, web, admin, blocks, block-editor, ui, content-admin
- **Type:** feature
- **Supersedes:** none

## Summary
Ten items the owner logged in one session. Several were visibility problems rather than missing code: refusals were all shown as "no permission", quantity discounts existed behind a "Spend more, save more" label, and archive settings appeared only after selecting the block.

## Release note
- Invitations to your team are now emailed to them (Settings, Users).
- Form messages are emailed to the owner and admins; add other addresses under Settings, Staff alerts. Each message has a short ID and a full detail view, and a form dropdown can allow several choices.
- Discounts: set up "buy 3, get 5% off, buy 4, get 10% off" with "Buy more, save more".
- Floating reviews has a new full-width layout. Blog categories swipe on phones, sign-in pages use your page colour, and the blog archive opens with its settings showing.
- When an action is refused, you now see why (for example your plan's domain limit).

## What changed
- `content-admin/errors.ts`: a refusal shows the server's reason; only missing-permission refusals stay generic.
- Queue `staff.invite_email`; `domain/src/admin/invite-email.ts`; the link token is encrypted in the job.
- Store event `store_form_submission`; migration `0134_form_submission_reference`; block props `dropdownMultiple`, `layout`, `gridColumns`.
- Discount list returns `levels`; storefront offer wording names each quantity level; new discounts default to counting chosen items only.
- Blog category row scrolls sideways under 640 px; store `AuthShell` paints no background; template editor preselects the archive listing.

## Decisions and trade-offs
- **Domain "no permission" (item 2):** the owner role holds every permission in code, and a plan limit or store status also answers FORBIDDEN. The likely cause is the plan's custom-domain limit, but production was not inspected. No limit or permission was changed.
- The per-form email address comes from the browser, so it is only used when saved in the store's page content. Otherwise anyone could send mail through the platform.
- Multi-select is a disclosure with native checkboxes. Single select uses customizable select on fine pointers only; touch devices keep the native picker.

## Verification
- `pnpm typecheck`, `pnpm lint`, `pnpm build`: pass. Real-database tests for invitation email, form submissions, discounts and notifications pass; block tests 320 pass.
- By hand, local demo store: sign-in colour, blog tabs at 375 px, blog archive settings, review grid on desktop, both dropdowns and a submission, submission list and drawer, a two-level discount saved.
- NOT verified: real email delivery (needs the platform SMTP settings), the review grid at phone width, dropdowns in Safari or Firefox, a production build's CSP (no new third-party resource), production.
- Modern Web Guidance: `branded-select-styling`, `forms`, `tabs`. `legacy-scan` of `apps/web/src/components` and `packages/blocks/src`: 0 findings.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (sections 7, 11, contact form)
- [ ] ADR: not needed
- [ ] `DEPLOYMENT.md`: not needed
- [x] `progress.md` (in-flight)

## Follow-ups and open questions
- Owner: should `www` and the bare domain count as one against the plan's domain limit?
- The owner invitation created in Super Admin is still link only.
- The cart's "add more to save" nudge covers spend levels only, not item counts.

## Definition of done
Gate and tests as above; no secrets or generated files in the diff.
