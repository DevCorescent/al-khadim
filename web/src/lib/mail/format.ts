import { format, isSameYear, isToday, isYesterday, differenceInMinutes } from 'date-fns';
import type { Address } from './types';

export const NAVY = '#102638';
export const GOLD = '#C3A16A';
export const IVORY = '#F7F5F0';

/** Account colour palette (connect wizard + account settings). */
export const ACCOUNT_COLORS = ['#102638', '#C3A16A', '#2563EB', '#0D9488', '#7C3AED', '#DB2777', '#EA580C', '#16A34A', '#64748B'];

/** Compact list date: 14:05 · Yesterday · 12 Mar · 12/03/24. */
export function listDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(+d)) return '';
  if (isToday(d)) return format(d, 'HH:mm');
  if (isYesterday(d)) return 'Yesterday';
  if (isSameYear(d, new Date())) return format(d, 'd MMM');
  return format(d, 'dd/MM/yy');
}

/** Full date for the reading pane: "Mon, 12 Mar 2026, 14:05 (2 hours ago)". */
export function fullDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(+d)) return '';
  const mins = differenceInMinutes(new Date(), d);
  const rel = mins < 1 ? 'just now' : mins < 60 ? `${mins} min ago` : mins < 60 * 24 ? `${Math.round(mins / 60)} h ago` : '';
  return `${format(d, isSameYear(d, new Date()) ? 'EEE, d MMM, HH:mm' : 'EEE, d MMM yyyy, HH:mm')}${rel ? ` (${rel})` : ''}`;
}

export function displayName(a?: Partial<Address> & { fromName?: string | null; fromEmail?: string } | null) {
  if (!a) return '';
  const name = (a as any).name ?? a.fromName;
  const email = (a as any).email ?? a.fromEmail ?? '';
  return (name && String(name).trim()) || email.split('@')[0] || email;
}

export function initials(name?: string | null) {
  const parts = (name || '?').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  return (parts.slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') || '?');
}

/** Stable pleasant colour for an avatar, derived from the email. */
const AVATAR_TONES = ['#1E3A5F', '#8A6A3B', '#2F6F73', '#5B4B8A', '#9A3B5A', '#3F6B3A', '#7A4E2D', '#35586E'];
export function avatarColor(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length];
}

export function fileSize(bytes: number) {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function addrList(list?: Address[] | null) {
  return (list || []).map((a) => displayName(a)).join(', ');
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

export function textToHtml(text: string) {
  return text.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('');
}

export function htmlToText(html: string) {
  if (typeof document === 'undefined') return html.replace(/<[^>]+>/g, ' ');
  const div = document.createElement('div');
  div.innerHTML = html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n');
  return (div.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
}

export const isEmail = (s: string) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(s.trim());

/** Parses "Jane <jane@x.com>" or "jane@x.com". */
export function parseAddress(raw: string): Address | null {
  const s = raw.trim().replace(/[,;]$/, '');
  const m = /^(.*)<([^>]+)>$/.exec(s);
  if (m && isEmail(m[2])) return { name: m[1].trim().replace(/^"|"$/g, '') || null, email: m[2].trim() };
  return isEmail(s) ? { name: null, email: s } : null;
}

export const CATEGORY_LABELS = {
  primary: 'Primary', updates: 'Updates', promotions: 'Promotions', social: 'Social', notifications: 'Notifications',
} as const;
