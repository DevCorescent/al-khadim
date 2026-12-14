import type { ComposeDraft } from '@/lib/mail/store';
import type { Address, FullMessage, MailAccount } from '@/lib/mail/types';
import { addrList, displayName, escapeHtml, fullDate, textToHtml } from '@/lib/mail/format';

const prefix = (p: string, s: string) => (new RegExp(`^${p}:`, 'i').test(s.trim()) ? s.trim() : `${p}: ${s.trim()}`);

function quote(m: FullMessage) {
  const who = `${escapeHtml(displayName(m))} &lt;${escapeHtml(m.fromEmail)}&gt;`;
  const body = m.bodyHtml || textToHtml(m.bodyText || '');
  return `<p><br></p><p><br></p><div class="ak-quote"><p style="color:#64748b">On ${escapeHtml(fullDate(m.date))}, ${who} wrote:</p><blockquote style="margin:0 0 0 .8ex;border-left:2px solid #cbd5e1;padding-left:1ex">${body}</blockquote></div>`;
}

function forwardBlock(m: FullMessage) {
  const rows = [
    ['From', `${displayName(m)} <${m.fromEmail}>`], ['Date', fullDate(m.date)], ['Subject', m.subject || ''], ['To', addrList(m.to)],
    ...(m.cc?.length ? [['Cc', addrList(m.cc)]] : []),
  ];
  return `<p><br></p><p><br></p><div class="ak-quote"><p style="color:#64748b">---------- Forwarded message ----------<br>${rows.map(([k, v]) => `${k}: ${escapeHtml(v)}`).join('<br>')}</p>${m.bodyHtml || textToHtml(m.bodyText || '')}</div>`;
}

/** Builds the compose draft for reply / reply all / forward of `m`. */
export function replyDraft(m: FullMessage, mode: 'reply' | 'replyAll' | 'forward', accounts: MailAccount[], bodyHtml = ''): Partial<ComposeDraft> {
  const account = accounts.find((a) => a.id === m.accountId);
  const mine = new Set(accounts.map((a) => a.email.toLowerCase()));
  const fromMe = mine.has(m.fromEmail.toLowerCase());
  const replyTarget: Address[] = m.replyTo?.length ? m.replyTo : fromMe ? m.to : [{ name: m.fromName, email: m.fromEmail }];
  const refs = [m.references || m.headers?.references, m.messageId].filter(Boolean).join(' ').trim() || undefined;

  if (mode === 'forward') {
    return {
      mode, accountId: account?.id, subject: prefix('Fwd', m.subject || ''), html: `${bodyHtml}${forwardBlock(m)}`, replyToMessageId: m.id,
      attachments: (m.attachments || []).filter((a) => !a.inline).map((a) => ({ id: `fwd:${m.id}:${a.id}`, filename: a.filename, size: a.size, contentType: a.contentType })),
    };
  }
  let to = replyTarget;
  let cc: Address[] = [];
  if (mode === 'replyAll') {
    const seen = new Set<string>([...mine, ...to.map((a) => a.email.toLowerCase())]);
    const others = [...(fromMe ? [] : m.to || []), ...(m.cc || [])].filter((a) => {
      const k = a.email.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k); return true;
    });
    cc = others;
  }
  return {
    mode, accountId: account?.id, to, cc, subject: prefix('Re', m.subject || ''), html: `${bodyHtml}${quote(m)}`,
    inReplyTo: m.messageId || undefined, references: refs, replyToMessageId: m.id,
  };
}
