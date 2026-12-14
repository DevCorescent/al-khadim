import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { TAG, adminAuth, api, expectStatus, staffWithRole } from './_client';
import { staffUser, staffWithPermissions } from './_rbac';
import { disconnectDb, prisma } from './_emailDb';

/**
 * Professional mailbox API (/api/mail). No real mail server is ever contacted:
 * user A gets a provider "demo" account written straight to the database (the API
 * only connects accounts after a live IMAP/SMTP login), sends go to the JSON
 * transport (demo accounts never use SMTP; the test server runs with MAIL_DRY_RUN),
 * and the connection test is only exercised with hosts the SSRF guard refuses.
 * Everything created here is removed in `after`.
 */
describe('mail', () => {
  let a: Awaited<ReturnType<typeof staffWithRole>>;
  let b: Awaited<ReturnType<typeof staffWithRole>>;
  let noMail: Awaited<ReturnType<typeof staffWithPermissions>>;
  let viewOnly: Awaited<ReturnType<typeof staffWithPermissions>>;
  let superToken: string;
  const accId = `mailtest_${TAG}_acc`;
  const fld = (k: string) => `mailtest_${TAG}_${k}`;
  const msg = (k: string | number) => `mailtest_${TAG}_m${k}`;
  const uploads: string[] = [];

  before(async () => {
    superToken = await adminAuth();
    a = await staffUser('mail-a', 'RECRUITER');
    b = await staffUser('mail-b', 'RECRUITER');
    noMail = await staffWithPermissions({ dashboard: ['view'] });
    viewOnly = await staffWithPermissions({ dashboard: ['view'], mailbox: ['view'] });

    await prisma.mailAccount.create({
      data: {
        id: accId, userId: a.user.id, email: `mailtest.${TAG}@example.com`, displayName: 'Mail Test', color: '#2563eb', provider: 'demo',
        imapHost: 'imap.example.com', imapPort: 993, smtpHost: 'smtp.example.com', smtpPort: 465, username: 'x', secretSealed: 'demo-no-credentials',
      },
    });
    await prisma.mailFolder.createMany({
      data: [['inbox', 'INBOX'], ['sent', 'Sent'], ['drafts', 'Drafts'], ['archive', 'Archive'], ['trash', 'Trash'], ['junk', 'Spam']]
        .map(([use, name]) => ({ id: fld(use), accountId: accId, path: name, name, specialUse: use })),
    });
    const base = { accountId: accId, folderId: fld('inbox'), to: [{ name: '', email: `mailtest.${TAG}@example.com` }], bodyHtml: '<p>Hello <img src="https://tracker.example.net/p.gif"></p>', bodyText: 'Hello', bodyFetchedAt: new Date() };
    await prisma.mailMessage.createMany({
      data: [
        { ...base, id: msg(1), uid: 1, messageId: `<1.${TAG}@example.org>`, threadId: `t${TAG}a`, subject: 'Quarterly plan', fromName: 'Alice Example', fromEmail: 'alice@example.org', date: new Date(Date.now() - 3600_000), snippet: 'Hello', category: 'primary',
          hasAttachments: true, attachments: [{ id: 'a1', filename: 'plan.pdf', contentType: 'application/pdf', size: 1200, inline: false }] },
        { ...base, id: msg(2), uid: 2, messageId: `<2.${TAG}@example.org>`, threadId: `t${TAG}a`, subject: 'Re: Quarterly plan', fromName: 'Alice Example', fromEmail: 'alice@example.org', date: new Date(Date.now() - 1800_000), snippet: 'Follow-up', category: 'primary' },
        { ...base, id: msg(3), uid: 3, messageId: `<3.${TAG}@example.net>`, threadId: `t${TAG}b`, subject: 'Big sale', fromName: 'Shop', fromEmail: 'news@example.net', date: new Date(Date.now() - 600_000), snippet: 'Sale', category: 'promotions' },
      ],
    });
  });

  after(async () => {
    await prisma.mailAccount.deleteMany({ where: { id: accId } }).catch(() => {});
    for (const u of [a, b, noMail, viewOnly]) if (u) await prisma.mailAccount.deleteMany({ where: { userId: u.user.id } }).catch(() => {});
    if (uploads.length) {
      const { deleteUpload } = await import('@/server/storage');
      const rows = await prisma.mailUpload.findMany({ where: { id: { in: uploads } } });
      for (const r of rows) await deleteUpload(r.storagePath);
      await prisma.mailUpload.deleteMany({ where: { id: { in: uploads } } });
    }
    if (a) await prisma.mailLabel.deleteMany({ where: { userId: a.user.id } });
    await a?.cleanup();
    await b?.cleanup();
    await noMail?.cleanup();
    await viewOnly?.cleanup();
    await disconnectDb();
  });

  /* ── auth & permissions ─────────────────────────────────────────────── */
  test('requires a staff token', async () => {
    expectStatus(await api('GET', '/mail/accounts'), 401);
    expectStatus(await api('GET', '/mail/counts'), 401);
  });

  test('requires mailbox:view (403 without it)', async () => {
    for (const [m, p] of [['GET', '/mail/accounts'], ['GET', '/mail/messages'], ['GET', '/mail/counts'], ['GET', '/mail/providers'], ['POST', '/mail/send']] as const) {
      expectStatus(await api(m, p, m === 'POST' ? {} : undefined, { token: noMail.token }), 403);
    }
  });

  test('connecting needs mailbox:connect', async () => {
    expectStatus(await api('GET', '/mail/accounts', undefined, { token: viewOnly.token }), 200);
    const body = { email: 'x@example.com', password: 'p', imap: { host: 'imap.example.com', port: 993, secure: true }, smtp: { host: 'smtp.example.com', port: 465, secure: 'ssl' } };
    expectStatus(await api('POST', '/mail/accounts/test', body, { token: viewOnly.token }), 403);
    expectStatus(await api('POST', '/mail/accounts', { ...body, provider: 'custom', displayName: 'x' }, { token: viewOnly.token }), 403);
    expectStatus(await api('GET', '/mail/oauth/google/start', undefined, { token: viewOnly.token }), 403);
  });

  test('settings and usage are admin-only', async () => {
    expectStatus(await api('GET', '/mail/settings', undefined, { token: a.token }), 403);
    expectStatus(await api('PUT', '/mail/settings', {}, { token: a.token }), 403);
    const s = await api('GET', '/mail/settings', undefined, { token: superToken });
    expectStatus(s, 200);
    assert.match(s.data.redirectUris.google, /\/api\/mail\/oauth\/google\/callback$/);
    assert.equal(typeof s.data.google.clientSecretSet, 'boolean');
    assert.ok(!('clientSecret' in s.data.google));
    expectStatus(await api('GET', '/mail/admin/usage', undefined, { token: a.token }), 403);
    const u = await api('GET', '/mail/admin/usage', undefined, { token: superToken });
    expectStatus(u, 200);
    const mine = u.data.find((r: any) => r.userId === a.user.id);
    assert.equal(mine.accounts, 1);
    assert.ok(!JSON.stringify(u.data).includes('Quarterly plan'), 'usage never includes content');
  });

  /* ── providers & detection ──────────────────────────────────────────── */
  test('providers list the presets', async () => {
    const r = await api('GET', '/mail/providers', undefined, { token: a.token });
    expectStatus(r, 200);
    const keys = r.data.map((p: any) => p.key);
    for (const k of ['google', 'microsoft', 'zoho', 'titan', 'godaddy', 'hostinger', 'namecheap', 'yahoo', 'icloud', 'cpanel', 'custom']) assert.ok(keys.includes(k), k);
    const ms = r.data.find((p: any) => p.key === 'microsoft');
    assert.deepEqual(ms.auth, ['oauth_microsoft']);
    assert.ok(Array.isArray(ms.help.steps));
  });

  test('detect: known domains and validation', async () => {
    const g = await api('POST', '/mail/detect', { email: 'someone@gmail.com' }, { token: a.token });
    expectStatus(g, 200);
    assert.equal(g.data.provider, 'google');
    assert.equal(g.data.settings.imap.host, 'imap.gmail.com');
    const m = await api('POST', '/mail/detect', { email: 'someone@outlook.com' }, { token: a.token });
    assert.equal(m.data.provider, 'microsoft');
    assert.deepEqual(m.data.auth, ['oauth_microsoft']);
    const y = await api('POST', '/mail/detect', { email: 'someone@yahoo.com' }, { token: a.token });
    assert.equal(y.data.provider, 'yahoo');
    expectStatus(await api('POST', '/mail/detect', { email: 'nope' }, { token: a.token }), 400);
  });

  test('connection test refuses private / loopback hosts (SSRF guard) and sends nothing', async () => {
    const r = await api('POST', '/mail/accounts/test', {
      email: 'x@example.com', password: 'p', imap: { host: '127.0.0.1', port: 5432, secure: false }, smtp: { host: 'localhost', port: 25, secure: 'starttls' },
    }, { token: a.token });
    expectStatus(r, 200);
    assert.equal(r.data.ok, false);
    assert.match(r.data.imap.error, /not allowed/);
    assert.match(r.data.smtp.error, /not allowed/);
    const c = await api('POST', '/mail/accounts', { email: `x.${TAG}@example.com`, provider: 'demo', password: 'p', displayName: 'x' }, { token: a.token });
    expectStatus(c, 400);
  });

  /* ── accounts, folders, messages ────────────────────────────────────── */
  test('accounts and folders are per user', async () => {
    const ra = await api('GET', '/mail/accounts', undefined, { token: a.token });
    expectStatus(ra, 200);
    assert.equal(ra.data.length, 1);
    assert.equal(ra.data[0].id, accId);
    assert.ok(!('secretSealed' in ra.data[0]));
    assert.equal(ra.data[0].unread, 3);
    const rb = await api('GET', '/mail/accounts', undefined, { token: b.token });
    assert.equal(rb.data.length, 0);
    const f = await api('GET', `/mail/folders?accountId=${accId}`, undefined, { token: a.token });
    expectStatus(f, 200);
    assert.equal(f.data[0].specialUse, 'inbox');
    assert.equal(f.data[0].unreadCount, 3);
  });

  test('list: unified inbox, category filter, threading, search, paging', async () => {
    const all = await api('GET', '/mail/messages?view=inbox', undefined, { token: a.token });
    expectStatus(all, 200);
    assert.equal(all.data.items.length, 3);
    assert.equal(all.data.items[0].id, msg(3), 'newest first');
    const promo = await api('GET', '/mail/messages?view=inbox&category=promotions', undefined, { token: a.token });
    assert.deepEqual(promo.data.items.map((i: any) => i.id), [msg(3)]);
    const th = await api('GET', '/mail/messages?view=inbox&threaded=1', undefined, { token: a.token });
    assert.equal(th.data.items.length, 2);
    assert.equal(th.data.items.find((i: any) => i.threadId === `t${TAG}a`).threadCount, 2);
    const q = await api('GET', `/mail/messages?view=inbox&q=quarterly&hasAttachments=1`, undefined, { token: a.token });
    assert.deepEqual(q.data.items.map((i: any) => i.id), [msg(1)]);
    const p1 = await api('GET', '/mail/messages?view=inbox&limit=2', undefined, { token: a.token });
    assert.ok(p1.data.nextCursor);
    const p2 = await api('GET', `/mail/messages?view=inbox&limit=2&cursor=${p1.data.nextCursor}`, undefined, { token: a.token });
    assert.deepEqual(p2.data.items.map((i: any) => i.id), [msg(1)]);
    assert.equal(p2.data.nextCursor, null);
    expectStatus(await api('GET', '/mail/messages?view=nope', undefined, { token: a.token }), 400);
  });

  test('detail: blocks remote images, thread, peek vs mark-read, attachment download', async () => {
    const peek = await api('GET', `/mail/messages/${msg(1)}?peek=1`, undefined, { token: a.token });
    expectStatus(peek, 200);
    assert.match(peek.data.bodyHtml, /data-src="https:\/\/tracker/);
    assert.equal(peek.data.remoteImages, true);
    assert.equal(peek.data.thread.length, 2);
    assert.equal(peek.data.seen, false);
    const imgs = await api('GET', `/mail/messages/${msg(1)}?images=1`, undefined, { token: a.token });
    assert.match(imgs.data.bodyHtml, / src="https:\/\/tracker/);
    assert.equal(imgs.data.seen, true);
    const att = await api('GET', `/mail/messages/${msg(1)}/attachments/a1`, undefined, { token: a.token });
    expectStatus(att, 200);
    assert.match(att.headers.get('content-disposition') || '', /attachment; filename="plan.pdf"/);
    expectStatus(await api('GET', `/mail/messages/${msg(1)}/attachments/zz`, undefined, { token: a.token }), 404);
  });

  test('privacy: another user (and Super Admin) gets 404 for every id of A', async () => {
    for (const token of [b.token, superToken]) {
      expectStatus(await api('GET', `/mail/messages/${msg(1)}`, undefined, { token }), 404);
      expectStatus(await api('GET', `/mail/messages/${msg(1)}/attachments/a1`, undefined, { token }), 404);
      expectStatus(await api('GET', `/mail/messages?accountId=${accId}`, undefined, { token }), 404);
      expectStatus(await api('GET', `/mail/messages?view=folder&folderId=${fld('inbox')}`, undefined, { token }), 404);
      expectStatus(await api('GET', `/mail/folders?accountId=${accId}`, undefined, { token }), 404);
      expectStatus(await api('PUT', `/mail/accounts/${accId}`, { displayName: 'hijack' }, { token }), 404);
      expectStatus(await api('POST', `/mail/accounts/${accId}/sync`, {}, { token }), 404);
      expectStatus(await api('POST', '/mail/messages/actions', { ids: [msg(1)], action: 'trash' }, { token }), 404);
      expectStatus(await api('POST', '/mail/send', { accountId: accId, to: 'x@example.com', subject: 's', html: 'h' }, { token }), 404);
      expectStatus(await api('POST', '/mail/ai/summarize', { messageId: msg(1) }, { token }), (await aiConfigured()) ? 404 : 503);
      expectStatus(await api('DELETE', `/mail/accounts/${accId}`, undefined, { token }), 404);
      const own = await api('GET', '/mail/messages?view=inbox', undefined, { token });
      assert.ok(!own.data.items.some((i: any) => i.accountId === accId));
    }
    const still = await prisma.mailMessage.findUnique({ where: { id: msg(1) } });
    assert.equal(still?.folderId, fld('inbox'));
    assert.equal((await prisma.mailAccount.findUnique({ where: { id: accId } }))?.displayName, 'Mail Test');
  });

  test('actions: read/star/label/snooze/archive/trash/delete + counts', async () => {
    const act = (ids: string[], action: string, value?: any) => api('POST', '/mail/messages/actions', { ids, action, value }, { token: a.token });
    expectStatus(await act([msg(2)], 'star'), 200);
    const starred = await api('GET', '/mail/messages?view=starred', undefined, { token: a.token });
    assert.deepEqual(starred.data.items.map((i: any) => i.id), [msg(2)]);
    expectStatus(await act([msg(2), msg(3)], 'read'), 200);
    expectStatus(await act([msg(3)], 'label', 'Receipts'), 200);
    const lab = await api('GET', '/mail/messages?view=inbox&label=Receipts', undefined, { token: a.token });
    assert.deepEqual(lab.data.items.map((i: any) => i.id), [msg(3)]);
    const labels = await api('GET', '/mail/labels', undefined, { token: a.token });
    assert.ok(labels.data.some((l: any) => l.name === 'Receipts'));

    expectStatus(await act([msg(2)], 'snooze', new Date(Date.now() - 1000).toISOString()), 400);
    expectStatus(await act([msg(2)], 'snooze', new Date(Date.now() + 86_400_000).toISOString()), 200);
    let counts = (await api('GET', '/mail/counts', undefined, { token: a.token })).data;
    assert.equal(counts.snoozed, 1);
    assert.equal(counts.accounts[accId].inbox, 2, 'snoozed message hidden from inbox');
    expectStatus(await act([msg(2)], 'unsnooze'), 200);

    expectStatus(await act([msg(3)], 'delete'), 400); // only from trash
    expectStatus(await act([msg(3)], 'archive'), 200);
    assert.equal((await prisma.mailMessage.findUnique({ where: { id: msg(3) } }))?.folderId, fld('archive'));
    expectStatus(await act([msg(3)], 'trash'), 200);
    expectStatus(await act([msg(3)], 'delete'), 200);
    assert.equal(await prisma.mailMessage.count({ where: { id: msg(3) } }), 0);
    expectStatus(await act([msg(1)], 'move', fld('junk')), 200);
    expectStatus(await act([msg(1)], 'notspam'), 200);
    assert.equal((await prisma.mailMessage.findUnique({ where: { id: msg(1) } }))?.folderId, fld('inbox'));
    expectStatus(await act([msg(1)], 'bogus'), 400);

    counts = (await api('GET', '/mail/counts', undefined, { token: a.token })).data;
    assert.equal(counts.total.unread, 0);
    assert.equal(counts.accounts[accId].inbox, 2);
  });

  test('notifications: new unread inbox mail since a time', async () => {
    await prisma.mailMessage.update({ where: { id: msg(2) }, data: { seen: false } });
    const r = await api('GET', `/mail/notifications?since=${encodeURIComponent(new Date(Date.now() - 3600_000).toISOString())}`, undefined, { token: a.token });
    expectStatus(r, 200);
    assert.ok(r.data.items.some((i: any) => i.id === msg(2)));
    assert.equal(r.data.counts.total.unread, 1);
    const none = await api('GET', `/mail/notifications?since=${encodeURIComponent(new Date(Date.now() + 60_000).toISOString())}`, undefined, { token: a.token });
    assert.equal(none.data.items.length, 0);
  });

  /* ── compose ────────────────────────────────────────────────────────── */
  test('uploads: blocked types refused, files are private', async () => {
    const fd = new FormData();
    fd.append('file', new Blob(['hello attachment'], { type: 'text/plain' }), 'notes.txt');
    const up = await api('POST', '/mail/uploads', fd, { token: a.token });
    expectStatus(up, 201);
    uploads.push(up.data.id);
    assert.equal(up.data.filename, 'notes.txt');
    const bad = new FormData();
    bad.append('file', new Blob(['MZ'], { type: 'application/octet-stream' }), 'setup.exe');
    expectStatus(await api('POST', '/mail/uploads', bad, { token: a.token }), 400);
    // B cannot attach A's upload
    expectStatus(await api('POST', '/mail/send', { accountId: accId, to: 'x@example.com', subject: 's', html: 'h', attachments: [up.data.id] }, { token: b.token }), 404);
  });

  test('send → outbox → undo; already-sent cannot be cancelled (409)', async () => {
    expectStatus(await api('POST', '/mail/send', { accountId: accId, subject: 's', html: 'h' }, { token: a.token }), 400); // no recipient
    expectStatus(await api('POST', '/mail/send', { accountId: accId, to: 'not-an-email', subject: 's', html: 'h' }, { token: a.token }), 400);
    expectStatus(await api('POST', '/mail/send', { accountId: accId, to: 'x@example.com', subject: 's', html: 'h', undoSeconds: 99 }, { token: a.token }), 400);
    const s = await api('POST', '/mail/send', { accountId: accId, to: 'Test <recipient@example.com>', subject: `Undo me ${TAG}`, html: '<p>hi</p>', undoSeconds: 30, attachments: uploads }, { token: a.token });
    expectStatus(s, 201);
    assert.ok(s.data.outboxId && s.data.sendAt);
    const ob = await api('GET', '/mail/outbox', undefined, { token: a.token });
    assert.ok(ob.data.some((o: any) => o.id === s.data.outboxId && o.status === 'queued'));
    const bOb = await api('GET', '/mail/outbox', undefined, { token: b.token });
    assert.ok(!bOb.data.some((o: any) => o.id === s.data.outboxId));
    expectStatus(await api('POST', `/mail/send/${s.data.outboxId}/cancel`, {}, { token: b.token }), 404);
    const c = await api('POST', `/mail/send/${s.data.outboxId}/cancel`, {}, { token: a.token });
    expectStatus(c, 200);
    assert.equal(c.data.status, 'cancelled');
    assert.equal(c.data.payload.subject, `Undo me ${TAG}`);

    const sch = await api('POST', '/mail/send', { accountId: accId, to: 'x@example.com', subject: 'sched', html: 'h', sendAt: new Date(Date.now() + 7 * 86_400_000).toISOString() }, { token: a.token });
    expectStatus(sch, 201);
    const counts = (await api('GET', '/mail/counts', undefined, { token: a.token })).data;
    assert.equal(counts.scheduled, 1);
    await prisma.mailOutbox.update({ where: { id: sch.data.outboxId }, data: { status: 'sent' } });
    expectStatus(await api('POST', `/mail/send/${sch.data.outboxId}/cancel`, {}, { token: a.token }), 409);
  });

  test('send is delivered by the worker (demo account → JSON transport, copy in Sent)', async () => {
    const s = await api('POST', '/mail/send', { accountId: accId, to: 'recipient@example.com', subject: `Worker ${TAG}`, html: '<p>hi</p>', undoSeconds: 0, inReplyTo: `<1.${TAG}@example.org>` }, { token: a.token });
    expectStatus(s, 201);
    let row;
    for (let i = 0; i < 60; i++) {
      row = await prisma.mailOutbox.findUnique({ where: { id: s.data.outboxId } });
      if (row?.status === 'sent' || row?.status === 'failed') break;
      await new Promise((r) => setTimeout(r, 500));
    }
    assert.equal(row?.status, 'sent', row?.error || 'worker did not pick it up');
    const sent = await api('GET', `/mail/messages?view=sent&q=${encodeURIComponent(`Worker ${TAG}`)}`, undefined, { token: a.token });
    assert.equal(sent.data.items.length, 1);
    assert.equal((await prisma.mailMessage.findUnique({ where: { id: msg(1) } }))?.answered, true);
  });

  test('drafts: create, update, delete (owner only)', async () => {
    const d = await api('POST', '/mail/drafts', { accountId: accId, to: 'x@example.com', subject: 'Draft 1', html: '<p>d</p>' }, { token: a.token });
    expectStatus(d, 201);
    expectStatus(await api('PUT', `/mail/drafts/${d.data.id}`, { subject: 'hijack' }, { token: b.token }), 404);
    const u = await api('PUT', `/mail/drafts/${d.data.id}`, { to: 'x@example.com', subject: 'Draft 2', html: '<p>d2</p>' }, { token: a.token });
    expectStatus(u, 200);
    const list = await api('GET', '/mail/messages?view=drafts', undefined, { token: a.token });
    assert.deepEqual(list.data.items.map((i: any) => i.subject), ['Draft 2']);
    expectStatus(await api('DELETE', `/mail/drafts/${u.data.id}`, undefined, { token: b.token }), 404);
    expectStatus(await api('DELETE', `/mail/drafts/${u.data.id}`, undefined, { token: a.token }), 200);
  });

  test('contacts autocomplete from mail history', async () => {
    const r = await api('GET', '/mail/contacts?q=alice', undefined, { token: a.token });
    expectStatus(r, 200);
    assert.ok(r.data.some((c: any) => c.email === 'alice@example.org' && c.source === 'mail'));
    const rb = await api('GET', '/mail/contacts?q=alice@example.org', undefined, { token: b.token });
    assert.ok(!rb.data.some((c: any) => c.source === 'mail'), "B never sees A's mail contacts");
  });

  /* ── AI ─────────────────────────────────────────────────────────────── */
  async function aiConfigured() {
    if (process.env.OPENAI_API_KEY) return true;
    const row = await prisma.siteConfig.findUnique({ where: { key: 'ai' } });
    const v: any = row?.value;
    return !!(v?.enabled && v?.apiKey);
  }

  test('AI endpoints return 503 when AI is not configured', async (t) => {
    if (await aiConfigured()) { t.skip('AI is configured on this database'); return; }
    for (const [p, body] of [
      ['/mail/ai/summarize', { messageId: msg(1) }], ['/mail/ai/replies', { messageId: msg(1) }], ['/mail/ai/compose', { prompt: 'hi' }],
      ['/mail/ai/rewrite', { html: '<p>x</p>', mode: 'formal' }], ['/mail/ai/triage', { ids: [msg(1)] }], ['/mail/ai/extract-task', { messageId: msg(1) }],
    ] as const) {
      const r = await api('POST', p, body, { token: a.token });
      expectStatus(r, 503);
      assert.equal(r.data.error, 'AI is not configured');
    }
  });

  test('account update and disconnect', async () => {
    expectStatus(await api('PUT', `/mail/accounts/${accId}`, { color: 'red' }, { token: a.token }), 400);
    const u = await api('PUT', `/mail/accounts/${accId}`, { displayName: 'Renamed', color: '#16a34a', isDefault: true, signatureHtml: '<p>sig</p>' }, { token: a.token });
    expectStatus(u, 200);
    assert.equal(u.data.displayName, 'Renamed');
    expectStatus(await api('DELETE', `/mail/accounts/${accId}`, undefined, { token: a.token }), 200);
    assert.equal(await prisma.mailMessage.count({ where: { accountId: accId } }), 0, 'cached messages removed');
    expectStatus(await api('GET', `/mail/messages/${msg(1)}`, undefined, { token: a.token }), 404);
  });
});
