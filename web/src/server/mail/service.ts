/**
 * Mailbox data access. Every function takes the caller's user id and only ever touches
 * that user's own accounts: another user's account / message id behaves exactly like a
 * missing one (404). There is no admin override (mailboxes are private).
 */
import type { MailAccount, MailMessage, Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';
import { HttpError } from '../http';
import { mirrorDelete, mirrorFlags, mirrorMove } from './sync';
import { CATEGORIES, hasRemoteImages } from './util';

export const ACCOUNT_COLORS = ['#C3A16A', '#102638', '#2563eb', '#16a34a', '#dc2626', '#9333ea', '#ea580c', '#0891b2', '#db2777', '#4b5563'];

export async function ownAccount(userId: string, id: unknown): Promise<MailAccount> {
  if (typeof id !== 'string' || !id) throw new HttpError(404, 'Mail account not found');
  const a = await prisma.mailAccount.findFirst({ where: { id, userId } });
  if (!a) throw new HttpError(404, 'Mail account not found');
  return a;
}

export async function ownAccountIds(userId: string): Promise<string[]> {
  return (await prisma.mailAccount.findMany({ where: { userId }, select: { id: true } })).map((a) => a.id);
}

export function serializeAccount(a: MailAccount, unread = 0) {
  return {
    id: a.id, email: a.email, displayName: a.displayName, color: a.color, provider: a.provider, authType: a.authType,
    status: a.status, lastError: a.lastError, lastSyncAt: a.lastSyncAt, isDefault: a.isDefault, unread,
    username: a.username,
    imap: { host: a.imapHost, port: a.imapPort, secure: a.imapSecure },
    smtp: { host: a.smtpHost, port: a.smtpPort, secure: a.smtpSecure },
    signatureHtml: a.signatureHtml, createdAt: a.createdAt,
  };
}

export const LIST_SELECT = {
  id: true, accountId: true, threadId: true, subject: true, fromName: true, fromEmail: true, to: true, date: true, snippet: true,
  seen: true, flagged: true, answered: true, hasAttachments: true, category: true, priority: true, labels: true, pinned: true,
  snoozedUntil: true, draft: true, folderId: true,
} satisfies Prisma.MailMessageSelect;

type ListRow = Prisma.MailMessageGetPayload<{ select: typeof LIST_SELECT }>;

export const listItem = (m: ListRow, threadCount = 1) => ({
  id: m.id, accountId: m.accountId, folderId: m.folderId, threadId: m.threadId, threadCount, subject: m.subject, fromName: m.fromName, fromEmail: m.fromEmail,
  to: m.to, date: m.date, snippet: m.snippet, seen: m.seen, flagged: m.flagged, answered: m.answered, draft: m.draft,
  hasAttachments: m.hasAttachments, category: m.category, priority: m.priority, labels: m.labels, pinned: m.pinned, snoozedUntil: m.snoozedUntil,
});

/* ── message queries ───────────────────────────────────────────────────── */
export const VIEWS = ['inbox', 'unread', 'starred', 'snoozed', 'sent', 'drafts', 'archive', 'trash', 'spam', 'folder', 'all'] as const;
const HIDDEN_FROM_UNIFIED = ['trash', 'junk'];

/** Prisma `where` for GET /messages (always scoped to the caller's accounts). */
export async function messageWhere(userId: string, q: Record<string, any>): Promise<Prisma.MailMessageWhereInput> {
  const now = new Date();
  const accountIds = await ownAccountIds(userId);
  let accountFilter: string[] = accountIds;
  if (q.accountId) {
    if (!accountIds.includes(String(q.accountId))) throw new HttpError(404, 'Mail account not found');
    accountFilter = [String(q.accountId)];
  }
  const and: Prisma.MailMessageWhereInput[] = [{ accountId: { in: accountFilter.length ? accountFilter : ['__none__'] } }];
  const view = String(q.view || 'inbox');
  if (!(VIEWS as readonly string[]).includes(view)) throw new HttpError(400, `view must be one of ${VIEWS.join(', ')}`);
  const notSnoozed: Prisma.MailMessageWhereInput = { OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: now } }] };
  switch (view) {
    case 'inbox': and.push({ folder: { specialUse: 'inbox' } }, notSnoozed); break;
    case 'unread': and.push({ seen: false, folder: { OR: [{ specialUse: null }, { specialUse: 'inbox' }] } }, notSnoozed); break;
    case 'starred': and.push({ flagged: true, folder: { OR: [{ specialUse: null }, { specialUse: { notIn: HIDDEN_FROM_UNIFIED } }] } }); break;
    case 'snoozed': and.push({ snoozedUntil: { gt: now } }); break;
    case 'sent': and.push({ folder: { specialUse: 'sent' } }); break;
    case 'drafts': and.push({ folder: { specialUse: 'drafts' } }); break;
    case 'archive': and.push({ folder: { specialUse: { in: ['archive', 'all'] } } }); break;
    case 'trash': and.push({ folder: { specialUse: 'trash' } }); break;
    case 'spam': and.push({ folder: { specialUse: 'junk' } }); break;
    case 'all': and.push({ folder: { OR: [{ specialUse: null }, { specialUse: { notIn: HIDDEN_FROM_UNIFIED } }] } }); break;
    case 'folder': {
      if (!q.folderId) throw new HttpError(400, 'folderId is required for view=folder');
      const f = await prisma.mailFolder.findFirst({ where: { id: String(q.folderId), accountId: { in: accountIds } }, select: { id: true } });
      if (!f) throw new HttpError(404, 'Folder not found');
      and.push({ folderId: f.id });
      break;
    }
  }
  if (q.category) {
    if (!(CATEGORIES as readonly string[]).includes(q.category)) throw new HttpError(400, 'Invalid category');
    and.push({ category: q.category });
  }
  if (q.label) and.push({ labels: { has: String(q.label).slice(0, 100) } });
  if (q.from) {
    const f = String(q.from).slice(0, 200);
    and.push({ OR: [{ fromEmail: { contains: f, mode: 'insensitive' } }, { fromName: { contains: f, mode: 'insensitive' } }] });
  }
  if (q.hasAttachments === '1' || q.hasAttachments === 'true') and.push({ hasAttachments: true });
  const dateQ = (v: any) => { const d = new Date(String(v)); if (isNaN(d.getTime())) throw new HttpError(400, 'Invalid date'); return d; };
  if (q.after) and.push({ date: { gte: dateQ(q.after) } });
  if (q.before) and.push({ date: { lt: dateQ(q.before) } });
  if (q.q) {
    const s = String(q.q).trim().slice(0, 200);
    if (s) and.push({ OR: [
      { subject: { contains: s, mode: 'insensitive' } }, { fromName: { contains: s, mode: 'insensitive' } },
      { fromEmail: { contains: s, mode: 'insensitive' } }, { snippet: { contains: s, mode: 'insensitive' } },
      { bodyText: { contains: s, mode: 'insensitive' } },
    ] });
  }
  return { AND: and };
}

function decodeCursor(c: unknown): { date: Date; id: string } | null {
  if (!c) return null;
  try {
    const [d, id] = Buffer.from(String(c), 'base64url').toString('utf8').split('|');
    const date = new Date(d);
    if (isNaN(date.getTime()) || !id) throw new Error();
    return { date, id };
  } catch {
    throw new HttpError(400, 'Invalid cursor');
  }
}
const encodeCursor = (m: { date: Date; id: string }) => Buffer.from(`${m.date.toISOString()}|${m.id}`).toString('base64url');

const cursorWhere = (c: { date: Date; id: string } | null): Prisma.MailMessageWhereInput =>
  c ? { OR: [{ date: { lt: c.date } }, { date: c.date, id: { lt: c.id } }] } : {};

export async function listMessages(userId: string, q: Record<string, any>) {
  const where = await messageWhere(userId, q);
  const limit = Math.min(200, Math.max(1, Number(q.limit) || 50));
  const cursor = decodeCursor(q.cursor);
  const order: Prisma.MailMessageOrderByWithRelationInput[] = [{ date: 'desc' }, { id: 'desc' }];
  const threaded = q.threaded === '1' || q.threaded === 'true';

  if (!threaded) {
    const rows = await prisma.mailMessage.findMany({ where: { AND: [where, cursorWhere(cursor)] }, select: LIST_SELECT, orderBy: order, take: limit + 1 });
    const page = rows.slice(0, limit);
    const counts = await threadCounts(userId, page.map((r) => r.threadId));
    return { items: page.map((r) => listItem(r, counts.get(r.threadId) || 1)), nextCursor: rows.length > limit ? encodeCursor(page[page.length - 1]) : null };
  }

  // Threaded: one row per thread (its newest message matching the filter). A row is kept only
  // when no newer message of its thread matches, so pages never repeat a thread.
  const items: ListRow[] = [];
  const seen = new Set<string>();
  let cur = cursor;
  let more = false;
  for (let round = 0; round < 10 && items.length < limit; round++) {
    const batch = await prisma.mailMessage.findMany({ where: { AND: [where, cursorWhere(cur)] }, select: LIST_SELECT, orderBy: order, take: limit * 2 });
    if (!batch.length) { more = false; break; }
    const tids = [...new Set(batch.map((b) => b.threadId))];
    const newest = await prisma.mailMessage.groupBy({ by: ['threadId'], where: { AND: [where, { threadId: { in: tids } }] }, _max: { date: true } });
    const maxDate = new Map(newest.map((n) => [n.threadId, n._max.date?.getTime()]));
    for (const b of batch) {
      if (seen.has(b.threadId)) continue;
      if (maxDate.get(b.threadId) !== b.date.getTime()) { seen.add(b.threadId); continue; }
      seen.add(b.threadId);
      items.push(b);
      if (items.length >= limit) break;
    }
    cur = { date: batch[batch.length - 1].date, id: batch[batch.length - 1].id };
    more = batch.length === limit * 2;
    if (items.length >= limit) { more = true; break; }
    if (!more) break;
  }
  const counts = await threadCounts(userId, items.map((r) => r.threadId));
  const last = items[items.length - 1];
  return { items: items.map((r) => listItem(r, counts.get(r.threadId) || 1)), nextCursor: more && last ? encodeCursor(last) : null };
}

/** Messages per thread across the user's accounts (trash/spam excluded). */
export async function threadCounts(userId: string, threadIds: string[]) {
  const ids = [...new Set(threadIds)];
  if (!ids.length) return new Map<string, number>();
  const accountIds = await ownAccountIds(userId);
  const g = await prisma.mailMessage.groupBy({
    by: ['threadId'],
    where: { threadId: { in: ids }, accountId: { in: accountIds }, folder: { OR: [{ specialUse: null }, { specialUse: { notIn: HIDDEN_FROM_UNIFIED } }] } },
    _count: { _all: true },
  });
  return new Map(g.map((x) => [x.threadId, x._count._all]));
}

export async function ownMessage(userId: string, id: unknown) {
  if (typeof id !== 'string' || !id) throw new HttpError(404, 'Message not found');
  const m = await prisma.mailMessage.findFirst({ where: { id, account: { userId } }, include: { folder: true, account: true } });
  if (!m) throw new HttpError(404, 'Message not found');
  return m;
}

export function messageHeaders(m: MailMessage) {
  return {
    messageId: m.messageId, inReplyTo: m.inReplyTo, references: m.references, replyTo: m.replyTo, cc: m.cc, bcc: m.bcc,
    listUnsubscribe: m.listUnsubscribe, date: m.date,
  };
}

export { hasRemoteImages };

/* ── counts ────────────────────────────────────────────────────────────── */
export async function mailCounts(userId: string) {
  const now = new Date();
  const accounts = await prisma.mailAccount.findMany({ where: { userId }, select: { id: true } });
  const ids = accounts.map((a) => a.id);
  const out = {
    total: { unread: 0 },
    accounts: {} as Record<string, { unread: number; inbox: number }>,
    categories: Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<string, number>,
    snoozed: 0,
    drafts: 0,
    scheduled: 0,
  };
  if (!ids.length) return out;
  const notSnoozed = { OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: now } }] };
  const inbox = { accountId: { in: ids }, folder: { specialUse: 'inbox' }, ...notSnoozed };
  const [unreadByAcc, totalByAcc, byCat, snoozed, drafts, scheduled] = await Promise.all([
    prisma.mailMessage.groupBy({ by: ['accountId'], where: { ...inbox, seen: false }, _count: { _all: true } }),
    prisma.mailMessage.groupBy({ by: ['accountId'], where: inbox, _count: { _all: true } }),
    prisma.mailMessage.groupBy({ by: ['category'], where: { ...inbox, seen: false }, _count: { _all: true } }),
    prisma.mailMessage.count({ where: { accountId: { in: ids }, snoozedUntil: { gt: now } } }),
    prisma.mailMessage.count({ where: { accountId: { in: ids }, folder: { specialUse: 'drafts' } } }),
    prisma.mailOutbox.count({ where: { userId, status: 'queued' } }),
  ]);
  for (const id of ids) out.accounts[id] = { unread: 0, inbox: 0 };
  for (const g of unreadByAcc) { out.accounts[g.accountId].unread = g._count._all; out.total.unread += g._count._all; }
  for (const g of totalByAcc) out.accounts[g.accountId].inbox = g._count._all;
  for (const g of byCat) out.categories[g.category] = g._count._all;
  out.snoozed = snoozed;
  out.drafts = drafts;
  out.scheduled = scheduled;
  return out;
}

/* ── actions ───────────────────────────────────────────────────────────── */
export const ACTIONS = ['read', 'unread', 'star', 'unstar', 'archive', 'trash', 'delete', 'spam', 'notspam', 'move', 'label', 'unlabel', 'snooze', 'unsnooze', 'pin', 'unpin', 'category', 'priority'] as const;
export type MailAction = (typeof ACTIONS)[number];

type Msg = MailMessage & { folder: { id: string; path: string; specialUse: string | null }; account: MailAccount };

/** Unique negative uid for rows that only exist locally (moved, not yet re-synced). */
let localSeq = 0;
export const localUid = () => -(BigInt(Date.now()) * BigInt(1000) + BigInt(localSeq++ % 1000));

function mirror(label: string, p: Promise<unknown>) {
  p.catch((e) => console.warn(`[mail] ${label} not mirrored to the server: ${String(e?.code || e?.message || e).slice(0, 120)}`));
}

async function folderFor(accountId: string, specialUse: string | string[]) {
  const uses = Array.isArray(specialUse) ? specialUse : [specialUse];
  for (const u of uses) {
    const f = await prisma.mailFolder.findFirst({ where: { accountId, specialUse: u } });
    if (f) return f;
  }
  return null;
}

/** Applies an action to the caller's messages. DB first; IMAP mirrored in the background. */
export async function applyAction(userId: string, ids: string[], action: MailAction, value: unknown) {
  const msgs = (await prisma.mailMessage.findMany({
    where: { id: { in: ids }, account: { userId } },
    include: { folder: { select: { id: true, path: true, specialUse: true } }, account: true },
  })) as Msg[];
  if (!msgs.length) throw new HttpError(404, 'Message not found');
  const mids = msgs.map((m) => m.id);
  const groups = new Map<string, Msg[]>(); // account+folder
  for (const m of msgs) {
    const k = `${m.accountId}|${m.folderId}`;
    (groups.get(k) || groups.set(k, []).get(k)!).push(m);
  }
  const eachGroup = (fn: (acc: MailAccount, folder: Msg['folder'], list: Msg[]) => Promise<unknown>) =>
    Promise.all([...groups.values()].map((list) => fn(list[0].account, list[0].folder, list)));
  const live = (acc: MailAccount) => acc.provider !== 'demo';
  const flagAction = async (data: Partial<MailMessage>, flag: string, add: boolean) => {
    await prisma.mailMessage.updateMany({ where: { id: { in: mids } }, data });
    await eachGroup(async (acc, folder, list) => {
      if (live(acc)) mirror(action, mirrorFlags(acc, folder.path, list.map((m) => m.uid), flag, add));
    });
  };

  const moveTo = async (target: (acc: MailAccount) => Promise<{ id: string; path: string } | null>, missing: string) => {
    let moved = 0;
    await eachGroup(async (acc, folder, list) => {
      const dest = await target(acc);
      if (!dest) throw new HttpError(400, `${missing} (${acc.email})`);
      if (dest.id === folder.id) return;
      // Locally: re-home with temporary negative uids; the real ones arrive with the next sync.
      for (const m of list) {
        await prisma.mailMessage.update({ where: { id: m.id }, data: { folderId: dest.id, uid: localUid(), ...(action === 'archive' || action === 'trash' ? { snoozedUntil: null } : {}) } });
      }
      moved += list.length;
      if (live(acc)) {
        mirror(action, mirrorMove(acc, folder.path, list.map((m) => m.uid), dest.path).then(async (map) => {
          for (const m of list) {
            const nu = map.get(Number(m.uid));
            if (nu) await prisma.mailMessage.updateMany({ where: { id: m.id, folderId: dest.id }, data: { uid: BigInt(nu) } }).catch(() => {});
          }
        }));
      }
    });
    return moved;
  };

  switch (action) {
    case 'read': await flagAction({ seen: true }, '\\Seen', true); break;
    case 'unread': await flagAction({ seen: false }, '\\Seen', false); break;
    case 'star': await flagAction({ flagged: true }, '\\Flagged', true); break;
    case 'unstar': await flagAction({ flagged: false }, '\\Flagged', false); break;
    case 'archive': await moveTo((a) => folderFor(a.id, ['archive', 'all']), 'This account has no Archive folder'); break;
    case 'trash': await moveTo((a) => folderFor(a.id, 'trash'), 'This account has no Trash folder'); break;
    case 'spam': await moveTo((a) => folderFor(a.id, 'junk'), 'This account has no Spam folder'); break;
    case 'notspam': await moveTo((a) => folderFor(a.id, 'inbox'), 'This account has no Inbox'); break;
    case 'move': {
      const f = await prisma.mailFolder.findFirst({ where: { id: String(value || ''), account: { userId } } });
      if (!f) throw new HttpError(404, 'Folder not found');
      if (msgs.some((m) => m.accountId !== f.accountId)) throw new HttpError(400, 'Messages can only be moved to a folder of their own account');
      await moveTo(async () => f, 'Folder not found');
      break;
    }
    case 'delete': {
      const notTrash = msgs.filter((m) => m.folder.specialUse !== 'trash' && m.folder.specialUse !== 'junk' && m.folder.specialUse !== 'drafts');
      if (notTrash.length) throw new HttpError(400, 'Only messages in Trash, Spam or Drafts can be deleted permanently. Move them to Trash first.');
      await prisma.mailMessage.deleteMany({ where: { id: { in: mids } } });
      await eachGroup(async (acc, folder, list) => {
        if (live(acc)) mirror('delete', mirrorDelete(acc, folder.path, list.map((m) => m.uid)));
      });
      break;
    }
    case 'label':
    case 'unlabel': {
      const name = String(value ?? '').trim().slice(0, 50);
      if (!name) throw new HttpError(400, 'value (label name) is required');
      for (const m of msgs) {
        const set = new Set(m.labels);
        if (action === 'label') set.add(name); else set.delete(name);
        await prisma.mailMessage.update({ where: { id: m.id }, data: { labels: [...set] } });
      }
      if (action === 'label') await prisma.mailLabel.upsert({ where: { userId_name: { userId, name } }, create: { userId, name }, update: {} });
      break;
    }
    case 'snooze': {
      const d = new Date(String(value || ''));
      if (isNaN(d.getTime()) || d.getTime() <= Date.now()) throw new HttpError(400, 'value must be a future ISO date');
      if (d.getTime() > Date.now() + 366 * 86_400_000) throw new HttpError(400, 'Snooze is limited to one year');
      await prisma.mailMessage.updateMany({ where: { id: { in: mids } }, data: { snoozedUntil: d } });
      break;
    }
    case 'unsnooze': await prisma.mailMessage.updateMany({ where: { id: { in: mids } }, data: { snoozedUntil: null } }); break;
    case 'pin': await prisma.mailMessage.updateMany({ where: { id: { in: mids } }, data: { pinned: true } }); break;
    case 'unpin': await prisma.mailMessage.updateMany({ where: { id: { in: mids } }, data: { pinned: false } }); break;
    case 'category': {
      if (!(CATEGORIES as readonly string[]).includes(String(value))) throw new HttpError(400, `value must be one of ${CATEGORIES.join(', ')}`);
      await prisma.mailMessage.updateMany({ where: { id: { in: mids } }, data: { category: String(value) } });
      break;
    }
    case 'priority': {
      if (!['high', 'normal', 'low'].includes(String(value))) throw new HttpError(400, 'value must be high, normal or low');
      await prisma.mailMessage.updateMany({ where: { id: { in: mids } }, data: { priority: String(value) } });
      break;
    }
  }
  return { ok: true, updated: msgs.length };
}

/** Snoozes that have expired are cleared (the message is back in the inbox views either way). */
export async function wakeSnoozed() {
  const r = await prisma.mailMessage.updateMany({ where: { snoozedUntil: { lte: new Date() } }, data: { snoozedUntil: null } });
  return r.count;
}
