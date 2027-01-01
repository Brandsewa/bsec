# System context

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01. Moved from `docs/ARCHITECTURE.md`; statements not named in the [issue log](../ISSUE-LOG.md) were moved as written, not re-verified.

## Context (C4 level 1)

```mermaid
flowchart LR
  shopper([Shopper]) --> bsec
  merchant([Merchant and staff]) --> bsec
  staff([Brand Sewa staff]) --> bsec
  ai([Merchant's AI app]) -->|MCP| bsec
  bsec[bsec commerce platform]
  bsec --> pay[Payment providers]
  bsec --> courier[Delhivery courier]
  bsec --> supplier[Supliful, Roastify]
  bsec --> mail[ZeptoMail email]
  bsec --> cf[Cloudflare: DNS, TLS, storage, bot check]
  bsec --> google[Google: sign-in, app alerts]
  bsec --> watch[Sentry, Better Stack]
```

## 1. What bsec is

**bsec** ("Bs Commerce platform") is a **multi-tenant SaaS for Indian D2C stores**, run by Brand Sewa. A store is a *row of data* (a tenant), never a new server: many stores share one codebase, one Postgres 18 database and one small VPS.

Three kinds of users:

| User | Surface | App |
|---|---|---|
| **Shopper** (store customer) | the storefront on the store's host, plus a customer account area | `apps/web` |
| **Merchant** (store owner/staff) | store admin at `admin.<root>` | `apps/admin` (UI), API in `apps/web` |
| **Platform staff** (Brand Sewa) | Super Admin at `superadmin.<root>` | `apps/superadmin` (UI), API in `apps/platform` |

Production root domain is `bcom.si` (web, `admin.`, `platform.`, `superadmin.`, `media.` for R2 images). Stores live at `<slug>.bcom.si` or a custom domain. First real store: **Taste of Hills** (`tasteofhills.bcom.si`).

**Sources of truth, in order:** `docs/PLAN.html` v2.0 (product and architecture plan, 17 sections), `docs/adr/` (decisions), then this file, then `progress.md` (status). If they disagree, the ADR wins over this file, and the code wins over everything, so fix the doc.

> **Not this repo:** `AI Projects/bsecom 2026` ("taste-of-hills", an older single-store Next.js app) is a legacy project. Platform work belongs here.

**Stage note from 2026-10-01, out of date (current state: [feature register](../01-product/feature-register.md)):** M0 to M9 and M10 (theme editor) built and deployed. Cash on delivery works end to end; **courier (Shiprocket) and transactional email delivery are not live; online payment is Razorpay-only and works per store (2026-10-26)** (credentials deferred by decision). See `progress.md` for the exact matrix.
