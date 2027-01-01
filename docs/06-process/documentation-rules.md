# Documentation rules

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01.

- **One home per fact.** Link to it; never copy it.
- The repository is the master for technical documents; Agent Hub is the master for work. Agent Hub holds published copies, edited only here.
- Update the page in the same pull request as the change (`docs/ARCHITECTURE.md` section 0 says which).
- A living page starts with owner, status and last-checked date.
- A finished plan moves to [`archive/`](../archive/README.md) and leaves a pointer at its old path. Change records are never rewritten.
- The repository is public: no secrets, customer data, server addresses or unfixed security weaknesses.
- Anything wrong or unfinished goes in the [issue log](../ISSUE-LOG.md).
- After adding or moving a document: `pnpm docs:map build`. To find one: `pnpm docs:map find <words>`.

Monthly: pick the pages with the oldest check dates, compare them with the code, and update the date.
