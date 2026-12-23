# Theme files

Themes built on a developer's machine, for platform staff to import. Merchants cannot upload themes.

## Make or change a theme

1. Copy `atelier.json`, give it a new `code` and `name`.
2. Edit `tokens` (colours, fonts, corners, buttons) and `pages` (`home`, `collection`, `product`, `cart`, `header`, `footer`,
   `collections`, `blog`, `blog-post`). Each page is a list of blocks from `packages/blocks/src/registry.ts`.
3. Check it: `pnpm theme:check`. It reports unknown blocks, unknown settings and invalid values in every file here.
4. Import it: Super Admin, Themes, **Import theme file**. It arrives as a draft. Open it in the editor, use **Preview**,
   then **Publish**.

Importing a file whose `code` already exists replaces that theme's draft only; stores see nothing until you publish.
**Download** on a theme gives the same format back, so a theme built in the editor can be kept here.

## What a file cannot do

A theme holds no code, CSS or HTML (ADR-010). A new layout or widget is built in `packages/blocks` (schema, view, editor
setting, test), released, and only then used by a theme file. `floating` header, `wordmark` footer and the `editorial`
product layout were added this way.

Pictures are not part of the file. Add them in the theme editor; stores see them in the preview and not after activating.
