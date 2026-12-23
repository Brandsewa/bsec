# ADR-069: One auth management surface in Super Admin, magic link, and suspension

- **Status:** Accepted
- **Date:** 2026-12-22
- **Plan reference:** `docs/AUTH-MANAGEMENT-PLAN.md` (extends ADR-038, ADR-049, ADR-050)

## Context
Sign-in data is spread over staff sessions, platform staff, authenticator tables, the security trail and AI agent connections. Platform staff can act on none of it for another person. Better Auth sells a hosted dashboard for this.

## Decision
1. **We build it ourselves** as domain services used by `apps/platform`, on our own tables. No Better Auth Infrastructure (paid, hosted, sends auth events off our server) and no `admin` or `organization` plugin (they would add a second role system beside `platform_staff` and `memberships`).
2. **Suspension is on the person** (`users.suspended_at`) and is enforced where a session is created, so every sign-in method is covered. It also ends sessions and revokes AI agent connections.
3. **AI agents stay a separate identity** from the person (ADR-050): their own tokens, limits and log. The platform view is an inventory with revoke; it never shows prompts or payloads because none are stored.
4. **Magic link** is offered to shoppers and store staff, never to platform staff, and never skips an authenticator.
5. **Client address** for Better Auth comes from a header our server sets.

## Consequences
- `platform_admin` can now see staff e-mail addresses and sign-in addresses across stores; every change is audited.
- E-mail delivery becomes part of sign-in for those who choose the link; password sign-in keeps working without it.

## Alternatives considered
- Better Auth `dash()`: see decision 1.
- A separate auth service: another process to run on one small server.
