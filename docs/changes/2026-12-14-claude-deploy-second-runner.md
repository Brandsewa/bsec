# Deploy: longer Coolify retry, and a second runner when the first cannot connect

- **Date:** 2026-12-14
- **Agent:** claude
- **Branch:** `claude/deploy-retry-window-1797251972` (merged in #435, cf8312f)
- **Area:** ci
- **Type:** ci
- **Supersedes:** the retry part of `2026-12-14-claude-deploy-retry-and-shortcut-fix.md`

## Summary
The retry added in #433 did not save the next deploy: on run 49209391249 (PR 431, 14 Dec 04:08 to 04:13 UTC, 09:38 to
09:43 IST) all six connection attempts to `server.brandsewa.com` timed out over 4.5 minutes, and the manual rerun on a
new runner at 04:15 UTC connected at once. The deploy now retries 10 times on the same runner, and if that runner still
cannot connect, a second job retries from a fresh runner before the run goes red.

## Release note
Internal only. Deploy pipeline reliability.

## What we know about the drop-outs
Seven failed first attempts since 11 December (runs 48720031284, 48940197449, 48991200155, 49012038347, 49081624721,
49200737028, 49209391249). Every one has the same shape:
- a TCP connect timeout (curl exit 28, "Failed to connect ... port 443"), not a refused connection, an HTTP error or a
  DNS failure: packets to the server get no answer at all;
- on the first call of the deploy job, lasting the whole job (2 to 4.5 minutes);
- a rerun on a new runner 2 to 7 minutes later connects immediately, every time.
A server or Traefik restart would refuse connections or answer 502 rather than drop packets for minutes, and it would
not line up with the first attempt of every failing run. Silently dropped packets toward one source address point at a
filter that blocks some GitHub runner (Azure) addresses: Hostinger's network firewall or DDoS filter, or a ban on the
server (fail2ban, CrowdSec). Not verified: that needs the server's and Hostinger's logs, which are owner-gated
(AGENTS.md section 9). The script now prints the runner's public address on the first failed connection so the next
failure can be matched against those logs.

## What changed
- `.github/scripts/coolify-deploy.sh` (new): the migration call, the migration log check and the app deploy call, moved
  out of `ci.yml` unchanged except for the retry: 10 attempts, 30 s apart, 20 s connect timeout (about 8 minutes), still
  only for curl exit 6, 7 or 28. Exits 75 when Coolify was never reached.
- `.github/workflows/ci.yml`: `deploy-production` checks out `.github/scripts` and runs the script. On exit 75 the job
  passes with a warning and sets `unreachable=true`; the new `deploy-production-retry` job then runs the same script on a
  new runner and fails only if that one cannot connect either.
- `infra/coolify/RUNBOOK.md` section 5, `docs/ARCHITECTURE.md` CI diagram, `docs/B2B-BACKLOG.md` X2.

## Decisions and trade-offs
- A second runner, not only a longer wait: if the cause is a per-address block, retries from the same runner cannot
  succeed however long they wait, while every manual rerun so far worked.
- If the migration ran but the app call then could not connect, the retry job runs the migration again. That is safe:
  `bsec-migrate` always migrates and the migrations are idempotent, which is also what a manual rerun does today.
- The first job passes (with a warning) when it hands over to the retry job, so a deploy that succeeds on the second
  runner leaves `main` green.
- The runner address comes from `checkip.amazonaws.com`, best effort with a 5 s limit. It is a GitHub runner address, not
  ours, so printing it in this public repository's logs is fine.

## Verification
- `actionlint` on `ci.yml`: clean. YAML parses.
- The script run locally against a stub HTTP server: migrate, log check ("migration finished") and app deploy, exit 0;
  against a closed port with 3 attempts: warnings, runner address printed, exit 75.
- NOT verified: the jobs run only on `main`, so this PR cannot exercise them. Watch the first `main` run after merge; the
  retry job should show as skipped. The cause of the drop-outs is a reading of CI logs only (see above).
- Modern Web Guidance: not applicable.

## Docs updated
- [x] `docs/ARCHITECTURE.md` (CI diagram)
- [ ] ADR: not needed
- [x] `infra/coolify/RUNBOOK.md` section 5
- [x] `progress.md` (in flight)

## Follow-ups and open questions
- Owner: on the next warning, look up the printed runner address in the Hostinger firewall or DDoS log and on the
  server (`fail2ban-client status`, CrowdSec decisions, if installed). If it is a block, allowing GitHub's Actions
  address ranges is not practical (thousands of ranges); a Cloudflare-proxied hostname for the Coolify API, or a
  self-hosted runner, would be the lasting fix.

## Definition of done
- [x] Gate steps for a CI-only change run (actionlint, docs:check, script test); no app code changed.
- [x] No secrets, generated files or unrelated edits.
- [x] After merge: Branch line, in-flight line, branch deleted. The first `main` run after the merge (run 49290454716, 12:52 to 13:07 UTC, 18:22 to 18:37 IST) deployed on the first runner; the retry job was skipped as expected.
