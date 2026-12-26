# ADR-077: GSTIN and FSSAI for stores in India

- **Status:** Accepted
- **Date:** 2026-12-25
- **Plan reference:** owner decision 2026-12-23 (business compliance); builds on ADR-057

## Context
Stores in India have to show which businesses they are. A food seller needs an FSSAI registration or licence and must show its number; a store selling outside its state needs a GSTIN. The platform only knew the GST status (ADR-057).

## Decision
- **One tenant table, `compliance_documents`** (forced RLS): one row per store and kind (`gst`, `fssai`) with the number, the certificate key, the review state and reason. `store_settings.sells_food` holds "Do you sell food?".
- **Certificates live in the private bucket only**, under `compliance/<store>/<kind>/`, read by a one-minute signed link. The first bytes are checked after upload. Deleting a store deletes them.
- **Super Admin verifies or rejects** (with a reason). Opening a certificate, verifying and rejecting are audited; the review also writes the store's own audit log.
- **What is required:** GSTIN when the store's GST status is registered or composition (unregistered stores sell only within their state, ADR-057); FSSAI when it sells food. Only for stores in India.
- **Nothing blocks a sale.** The dashboard asks, with a date 90 days after release (or after the store was created). Enforcement is a later decision.
- **Shown only when verified and not expired:** the FSSAI number on invoices and under the store footer.
- **Expiry e-mails** at 60, 30 and 7 days, from the hourly platform sweep.
- The GSTIN given here does not change tax settings or invoices' GSTIN, which stay with ADR-057.

## Consequences
- Staff have a review queue. Verification is by eye; no government service is called.
- A store can hold two GSTINs that differ (tax settings and this record); the form is pre-filled from the tax settings.

## Alternatives considered
- Columns on `tenants` or `store_settings`: review history and two documents do not fit, and `tenants` has no RLS.
- Show the FSSAI number as soon as it is submitted: an unchecked number on a public page and on invoices.
- The public media bucket: these documents carry names and addresses.
