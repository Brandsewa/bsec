# ADR-076: The product changelog for merchants

- **Status:** Accepted
- **Date:** 2026-12-25
- **Plan reference:** owner request 2026-12-25; extends ADR-042

## Context
Merchants need to see what changed. Entries need a label, an area, an admin "Try it" link, a picture, drafts, preview, a schedule and an audit trail, on a public but unindexed site and in the dashboard with a per-user unread mark. ADR-042 keeps bcom.si's pages and blog on an internal tenant.

## Decision
- **Reuse from ADR-042:** the platform website's media library for pictures, the Super Admin content screens' picker, and the same publish model as the blog (published with a date that has passed, so scheduling needs no job).
- **A platform table `changelog_entries`, not blog posts.** Blog posts would need a changelog filter in every blog list, feed, sitemap, category and search, where one miss publishes entries on the indexed blog; they also lack label, area and link fields and store an HTML body. The new table has no tenant column; `app_rw` may only read it.
- **The body is plain structured text** (headings, lists, paragraphs), parsed by one shared function and rendered as text. No HTML, no custom code (rule 8).
- **Public site** at `/changelog` on the platform's site and on its own host (`CHANGELOG_HOST`, default `changelog.<PLATFORM_DOMAIN>`), rewritten by the middleware, which marks the request with a header a visitor cannot set. `noindex` meta, `X-Robots-Tag`, no sitemap; `robots.txt` on that host allows crawling so the `noindex` is seen. A store host has no `/changelog`.
- **Read state** is one row per user in `changelog_reads`, so it follows the person across stores.
- **Audience:** merchants only; one category.

## Consequences
- The blog stays untouched. A second small content type now exists, with its own editor screen.
- The host needs DNS and a Coolify domain before `changelog.<domain>` works; until then `/changelog` on the platform site does.

## Alternatives considered
- Blog posts with a "changelog" category: see above.
- Puck pages on the platform site: no schedule, and a page builder is far more than a short note needs.
- Entries read from `CHANGELOG.md` at build time: no drafts, preview or scheduling, and publishing would need a deploy.
