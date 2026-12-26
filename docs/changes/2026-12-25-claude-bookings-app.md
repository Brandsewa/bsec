# Bookings app: online classes with limited places

- **Date:** 2026-12-25
- **Agent:** claude
- **Branch:** `feat/dec-25-round` (combined pull request, not merged yet); built on `claude/bookings-app`
- **Area:** db, contracts, domain, admin, web, worker
- **Type:** feature
- **Supersedes:** none

## Summary
A first-party app (ADR-043), off until a merchant switches it on, that sells dated online classes through the normal
checkout. See [BOOKINGS-PLAN.md](../BOOKINGS-PLAN.md) and [ADR-073](../adr/073-bookings-app.md).

## Release note
You can now sell online classes. Switch on **Bookings** under Apps, add a class to a product with its dates, places and
joining link, and customers pick a date and pay. They get a calendar invite and a reminder, and can cancel or move their
booking up to the limit you set. You approve any refund.

## What changed
- Migration `0171_bookings_app`: `booking_classes`, `class_sessions`, `class_bookings` (forced RLS) and the catalog row.
- `packages/domain/src/bookings/`; cart, checkout, held-order, cancellation and refund code hold and release places.
- `admin.bookings.*` (8 procedures); `GET/POST /api/storefront/bookings`; `/account/bookings`; admin `/apps/bookings`.
- Queue `bookings.sweep`, every minute, in the worker. No env vars.
- Emails `booking_confirmed`, `booking_reminder`, `booking_changed`, `booking_pass_renewal`; the platform mailer can now
  attach files (`.ics`).

## Decisions and trade-offs
See ADR-073. In short: classes are paid online by signed-in customers; staff-typed and B2B orders refuse them; a pass is
paid up front for one month; a pass class cancelled by the shopper is not refunded (they can move it).

## Verification
- Ran: typecheck (db, contracts, domain, admin, web, worker, platform) and lint with no errors; unit and fast tests:
  domain 941, web 340 (with a production build, including the product page budget), admin 187, ui 84, blocks 336,
  superadmin 3, contracts 63, db 28. Real database: bookings, time, isolation, checkout, Razorpay and abandoned-checkout
  files, 2642 tests. The bookings tests include six shoppers racing for one place, two after an expired hold, a
  cancelled order, a dropped online payment and a late payment into a full class.
- By hand, scratch database: installed the app, created a weekly class, booked it as a signed-in shopper at 375 px,
  moved and cancelled it in My bookings, saw the waiting refund and the calendar in the admin.
- Found and fixed: checkout did not take places at all (six of six racing shoppers got the last place); a late payment
  was not marked fulfilled; class times on server-rendered pages kept the server's time zone.
- NOT verified: real email delivery and how calendar programs show the invite; a real payment gateway (the browser walk
  settled the payment by script); the monthly pass, attendee dialog and settings tab in a browser; approving a gateway refund; e2e suite.
- Modern Web Guidance: native radios in a fieldset for the date choice, labelled inputs, live status messages.

## Docs updated
- [x] `docs/ARCHITECTURE.md`
- [x] ADR 073
- [ ] `DEPLOYMENT.md` / not needed
- [x] `progress.md`, `CHANGELOG.md`

## Follow-ups and open questions
- Owner: **automatic monthly renewal** (recurring card charges) is not built; say yes before it is.
- Owner: should a pass holder get money back for a class they cancel in time?
- Owner: the Bookings app is listed to every store (public, off by default). Restrict it in Super Admin if it should be
  trialled first.
- Changing a weekly class keeps dates that already have bookings on their old time.
- Product feeds and structured data still describe a class like any other product.

## Definition of done
Gate steps run per package; no secrets or generated files.
