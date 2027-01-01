# Web platform work (Modern Web Guidance)

- **Owner:** whoever changes the area.
- **Status:** active. **Last checked:** 2027-01-01.

**This page is part of the rule book** ([`AGENTS.md`](../../AGENTS.md) section 3a) and binds every agent and person.


Every agent and every human who builds or changes a screen follows this workflow. **It applies** to any change to HTML, CSS or browser JavaScript, and to UI components, in `apps/web`, `apps/admin`, `apps/superadmin`, `packages/ui`, `packages/blocks`, `packages/block-editor`, `packages/content-admin` and `apps/web/public`: new features, new blocks, new screens, and fixes to existing ones. **It does not apply** to backend-only work (domain services, SQL, API routes, jobs, CI, scripts). [Modern Web Guidance](https://github.com/GoogleChrome/modern-web-guidance) is the Chrome, Edge, Firefox and MDN teams' library of current web-platform patterns; our audit, findings and per-finding status are in [`docs/MODERN-WEB-PLAN.md`](../../docs/MODERN-WEB-PLAN.md).

1. **Look it up before you write code.** For each UI capability in the task, search with a 2 to 5 word action phrase that names the capability, not our app (`"confirmation modal dialog"`, `"address form autofill"`, `"responsive data table"`), then read the matching guides plus the discipline guide that applies (`forms`, `accessibility`, `performance`, `security`, `css`):
   ```bash
   npx -y modern-web-guidance@latest search "<capability>"
   npx -y modern-web-guidance@latest retrieve "<guide-id>[,<guide-id>]"
   ```
   - **Claude Code** has it as a plugin (`claude plugin marketplace add GoogleChrome/modern-web-guidance`, then `claude plugin install modern-web-guidance@googlechrome`); the skill loads by itself for web work. **Antigravity, Codex, ZCode and humans** run the commands above (the repository also ships extensions for Gemini and Codex: `npx modern-web-guidance@latest install`).
   - **Windows:** use `npx.cmd`. If `npx` fails with a `'C:\Program' is not recognized` error, run the cached CLI directly: `node "%LOCALAPPDATA%/npm-cache/_npx/<hash>/node_modules/modern-web-guidance/skills/modern-web-guidance/modern-web.mjs" search "<capability>"`. Offline: add `--offline`.
   - Never guess what a guide says, and never skip this because the pattern "looks simple": the guides exist because the obvious version is usually the outdated one.
2. **Apply the guide, including its fallbacks,** under the browser support rule in section 3. Guides are written in plain HTML/CSS/JS: adapt them to React without dropping the platform feature (per-instance ids with `useId()`, `showModal()` through a ref, SSR guards). If a guide conflicts with a rule in this file (JS budget, CSP, rule 8 on merchant code), **this file wins**: follow the rule and write the deviation in the change record.
3. **Reuse what the repository already built from the guides.** Do not hand-roll a second version:

   | Need | Use | Not |
   |---|---|---|
   | Modal, popup, sheet, lightbox | `ModalDialog` from `@bs/blocks/native-dialog` (native `<dialog>` + `showModal()`) | `div role="dialog"`, `aria-modal`, hand-written focus traps or Escape handlers, `body { overflow: hidden }` |
   | Phone navigation drawer | the swipeable drawer in `packages/blocks/src/views-mobile-menu-client.tsx` | a fixed panel over a live page |
   | Non-modal panel, menu, dropdown | `popover`, or a link plus a disclosure `<button aria-expanded>` (see `NavDropdownCloser`) | hover-only menus, a link that is also the trigger |
   | Form errors | `:user-invalid` with `.bs-field-error` and `useUserInvalidAria` (`apps/web/src/lib/user-invalid-aria.ts`) | errors while typing, colour-only errors |
   | Contact, address and sign-in fields | correct `autoComplete` tokens (shipping/billing sections), `type`, `inputMode`, a real `<label>` | placeholder as the only label |
   | One choice out of several | a native radio group in a `fieldset` or `role="radiogroup"` | `aria-pressed` toggle buttons |
   | Card grid inside blocks | container queries on the grid's parent (`blocks.css`) | viewport media queries for column counts |
   | Video embed, autoplay | `VideoEmbedFacade`, `AutoplayVideo`, `BgVideo` (`views-bg-video-client.tsx`) | an eager third-party iframe, autoplay that ignores reduced motion |
   | Copy button | the `CouponCopy` pattern (awaited clipboard, status bubble outside the button) | swapping `aria-label` to "Copied" |
   | Enter key in a text field | check `e.nativeEvent.isComposing` first (Indic and CJK keyboards) | acting on every Enter |
   | Full-height layout | `svh` / `dvh` | `100vh`, `h-screen` |
   | Third-party script on the storefront | loaded from our code with the nonce (section 3, CSP) | inline handlers, `@main` CDN URLs without SRI |

4. **Scan before you open the PR.** Run the legacy-pattern scanner on every folder you touched and clear each finding: fix it, or drop it with the guide's `dropWhen` reason written in the change record. The scanner checks only about 20% of the guides, so it never replaces step 1.
   ```bash
   npx -y modern-web-guidance@latest legacy-scan <touched-folder> --json
   ```
5. **Use it in a real browser** (section 4): keyboard only, at 375 px and desktop, and with reduced motion on for anything that animates. For storefront pages that load a new third-party resource, check the console for Content-Security-Policy violations in a production build (`next build` and `next start`); `next dev` does not show the real policy behaviour.
6. **Record it.** The change record's Verification section names the guides you followed, the scan result, and any deviation with its reason (template: `docs/changes/TEMPLATE.md`). A finding you leave for later goes into `docs/MODERN-WEB-PLAN.md` as a new numbered row.
7. **Review.** Claude checks steps 1 to 6 when verifying another agent's build (section 6, Roles); a web-platform change without them goes back to the builder.
