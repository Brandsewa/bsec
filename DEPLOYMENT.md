# Deployment Guide & Environment Variables

This document defines the deployment configuration and required environment variables for the Brand Sewa E-Commerce Platform (`bsec`).

## Required Environment Variables by Service

### Web (`bsec-web`)
- `DATABASE_URL_RW`: Connection string for PostgreSQL as `app_rw`.
- `DATABASE_URL_SAAS`: Connection string for PostgreSQL as `app_saas` (same host and database as `DATABASE_URL_RW`, user `app_saas`, password = `APP_SAAS_PASSWORD`). Used only by the self-service paths: public signup, owner-invite acceptance, plan changes and the Razorpay billing webhook. **Optional at boot**: when unset the site serves normally, but those endpoints answer 503 "Self-service is not configured".
- `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY`: Cloudflare Turnstile keys (runtime env, no rebuild needed). They protect the public signup form: in production signup is refused until BOTH are set (fail-closed); locally, with neither set, signup works without a challenge. The same two keys also switch on the bot check at **store checkout** (audit A3-04): with BOTH set, `place-order` needs a valid token; with either missing, checkout is unchanged. Cloudflare lists at most 10 hostnames per widget, so the widget runs in a small frame served from the platform host (`/challenge-frame` on `https://<PLATFORM_DOMAIN>`, optionally `CHECKOUT_CHALLENGE_ORIGIN`) and posts the token back to the checkout page: **only `bcom.si` needs to be on the widget's hostname list (already the case for signup), and every store, subdomain or custom domain, is covered with no per-store setup.** If Cloudflare's verify service is unreachable the order is let through. Set the widget to Managed mode in Cloudflare; the page asks it to stay invisible unless a challenge is needed.
- `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL`: **Product images.** Until the two keys are set the admin answers "Image storage is not set up yet" instead of accepting uploads. `R2_PUBLIC_URL` is the bucket's public address (no trailing slash, e.g. `https://media.bcom.si`); without it uploads work but no image is shown on the storefront. One-time setup in Cloudflare: (1) create an R2 bucket (default name `bsec-media`); (2) R2 -> Manage API tokens -> create a token with **Object Read & Write** on that bucket and copy the Access Key ID / Secret; (3) give the bucket a public address (connect a custom domain such as `media.bcom.si`, or enable the r2.dev URL for testing) and put it in `R2_PUBLIC_URL`; (4) add a **CORS rule** on the bucket: allowed origins `https://admin.bcom.si`, methods `PUT, GET, HEAD`, allowed headers `*`, so the admin can upload straight from the browser.
- `CDN_BASE_URL` (optional, web + platform): a Cloudflare zone with **Image Transformations enabled** (Cloudflare dashboard -> Images -> Transformations). When set, the Media library grid requests 320 px AVIF/WebP thumbnails through `/cdn-cgi/image/`. When unset (default) the grid shows the original images, which always works. Do not point it at a zone without Transformations: every thumbnail would fail.
- `STORAGE_LOCAL_DIR` / `MEDIA_LOCAL_DIR` (optional, web + worker): directory path for local filesystem storage driver (e.g. `/data/media` in container environments or `./.data/media` locally). Used when running with local storage drivers or for staging smoke tests.
- `R2_PRIVATE_BUCKET_NAME`: **Customer return photos.** A second R2 bucket with **no public address** (do not connect a custom domain or enable r2.dev), used only for return photos and read only through short-lived signed links. It must be a different bucket from `R2_BUCKET_NAME`: the public media bucket is served whole at `R2_PUBLIC_URL`, so anything stored there is readable by anyone who has its URL. Until this is set, customers are not asked for photos (the "photo required" rule is not enforced) and the upload endpoints refuse. Setup: create the bucket, give the same API token **Object Read & Write** on it, add a **CORS rule** (allowed origin = each store's storefront domain, methods `PUT, GET, HEAD`, headers `*`), and add a **lifecycle rule** that deletes objects under `tenants/` after 2 days if you want to clear photos that were uploaded but never finalized (the daily job removes finalized-but-unattached photos, but cannot see an object that was uploaded and never finalized). Store deletion removes a store's photos from this bucket too. **Digital product files (ADR-060) are stored in this same bucket** under `digital/<tenantId>/` (outside the `tenants/` prefix, so the 2-day clean-up rule above never touches them); widen the CORS rule so the admin origin (not only the storefront domains) may `PUT` (merchants upload from the admin app). Without this bucket, merchants can still sell links, messages and licence keys but cannot upload files; licence keys also need `TENANT_SECRETS_KEY`.
- `APP_ENV`: `production` | `staging` | `development`.
- `PORT`: `3000`.
- `HOSTNAME`: `0.0.0.0`.
- `BETTER_AUTH_URL`: **Required for admin sign-in.** The public origin of this app, e.g. `https://bcom.si`.
- `BETTER_AUTH_SECRET`: **Required for admin sign-in.** 32+ random characters (`openssl rand -hex 32`). Keep it stable: changing it signs everyone out.
- `ADMIN_ORIGINS` (optional): comma-separated admin origins allowed to call the API. Default: `https://admin.<host of BETTER_AUTH_URL>`. The same list is the storefront's Content-Security-Policy `frame-ancestors` (ADR-052), so the admin apps may frame store pages; any other origin cannot.
- `COOKIE_DOMAIN` (optional): cookie domain shared by the API and admin hosts. Default: `.<host of BETTER_AUTH_URL>` on https.
- `AI_ADMIN_ORIGIN` (optional, AI access, ADR-050): the admin origin the OAuth authorize screen lives on (`<origin>/oauth/authorize`). Default: the first `ADMIN_ORIGINS` entry. `AI_OAUTH_REDIRECT_URIS` (optional): comma-separated allowlist of redirect addresses AI apps may register; default is Claude's hosted callback (`https://claude.ai/api/mcp/auth_callback`, `https://claude.com/api/mcp/auth_callback`) and Google Antigravity's (`https://antigravity.google/oauth-callback`), and loopback addresses of any port are always allowed for local apps such as Claude Code. `AI_OAUTH_CIMD_HOSTS` (optional): hosts whose client metadata documents are fetched; default `claude.ai,claude.com,antigravity.google`. If either variable is set in Coolify it replaces the default list, so it must then list the Antigravity values too. The connector address merchants paste is `<BETTER_AUTH_URL>/api/mcp`; it works only on that host, never on a merchant domain.
- `TRUST_CLOUDFLARE` (web and platform; optional): set to `true` for production behind Cloudflare. The app then takes the visitor's address from `CF-Connecting-IP` (used by every per-visitor limit: sign-in, sign-in codes, order tracking, order placement) **only when the request really came from a Cloudflare address**: the last `X-Forwarded-For` hop, which Traefik sets to the connecting peer, must be inside Cloudflare's published ranges (`packages/domain/src/system/cloudflare-ips.ts`, refresh it when Cloudflare changes its list at https://www.cloudflare.com/ips/). Anyone who reaches the server directly is identified by their own connecting address, so a forged header does nothing, and no firewall change is required. Unset, the app uses the last `X-Forwarded-For` hop, which behind Cloudflare is a Cloudflare address, so many shoppers share one counter. This relies on Traefik not trusting client-supplied `X-Forwarded-For` (Coolify's default; do not add `forwardedHeaders.trustedIPs` for the internet) (audit A2-05, SEC-001).

Without `BETTER_AUTH_URL` / `BETTER_AUTH_SECRET` the site keeps serving but admin sign-in answers 503 ("not configured").
- `INDEXNOW_ENABLED` (worker, web; optional, off by default): set to `true` in production only. The worker then tells Bing and other IndexNow search engines (every 15 minutes) which pages of each live, indexable store changed, and each store serves its own key file at `/<key>.txt` (web). The key is derived from `TENANT_SECRETS_KEY` and the tenant id, so nothing is stored. Leave it unset on staging and local stacks so they never contact anyone. `INDEXNOW_ENDPOINT` optionally overrides `https://api.indexnow.org/IndexNow`.
- `TENANT_SECRETS_KEY`: **Set before saving any payment/shipping/email credentials.** The app boots and serves without it (a warning is logged), but storing or reading tenant credentials fails until it is set. Master symmetric encryption key (32 bytes or 64 hex characters) used by `@bs/payments` and `@bs/shipping` (`encryptSecret`/`decryptSecret`) to secure payment gateway secrets and third-party credentials stored in `tenant_secrets`. (Fallback alias: `ENCRYPTION_KEY`).

### Platform (`bsec-platform`)
- `DATABASE_URL_PLATFORM`: Connection string for PostgreSQL as `app_platform` (BYPASSRLS). This is the only service that holds BYPASSRLS credentials.
- `DATABASE_URL_RW` (optional): PostgreSQL as `app_rw`, the same value the web app uses. Only the Marketing section uses it, so store services run under RLS (ADR-042). Unset: Marketing stays closed and the rest of Super Admin works. `CONTENT_DB_POOL_MAX` defaults to 2.
- `BETTER_AUTH_SECRET`: **Required for Super Admin sign-in and export downloads.** 32+ random characters. Use a *different* value from the web app's.
- `PLATFORM_AUTH_URL`: the public origin of this API, e.g. `https://platform.bcom.si`.
- `SUPERADMIN_ORIGINS`: the exact origin(s) of the Super Admin app, comma separated, e.g. `https://superadmin.bcom.si`. Only these origins may call the API with credentials (CORS) and only these pass the origin check on state-changing requests. Wildcards are not supported on purpose: tenants own other `*.bcom.si` subdomains.
- `SUPERADMIN_URL` (optional): where staff invitation links point. Defaults to the first `SUPERADMIN_ORIGINS` entry.
- `PLATFORM_COOKIE_DOMAIN`: **leave unset.** The platform session cookie is host-only (`platform.bcom.si`) so it is never shared with tenant subdomains. Do not set the store's `COOKIE_DOMAIN` on this service.
- `ADMIN_HOST`, `PLATFORM_DOMAIN`: used to build owner-invite links (`https://admin.bcom.si/accept-invite?...`).
- `DELETION_SWEEP_INTERVAL_MS` (optional, default 60000): how often the service looks for tenant deletions whose grace period is over.
- `APP_ENV`: `production` | `staging` | `development`.
- `PORT`: `4000`.
- `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` (optional): when set, the deletion workflow also deletes the store's media objects from Cloudflare R2. Without them the workflow records how many objects still need manual clean-up in the audit log.
- `TENANT_SECRETS_KEY`: **Set before saving any payment/shipping/email credentials.** The app boots and serves without it (a warning is logged), but storing or reading tenant credentials fails until it is set. Used to decrypt and validate tenant credentials on platform administrative endpoints. (Fallback alias: `ENCRYPTION_KEY`).

### Worker (`bsec-worker`)
- `DATABASE_URL_RW`: Connection string for PostgreSQL as `app_rw`.
- `DATABASE_URL_SAAS`: as for web. Optional; without it the hourly trial-expiry sweep is skipped (a warning is logged).
- `APP_ENV`: `production` | `staging` | `development`.
- `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL`: **Same values as on web.** The worker stores images downloaded by the product import; without the two keys every imported image fails with "Image storage is not set up yet".
- `BACKUP_R2_ENDPOINT`, `BACKUP_R2_BUCKET`, `BACKUP_R2_ACCESS_KEY_ID`, `BACKUP_R2_SECRET_ACCESS_KEY` (optional, **worker only**): a **read-only** R2 token for the `bsec-backups` bucket (a different token from the media one, never with write or delete). Without them the `backup.check` job logs a warning and does nothing, and Super Admin > Backups says monitoring has not reported. `BACKUP_R2_PREFIX` (default `data/`) is where Coolify stores the dumps. `BACKUP_HEARTBEAT_URL` (optional): a Better Stack heartbeat URL, pinged every 30 minutes only when all backup checks pass; set the heartbeat to alert after about 70 minutes without a ping. Treat the URL as a secret.
- `PGBACKREST_REPO1_S3_ENDPOINT`, `PGBACKREST_REPO1_S3_BUCKET`, `PGBACKREST_REPO1_S3_KEY`, `PGBACKREST_REPO1_S3_KEY_SECRET`, `PGBACKREST_REPO1_CIPHER_PASS` (**on the `bsec-postgres` resource, not an app**): pgBackRest repository in the R2 bucket `bsec-pgbackrest` (Object Read & Write token scoped to that bucket) and its encryption passphrase. All five must be set or WAL archiving stays off. Keep the passphrase in the password manager outside Coolify and the VPS: without it every backup is unreadable. The image must be the pinned `bsec-postgres:sha-<commit>` tag. Setup and schedules: `infra/backups/PGBACKREST.md`.
- `INDEXNOW_ENABLED`, `TENANT_SECRETS_KEY`: **Same values as on web.** Both services must agree, because the worker sends each store's IndexNow key and web serves it (the key is derived from the secret and the tenant id). With `INDEXNOW_ENABLED` unset the `seo.indexnow_sweep` job does nothing.
- `PORT`: `4100`.
- `TENANT_SECRETS_KEY`: **Set before saving any payment/shipping/email credentials.** The app boots and serves without it (a warning is logged), but storing or reading tenant credentials fails until it is set. Used by background workers (e.g. transactional email dispatcher, payment webhooks, shipping background jobs) to decrypt tenant and platform credentials (e.g. Razorpay, ZeptoMail SMTP). (Fallback alias: `ENCRYPTION_KEY`). **It must be the same value as on the web service**: the worker also decrypts the saved image-storage keys to store images downloaded by the product import, and without it those images fail with "cannot read its saved credentials".

### Super Admin (`bsec-superadmin`)
- A static SPA (nginx) served at **`superadmin.bcom.si`** (port `8081` in staging/local). The platform **API stays at `platform.bcom.si`** and the SPA finds it by replacing the `superadmin.` prefix with `platform.` (or set `VITE_PLATFORM_API_URL` at build time).
- The store admin link used for support sessions is derived as `admin.<domain>` (or `VITE_STORE_ADMIN_URL`).
- No runtime environment variables. Create it in Coolify as a new application from `ghcr.io/brandsewa/bsec-superadmin`, domain `superadmin.bcom.si`, port `8081`, and add its Coolify application id to `APP_UUIDS` in `.github/workflows/ci.yml` (done: `mvpbrx2k9jp3q1invu8ayk48`). **Missing from that list = built but never redeployed**: on 2026-10-01 the Super Admin kept serving an old build for a day because it was left out.

### Migration Runner (`bsec-migrate`)
- `DATABASE_URL_OWNER`: Connection string for PostgreSQL as `app_owner`.
- `DATABASE_URL_SUPERUSER`: Required only on initial bootstrap run to configure roles (`app_owner`, `app_rw`, `app_platform`, `app_saas`). Must be removed after first run.
- `APP_SAAS_PASSWORD`: password for the `app_saas` role (`openssl rand -hex 16`). Optional: when unset the role is not created and self-service stays disabled. Set it together with `APP_OWNER_PASSWORD`/`APP_RW_PASSWORD`/`APP_PLATFORM_PASSWORD` on the first run that includes `DATABASE_URL_SUPERUSER`, then use the same value in `DATABASE_URL_SAAS` for web and worker. Grants for the role are re-applied on every migrate run.

### Upgrading an existing production database (adds `app_saas`)
Roles were bootstrapped once and `DATABASE_URL_SUPERUSER` was removed afterwards, so adding `app_saas` needs one more bootstrap run:
1. On `bsec-migrate` re-add `DATABASE_URL_SUPERUSER` (copy from the Postgres resource) and set `APP_SAAS_PASSWORD` (`openssl rand -hex 16`). Also re-enter the **existing** `APP_OWNER_PASSWORD`, `APP_RW_PASSWORD` and `APP_PLATFORM_PASSWORD` unchanged: the bootstrap re-applies all four passwords, so a different value would rotate that role's password and break the service using it.
2. Redeploy `bsec-migrate` (creates `app_saas` and applies migrations), then remove `DATABASE_URL_SUPERUSER` again.
3. Add `DATABASE_URL_SAAS` to `bsec-web` and `bsec-worker` and redeploy them.
Until step 3 the site works normally; only the self-service endpoints answer 503 "not configured".

### Other deployment settings that change behaviour
- `PLATFORM_DOMAIN` (default `bcom.si`): root domain for store subdomains; it and its subdomains can never be claimed as custom domains.
- `PREVIEW_BASE_URL` (platform, optional): where theme preview links point, with no trailing slash. Default `https://<MARKETING_HOST or PLATFORM_DOMAIN>`; set it for local development (for example `http://localhost:3000`). The preview page itself is served by the web app on the marketing host at `/preview/<code>`.
- `ADMIN_HOST` (default `admin.<PLATFORM_DOMAIN>`) and `MARKETING_HOST` (default `PLATFORM_DOMAIN`): also reserved; `MARKETING_HOST` is the only host that serves `/get-started` (and the `/signup` redirect to it) and `/api/saas/*`.
- `PLATFORM_RESET_ENABLED` (platform, default off): set to `true` only while using Super Admin > System > "Reset platform data", which deletes every store and non-staff account. Remove it again afterwards.
- `CUSTOM_DOMAIN_CNAME_TARGET` (default `stores.<PLATFORM_DOMAIN>`): the hostname customers point their domain at; it must exist in the Cloudflare zone.
- `CUSTOM_DOMAIN_A_TARGETS` (optional, comma list, web + worker): pins the A/AAAA addresses shown to merchants who connect a bare domain. Unset (default) they are read live from `CUSTOM_DOMAIN_CNAME_TARGET` every 10 minutes, because Cloudflare gives no fixed IP on this plan.
- `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ZONE_ID`: custom domains stay in `requested` ("not configured") until both are set. Set them on **web, platform and worker** (the worker runs the 5-minute `domains.sweep`). Setup is in "Custom domains (Cloudflare for SaaS)" below.
- `RAZORPAY_PLATFORM_KEY_ID`, `RAZORPAY_PLATFORM_KEY_SECRET`, `RAZORPAY_PLATFORM_WEBHOOK_SECRET`: legacy fallback only (ADR-036). Preferred: the platform owner saves the keys in Super Admin, Accounts & billing, Billing settings, Gateways (needs `TENANT_SECRETS_KEY`). Plan changes answer "billing not configured" until keys are saved there or set here.
- `MEDIA_LOCAL_DIR` (optional, default `./.data/media`): filesystem storage directory when using the `local` storage driver.
- `GEOIP_DB_PATH` (optional, web): path to a MaxMind `GeoLite2-City.mmdb` (or the India-only extract from `scripts/build-india-geoip.py`) mounted into the web container. It is the fallback behind Cloudflare's `cf-region-code` for the State Pricing app (ADR-044). Keep the file out of the repo (licence). Without it, only Cloudflare detects the state. For Cloudflare detection, turn on **Rules > Transform Rules > Managed Transforms > Add visitor location headers** on the store's zone.
- `MEDIA_PUBLIC_URL` (optional, local and staging stacks only, web + worker): public address of the web app's `/media` route, for example `http://127.0.0.1:3000/media`. Needed when the admin runs on another origin than the web app and storage is the `local` driver; production uses `R2_PUBLIC_URL`. It never changes which storage driver is used.
- Worker image: `sharp` (image resizing for `media.derive`) is installed beside the bundle by `infra/docker/worker.Dockerfile` (`npm install sharp@<version of packages/domain>`); keep both versions equal. A worker without it crashes only when it processes an image, because `sharp` is loaded lazily.
- Storage connections can also be configured dynamically in Super Admin under **Storage** (`/storage` or `/integrations/storage`). Active connections in `platform_storage_connections` supersede environment variables. When using S3 or Cloudflare R2 with direct browser uploads, ensure bucket CORS permits `PUT` from admin origins (e.g. `https://admin.bcom.si`). The Super Admin "Test connection" button performs live CORS diagnostics. If bucket CORS is unconfigured, uploads automatically fall back through server-proxied streaming (`/api/admin/media/upload`).

### Error tracking (Sentry)
Live since 2026-11-25. Sentry organisation `brand-sewa`, **US data region** (matches `docs/legal/subprocessors.md`). Four projects; nothing is initialised unless the DSN exists, so local dev and CI stay quiet.

| Sentry project | Reports | DSN comes from | Release tag |
|---|---|---|---|
| `bsec-web` (Next.js) | `bsec-web` server side (not the storefront browser) | `SENTRY_DSN` on `bsec-web` in Coolify | commit (`APP_VERSION`) |
| `bsec-platform` (Node) | `bsec-platform` | `SENTRY_DSN` on `bsec-platform` in Coolify | commit |
| `bsec-worker` (Node) | `bsec-worker` | `SENTRY_DSN` on `bsec-worker` in Coolify | commit |
| `bsec-admin` (React) | **both** SPAs, store admin and Super Admin, in one project | GitHub repository secret `VITE_SENTRY_DSN`, baked in at build time for `bsec-admin` and `bsec-superadmin` | none |

- The DSN is a public identifier, not a password, but keep the values out of the repo, docs and chat anyway; read them in Sentry > Settings > Projects > (project) > Client Keys (DSN).
- Changing a server DSN needs a restart of that app; changing `VITE_SENTRY_DSN` needs a new build (the next merge to `main`).
- **Alerts:** each project has Sentry's default rule "notify on high priority issues" by email to the organisation. Each key is rate-limited to **300 errors per hour** so one runaway bug cannot use up the monthly quota.
- **Test:** send one event with `curl -X POST "https://<ingest host>/api/<project id>/store/" -H "X-Sentry-Auth: Sentry sentry_version=7, sentry_key=<public key>" -H "Content-Type: application/json" -d '{"message":"setup test","level":"info","environment":"setup-test"}'` (host, project id and key are inside the DSN), or throw an error from the browser console on the admin site. Resolve the test issue afterwards.
- **Claude access (MCP):** the hosted Sentry MCP server is added for the owner only (user level, not the repo) and limited to the organisation: `claude mcp add --transport http --scope user sentry https://mcp.sentry.dev/mcp/brand-sewa`, then the owner approves the Sentry sign-in (OAuth) in the browser. Remove with `claude mcp remove sentry -s user`. The official Sentry plugin ships a second, unscoped copy; keep it unconnected. Rules for using it: `AGENTS.md` section 10.
- Known gaps: the storefront **browser** is not instrumented (server errors only); the SPAs have no release tag and no uploaded source maps, so their stack traces are minified; the web app samples 5% of traces, the others none.

### Database roles
| Role | Used by | Notes |
|---|---|---|
| `app_owner` | migrate | owns tables, never used at runtime |
| `app_rw` | web, worker | tenant runtime, RLS applies; read-only on platform-owned tables |
| `app_saas` | web, worker (second pool) | member of `app_rw`, plus write on `signup_leads`, `slug_reservations`, `tenant_size_tiers`, `subscriptions`, `platform_invoices`, `quota_events`, `tenant_owner_invites`. NOBYPASSRLS |
| `app_platform` | platform only | BYPASSRLS |

## Phone push alerts (ADR-063)

`PUSH_VAPID_PUBLIC_KEY` and `PUSH_VAPID_PRIVATE_KEY` on **web and worker**, the same values on both; `PUSH_VAPID_SUBJECT` (`mailto:` or `https:`) is optional. Without them the admin hides the alerts option. Generate once with `pnpm --filter @bs/domain exec web-push generate-vapid-keys`. Changing the keys later silences every device until each turns alerts on again.

`FCM_SERVICE_ACCOUNT` (the Firebase service account JSON, base64 encoded) goes on **web and worker** to send alerts to the Android app (ADR-064). Empty switches that off. Setup: `apps/mobile/README.md`.

## Encryption Key Specification
The code (`packages/payments/src/crypto.ts` and `packages/shipping/src/crypto.ts`) reads:
1. `TENANT_SECRETS_KEY` (primary)
2. `ENCRYPTION_KEY` (alias)

In `production` (`APP_ENV=production` or `NODE_ENV=production`), the services boot normally and log a warning, and saving or reading a credential fails with:
`Encryption key not set: TENANT_SECRETS_KEY or ENCRYPTION_KEY is required in production (PLAN §4)` Generate one with `openssl rand -hex 32`, add it to web, platform and worker in Coolify, and redeploy. Set it BEFORE entering any credentials, and never change it afterwards without re-entering them (changing it makes stored credentials undecryptable).

## Operator tools (run from a container terminal in Coolify)
Bundled in the images and never run automatically. Open the app in Coolify, go to **Terminal**, and run:

**Bootstrap the first Platform Staff owner** (platform container). Uses an interactive hidden password prompt (min 10 characters), never printed or logged:
```
STAFF_EMAIL=owner@example.com STAFF_NAME="Platform Owner" node dist/create-staff.js
```
- The account can do nothing until it has set up an authenticator app: the first sign-in at `superadmin.bcom.si` shows a setup screen (secret + one-time backup codes), you confirm one code, and you are signed out. Every later sign-in is password + a code from the app (or a backup code, each usable once).
- If the email already belongs to an account (for example a store owner), that account's password is **not** changed; it simply becomes platform staff.
- **Lost phone / authenticator?** Run the same command again with `STAFF_RESET_MFA=1`: it removes the enrolment and all sessions so the person sets up a new authenticator. (This is why access to the platform container terminal must stay restricted.)

**Create the Modern Commerce theme draft** (platform container). Creates or refreshes a hidden draft only: it publishes nothing and changes no store. Then open Super Admin, Themes, review and publish it:
```
STAFF_EMAIL=owner@example.com node dist/seed-templates.js
```

**Create or reset a store owner login** (worker container). Uses a hidden password prompt; the password is never printed or logged:
```
OWNER_EMAIL=you@example.com OWNER_NAME="Your Name" STORE_SLUG=<store slug> node dist/create-owner.js
```
Running it again for the same email resets that person's password.

**Demo store** (platform container). Creates a separate store named "Demo Store" with sample products, customers and
orders in every state, so you can try every admin screen. It never touches your real store and never contacts Razorpay,
Shiprocket or email. Switch to it with the store selector at the top right of the admin.
```
OWNER_EMAIL=you@example.com node dist/demo.js seed
node dist/demo.js remove
```
`remove` deletes all demo rows and leaves the (archived, empty) shell; `seed` can be run again.

## First-time setup checklist
1. Set `BETTER_AUTH_URL` and `BETTER_AUTH_SECRET` on **bsec-web** (Runtime only), redeploy.
2. On **bsec-platform** set `BETTER_AUTH_SECRET` (a different random value), `PLATFORM_AUTH_URL=https://platform.bcom.si`, `SUPERADMIN_ORIGINS=https://superadmin.bcom.si`, `ADMIN_HOST=admin.bcom.si`, `PLATFORM_DOMAIN=bcom.si`; redeploy.
3. Create the **bsec-superadmin** application in Coolify (see above) with the domain `superadmin.bcom.si` and a DNS record for it.
4. Bootstrap the platform owner: run `create-staff` from the **platform** container terminal.
5. Open `https://superadmin.bcom.si`, sign in, and set up your authenticator app when asked; then sign in again with a code.
6. In Super Admin click **Create Store**: it provisions the first merchant store and shows a single-use owner invite link (nothing is e-mailed automatically). Give that link to the merchant so they set their own password. The store owner then finds **Settings → Support access** to approve or deny platform support requests.
7. **Configure Platform Transactional Email (Zoho ZeptoMail)**:
   - In Zoho ZeptoMail, add and verify your sending domain (e.g. `bcom.si`) by adding SPF, DKIM, and CNAME DNS verification records in Cloudflare DNS.
   - Create a Mail Agent in Zoho ZeptoMail and generate an SMTP Send Mail Token.
   - Open Super Admin -> **Email** (`https://superadmin.bcom.si/email`).
   - Configure SMTP Host (`smtp.zeptomail.in` for India DC), Port `587`, Secure: `STARTTLS`, From Address: `no-reply@bcom.si`, Username: `emailapikey`, and paste the Send Mail Token into SMTP Password.
   - Click "Save email settings". The password will be symmetrically encrypted with `TENANT_SECRETS_KEY` at rest.
   - Click "Send test email" to verify delivery before going live.
8. **Super Admin -> Integrations** (`https://superadmin.bcom.si/integrations`) is the one place for notification channels, storage and payment gateways. `/email` and `/storage` redirect there.
   - **SMS and WhatsApp (Zoho CPaaS): configured but not enrolled.** Nothing is sent until you create a Zoho CPaaS account, add credentials and enable the channel. Zoho's published API shape is `POST https://cpaas.zoho.com/v1.1/sms` and `/whatsapp` with the raw token in the `Authorization` header; response bodies and the WhatsApp language field are not documented there (marked unconfirmed in the code). India SMS also needs TRAI DLT registration (sender, templates); WhatsApp needs Meta-approved templates.
   - **Payment gateways (Razorpay, Stripe), test mode only.** Under **Payments**, enable a gateway for stores and, only when you are ready for real money, switch on **Allow live mode**. Each store then connects its own keys in Store Admin -> Settings -> Payments, runs **Test connection** and activates. Stripe: in the store's Stripe dashboard add a webhook endpoint `https://<store-domain>/api/webhooks/stripe?tenantId=<store-id>` (the exact URL is shown in the store's gateway drawer), subscribe to `checkout.session.completed`, `payment_intent.succeeded` (needed when the store saved a publishable key, ADR-048), `payment_intent.payment_failed` and `charge.refunded`, and paste the endpoint's `whsec_` signing secret into the store. Stripe API version is pinned in `packages/payments/src/providers/stripe.ts` (`STRIPE_API_VERSION`); confirm it against Stripe's changelog before going live. **PayPal (multi-market, ADR-040), sandbox only.** Enable PayPal under **Payments** (live mode stays closed). Each store connects its own REST app (Client ID, Secret, sandbox/live) in Store Admin -> Settings -> Payments and adds a webhook in its PayPal developer dashboard to `https://<store-domain>/api/webhooks/paypal?tenantId=<store-id>` (events `PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.CAPTURE.DENIED`/`DECLINED`), pasting the webhook ID into the store. Brand Sewa's own PayPal billing (global merchants) is set in Super Admin -> Billing integrations, with its webhook at `https://<web-host>/api/webhooks/platform-billing/paypal`. **Visitor country:** the market suggestion banner reads Cloudflare's `CF-IPCountry` header, which Cloudflare adds to proxied requests (Network -> IP Geolocation must be on; the app ignores the header unless `cf-ray` is also present). Without it, shoppers simply see the base market. **Online checkout is not switched on for live money**: shoppers still pay by Cash on Delivery until the owner approves live mode.
9. (Later) set `TENANT_SECRETS_KEY` on web, platform and worker before entering Razorpay/Shiprocket keys.

## Operating the platform (Super Admin)
- **Roles:** `platform_owner` (everything, including roles and emergency support), `platform_admin` (store lifecycle, plans, deletion, exports, staff invitations, support write-confirmation), `platform_support` (read everything, notes, support sessions they started). The last active owner can never be demoted or deactivated.
- **Support sessions:** always start read-only, 60 minutes (extendable once). Default consent is "owner approves in their store admin". The staff member gets a one-time link (`admin.<domain>/support#token=...`); only a hash of the token is stored. Write access needs a second confirmation by an admin. The store admin shows a fixed banner while a session is active and every request is counted and recorded.
- **Tenant deletion:** never immediate. The store goes offline at once, a grace period (default 7 days) runs, and it can be cancelled until the workflow starts. After that the platform service runs: export, stop billing, release domains, media clean-up, purge data, verify, mark deleted. A failed step is retried every minute and its error is shown on the store page. Invoices, the audit trail and the export are kept.
- **Suspend/archive changes reach the public storefront within about 60 seconds** (each web instance caches the host-to-store lookup for 60 s).
- **Exports** are gzipped JSON archives of all of a store's data with credentials removed. The download link is valid 15 minutes and needs an admin login.

## Wildcard store routing (Coolify / Traefik)

Every store lives at `<slug>.bcom.si`. Cloudflare DNS has one proxied wildcard record (`*.bcom.si` -> the server), but Coolify only writes Traefik routers for the domains typed into an application, so without help any store subdomain answers Traefik's `503 no available server`.

`bsec-web` therefore uses **manually managed container labels** (Application -> Container labels -> "Managed manually"). On top of the labels Coolify generates, these are appended (replace the id with the application's own, here `7wuzc3xhtzhxud3315pjutnd`):

```
traefik.http.routers.http-wild-<id>.entryPoints=http
traefik.http.routers.http-wild-<id>.middlewares=redirect-to-https
traefik.http.routers.http-wild-<id>.priority=1
traefik.http.routers.http-wild-<id>.rule=HostRegexp(`^[a-z0-9-]+\.bcom.si$`)
traefik.http.routers.http-wild-<id>.service=http-1-<id>
traefik.http.routers.https-wild-<id>.entryPoints=https
traefik.http.routers.https-wild-<id>.middlewares=gzip
traefik.http.routers.https-wild-<id>.priority=1
traefik.http.routers.https-wild-<id>.rule=HostRegexp(`^[a-z0-9-]+\.bcom.si$`)
traefik.http.routers.https-wild-<id>.service=https-1-<id>
traefik.http.routers.https-wild-<id>.tls=true
```

Notes:
- `priority=1` keeps the wildcard below the explicit routers, so `admin.`, `platform.`, `superadmin.` and `media.` keep going to their own applications.
- HTTPS for the wildcard is terminated by Cloudflare (proxied record); the origin serves the default certificate, so Cloudflare SSL mode must stay "Full".
- Because the labels are manual, **changing bsec-web's domains in Coolify does not update them**: edit the labels by hand.
- While the admin, platform or superadmin container has no healthy instance, the wildcard also catches its host and the web app answers for it ("Store Not Found" or "Opening Soon") instead of a 503.
- During a deploy Coolify removes the old container a few seconds after starting the new one, and Traefik sends nothing to a container until Docker reports it healthy. The app images therefore probe every second while starting (`--start-interval=1s`, needs Docker Engine 25 or later). Keep that flag when changing a `HEALTHCHECK`.
- `media.bcom.si` is the public address of the R2 images bucket, so `media` can never be a store slug.
- `CHANGELOG_HOST` (web, optional; default `changelog.<PLATFORM_DOMAIN>`): the public changelog's own host (ADR-076). It works at `/changelog` on the platform's site without any setup; `CHANGELOG_URL` (web, optional) overrides the link the dashboard opens. To give it its own host: (1) add a DNS record for the host in Cloudflare pointing at the same target as the storefront, (2) add the host as a domain of the web application in Coolify so TLS is issued, (3) set `CHANGELOG_HOST` on web, (4) redeploy, then check that `/` shows the changelog and answers with `X-Robots-Tag: noindex`.
- The platform's own site (`bcom.si`, `www.bcom.si`, or `MARKETING_HOST`) is served by the same application but is recognised by the layout and middleware (`apps/web/src/server/hosts.ts`) and never gets the store gate, header or footer.

## Custom domains (Cloudflare for SaaS)

Merchants connect `shop.theirbrand.com` (or a bare domain) in Admin -> Settings -> Domains. The free Cloudflare plan is enough: 100 custom hostnames are included, then USD 0.10 each per month. Enterprise-only features (wildcard hostnames, apex proxying/BYOIP, custom certificates) are not used.

One-time setup (owner, in the Cloudflare dashboard for the `bcom.si` zone):
1. DNS: a **proxied** CNAME `stores` pointing at the same origin as the `*` wildcard record.
2. SSL/TLS -> Custom Hostnames: set **Fallback Origin** to `stores.bcom.si` and wait for Active. Do not add hostnames by hand there; the app creates them through the API (a hand-made one blocks the same name in the app).
3. My Profile -> API Tokens -> custom token, permission **Zone -> SSL and Certificates -> Edit**, resource **Specific zone: bcom.si**. Copy the Zone ID from the zone overview.
- SSL/TLS -> Edge Certificates: **Always Use HTTPS** on (set 2026-12-12). The edge answers `http` with a 301 for every `bcom.si` host and merchant custom domain; without it the origin answers 302.
4. In Coolify set `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ZONE_ID` on web, platform and worker, then redeploy. Never paste them in chat or commit them.

What the merchant does: create `CNAME www -> stores.bcom.si` at their DNS host (recommended), or for a bare domain the A records shown on the Domains page (read live from `stores.bcom.si`), then wait. A domain only becomes Active when its real DNS points at us and `https://<domain>/.well-known/bsec-domain` answers with its own id (the worker makes that request, so deploy the web app first; active domains get 3 daily failures before they show "Needs attention"). Cloudflare "active" alone is not enough. The worker's `domains.sweep` checks every 5 minutes; "Check status" does the same on demand. A domain saved before the credentials existed is registered with Cloudflare on its next check, so nobody has to re-add it.

**Traefik must also route custom hostnames.** Cloudflare for SaaS forwards the request with the merchant's own `Host` header, and the wildcard above only matches `*.bcom.si`, so Traefik would answer `503 no available server`. Add a catch-all below the wildcard to `bsec-web`'s manual labels, and change the two wildcard routers' `priority` from `1` to `2`:

```
traefik.http.routers.http-custom-<id>.entryPoints=http
traefik.http.routers.http-custom-<id>.middlewares=redirect-to-https
traefik.http.routers.http-custom-<id>.priority=1
traefik.http.routers.http-custom-<id>.rule=HostRegexp(`^.+$`)
traefik.http.routers.http-custom-<id>.service=http-1-<id>
traefik.http.routers.https-custom-<id>.entryPoints=https
traefik.http.routers.https-custom-<id>.middlewares=gzip
traefik.http.routers.https-custom-<id>.priority=1
traefik.http.routers.https-custom-<id>.rule=HostRegexp(`^.+$`)
traefik.http.routers.https-custom-<id>.service=https-1-<id>
traefik.http.routers.https-custom-<id>.tls=true
```

Unknown hosts then reach the web app, which already answers a host it cannot resolve with its own not-found page (it never serves another store). Cloudflare SSL mode must stay "Full". Test with one real subdomain before telling merchants.
