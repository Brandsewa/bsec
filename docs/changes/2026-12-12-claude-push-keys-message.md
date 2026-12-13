# Say when phone alerts are not switched on

- **Date:** 2026-12-12
- **Agent:** claude
- **Branch:** `fix/push-alerts` (merged in #410, 080fa608)
- **Area:** admin
- **Type:** fix
- **Supersedes:** none

## Summary
After #409 went live, a storefront test order raised no phone alert, and the admin showed no alerts card. The live server has no `PUSH_VAPID_*` keys, and the card hid itself in that case, so there was nothing to say why. The card now states that phone alerts are not switched on for the platform.

## Release note
If phone alerts are not yet available, Home and My account, Notifications now say so instead of showing nothing.

## What changed
- `apps/admin/src/components/mobile/phone-alerts-card.tsx`: a message when `publicKey` is null and the role receives alerts.
- Test `apps/admin/test/phone-alerts-card.test.tsx`.

## Decisions and trade-offs
No code change can switch push on: the owner sets the two keys on web and worker (`docs/MOBILE-APP-PLAN.md`). Orders created inside the admin still raise no alert, in-app or push (unchanged, existing behaviour).

## Verification
- Ran: the production worker bundle with local keys and a stand-in push service: a new-order job wrote the in-app rows and sent one encrypted push. Admin tests and typecheck, see the pull request.
- NOT verified: the live server's variables (inferred from the missing card); a real phone.
- Modern Web Guidance: text-only change to an existing card; `legacy-scan` of `components/mobile`: no findings.

## Docs updated
- [x] `docs/MOBILE-APP-PLAN.md`
- [ ] `docs/ARCHITECTURE.md`: not needed, no structural change
- [x] `progress.md`

## Follow-ups and open questions
- Owner: set the keys in Coolify, redeploy web and worker, then turn alerts on from the phone and send a test.
