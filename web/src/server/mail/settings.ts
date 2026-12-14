/**
 * Mail integration settings (SiteConfig key "mail", Super Admin only): OAuth client
 * credentials for Google / Microsoft (secrets sealed with secretBox) and worker tuning.
 * Cached briefly on globalThis so every route bundle shares one cache.
 */
import { prisma } from '@/lib/prisma';
import { open, seal } from '../utils/secretBox';

export interface MailSettings {
  google: { clientId: string; clientSecret: string | null };
  microsoft: { clientId: string; clientSecret: string | null; tenant: string };
  syncIntervalSec: number;
  initialSyncDays: number;
  maxAttachmentMb: number;
}

export const MAIL_DEFAULTS = { syncIntervalSec: 90, initialSyncDays: 30, maxAttachmentMb: 25 };

type State = { value: MailSettings | undefined; at: number };
const g = globalThis as unknown as { __akMailSettings?: State };
const S: State = g.__akMailSettings ?? (g.__akMailSettings = { value: undefined, at: 0 });
const TTL = 30_000;

const clampInt = (v: unknown, min: number, max: number, dflt: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : dflt;
};

function fromRow(v: any): MailSettings {
  v = v && typeof v === 'object' ? v : {};
  return {
    google: { clientId: String(v.google?.clientId || ''), clientSecret: open(v.google?.clientSecretSealed) },
    microsoft: {
      clientId: String(v.microsoft?.clientId || ''),
      clientSecret: open(v.microsoft?.clientSecretSealed),
      tenant: String(v.microsoft?.tenant || 'common'),
    },
    syncIntervalSec: clampInt(v.syncIntervalSec, 30, 3600, MAIL_DEFAULTS.syncIntervalSec),
    initialSyncDays: clampInt(v.initialSyncDays, 1, 365, MAIL_DEFAULTS.initialSyncDays),
    maxAttachmentMb: clampInt(v.maxAttachmentMb, 1, 25, MAIL_DEFAULTS.maxAttachmentMb),
  };
}

export async function loadMailSettings(): Promise<MailSettings> {
  if (S.value && Date.now() - S.at < TTL) return S.value;
  try {
    const row = await prisma.siteConfig.findUnique({ where: { key: 'mail' } });
    S.value = fromRow(row?.value);
  } catch {
    S.value = fromRow(null);
  }
  S.at = Date.now();
  return S.value;
}

export function invalidateMailSettings() {
  S.value = undefined;
  S.at = 0;
}

export const webUrl = () => (process.env.WEB_URL || 'http://localhost:3000').replace(/\/+$/, '');
export const redirectUri = (provider: 'google' | 'microsoft') => `${webUrl()}/api/mail/oauth/${provider}/callback`;

export function oauthConfigured(s: MailSettings) {
  return {
    google: !!(s.google.clientId && s.google.clientSecret),
    microsoft: !!(s.microsoft.clientId && s.microsoft.clientSecret),
  };
}

/** Public shape (never includes secrets). */
export function shapeSettings(s: MailSettings) {
  return {
    google: { clientId: s.google.clientId, clientSecretSet: !!s.google.clientSecret },
    microsoft: { clientId: s.microsoft.clientId, clientSecretSet: !!s.microsoft.clientSecret, tenant: s.microsoft.tenant },
    syncIntervalSec: s.syncIntervalSec,
    initialSyncDays: s.initialSyncDays,
    maxAttachmentMb: s.maxAttachmentMb,
    redirectUris: { google: redirectUri('google'), microsoft: redirectUri('microsoft') },
    oauthConfigured: oauthConfigured(s),
  };
}

/** Merge-save: a blank / missing secret keeps the stored one; `null` clears it. */
export async function saveMailSettings(input: any, userId: string) {
  const row = await prisma.siteConfig.findUnique({ where: { key: 'mail' } });
  const prev: any = row?.value && typeof row.value === 'object' ? row.value : {};
  const str = (v: unknown, max = 300) => String(v ?? '').trim().slice(0, max);
  const secret = (given: unknown, prevSealed: string | undefined) => {
    if (given === null) return undefined;
    if (typeof given === 'string' && given.trim()) return seal(given.trim());
    return prevSealed;
  };
  const tenant = input?.microsoft?.tenant !== undefined ? str(input.microsoft.tenant, 100) || 'common' : prev.microsoft?.tenant || 'common';
  if (!/^[A-Za-z0-9.-]+$/.test(tenant)) throw Object.assign(new Error('Invalid Microsoft tenant'), { status: 400 });
  const value = {
    google: {
      clientId: input?.google?.clientId !== undefined ? str(input.google.clientId) : prev.google?.clientId || '',
      clientSecretSealed: secret(input?.google?.clientSecret, prev.google?.clientSecretSealed),
    },
    microsoft: {
      clientId: input?.microsoft?.clientId !== undefined ? str(input.microsoft.clientId) : prev.microsoft?.clientId || '',
      clientSecretSealed: secret(input?.microsoft?.clientSecret, prev.microsoft?.clientSecretSealed),
      tenant,
    },
    syncIntervalSec: clampInt(input?.syncIntervalSec ?? prev.syncIntervalSec, 30, 3600, MAIL_DEFAULTS.syncIntervalSec),
    initialSyncDays: clampInt(input?.initialSyncDays ?? prev.initialSyncDays, 1, 365, MAIL_DEFAULTS.initialSyncDays),
    maxAttachmentMb: clampInt(input?.maxAttachmentMb ?? prev.maxAttachmentMb, 1, 25, MAIL_DEFAULTS.maxAttachmentMb),
  };
  const json = JSON.parse(JSON.stringify(value));
  await prisma.siteConfig.upsert({
    where: { key: 'mail' },
    create: { key: 'mail', value: json, updatedBy: userId },
    update: { value: json, updatedBy: userId },
  });
  invalidateMailSettings();
  return loadMailSettings();
}
