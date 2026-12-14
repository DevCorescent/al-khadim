/**
 * POST /api/analytics/collect — the beacon endpoint for the public site.
 * Bot-filtered, rate-limited, ignores staff/portal/preview page views, never
 * stores the raw IP (only a salted daily hash). Always answers 204 so a
 * failure (e.g. the analytics tables not migrated yet) never surfaces in the
 * browser.
 */
import { createHash, randomUUID } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { clientIp } from '@/server/http';
import { isBot, parseUa } from './ua';
import { dubaiDay } from './time';

const IGNORED_PATH = /^\/(admin|api|candidate|company|employee|page-preview|login|unsubscribe|og|_next)(\/|$)/;
export const ALLOWED_EVENTS = new Set([
  'enquiry_submitted', 'contact_submitted', 'candidate_registered', 'job_applied', 'careers_search', 'form_submitted',
]);

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 90;
const g = globalThis as unknown as { __akHits?: Map<string, { n: number; reset: number }>; __akWarned?: boolean };
const hits = (g.__akHits ??= new Map());

function limited(ip: string) {
  const now = Date.now();
  let e = hits.get(ip);
  if (!e || e.reset <= now) {
    e = { n: 0, reset: now + WINDOW_MS };
    hits.set(ip, e);
    if (hits.size > 20_000) hits.forEach((v, k) => { if (v.reset <= now) hits.delete(k); });
  }
  return ++e.n > MAX_PER_WINDOW;
}

const s = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const NONE = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });

function salt() {
  return process.env.ANALYTICS_SALT || process.env.JWT_SECRET || 'ak-analytics';
}

export function visitorHash(ip: string, ua: string, day: string) {
  return createHash('sha256').update(`${salt()}|${day}|${ip}|${ua}`).digest('base64url').slice(0, 22);
}

function referrerHost(ref: string, ownHost: string): string | null {
  if (!ref) return null;
  try {
    const h = new URL(ref).hostname.replace(/^www\./, '').toLowerCase();
    if (!h || h === ownHost.replace(/^www\./, '').toLowerCase()) return null;
    return h.slice(0, 120);
  } catch {
    return null;
  }
}

function country(req: NextRequest): string | null {
  const c = req.headers.get('cf-ipcountry') || req.headers.get('x-vercel-ip-country') || req.headers.get('cloudfront-viewer-country') || req.headers.get('x-country-code') || '';
  return /^[A-Za-z]{2}$/.test(c) && c.toUpperCase() !== 'XX' ? c.toUpperCase() : null;
}

export async function collect(req: NextRequest): Promise<Response> {
  const ua = req.headers.get('user-agent') || '';
  if (isBot(ua)) return NONE();
  if (req.headers.get('purpose') === 'prefetch' || req.headers.get('x-purpose') === 'preview') return NONE();
  const ip = clientIp(req);
  if (limited(ip)) return NONE();

  let b: any;
  try {
    const text = await req.text();
    if (text.length > 8_000) return NONE();
    b = JSON.parse(text);
  } catch {
    return NONE();
  }
  const type = b?.type === 'event' ? 'event' : 'pageview';
  const name = type === 'event' ? s(b.name, 40) : null;
  if (type === 'event' && !ALLOWED_EVENTS.has(name!)) return NONE();

  let path = s(b.path, 300) || '/';
  if (!path.startsWith('/')) return NONE();
  path = path.replace(/\/+$/, '') || '/';
  // Page views only for the public site; conversions may come from the portals (e.g. candidate sign-up).
  if (type === 'pageview' && IGNORED_PATH.test(path)) return NONE();

  const params = new URLSearchParams(s(b.search, 600));
  if (params.get('preview') === '1') return NONE();

  const ownHost = req.headers.get('host')?.split(':')[0] || '';
  const ref = referrerHost(s(b.referrer, 500), ownHost);
  const utmSource = s(params.get('utm_source'), 80) || (params.get('gclid') ? 'google' : params.get('fbclid') ? 'facebook' : '') || null;
  const utmMedium = s(params.get('utm_medium'), 80) || (params.get('gclid') ? 'cpc' : '') || null;
  const utmCampaign = s(params.get('utm_campaign'), 120) || null;
  const { device, browser, os } = parseUa(ua, Number(b.w) || undefined);
  const visitorId = visitorHash(ip, ua, dubaiDay(new Date()));
  const sessionId = /^[a-z0-9]{6,20}$/.test(s(b.sid, 24)) ? s(b.sid, 24) : null;

  let props: string | null = null;
  if (type === 'event' && b.props && typeof b.props === 'object' && !Array.isArray(b.props)) {
    const clean: Record<string, string | number | boolean> = {};
    for (const [k, v] of Object.entries(b.props).slice(0, 10)) {
      if (!/^[a-zA-Z_]{1,30}$/.test(k)) continue;
      if (typeof v === 'string') clean[k] = v.slice(0, 120);
      else if (typeof v === 'number' || typeof v === 'boolean') clean[k] = v;
    }
    props = Object.keys(clean).length ? JSON.stringify(clean) : null;
  }

  try {
    // Raw SQL so this works even with a Prisma client generated before the model existed.
    await prisma.$executeRaw`
      INSERT INTO "analytics_events"
        ("id","type","name","path","title","referrer_host","utm_source","utm_medium","utm_campaign","device","browser","os","country","visitor_id","session_id","props","created_at")
      VALUES
        (${randomUUID()}, ${type}, ${name}, ${path}, ${s(b.title, 200) || null}, ${ref}, ${utmSource}, ${utmMedium}, ${utmCampaign},
         ${device}, ${browser}, ${os}, ${country(req)}, ${visitorId}, ${sessionId}, ${props}::jsonb, (NOW() AT TIME ZONE 'UTC'))`;
  } catch (err: any) {
    if (!g.__akWarned) {
      g.__akWarned = true;
      console.warn('[analytics] could not record (has the 20261209120000_seo_analytics migration been applied?):', err?.message?.slice(0, 200));
    }
  }
  return NONE();
}
