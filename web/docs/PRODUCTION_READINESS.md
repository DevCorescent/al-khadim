# Production readiness — Al Khadim web

This guide covers deploying and running the Al Khadim platform (Next.js 14 App Router, in-app API, Prisma 7 + PostgreSQL) in production, plus the full go-live checklist.

The live version of the checklist is in the admin panel: **System → Health & readiness** (`/admin/system`, Super Admin only). There, automated items show their live status and manual items can be ticked off. The complete activity trail is at **System → Audit logs** (`/admin/audit-logs`).


## 0. Go-live runbook (in order)

1. **Server env**: copy `.env.production.example` to `.env.production` on the server and fill it in. Generate every secret with `openssl rand -hex 32`. Do **not** set `MAIL_DRY_RUN`.
2. **Build** with the public URL baked in:
   - without Docker: `NEXT_PUBLIC_SITE_URL=https://alkhadim.ae npm run build`;
   - with Docker: `docker build --build-arg NEXT_PUBLIC_SITE_URL=https://alkhadim.ae -t alkhadim-web .`
3. **Migrate** with `npx prisma migrate deploy`, or with Docker: `docker build --target migrator -t alkhadim-migrate . && docker run --rm --env-file .env.production alkhadim-migrate`.
4. **First install only**: `SEED_ADMIN_PASSWORD='<strong password>' npm run db:seed`. In production the seed refuses to run with the default password.
5. **Remove demo data** if the database was copied from staging: `npm run db:seed:demo:clean -- --dry-run`, then `npm run db:seed:demo:clean`.
6. **Admin password**: if the admin account still uses the seeded default, run `npm run admin:set-password -- --email admin@alkhadim.ae`. In production, logins with the default password are refused.
7. **Start** with `npm start` (or the Docker image) behind nginx or Cloudflare with HTTPS. Set `TRUST_PROXY=true` only when the app is reachable **only** through that proxy (see §3).
8. **In the admin panel**:
   - Settings → General: currency (**AED**), business phone and address.
   - Settings → SEO: GA4 ID, Search Console code, default OG image.
   - Settings → Email: SMTP. Then send one test email.
9. **Admin → System → Health & readiness**: clear every fail and warning, then tick the manual checklist.
10. Submit `https://<domain>/sitemap.xml` in Google Search Console. Set up a daily database backup.

---

## 1. Environment variables

Set these in the server environment (systemd `EnvironmentFile`, Docker `--env-file`, or your host's secret store). Never commit `.env`. `src/server/env.ts` validates the required ones at startup and refuses to boot when they are missing or unsafe.

### Required

| Variable | Description |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string, `postgresql://user:pass@host:5432/db?sslmode=require`. Use a dedicated app user, not `postgres`. |
| `JWT_SECRET` | Signs access tokens. 32+ random characters (`openssl rand -hex 32`). Changing it signs everyone out. |
| `JWT_REFRESH_SECRET` | Signs refresh tokens. Must be different from `JWT_SECRET`. 32+ random characters. |
| `CREDENTIALS_SECRET` | Encrypts stored SMTP/AI/interview credentials (AES-256-GCM). 32+ random characters. Set it **once**, before credentials are saved, and never change it. If it is lost, stored credentials can't be read. |
| `WEB_URL` | Public base URL used in emails (invites, share links, unsubscribe), e.g. `https://alkhadim.ae`. |
| `NEXT_PUBLIC_SITE_URL` | Canonical public URL used for SEO (canonical links, sitemap, social cards). Same value as `WEB_URL`. It is baked in at build time. |
| `NODE_ENV` | `production`. |
| `ANALYTICS_SALT` | Salts the anonymous visitor hash in website analytics. 32+ random characters. Falls back to `JWT_SECRET`. |

### Storage (recommended: Cloudflare R2)

| Variable | Description |
|---|---|
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` (or `R2_BUCKET_NAME`) | When **all four** are set, uploads go to R2. Otherwise they are written to `uploads/` next to the app, which then **must** be on a persistent, backed-up volume. To copy existing local files over: `node scripts/migrate-uploads-to-r2.mjs`. |

### Images (`next/image` remote hosts)

| Variable | Description |
|---|---|
| `NEXT_PUBLIC_IMAGE_HOSTS` | Optional. Comma-separated hostnames that `next/image` may load and optimise, e.g. `cdn.alkhadim.ae,pub-xxxx.r2.dev` (wildcards such as `*.r2.dev` are allowed). `images.unsplash.com` (stock photos on /services and the homepage defaults) is always allowed. `R2_PUBLIC_HOST` / `R2_PUBLIC_URL`, if you set one for a public R2 bucket or CDN, is added automatically. Uploaded files don't need an entry: they are served from this app's own `/api` routes. **Read at build time** (`next.config.js`), so set it before `npm run build` / `docker build`. In production only the listed hosts are allowed. In development with none set, any `https` host is allowed so local content keeps working. |

### Email

| Variable | Description |
|---|---|
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Fallback SMTP server. Normally configured in **Settings → Email** (stored encrypted in the database), which takes precedence. |
| `SMTP_RESTRICT_FROM` | `false` lets module identities send from addresses other than the SMTP login (only if your provider allows it). |
| `MAIL_DOMAIN` | Domain for module sender addresses (default `alkhadim.ae`). The SPF/DMARC health checks look at this domain. |
| `EMAIL_POLL_MS`, `EMAIL_BATCH`, `EMAIL_CONCURRENCY`, `EMAIL_TICK_BUDGET_MS` | Scheduler tuning (defaults: 60 s, 100, 5, 45 s). |
| `CAMPAIGN_MAX_RECIPIENTS` | Safety cap per campaign. |

### AI (optional)

| Variable | Description |
|---|---|
| `AI_PROVIDER`, `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL` | Fallbacks. Normally set in **Settings → AI Assistant**. |
| `CV_AI_PARSING`, `CV_AI_MODEL`, `CV_AI_FALLBACK_MODEL`, `CV_AI_TIMEOUT_MS` | AI CV parsing. |
| `OPENAI_PUBLIC_ENABLED` | Public website chat widget. |

### Database pool and audit (optional)

| Variable | Description |
|---|---|
| `DATABASE_POOL_MAX` | Max connections per Node process (default 10). Keep `instances × DATABASE_POOL_MAX` below Postgres `max_connections`, with headroom. |
| `DATABASE_POOL_IDLE_MS`, `DATABASE_CONNECT_TIMEOUT_MS` | Pool timeouts. |
| `AUDIT_LOG=off` | Disables audit logging entirely (not recommended). |
| `AUDIT_DIFFS=off` | Keeps request-level audit entries but skips field-level before/after capture. |

### Proxy and client IPs

| Variable | Description |
|---|---|
| `TRUST_PROXY` | Set to `true` when the app runs behind your own reverse proxy / load balancer that appends the client address to `X-Forwarded-For` (nginx `$proxy_add_x_forwarded_for`, Cloudflare, an ALB). Unset (default): `X-Forwarded-For` is ignored and the client IP comes from `X-Real-IP`, so set `proxy_set_header X-Real-IP $remote_addr;` in nginx. With neither, every request shares one rate-limit bucket. |
| `TRUST_PROXY_HOPS` | With `TRUST_PROXY`: how many trusted proxies append to `X-Forwarded-For` (default `1`). The client IP is taken that many entries from the **right**, so a client-supplied `X-Forwarded-For` value can't choose its own rate-limit bucket. Example: Cloudflare → nginx → app = `2`. |

The client IP is used for rate limits, the audit log and the session list (`refresh_tokens.ip`).

### Monitoring (recommended)

| Variable | Description |
|---|---|
| `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN` | Error tracking. The health page warns when none is configured. |

### Never set in production

`OTP_DEV_BYPASS`, `DISABLE_RATE_LIMIT` (both are ignored when `NODE_ENV=production`, but remove them anyway), `SEED_DEMO_DATA=true`.

### Seed-only

`SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_DEMO_DATA=false`, `SEED_REFERENCE_DATA`, `CV_ID_PREFIX`.

---

## 2. Build and release

```bash
# 1. Install exactly what the lockfile says
npm ci

# 2. Apply database migrations (before starting the new version)
npx prisma migrate deploy

# 3. First install only: seed reference data and the first Super Admin
SEED_DEMO_DATA=false SEED_ADMIN_EMAIL=you@company.ae SEED_ADMIN_PASSWORD='<strong temp password>' npm run db:seed

# 4. Build (runs prisma generate + next build, output: 'standalone')
npm run build

# 5. Start
node .next/standalone/server.js      # PORT=3000 HOSTNAME=0.0.0.0 by default
```

### Standalone output

`next.config.js` sets `output: 'standalone'`. The self-contained server is in `.next/standalone/`. Copy these next to it:

```bash
cp -r .next/static .next/standalone/.next/static
cp -r public       .next/standalone/public
```

The standalone folder does **not** contain `prisma/migrations` or the Prisma CLI. Run `prisma migrate deploy` from the full checkout or build image, or a CI step, not from the runtime container. The provided `Dockerfile` builds a standalone image. Run migrations in a separate one-off job with the builder image:

```bash
docker build -t alkhadim-web .
docker build --target builder -t alkhadim-web-builder .     # stage that still has the Prisma CLI + migrations
docker run --rm --env-file .env.production alkhadim-web-builder npx prisma migrate deploy   # or from CI
docker run -d --restart=always --env-file .env.production -p 3000:3000 \
  -v /srv/alkhadim/uploads:/app/uploads alkhadim-web
```

Mount `uploads/` as a volume unless R2 is configured.

### Release routine

1. Back up the database (section 4).
2. `npx prisma migrate deploy`.
3. Build and start the new version, then stop the old one (or do a rolling restart behind the proxy).
4. Open `/admin/system`: everything should be green or have a known warning.
5. Watch **Audit logs** filtered by severity *critical* for 15 minutes.

### Process manager

Use one of these so the app restarts on crash and on reboot:

- **systemd**: `Restart=always`, `EnvironmentFile=/etc/alkhadim.env`, `WorkingDirectory=/srv/alkhadim/.next/standalone`, `ExecStart=/usr/bin/node server.js`.
- **PM2**: `pm2 start .next/standalone/server.js --name alkhadim && pm2 save && pm2 startup`.
- **Docker**: `--restart=always`.

---

## 3. Reverse proxy and HTTPS

Put Nginx, Caddy or Cloudflare in front of Node. Node should only listen on localhost or a private network.

**Caddy** (automatic Let's Encrypt):

```
alkhadim.ae, www.alkhadim.ae {
  @www host www.alkhadim.ae
  redir @www https://alkhadim.ae{uri} permanent
  encode zstd gzip
  header {
    Strict-Transport-Security "max-age=31536000; includeSubDomains"
    X-Content-Type-Options nosniff
    Referrer-Policy strict-origin-when-cross-origin
    X-Frame-Options SAMEORIGIN
  }
  reverse_proxy 127.0.0.1:3000
}
```

**Nginx** essentials: `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; proxy_set_header X-Real-IP $remote_addr; proxy_set_header Host $host; proxy_set_header X-Forwarded-Proto $scheme;`, `client_max_body_size 15m;` (uploads are capped at 10 MB), `proxy_read_timeout 120s;` (AI chat streams), long cache headers for `/_next/static/`, HTTP→HTTPS 301, and certbot auto-renewal.

The app takes client IPs from `X-Real-IP`, or from `X-Forwarded-For` only when `TRUST_PROXY` is set (rightmost `TRUST_PROXY_HOPS` entry — see §1 "Proxy and client IPs"), for rate limiting, sessions and audit logs. The proxy must set `X-Real-IP` itself (overwriting any client value), and the app port must not be reachable except through the proxy.

**Rate limits** (per client IP, per process, in memory): staff login 10 / 15 min; portal login/reset 20 / 15 min; OTP send and password-reset code requests 8 / 15 min; public enquiry/contact 10 / 15 min; candidate CV registration and company registration 10 / hour; public CV parsing 20 / 15 min; page-builder forms 8 / 10 min; public AI chat per AI settings (default 30 / hour); analytics beacon 90 / min (excess silently dropped with 204, since browsers ignore beacon responses). Over the limit the API answers `429 { error, retryAfter }`.

---

## 4. Backups and restore

**Database** (daily at minimum, kept 30+ days, stored off-server):

```bash
pg_dump --format=custom --no-owner "$DATABASE_URL" > /backups/alkhadim-$(date +%F).dump
# encrypt + ship off-site, e.g. rclone / aws s3 cp / restic
find /backups -name 'alkhadim-*.dump' -mtime +30 -delete
```

Managed Postgres (Neon, RDS, Supabase…): enable point-in-time recovery as well.

**Restore test** (quarterly):

```bash
createdb alkhadim_restore_test
pg_restore --no-owner --dbname=alkhadim_restore_test /backups/alkhadim-YYYY-MM-DD.dump
DATABASE_URL=postgresql://…/alkhadim_restore_test node .next/standalone/server.js   # sign in, spot-check
```

**Files**: enable R2 bucket versioning or replication, or include the `uploads/` volume in backups.

**Secrets**: keep the production `.env` (especially `CREDENTIALS_SECRET`, the JWT secrets and the database credentials) in a password manager.

---

## 5. Monitoring and logs

- **Uptime**: point an external monitor at `GET /api/health` (returns `{status:"ok"}`) every 1–5 minutes, with alerts to a person.
- **Health page**: `/admin/system` re-runs its checks every minute (database latency, migrations, SMTP, storage, scheduler, secrets, default passwords, Super Admins, audit logging, 5xx in the last 24 h, memory, disk).
- **Audit logs**: `/admin/audit-logs`. Filter by *Failed* or *Critical*. Every 5xx is logged as critical.
- **Error tracking**: add Sentry (`@sentry/nextjs`) and set `SENTRY_DSN`.
- **Log rotation**: the app logs to stdout/stderr.
  - systemd/journald: set `SystemMaxUse=1G` in `journald.conf`.
  - Docker: `--log-opt max-size=50m --log-opt max-file=5`.
  - PM2: `pm2 install pm2-logrotate`.

## 6. Background jobs (scheduler)

`src/instrumentation.ts` starts these in-process when the Node server boots:

- the **email scheduler**: sends queued emails every `EMAIL_POLL_MS`;
- the **business sweeps**: overdue invoices, recurring invoices, reminders, leave accrual and timed automations, at most every 5 minutes;
- **audit maintenance**: retention cleanup every 6 hours, plus a periodic flush.

The timers live in the Node process, so:

- Run the app as a long-lived Node server (not serverless) **or** call `POST /api/emails/run-scheduler` from an external cron every minute (as a Super Admin/service account).
- With several instances, every instance runs the scheduler. Sends are claimed atomically, so nothing is sent twice, but sweeps do duplicate work. For large deployments, consider one dedicated worker instance.

Background jobs appear in the audit log as the **system** actor (“Email scheduler processed 12 queued emails”, “Email automation …”).

## 7. Scaling notes

- The app is stateless apart from in-memory caches and rate limits. Behind a load balancer, rate limits and the staff cache are per instance. Use sticky sessions or accept that limits are per instance.
- Connections: `instances × DATABASE_POOL_MAX` must stay below the Postgres `max_connections`. Use PgBouncer (transaction mode) for many instances.
- Store uploads in R2 before running more than one instance. A local `uploads/` folder isn't shared between instances.
- Login sessions live in `refresh_tokens` (one row per signed-in device, SHA-256 of the token only, max 10 active per account; rotated on every refresh). Expired rows and rows revoked more than 30 days ago are deleted by the 6-hourly maintenance job.
- The audit log grows with traffic, roughly one row per mutation. Retention (default 365 days) keeps it bounded, and it is indexed by time, user, module, action and record.

## 8. Audit logging (what's recorded)

- Every POST/PUT/PATCH/DELETE API call, **including failed ones** (4xx/5xx). Each entry records the actor, a human-readable summary, module, action, request path, status, duration, IP, user agent and a redacted copy of the submitted data.
- Field-level before/after for every database create, update, delete, upsert and bulk operation made during that request (Prisma extension).
- Sign-ins (success, failure, rate-limited) on all four portals, sign-outs, refresh-token failures, password changes and resets, OTP send/verify, registrations and invite acceptances.
- Permission denials (403), server errors on GET requests, and file exports and downloads.
- AI assistant actions: each confirmed action runs the real controller in-process and is logged with source *ai*.
- The email scheduler, sweeps, automations and retention cleanup, as the system actor.

**Redacted everywhere**: any key matching password/passwd/passphrase/pass, secret, token, apiKey, otp, credential, authorization, cookie, privateKey, signature, hash, salt, encrypted/cipher, `code`, and any `…Enc` column.

**Size caps**: strings are cut at 500 characters, arrays at 25 items, objects at 60 keys, nesting at 5 levels, and each JSON column at 32 KB.

**Not diffed** (noise): the audit table itself, OTP codes, scheduled emails, chat messages and conversations, share-view events, automation runs, and edit-history tables.

---

## 9. Production readiness checklist

Items marked (auto) are checked live on `/admin/system`.

### Security
- [ ] (auto) Strong, unique JWT secrets (32+ chars, different values)
- [ ] (auto) `CREDENTIALS_SECRET` set (32+ chars) and backed up
- [ ] (auto) No admin still uses the seed password (`Admin@123` / `SEED_ADMIN_PASSWORD`)
- [ ] (auto) Demo accounts removed (`SEED_DEMO_DATA=false`; no active `@demo.alkhadim.ae` logins)
- [ ] (auto) 2–3 named Super Admins, no shared logins
- [ ] (auto) `OTP_DEV_BYPASS` / `DISABLE_RATE_LIMIT` not set
- [ ] Roles & permissions reviewed for least privilege; leavers disabled on their last day
- [ ] Security headers at the proxy (HSTS, nosniff, Referrer-Policy, frame options)
- [ ] Postgres not internet-facing; SSH keys only; automatic OS updates; firewall opens only 80/443
- [ ] `npm audit --omit=dev` clean of high/critical issues; monthly update routine

### Deployment
- [ ] (auto) `NODE_ENV=production`, running the standalone build (never `next dev`)
- [ ] (auto) All migrations applied (`npx prisma migrate deploy`), including `20261209110000_audit_logs`
- [ ] (auto) File storage persistent (R2, or a backed-up `uploads/` volume)
- [ ] (auto) Background scheduler running in exactly one long-lived process (or an external cron)
- [ ] Process manager with restart on crash and on boot

### Performance
- [ ] (auto) Database round-trip under 100 ms (same region)
- [ ] (auto) Memory headroom (1 GB+ free)
- [ ] Connection pool sized: `instances × DATABASE_POOL_MAX` < `max_connections`
- [ ] `/_next/static` cached long-term at the proxy or CDN; images compressed
- [ ] Key flows smoke/load-tested with realistic data

### Backups
- [ ] Automated daily database backups, kept 30+ days, off-server
- [ ] Uploaded files backed up (R2 versioning or volume backups)
- [ ] Restore tested (quarterly)
- [ ] Production secrets stored in a password manager

### Monitoring
- [ ] External uptime monitor on `/api/health` with alerts
- [ ] (auto) Audit logging working
- [ ] (auto) No unexplained 5xx errors in the last 24 h
- [ ] (auto) Disk space: 15%+ free
- [ ] Log rotation configured

### Error tracking
- [ ] (auto) Sentry (or similar) configured, `SENTRY_DSN` set
- [ ] Error, uptime and backup alerts reach a person who will act on them

### Email deliverability
- [ ] (auto) SMTP configured and verified (Settings → Email → Send Test; or Verify SMTP on `/admin/system`)
- [ ] (auto) SPF record on the sending domain
- [ ] DKIM enabled at the provider and published in DNS
- [ ] (auto) DMARC record (`_dmarc.<domain>`; start `p=none`, move to `quarantine`)
- [ ] Bounces, failed sends and unsubscribes reviewed regularly

### Domain & SSL
- [ ] (auto) `WEB_URL` / `NEXT_PUBLIC_SITE_URL` use `https://` and the real domain
- [ ] Certificate auto-renews; expiry monitored
- [ ] HTTP → HTTPS and www/non-www → canonical 301 redirects

### SEO
- [ ] (auto) Canonical site URL set
- [ ] `/sitemap.xml` and `/robots.txt` load; admin, portal and API paths disallowed
- [ ] Unique titles and descriptions; OG images render
- [ ] Google Search Console (and Bing) verified; sitemap submitted

### Legal & privacy
- [ ] Privacy policy and terms published and linked in the footer and sign-up forms
- [ ] Candidate consent for storing and sharing CVs (UAE PDPL / GDPR where applicable)
- [ ] Cookie/analytics notice
- [ ] Documented process for data access and deletion requests

### Data retention
- [ ] (auto) Audit log retention set (default 365 days, cleaned every 6 h)
- [ ] Retention policy agreed for candidates, applications, payroll and invoices (UAE financial records: 5+ years)
- [ ] (auto) AI provider configured deliberately; staff know what data goes to the AI provider
