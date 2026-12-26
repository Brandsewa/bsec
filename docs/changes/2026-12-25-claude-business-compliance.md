# GSTIN and FSSAI collection and review for stores in India

- **Date:** 2026-12-25
- **Agent:** claude
- **Branch:** `feat/dec-25-round` (combined pull request, not merged yet); built on `feat/business-compliance`
- **Area:** db, domain, contracts, web, admin, superadmin, platform
- **Type:** feature
- **Supersedes:** none

## Summary
Stores in India can give their GSTIN and FSSAI details with a certificate; Super Admin verifies or rejects them. A verified FSSAI number appears on invoices and in the store footer (ADR-077). Nothing blocks sales.

## Release note
If your store is in India, add your GSTIN and FSSAI details under Settings, GSTIN and FSSAI. We check them, remind you before an FSSAI licence expires, and print your FSSAI number on invoices and in your store footer. Your store keeps selling as usual.

## What changed
- Migration `0174_business_compliance`: `compliance_documents`, `store_settings.sells_food`.
- `packages/domain/src/compliance`, `admin.compliance.*`, `platform.compliance.*`, notification events `compliance_reviewed`, `compliance_expiry`.
- Admin settings page and "To do" reminder; Super Admin "Business documents"; FSSAI on invoices and under the footer.
- Uses the existing `R2_PRIVATE_BUCKET_NAME`; the admin uploads straight to that bucket, as digital products do.

## Decisions and trade-offs
ADR-077.

## Verification
- Ran: `pnpm typecheck` 19/19, `pnpm lint` 19/19, `pnpm build` 6/6, `pnpm docs:check` ok.
- Tests: domain compliance and isolation 2612; invoice, deletion and notification 41; platform audit, RBAC and read endpoints 196; web 340; db grants 6.
- NOT verified: nothing was walked in a browser (settings page, Super Admin review, footer, invoice PDF, phone width, keyboard); no real upload to a private bucket (tests use a stand-in); legacy-scan not run; reminder e-mails not delivered; e2e.
- Modern Web Guidance: labels, native radio group, `autocomplete`, native file and date inputs. The guides were not looked up again for this screen.

## Docs updated
- [x] `docs/ARCHITECTURE.md`
- [x] ADR 077
- [x] `DEPLOYMENT.md`: not needed (no new variable)
- [x] `progress.md`, `CHANGELOG.md`

## Follow-ups and open questions
- "Do you sell food?" is asked in settings only, not at signup.
- Grace date: 90 days, informational. When, if ever, should missing documents block something?
- The FSSAI number shows only after verification. Should a submitted one show already?
- The footer and storefront may take some minutes to show a newly verified number (the review happens in another service).
- Existing stores get an in-dashboard notice, not an e-mail.
- FSSAI display wording should be checked by a consultant.

## Definition of done
See the verification section.
