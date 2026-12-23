# Auth management (essentials)

Owner request 2026-12-22: one place in Super Admin to see and manage sign-ins (people and AI agents), magic link sign-in by email, rate limits everywhere, kept light on the current server. Decision record: [`adr/069-auth-management.md`](adr/069-auth-management.md).

## What already exists (read in code 2026-12-22)

| Area | State |
|---|---|
| Better Auth 1.7.29 | Store staff and platform staff. Shopper sign-in is our own code (`customers/auth.ts`); the customer Better Auth instance is not used by any route |
| Sign-in limits | Store staff: failed attempts per email and IP, plus reset and authenticator limits. Shoppers: per email and IP for login, register, reset, OTP. Platform: Better Auth's in-memory limiter. OAuth endpoints: per IP |
| Sessions and security trail | A person sees and ends their **own** sessions; `security_events` records staff changes |
| AI agents (ADR-050) | Per-store permission matrix, 1 hour tokens, call log (90 days), limits, auto-pause, merchant revoke |

## Gaps this closes

1. Better Auth reads the client address only from a single-value `x-forwarded-for`. With more than one hop it finds none, so all platform sign-ins share one limiter bucket (anyone can lock staff out) and sessions store no IP.
2. Platform staff cannot see or end another person's sessions, suspend a sign-in, or reset a lost authenticator.
3. No platform-wide view of security events or connected AI agents.
4. No magic link.

## Slices

Each slice is tested and committed on its own.

### S1. Trusted client address
Both Better Auth instances read one header that our server sets from `getClientIp`, replacing any value a visitor sends.
- Done when: a forged `x-forwarded-for` neither changes the address nor empties it (test), and new sessions store the address.

### S2. Super Admin > Access
One page: counts on top and three tabs. `platform_admin` and above; acting on platform staff needs `platform_owner`; nobody acts on themself. Every change writes `platform_audit_logs`.
- **People:** search store staff and platform staff; stores and roles, last sign-in, authenticator on or off, live sessions. Actions: sign out everywhere, suspend and restore, reset authenticator. (A password reset sent from here was left out: the sign-in page already offers it.)
- **AI apps:** every connection across stores with owner, app, status, last used, calls and refusals in 24 hours. Action: revoke.
- **Security events:** newest first, filter by type and person.
- **Overview:** counts on top of the page (suspended people, live sessions, active agents, failed sign-in lockouts now).
- Suspension blocks every new session, ends live ones and revokes that person's AI connections.
- Done when: real-database tests cover role checks, suspension (password, Google and magic link refused), revoke, and audit rows.

### S3. Magic link
- Shoppers (storefront sign-in) and store staff (admin sign-in). **Not platform staff**, who keep password plus authenticator.
- Single use, 15 minutes, hashed at rest, limited per email and per IP, same answer whether or not the account exists.
- Refused for a store-staff account with an authenticator on, so the second step cannot be skipped.
- Opening the link shows a button to finish (mail scanners open links and must not use them up).
- Shown only when platform email is configured.
- If the store-staff address was never verified, using the link first removes its password and sessions (the same rule as Google linking): the link is then the first proof of who owns the mailbox. "Forgot password" sets a new one.

### Fixed along the way
Store staff with an authenticator could still sign in with Google, skipping it: the check read only the Super Admin authenticator flag.

## Resource cost

No new service, container, queue or dependency. One migration: two columns on `users`, one index. Lists are paged (25 to 50 rows) and run only when the page is opened. Nothing is added to storefront product pages.

## Not now (the foundation allows adding them)

Passkeys, phone sign-in, sign-up and sign-in charts, shopper accounts in the platform view (shopper data belongs to each store), anomaly detection (impossible travel, disposable email), per-agent permission scopes, log export, security event retention.
