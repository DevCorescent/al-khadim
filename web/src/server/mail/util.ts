/**
 * Pure helpers for the mailbox: addresses, threading, ingest-time categorisation,
 * snippets and HTML sanitising. No database or network access here.
 */
import crypto from 'crypto';
import sanitizeHtml from 'sanitize-html';

export interface Addr { name: string; email: string }

export const CATEGORIES = ['primary', 'updates', 'promotions', 'social', 'notifications'] as const;
export const PRIORITIES = ['high', 'normal', 'low'] as const;
export type Category = (typeof CATEGORIES)[number];

const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/;
export const isEmailAddr = (s: string) => EMAIL_RE.test(s) && s.length <= 254;

/** Accepts "a@x.com, B <b@y.com>", arrays of strings or arrays of {name,email}. */
export function parseAddressList(input: unknown): Addr[] {
  const out: Addr[] = [];
  const pushOne = (name: string, email: string) => {
    const e = email.trim().replace(/^<|>$/g, '').toLowerCase();
    if (!e) return;
    out.push({ name: name.trim().replace(/^"|"$/g, ''), email: e });
  };
  const parseStr = (s: string) => {
    // split on commas/semicolons that are not inside quotes
    const parts = s.match(/("[^"]*"|[^,;])+/g) || [];
    for (const p of parts) {
      const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(p);
      if (m) pushOne(m[1], m[2]);
      else pushOne('', p);
    }
  };
  if (Array.isArray(input)) {
    for (const v of input) {
      if (typeof v === 'string') parseStr(v);
      else if (v && typeof v === 'object' && typeof (v as any).email === 'string') pushOne(String((v as any).name || ''), (v as any).email);
    }
  } else if (typeof input === 'string') parseStr(input);
  const seen = new Set<string>();
  return out.filter((a) => (seen.has(a.email) ? false : (seen.add(a.email), true)));
}

export function validateAddresses(list: Addr[], field: string) {
  for (const a of list) if (!isEmailAddr(a.email)) throw Object.assign(new Error(`Invalid email address in ${field}: ${a.email.slice(0, 80)}`), { status: 400 });
}

export const formatAddr = (a: Addr) => (a.name ? `"${a.name.replace(/"/g, "'")}" <${a.email}>` : a.email);

/** imapflow / mailparser address objects → Addr[] */
export function toAddrs(list: any): Addr[] {
  if (!list) return [];
  const arr = Array.isArray(list) ? list : list.value || [list];
  const out: Addr[] = [];
  for (const a of arr) {
    if (a?.group) out.push(...toAddrs(a.group));
    else if (a?.address) out.push({ name: String(a.name || ''), email: String(a.address).toLowerCase() });
  }
  return out;
}

/* ── threading ─────────────────────────────────────────────────────────── */

export function parseMessageIds(v: unknown): string[] {
  if (!v) return [];
  const s = Array.isArray(v) ? v.join(' ') : String(v);
  return s.match(/<[^<>\s]+>/g) || [];
}

export const threadIdFor = (root: string) => 't' + crypto.createHash('sha1').update(root.toLowerCase()).digest('hex').slice(0, 24);

export function normalizeSubject(s: string | null | undefined): string {
  let x = String(s || '').trim();
  for (let i = 0; i < 5; i++) {
    const y = x.replace(/^\s*((re|fw|fwd|aw|wg|sv|antw|r|tr)(\[\d+\])?\s*:\s*)/i, '').replace(/^\[[^\]]{1,30}\]\s*/, '');
    if (y === x) break;
    x = y;
  }
  return x.toLowerCase().replace(/\s+/g, ' ').trim();
}

export const isReplySubject = (s: string | null | undefined) => /^\s*(re|fw|fwd|aw|wg|sv|antw)(\[\d+\])?\s*:/i.test(String(s || ''));

/**
 * Root-based thread id: the first id in References, else In-Reply-To, else the
 * message's own Message-ID (so a root message and its replies share one id).
 */
export function computeThreadRoot(messageId: string | null, inReplyTo: string | null, references: string | null): string {
  const refs = parseMessageIds(references);
  if (refs.length) return refs[0];
  const irt = parseMessageIds(inReplyTo);
  if (irt.length) return irt[0];
  return messageId || `<local-${crypto.randomUUID()}>`;
}

/* ── categorisation ────────────────────────────────────────────────────── */

const SOCIAL = /(^|\.)(linkedin\.com|facebook\.com|facebookmail\.com|x\.com|twitter\.com|instagram\.com|tiktok\.com|youtube\.com|pinterest\.com|reddit\.com|whatsapp\.com|threads\.net|meetup\.com)$/i;
const NOTIFY_LOCAL = /^(no-?reply|do-?not-?reply|notifications?|notify|alerts?|mailer-daemon|postmaster|automated|system|security|account|support-noreply)([+._-].*)?$/i;
const MARKETING_LOCAL = /^(news|newsletter|marketing|promo|promotions|offers|deals|hello|info-?mail|campaign|mailer)([+._-].*)?$/i;
const MARKETING_DOMAIN = /(^|\.)(mailchimp\.com|mcsv\.net|sendgrid\.net|mailgun\.org|hubspotemail\.net|klaviyomail\.com|constantcontact\.com|campaign-archive\.com|exacttarget\.com|sendinblue\.com|brevo\.com|mailerlite\.com)$/i;
const UPDATES_SUBJECT = /\b(receipt|invoice|order|shipping|shipped|delivery|delivered|tracking|payment|statement|booking|reservation|confirmation|subscription|renewal|bill|refund|itinerary)\b/i;

export interface CategorizeInput {
  fromEmail?: string | null;
  subject?: string | null;
  listUnsubscribe?: string | null;
  precedence?: string | null;
  autoSubmitted?: string | null;
}

export function categorize(m: CategorizeInput): { category: Category; priority: 'high' | 'normal' | 'low' } {
  const email = String(m.fromEmail || '').toLowerCase();
  const [local = '', domain = ''] = email.split('@');
  const subject = String(m.subject || '');
  if (SOCIAL.test(domain)) return { category: 'social', priority: 'low' };
  if (UPDATES_SUBJECT.test(subject) && !m.listUnsubscribe) return { category: 'updates', priority: 'normal' };
  if (m.listUnsubscribe || /bulk|list/i.test(m.precedence || '') || MARKETING_DOMAIN.test(domain) || MARKETING_LOCAL.test(local)) {
    return { category: UPDATES_SUBJECT.test(subject) ? 'updates' : 'promotions', priority: 'low' };
  }
  if (NOTIFY_LOCAL.test(local) || (m.autoSubmitted && !/^no$/i.test(m.autoSubmitted))) return { category: 'notifications', priority: 'low' };
  if (UPDATES_SUBJECT.test(subject)) return { category: 'updates', priority: 'normal' };
  const urgent = /\b(urgent|asap|immediately|action required|deadline|important)\b/i.test(subject);
  return { category: 'primary', priority: urgent ? 'high' : 'normal' };
}

/* ── text / html ───────────────────────────────────────────────────────── */

export function htmlToPlain(html: string): string {
  return sanitizeHtml(html.replace(/<(br|\/p|\/div|\/tr|\/h\d|\/li)[^>]*>/gi, '$&\n'), { allowedTags: [], allowedAttributes: {}, nonTextTags: ['style', 'script', 'head', 'title', 'noscript'] })
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*\n+/g, '\n\n').trim();
}

export function makeSnippet(text: string | null | undefined, html?: string | null): string {
  let t = text || (html ? htmlToPlain(html) : '');
  // drop quoted reply lines
  t = t.split('\n').filter((l) => !/^\s*>/.test(l)).join(' ');
  return t.replace(/\s+/g, ' ').trim().slice(0, 200);
}

const ALLOWED_TAGS = [
  'a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'center', 'code', 'col', 'colgroup', 'dd', 'del', 'div', 'dl', 'dt', 'em',
  'font', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'ins', 'kbd', 'li', 'mark', 'ol', 'p', 'pre', 'q', 's', 'small',
  'span', 'strike', 'strong', 'sub', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul', 'style', 'article', 'section',
  'header', 'footer', 'figure', 'figcaption', 'picture', 'big', 'tt', 'wbr', 'address', 'cite', 'time',
];

/**
 * Sanitizes received HTML for storage: no scripts, forms, iframes, objects or event
 * handlers; links open in a new tab. Remote images are kept (rewritten per request by
 * `prepareHtmlForView`). The frontend still renders it in a sandboxed iframe.
 */
export function sanitizeEmailHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowVulnerableTags: true, // <style> is needed by most HTML mail; scripts are still stripped
    allowedAttributes: {
      '*': ['style', 'class', 'id', 'align', 'valign', 'width', 'height', 'bgcolor', 'color', 'border', 'cellpadding', 'cellspacing', 'dir', 'lang', 'title', 'colspan', 'rowspan', 'face', 'size'],
      a: ['href', 'name', 'target', 'rel'],
      img: ['src', 'alt', 'width', 'height', 'style'],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel', 'cid'],
    allowedSchemesByTag: { img: ['http', 'https', 'cid', 'data'] },
    allowProtocolRelative: false,
    transformTags: {
      a: (tagName, attribs) => ({ tagName, attribs: { ...attribs, target: '_blank', rel: 'noopener noreferrer nofollow' } }),
    },
    nonTextTags: ['script', 'noscript', 'title', 'head', 'textarea', 'option', 'iframe', 'object', 'embed'],
  });
}

/** For display: block remote images unless allowed (`data-src`), and remote CSS urls. */
export function prepareHtmlForView(html: string, allowImages: boolean): string {
  if (allowImages) return html;
  return html
    .replace(/<img\b([^>]*?)\ssrc=(["'])(https?:[^"']*)\2/gi, '<img$1 data-src=$2$3$2 src=""')
    .replace(/url\(\s*(['"]?)https?:[^)]*\)/gi, 'url()');
}

export const hasRemoteImages = (html: string | null | undefined) => !!html && (/<img\b[^>]*\ssrc=["']https?:/i.test(html) || /url\(\s*['"]?https?:/i.test(html));

/** Plain text → minimal HTML. */
export const textToHtml = (t: string) =>
  `<div>${t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</div>`;

export function cleanHeaderValue(v: unknown, max = 998): string {
  return String(v ?? '').replace(/[\r\n]+/g, ' ').slice(0, max);
}
