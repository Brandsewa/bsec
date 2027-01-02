# Dashboard search

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01. Moved from `docs/ARCHITECTURE.md`; statements not named in the [issue log](../../ISSUE-LOG.md) were moved as written, not re-verified.

## 25. Dashboard search and keyboard shortcuts (ADR-053)

Both dashboards have a command palette (`Ctrl/Cmd+K`, `/` or the header button), `G then x` and `C then x` sequences
and a `?` help sheet with a switch for single-key shortcuts. Shared, data-free parts: `packages/ui/src/command/`
(`@bs/ui/command`, `/palette`, `/help`; the last two are lazy-loaded).

| | Store admin (`apps/admin`) | Super Admin (`apps/superadmin`) |
|---|---|---|
| Registry | `lib/commands.ts` (by permission) | `lib/commands.ts` (by platform role) |
| Result targets | `lib/search-routes.ts` | `lib/search-routes.ts` |
| Mount | `components/global-search.tsx` | `components/global-search.tsx` |
| API | `admin.search.global` | `search.global` (platform) |
| Service | `packages/domain/src/admin/search.ts` | `packages/domain/src/platform/search.ts` |
| Searches | the store's own records | stores, domains, platform invoices, support sessions, signups, themes, promotions, staff |

List pages follow `?q=`, create forms open on `?create=1`, and Super Admin tabs follow `?tab=`. The platform service
must never read shoppers, shopper orders, store catalog or content (`platform-search.int.test.ts` checks the source).
