# Production Incident Response Runbook

**Environment:** Production on `server.brandsewa.com` (host IP `<VPS IP, kept out of the public repo>`).  
**Coolify Project:** Bs Commerce Platform -> Environment `production`.  
**Architecture:** Shared single-server PostgreSQL 18 + Dockerized web, platform, worker, admin.  
**Plan Reference:** PLAN §14 (Capacity, Monitoring, Upgrade Stages).

---

> **Container names.** Coolify names containers by ID, so look the name up with the `bsec` function in step 3 (it matches the image a container runs). The lookup was tested on a local Docker on 2027-01-02, and every SQL statement here was run against a scratch database with all migrations that day. **Nothing here has been drilled on production.** Every action on production needs the owner's yes (`AGENTS.md` section 9).

## 1. Severity Classifications & Escalation SLAs

| Severity | Definition | Examples | SLA (Ack / Resolve) |
|---|---|---|---|
| **SEV-1 (Critical)** | Core transactional revenue path down; data loss/corruption; security compromise. | Storefront 500s across all routes; checkout fails; Postgres unreachable; customer data leak. | 5 min / 1 hour |
| **SEV-2 (Major)** | Core revenue path degraded; single provider down; severe latency; background job backlog. | Razorpay webhooks failing; Shiprocket tracking lagging > 1h; uncached p95 > 500ms; single store throttled. | 15 min / 4 hours |
| **SEV-3 (Minor)** | Non-revenue impacting issue; admin portal defect; single tenant styling/asset issue. | Admin export CSV formatting bug; theme preview glitch; batch report slow. | 1 hour / 24 hours |

---

## 2. The First 5 Minutes: Rapid Diagnostic Protocol

When an alert fires or an incident is reported, run through this sequence before changing any state:

### Step 1: External Blackbox Verification
Verify whether the services are responding to external HTTP probes:
```bash
# Storefront and Store API
curl -sS -I https://bcom.si/api/health
curl -sS https://bcom.si/api/health | jq .

# Platform API (Cloudflare Access protected in prod)
curl -sS -I https://platform.bcom.si/health

# Admin Dashboard
curl -sS -I https://admin.bcom.si/
```
**Expected response:** HTTP 200 with JSON payload containing `status: "ok"`, `version`, `db: { ok: true, role: "app_rw" }`.

### Step 2: VPS Host Status (SSH to `server.brandsewa.com`)
```bash
ssh root@server.brandsewa.com

# 1. Check system load, CPU saturation, and memory
uptime
free -h
vmstat 1 5

# 2. Check for kernel Out-Of-Memory (OOM) kills
dmesg -T | grep -i -E "oom|killed process" | tail -n 20

# 3. Check disk space on root volume
df -h /
```
- **If CPU load > 60% sustained (PLAN §14 warning):** Identify culprit container with `docker stats --no-stream`.
- **If RAM available < 500 MB (PLAN §14 scale trigger):** Risk of Postgres crash. Check memory hogging containers.
- **If disk is full:** Docker overlay2 logs may need truncation: `truncate -s 0 /var/lib/docker/containers/*/*-json.log`.

### Step 3: Container Liveness & Docker Status
Paste this first, in every new shell. The commands below use it.
```bash
bsec() {  # container name of one service: bsec web, bsec postgres, bsec worker ...
  docker ps -aq | xargs -r docker inspect -f '{{.Name}} {{.Config.Image}}' |
    awk -v re="/bsec-$1(:|@|\$)" '$2 ~ re { sub("^/", "", $1); print $1; exit }'
}
```
```bash
docker ps -aq | xargs -r docker inspect -f '{{.Config.Image}}  {{.State.Status}}  restarts={{.RestartCount}}  {{.Name}}' | grep bsec- | sort
```
`postgres`, `web`, `platform`, `worker`, `admin` and `superadmin` must be `running`. `migrate` runs once and exits; a rising restart count on it is a known Coolify habit, so judge it by its log ending in `migrations ok`. If `bsec <service>` prints nothing, that service has no container.

If a container is continually restarting:
```bash
docker logs --tail 200 "$(bsec web)"
docker logs --tail 200 "$(bsec worker)"
```

---

## 3. Subsystem Incident Triage

> Any statement below that changes data is a hand edit: use the product's own screen if it works, and otherwise take a backup first and get the owner's yes for that statement (`AGENTS.md` section 9, rule 13).

### Scenario A: PostgreSQL Saturation or Deadlocks (DB Connections > 70%)
**Signal:** Alerts `DBConnectionPoolWarning` or `DBConnectionPoolSaturation`.
1. Inspect active Postgres connections:
```bash
docker exec -i "$(bsec postgres)" psql -U postgres -d bsec -c "
SELECT pid, usename, client_addr, state, wait_event_type, wait_event, now() - query_start AS duration, query
FROM pg_stat_activity
WHERE state != 'idle'
ORDER BY duration DESC
LIMIT 10;
"
```
2. If queries are stuck on locks:
```bash
docker exec -i "$(bsec postgres)" psql -U postgres -d bsec -c "
SELECT blocked_locks.pid AS blocked_pid,
       blocked_activity.usename AS blocked_user,
       blocking_locks.pid AS blocking_pid,
       blocking_activity.usename AS blocking_user,
       blocked_activity.query AS blocked_statement,
       blocking_activity.query AS current_statement_in_blocking_process
FROM pg_catalog.pg_locks blocked_locks
JOIN pg_catalog.pg_stat_activity blocked_activity ON blocked_activity.pid = blocked_locks.pid
JOIN pg_catalog.pg_locks blocking_locks ON blocking_locks.locktype = blocked_locks.locktype
     AND blocking_locks.database IS NOT DISTINCT FROM blocked_locks.database
     AND blocking_locks.relation IS NOT DISTINCT FROM blocked_locks.relation
     AND blocking_locks.page IS NOT DISTINCT FROM blocked_locks.page
     AND blocking_locks.tuple IS NOT DISTINCT FROM blocked_locks.tuple
     AND blocking_locks.virtualxid IS NOT DISTINCT FROM blocked_locks.virtualxid
     AND blocking_locks.transactionid IS NOT DISTINCT FROM blocked_locks.transactionid
     AND blocking_locks.classid IS NOT DISTINCT FROM blocked_locks.classid
     AND blocking_locks.objid IS NOT DISTINCT FROM blocked_locks.objid
     AND blocking_locks.objsubid IS NOT DISTINCT FROM blocked_locks.objsubid
     AND blocking_locks.pid != blocked_locks.pid
JOIN pg_catalog.pg_stat_activity blocking_activity ON blocking_activity.pid = blocking_locks.pid
WHERE NOT blocked_locks.granted;
"
```
3. Terminate a pathological rogue query blocking transactions:
```bash
docker exec -i "$(bsec postgres)" psql -U postgres -d bsec -c "SELECT pg_cancel_backend(<pid>);"
# If cancel does not release after 10s:
docker exec -i "$(bsec postgres)" psql -U postgres -d bsec -c "SELECT pg_terminate_backend(<pid>);"
```

### Scenario B: Noisy Neighbour Monopolizing Capacity (> 25% Load Share)
**Signal:** Alert `SingleStoreLoadShareScaleTrigger`.
1. Identify the offending tenant ID:
```bash
docker exec -i "$(bsec postgres)" psql -U postgres -d bsec -c "
SELECT split_part(key, ':', 4) as tenant_id, sum(count) as total_requests
FROM rate_limit_counters
WHERE key LIKE 'rate:storefront:tenant:%' OR key LIKE 'rate:admin:tenant:%'
GROUP BY 1
ORDER BY 2 DESC
LIMIT 5;
"
```
2. Verify tenant details:
```bash
docker exec -i "$(bsec postgres)" psql -U postgres -d bsec -c "
SELECT id, slug, name FROM tenants WHERE id = '<tenant_id>';
"
```
3. Apply a temporary limit on the store. Use Super Admin (the store's Limits, with an end date and a reason): it is written to the audit log. Only if Super Admin is unusable, use SQL, and record what you did, because it writes no audit row. The change takes up to a minute to apply (the limit is cached):
```bash
docker exec -i "$(bsec postgres)" psql -U postgres -d bsec -c "
INSERT INTO tenant_quota_overrides (tenant_id, quota_key, value, reason, expires_at)
VALUES ('<tenant_id>', 'uncached_storefront_rpm', 60, 'Throttling noisy neighbour under incident response', now() + interval '2 hours')
ON CONFLICT (tenant_id, quota_key) DO UPDATE SET value = 60, reason = excluded.reason, expires_at = excluded.expires_at;
"
```

### Scenario C: Background Worker Job Backlog (Job Lag > 2 min)
**Signal:** Alert `BackgroundJobLagScaleTrigger`.
1. Check queue size and oldest pending job:
```bash
docker exec -i "$(bsec postgres)" psql -U postgres -d bsec -c "
SELECT name, count(*) as pending_count,
       coalesce(max(extract(epoch from (now() - created_on))), 0)::int as oldest_age_seconds
FROM pgboss.job
WHERE state = 'created'
GROUP BY name;
"
```
2. Restart the worker via Coolify or Docker if it is stuck on a dead connection:
```bash
docker restart "$(bsec worker)"
docker logs -f --tail 100 "$(bsec worker)"
```

---

### Scenario D: Suspected cross-store data leak or stolen credential
Treat as SEV-1 and tell the owner at once.
1. End every open support session:
```sql
UPDATE support_sessions SET ended_at = now() WHERE ended_at IS NULL;
```
2. Suspend the affected store from Super Admin (or, if Super Admin is unusable):
```sql
UPDATE tenants SET status = 'suspended', suspended_reason = 'Security hold' WHERE id = '<tenant_id>';
```
3. Plan rotation of the secrets that may be exposed (`docs/05-security-legal/secrets.md`). `TENANT_SECRETS_KEY` cannot be rotated without every store entering its credentials again.

---

## 4. Communication & Incident Resolution Protocol

1. **Merchant Communication (Store #1):**
   - If storefront is degraded > 5 minutes, post status update: *"We are investigating elevated checkout response times on server.brandsewa.com. Orders are queued safely."*
2. **Post-Incident Review:**
   - Record incident timeline, root cause, RTO, RPO, and action items in `docs/postmortems/YYYY-MM-DD-<incident-name>.md`.
   - Never close an incident without a regression test or threshold tuning.
