/**
 * Mail sync / send integration tests against LOCAL in-process servers only:
 *   - IMAP: hoodiecrow-imap (in-memory, random port on 127.0.0.1)
 *   - SMTP: smtp-server (random port on 127.0.0.1; messages are kept in memory)
 * Nothing ever connects to a real mail server and nothing is delivered.
 *
 *   npx tsx --test tests/mail/imapSmtp.test.ts
 *
 * Uses the database in .env for one throw-away staff user (`mailit_*`, deleted at the end;
 * its mail rows cascade).
 */
import 'dotenv/config';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
// @ts-ignore no types
import hoodiecrow from 'hoodiecrow-imap';
import { SMTPServer } from 'smtp-server';
import { ImapFlow } from 'imapflow';
import { prisma } from '@/lib/prisma';
import { seal } from '@/server/utils/secretBox';
import { setMailTestMode, testConnection } from '@/server/mail/connection';
import { downloadAttachment, fetchBody, syncAccount } from '@/server/mail/sync';
import { applyAction, listMessages } from '@/server/mail/service';
import { createDraft, deleteDraft, processOutbox, queueSend, updateDraft } from '@/server/mail/outbox';

const TAG = `mailit_${Date.now().toString(36)}`;
const DAY = 86_400_000;

const rfcDate = (d: Date) => d.toUTCString().replace('GMT', '+0000');

function raw(o: { from: string; to: string; subject: string; body: string; id: string; date?: Date; inReplyTo?: string; refs?: string; extra?: string; html?: string; attach?: boolean }) {
  const date = rfcDate(o.date || new Date(Date.now() - DAY));
  const head = [
    `From: ${o.from}`, `To: ${o.to}`, `Subject: ${o.subject}`, `Message-ID: ${o.id}`, `Date: ${date}`, 'MIME-Version: 1.0',
    ...(o.inReplyTo ? [`In-Reply-To: ${o.inReplyTo}`] : []), ...(o.refs ? [`References: ${o.refs}`] : []), ...(o.extra ? [o.extra] : []),
  ];
  if (o.attach) {
    return [...head, 'Content-Type: multipart/mixed; boundary="BOUND"', '', '--BOUND', 'Content-Type: text/html; charset=utf-8', '',
      o.html || `<p>${o.body}</p>`, '--BOUND', 'Content-Type: text/plain; name="notes.txt"', 'Content-Disposition: attachment; filename="notes.txt"',
      'Content-Transfer-Encoding: base64', '', Buffer.from('attachment body 123').toString('base64'), '--BOUND--', ''].join('\r\n');
  }
  return [...head, 'Content-Type: text/plain; charset=utf-8', '', o.body, ''].join('\r\n');
}

describe('mail: local IMAP + SMTP', () => {
  let imap: any;
  let smtp: SMTPServer;
  let imapPort = 0;
  let smtpPort = 0;
  const received: { from: string; to: string[]; data: string }[] = [];
  let userId = '';
  let accountId = '';
  const envBefore = process.env.MAIL_DRY_RUN;

  before(async () => {
    setMailTestMode({ allowPrivateHosts: true, insecureTls: true });
    imap = hoodiecrow({
      plugins: ['special-use', 'uidplus', 'move', 'enable', 'condstore', 'id'],
      storage: {
        INBOX: {
          messages: [
            { raw: raw({ from: 'Alice <alice@example.com>', to: 'testuser@example.com', subject: 'Project kickoff', body: 'Hello, can we meet on Monday?', id: '<k1@example.com>', date: new Date(Date.now() - 3 * DAY) }), flags: [] },
            { raw: raw({ from: 'Alice <alice@example.com>', to: 'testuser@example.com', subject: 'Re: Project kickoff', body: 'Following up on this.', id: '<k2@example.com>', inReplyTo: '<k1@example.com>', refs: '<k1@example.com>', date: new Date(Date.now() - 2 * DAY) }), flags: ['\\Seen'] },
            { raw: raw({ from: 'Deals <news@example.org>', to: 'testuser@example.com', subject: 'Weekly offers', body: 'Big savings', id: '<n1@example.org>', extra: 'List-Unsubscribe: <mailto:u@example.org>' }), flags: [] },
            { raw: raw({ from: 'Bob <bob@example.net>', to: 'testuser@example.com', subject: 'Report with attachment', body: 'see attached', html: '<p>Report</p><script>alert(1)</script><img src="https://tracker.example.net/p.gif">', id: '<a1@example.net>', attach: true }), flags: [] },
          ],
        },
        '': {
          separator: '/',
          folders: {
            Sent: { 'special-use': '\\Sent' },
            Drafts: { 'special-use': '\\Drafts' },
            Trash: { 'special-use': '\\Trash' },
            Junk: { 'special-use': '\\Junk' },
            Archive: { 'special-use': '\\Archive' },
          },
        },
      },
    });
    await new Promise<void>((r) => imap.listen(0, '127.0.0.1', r));
    imapPort = (imap.server?.address?.() || imap.address()).port;

    smtp = new SMTPServer({
      secure: false, authOptional: false, allowInsecureAuth: true, disabledCommands: ['STARTTLS'], logger: false,
      onAuth(auth, _s, cb) {
        if (auth.username === 'testuser' && auth.password === 'testpass') cb(null, { user: 'testuser' });
        else cb(new Error('Invalid username or password'));
      },
      onData(stream, session, cb) {
        let data = '';
        stream.on('data', (c) => { data += c.toString(); });
        stream.on('end', () => {
          received.push({ from: (session.envelope.mailFrom as any)?.address, to: session.envelope.rcptTo.map((r) => r.address), data });
          cb();
        });
      },
    });
    await new Promise<void>((r) => smtp.listen(0, '127.0.0.1', r));
    smtpPort = (smtp.server.address() as AddressInfo).port;

    const u = await prisma.user.create({ data: { id: `${TAG}_user`, name: 'Mail IT', email: `${TAG}@example.test`, password: 'x', role: 'VIEWER' } });
    userId = u.id;
  });

  after(async () => {
    setMailTestMode(null);
    if (envBefore === undefined) delete process.env.MAIL_DRY_RUN; else process.env.MAIL_DRY_RUN = envBefore;
    if (userId) await prisma.user.delete({ where: { id: userId } }).catch(() => {});
    await new Promise<void>((r) => imap.close(() => r()));
    await new Promise<void>((r) => smtp.close(() => r()));
    await prisma.$disconnect();
  });

  const cfg = () => ({
    email: 'testuser@example.com', username: 'testuser',
    imap: { host: '127.0.0.1', port: imapPort, secure: false },
    smtp: { host: '127.0.0.1', port: smtpPort, secure: 'starttls' as const },
  });
  const inbox = () => imap.getMailbox('INBOX');

  async function waitFor(fn: () => boolean | Promise<boolean>, ms = 8000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await fn()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.fail('condition not met in time');
  }

  test('connection test: good login passes, wrong password fails on both sides, nothing is sent', async () => {
    const ok = await testConnection(cfg(), { user: 'testuser', pass: 'testpass' });
    assert.equal(ok.ok, true, JSON.stringify(ok));
    const bad = await testConnection(cfg(), { user: 'testuser', pass: 'wrong' });
    assert.equal(bad.ok, false);
    assert.equal(bad.imap.ok, false);
    assert.match(bad.imap.error!, /sign-in|password/i);
    assert.equal(bad.smtp.ok, false);
    assert.equal(received.length, 0);
  });

  test('private hosts are refused outside test mode', async () => {
    setMailTestMode(null);
    const r = await testConnection(cfg(), { user: 'testuser', pass: 'testpass' });
    setMailTestMode({ allowPrivateHosts: true, insecureTls: true });
    assert.equal(r.ok, false);
    assert.match(r.imap.error!, /not allowed/);
  });

  test('initial sync: folders, messages, threads, categories', async () => {
    const acc = await prisma.mailAccount.create({
      data: {
        userId, email: 'testuser@example.com', displayName: 'Test User', provider: 'custom', authType: 'password',
        imapHost: '127.0.0.1', imapPort, imapSecure: false, smtpHost: '127.0.0.1', smtpPort, smtpSecure: 'starttls',
        username: 'testuser', secretSealed: seal('testpass'), status: 'active',
      },
    });
    accountId = acc.id;
    await syncAccount(accountId, { force: true });
    const a = await prisma.mailAccount.findUniqueOrThrow({ where: { id: accountId } });
    assert.equal(a.status, 'active', a.lastError || '');
    const folders = await prisma.mailFolder.findMany({ where: { accountId } });
    const uses = folders.map((f) => f.specialUse).sort();
    for (const u of ['archive', 'drafts', 'inbox', 'junk', 'sent', 'trash']) assert.ok(uses.includes(u), `missing ${u}`);
    const msgs = await prisma.mailMessage.findMany({ where: { accountId }, orderBy: { uid: 'asc' } });
    assert.equal(msgs.length, 4);
    const [k1, k2, promo, att] = msgs;
    assert.equal(k1.threadId, k2.threadId, 'reply shares the thread');
    assert.equal(k1.seen, false);
    assert.equal(k2.seen, true);
    assert.match(k1.snippet, /meet on Monday/);
    assert.equal(promo.category, 'promotions');
    assert.ok(promo.listUnsubscribe);
    assert.equal(att.hasAttachments, true);
    assert.equal((att.attachments as any[])[0].filename, 'notes.txt');

    const list = await listMessages(userId, { view: 'inbox', threaded: '1' });
    assert.equal(list.items.length, 3, 'two kickoff messages are one thread');
    assert.equal(list.items.find((i) => i.subject.includes('kickoff'))!.threadCount, 2);
  });

  test('body fetch is sanitized; attachment downloads', async () => {
    const m = await prisma.mailMessage.findFirstOrThrow({ where: { accountId, subject: 'Report with attachment' }, include: { folder: true, account: true } });
    const body = await fetchBody(m.account, m);
    assert.ok(body);
    assert.doesNotMatch(body!.html, /<script/i);
    assert.match(body!.html, /Report/);
    const attId = (m.attachments as any[])[0].id;
    const file = await downloadAttachment(m.account, m, attId, 1024 * 1024);
    assert.equal(file!.data.toString(), 'attachment body 123');
  });

  test('incremental sync picks up new mail and server-side flag changes', async () => {
    imap.appendMessage('INBOX', [], new Date(), raw({ from: 'Carol <carol@example.com>', to: 'testuser@example.com', subject: 'New arrival', body: 'fresh', id: '<new1@example.com>' }));
    // Another client marks k1 as read on the server (real STORE, so CONDSTORE mod-sequences move).
    const other = new ImapFlow({ host: '127.0.0.1', port: imapPort, secure: false, doSTARTTLS: false, auth: { user: 'testuser', pass: 'testpass' }, logger: false } as any);
    await other.connect();
    const lock = await other.getMailboxLock('INBOX');
    try {
      const uid = inbox().messages.find((x: any) => x.raw.includes('<k1@example.com>')).uid;
      await other.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true });
    } finally { lock.release(); }
    await other.logout();
    await syncAccount(accountId, { force: true });
    const fresh = await prisma.mailMessage.findFirst({ where: { accountId, messageId: '<new1@example.com>' } });
    assert.ok(fresh, 'new message synced');
    const k1row = await prisma.mailMessage.findFirstOrThrow({ where: { accountId, messageId: '<k1@example.com>' } });
    assert.equal(k1row.seen, true, 'flag change mirrored from the server');
  });

  test('local actions are mirrored to the server (star, archive)', async () => {
    const m = await prisma.mailMessage.findFirstOrThrow({ where: { accountId, messageId: '<new1@example.com>' } });
    await applyAction(userId, [m.id], 'star', null);
    await waitFor(() => inbox().messages.some((x: any) => x.raw.includes('<new1@example.com>') && x.flags.includes('\\Flagged')));

    await applyAction(userId, [m.id], 'archive', null);
    const row = await prisma.mailMessage.findUniqueOrThrow({ where: { id: m.id }, include: { folder: true } });
    assert.equal(row.folder.specialUse, 'archive');
    await waitFor(() => imap.getMailbox('Archive').messages.some((x: any) => x.raw.includes('<new1@example.com>')));
    assert.ok(!inbox().messages.some((x: any) => x.raw.includes('<new1@example.com>')), 'moved out of INBOX');
    await waitFor(async () => Number((await prisma.mailMessage.findUniqueOrThrow({ where: { id: m.id } })).uid) > 0);
  });

  test('send: SMTP delivery to the local server + APPEND to Sent', async () => {
    process.env.MAIL_DRY_RUN = 'false';
    const orig = await prisma.mailMessage.findFirstOrThrow({ where: { accountId, messageId: '<k1@example.com>' } });
    const q = await queueSend(userId, { accountId, to: 'Alice <alice@example.com>', bcc: 'hidden@example.com', subject: 'Re: Project kickoff', html: '<p>Monday works.</p>', undoSeconds: 0, inReplyTo: '<k1@example.com>', references: '<k1@example.com>' });
    assert.ok(q.outboxId);
    await processOutbox();
    const row = await prisma.mailOutbox.findUniqueOrThrow({ where: { id: q.outboxId } });
    assert.equal(row.status, 'sent', row.error || '');
    assert.equal(received.length, 1);
    assert.deepEqual(received[0].to.sort(), ['alice@example.com', 'hidden@example.com']);
    assert.doesNotMatch(received[0].data.split('\r\n\r\n')[0], /^Bcc:/mi, 'Bcc is not in the delivered headers');
    assert.match(received[0].data, /In-Reply-To: <k1@example.com>/);
    assert.ok(imap.getMailbox('Sent').messages.length === 1, 'copy appended to Sent');
    const local = await prisma.mailMessage.findFirst({ where: { accountId, folder: { specialUse: 'sent' } } });
    assert.ok(local && local.uid > BigInt(0), 'local Sent copy carries the APPENDUID');
    assert.equal(local!.threadId, orig.threadId, 'reply joins the thread');
    assert.equal((await prisma.mailMessage.findUniqueOrThrow({ where: { id: orig.id } })).answered, true);
  });

  test('MAIL_DRY_RUN: nothing reaches the SMTP server, outbox marked sent', async () => {
    process.env.MAIL_DRY_RUN = 'true';
    const before = received.length;
    const sentBefore = imap.getMailbox('Sent').messages.length;
    const q = await queueSend(userId, { accountId, to: 'someone@example.com', subject: 'Dry run', html: '<p>x</p>', undoSeconds: 0 });
    await processOutbox();
    assert.equal((await prisma.mailOutbox.findUniqueOrThrow({ where: { id: q.outboxId } })).status, 'sent');
    assert.equal(received.length, before);
    assert.equal(imap.getMailbox('Sent').messages.length, sentBefore, 'no APPEND in dry-run');
  });

  test('drafts are saved to the server Drafts folder and removed again', async () => {
    const d = await createDraft(userId, { accountId, to: 'alice@example.com', subject: 'Draft subject', html: '<p>draft</p>' });
    const drafts = () => imap.getMailbox('Drafts').messages;
    assert.equal(drafts().length, 1);
    assert.ok(drafts()[0].flags.includes('\\Draft'));
    const u = await updateDraft(userId, d.id, { to: 'alice@example.com', subject: 'Draft subject v2', html: '<p>draft 2</p>' });
    await waitFor(() => drafts().filter((x: any) => !x.flags.includes('\\Deleted')).length === 1 && drafts().some((x: any) => x.raw.includes('v2')));
    await deleteDraft(userId, u.id);
    await waitFor(() => drafts().filter((x: any) => !x.flags.includes('\\Deleted')).length === 0);
    assert.equal(await prisma.mailMessage.count({ where: { accountId, folder: { specialUse: 'drafts' } } }), 0);
  });

  test('UIDVALIDITY change resyncs the folder', async () => {
    const mb = inbox();
    mb.uidvalidity = (mb.uidvalidity || 1) + 100;
    await syncAccount(accountId, { force: true });
    const n = await prisma.mailMessage.count({ where: { accountId, folder: { specialUse: 'inbox' } } });
    assert.equal(n, mb.messages.length);
  });

  test('auth failure marks the account as error and stops syncing it', async () => {
    imap.users.testuser.password = 'changed';
    await syncAccount(accountId, { force: true });
    const a = await prisma.mailAccount.findUniqueOrThrow({ where: { id: accountId } });
    assert.equal(a.status, 'error');
    assert.match(a.lastError || '', /Sign-in failed/);
    imap.users.testuser.password = 'testpass';
  });
});
