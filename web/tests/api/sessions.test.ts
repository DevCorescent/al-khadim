/**
 * Multiple sessions per account (refresh_tokens — src/server/sessions.ts), exercised with
 * a throw-away staff user. The rules are shared by the four portals; the portal suites
 * (clientAuth, candidateAuth…) cover their own refresh/logout endpoints.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { adminAuth, api, expectStatus, testEmail } from './_client';
import { cleanupTagged, db } from './_authDb';

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

describe('sessions (refresh tokens)', () => {
  let admin: string;
  const email = testEmail('sessions');
  let password = 'Start@12345';
  let userId: string;

  const login = async () => {
    const res = await api('POST', '/auth/login', { email, password });
    expectStatus(res, 200);
    return { access: res.data.accessToken as string, refresh: res.data.refreshToken as string };
  };
  const refresh = (token: string) => api('POST', '/auth/refresh', { refreshToken: token });

  before(async () => {
    admin = await adminAuth();
    const created = await api('POST', '/users', { name: 'Session Tester', email, password, role: 'VIEWER' }, { token: admin });
    expectStatus(created, 201);
    userId = created.data.id;
  });

  after(async () => {
    if (userId) {
      await api('DELETE', `/users/${userId}`, undefined, { token: admin });
      await db.refreshToken.deleteMany({ where: { principalType: 'staff', principalId: userId } });
    }
    await cleanupTagged();
    await db.$disconnect();
  });

  test('only the SHA-256 of a refresh token is stored', async () => {
    const s = await login();
    const row = await db.refreshToken.findUnique({ where: { tokenHash: sha256(s.refresh) } });
    assert.ok(row, 'session row exists');
    assert.equal(row!.principalType, 'staff');
    assert.equal(row!.principalId, userId);
    assert.equal(row!.revokedAt, null);
    assert.equal(await db.refreshToken.count({ where: { tokenHash: s.refresh } }), 0);
  });

  test('two concurrent sessions can both refresh', async () => {
    const a = await login();
    const b = await login();
    assert.notEqual(a.refresh, b.refresh);
    const [ra, rb] = await Promise.all([refresh(a.refresh), refresh(b.refresh)]);
    expectStatus(ra, 200);
    expectStatus(rb, 200);
    assert.notEqual(ra.data.refreshToken, a.refresh);
    // both rotated sessions keep working
    expectStatus(await refresh(ra.data.refreshToken), 200);
    expectStatus(await refresh(rb.data.refreshToken), 200);
    expectStatus(await api('GET', '/auth/me', undefined, { token: ra.data.accessToken }), 200);
  });

  test('reuse of a rotated token is rejected; replay after the grace window revokes that login only', async () => {
    const a = await login();
    const other = await login();
    const r1 = await refresh(a.refresh);
    expectStatus(r1, 200);
    // Immediate reuse (e.g. two tabs racing): rejected, the new token stays valid.
    expectStatus(await refresh(a.refresh), 401);
    const r2 = await refresh(r1.data.refreshToken);
    expectStatus(r2, 200);

    // Replay long after rotation = theft: the whole family is revoked.
    await db.refreshToken.update({ where: { tokenHash: sha256(a.refresh) }, data: { revokedAt: new Date(Date.now() - 5 * 60_000) } });
    expectStatus(await refresh(a.refresh), 401);
    expectStatus(await refresh(r2.data.refreshToken), 401);
    const current = await db.refreshToken.findUnique({ where: { tokenHash: sha256(r2.data.refreshToken) } });
    assert.equal(current!.revokedReason, 'reuse_detected');
    // another device of the same account is unaffected
    expectStatus(await refresh(other.refresh), 200);
  });

  test('logout revokes only the current session', async () => {
    const a = await login();
    const b = await login();
    // The staff frontend sends no body: the session is found from the access token.
    expectStatus(await api('POST', '/auth/logout', {}, { token: a.access }), 200);
    expectStatus(await refresh(a.refresh), 401);
    expectStatus(await refresh(b.refresh), 200);
  });

  test('logout after a refresh still ends that login (sid of an older access token)', async () => {
    const a = await login();
    const r = await refresh(a.refresh);
    expectStatus(r, 200);
    expectStatus(await api('POST', '/auth/logout', {}, { token: a.access }), 200);
    expectStatus(await refresh(r.data.refreshToken), 401);
  });

  test('password change revokes every session', async () => {
    const a = await login();
    const b = await login();
    const ok = await api('PUT', '/auth/change-password', { currentPassword: password, newPassword: 'Changed@12345' }, { token: a.access });
    expectStatus(ok, 200);
    password = 'Changed@12345';
    expectStatus(await refresh(a.refresh), 401);
    expectStatus(await refresh(b.refresh), 401);
    expectStatus(await refresh((await login()).refresh), 200);
  });

  test('admin password reset and deactivation revoke every session', async () => {
    const a = await login();
    expectStatus(await api('POST', `/users/${userId}/reset-password`, { newPassword: 'Reset@12345' }, { token: admin }), 200);
    password = 'Reset@12345';
    expectStatus(await refresh(a.refresh), 401);

    const b = await login();
    expectStatus(await api('PATCH', `/users/${userId}/toggle-active`, undefined, { token: admin }), 200);
    const active = await db.refreshToken.count({ where: { principalType: 'staff', principalId: userId, revokedAt: null } });
    assert.equal(active, 0);
    expectStatus(await api('PATCH', `/users/${userId}/toggle-active`, undefined, { token: admin }), 200);
    expectStatus(await refresh(b.refresh), 401);
  });

  test('at most 10 active sessions; the oldest is revoked', async () => {
    const first = await login();
    for (let i = 0; i < 10; i++) await login();
    const active = await db.refreshToken.count({ where: { principalType: 'staff', principalId: userId, revokedAt: null } });
    assert.equal(active, 10);
    expectStatus(await refresh(first.refresh), 401);
    const row = await db.refreshToken.findUnique({ where: { tokenHash: sha256(first.refresh) } });
    assert.equal(row!.revokedReason, 'session_limit');
  });
});
