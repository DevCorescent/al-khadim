/**
 * Compose, undo/schedule send and drafts.
 *
 * POST /send never sends directly: it queues a MailOutbox row with sendAt = now + undo
 * delay (or the scheduled time). The worker (./worker.ts) picks due rows every 5 s,
 * claims each one (queued → sending) so it is delivered once, sends it over the account's
 * SMTP server, APPENDs a copy to Sent (skipped for Gmail, which saves it itself) and keeps
 * a local copy for the UI. With MAIL_DRY_RUN=true, and always for demo accounts, the
 * JSON transport is used instead: the message is only logged (metadata only) and marked sent.
 */
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer';
import type { MailAccount, MailOutbox } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';
import { HttpError } from '../http';
import { deleteUpload, readUpload } from '../storage';
import { accountServerConfig, credentialsFor, friendlyError, isAuthError, isDryRun, smtpTransport } from './connection';
import { appendMessage, mirrorDelete, mirrorFlags } from './sync';
import { loadMailSettings } from './settings';
import { localUid, ownAccount } from './service';
import {
  cleanHeaderValue, computeThreadRoot, htmlToPlain, makeSnippet, parseAddressList, parseMessageIds, sanitizeEmailHtml, threadIdFor,
  validateAddresses, type Addr,
} from './util';

export const MAX_TOTAL_ATTACHMENTS = 35 * 1024 * 1024;
const MAX_RECIPIENTS = 100;
const MAX_HTML = 2 * 1024 * 1024;
const MAX_ATTEMPTS = 3;

export interface ComposePayload {
  to: Addr[]; cc: Addr[]; bcc: Addr[];
  subject: string; html: string; text?: string;
  inReplyTo?: string | null; references?: string | null;
  attachments: string[]; // MailUpload ids
  draftId?: string | null;
  messageId?: string;
}

/** Validates the compose fields shared by send and drafts. `strict` = sending (needs a recipient). */
export async function parseCompose(userId: string, b: any, strict: boolean): Promise<ComposePayload> {
  const to = parseAddressList(b.to), cc = parseAddressList(b.cc), bcc = parseAddressList(b.bcc);
  try {
    for (const [f, l] of [['to', to], ['cc', cc], ['bcc', bcc]] as const) validateAddresses(l, f);
  } catch (e: any) {
    throw new HttpError(400, e.message);
  }
  if (strict && !to.length && !cc.length && !bcc.length) throw new HttpError(400, 'Add at least one recipient');
  if (to.length + cc.length + bcc.length > MAX_RECIPIENTS) throw new HttpError(400, `At most ${MAX_RECIPIENTS} recipients per message`);
  const html = typeof b.html === 'string' ? b.html : '';
  if (html.length > MAX_HTML) throw new HttpError(400, 'The message is too long');
  const text = typeof b.text === 'string' ? b.text.slice(0, MAX_HTML) : undefined;
  const ids: string[] = Array.isArray(b.attachments) ? b.attachments.map((x: any) => String(typeof x === 'object' && x ? x.id : x)) : typeof b.attachments === 'string' && b.attachments ? b.attachments.split(',') : [];
  const uniq = [...new Set(ids.filter(Boolean))].slice(0, 50);
  if (uniq.length) {
    const ups = await prisma.mailUpload.findMany({ where: { id: { in: uniq }, userId }, select: { id: true, size: true } });
    if (ups.length !== uniq.length) throw new HttpError(400, 'An attachment was not found. Upload it again.');
    if (ups.reduce((s, u) => s + u.size, 0) > MAX_TOTAL_ATTACHMENTS) throw new HttpError(400, 'Attachments are limited to 35 MB in total');
  }
  const refs = typeof b.references === 'string' ? b.references : Array.isArray(b.references) ? b.references.join(' ') : null;
  return {
    to, cc, bcc,
    subject: cleanHeaderValue(b.subject, 998),
    html, text,
    inReplyTo: typeof b.inReplyTo === 'string' && b.inReplyTo.trim() ? cleanHeaderValue(b.inReplyTo, 998) : null,
    references: refs ? parseMessageIds(refs).join(' ').slice(0, 8000) || null : null,
    attachments: uniq,
    draftId: typeof b.draftId === 'string' && b.draftId ? b.draftId : null,
  };
}

/* ── queue ─────────────────────────────────────────────────────────────── */
export async function queueSend(userId: string, b: any) {
  const account = await ownAccount(userId, b.accountId);
  if (account.status === 'error' && account.provider !== 'demo') throw new HttpError(400, 'This account needs attention: update its password or sign in again before sending.');
  const payload = await parseCompose(userId, b, true);
  let sendAt: Date;
  if (b.sendAt) {
    sendAt = new Date(String(b.sendAt));
    if (isNaN(sendAt.getTime())) throw new HttpError(400, 'sendAt must be an ISO date');
    if (sendAt.getTime() > Date.now() + 366 * 86_400_000) throw new HttpError(400, 'Messages can be scheduled up to one year ahead');
    if (sendAt.getTime() < Date.now()) sendAt = new Date();
  } else {
    const undo = b.undoSeconds === undefined || b.undoSeconds === null || b.undoSeconds === '' ? 10 : Number(b.undoSeconds);
    if (!Number.isFinite(undo) || undo < 0 || undo > 30) throw new HttpError(400, 'undoSeconds must be between 0 and 30');
    sendAt = new Date(Date.now() + undo * 1000);
  }
  if (payload.draftId) {
    const d = await prisma.mailMessage.findFirst({ where: { id: payload.draftId, accountId: { in: (await prisma.mailAccount.findMany({ where: { userId }, select: { id: true } })).map((a) => a.id) } }, select: { id: true } });
    if (!d) payload.draftId = null;
  }
  const row = await prisma.mailOutbox.create({ data: { accountId: account.id, userId, payload: payload as any, sendAt, status: 'queued' } });
  return { outboxId: row.id, sendAt: row.sendAt };
}

export async function cancelSend(userId: string, id: string) {
  const r = await prisma.mailOutbox.updateMany({ where: { id, userId, status: 'queued' }, data: { status: 'cancelled' } });
  if (r.count) {
    const row = await prisma.mailOutbox.findUnique({ where: { id } });
    return { ok: true, status: 'cancelled', accountId: row?.accountId, payload: row?.payload };
  }
  const row = await prisma.mailOutbox.findFirst({ where: { id, userId } });
  if (!row) throw new HttpError(404, 'Queued message not found');
  if (row.status === 'cancelled') return { ok: true, status: 'cancelled', accountId: row.accountId, payload: row.payload };
  throw new HttpError(409, row.status === 'sending' ? 'The message is being sent and can no longer be cancelled' : `The message was already ${row.status}`, { status: row.status });
}

export async function listOutbox(userId: string) {
  const rows = await prisma.mailOutbox.findMany({
    where: { userId, OR: [{ status: { in: ['queued', 'sending'] } }, { status: 'failed', updatedAt: { gte: new Date(Date.now() - 7 * 86_400_000) } }] },
    orderBy: { sendAt: 'asc' }, take: 200,
  });
  return rows.map((r) => {
    const p: any = r.payload || {};
    return {
      id: r.id, accountId: r.accountId, status: r.status, sendAt: r.sendAt, error: r.error, createdAt: r.createdAt,
      scheduled: r.sendAt.getTime() - r.createdAt.getTime() > 31_000,
      to: p.to || [], cc: p.cc || [], bcc: p.bcc || [], subject: p.subject || '', snippet: makeSnippet(p.text, p.html),
      html: p.html || '', attachments: p.attachments || [], inReplyTo: p.inReplyTo || null, references: p.references || null,
    };
  });
}

/* ── building the MIME message ─────────────────────────────────────────── */
const domainOf = (email: string) => email.split('@')[1] || 'localhost';

async function buildMime(account: MailAccount, p: ComposePayload, opts: { draft?: boolean } = {}) {
  const uploads = p.attachments.length ? await prisma.mailUpload.findMany({ where: { id: { in: p.attachments } } }) : [];
  const attachments = [];
  for (const u of uploads) {
    attachments.push({ filename: u.filename, contentType: u.contentType, content: await readUpload(u.storagePath) });
  }
  const messageId = p.messageId || `<${crypto.randomUUID()}@${domainOf(account.email)}>`;
  const refs = [...parseMessageIds(p.references), ...parseMessageIds(p.inReplyTo)].filter((v, i, a) => a.indexOf(v) === i);
  const mail = {
    from: { name: account.displayName, address: account.email },
    to: p.to.map((a) => ({ name: a.name, address: a.email })),
    cc: p.cc.map((a) => ({ name: a.name, address: a.email })),
    bcc: p.bcc.map((a) => ({ name: a.name, address: a.email })),
    subject: p.subject,
    html: p.html || undefined,
    text: p.text || (p.html ? htmlToPlain(p.html) : ''),
    messageId,
    date: new Date(),
    inReplyTo: p.inReplyTo || undefined,
    references: refs.length ? refs.join(' ') : undefined,
    attachments,
    headers: opts.draft ? {} : { 'X-Mailer': 'Al Khadim Mail' },
    keepBcc: true, // the Sent/Drafts copy keeps Bcc; SMTP uses the envelope
  };
  const raw: Buffer = await new Promise((resolve, reject) => {
    new MailComposer(mail as any).compile().build((err, msg) => (err ? reject(err) : resolve(msg)));
  });
  const envelope = { from: account.email, to: [...p.to, ...p.cc, ...p.bcc].map((a) => a.email) };
  return { raw, messageId, envelope, uploads, refs };
}

/** Local copy of a sent message / draft so it appears immediately (replaced by the synced one). */
async function localCopy(account: MailAccount, folderId: string, p: ComposePayload, messageId: string, refs: string[], flags: { draft: boolean }, uid?: number | null, uploads: { id: string; filename: string; contentType: string; size: number }[] = []) {
  const html = sanitizeEmailHtml(p.html || '');
  const text = p.text || htmlToPlain(p.html || '');
  return prisma.mailMessage.create({
    data: {
      accountId: account.id, folderId, uid: uid ? BigInt(uid) : localUid(), messageId,
      threadId: threadIdFor(computeThreadRoot(messageId, p.inReplyTo || null, refs.join(' ') || null)),
      inReplyTo: p.inReplyTo || null, references: refs.join(' ') || null,
      subject: p.subject, fromName: account.displayName, fromEmail: account.email.toLowerCase(),
      to: p.to as any, cc: p.cc as any, bcc: p.bcc as any, replyTo: [] as any, date: new Date(),
      snippet: makeSnippet(text), size: Buffer.byteLength(html),
      hasAttachments: uploads.length > 0,
      attachments: uploads.map((u) => ({ id: `upload:${u.id}`, filename: u.filename, contentType: u.contentType, size: u.size, inline: false })) as any,
      bodyHtml: html, bodyText: text, bodyFetchedAt: new Date(),
      seen: true, draft: flags.draft, category: 'primary', priority: 'normal',
    },
  });
}

const isGmail = (a: MailAccount) => a.provider === 'google' || /(^|\.)gmail\.com$/i.test(a.imapHost);

/* ── delivery (worker) ─────────────────────────────────────────────────── */
async function deliver(row: MailOutbox) {
  const claim = await prisma.mailOutbox.updateMany({ where: { id: row.id, status: 'queued' }, data: { status: 'sending', attempts: { increment: 1 } } });
  if (!claim.count) return false;
  const account = await prisma.mailAccount.findUnique({ where: { id: row.accountId } });
  if (!account) {
    await prisma.mailOutbox.update({ where: { id: row.id }, data: { status: 'failed', error: 'The account was removed' } });
    return true;
  }
  const p = row.payload as unknown as ComposePayload;
  try {
    const { raw, messageId, envelope, uploads, refs } = await buildMime(account, p);
    const simulated = account.provider === 'demo' || isDryRun();
    if (simulated) {
      const t = nodemailer.createTransport({ jsonTransport: true });
      await t.sendMail({ envelope, raw });
      console.log(`[mail] ${account.provider === 'demo' ? 'demo account' : 'MAIL_DRY_RUN'}: message ${messageId} logged, not delivered (${envelope.to.length} recipient(s)).`);
    } else {
      const creds = await credentialsFor(account);
      const t = smtpTransport(accountServerConfig(account).smtp, creds);
      try { await t.sendMail({ envelope, raw }); } finally { t.close(); }
    }

    // Sent copy: APPEND to the server (not for Gmail / dry-run / demo) + local copy right away.
    const sent = await prisma.mailFolder.findFirst({ where: { accountId: account.id, specialUse: 'sent' } });
    if (sent) {
      let uid: number | null = null;
      if (!simulated && !isGmail(account)) {
        uid = await appendMessage(account, sent.path, raw, ['\\Seen']).catch((e) => {
          console.warn(`[mail] could not save a copy to Sent: ${String(e?.code || e?.message).slice(0, 100)}`);
          return null;
        });
      }
      await localCopy(account, sent.id, { ...p, messageId }, messageId, refs, { draft: false }, uid, uploads);
    }

    // Mark the replied-to message as answered.
    if (p.inReplyTo) {
      const orig = await prisma.mailMessage.findMany({ where: { accountId: account.id, messageId: p.inReplyTo }, include: { folder: true } });
      if (orig.length) {
        await prisma.mailMessage.updateMany({ where: { id: { in: orig.map((o) => o.id) } }, data: { answered: true } });
        if (account.provider !== 'demo' && !isDryRun()) {
          for (const o of orig) mirrorFlags(account, o.folder.path, [o.uid], '\\Answered', true).catch(() => {});
        }
      }
    }

    // The draft it was written from is no longer needed.
    if (p.draftId) await removeDraft(account, p.draftId).catch(() => {});
    for (const u of uploads) await deleteUpload(u.storagePath);
    if (uploads.length) await prisma.mailUpload.deleteMany({ where: { id: { in: uploads.map((u) => u.id) } } });

    await prisma.mailOutbox.update({
      where: { id: row.id },
      // The Sent copy has the content now; keep only what the outbox list needs.
      data: { status: 'sent', sentAt: new Date(), error: null, payload: { to: p.to, cc: p.cc, bcc: p.bcc, subject: p.subject, messageId, attachments: [] } as any },
    });
    return true;
  } catch (err: any) {
    const auth = isAuthError(err);
    const attempts = row.attempts + 1;
    const final = auth || attempts >= MAX_ATTEMPTS;
    await prisma.mailOutbox.update({
      where: { id: row.id },
      data: final
        ? { status: 'failed', error: friendlyError(err, 'smtp') }
        : { status: 'queued', error: friendlyError(err, 'smtp'), sendAt: new Date(Date.now() + attempts * 60_000) },
    });
    if (auth) await prisma.mailAccount.update({ where: { id: account.id }, data: { status: 'error', lastError: friendlyError(err, 'smtp') } }).catch(() => {});
    console.warn(`[mail] send failed (outbox ${row.id}, attempt ${attempts}): ${auth ? 'authentication failed' : String(err?.code || err?.message).slice(0, 120)}`);
    return true;
  }
}

const gO = globalThis as unknown as { __akMailOutboxBusy?: boolean };

export async function processOutbox(): Promise<number> {
  if (gO.__akMailOutboxBusy) return 0;
  gO.__akMailOutboxBusy = true;
  let n = 0;
  try {
    // A row stuck in "sending" (process died mid-send) goes back to the queue after 10 minutes.
    await prisma.mailOutbox.updateMany({ where: { status: 'sending', updatedAt: { lt: new Date(Date.now() - 10 * 60_000) } }, data: { status: 'queued' } });
    const due = await prisma.mailOutbox.findMany({ where: { status: 'queued', sendAt: { lte: new Date() } }, orderBy: { sendAt: 'asc' }, take: 20 });
    for (const row of due) if (await deliver(row)) n++;
  } finally {
    gO.__akMailOutboxBusy = false;
  }
  return n;
}

/* ── drafts ────────────────────────────────────────────────────────────── */
async function draftsFolder(account: MailAccount) {
  const f = await prisma.mailFolder.findFirst({ where: { accountId: account.id, specialUse: 'drafts' } });
  if (!f) throw new HttpError(400, 'This account has no Drafts folder');
  return f;
}

async function appendDraft(account: MailAccount, folderPath: string, p: ComposePayload, messageId: string) {
  if (account.provider === 'demo') return null;
  const { raw } = await buildMime(account, { ...p, messageId }, { draft: true });
  return appendMessage(account, folderPath, raw, ['\\Draft', '\\Seen']).catch((e) => {
    console.warn(`[mail] draft not saved on the server: ${String(e?.code || e?.message).slice(0, 100)}`);
    return null;
  });
}

async function draftUploads(ids: string[]) {
  return ids.length ? prisma.mailUpload.findMany({ where: { id: { in: ids } }, select: { id: true, filename: true, contentType: true, size: true } }) : [];
}

export async function createDraft(userId: string, b: any) {
  const account = await ownAccount(userId, b.accountId);
  const folder = await draftsFolder(account);
  const p = await parseCompose(userId, b, false);
  const messageId = `<${crypto.randomUUID()}@${domainOf(account.email)}>`;
  const uid = await appendDraft(account, folder.path, p, messageId);
  const refs = [...parseMessageIds(p.references), ...parseMessageIds(p.inReplyTo)];
  const row = await localCopy(account, folder.id, p, messageId, refs, { draft: true }, uid, await draftUploads(p.attachments));
  return { id: row.id, accountId: account.id, messageId };
}

export async function updateDraft(userId: string, id: string, b: any) {
  const old = await prisma.mailMessage.findFirst({ where: { id, account: { userId }, folder: { specialUse: 'drafts' } }, include: { account: true, folder: true } });
  if (!old) throw new HttpError(404, 'Draft not found');
  const account = b.accountId && b.accountId !== old.accountId ? await ownAccount(userId, b.accountId) : old.account;
  const folder = account.id === old.accountId ? old.folder : await draftsFolder(account);
  const p = await parseCompose(userId, b, false);
  const messageId = `<${crypto.randomUUID()}@${domainOf(account.email)}>`;
  const uid = await appendDraft(account, folder.path, p, messageId);
  if (old.account.provider !== 'demo' && old.uid > BigInt(0)) mirrorDelete(old.account, old.folder.path, [old.uid]).catch(() => {});
  await prisma.mailMessage.delete({ where: { id: old.id } });
  const refs = [...parseMessageIds(p.references), ...parseMessageIds(p.inReplyTo)];
  const row = await localCopy(account, folder.id, p, messageId, refs, { draft: true }, uid, await draftUploads(p.attachments));
  return { id: row.id, accountId: account.id, messageId };
}

async function removeDraft(account: MailAccount, id: string) {
  const d = await prisma.mailMessage.findFirst({ where: { id, accountId: account.id }, include: { folder: true } });
  if (!d) return;
  await prisma.mailMessage.delete({ where: { id: d.id } });
  if (account.provider !== 'demo' && d.uid > BigInt(0)) await mirrorDelete(account, d.folder.path, [d.uid]).catch(() => {});
}

export async function deleteDraft(userId: string, id: string) {
  const d = await prisma.mailMessage.findFirst({ where: { id, account: { userId }, folder: { specialUse: 'drafts' } }, include: { account: true } });
  if (!d) throw new HttpError(404, 'Draft not found');
  await removeDraft(d.account, d.id);
  return { ok: true };
}

/** Compose uploads older than a day that were never sent. */
export async function cleanupStaleUploads() {
  const stale = await prisma.mailUpload.findMany({ where: { createdAt: { lt: new Date(Date.now() - 24 * 3600_000) } }, take: 200 });
  // keep uploads still referenced by a queued send or a draft
  const queued = await prisma.mailOutbox.findMany({ where: { status: { in: ['queued', 'sending'] } }, select: { payload: true } });
  const inUse = new Set(queued.flatMap((q: any) => (q.payload?.attachments as string[]) || []));
  const drafts = await prisma.mailMessage.findMany({ where: { draft: true, hasAttachments: true }, select: { attachments: true } });
  for (const d of drafts) for (const a of (d.attachments as any[]) || []) if (typeof a?.id === 'string' && a.id.startsWith('upload:')) inUse.add(a.id.slice(7));
  for (const u of stale) {
    if (inUse.has(u.id)) continue;
    await deleteUpload(u.storagePath);
    await prisma.mailUpload.delete({ where: { id: u.id } }).catch(() => {});
  }
}

export { loadMailSettings };
