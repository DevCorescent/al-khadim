/**
 * Pure unit tests for the mailbox helpers (no network, no database).
 *   npx tsx --test tests/mail/unit.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { detectProvider, mxToProvider } from '@/server/mail/presets';
import { aiClientOr503 } from '@/server/mail/ai';
import { categorize, computeThreadRoot, normalizeSubject, parseAddressList, prepareHtmlForView, sanitizeEmailHtml, threadIdFor } from '@/server/mail/util';

const noMx = async () => [] as string[];

describe('mail presets', () => {
  test('known domains', async () => {
    assert.equal((await detectProvider('a@gmail.com', noMx))!.provider, 'google');
    assert.equal((await detectProvider('a@outlook.com', noMx))!.provider, 'microsoft');
    assert.equal((await detectProvider('a@zoho.eu', noMx))!.provider, 'zoho_eu');
    assert.equal((await detectProvider('a@icloud.com', noMx))!.provider, 'icloud');
  });
  test('MX mapping', async () => {
    const mx = (hosts: string[]) => async () => hosts;
    assert.equal((await detectProvider('a@acme.test', mx(['aspmx.l.google.com'])))!.provider, 'google');
    assert.equal((await detectProvider('a@acme.test', mx(['acme-test.mail.protection.outlook.com'])))!.provider, 'microsoft');
    assert.equal(mxToProvider(['mx.zoho.com']), 'zoho');
    assert.equal(mxToProvider(['mx1.titan.email']), 'titan');
    assert.equal(mxToProvider(['mailstore1.secureserver.net']), 'godaddy');
    assert.equal(mxToProvider(['mx1.hostinger.com']), 'hostinger');
    assert.equal(mxToProvider(['mx1.privateemail.com']), 'namecheap');
  });
  test('fallback to mail.<domain>', async () => {
    const r = await detectProvider('a@acme.test', noMx);
    assert.equal(r!.provider, null);
    assert.equal(r!.settings.imap.host, 'mail.acme.test');
    assert.equal(await detectProvider('not-an-email', noMx), null);
  });
});

describe('mail util', () => {
  test('addresses', () => {
    assert.deepEqual(parseAddressList('"Doe, Jane" <JANE@example.com>, bob@example.org'), [{ name: 'Doe, Jane', email: 'jane@example.com' }, { name: '', email: 'bob@example.org' }]);
    assert.deepEqual(parseAddressList([{ name: 'A', email: 'a@example.com' }, 'a@example.com']), [{ name: 'A', email: 'a@example.com' }]);
  });
  test('threading', () => {
    assert.equal(threadIdFor(computeThreadRoot('<b@x>', '<a@x>', '<a@x>')), threadIdFor(computeThreadRoot('<a@x>', null, null)));
    assert.equal(normalizeSubject('RE: Fwd: [EXT] Hello  world'), 'hello world');
  });
  test('categories', () => {
    assert.equal(categorize({ fromEmail: 'jobs@linkedin.com', subject: 'x' }).category, 'social');
    assert.equal(categorize({ fromEmail: 'news@shop.example', subject: 'Sale', listUnsubscribe: '<mailto:x>' }).category, 'promotions');
    assert.equal(categorize({ fromEmail: 'no-reply@bank.example', subject: 'Sign-in alert' }).category, 'notifications');
    assert.equal(categorize({ fromEmail: 'billing@host.example', subject: 'Your invoice #12' }).category, 'updates');
    assert.equal(categorize({ fromEmail: 'jane@client.example', subject: 'Meeting' }).category, 'primary');
  });
  test('sanitizing and remote images', () => {
    const s = sanitizeEmailHtml('<p onclick="x()">Hi</p><script>alert(1)</script><iframe src="https://e.example"></iframe><a href="javascript:x">l</a><img src="https://t.example/p.gif">');
    assert.doesNotMatch(s, /script|iframe|onclick|javascript:/i);
    assert.match(s, /target="_blank"/);
    const blocked = prepareHtmlForView(s, false);
    assert.match(blocked, /data-src="https:\/\/t.example\/p.gif"/);
    assert.doesNotMatch(blocked, / src="https:/);
    assert.match(prepareHtmlForView(s, true), / src="https:\/\/t.example/);
  });
});

describe('mail AI', () => {
  test('503 "AI is not configured" when no provider is set up', async () => {
    await assert.rejects(aiClientOr503(async () => ({ configured: false, client: null } as any)), (e: any) => e.status === 503 && e.message === 'AI is not configured');
  });
});
