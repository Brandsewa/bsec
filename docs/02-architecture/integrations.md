# Integrations

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01. Moved from `docs/ARCHITECTURE.md`; statements not named in the [issue log](../ISSUE-LOG.md) were moved as written, not re-verified.

## Outside services

| Service | For | Code |
|---|---|---|
| Razorpay, Stripe, PayPal, Cashfree | Store payments and platform billing | `packages/payments`, `packages/domain/src/payments`, `saas/` |
| Delhivery | Courier | `packages/shipping`, [module](modules/delhivery.md) |
| Shiprocket | Courier adapter, on hold, never called | `packages/shipping` |
| Supliful, Roastify | Supplier apps | [module](modules/supplier-apps.md) |
| ZeptoMail (SMTP) | Email | `packages/domain/src/system/platform-mailer.ts` |
| Cloudflare | DNS, TLS, custom domains, R2, Turnstile | `packages/domain/src/domains` |
| Google | Sign-in, Android alerts | `packages/auth`, `packages/domain/src/notifications` |
| Meta, GA4 | Optional store tracking | [module](modules/analytics.md) |
| Sentry, Better Stack | Errors, uptime | [monitoring](../04-operations/monitoring.md) |

Decisions: ADR 007, 008, 037, 040, 046, 048, 067, 070, 078 in [`adr/`](../adr/README.md).
