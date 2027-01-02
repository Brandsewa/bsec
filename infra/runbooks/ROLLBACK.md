# Production Rollback Runbook

**Environment:** Production on `server.brandsewa.com` (host IP `<VPS IP, kept out of the public repo>`).  
**Coolify Project:** Bs Commerce Platform -> Environment `production`.  
**Plan Reference:** PLAN §14 ("Database migration safety: expand -> migrate -> contract").

> **UNTESTED on production.** None of this has been drilled on the production server. On 2027-01-02 the container lookup was tested on a local Docker and the SQL was run against a scratch database; the Coolify steps and API calls were checked only against Coolify's documentation.
>
> Coolify names containers by ID: paste the `bsec` function below before any `docker` command. The Super Admin app is a fifth service to roll back if the release touched it. Every step needs the owner's yes (`AGENTS.md` section 9).

```bash
bsec() {  # container name of one service: bsec web, bsec postgres, bsec worker ...
  docker ps -aq | xargs -r docker inspect -f '{{.Name}} {{.Config.Image}}' |
    awk -v re="/bsec-$1(:|@|\$)" '$2 ~ re { sub("^/", "", $1); print $1; exit }'
}
```

---

## 1. The Core Invariant: The Expand / Contract Rule

Per PLAN §14, all changes follow **expand -> migrate -> contract**:
1. **Expand:** New database columns, tables, or constraints are introduced as nullable or with backward-compatible defaults. The database supports BOTH the current application version and the previous application version simultaneously.
2. **Migrate:** The new application version is deployed and begins reading/writing the new schema.
3. **Contract:** Destructive changes (dropping deprecated columns, deleting obsolete tables, renaming fields) are strictly deferred to a subsequent milestone after the new version has soaked in production.

> [!IMPORTANT]
> **Because of the Expand/Contract Rule, an application rollback (rolling back container images) is safe to execute at any time WITHOUT rolling back database migrations.**

---

## 2. Fast Application Rollback (Image Tag Reversion)

When a new release introduces regressions (e.g. 500 errors, checkout failure, memory leaks):

### Step 1: Identify Last Known Good Image Tag
1. Inspect GitHub Actions deploy history on `main` or inspect Coolify deployment history.
2. Image tags follow the strict format `sha-<full_git_commit_sha>`.
   - Example current (bad) tag: `sha-7a1b2c3d4e5f...`
   - Example previous (good) tag: `sha-6e78ac7...`

### Step 2: Trigger Rollback via Coolify UI
1. Navigate to Coolify (`https://server.brandsewa.com`).
2. Go to **Bs Commerce Platform** -> **production**.
3. For each affected service (`bsec-web`, `bsec-worker`, `bsec-platform`, `bsec-admin`, `bsec-superadmin`):
   - Open resource -> **Configuration** -> **Docker Image**.
   - Change image tag from `ghcr.io/brandsewa/bsec-<service>:sha-<bad-sha>` to `ghcr.io/brandsewa/bsec-<service>:sha-<good-sha>`.
   - Click **Save** and **Deploy**.
4. Check Runtime Logs to confirm image is pulled and running.

> **Afterwards, put the tag back.** Apps normally run `:main`. While a resource is pinned to an old `sha-` tag, later deploys will keep starting that old image. Once the fix is merged and built, set the image back to `:main` and deploy.

### Step 3: Trigger Rollback via Coolify API (Headless Emergency CLI)
If the Coolify web page is unusable but its API answers, use an API token with write and deploy permission, created by the owner in Coolify. The token CI uses cannot do this: GitHub does not show stored secrets again, and it may only deploy. Application IDs are in `infra/coolify/RUNBOOK.md` section 1.
```bash
# Set parameters
COOLIFY_API_URL="https://server.brandsewa.com/api/v1"
BEARER_TOKEN="<COOLIFY_API_TOKEN>"
PREV_SHA="sha-6e78ac7f0123456789abcdef0123456789abcdef"

# Set the web application's image tag (put it back to "main" afterwards, as above)
curl -X PATCH "${COOLIFY_API_URL}/applications/7wuzc3xhtzhxud3315pjutnd" \
  -H "Authorization: Bearer ${BEARER_TOKEN}" \
  -H "Content-Type: application/json" \
  -d "{\"docker_registry_image_tag\": \"${PREV_SHA}\"}"

# Trigger immediate deploy
curl -X POST "${COOLIFY_API_URL}/deploy?uuid=7wuzc3xhtzhxud3315pjutnd&force=true" \
  -H "Authorization: Bearer ${BEARER_TOKEN}"
```

---

## 3. Database Migration Rollback Protocol

### Policy on Database Rollbacks
- **Default Action:** **DO NOT TOUCH THE DATABASE.** Since all migrations follow the expand-only rule, the previous code version will ignore any newly added columns or tables.
- **Exception (Corrupted Schema or Table Lock Bug):** If and only if a migration introduced an invalid table constraint, lock deadlock, or data corruption that prevents the old code from operating.

### Step-by-Step Emergency DB Schema Correction

> **Last resort only** (owner, 2027-01-02; `AGENTS.md` section 9, rule 13): try a forward migration first. Each changing statement below needs the owner's yes for that statement and a backup taken first. Write what you ran into the change record.
1. SSH into the production host:
```bash
ssh root@server.brandsewa.com
```
2. Inspect the latest applied migration in Drizzle metadata journal:
```bash
docker exec -i "$(bsec postgres)" psql -U postgres -d bsec -c "
SELECT id, hash, created_at FROM \"drizzle\".\"__drizzle_migrations\" ORDER BY id DESC LIMIT 5;
"
```
3. If an index is causing locking or performance degradation, drop it concurrently (zero downtime):
```bash
docker exec -i "$(bsec postgres)" psql -U postgres -d bsec -c "
DROP INDEX CONCURRENTLY IF EXISTS <problematic_index_name>;
"
```
4. If a check constraint or foreign key constraint is incorrectly blocking writes:
```bash
docker exec -i "$(bsec postgres)" psql -U postgres -d bsec -c "
ALTER TABLE <table_name> DROP CONSTRAINT <constraint_name>;
"
```
5. If a migration row in `__drizzle_migrations` must be removed so the fixed migration can re-run:
```bash
docker exec -i "$(bsec postgres)" psql -U postgres -d bsec -c "
DELETE FROM \"drizzle\".\"__drizzle_migrations\" WHERE id = <latest_id>;
"
```

---

### If an environment value was changed by mistake
- `TENANT_SECRETS_KEY`: restore the previous value from the password manager. Never overwrite it without keeping the old one: stored store credentials become unreadable.
- `BETTER_AUTH_SECRET`: restoring the old value is safe; changing it signs everyone out.

---

## 4. Post-Rollback Verification Checklist

Immediately after rollback completes, verify the following in sequence:

- [ ] **Health Endpoint Version:** `curl -sS https://bcom.si/api/health | jq .version` confirms the running container is on the rollback version / commit SHA.
- [ ] **Database Connection Health:** `curl -sS https://bcom.si/api/health | jq .db` returns `{"ok": true, "role": "app_rw"}`.
- [ ] **Storefront Smoke Test:** Load home page `https://bcom.si/` and a product page. Verify HTTP 200 and valid rendered HTML.
- [ ] **Admin Smoke Test:** Open `https://admin.bcom.si/` and log in. Verify order list loads cleanly.
- [ ] **Background Worker Logs:** Check `docker logs --tail 50 "$(bsec worker)"` to verify pg-boss consumers are processing jobs without errors.
- [ ] **Git Alignment:** Open a revert PR on GitHub (`git revert <bad_commit>`) to keep git `main` aligned with the deployed state.
