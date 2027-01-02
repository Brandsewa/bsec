# Releases

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01.

There are no version numbers or tags. **A merge to `main` that passes CI is a release**: it deploys to production.

| Need | Where |
|---|---|
| What changed, plain words, by month | [`CHANGELOG.md`](../../CHANGELOG.md) |
| Detail and verification of one change | [`changes/`](../changes/README.md) |
| Notes merchants read | The public changelog, published from Super Admin. Older unpublished drafts: Agent Hub `PLAN/release-note-drafts` |
| How deploys and rollbacks work | [04 operations](../04-operations/README.md) |

## For every merchant-visible change

1. A `## Release note` section in the change record.
2. A line in `CHANGELOG.md`.
3. Tell the owner if the note should go on the public changelog; they publish it.
4. A row in the [feature register](feature-register.md) if it is a new feature.

Open: 13 prepared changelog entries are still drafts and the changelog's own subdomain is not set up (`progress.md`, 25 December round).
