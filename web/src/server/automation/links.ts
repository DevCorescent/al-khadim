/**
 * Signed links used in outgoing email: unsubscribe, open pixel and click
 * redirects. Everything is HMAC-SHA256 signed with EMAIL_LINK_SECRET (falls
 * back to JWT_SECRET) so links can't be forged or turned into an open redirect.
 */
import crypto from 'crypto';
import { emailAssetBase } from '../utils/emailTheme';

function secret(): string {
  const s = process.env.EMAIL_LINK_SECRET || process.env.JWT_SECRET;
  if (!s) throw new Error('EMAIL_LINK_SECRET / JWT_SECRET is not set');
  return s;
}

function hmac(payload: string, length = 32): string {
  return crypto.createHmac('sha256', secret()).update(payload).digest('base64url').slice(0, length);
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

export const normEmail = (e: string) => String(e || '').trim().toLowerCase();

/** Public origin of the site, used for every link put in an email. */
export function publicBase(): string {
  return emailAssetBase();
}

/* ── Unsubscribe ──
 * `ref` (optional) is the email's tracking token; it only attributes the
 * unsubscribe to the campaign/automation that sent it. */

export function unsubscribeToken(email: string): string {
  return hmac(`unsub:${normEmail(email)}`);
}

export function verifyUnsubscribeToken(email: string, token: string): boolean {
  if (!email || !token) return false;
  return safeEqual(unsubscribeToken(email), token);
}

/** Branded confirmation page (linked in the email footer). */
export function unsubscribePageUrl(email: string, ref?: string | null): string {
  const e = normEmail(email);
  return `${publicBase()}/unsubscribe?e=${encodeURIComponent(e)}&t=${unsubscribeToken(e)}${ref ? `&r=${encodeURIComponent(ref)}` : ''}`;
}

/** RFC 8058 one-click endpoint (List-Unsubscribe header target, POST). */
export function unsubscribeOneClickUrl(email: string, ref?: string | null): string {
  const e = normEmail(email);
  return `${publicBase()}/api/email/unsubscribe?e=${encodeURIComponent(e)}&t=${unsubscribeToken(e)}${ref ? `&r=${encodeURIComponent(ref)}` : ''}`;
}

/* ── Tracking ── */

export function newTrackingToken(): string {
  return crypto.randomBytes(18).toString('base64url');
}

export function openPixelUrl(token: string): string {
  return `${publicBase()}/api/email/t/o/${token}`;
}

export function clickSignature(token: string, url: string): string {
  return hmac(`click:${token}:${url}`, 22);
}

export function verifyClickSignature(token: string, url: string, sig: string): boolean {
  if (!token || !url || !sig) return false;
  return safeEqual(clickSignature(token, url), sig);
}

export function clickTrackingUrl(token: string, url: string): string {
  return `${publicBase()}/api/email/t/c/${token}?u=${encodeURIComponent(url)}&s=${clickSignature(token, url)}`;
}
