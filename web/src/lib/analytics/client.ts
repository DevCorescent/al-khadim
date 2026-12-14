/**
 * Browser side of the first-party analytics. No cookies: a random per-tab
 * session id lives in sessionStorage (renewed after 30 idle minutes) and the
 * server derives an anonymous daily visitor hash itself.
 *
 *   trackEvent('enquiry_submitted', { service })   // conversions
 *   trackPageview()                                // done by <PublicSiteExtras />
 */

export type ConversionEvent =
  | 'enquiry_submitted'
  | 'contact_submitted'
  | 'candidate_registered'
  | 'job_applied'
  | 'careers_search'
  | 'form_submitted';

const ENDPOINT = `${process.env.NEXT_PUBLIC_API_URL || ''}/api/analytics/collect`;
const SESSION_KEY = 'ak-sid';
const IDLE_MS = 30 * 60_000;

/** Paths that are never counted as page views (staff/portal areas, previews). */
export const UNTRACKED_PATH = /^\/(admin|mail|api|candidate|company|employee|page-preview|login|unsubscribe|og)(\/|$)/;

export function sessionId(): string {
  if (typeof window === 'undefined') return '';
  try {
    const now = Date.now();
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (raw) {
      const [id, at] = raw.split('.');
      if (id && now - Number(at) < IDLE_MS) {
        sessionStorage.setItem(SESSION_KEY, `${id}.${now}`);
        return id;
      }
    }
    const id = Math.random().toString(36).slice(2, 10) + now.toString(36).slice(-4);
    sessionStorage.setItem(SESSION_KEY, `${id}.${now}`);
    return id;
  } catch {
    return '';
  }
}

function send(payload: Record<string, unknown>) {
  if (typeof window === 'undefined') return;
  try {
    const body = JSON.stringify(payload);
    if (navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'application/json' }))) return;
    fetch(ENDPOINT, { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'application/json' } }).catch(() => {});
  } catch {
    /* analytics must never break the page */
  }
}

function base() {
  const url = new URL(window.location.href);
  return {
    path: url.pathname,
    search: url.search,
    sid: sessionId(),
    w: window.innerWidth,
  };
}

let lastReferrer: string | null = null;

/** Records a page view of the current URL. `referrer` defaults to document.referrer on the first view only. */
export function trackPageview() {
  if (typeof window === 'undefined') return;
  const b = base();
  if (UNTRACKED_PATH.test(b.path)) return;
  if (new URLSearchParams(b.search).get('preview') === '1') return;
  const referrer = lastReferrer === null ? document.referrer : lastReferrer;
  lastReferrer = window.location.href; // in-app navigations refer to the previous page (same host → ignored)
  send({ type: 'pageview', ...b, title: document.title.slice(0, 200), referrer });
}

/** Records a conversion / custom event. Safe to call anywhere, including portals. */
export function trackEvent(name: ConversionEvent, props?: Record<string, string | number | boolean | null | undefined>) {
  if (typeof window === 'undefined') return;
  send({ type: 'event', name, ...base(), props: props || undefined });
}
