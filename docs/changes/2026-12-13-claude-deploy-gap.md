# Shorter gap while app containers are replaced during a deploy

- **Date:** 2026-12-13
- **Agent:** claude
- **Branch:** `fix/deploy-downtime`  (merged in #416, 85223a45)
- **Area:** infra
- **Type:** fix
- **Supersedes:** none

## Summary
Right after a deploy the store admin showed "Failed to fetch" and then "Store Not Found" for a short while. The web, platform, admin and superadmin images now probe their health every second while starting, so the new container gets traffic within a second or two of listening instead of up to 15 seconds later.

## Release note
Internal only. Deploy behaviour; it shortens a brief error seen while a new version is being rolled out.

## What changed
- `infra/docker/{web,platform,admin,superadmin}.Dockerfile`: `HEALTHCHECK` gains `--start-interval=1s`; admin and superadmin also gain `--start-period=15s` (a start interval has no effect without a start period).
- `DEPLOYMENT.md` and `infra/coolify/RUNBOOK.md`: what happens during a deploy and why.

## Decisions and trade-offs
Cause, from reading the Coolify and Traefik sources (not from the server's logs):
- With Coolify's own health check off, a "Docker Image" application is treated as ready as soon as it starts. Coolify waits a short drain time (5 s by default) and stops the old container.
- Traefik's Docker provider sends no traffic to a container that Docker still reports as `starting`.
- With no start period, the first probe runs one full interval (15 s) after start. In that window the host matches only the storefront's wildcard router, which answers for `admin.` with "Store Not Found".

A repo-only fix was chosen. It depends on the server's Docker Engine being 25 or later; an older engine ignores the start interval. It also cannot guarantee overlap if an app takes longer to listen than Coolify's drain time.

## Verification
- Ran locally (Docker Engine 29.10.1, `nginx:alpine`, probe command `true`): time to `healthy` was 16 s with the admin settings, 6 s with the web settings, 2 s with a 1 s start interval.
- A `# syntax=docker/dockerfile:1.7` build keeps `StartInterval` in the image config.
- NOT verified: the server's Docker and Coolify versions, the Coolify deployment log, and the behaviour during a real production deploy. The images themselves are built by CI, not locally.
- Modern Web Guidance: not applicable.

## Docs updated
- [ ] `docs/ARCHITECTURE.md` not needed
- [ ] ADR not needed: no architectural decision
- [x] `DEPLOYMENT.md` / RUNBOOK
- [ ] `progress.md` not needed

## Follow-ups and open questions
- Watch the deploy of this change and the next one: `https://admin.bcom.si` should keep answering. The first deploy of these images already benefits, because the new container's settings are the ones that matter.
- Owner decision, not done: turning on Coolify's health check per application with host `127.0.0.1` would make Coolify wait for `healthy` before removing the old container, which closes the gap completely. The earlier "connection refused" failure is possibly `localhost` resolving to IPv6; that is untested.

## Definition of done
Docs updated, no secrets or generated files. No test added: the change is image metadata, checked by hand as above.
