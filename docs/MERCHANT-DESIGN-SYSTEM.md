# Design system: merchant admin

**This is the standing style for all merchant admin work from now on (owner, 2026-12-25).**

Owner-approved look (2026-12-25), based on the free Loopo kit by Ingot UI ([ingotui.com/systems/loopo](https://ingotui.com/systems/loopo)).
It applies to `apps/admin`, its sign-in screens, and the layout of the store customer's account pages.
Super Admin uses the same theme file and frame (2026-12-27); the storefront follows each store's theme.

The reference for all of `@bs/ui` is [`design-system.md`](design-system.md); this file covers the merchant theme on top of it.
Coding rules for screens stay in [`admin-ui-standards.md`](admin-ui-standards.md); where the two differ for `apps/admin`, this file wins.

## Where to change what

| You want to change | Edit only this |
|---|---|
| Any colour, light or dark | `packages/ui/src/styles/themes/merchant.css` |
| Button, field, card or panel corners | `--radius-button`, `--radius-field`, `--radius-card`, `--radius-panel` there |
| Button height, font, side padding | `--button-height-*`, `--button-px-*`, `--button-font*`, `--button-pad-extra` there |
| Fill of outline buttons | `--button-secondary-bg` there |
| Table text and headings, KPI card, badges, menus, search box | the `data-slot` rules at the end of the same file |
| Font | `packages/ui/src/styles/base.css` (Geist) |
| A part's structure (not its colours) | its component in `packages/ui/src` |

Removing `@import "@bs/ui/themes/merchant.css"` from `apps/admin/src/index.css` restores the earlier look.
The sidebar's default colours are repeated in `apps/admin/src/lib/admin-theme-tokens.ts` for the settings preview.
A store's own sidebar colours (Settings > Branding) win over the theme.


**Tables** (owner, 2026-12-25): the head is styled like a figure card's head (frame colour in dark mode, normal-case labels), the rows sit on a sheet with rounded top corners, and the filter row uses one shape. `themes/merchant.css` does this for any bordered box around a table, so use `DataTable` or a `border` wrapper; do not restyle heads per page.
## Colours

| Token | Light | Dark | Use for |
|---|---|---|---|
| `canvas` | `#ffffff` | `#0a0a0a` | frame: sidebar, top bar, sign-in background |
| `card` / `background` | `#ffffff` / `#f1f4f8` | `#202022` / `#18181b` | the page panel, cards, popups |
| `brand` | `#ea461d` | `#dc4922` | accent: charts, focus ring, progress |
| `primary` | `#242424` | `#efefef` | the one main action |
| `border-soft` / `border` | `#ececec` / `#e1e1e1` | `#27272a` / `#303033` | dividers / field lines |

Status colours (`success`, `warning`, `destructive`, `info`, each with `-soft`) are deliberately muted in dark mode.
Use tokens only, never hex values or palette classes in app code. `packages/ui/test/merchant-theme.test.ts` fails if a text
pair drops below 4.5:1.

## What to use

| Need | Use |
|---|---|
| Page title and actions | `PageHeader` with `aside` (never a separate actions row) |
| Page width | `PageContainer size="full"`; the theme widens `default` too |
| A headline figure | `MetricCard`; with change and trend line, `Kpi` |
| A list page | `DataTable` |
| A table or list on a detail page | `TableSection` |
| A group of fields | `Card`, `SectionCard`, `SettingsCard` |
| Main action / others | `Button` default / `variant="outline"` |
| Setup steps and reminders | the top bar's "To do" drawer (`components/home/pending-items.tsx`) |

## Rules

1. **No card inside a card.** A table gets its title on the page and one border. Boxes inside a card are soft fills.
2. **One filled button per screen**; buttons, fields, search and tabs are small (30px) with 6px corners (owner, 2026-12-27).
   Tabs sit on a tinted track with the open one raised. Phones keep taller controls.
3. **Trend lines only from real day-by-day data**: green up, red down. No decorative meters or dotted bars.
4. **One table style**: 12px row text (titles medium, not larger), card-style normal-case headings, one border all round,
   as tall as the page size (the page scrolls, not the table).
5. **Menus match**: main sidebar and Settings share 6px-corner rows, 12px dark text and thin icons.
6. **No lines around the sidebar or top bar**; the page panel has rounded corners.
7. **Every screen works in light and dark.**

## Layout decisions

- Top bar: search centred on the window; then "To do" with a progress ring, store switcher, bell, profile menu.
- Profile menu: My account, Settings, Light/Dark/System. Sign out is at the foot of the sidebar, beside collapse.
- Sidebar header: store name and the "view your store" icon. Trial card above the foot.
- Home: four figures for today, then latest orders and needs attention, then the 30-day sales chart. Phones keep the earlier Home.
- Sign-in: form on the canvas with labels above fields and a centred heading; the Super Admin's login panel is the rounded
  card beside it; password recovery is one small centred card.

## Not converted

- Storefront pages other than the account sign-in cards.
- Spreadsheet-style bulk editors keep their own scrolling.

## Settings pages and frame (owner, 2026-12-28)

- Form fields are `#f9f9f9` in light mode and `#18181b` in dark; search and filters above lists stay white.
- Settings type: title 18px, card title 13px, labels and helper text 12px. The description sits under the card title.
- Long explanations and warnings go in `SettingsNote`. Short fields sit two to a row; separate topics become tabs.
- The page panel runs to the right and bottom edges; only its top-left corner is rounded. Tab bars have no fill.
