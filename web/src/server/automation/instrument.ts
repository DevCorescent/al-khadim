/**
 * Final processing of an outgoing email body before it is queued:
 *   1. bare fragments get the branded frame (so every email looks the same),
 *   2. marketing mail gets an unsubscribe footer (unless the body already links
 *      to the unsubscribe URL via {{unsubscribeUrl}}),
 *   3. links are rewritten through the signed click tracker and an open pixel
 *      is appended.
 */
import { isFullHtmlDocument, wrapEmailHtml } from '@/lib/email/render';
import type { EmailTheme } from '@/lib/email/theme';
import { clickTrackingUrl, openPixelUrl, publicBase } from './links';

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function insertBeforeBodyEnd(html: string, snippet: string): string {
  const idx = html.search(/<\/body>/i);
  return idx === -1 ? html + snippet : html.slice(0, idx) + snippet + html.slice(idx);
}

export function ensureDocument(html: string, theme: EmailTheme, subject: string): string {
  if (!html) return html;
  return isFullHtmlDocument(html) ? html : wrapEmailHtml(html, theme, { assetBase: publicBase(), subject });
}

export function unsubscribeFooterHtml(url: string, theme: EmailTheme): string {
  const brand = esc(theme.brandName || 'Al Khadim');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${theme.background}"><tr>
<td align="center" style="padding:0 16px 28px;font-family:${theme.fontFamily};font-size:11px;line-height:1.6;color:#8A9599">
You are receiving this email because you are in touch with ${brand}.<br/>
<a href="${esc(url)}" style="color:#8A9599;text-decoration:underline">Unsubscribe</a> from marketing emails at any time.
</td></tr></table>`;
}

/** Adds the unsubscribe footer unless the body already contains that exact link. */
export function withUnsubscribeFooter(html: string, url: string, theme: EmailTheme): string {
  if (html.includes(url) || html.includes(esc(url))) return html;
  return insertBeforeBodyEnd(html, unsubscribeFooterHtml(url, theme));
}

const SKIP_TRACKING = /\/unsubscribe|\/api\/email\/t\//i;

/** Rewrites http(s) links through the click tracker and appends the open pixel. */
export function instrumentHtml(html: string, token: string, { clicks = true, opens = true } = {}): string {
  let out = html;
  if (clicks) {
    out = out.replace(/(<a\b[^>]*?\bhref\s*=\s*)(["'])(.*?)\2/gi, (m, pre: string, q: string, rawHref: string) => {
      const href = rawHref.replace(/&amp;/g, '&').trim();
      if (!/^https?:\/\//i.test(href) || SKIP_TRACKING.test(href)) return m;
      return `${pre}${q}${esc(clickTrackingUrl(token, href))}${q}`;
    });
  }
  if (opens) {
    out = insertBeforeBodyEnd(out,
      `<img src="${esc(openPixelUrl(token))}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0;opacity:0" />`);
  }
  return out;
}
