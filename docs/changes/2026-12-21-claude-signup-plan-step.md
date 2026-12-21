# Signup: a "Choose a plan" step with the promo code

- **Date:** 2026-12-21
- **Agent:** claude
- **Branch:** `feat/signup-plan-step` (not merged yet)
- **Area:** web
- **Type:** feature
- **Supersedes:** none

## Summary
Entering a plan-restricted promo code on the "About your store" step failed with "does not apply to the chosen plan", because no plan had been chosen yet. Signup now has a third step, Choose a plan, which holds the plan cards, the trial message and the promo code, so the code is checked against the plan the owner actually picks.

## Release note
New stores now pick their plan on the last step of signup, see that nothing is charged today (the free trial length is shown), and can enter a promo code that is checked against the chosen plan.

## What changed
- `get-started-flow.tsx`: new `plan` screen; promo field removed from the store step; Apply button and Enter key apply the code; plan change re-checks the code; creation sends the chosen `planCode`; a promo error returns to the plan step. Progress bar has three steps.
- `page.tsx`: styles for plan cards, the trial note and the promo row.
- `docs/SIGNUP-FLOW-PLAN.md` section 15. No API, domain or migration change (uses `/api/saas/plans`, `/api/saas/trial`, `/api/saas/promo/check`, `/api/saas/store/create`).

## Decisions and trade-offs
- Default plan: the `?plan=` link, else Growth (marked most popular), else the first plan. Nothing is charged at this step, so the choice is only the trial plan; the owner confirms and pays before the trial ends (unchanged billing).
- A code that is valid only for another plan shows the reason and blocks creation until the plan or code is changed.

## Verification
- Ran: web typecheck and lint pass.
- Exercised by hand (local dev stack): new account, store step, plan step with the trial note, plan cards and price, applied a code ("Valid: 20% off for 12 months"), created the store: the store exists on Growth, trialing, with the promotion attached.
- NOT verified: a plan-restricted code failing and then passing after switching plan (same code path, not driven); 375 px width; the international (USD) price display; the trial-off wording.
- Modern Web Guidance: followed existing form patterns (native radio group in a fieldset, real labels, `isComposing` check on Enter); no scan run for this small change.

## Docs updated
- [x] `docs/SIGNUP-FLOW-PLAN.md`  - [ ] ARCHITECTURE/ADR: not needed  - [ ] progress.md: no change

## Follow-ups and open questions
- The site-wide announcement bar says "14-day free trial on every plan. No card needed" (content, not code); it should follow the trial setting.
