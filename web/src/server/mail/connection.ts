/**
 * IMAP / SMTP connections for mailbox accounts.
 *
 *  - IMAP connections are short-lived (open → work → logout) and bounded: at most
 *    MAX_IMAP (3) at once in the whole process, shared across route bundles and the
 *    worker through a semaphore on globalThis. Every connection has connect/greeting/
 *    socket timeouts plus an overall deadline per operation.
 *  - Credentials are opened from secretBox only here, right before use, and never logged.
 *  - OAuth accounts get a fresh access token (refreshed and re-sealed when it is about
 *    to expire) and authenticate with XOAUTH2.
 *  - Hosts that resolve to private / loopback addresses are refused (SSRF guard), except
 *    in the in-process integration tests (`setMailTestMode`).
 */
import dns from 'dns';
import net from 'net';
import { ImapFlow } from 'imapflow';
import nodemailer, { type Transporter } from 'nodemailer';
import type { MailAccount } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';
import { open, seal } from '../utils/secretBox';
import { OAuthError, refreshAccessToken } from './oauth';

export const MAX_IMAP = 3;
const CONNECT_TIMEOUT = 15_000;
const SOCKET_TIMEOUT = 60_000;
const DEFAULT_DEADLINE = 120_000;

/* ── test mode (in-process integration tests only) ─────────────────────── */
type TestMode = { allowPrivateHosts: boolean; insecureTls: boolean };
const gT = globalThis as unknown as { __akMailTestMode?: TestMode };
export function setMailTestMode(m: Partial<TestMode> | null) {
  gT.__akMailTestMode = m ? { allowPrivateHosts: !!m.allowPrivateHosts, insecureTls: !!m.insecureTls } : undefined;
}
const testMode = () => gT.__akMailTestMode;

/* ── semaphore ─────────────────────────────────────────────────────────── */
type Sem = { active: number; queue: (() => void)[] };
const gS = globalThis as unknown as { __akImapSem?: Sem };
const sem: Sem = gS.__akImapSem ?? (gS.__akImapSem = { active: 0, queue: [] });

async function acquire(timeoutMs: number): Promise<() => void> {
  if (sem.active < MAX_IMAP) {
    sem.active++;
  } else {
    await new Promise<void>((resolve, reject) => {
      const grant = () => { clearTimeout(t); resolve(); };
      const t = setTimeout(() => {
        const i = sem.queue.indexOf(grant);
        if (i >= 0) sem.queue.splice(i, 1);
        reject(new MailConnError('The mail server queue is busy. Please try again in a moment.', 'busy'));
      }, timeoutMs);
      sem.queue.push(grant);
    });
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = sem.queue.shift();
    if (next) next(); // hand the slot over
    else sem.active--;
  };
}

export const imapStats = () => ({ active: sem.active, queued: sem.queue.length, max: MAX_IMAP });

/* ── errors ────────────────────────────────────────────────────────────── */
export class MailConnError extends Error {
  constructor(message: string, public kind: 'auth' | 'network' | 'tls' | 'busy' | 'host' | 'other' = 'other') { super(message); }
}

export function isAuthError(err: any): boolean {
  if (err instanceof MailConnError) return err.kind === 'auth';
  if (err instanceof OAuthError) return err.invalidGrant;
  return !!(err?.authenticationFailed || err?.code === 'EAUTH' || err?.serverResponseCode === 'AUTHENTICATIONFAILED'
    || /authenticat|invalid credentials|login failed|username and password not accepted|AUTHENTICATE failed/i.test(String(err?.responseText || err?.response || err?.message || '')));
}

/** Short, user-facing description. Never includes credentials. */
export function friendlyError(err: any, side: 'imap' | 'smtp' = 'imap'): string {
  if (err instanceof MailConnError || err instanceof OAuthError) return err.message;
  const code = err?.code || '';
  if (isAuthError(err)) return side === 'imap'
    ? 'Sign-in failed. Check the username and password (many providers require an app password).'
    : 'The outgoing server (SMTP) rejected the sign-in. Check the password or app password.';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return `Server not found. Check the ${side.toUpperCase()} host name.`;
  if (code === 'ECONNREFUSED') return `Connection refused. Check the ${side.toUpperCase()} host and port.`;
  if (code === 'ETIMEDOUT' || code === 'ETIMEOUT' || code === 'CONNECT_TIMEOUT' || code === 'GREETING_TIMEOUT' || /timed? ?out/i.test(String(err?.message))) return `Connection timed out. Check the ${side.toUpperCase()} host, port and security setting.`;
  if (/certificate|self[- ]signed|SSL|TLS|wrong version number/i.test(String(err?.message || '') + code)) return `Secure connection failed. Check the ${side.toUpperCase()} port and SSL/STARTTLS setting.`;
  if (code === 'ECONNRESET' || code === 'EPIPE' || code === 'NoConnection') return 'The connection was closed by the server.';
  return String(err?.responseText || err?.response || err?.message || 'Connection failed').replace(/[\r\n]+/g, ' ').slice(0, 200);
}

/* ── SSRF guard ────────────────────────────────────────────────────────── */
function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const l = ip.toLowerCase();
  if (l.startsWith('::ffff:')) return isPrivateIp(l.slice(7));
  return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80');
}

export async function assertPublicHost(host: string): Promise<void> {
  const h = String(host || '').trim().toLowerCase();
  if (!h || h.length > 253 || !/^[a-z0-9.:-]+$/.test(h)) throw new MailConnError('Enter a valid server host name.', 'host');
  if (testMode()?.allowPrivateHosts) return;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) throw new MailConnError('This server address is not allowed.', 'host');
  let addrs: string[] = [];
  if (net.isIP(h)) addrs = [h];
  else {
    try {
      addrs = (await dns.promises.lookup(h, { all: true })).map((a) => a.address);
    } catch {
      throw new MailConnError(`Server not found: ${h}`, 'host');
    }
  }
  if (!addrs.length || addrs.some(isPrivateIp)) throw new MailConnError('This server address is not allowed.', 'host');
}

/* ── credentials ───────────────────────────────────────────────────────── */
export interface ServerConfig {
  email: string;
  username: string;
  imap: { host: string; port: number; secure: boolean };
  smtp: { host: string; port: number; secure: 'ssl' | 'starttls' };
}

export type Credentials = { user: string; pass: string } | { user: string; accessToken: string };

const oauthProviderOf = (a: Pick<MailAccount, 'authType'>) => (a.authType === 'oauth_google' ? 'google' : a.authType === 'oauth_microsoft' ? 'microsoft' : null);

/** Opens the account's secret (refreshing an OAuth access token when needed). */
export async function credentialsFor(account: MailAccount): Promise<Credentials> {
  const prov = oauthProviderOf(account);
  if (!prov) {
    const pass = open(account.secretSealed);
    if (pass == null) throw new MailConnError('Stored credentials could not be read. Please enter the password again.', 'auth');
    return { user: account.username, pass };
  }
  const cached = open(account.accessTokenSealed);
  if (cached && account.accessTokenExpiresAt && account.accessTokenExpiresAt.getTime() - Date.now() > 120_000) {
    return { user: account.username, accessToken: cached };
  }
  const refresh = open(account.secretSealed);
  if (!refresh) throw new MailConnError('Stored sign-in could not be read. Please sign in again.', 'auth');
  const t = await refreshAccessToken(prov, refresh);
  await prisma.mailAccount.update({
    where: { id: account.id },
    data: {
      accessTokenSealed: seal(t.accessToken),
      accessTokenExpiresAt: t.expiresAt,
      ...(t.refreshToken ? { secretSealed: seal(t.refreshToken) } : {}),
    },
  });
  return { user: account.username, accessToken: t.accessToken };
}

export function accountServerConfig(a: MailAccount): ServerConfig {
  return {
    email: a.email, username: a.username,
    imap: { host: a.imapHost, port: a.imapPort, secure: a.imapSecure },
    smtp: { host: a.smtpHost, port: a.smtpPort, secure: a.smtpSecure === 'starttls' ? 'starttls' : 'ssl' },
  };
}

/* ── IMAP ──────────────────────────────────────────────────────────────── */
function newImapClient(cfg: ServerConfig['imap'], creds: Credentials) {
  const tm = testMode();
  return new ImapFlow({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: 'pass' in creds ? { user: creds.user, pass: creds.pass } : { user: creds.user, accessToken: creds.accessToken },
    logger: false,
    emitLogs: false,
    disableAutoIdle: true,
    connectionTimeout: CONNECT_TIMEOUT,
    greetingTimeout: CONNECT_TIMEOUT,
    socketTimeout: SOCKET_TIMEOUT,
    clientInfo: { name: 'Al Khadim Mail', version: '1.0' },
    // Port 143 must upgrade with STARTTLS: credentials never cross the wire in cleartext.
    ...(cfg.secure ? {} : { doSTARTTLS: !tm?.insecureTls }),
    ...(tm?.insecureTls ? { tls: { rejectUnauthorized: false } } : {}),
  });
}

async function runImap<T>(cfg: ServerConfig['imap'], creds: Credentials, fn: (c: ImapFlow) => Promise<T>, deadlineMs: number): Promise<T> {
  const release = await acquire(Math.min(deadlineMs, 60_000));
  const client = newImapClient(cfg, creds);
  client.on('error', () => { /* handled through the rejected command */ });
  let timer: NodeJS.Timeout | undefined;
  try {
    const work = (async () => {
      await client.connect();
      return fn(client);
    })();
    work.catch(() => {});
    return await Promise.race([
      work,
      new Promise<never>((_, rej) => {
        timer = setTimeout(() => rej(new MailConnError('The mail server took too long to respond.', 'network')), deadlineMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    try {
      if (client.usable) await Promise.race([client.logout(), new Promise((r) => setTimeout(r, 3000))]);
    } catch { /* ignore */ }
    try { client.close(); } catch { /* ignore */ }
    release();
  }
}

/** Runs `fn` with a connected IMAP client for the account (bounded, short-lived). */
export async function withImap<T>(account: MailAccount, fn: (c: ImapFlow) => Promise<T>, deadlineMs = DEFAULT_DEADLINE): Promise<T> {
  if (account.provider === 'demo') throw new MailConnError('Demo accounts have no mail server.', 'other');
  await assertPublicHost(account.imapHost);
  const creds = await credentialsFor(account);
  return runImap({ host: account.imapHost, port: account.imapPort, secure: account.imapSecure }, creds, fn, deadlineMs);
}

/* ── SMTP ──────────────────────────────────────────────────────────────── */
export function smtpTransport(cfg: ServerConfig['smtp'], creds: Credentials): Transporter {
  const tm = testMode();
  const ssl = cfg.secure === 'ssl';
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: ssl,
    requireTLS: !ssl && !tm?.insecureTls,
    ignoreTLS: !ssl && !!tm?.insecureTls,
    auth: 'pass' in creds ? { user: creds.user, pass: creds.pass } : { type: 'OAuth2', user: creds.user, accessToken: creds.accessToken },
    connectionTimeout: CONNECT_TIMEOUT,
    greetingTimeout: CONNECT_TIMEOUT,
    socketTimeout: SOCKET_TIMEOUT,
    logger: false,
    debug: false,
    ...(tm?.insecureTls ? { tls: { rejectUnauthorized: false } } : {}),
  } as any);
}

export const isDryRun = () => /^(1|true|yes)$/i.test(process.env.MAIL_DRY_RUN || '');

/* ── connection test (no mail is sent) ─────────────────────────────────── */
export async function testConnection(cfg: ServerConfig, creds: Credentials) {
  const out = { ok: false, imap: { ok: false } as { ok: boolean; error?: string }, smtp: { ok: false } as { ok: boolean; error?: string } };
  await Promise.all([
    (async () => {
      try {
        await assertPublicHost(cfg.imap.host);
        await runImap(cfg.imap, creds, async (c) => { await c.list(); }, 40_000);
        out.imap = { ok: true };
      } catch (e: any) {
        out.imap = { ok: false, error: friendlyError(e, 'imap') };
      }
    })(),
    (async () => {
      try {
        await assertPublicHost(cfg.smtp.host);
        const t = smtpTransport(cfg.smtp, creds);
        try { await t.verify(); } finally { t.close(); }
        out.smtp = { ok: true };
      } catch (e: any) {
        out.smtp = { ok: false, error: friendlyError(e, 'smtp') };
      }
    })(),
  ]);
  out.ok = out.imap.ok && out.smtp.ok;
  return out;
}
