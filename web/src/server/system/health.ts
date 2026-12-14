/**
 * Live health / production-readiness checks for /admin/system (SUPER_ADMIN only).
 * Read-only: nothing here changes data or sends email (SMTP "verify" only opens a
 * connection and authenticates when explicitly requested).
 */
import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import dns from 'node:dns/promises';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { r2Enabled } from '../storage';
import { loadSmtpSettings, getTransport, ENV_DOMAIN } from '../utils/mailer';
import { auditStats } from '../audit/logger';
import { auditMaintenanceRunning, getAuditSettings, lastAuditCleanup } from '../audit/maintenance';

export type CheckStatus = 'pass' | 'warn' | 'fail' | 'info';
export interface HealthCheck {
  id: string;
  group: string;
  label: string;
  status: CheckStatus;
  detail: string;
  hint?: string;
  ms?: number;
}

const PLACEHOLDERS = ['change-me', 'changeme', 'secret', 'your-secret', 'placeholder', 'test'];
const DEFAULT_PASSWORDS = ['Admin@123'];

function withTimeout<T>(p: Promise<T>, ms: number, label = 'timed out'): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(label)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

async function safeCheck(id: string, group: string, label: string, fn: () => Promise<Omit<HealthCheck, 'id' | 'group' | 'label'>>): Promise<HealthCheck> {
  const started = Date.now();
  try {
    const r = await withTimeout(fn(), 8000, 'check timed out after 8s');
    return { id, group, label, ms: Date.now() - started, ...r };
  } catch (err: any) {
    return { id, group, label, status: 'fail', detail: String(err?.message || err).slice(0, 300), ms: Date.now() - started, hint: 'The check itself failed — see the message.' };
  }
}

const fmtBytes = (n: number) => (n > 1 << 30 ? `${(n / (1 << 30)).toFixed(1)} GB` : `${Math.round(n / (1 << 20))} MB`);

export async function runHealthChecks(opts: { verifySmtp?: boolean } = {}): Promise<HealthCheck[]> {
  const env = process.env;
  const prod = env.NODE_ENV === 'production';

  const checks = await Promise.all([
    safeCheck('database', 'Infrastructure', 'Database connection', async () => {
      const t = Date.now();
      await prisma.$queryRaw`SELECT 1`;
      const ms = Date.now() - t;
      return ms < 100
        ? { status: 'pass', detail: `Round-trip ${ms} ms` }
        : { status: ms < 500 ? 'warn' : 'fail', detail: `Round-trip ${ms} ms`, hint: 'Host the database in the same region as the app, and check its CPU/IO load.' };
    }),

    safeCheck('migrations', 'Infrastructure', 'Database migrations', async () => {
      const rows = await prisma.$queryRaw<{ migration_name: string; finished_at: Date | null; rolled_back_at: Date | null }[]>`
        SELECT migration_name, finished_at, rolled_back_at FROM "_prisma_migrations"`;
      const applied = new Set(rows.filter((r) => r.finished_at && !r.rolled_back_at).map((r) => r.migration_name));
      const failed = rows.filter((r) => !r.finished_at && !r.rolled_back_at).map((r) => r.migration_name);
      if (failed.length) return { status: 'fail', detail: `Failed/unfinished: ${failed.join(', ')}`, hint: 'Resolve with `npx prisma migrate resolve`, then `npx prisma migrate deploy`.' };
      let onDisk: string[] = [];
      try {
        onDisk = (await fs.readdir(path.join(process.cwd(), 'prisma', 'migrations'), { withFileTypes: true }))
          .filter((d) => d.isDirectory()).map((d) => d.name);
      } catch { /* standalone build: folder not shipped */ }
      if (!onDisk.length) return { status: 'info', detail: `${applied.size} applied (migration folder not available to compare)` };
      const pending = onDisk.filter((n) => !applied.has(n));
      return pending.length
        ? { status: 'fail', detail: `${pending.length} pending: ${pending.join(', ')}`, hint: 'Run `npx prisma migrate deploy` and restart the server.' }
        : { status: 'pass', detail: `All ${applied.size} migrations applied` };
    }),

    safeCheck('auditSchema', 'Infrastructure', 'Audit log schema', async () => {
      const cols = await prisma.$queryRaw<{ column_name: string }[]>`
        SELECT column_name FROM information_schema.columns WHERE table_name = 'audit_logs' AND column_name IN ('actorType','changes','severity')`;
      return cols.length === 3
        ? { status: 'pass', detail: 'Extended audit columns present' }
        : { status: 'fail', detail: 'Migration 20261209110000_audit_logs not applied — only staff entries are kept, in the old format', hint: 'Run `npx prisma migrate deploy` and restart.' };
    }),

    safeCheck('storage', 'Infrastructure', 'File storage', async () => {
      if (r2Enabled()) return { status: 'pass', detail: 'Cloudflare R2 configured (R2_* variables set)' };
      const dir = path.join(process.cwd(), 'uploads');
      await fs.mkdir(dir, { recursive: true });
      const probe = path.join(dir, `.healthcheck-${randomUUID()}`);
      await fs.writeFile(probe, 'ok');
      await fs.unlink(probe);
      return { status: prod ? 'warn' : 'pass', detail: `Local uploads/ folder is writable (${dir})`, hint: prod ? 'Make sure uploads/ is on a persistent, backed-up volume, or configure R2.' : undefined };
    }),

    safeCheck('scheduler', 'Infrastructure', 'Background scheduler', async () => {
      const g = globalThis as any;
      const running = !!g.__emailSchedulerTimer;
      const last = g.__emailSchedulerLastTick as number | undefined;
      const overdue = await prisma.scheduledEmail.count({ where: { status: 'PENDING', sendAt: { lt: new Date(Date.now() - 15 * 60_000) } } });
      if (!running) return { status: 'fail', detail: 'Email scheduler not started in this process', hint: 'It starts from src/instrumentation.ts in the Node runtime; serverless hosts need a cron calling /api/emails/run-scheduler.' };
      const age = last ? Math.round((Date.now() - last) / 1000) : null;
      if (overdue > 0) return { status: 'warn', detail: `Running (last tick ${age ?? '–'}s ago), but ${overdue} emails are over 15 min overdue`, hint: 'Check SMTP and the server log for [emailScheduler] errors.' };
      return { status: 'pass', detail: `Running${age !== null ? `, last tick ${age}s ago` : ' (first tick pending)'}; audit retention job ${auditMaintenanceRunning() ? 'running' : 'not started'}` };
    }),

    safeCheck('smtp', 'Integrations', 'Email (SMTP)', async () => {
      const s = await loadSmtpSettings();
      const fromDb = !!(s && (s as any).enabled && (s as any).host);
      const configured = fromDb || !!env.SMTP_HOST;
      if (!configured) return { status: 'fail', detail: 'No SMTP server — emails are only logged, never delivered', hint: 'Settings → Email: enter your SMTP server and use Send Test.' };
      const where = fromDb ? `${(s as any).host} (Settings → Email)` : `${env.SMTP_HOST} (env)`;
      if (!opts.verifySmtp) return { status: 'pass', detail: `Configured: ${where}. Click “Verify SMTP” to test the login.` };
      const { transport } = await getTransport();
      await withTimeout(transport.verify(), 7000, 'SMTP verify timed out');
      return { status: 'pass', detail: `Verified login to ${where}` };
    }),

    safeCheck('spf', 'Integrations', 'SPF record', async () => {
      const domain = ENV_DOMAIN;
      const txt = (await withTimeout(dns.resolveTxt(domain), 4000).catch(() => [] as string[][])).map((r) => r.join(''));
      const spf = txt.find((t) => t.startsWith('v=spf1'));
      return spf ? { status: 'pass', detail: `${domain}: ${spf.slice(0, 120)}` } : { status: 'warn', detail: `No SPF record on ${domain}`, hint: 'Add a TXT record "v=spf1 include:<your provider> ~all" (set MAIL_DOMAIN if the domain is different).' };
    }),

    safeCheck('dmarc', 'Integrations', 'DMARC record', async () => {
      const domain = ENV_DOMAIN;
      const txt = (await withTimeout(dns.resolveTxt(`_dmarc.${domain}`), 4000).catch(() => [] as string[][])).map((r) => r.join(''));
      const rec = txt.find((t) => t.startsWith('v=DMARC1'));
      return rec ? { status: 'pass', detail: `_dmarc.${domain}: ${rec.slice(0, 120)}` } : { status: 'warn', detail: `No DMARC record on _dmarc.${domain}`, hint: 'Add TXT "v=DMARC1; p=none; rua=mailto:dmarc@yourdomain" and tighten later.' };
    }),

    safeCheck('ai', 'Integrations', 'AI assistant key', async () => {
      const row = await prisma.siteConfig.findUnique({ where: { key: 'ai' } });
      const v = (row?.value || {}) as any;
      if (v.apiKey) return { status: 'pass', detail: `Key saved in Settings → AI Assistant${v.enabled === false ? ' (assistant disabled)' : ''}` };
      if (env.OPENAI_API_KEY) return { status: 'pass', detail: 'Key from OPENAI_API_KEY (env)' };
      return { status: 'warn', detail: 'No AI key — assistant and AI CV parsing are unavailable', hint: 'Settings → AI Assistant (Super Admin).' };
    }),

    safeCheck('nodeEnv', 'Configuration', 'Runtime mode', async () =>
      prod ? { status: 'pass', detail: `NODE_ENV=production, Node ${process.version}` } : { status: 'warn', detail: `NODE_ENV=${env.NODE_ENV || 'unset'} (Node ${process.version})`, hint: 'Run a production build: `npm run build` then `node .next/standalone/server.js`.' }),

    safeCheck('appUrl', 'Configuration', 'Public URL / HTTPS', async () => {
      const url = env.NEXT_PUBLIC_SITE_URL || env.WEB_URL || '';
      if (!url) return { status: 'warn', detail: 'WEB_URL / NEXT_PUBLIC_SITE_URL not set', hint: 'Set both to https://your-domain (used in emails, links and SEO).' };
      if (/localhost|127\.0\.0\.1/.test(url)) return { status: prod ? 'fail' : 'warn', detail: `Points at ${url}`, hint: 'Use the real https:// domain in production.' };
      return url.startsWith('https://') ? { status: 'pass', detail: url } : { status: 'fail', detail: `${url} is not HTTPS`, hint: 'Serve the app over HTTPS and update the URL.' };
    }),

    safeCheck('jwt', 'Security', 'JWT secrets', async () => {
      const a = env.JWT_SECRET || '';
      const b = env.JWT_REFRESH_SECRET || '';
      const weak = (s: string) => s.length < 32 || PLACEHOLDERS.some((p) => s.toLowerCase().startsWith(p));
      if (!a || !b) return { status: 'fail', detail: 'JWT_SECRET or JWT_REFRESH_SECRET missing', hint: 'Generate with `openssl rand -hex 32`.' };
      if (a === b) return { status: 'fail', detail: 'Access and refresh secrets are identical', hint: 'Use two different random values.' };
      if (weak(a) || weak(b)) return { status: prod ? 'fail' : 'warn', detail: `Lengths ${a.length}/${b.length}; at least one is short or a placeholder`, hint: 'Use 32+ random characters each (`openssl rand -hex 32`). Changing them signs everyone out.' };
      return { status: 'pass', detail: `Lengths ${a.length}/${b.length}, distinct` };
    }),

    safeCheck('credentialsSecret', 'Security', 'Credential encryption key', async () =>
      env.CREDENTIALS_SECRET && env.CREDENTIALS_SECRET.length >= 32
        ? { status: 'pass', detail: 'CREDENTIALS_SECRET set' }
        : { status: 'warn', detail: env.CREDENTIALS_SECRET ? 'CREDENTIALS_SECRET is shorter than 32 characters' : 'Not set — stored credentials are encrypted with JWT_SECRET', hint: 'Set CREDENTIALS_SECRET once (32+ random chars) before storing credentials, and never change it.' }),

    safeCheck('otpBypass', 'Security', 'Test switches', async () => {
      const on = ['OTP_DEV_BYPASS', 'DISABLE_RATE_LIMIT'].filter((k) => env[k] === 'true');
      return on.length ? { status: prod ? 'warn' : 'info', detail: `${on.join(', ')} set${prod ? ' (ignored in production, remove anyway)' : ''}`, hint: 'Remove these from the production environment.' } : { status: 'pass', detail: 'OTP bypass and rate-limit bypass are off' };
    }),

    safeCheck('defaultPassword', 'Security', 'Default admin password', async () => {
      const admins = await prisma.user.findMany({ where: { role: { in: ['SUPER_ADMIN', 'ADMIN'] }, isActive: true }, select: { email: true, password: true }, take: 50 });
      const candidates = [...new Set([...DEFAULT_PASSWORDS, env.SEED_ADMIN_PASSWORD].filter(Boolean) as string[])];
      const hits: string[] = [];
      for (const a of admins) {
        for (const p of candidates) {
          if (a.password && (await bcrypt.compare(p, a.password))) { hits.push(a.email); break; }
        }
      }
      return hits.length
        ? { status: 'fail', detail: `Still using the seed password: ${hits.join(', ')}`, hint: 'Sign in as that user and change the password (Settings → Change Password).' }
        : { status: 'pass', detail: `${admins.length} admin account(s) checked` };
    }),

    safeCheck('demoAccounts', 'Security', 'Demo accounts', async () => {
      const n = await prisma.user.count({ where: { email: { endsWith: '@demo.alkhadim.ae' }, isActive: true } });
      return n ? { status: prod ? 'fail' : 'warn', detail: `${n} active demo staff login(s) (@demo.alkhadim.ae)`, hint: 'Disable or delete them in Team → Users; seed production with SEED_DEMO_DATA=false.' } : { status: 'pass', detail: 'No active demo staff logins' };
    }),

    safeCheck('superAdmins', 'Security', 'Super Admins', async () => {
      const n = await prisma.user.count({ where: { role: 'SUPER_ADMIN', isActive: true } });
      if (n === 0) return { status: 'fail', detail: 'No active Super Admin', hint: 'Promote a trusted user.' };
      if (n === 1) return { status: 'warn', detail: '1 active Super Admin — a single point of failure', hint: 'Add a second named Super Admin.' };
      if (n > 3) return { status: 'warn', detail: `${n} active Super Admins`, hint: 'Keep 2–3; give others narrower roles.' };
      return { status: 'pass', detail: `${n} active Super Admins` };
    }),

    safeCheck('auditLogging', 'Monitoring', 'Audit logging', async () => {
      const s = auditStats();
      const last = await prisma.auditLog.findFirst({ orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
      const age = last ? Math.round((Date.now() - last.createdAt.getTime()) / 60000) : null;
      if (s.failed && s.lastErrorAt && Date.now() - s.lastErrorAt < 3600_000) return { status: 'fail', detail: `${s.failed} entries failed to write. Last error: ${s.lastError}`, hint: 'Apply the audit migration; check database permissions.' };
      if (s.legacyMode) return { status: 'warn', detail: 'Writing in legacy mode (migration not applied)', hint: 'Run `npx prisma migrate deploy` and restart.' };
      return { status: 'pass', detail: `${s.written} written since start, ${s.queued} queued; latest entry ${age === null ? 'none yet' : `${age} min ago`}` };
    }),

    safeCheck('auditRetention', 'Monitoring', 'Audit retention', async () => {
      const { retentionDays } = await getAuditSettings();
      const lc = lastAuditCleanup();
      return { status: 'pass', detail: `Keeping ${retentionDays} days${lc ? `; last cleanup removed ${lc.deleted} (${new Date(lc.at).toISOString()})` : '; cleanup runs every 6 hours'}` };
    }),

    safeCheck('errors5xx', 'Monitoring', 'Server errors (24 h)', async () => {
      const n = await prisma.auditLog.count({ where: { createdAt: { gte: new Date(Date.now() - 86_400_000) }, statusCode: { gte: 500 } } }).catch(() => -1);
      if (n < 0) return { status: 'info', detail: 'Available after the audit migration' };
      return n === 0 ? { status: 'pass', detail: 'No 5xx responses' } : { status: n < 10 ? 'warn' : 'fail', detail: `${n} requests failed with a server error`, hint: 'Audit logs → filter Severity: critical to see them.' };
    }),

    safeCheck('errorTracking', 'Monitoring', 'Error tracking', async () =>
      env.SENTRY_DSN || env.NEXT_PUBLIC_SENTRY_DSN ? { status: 'pass', detail: 'Sentry DSN configured' } : { status: 'warn', detail: 'No error-tracking service configured', hint: 'Add Sentry (or similar) and set SENTRY_DSN so exceptions alert someone.' }),

    safeCheck('memory', 'Resources', 'Memory', async () => {
      const free = os.freemem();
      const total = os.totalmem();
      const rss = process.memoryUsage().rss;
      const pct = Math.round((free / total) * 100);
      return { status: free < 256 << 20 ? 'fail' : pct < 10 ? 'warn' : 'pass', detail: `${fmtBytes(free)} free of ${fmtBytes(total)} (${pct}%); this process uses ${fmtBytes(rss)}; uptime ${Math.round(process.uptime() / 60)} min; ${os.cpus().length} CPUs, load ${os.loadavg()[0].toFixed(2)}`, hint: pct < 10 ? 'Increase server memory or reduce other workloads.' : undefined };
    }),

    safeCheck('disk', 'Resources', 'Disk space', async () => {
      const st: any = await (fs as any).statfs?.(process.cwd());
      if (!st) return { status: 'info', detail: 'Disk statistics unavailable on this Node version' };
      const free = Number(st.bavail) * Number(st.bsize);
      const total = Number(st.blocks) * Number(st.bsize);
      const pct = Math.round((free / total) * 100);
      return { status: pct < 5 ? 'fail' : pct < 15 ? 'warn' : 'pass', detail: `${fmtBytes(free)} free of ${fmtBytes(total)} (${pct}%)`, hint: pct < 15 ? 'Free space (old logs, backups) or grow the volume.' : undefined };
    }),
  ]);
  return checks;
}
