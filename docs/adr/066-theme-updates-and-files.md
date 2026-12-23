# ADR-066: Theme updates keep the store's changes; themes can be files

- **Status:** Accepted
- **Date:** 2026-12-22
- **Plan reference:** ADR-009, ADR-010

## Context
A store keeps its own copy of a theme. Updating replaced that copy with the new template, so the store's design was lost
from view. New stores received only the home page, without the theme's colours and marked as version 1. Platform staff
could design themes only inside Super Admin.

## Decision
- A store remembers the theme as installed (`themes.base`). An update is a three-way merge of installed, current and new,
  block by block and setting by setting. What the store changed stays.
- The theme in use is saved (`theme_copies`, tenant table, last ten) before an update, a switch or a restore. The update
  is previewed and goes live only on publish.
- New stores are themed by the same writer as activation.
- A library theme's pictures are demonstration content: shown in previews, removed when a store takes the theme.
- A theme can be one JSON file (`themes/*.json`, format `bs-theme@1`), checked by `pnpm theme:check` and imported by
  platform staff as a draft. It holds tokens and blocks only.

**Amendment (2026-12-22).** A saved copy is now an installed theme: it can be edited, published or deleted. An update
installs a merged copy instead of replacing the live theme. Nothing is removed automatically; a store keeps up to 20.

## Consequences
New layouts and widgets are still code: they ship in a release before a theme file can use them. Stores themed before
this have no stored base; their base pages are read from page history and their colours are all kept.

## Alternatives considered
Keeping every published template version would give an exact base, but stores already installed would still have none.
Uploading theme code was rejected: ADR-010.
