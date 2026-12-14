/**
 * Production readiness checklist shown on /admin/system (and mirrored in
 * docs/PRODUCTION_READINESS.md). Items with `check` take their status from the live
 * health check of that id (src/server/system/health.ts); the others are ticked by hand
 * and saved in SiteConfig "system.readinessChecklist".
 * Plain data — safe to import on client and server.
 */
export type ChecklistCategory =
  | 'Security' | 'Performance' | 'SEO' | 'Backups' | 'Monitoring' | 'Legal & privacy'
  | 'Email deliverability' | 'Domain & SSL' | 'Data retention' | 'Error tracking' | 'Deployment';

export interface ChecklistItem {
  id: string;
  category: ChecklistCategory;
  label: string;
  detail: string;
  /** Health check id whose status this item mirrors (automated item). */
  check?: string;
}

export const CHECKLIST_CATEGORIES: ChecklistCategory[] = [
  'Security', 'Deployment', 'Performance', 'Backups', 'Monitoring', 'Error tracking',
  'Email deliverability', 'Domain & SSL', 'SEO', 'Legal & privacy', 'Data retention',
];

export const READINESS_CHECKLIST: ChecklistItem[] = [
  // Security
  { id: 'sec-jwt', category: 'Security', check: 'jwt', label: 'Strong, unique JWT secrets', detail: 'JWT_SECRET and JWT_REFRESH_SECRET are different random strings of at least 32 characters (openssl rand -hex 32).' },
  { id: 'sec-credentials-secret', category: 'Security', check: 'credentialsSecret', label: 'CREDENTIALS_SECRET set', detail: 'Stored SMTP/AI/interview credentials are encrypted with their own key, so rotating JWT secrets never breaks them.' },
  { id: 'sec-default-password', category: 'Security', check: 'defaultPassword', label: 'Default admin password changed', detail: 'No Super Admin or Admin still signs in with the seed password (Admin@123 / SEED_ADMIN_PASSWORD).' },
  { id: 'sec-demo-accounts', category: 'Security', check: 'demoAccounts', label: 'Demo accounts removed', detail: 'Seed with SEED_DEMO_DATA=false and disable or delete any *@demo.alkhadim.ae logins and demo candidates/companies.' },
  { id: 'sec-super-admins', category: 'Security', check: 'superAdmins', label: '2–3 named Super Admins', detail: 'At least two people can administer the system (no lock-out), but few enough to keep the blast radius small. No shared logins.' },
  { id: 'sec-otp-bypass', category: 'Security', check: 'otpBypass', label: 'OTP bypass and test switches off', detail: 'OTP_DEV_BYPASS and DISABLE_RATE_LIMIT are not set on the production server.' },
  { id: 'sec-roles', category: 'Security', label: 'Roles & permissions reviewed', detail: 'Every staff user has the least access they need (Team → Roles & permissions). Disable leavers on their last day.' },
  { id: 'sec-headers', category: 'Security', label: 'Security headers at the proxy', detail: 'HSTS, X-Content-Type-Options, Referrer-Policy and X-Frame-Options/CSP frame-ancestors are sent (check with securityheaders.com).' },
  { id: 'sec-network', category: 'Security', label: 'Database and server locked down', detail: 'Postgres is not reachable from the internet, SSH uses keys only, OS security updates are automatic, firewall only opens 80/443.' },
  { id: 'sec-deps', category: 'Security', label: 'Dependencies audited', detail: 'npm audit --omit=dev shows no high/critical issues; a monthly update routine is in place.' },
  // Deployment
  { id: 'dep-node-env', category: 'Deployment', check: 'nodeEnv', label: 'Running a production build', detail: 'NODE_ENV=production, started from `next build` output (node .next/standalone/server.js or npm start), never `next dev`.' },
  { id: 'dep-migrations', category: 'Deployment', check: 'migrations', label: 'All migrations applied', detail: 'Run `npx prisma migrate deploy` on every release before starting the new version.' },
  { id: 'dep-audit-schema', category: 'Deployment', check: 'auditSchema', label: 'Audit log schema up to date', detail: 'Migration 20261209110000_audit_logs is applied so the full audit trail is stored.' },
  { id: 'dep-storage', category: 'Deployment', check: 'storage', label: 'File storage persistent', detail: 'Cloudflare R2 configured, or the uploads/ folder is on a persistent, backed-up volume (not inside a disposable container).' },
  { id: 'dep-scheduler', category: 'Deployment', check: 'scheduler', label: 'Background scheduler running', detail: 'Exactly one long-running Node process runs the email scheduler and sweeps (serverless platforms need an external cron calling /api/emails/run-scheduler).' },
  { id: 'dep-process-manager', category: 'Deployment', label: 'Process manager / restart policy', detail: 'systemd, PM2 or Docker restart=always keeps the app up after crashes and reboots.' },
  // Performance
  { id: 'perf-db', category: 'Performance', check: 'database', label: 'Database responds quickly', detail: 'Round-trip under 100 ms. Keep the database in the same region as the app.' },
  { id: 'perf-resources', category: 'Performance', check: 'memory', label: 'Enough memory headroom', detail: 'At least 1 GB RAM free for the Node process; raise the instance size if this warns often.' },
  { id: 'perf-pool', category: 'Performance', label: 'Connection pool sized', detail: 'DATABASE_POOL_MAX × number of app instances stays below the Postgres max_connections (leave room for migrations and backups).' },
  { id: 'perf-cdn', category: 'Performance', label: 'Static assets cached', detail: '/_next/static is served with long cache headers (proxy or CDN); images are compressed.' },
  { id: 'perf-load', category: 'Performance', label: 'Smoke/load tested', detail: 'Key flows (login, invoices, candidate search, emails) tested with realistic data volume before go-live.' },
  // Backups
  { id: 'bak-db', category: 'Backups', label: 'Automated daily database backups', detail: 'pg_dump (or managed provider snapshots) at least daily, kept 30+ days, stored off the server.' },
  { id: 'bak-files', category: 'Backups', label: 'Uploaded files backed up', detail: 'R2 bucket versioning/replication, or the uploads/ volume included in backups.' },
  { id: 'bak-restore', category: 'Backups', label: 'Restore tested', detail: 'A backup was restored into a scratch database and the app started against it. Repeat quarterly.' },
  { id: 'bak-secrets', category: 'Backups', label: 'Secrets stored safely', detail: 'The production .env (JWT, CREDENTIALS_SECRET, DB, R2) is kept in a password manager; losing CREDENTIALS_SECRET makes stored credentials unreadable.' },
  // Monitoring
  { id: 'mon-uptime', category: 'Monitoring', label: 'Uptime monitor on /api/health', detail: 'An external monitor (UptimeRobot, Better Stack…) checks /api/health every minute and alerts by email/SMS.' },
  { id: 'mon-audit', category: 'Monitoring', check: 'auditLogging', label: 'Audit logging working', detail: 'Entries are being written (Super Admin → Audit logs).' },
  { id: 'mon-errors', category: 'Monitoring', check: 'errors5xx', label: 'No unexplained server errors', detail: 'Server errors (5xx) in the last 24 hours are investigated. Filter Audit logs by severity “critical”.' },
  { id: 'mon-disk', category: 'Monitoring', check: 'disk', label: 'Disk space', detail: 'At least 15% free on the app server; alerts before it fills up.' },
  { id: 'mon-logs', category: 'Monitoring', label: 'Log rotation', detail: 'stdout/stderr logs are rotated (journald, Docker log-opts max-size, or pm2-logrotate).' },
  // Error tracking
  { id: 'err-tracking', category: 'Error tracking', check: 'errorTracking', label: 'Error tracking service', detail: 'Sentry (or similar) captures server and browser exceptions; SENTRY_DSN is set.' },
  { id: 'err-alerts', category: 'Error tracking', label: 'Alerts routed to a person', detail: 'Error, uptime and backup-failure alerts reach someone who will act on them.' },
  // Email deliverability
  { id: 'mail-smtp', category: 'Email deliverability', check: 'smtp', label: 'SMTP configured', detail: 'Settings → Email has a working server (use Send Test). Without it, emails are only logged.' },
  { id: 'mail-spf', category: 'Email deliverability', check: 'spf', label: 'SPF record', detail: 'TXT record v=spf1 on the sending domain includes your mail provider.' },
  { id: 'mail-dkim', category: 'Email deliverability', label: 'DKIM signing', detail: 'DKIM is enabled at your mail provider and its selector record is published in DNS.' },
  { id: 'mail-dmarc', category: 'Email deliverability', check: 'dmarc', label: 'DMARC record', detail: 'TXT record on _dmarc.<domain> (start with p=none; rua=mailto:…, then move to quarantine).' },
  { id: 'mail-bounces', category: 'Email deliverability', label: 'Bounces and unsubscribes handled', detail: 'Marketing emails carry the unsubscribe link; review Emails → Unsubscribes and failed sends regularly.' },
  // Domain & SSL
  { id: 'dns-https', category: 'Domain & SSL', check: 'appUrl', label: 'HTTPS app URL', detail: 'WEB_URL / NEXT_PUBLIC_SITE_URL use https:// and the real domain (used in emails and links).' },
  { id: 'dns-cert', category: 'Domain & SSL', label: 'Certificate auto-renews', detail: "Let's Encrypt/Caddy/Cloudflare renews automatically; expiry is monitored." },
  { id: 'dns-redirects', category: 'Domain & SSL', label: 'HTTP → HTTPS and www redirects', detail: 'Plain HTTP and the non-canonical host redirect (301) to the canonical https:// address.' },
  // SEO
  { id: 'seo-urls', category: 'SEO', check: 'appUrl', label: 'Canonical site URL set', detail: 'NEXT_PUBLIC_SITE_URL is the public https domain so canonical links, sitemap and social cards are correct.' },
  { id: 'seo-sitemap', category: 'SEO', label: 'Sitemap and robots.txt', detail: '/sitemap.xml and /robots.txt load; admin, portal and API paths are disallowed.' },
  { id: 'seo-meta', category: 'SEO', label: 'Titles, descriptions and social images', detail: 'Every public page has a unique title/description; OG image renders when the link is shared.' },
  { id: 'seo-console', category: 'SEO', label: 'Search Console verified', detail: 'Google Search Console (and Bing) verified; sitemap submitted.' },
  // Legal & privacy
  { id: 'legal-policies', category: 'Legal & privacy', label: 'Privacy policy and terms published', detail: 'Linked in the footer and on sign-up forms (candidate, company and employee portals).' },
  { id: 'legal-consent', category: 'Legal & privacy', label: 'Consent for candidate data', detail: 'Candidates agree to storage and sharing of their CV with employers (UAE PDPL / GDPR where applicable).' },
  { id: 'legal-cookies', category: 'Legal & privacy', label: 'Cookie / analytics notice', detail: 'Visitors are told about analytics cookies; consent collected where required.' },
  { id: 'legal-requests', category: 'Legal & privacy', label: 'Data access & deletion process', detail: 'A documented way to export or delete a person’s data on request, and who handles it.' },
  // Data retention
  { id: 'ret-audit', category: 'Data retention', check: 'auditRetention', label: 'Audit log retention set', detail: 'Audit entries are kept for the agreed period (default 365 days) and cleaned automatically.' },
  { id: 'ret-policy', category: 'Data retention', label: 'Retention policy agreed', detail: 'How long candidates, rejected applications, payroll and invoices are kept (UAE: financial records 5+ years).' },
  { id: 'ret-ai', category: 'Data retention', check: 'ai', label: 'AI provider configured deliberately', detail: 'AI key and model set by the Super Admin; staff know which data is sent to the AI provider.' },
];
