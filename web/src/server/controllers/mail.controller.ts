/**
 * Professional mailbox API (/api/mail/**). Contract: docs/mail/CONTRACT.md.
 *
 * Every endpoint needs staff auth + `mailbox:view` (adding accounts: `mailbox:connect`) and
 * works only on the caller's OWN accounts: another user's account / message / draft id is a
 * 404, for every role including Super Admin. Admins only get metadata (GET /admin/usage).
 *
 * Request bodies of /api/mail/* are never written to the audit log (see auditBody in
 * ../http.ts); connect / disconnect / send are audited at the request level, and the noisy
 * per-message calls (actions, drafts, uploads, AI) are not audited at all.
 */
import path from 'path';
import { randomUUID } from 'crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireStaff } from '../auth';
import { hasPermission, requirePermission } from '../permissions';
import { body, handler, HttpError, json, query } from '../http';
import { annotateAudit } from '../audit/context';
import { rateLimit } from '../rateLimit';
import { seal } from '../utils/secretBox';
import { putUpload, readUpload } from '../storage';
import { PROVIDERS, PROVIDER_KEYS, detectProvider, domainOf, providerByKey, settingsFor } from '../mail/presets';
import { credentialsFor, friendlyError, testConnection, type Credentials, type ServerConfig } from '../mail/connection';
import {
  ACCOUNT_COLORS, ACTIONS, applyAction, listItem, listMessages, LIST_SELECT, mailCounts, messageHeaders, ownAccount, ownAccountIds,
  ownMessage, serializeAccount, type MailAction,
} from '../mail/service';
import { downloadAttachment, fetchBody, queueSync } from '../mail/sync';
import { cancelSend, createDraft, deleteDraft, listOutbox, queueSend, updateDraft, MAX_TOTAL_ATTACHMENTS } from '../mail/outbox';
import { loadMailSettings, oauthConfigured, saveMailSettings, shapeSettings, webUrl } from '../mail/settings';
import { authorizeUrl, exchangeCode, OAuthError, verifyState, type OAuthProvider } from '../mail/oauth';
import * as ai from '../mail/ai';
import { hasRemoteImages, isEmailAddr, prepareHtmlForView } from '../mail/util';

const view = (req: NextRequest) => requirePermission(req, 'mailbox', 'view');
const connect = (req: NextRequest) => requirePermission(req, 'mailbox', 'connect');
const quiet = () => annotateAudit({ skip: true });

const testLimiter = rateLimit({ name: 'mail-test', windowMs: 10 * 60_000, max: 30, message: 'Too many connection attempts. Please wait a few minutes.' });
const aiLimiter = rateLimit({ name: 'mail-ai', windowMs: 60 * 60_000, max: 200 });

/* ── providers & detection ─────────────────────────────────────────────── */

export const providers = handler(async (req) => {
  await view(req);
  const oauth = oauthConfigured(await loadMailSettings());
  return json(PROVIDERS.map((p) => ({
    ...p,
    oauthConfigured: p.auth.includes('oauth_google') ? oauth.google : p.auth.includes('oauth_microsoft') ? oauth.microsoft : false,
  })));
});

export const detect = handler(async (req) => {
  await view(req);
  quiet();
  const { email } = await body(req);
  if (typeof email !== 'string' || !isEmailAddr(email.trim().toLowerCase())) throw new HttpError(400, 'Enter a valid email address');
  const r = await detectProvider(email);
  if (!r) throw new HttpError(400, 'Enter a valid email address');
  const oauth = oauthConfigured(await loadMailSettings());
  const p = r.provider ? providerByKey(r.provider) : null;
  return json({ ...r, name: p?.name ?? null, logo: p?.logo ?? null, help: p?.help ?? providerByKey('cpanel')!.help, oauthConfigured: { ...oauth } });
});

/* ── accounts ──────────────────────────────────────────────────────────── */

function parseServers(b: any, fallback?: ServerConfig): Pick<ServerConfig, 'imap' | 'smtp'> {
  const port = (v: any, f?: number) => {
    const n = v === undefined || v === null || v === '' ? f : Number(v);
    if (!Number.isInteger(n) || n! < 1 || n! > 65535) throw new HttpError(400, 'Port must be between 1 and 65535');
    return n!;
  };
  const host = (v: any, f?: string) => {
    const h = String(v ?? f ?? '').trim().toLowerCase();
    if (!h || h.length > 253 || !/^[a-z0-9.-]+$/.test(h) || h.includes('<')) throw new HttpError(400, 'Enter a valid server host name');
    return h;
  };
  const i = b?.imap || {}, s = b?.smtp || {};
  const imapSecure = i.secure === undefined ? fallback?.imap.secure ?? true : i.secure === true || i.secure === 'ssl' || i.secure === 'true';
  const smtpSecureRaw = s.secure === undefined ? fallback?.smtp.secure ?? 'ssl' : s.secure;
  const smtpSecure: 'ssl' | 'starttls' = smtpSecureRaw === 'starttls' || smtpSecureRaw === false || smtpSecureRaw === 'false' ? 'starttls' : 'ssl';
  return {
    imap: { host: host(i.host, fallback?.imap.host), port: port(i.port, fallback?.imap.port ?? 993), secure: imapSecure },
    smtp: { host: host(s.host, fallback?.smtp.host), port: port(s.port, fallback?.smtp.port ?? 465), secure: smtpSecure },
  };
}

const cleanEmail = (v: unknown) => {
  const e = String(v ?? '').trim().toLowerCase();
  if (!isEmailAddr(e)) throw new HttpError(400, 'Enter a valid email address');
  return e;
};
const cleanPassword = (v: unknown, required: boolean) => {
  if (v === undefined || v === null || v === '') {
    if (required) throw new HttpError(400, 'Password is required');
    return null;
  }
  if (typeof v !== 'string' || v.length > 1024) throw new HttpError(400, 'Invalid password');
  return v;
};
const cleanColor = (v: unknown) => {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v)) throw new HttpError(400, 'color must be a hex colour like #C3A16A');
  return v;
};
const cleanSignature = (v: unknown) => (v === undefined ? undefined : v === null || v === '' ? null : String(v).slice(0, 20_000));

export const listAccounts = handler(async (req) => {
  const user = await view(req);
  const accounts = await prisma.mailAccount.findMany({ where: { userId: user.id }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] });
  const counts = await mailCounts(user.id);
  return json(accounts.map((a) => serializeAccount(a, counts.accounts[a.id]?.unread || 0)));
});

export const testAccount = handler(async (req) => {
  testLimiter(req);
  const user = await connect(req);
  const b = await body(req);
  let creds: Credentials;
  let fallback: ServerConfig | undefined;
  const email = cleanEmail(b.email ?? undefined);
  const password = cleanPassword(b.password, !b.accountId);
  if (b.accountId && !password) {
    const acc = await ownAccount(user.id, b.accountId);
    if (acc.provider === 'demo') return json({ ok: true, imap: { ok: true }, smtp: { ok: true }, demo: true });
    creds = await credentialsFor(acc).catch((e) => { throw new HttpError(400, friendlyError(e)); });
    fallback = { email: acc.email, username: acc.username, imap: { host: acc.imapHost, port: acc.imapPort, secure: acc.imapSecure }, smtp: { host: acc.smtpHost, port: acc.smtpPort, secure: acc.smtpSecure as any } };
    if (b.username) creds = { ...creds, user: String(b.username).trim() } as Credentials;
  } else {
    creds = { user: String(b.username || email).trim().slice(0, 320), pass: password! };
  }
  const servers = parseServers(b, fallback);
  const result = await testConnection({ email, username: creds.user, ...servers }, creds);
  return json(result);
});

export const createAccount = handler(async (req) => {
  testLimiter(req);
  const user = await connect(req);
  const b = await body(req);
  const email = cleanEmail(b.email);
  const provider = String(b.provider || 'custom');
  if (!PROVIDER_KEYS.has(provider)) throw new HttpError(400, 'Unknown provider');
  const p = providerByKey(provider)!;
  if (!p.auth.includes('password')) throw new HttpError(400, `${p.name} needs "Sign in with ${provider === 'microsoft' ? 'Microsoft' : 'Google'}"`);
  const password = cleanPassword(b.password, true)!;
  const username = String(b.username || email).trim().slice(0, 320);
  const preset = settingsFor(p, domainOf(email) || '');
  const servers = parseServers(b, p.imap.host ? { email, username, ...preset } as ServerConfig : undefined);
  const displayName = String(b.displayName || user.name || email).trim().slice(0, 120) || email;
  if (await prisma.mailAccount.findFirst({ where: { userId: user.id, email } })) throw new HttpError(409, 'This mailbox is already connected');

  const test = await testConnection({ email, username, ...servers }, { user: username, pass: password });
  if (!test.ok) throw new HttpError(400, test.imap.error || test.smtp.error || 'Connection failed', { test });

  const count = await prisma.mailAccount.count({ where: { userId: user.id } });
  const account = await prisma.mailAccount.create({
    data: {
      userId: user.id, email, displayName, color: cleanColor(b.color) || ACCOUNT_COLORS[count % ACCOUNT_COLORS.length], provider, authType: 'password',
      imapHost: servers.imap.host, imapPort: servers.imap.port, imapSecure: servers.imap.secure,
      smtpHost: servers.smtp.host, smtpPort: servers.smtp.port, smtpSecure: servers.smtp.secure,
      username, secretSealed: seal(password), signatureHtml: cleanSignature(b.signatureHtml) ?? null, isDefault: count === 0, status: 'active',
    },
  });
  annotateAudit({ action: 'CONNECT', module: 'mail', entity: 'MailAccount', entityId: account.id, summary: `Connected mailbox ${email} (${p.name})` });
  queueSync(account.id, true);
  return json(serializeAccount(account), 201);
});

export const updateAccount = handler<{ id: string }>(async (req, { params }) => {
  const user = await view(req);
  const acc = await ownAccount(user.id, params.id);
  const b = await body(req);
  const data: any = {};
  if (b.displayName !== undefined) {
    const d = String(b.displayName || '').trim().slice(0, 120);
    if (!d) throw new HttpError(400, 'displayName cannot be empty');
    data.displayName = d;
  }
  const color = cleanColor(b.color);
  if (color) data.color = color;
  if (b.signatureHtml !== undefined) data.signatureHtml = cleanSignature(b.signatureHtml);
  if (b.status !== undefined) {
    if (!['active', 'paused'].includes(b.status)) throw new HttpError(400, 'status must be active or paused');
    data.status = b.status;
    if (b.status === 'active') data.lastError = null;
  }
  const password = cleanPassword(b.password, false);
  const serversChanged = b.imap !== undefined || b.smtp !== undefined || b.username !== undefined;
  if ((password || serversChanged) && acc.provider !== 'demo') {
    if (acc.authType !== 'password' && password) throw new HttpError(400, 'This account signs in with OAuth; reconnect it instead of setting a password');
    const fallback: ServerConfig = { email: acc.email, username: acc.username, imap: { host: acc.imapHost, port: acc.imapPort, secure: acc.imapSecure }, smtp: { host: acc.smtpHost, port: acc.smtpPort, secure: acc.smtpSecure as any } };
    const servers = parseServers(b, fallback);
    const username = b.username !== undefined ? String(b.username || acc.email).trim().slice(0, 320) : acc.username;
    let creds: Credentials;
    try {
      creds = password ? { user: username, pass: password } : { ...(await credentialsFor(acc)), user: username } as Credentials;
    } catch (e) {
      throw new HttpError(400, friendlyError(e));
    }
    const test = await testConnection({ email: acc.email, username, ...servers }, creds);
    if (!test.ok) throw new HttpError(400, test.imap.error || test.smtp.error || 'Connection failed', { test });
    Object.assign(data, {
      username, imapHost: servers.imap.host, imapPort: servers.imap.port, imapSecure: servers.imap.secure,
      smtpHost: servers.smtp.host, smtpPort: servers.smtp.port, smtpSecure: servers.smtp.secure,
      ...(password ? { secretSealed: seal(password) } : {}), status: 'active', lastError: null,
    });
    annotateAudit({ action: 'UPDATE', module: 'mail', entity: 'MailAccount', entityId: acc.id, summary: `Updated the connection of mailbox ${acc.email}` });
  }
  if (b.isDefault === true) {
    await prisma.mailAccount.updateMany({ where: { userId: user.id, id: { not: acc.id } }, data: { isDefault: false } });
    data.isDefault = true;
  }
  const updated = await prisma.mailAccount.update({ where: { id: acc.id }, data });
  if (data.status === 'active' && acc.status !== 'active') queueSync(acc.id, true);
  return json(serializeAccount(updated));
});

export const deleteAccount = handler<{ id: string }>(async (req, { params }) => {
  const user = await view(req);
  const acc = await ownAccount(user.id, params.id);
  await prisma.mailAccount.delete({ where: { id: acc.id } });
  if (acc.isDefault) {
    const next = await prisma.mailAccount.findFirst({ where: { userId: user.id }, orderBy: { createdAt: 'asc' } });
    if (next) await prisma.mailAccount.update({ where: { id: next.id }, data: { isDefault: true } });
  }
  annotateAudit({ action: 'DISCONNECT', module: 'mail', entity: 'MailAccount', entityId: acc.id, summary: `Disconnected mailbox ${acc.email}` });
  return json({ ok: true });
});

export const syncNow = handler<{ id: string }>(async (req, { params }) => {
  const user = await view(req);
  quiet();
  const acc = await ownAccount(user.id, params.id);
  if (acc.provider !== 'demo') queueSync(acc.id, acc.status === 'error' ? false : true);
  return json({ queued: true });
});

/* ── folders & labels ──────────────────────────────────────────────────── */

const FOLDER_ORDER = ['inbox', 'drafts', 'sent', 'archive', 'all', 'junk', 'trash'];

export const folders = handler(async (req) => {
  const user = await view(req);
  const q = query(req);
  const ids = q.accountId ? [(await ownAccount(user.id, q.accountId)).id] : await ownAccountIds(user.id);
  const rows = await prisma.mailFolder.findMany({ where: { accountId: { in: ids } }, orderBy: { path: 'asc' } });
  const now = new Date();
  const [total, unread] = await Promise.all([
    prisma.mailMessage.groupBy({ by: ['folderId'], where: { accountId: { in: ids } }, _count: { _all: true } }),
    prisma.mailMessage.groupBy({ by: ['folderId'], where: { accountId: { in: ids }, seen: false, OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: now } }] }, _count: { _all: true } }),
  ]);
  const t = new Map(total.map((g) => [g.folderId, g._count._all]));
  const u = new Map(unread.map((g) => [g.folderId, g._count._all]));
  const rank = (s: string | null) => (s ? (FOLDER_ORDER.indexOf(s) + 1 || 50) : 100);
  rows.sort((a, b) => (a.accountId === b.accountId ? rank(a.specialUse) - rank(b.specialUse) || a.path.localeCompare(b.path) : 0));
  return json(rows.map((f) => ({
    id: f.id, accountId: f.accountId, path: f.path, name: f.name, delimiter: f.delimiter, specialUse: f.specialUse,
    unreadCount: u.get(f.id) || 0, totalCount: Math.max(t.get(f.id) || 0, f.totalCount),
  })));
});

export const labels = handler(async (req) => {
  const user = await view(req);
  const rows = await prisma.mailLabel.findMany({ where: { userId: user.id }, orderBy: { name: 'asc' } });
  return json(rows.map((l) => ({ id: l.id, name: l.name, color: l.color })));
});

export const createLabel = handler(async (req) => {
  const user = await view(req);
  quiet();
  const b = await body(req);
  const name = String(b.name || '').trim().slice(0, 50);
  if (!name) throw new HttpError(400, 'name is required');
  const color = cleanColor(b.color) || '#64748b';
  const l = await prisma.mailLabel.upsert({ where: { userId_name: { userId: user.id, name } }, create: { userId: user.id, name, color }, update: { color } });
  return json({ id: l.id, name: l.name, color: l.color }, 201);
});

export const deleteLabel = handler<{ id: string }>(async (req, { params }) => {
  const user = await view(req);
  quiet();
  const l = await prisma.mailLabel.findFirst({ where: { id: params.id, userId: user.id } });
  if (!l) throw new HttpError(404, 'Label not found');
  await prisma.mailLabel.delete({ where: { id: l.id } });
  const ids = await ownAccountIds(user.id);
  const tagged = await prisma.mailMessage.findMany({ where: { accountId: { in: ids }, labels: { has: l.name } }, select: { id: true, labels: true } });
  for (const m of tagged) await prisma.mailMessage.update({ where: { id: m.id }, data: { labels: m.labels.filter((x) => x !== l.name) } });
  return json({ ok: true });
});

/* ── messages ──────────────────────────────────────────────────────────── */

export const listMessagesRoute = handler(async (req) => {
  const user = await view(req);
  return json(await listMessages(user.id, query(req)));
});

async function crmMatch(user: Awaited<ReturnType<typeof view>>, email: string | null) {
  if (!email) return {};
  const out: any = {};
  const insensitive = { equals: email, mode: 'insensitive' as const };
  if (await hasPermission(user, 'clients', 'view')) {
    const contact = await prisma.clientContact.findFirst({ where: { email: insensitive }, select: { id: true, name: true, designation: true, client: { select: { id: true, companyName: true } } } });
    if (contact) {
      out.contact = { id: contact.id, name: contact.name, designation: contact.designation, clientId: contact.client.id };
      out.client = { id: contact.client.id, name: contact.client.companyName };
    } else {
      const client = await prisma.client.findFirst({ where: { email: insensitive }, select: { id: true, companyName: true } });
      if (client) out.client = { id: client.id, name: client.companyName };
    }
  }
  if (await hasPermission(user, 'candidates', 'view')) {
    const c = await prisma.candidate.findFirst({ where: { email: insensitive }, select: { id: true, firstName: true, lastName: true, status: true } });
    if (c) out.candidate = { id: c.id, name: `${c.firstName} ${c.lastName}`.trim(), status: c.status };
  }
  return out;
}

export const getMessage = handler<{ id: string }>(async (req, { params }) => {
  const user = await view(req);
  const q = query(req);
  let m = await ownMessage(user.id, params.id);
  let bodyError: string | null = null;
  if (!m.bodyFetchedAt && m.account.provider !== 'demo' && m.uid > BigInt(0)) {
    try {
      const b = await fetchBody(m.account, m);
      if (b) m = { ...m, bodyHtml: b.html, bodyText: b.text, bodyFetchedAt: new Date() };
      else bodyError = 'This message is no longer on the server.';
    } catch (e: any) {
      bodyError = friendlyError(e);
    }
  }
  if (!m.seen && q.peek !== '1') {
    await applyAction(user.id, [m.id], 'read', null);
    m = { ...m, seen: true };
  }
  const accountIds = await ownAccountIds(user.id);
  const thread = await prisma.mailMessage.findMany({
    where: { threadId: m.threadId, accountId: { in: accountIds }, folder: { OR: [{ specialUse: null }, { specialUse: { notIn: ['trash', 'junk'] } }] } },
    select: LIST_SELECT, orderBy: { date: 'asc' }, take: 100,
  });
  const allowImages = q.images === '1';
  const html = m.bodyHtml ? prepareHtmlForView(m.bodyHtml, allowImages) : null;
  return json({
    ...listItem(m, thread.length || 1),
    folderId: m.folderId, folder: { id: m.folder.id, name: m.folder.name, specialUse: m.folder.specialUse },
    cc: m.cc, bcc: m.bcc, replyTo: m.replyTo, messageId: m.messageId, inReplyTo: m.inReplyTo, references: m.references,
    bodyHtml: html, bodyText: m.bodyText, bodyError, remoteImages: hasRemoteImages(m.bodyHtml), imagesShown: allowImages,
    attachments: m.attachments, headers: messageHeaders(m), listUnsubscribe: m.listUnsubscribe,
    aiSummary: m.aiSummary, account: { id: m.account.id, email: m.account.email, displayName: m.account.displayName, color: m.account.color },
    thread: thread.map((t) => listItem(t, thread.length)),
    crm: await crmMatch(user, m.fromEmail),
  });
});

/** Small placeholder files for demo attachments (there is no server to download from). */
function demoFile(filename: string, contentType: string): Buffer {
  if (contentType === 'application/pdf') {
    const text = `Demo attachment: ${filename.replace(/[()\\]/g, '')}`;
    const stream = `BT /F1 14 Tf 72 720 Td (${text}) Tj ET`;
    const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
    let pdf = '%PDF-1.4\n';
    const offs: number[] = [];
    objs.forEach((o, i) => { offs.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const x = pdf.length;
    pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
    return Buffer.from(pdf);
  }
  if (contentType.startsWith('image/')) return Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  return Buffer.from(`Demo attachment "${filename}". Demo mailboxes have no real files.\n`);
}

const INLINE_SAFE = /^(image\/(png|jpe?g|gif|webp)|application\/pdf|text\/plain)$/i;

function fileResponse(data: Buffer, filename: string, contentType: string, inline: boolean) {
  const ct = INLINE_SAFE.test(contentType) ? contentType : 'application/octet-stream';
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return new NextResponse(new Uint8Array(data), {
    headers: {
      'Content-Type': ct,
      'Content-Length': String(data.length),
      'Content-Disposition': `${inline && INLINE_SAFE.test(contentType) ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
      'Cache-Control': 'private, no-store',
    },
  });
}

export const attachment = handler<{ id: string; attId: string }>(async (req, { params }) => {
  const user = await view(req);
  const m = await ownMessage(user.id, params.id);
  const attId = decodeURIComponent(params.attId);
  const inline = query(req).inline === '1';
  const meta = ((m.attachments as any[]) || []).find((a) => a?.id === attId);
  if (!meta) throw new HttpError(404, 'Attachment not found');
  if (attId.startsWith('upload:')) {
    const up = await prisma.mailUpload.findFirst({ where: { id: attId.slice(7), userId: user.id } });
    if (!up) throw new HttpError(404, 'Attachment not found');
    return fileResponse(await readUpload(up.storagePath), up.filename, up.contentType, inline);
  }
  if (m.account.provider === 'demo') return fileResponse(demoFile(meta.filename, meta.contentType), meta.filename, meta.contentType, inline);
  const max = (await loadMailSettings()).maxAttachmentMb * 1024 * 1024 * 2; // received mail can exceed our upload limit
  let file;
  try {
    file = await downloadAttachment(m.account, m, attId, Math.max(max, 50 * 1024 * 1024));
  } catch (e: any) {
    throw new HttpError(502, friendlyError(e));
  }
  if (!file) throw new HttpError(404, 'Attachment not found on the server');
  return fileResponse(file.data, meta.filename || file.filename || 'attachment', meta.contentType || file.contentType || 'application/octet-stream', inline);
});

export const actions = handler(async (req) => {
  const user = await view(req);
  quiet();
  const b = await body(req);
  const ids = Array.isArray(b.ids) ? [...new Set(b.ids.map(String))].slice(0, 500) as string[] : [];
  if (!ids.length) throw new HttpError(400, 'ids is required');
  if (!(ACTIONS as readonly string[]).includes(b.action)) throw new HttpError(400, `action must be one of ${ACTIONS.join(', ')}`);
  return json(await applyAction(user.id, ids, b.action as MailAction, b.value));
});

export const counts = handler(async (req) => {
  const user = await view(req);
  return json(await mailCounts(user.id));
});

export const notifications = handler(async (req) => {
  const user = await view(req);
  const q = query(req);
  const now = new Date();
  let since = q.since ? new Date(String(q.since)) : new Date(now.getTime() - 5 * 60_000);
  if (isNaN(since.getTime())) throw new HttpError(400, 'since must be an ISO date');
  const floor = new Date(now.getTime() - 24 * 3600_000);
  if (since < floor) since = floor;
  const ids = await ownAccountIds(user.id);
  const items = ids.length ? await prisma.mailMessage.findMany({
    where: { accountId: { in: ids }, createdAt: { gt: since }, seen: false, folder: { specialUse: 'inbox' }, OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: now } }] },
    select: { id: true, accountId: true, fromName: true, fromEmail: true, subject: true, snippet: true, date: true, category: true },
    orderBy: { date: 'desc' }, take: 10,
  }) : [];
  return json({ items, counts: await mailCounts(user.id), serverTime: now.toISOString() });
});

/* ── compose / send ────────────────────────────────────────────────────── */

export const send = handler(async (req) => {
  const user = await view(req);
  const b = await body(req);
  if (typeof b.attachments === 'string') b.attachments = b.attachments.split(',').filter(Boolean);
  const r = await queueSend(user.id, b);
  const n = ['to', 'cc', 'bcc'].reduce((s, k) => s + (Array.isArray(b[k]) ? b[k].length : String(b[k] || '').split(/[,;]/).filter((x) => x.trim()).length), 0);
  annotateAudit({ action: 'SEND', module: 'mail', entity: 'MailOutbox', entityId: r.outboxId, summary: `Queued an email to ${n} recipient${n === 1 ? '' : 's'}${b.sendAt ? ' (scheduled)' : ''}` });
  return json(r, 201);
});

export const cancel = handler<{ id: string }>(async (req, { params }) => {
  const user = await view(req);
  const r = await cancelSend(user.id, params.id);
  annotateAudit({ action: 'CANCEL', module: 'mail', entity: 'MailOutbox', entityId: params.id, summary: 'Cancelled a queued email' });
  return json(r);
});

export const outbox = handler(async (req) => {
  const user = await view(req);
  return json(await listOutbox(user.id));
});

export const createDraftRoute = handler(async (req) => {
  const user = await view(req);
  quiet();
  return json(await createDraft(user.id, await body(req)), 201);
});

export const updateDraftRoute = handler<{ id: string }>(async (req, { params }) => {
  const user = await view(req);
  quiet();
  return json(await updateDraft(user.id, params.id, await body(req)));
});

export const deleteDraftRoute = handler<{ id: string }>(async (req, { params }) => {
  const user = await view(req);
  quiet();
  return json(await deleteDraft(user.id, params.id));
});

const BLOCKED_EXT = /\.(exe|bat|cmd|com|js|jse|vbs|vbe|scr|msi|msp|ps1|psm1|jar|cpl|hta|lnk|reg|wsf|wsh|msc|pif|scf|gadget|application|appref-ms)$/i;

export const upload = handler(async (req) => {
  const user = await view(req);
  quiet();
  if (!(req.headers.get('content-type') || '').includes('multipart/form-data')) throw new HttpError(400, 'Send the file as multipart/form-data (field "file")');
  const maxEach = (await loadMailSettings()).maxAttachmentMb * 1024 * 1024;
  const declared = Number(req.headers.get('content-length') || 0);
  if (declared > MAX_TOTAL_ATTACHMENTS + 1024 * 1024) throw new HttpError(413, 'Attachments are limited to 35 MB in total');
  const form = await req.formData();
  const files: File[] = [];
  form.forEach((v, k) => { if (typeof v !== 'string' && (k === 'file' || k === 'files' || k === 'file[]' || k === 'files[]')) files.push(v); });
  if (!files.length) throw new HttpError(400, 'No file uploaded (field "file")');
  if (files.length > 20) throw new HttpError(400, 'At most 20 files per upload');
  let total = 0;
  for (const f of files) {
    if (f.size > maxEach) throw new HttpError(400, `${f.name} is larger than ${Math.round(maxEach / 1048576)} MB`);
    if (!f.size) throw new HttpError(400, `${f.name} is empty`);
    if (BLOCKED_EXT.test(f.name)) throw new HttpError(400, `${f.name}: this file type is blocked for security reasons`);
    total += f.size;
  }
  if (total > MAX_TOTAL_ATTACHMENTS) throw new HttpError(400, 'Attachments are limited to 35 MB in total');
  const out = [];
  for (const f of files) {
    const filename = path.basename(f.name || 'attachment').replace(/[\r\n"]/g, '_').slice(0, 200) || 'attachment';
    const contentType = /^[\w.+-]+\/[\w.+-]+$/.test(f.type) ? f.type : 'application/octet-stream';
    const storagePath = `uploads/mail/${user.id}/${randomUUID()}`;
    await putUpload(storagePath, Buffer.from(await f.arrayBuffer()), contentType);
    const row = await prisma.mailUpload.create({ data: { userId: user.id, filename, contentType, size: f.size, storagePath } });
    out.push({ id: row.id, filename, size: f.size, contentType });
  }
  return json(out.length === 1 ? out[0] : out, 201);
});

export const contacts = handler(async (req) => {
  const user = await view(req);
  const q = String(query(req).q || '').trim().slice(0, 100);
  if (!q) return json([]);
  const like = { contains: q, mode: 'insensitive' as const };
  const ids = await ownAccountIds(user.id);
  const out = new Map<string, { name: string; email: string; source: string }>();
  const add = (name: string | null | undefined, email: string | null | undefined, source: string) => {
    const e = String(email || '').toLowerCase();
    if (!e || !isEmailAddr(e) || out.has(e) || ids.length === 0 && source === 'mail') return;
    out.set(e, { name: String(name || ''), email: e, source });
  };
  if (ids.length) {
    const senders = await prisma.mailMessage.findMany({
      where: { accountId: { in: ids }, OR: [{ fromEmail: like }, { fromName: like }] },
      select: { fromName: true, fromEmail: true }, orderBy: { date: 'desc' }, take: 60, distinct: ['fromEmail'],
    });
    senders.forEach((s) => add(s.fromName, s.fromEmail, 'mail'));
    const sent = await prisma.mailMessage.findMany({ where: { accountId: { in: ids }, folder: { specialUse: 'sent' } }, select: { to: true, cc: true }, orderBy: { date: 'desc' }, take: 300 });
    const ql = q.toLowerCase();
    for (const m of sent) for (const a of [...((m.to as any[]) || []), ...((m.cc as any[]) || [])]) {
      if (String(a?.email || '').toLowerCase().includes(ql) || String(a?.name || '').toLowerCase().includes(ql)) add(a.name, a.email, 'mail');
    }
  }
  if (await hasPermission(user, 'clients', 'view')) {
    const cc = await prisma.clientContact.findMany({ where: { email: { not: null }, OR: [{ email: like }, { name: like }] }, select: { name: true, email: true }, take: 10 });
    cc.forEach((c) => add(c.name, c.email, 'contact'));
    const cl = await prisma.client.findMany({ where: { OR: [{ email: like }, { companyName: like }, { contactPerson: like }] }, select: { contactPerson: true, companyName: true, email: true }, take: 10 });
    cl.forEach((c) => add(c.contactPerson ? `${c.contactPerson} (${c.companyName})` : c.companyName, c.email, 'client'));
  }
  if (await hasPermission(user, 'candidates', 'view')) {
    const cand = await prisma.candidate.findMany({ where: { OR: [{ email: like }, { firstName: like }, { lastName: like }] }, select: { firstName: true, lastName: true, email: true }, take: 10 });
    cand.forEach((c) => add(`${c.firstName} ${c.lastName}`.trim(), c.email, 'candidate'));
  }
  return json([...out.values()].slice(0, 15));
});

/* ── AI ────────────────────────────────────────────────────────────────── */

async function aiStart(req: NextRequest) {
  const user = await view(req);
  quiet();
  aiLimiter(req);
  await ai.aiClientOr503();
  return user;
}

export const aiSummarize = handler(async (req) => {
  const user = await aiStart(req);
  const b = await body(req);
  const ids = await ownAccountIds(user.id);
  let msgs;
  let cacheOn: string | null = null;
  if (b.messageId) {
    const m = await ownMessage(user.id, b.messageId);
    if (m.aiSummary && !b.refresh) return json(m.aiSummary);
    msgs = [m];
    cacheOn = m.id;
  } else if (b.threadId) {
    msgs = await prisma.mailMessage.findMany({ where: { threadId: String(b.threadId), accountId: { in: ids } }, orderBy: { date: 'desc' }, take: 10 });
    if (!msgs.length) throw new HttpError(404, 'Thread not found');
    msgs.reverse();
    cacheOn = msgs[msgs.length - 1].id;
  } else throw new HttpError(400, 'messageId or threadId is required');
  const r = await ai.summarize(msgs);
  if (cacheOn) await prisma.mailMessage.update({ where: { id: cacheOn }, data: { aiSummary: r as any } });
  return json(r);
});

export const aiReplies = handler(async (req) => {
  const user = await aiStart(req);
  const m = await ownMessage(user.id, (await body(req)).messageId);
  return json(await ai.smartReplies(m, user.name));
});

export const aiCompose = handler(async (req) => {
  const user = await aiStart(req);
  const b = await body(req);
  const prompt = String(b.prompt || '').trim();
  if (!prompt) throw new HttpError(400, 'prompt is required');
  const replyTo = b.replyToMessageId ? await ownMessage(user.id, b.replyToMessageId) : null;
  return json(await ai.compose(prompt, { tone: b.tone, language: b.language, replyTo, myName: user.name }));
});

export const aiRewrite = handler(async (req) => {
  await aiStart(req);
  const b = await body(req);
  if (typeof b.html !== 'string' || !b.html.trim()) throw new HttpError(400, 'html is required');
  if (!(ai.REWRITE_MODES as readonly string[]).includes(b.mode)) throw new HttpError(400, `mode must be one of ${ai.REWRITE_MODES.join(', ')}`);
  return json(await ai.rewrite(b.html, b.mode, b.language));
});

export const aiTriage = handler(async (req) => {
  const user = await aiStart(req);
  const b = await body(req);
  const want = Array.isArray(b.ids) ? b.ids.map(String).slice(0, 25) : [];
  if (!want.length) throw new HttpError(400, 'ids is required');
  const msgs = await prisma.mailMessage.findMany({ where: { id: { in: want }, account: { userId: user.id } } });
  if (!msgs.length) throw new HttpError(404, 'Message not found');
  const r = await ai.triage(msgs);
  for (const it of r.items) await prisma.mailMessage.update({ where: { id: it.id }, data: { priority: it.priority, category: it.category } });
  return json(r);
});

export const aiExtractTask = handler(async (req) => {
  const user = await aiStart(req);
  const m = await ownMessage(user.id, (await body(req)).messageId);
  return json(await ai.extractTask(m, new Date().toISOString().slice(0, 10)));
});

/* ── admin settings & usage ────────────────────────────────────────────── */

export const getSettings = handler(async (req) => {
  await requireStaff(req, 'SUPER_ADMIN');
  return json(shapeSettings(await loadMailSettings()));
});

export const putSettings = handler(async (req) => {
  const user = await requireStaff(req, 'SUPER_ADMIN');
  const b = await body(req);
  try {
    const s = await saveMailSettings(b, user.id);
    annotateAudit({ action: 'UPDATE', module: 'settings', entity: 'SiteConfig', summary: 'Updated mail integration settings' });
    return json(shapeSettings(s));
  } catch (e: any) {
    if (e?.status === 400) throw new HttpError(400, e.message);
    throw e;
  }
});

/** Metadata only: how many mailboxes each user connected, per provider. Never content. */
export const adminUsage = handler(async (req) => {
  await requireStaff(req, 'SUPER_ADMIN', 'ADMIN');
  const g = await prisma.mailAccount.groupBy({ by: ['userId', 'provider', 'status'], _count: { _all: true } });
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(g.map((x) => x.userId))] } }, select: { id: true, name: true, email: true } });
  const byUser = new Map<string, any>();
  for (const x of g) {
    const u = byUser.get(x.userId) || { userId: x.userId, name: users.find((v) => v.id === x.userId)?.name, email: users.find((v) => v.id === x.userId)?.email, accounts: 0, providers: {} as Record<string, number>, errors: 0 };
    u.accounts += x._count._all;
    u.providers[x.provider] = (u.providers[x.provider] || 0) + x._count._all;
    if (x.status === 'error') u.errors += x._count._all;
    byUser.set(x.userId, u);
  }
  return json([...byUser.values()].sort((a, b) => b.accounts - a.accounts));
});

/* ── OAuth ─────────────────────────────────────────────────────────────── */

const asProvider = (p: string): OAuthProvider => {
  if (p !== 'google' && p !== 'microsoft') throw new HttpError(404, 'Unknown provider');
  return p;
};

export const oauthStart = handler<{ provider: string }>(async (req, { params }) => {
  const user = await connect(req);
  const provider = asProvider(params.provider);
  const q = query(req);
  const email = q.email ? String(q.email).trim().toLowerCase() : null;
  if (email && !isEmailAddr(email)) throw new HttpError(400, 'Enter a valid email address');
  let url: string;
  try {
    url = await authorizeUrl(provider, user.id, email);
  } catch (e: any) {
    if (e instanceof OAuthError) throw new HttpError(400, e.message);
    throw e;
  }
  quiet();
  if (q.format === 'json' || (req.headers.get('accept') || '').includes('application/json')) return json({ url });
  return NextResponse.redirect(url, 302);
});

export const oauthCallback = handler<{ provider: string }>(async (req, { params }) => {
  const back = (qs: string) => NextResponse.redirect(`${webUrl()}/mail?${qs}`, 302);
  const fail = (msg: string) => back(`connectError=${encodeURIComponent(msg.slice(0, 200))}`);
  let provider: OAuthProvider;
  try { provider = asProvider(params.provider); } catch { return fail('Unknown provider'); }
  const q = query(req);
  if (q.error) return fail(q.error === 'access_denied' ? 'Access was not granted.' : String(q.error_description || q.error));
  if (!q.code || !q.state) return fail('Missing authorization code');
  try {
    const st = verifyState(String(q.state), provider);
    const user = await prisma.user.findUnique({ where: { id: st.uid } });
    if (!user || !user.isActive || !(await hasPermission(user, 'mailbox', 'connect'))) return fail('You are not allowed to connect a mailbox.');
    const t = await exchangeCode(provider, String(q.code));
    const email = (t.email || st.email || '').toLowerCase();
    if (!isEmailAddr(email)) return fail('The provider did not share your email address.');
    const preset = providerByKey(provider)!;
    const authType = provider === 'google' ? 'oauth_google' : 'oauth_microsoft';
    const creds = { username: email, secretSealed: seal(t.refreshToken), accessTokenSealed: seal(t.accessToken), accessTokenExpiresAt: t.expiresAt, authType, status: 'active', lastError: null };
    const servers = {
      imapHost: preset.imap.host, imapPort: preset.imap.port, imapSecure: preset.imap.secure,
      smtpHost: preset.smtp.host, smtpPort: preset.smtp.port, smtpSecure: preset.smtp.secure,
    };
    const existing = await prisma.mailAccount.findFirst({ where: { userId: user.id, email } });
    let id: string;
    if (existing) {
      id = (await prisma.mailAccount.update({ where: { id: existing.id }, data: { ...creds, ...servers, provider } })).id;
    } else {
      const count = await prisma.mailAccount.count({ where: { userId: user.id } });
      id = (await prisma.mailAccount.create({
        data: { userId: user.id, email, displayName: user.name || email, color: ACCOUNT_COLORS[count % ACCOUNT_COLORS.length], provider, isDefault: count === 0, ...servers, ...creds },
      })).id;
    }
    annotateAudit({ action: 'CONNECT', module: 'mail', entity: 'MailAccount', entityId: id, summary: `Connected mailbox ${email} (${preset.name}, OAuth)` });
    queueSync(id, true);
    return back(`connected=${encodeURIComponent(id)}`);
  } catch (e: any) {
    return fail(e instanceof OAuthError ? e.message : 'Sign-in failed. Please try again.');
  }
});
