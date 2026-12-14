/**
 * IMAP → database sync, on-demand body fetch, attachment download and the mirroring of
 * local actions (flags, moves, deletes) back to the server.
 *
 * Initial sync of a folder: INBOX for the last `initialSyncDays` (max 2,000 messages);
 * Sent / Drafts / Junk / Trash / Archive the last 200 each. Incremental sync: UIDs from
 * the stored uidNext upwards, plus flag changes (CONDSTORE when available) and expunges
 * for the recently cached messages. A UIDVALIDITY change resyncs that folder.
 *
 * Bodies are not downloaded during sync (only a 32 KB prefix for the snippet); the full
 * message is fetched the first time it is opened and cached sanitized.
 */
import type { ImapFlow, FetchMessageObject, MessageStructureObject } from 'imapflow';
import { simpleParser } from 'mailparser';
import type { MailAccount, MailFolder } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';
import { friendlyError, isAuthError, withImap } from './connection';
import { loadMailSettings } from './settings';
import {
  categorize, computeThreadRoot, isReplySubject, makeSnippet, normalizeSubject, parseMessageIds, sanitizeEmailHtml,
  textToHtml, threadIdFor, toAddrs,
} from './util';

const SYNC_SPECIALS = ['inbox', 'sent', 'drafts', 'junk', 'trash', 'archive'] as const;
const OTHER_FOLDER_LIMIT = 200;
const INBOX_LIMIT = 2000;
const BATCH = 50;
const PREFIX_BYTES = 32 * 1024;
const FLAG_WINDOW = 500;

/* ── per-account single flight ─────────────────────────────────────────── */
const gL = globalThis as unknown as { __akMailSyncing?: Map<string, Promise<void>> };
const syncing = gL.__akMailSyncing ?? (gL.__akMailSyncing = new Map());
export const isSyncing = (id: string) => syncing.has(id);

/* ── folders ───────────────────────────────────────────────────────────── */
const SPECIAL_MAP: Record<string, string> = {
  '\\inbox': 'inbox', '\\sent': 'sent', '\\drafts': 'drafts', '\\trash': 'trash', '\\junk': 'junk',
  '\\archive': 'archive', '\\all': 'all', '\\flagged': 'flagged',
};
const NAME_HINTS: [RegExp, string][] = [
  [/^inbox$/i, 'inbox'], [/^(sent|sent items|sent mail|sent messages|gesendet|envoy[ée]s)$/i, 'sent'], [/^(drafts?|entw[üu]rfe|brouillons)$/i, 'drafts'],
  [/^(trash|deleted|deleted items|deleted messages|bin|papierkorb|corbeille)$/i, 'trash'], [/^(junk|spam|junk e-?mail|bulk mail)$/i, 'junk'],
  [/^(archive|archives|archived)$/i, 'archive'],
];

export function specialUseFor(path: string, name: string, flag?: string | null): string | null {
  if (path.toUpperCase() === 'INBOX') return 'inbox';
  if (flag && SPECIAL_MAP[flag.toLowerCase()]) return SPECIAL_MAP[flag.toLowerCase()];
  for (const [re, use] of NAME_HINTS) if (re.test(name)) return use;
  return null;
}

async function syncFolderList(client: ImapFlow, account: MailAccount): Promise<MailFolder[]> {
  const list = await client.list();
  const existing = await prisma.mailFolder.findMany({ where: { accountId: account.id } });
  const byPath = new Map(existing.map((f) => [f.path, f]));
  const seenPaths = new Set<string>();
  const usedSpecial = new Set<string>();
  for (const box of list) {
    if (box.flags?.has('\\Noselect') || box.flags?.has('\\NonExistent')) continue;
    seenPaths.add(box.path);
    let special = specialUseFor(box.path, box.name, box.specialUse);
    if (special && special !== 'inbox' && usedSpecial.has(special) && !box.specialUse) special = null; // keep one per kind
    if (special) usedSpecial.add(special);
    const prev = byPath.get(box.path);
    if (!prev) {
      await prisma.mailFolder.create({ data: { accountId: account.id, path: box.path, name: box.name, delimiter: box.delimiter || null, specialUse: special } });
    } else if (prev.name !== box.name || prev.specialUse !== special) {
      await prisma.mailFolder.update({ where: { id: prev.id }, data: { name: box.name, specialUse: special, delimiter: box.delimiter || null } });
    }
  }
  const gone = existing.filter((f) => !seenPaths.has(f.path)).map((f) => f.id);
  if (gone.length) await prisma.mailFolder.deleteMany({ where: { id: { in: gone } } });
  return prisma.mailFolder.findMany({ where: { accountId: account.id } });
}

/* ── message ingest ────────────────────────────────────────────────────── */
interface AttMeta { id: string; filename: string; contentType: string; size: number; cid?: string; inline: boolean }

export function attachmentsFromStructure(node: MessageStructureObject | undefined): AttMeta[] {
  const out: AttMeta[] = [];
  const walk = (n: MessageStructureObject, isRoot: boolean) => {
    if (n.childNodes?.length) { n.childNodes.forEach((c) => walk(c, false)); return; }
    const type = String(n.type || '').toLowerCase();
    const disp = String(n.disposition || '').toLowerCase();
    const filename = n.dispositionParameters?.filename || n.parameters?.name || '';
    const isBodyText = (type === 'text/plain' || type === 'text/html') && disp !== 'attachment' && !filename;
    if (isBodyText || type.startsWith('multipart/')) return;
    if (!filename && disp !== 'attachment' && !n.id) return;
    out.push({
      id: n.part || (isRoot ? '1' : ''),
      filename: String(filename || (type === 'message/rfc822' ? 'message.eml' : 'attachment')).slice(0, 255),
      contentType: type || 'application/octet-stream',
      size: Number(n.size) || 0,
      ...(n.id ? { cid: String(n.id).replace(/^<|>$/g, '') } : {}),
      inline: disp === 'inline' || (!disp && !!n.id),
    });
  };
  if (node) walk(node, true);
  return out.filter((a) => a.id);
}

const headerLine = (lines: { key: string; line: string }[] | undefined, key: string) => {
  const l = lines?.find((h) => h.key === key)?.line;
  return l ? l.slice(l.indexOf(':') + 1).trim().replace(/\s+/g, ' ') : null;
};

async function toRow(account: MailAccount, folder: MailFolder, m: FetchMessageObject) {
  const env = m.envelope || ({} as any);
  let parsed: any = null;
  if (m.source) {
    try { parsed = await simpleParser(m.source, { skipImageLinks: true, skipTextToHtml: true, skipTextLinks: true, maxHtmlLengthToParse: PREFIX_BYTES * 2 } as any); } catch { parsed = null; }
  }
  const from = toAddrs(env.from)[0] || toAddrs(parsed?.from)[0] || null;
  const messageId = env.messageId || parsed?.messageId || null;
  const inReplyTo = env.inReplyTo || parsed?.inReplyTo || null;
  const refsRaw = parsed?.references ? (Array.isArray(parsed.references) ? parsed.references.join(' ') : String(parsed.references)) : null;
  const listUnsubscribe = headerLine(parsed?.headerLines, 'list-unsubscribe');
  const subject = String(env.subject || parsed?.subject || '').slice(0, 998);
  const atts = attachmentsFromStructure(m.bodyStructure);
  const flags = m.flags || new Set<string>();
  const cat = categorize({
    fromEmail: from?.email, subject, listUnsubscribe,
    precedence: headerLine(parsed?.headerLines, 'precedence'),
    autoSubmitted: headerLine(parsed?.headerLines, 'auto-submitted'),
  });
  const date = env.date ? new Date(env.date) : m.internalDate ? new Date(m.internalDate) : new Date();
  return {
    accountId: account.id,
    folderId: folder.id,
    uid: BigInt(m.uid),
    messageId: messageId ? String(messageId).slice(0, 998) : null,
    threadId: threadIdFor(computeThreadRoot(messageId, inReplyTo, refsRaw)),
    inReplyTo: inReplyTo ? String(inReplyTo).slice(0, 998) : null,
    references: refsRaw ? refsRaw.slice(0, 8000) : null,
    subject,
    fromName: from?.name || null,
    fromEmail: from?.email || null,
    to: toAddrs(env.to) as any,
    cc: toAddrs(env.cc) as any,
    bcc: toAddrs(env.bcc) as any,
    replyTo: toAddrs(env.replyTo) as any,
    date: isNaN(date.getTime()) ? new Date() : date,
    snippet: makeSnippet(parsed?.text, typeof parsed?.html === 'string' ? parsed.html : null),
    size: Number(m.size) || 0,
    hasAttachments: atts.some((a) => !a.inline),
    attachments: atts as any,
    seen: flags.has('\\Seen'),
    flagged: flags.has('\\Flagged'),
    answered: flags.has('\\Answered'),
    draft: flags.has('\\Draft') || folder.specialUse === 'drafts',
    category: cat.category,
    priority: cat.priority,
    listUnsubscribe: listUnsubscribe ? listUnsubscribe.slice(0, 2000) : null,
    _replySubjectNoRefs: !refsRaw && !inReplyTo && isReplySubject(subject),
  };
}

/** Links "Re:" messages without References to an existing thread by subject + participant. */
async function subjectThread(accountId: string, row: { subject: string; fromEmail: string | null; to: any; date: Date }) {
  const norm = normalizeSubject(row.subject);
  if (norm.length < 4) return null;
  const people = [row.fromEmail, ...((row.to as any[]) || []).map((a) => a.email)].filter(Boolean) as string[];
  const cands = await prisma.mailMessage.findMany({
    where: { accountId, subject: { contains: norm, mode: 'insensitive' }, date: { gte: new Date(row.date.getTime() - 60 * 86_400_000), lte: row.date } },
    select: { threadId: true, subject: true, fromEmail: true, to: true },
    orderBy: { date: 'desc' }, take: 20,
  });
  for (const c of cands) {
    if (normalizeSubject(c.subject) !== norm) continue;
    const theirs = [c.fromEmail, ...((c.to as any[]) || []).map((a: any) => a.email)];
    if (theirs.some((e) => e && people.includes(e))) return c.threadId;
  }
  return null;
}

async function ingest(account: MailAccount, folder: MailFolder, msgs: FetchMessageObject[]) {
  if (!msgs.length) return 0;
  const rows = [];
  for (const m of msgs) {
    const r = await toRow(account, folder, m);
    const { _replySubjectNoRefs, ...data } = r;
    if (_replySubjectNoRefs) data.threadId = (await subjectThread(account.id, data)) || data.threadId;
    rows.push(data);
  }
  const res = await prisma.mailMessage.createMany({ data: rows, skipDuplicates: true });
  // Local mirrors (sent copies / drafts saved before the server assigned a UID) are replaced by the real message.
  const ids = rows.map((r) => r.messageId).filter(Boolean) as string[];
  if (ids.length) await prisma.mailMessage.deleteMany({ where: { folderId: folder.id, uid: { lt: 0 }, messageId: { in: ids } } });
  return res.count;
}

const FETCH_QUERY = { uid: true, flags: true, envelope: true, bodyStructure: true, internalDate: true, size: true, source: { maxLength: PREFIX_BYTES } } as const;

async function fetchAndIngest(client: ImapFlow, account: MailAccount, folder: MailFolder, uids: number[]) {
  let n = 0;
  for (let i = 0; i < uids.length; i += BATCH) {
    const chunk = uids.slice(i, i + BATCH);
    const msgs = await client.fetchAll(chunk.join(','), FETCH_QUERY as any, { uid: true });
    n += await ingest(account, folder, msgs);
  }
  return n;
}

interface FolderState { uidValidity?: string; uidNext?: number; highestModseq?: string }

async function syncOneFolder(client: ImapFlow, account: MailAccount, folder: MailFolder, initialDays: number): Promise<FolderState> {
  const lock = await client.getMailboxLock(folder.path, { readOnly: true } as any);
  try {
    const box: any = client.mailbox;
    const uidValidity: bigint = BigInt(box.uidValidity ?? 0);
    const uidNext: number = Number(box.uidNext || 0);
    const highestModseq: bigint | undefined = box.highestModseq;
    const limit = folder.specialUse === 'inbox' ? INBOX_LIMIT : OTHER_FOLDER_LIMIT;

    const reset = folder.uidValidity != null && folder.uidValidity !== uidValidity;
    if (reset) await prisma.mailMessage.deleteMany({ where: { folderId: folder.id } });
    const initial = reset || folder.uidNext == null;

    if (box.exists > 0) {
      if (initial) {
        let uids: number[];
        if (folder.specialUse === 'inbox') {
          const since = new Date(Date.now() - initialDays * 86_400_000);
          uids = ((await client.search({ since }, { uid: true })) || []) as number[];
        } else {
          uids = ((await client.search({ all: true }, { uid: true })) || []) as number[];
        }
        uids = uids.sort((a, b) => b - a).slice(0, limit); // newest first
        await fetchAndIngest(client, account, folder, uids);
      } else {
        const from = Number(folder.uidNext);
        if (uidNext > from) {
          const fresh = (((await client.search({ uid: `${from}:*` }, { uid: true })) || []) as number[]).filter((u) => u >= from);
          await fetchAndIngest(client, account, folder, fresh.sort((a, b) => b - a).slice(0, limit));
        }
        await refreshFlags(client, folder, highestModseq);
      }
    } else if (!initial) {
      await prisma.mailMessage.deleteMany({ where: { folderId: folder.id, uid: { gt: 0 } } });
    }

    await prisma.mailFolder.update({
      where: { id: folder.id },
      data: { uidValidity, uidNext: BigInt(uidNext), lastSyncedAt: new Date(), totalCount: Number(box.exists) || 0 },
    });
    return { uidValidity: uidValidity.toString(), uidNext, ...(highestModseq ? { highestModseq: highestModseq.toString() } : {}) };
  } finally {
    lock.release();
  }
}

/** Flag changes + expunges for the most recent cached messages of the open folder. */
async function refreshFlags(client: ImapFlow, folder: MailFolder, highestModseq?: bigint) {
  const cached = await prisma.mailMessage.findMany({
    where: { folderId: folder.id, uid: { gt: 0 } }, select: { id: true, uid: true, seen: true, flagged: true, answered: true, draft: true },
    orderBy: { uid: 'desc' }, take: FLAG_WINDOW,
  });
  if (!cached.length) return;
  const minUid = Number(cached[cached.length - 1].uid);
  const prevModseq = (folder as any)._prevModseq as bigint | undefined;
  const opts: any = { uid: true };
  if (prevModseq && highestModseq && client.enabled?.has?.('CONDSTORE')) opts.changedSince = prevModseq;
  const server = await client.fetchAll(`${minUid}:*`, { uid: true, flags: true }, opts);
  const byUid = new Map(server.map((m) => [m.uid, m]));
  for (const c of cached) {
    const s = byUid.get(Number(c.uid));
    if (!s) continue;
    const f = s.flags || new Set<string>();
    const next = { seen: f.has('\\Seen'), flagged: f.has('\\Flagged'), answered: f.has('\\Answered'), draft: f.has('\\Draft') || c.draft };
    if (next.seen !== c.seen || next.flagged !== c.flagged || next.answered !== c.answered) {
      await prisma.mailMessage.update({ where: { id: c.id }, data: next });
    }
  }
  // Expunged on the server → remove locally (only when we fetched the full window).
  if (!opts.changedSince) {
    const gone = cached.filter((c) => !byUid.has(Number(c.uid))).map((c) => c.id);
    if (gone.length) await prisma.mailMessage.deleteMany({ where: { id: { in: gone } } });
  } else {
    const present = new Set((((await client.search({ uid: `${minUid}:*` }, { uid: true })) || []) as number[]));
    const gone = cached.filter((c) => !present.has(Number(c.uid))).map((c) => c.id);
    if (gone.length) await prisma.mailMessage.deleteMany({ where: { id: { in: gone } } });
  }
}

/** Full sync pass for one account (folders + the synced special folders). */
export async function syncAccount(accountId: string, opts: { force?: boolean } = {}): Promise<void> {
  const running = syncing.get(accountId);
  if (running) return running;
  const p = (async () => {
    const account = await prisma.mailAccount.findUnique({ where: { id: accountId } });
    if (!account || account.provider === 'demo') return;
    if (!opts.force && account.status !== 'active') return;
    const settings = await loadMailSettings();
    try {
      const state: Record<string, FolderState> = {};
      const prevState: Record<string, FolderState> = (account.syncState as any) || {};
      await withImap(account, async (client) => {
        const folders = await syncFolderList(client, account);
        const targets = folders.filter((f) => f.specialUse && (SYNC_SPECIALS as readonly string[]).includes(f.specialUse));
        for (const f of targets) {
          const prevModseq = prevState[f.path]?.highestModseq;
          (f as any)._prevModseq = prevModseq ? BigInt(prevModseq) : undefined;
          state[f.path] = await syncOneFolder(client, account, f, settings.initialSyncDays);
        }
      }, 10 * 60_000);
      await prisma.mailAccount.update({ where: { id: accountId }, data: { status: 'active', lastError: null, lastSyncAt: new Date(), syncState: state as any } });
    } catch (err: any) {
      const auth = isAuthError(err);
      await prisma.mailAccount.update({
        where: { id: accountId },
        data: { lastError: friendlyError(err, 'imap'), ...(auth ? { status: 'error' } : {}), lastSyncAt: new Date() },
      }).catch(() => {});
      console.warn(`[mail] sync failed for account ${accountId}: ${auth ? 'authentication failed' : String(err?.code || err?.message || err).slice(0, 120)}`);
    }
  })().finally(() => syncing.delete(accountId));
  syncing.set(accountId, p);
  return p;
}

/** Fire-and-forget sync (used after connecting an account and by POST /accounts/:id/sync). */
export function queueSync(accountId: string, force = false) {
  void syncAccount(accountId, { force }).catch(() => {});
}

/* ── bodies & attachments ──────────────────────────────────────────────── */
const MAX_FULL_SOURCE = 20 * 1024 * 1024;
const MAX_INLINE_EACH = 512 * 1024;
const MAX_INLINE_TOTAL = 3 * 1024 * 1024;

export async function parseFullBody(source: Buffer) {
  const parsed: any = await simpleParser(source, { skipImageLinks: true, skipTextLinks: true } as any);
  let html: string = typeof parsed.html === 'string' && parsed.html ? parsed.html : textToHtml(parsed.text || '');
  // Inline (cid:) images become data: URIs so the sandboxed reading pane can show them without auth.
  let budget = MAX_INLINE_TOTAL;
  for (const a of parsed.attachments || []) {
    if (!a.cid || !a.content || !/^image\//.test(a.contentType || '')) continue;
    if (a.size > MAX_INLINE_EACH || a.size > budget) continue;
    budget -= a.size;
    const uri = `data:${a.contentType};base64,${a.content.toString('base64')}`;
    html = html.split(`cid:${a.cid}`).join(uri);
  }
  return { html: sanitizeEmailHtml(html), text: String(parsed.text || '').slice(0, 500_000) };
}

/** Downloads and caches the body of a message (first open). */
export async function fetchBody(account: MailAccount, msg: { id: string; uid: bigint; size: number; folder: { path: string } }) {
  const source = await withImap(account, async (client) => {
    const lock = await client.getMailboxLock(msg.folder.path, { readOnly: true } as any);
    try {
      const q: any = msg.size > MAX_FULL_SOURCE ? { uid: true, source: { maxLength: 2 * 1024 * 1024 } } : { uid: true, source: true };
      const res = await client.fetchAll(String(msg.uid), q, { uid: true });
      return res[0]?.source || null;
    } finally {
      lock.release();
    }
  }, 90_000);
  if (!source) return null;
  const body = await parseFullBody(source);
  await prisma.mailMessage.update({ where: { id: msg.id }, data: { bodyHtml: body.html, bodyText: body.text, bodyFetchedAt: new Date() } });
  return body;
}

export async function downloadAttachment(account: MailAccount, msg: { uid: bigint; folder: { path: string } }, partId: string, maxBytes: number) {
  return withImap(account, async (client) => {
    const lock = await client.getMailboxLock(msg.folder.path, { readOnly: true } as any);
    try {
      const dl: any = await client.download(String(msg.uid), partId, { uid: true, maxBytes } as any);
      if (!dl?.content) return null;
      const chunks: Buffer[] = [];
      let total = 0;
      for await (const c of dl.content as AsyncIterable<Buffer>) {
        total += c.length;
        if (total > maxBytes) throw new Error('Attachment too large');
        chunks.push(c);
      }
      return { data: Buffer.concat(chunks), contentType: dl.meta?.contentType as string | undefined, filename: dl.meta?.filename as string | undefined };
    } finally {
      lock.release();
    }
  }, 120_000);
}

/* ── mirroring local actions to the server ─────────────────────────────── */
export async function mirrorFlags(account: MailAccount, path: string, uids: bigint[], flag: string, add: boolean) {
  const list = uids.filter((u) => u > BigInt(0)).map(String);
  if (!list.length) return;
  await withImap(account, async (client) => {
    const lock = await client.getMailboxLock(path);
    try {
      if (add) await client.messageFlagsAdd(list.join(','), [flag], { uid: true });
      else await client.messageFlagsRemove(list.join(','), [flag], { uid: true });
    } finally {
      lock.release();
    }
  }, 60_000);
}

/** Moves on the server; returns source uid → destination uid when the server reports it (UIDPLUS). */
export async function mirrorMove(account: MailAccount, fromPath: string, uids: bigint[], toPath: string): Promise<Map<number, number>> {
  const list = uids.filter((u) => u > BigInt(0)).map(String);
  if (!list.length) return new Map();
  return withImap(account, async (client) => {
    const lock = await client.getMailboxLock(fromPath);
    try {
      const res = await client.messageMove(list.join(','), toPath, { uid: true });
      return (res && res.uidMap) || new Map();
    } finally {
      lock.release();
    }
  }, 60_000);
}

export async function mirrorDelete(account: MailAccount, path: string, uids: bigint[]) {
  const list = uids.filter((u) => u > BigInt(0)).map(String);
  if (!list.length) return;
  await withImap(account, async (client) => {
    const lock = await client.getMailboxLock(path);
    try {
      await client.messageDelete(list.join(','), { uid: true });
    } finally {
      lock.release();
    }
  }, 60_000);
}

/** APPENDs a raw message (Sent copy or draft). Returns the new UID when the server reports it. */
export async function appendMessage(account: MailAccount, path: string, raw: Buffer, flags: string[]): Promise<number | null> {
  return withImap(account, async (client) => {
    const res = await client.append(path, raw, flags, new Date());
    return res && (res as any).uid ? Number((res as any).uid) : null;
  }, 90_000);
}

export { parseMessageIds };
