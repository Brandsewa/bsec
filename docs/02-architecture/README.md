# Architecture

How the system is built. Split out of `../ARCHITECTURE.md`.

None of these pages is written yet. Until one is, read its source.

| Page | Covers | Source today |
|---|---|---|
| system-context | users and outside systems (C4 level 1) | `docs/SYSTEM-DIAGRAM.md` |
| containers | apps, database, queue, storage (C4 level 2) | `docs/ARCHITECTURE.md` sections 2 to 5 |
| tenancy-and-security | how stores are kept apart | section 6, ADR-002, `docs/audit/` |
| data-model | tables and migrations | section 7, `docs/migrations.md` |
| auth-and-permissions | sign-in, roles | section 12 |
| api | contracts and surfaces | section 8, `packages/contracts` |
| jobs-and-caching | queues, schedules, cache tags | sections 11 and 13 |
| integrations | payments, courier, mail, domains | ADRs 007, 008, 067, 070 |
