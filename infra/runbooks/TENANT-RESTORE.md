# One-store restore

Puts one store's data back to how it was at a chosen moment, without touching other stores. **Never restore the whole database over the live one to fix one store:** every other store would lose its work since that moment.

> **State of this procedure.** Drilled on the production server on 2027-01-02 with the demo store: one renamed product was put back, and a second comparison matched the copy. Every action on production needs the owner's yes (`AGENTS.md` section 9). Allow **30 to 45 minutes**: restoring the copy and replaying nine hours of changes took about 15 minutes.

## How it works

1. A **scratch copy** of the whole database is restored to the moment before the damage (point-in-time recovery).
2. `tenant-restore` compares the store's rows in the copy and in the live database, in every store table, which it finds in the database itself.
3. It replaces the rows of the tables that differ, in one transaction, checks that every reference holds and every row matches the copy, and only then commits. Without `--apply` it does all of this and rolls back.

## What is not restored

| Left as it is | Why |
|---|---|
| Platform records about the store: billing, audit logs, messages sent, domains, support sessions, limits, access tokens and similar (the tool prints the list) | They record what really happened, or the platform owns them |
| The store's own row (name, status) and user accounts | Not store tables. A deleted account shows as a broken reference |
| Uploaded files in storage | Not in the database. A file deleted from storage stays deleted |
| Money at payment providers, emails and messages already sent, courier bookings | Outside the database |
| Queued background jobs | They may act on rows that changed. Watch the worker log afterwards |

**Everything the store did after the chosen moment is removed**, orders included. The dry run counts it. Decide with the owner and the merchant before applying.

## Steps

All times are UTC (IST is UTC+5:30). Commands run in Coolify > Terminal, `localhost` entry. Write down when the damage happened; the target is just before it.

### 1. Stop writes and take a backup

Suspend the store in Super Admin (the tool refuses to apply otherwise). Then:

```bash
bsec() {  # container name of one service: bsec web, bsec postgres, bsec worker ...
  docker ps -aq | xargs -r docker inspect -f '{{.Name}} {{.Config.Image}}' |
    awk -v re="/bsec-$1(:|@|\$)" '$2 ~ re { sub("^/", "", $1); print $1; exit }'
}
docker exec -u postgres "$(bsec postgres)" pgbackrest --stanza=bsec backup --type=diff --annotation=reason="before one-store restore"
```

### 2. Restore a scratch copy

Use the **read-only** repository token and the cipher passphrase from the password manager, typed at hidden prompts. The copy starts with archiving forced off, so it cannot write into the backup repository (`AGENTS.md` section 9, rule 7). Check free disk space first (`df -h /`): the copy is the size of the database.

```bash
IMAGE=$(docker inspect -f '{{.Config.Image}}' "$(bsec postgres)")
NET=coolify
read -rp  'R2 endpoint (no https://): ' PGBACKREST_REPO1_S3_ENDPOINT
read -rsp 'Read-only key id: ' PGBACKREST_REPO1_S3_KEY; echo
read -rsp 'Read-only key secret: ' PGBACKREST_REPO1_S3_KEY_SECRET; echo
read -rsp 'Cipher passphrase: ' PGBACKREST_REPO1_CIPHER_PASS; echo
export PGBACKREST_REPO1_S3_ENDPOINT PGBACKREST_REPO1_S3_KEY PGBACKREST_REPO1_S3_KEY_SECRET PGBACKREST_REPO1_CIPHER_PASS
export PGBACKREST_REPO1_S3_BUCKET=bsec-pgbackrest
E="-e PGBACKREST_REPO1_S3_ENDPOINT -e PGBACKREST_REPO1_S3_BUCKET -e PGBACKREST_REPO1_S3_KEY -e PGBACKREST_REPO1_S3_KEY_SECRET -e PGBACKREST_REPO1_CIPHER_PASS"
TARGET='2027-01-01 10:00:00.000+00'   # change this: just before the damage, no space before +00

docker volume create bsec-restore-scratch
docker run --rm -v bsec-restore-scratch:/var/lib/postgresql $E --entrypoint sh "$IMAGE" -c \
  "mkdir -p /var/lib/postgresql/18/docker && chown -R postgres:postgres /var/lib/postgresql && chmod 700 /var/lib/postgresql/18/docker && gosu postgres pgbackrest --stanza=bsec restore --type=time '--target=$TARGET' --target-action=promote"
docker run -d --name bsec-restore-scratch --network "$NET" -v bsec-restore-scratch:/var/lib/postgresql $E \
  --entrypoint docker-entrypoint.sh "$IMAGE" postgres -c archive_mode=off
docker exec bsec-restore-scratch psql -U postgres -d bsec -tAc 'SELECT pg_is_in_recovery()'   # repeat until it prints f
```

Expect several minutes with no output. The web terminal can also stop updating while the command is still running; `bsec-restore-scratch` appearing in the Terminal page's container list means the restore part has finished.

```bash
docker exec bsec-restore-scratch psql -U postgres -d bsec -tAc 'SHOW archive_mode'   # must print off
```

### 3. Dry run

The tool ships in the migration image. It needs the live database's "Postgres URL (internal)" from Coolify (copy it from another tab, so the terminal session stays). Paste it at the hidden prompt; do not put it in a file or a chat.

```bash
read -rsp 'Live database URL: ' RESTORE_TARGET_URL; echo
RESTORE_SOURCE_URL=$(printf %s "$RESTORE_TARGET_URL" | sed 's#@[^:/]*#@bsec-restore-scratch#')   # same password, the copy's host
export RESTORE_TARGET_URL RESTORE_SOURCE_URL
STORE='<store id>'
restore() {
  docker run --rm --network "$NET" -e RESTORE_SOURCE_URL -e RESTORE_TARGET_URL \
    "$(docker inspect -f '{{.Config.Image}}' "$(bsec migrate)")" node dist/tenant-restore.js "$STORE" "$@"
}
restore
```

Read the table it prints: **removed** are rows the store has now and the copy does not, **returned** are rows the copy brings back, **changed** are rows that differ. Check that these match the damage. A few rows of automatic activity since the target time are normal (carts, visit analytics, onboarding progress). Any "broken references" line means a real run would refuse.

If it says the migrations differ, migrate the **scratch copy** with the same image (`node dist/migrate.js` with `DATABASE_URL_OWNER` pointing at the scratch copy), then run again.

### 4. Apply

Only with the owner's yes, after reading the dry run.

```bash
restore --apply
```

The read-only keys and passphrase are typed by a person. An agent driving the terminal can prepare the hidden prompts but does not enter them.

Then run `restore` once more: it must report that the rows already match. Check the storefront and admin of the store, unsuspend it in Super Admin, and watch the worker log.

### 5. Clean up and record

```bash
docker rm -f bsec-restore-scratch && docker volume rm bsec-restore-scratch
unset RESTORE_TARGET_URL RESTORE_SOURCE_URL PGBACKREST_REPO1_S3_ENDPOINT PGBACKREST_REPO1_S3_KEY PGBACKREST_REPO1_S3_KEY_SECRET PGBACKREST_REPO1_CIPHER_PASS
```

Write a `docs/changes/` record: what was damaged, the target time, the counts the tool printed, and what was lost.
