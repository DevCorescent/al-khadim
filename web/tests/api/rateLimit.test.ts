/**
 * Unit tests for the per-IP rate limiter and client-IP resolution (src/server/rateLimit.ts,
 * clientIp in src/server/http.ts). These run in-process: the API test server is started
 * with DISABLE_RATE_LIMIT=true, so 429s can't be observed over HTTP there.
 */
import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { rateLimit } from '../../src/server/rateLimit';
import { HttpError, clientIp } from '../../src/server/http';

const fakeReq = (headers: Record<string, string> = {}) => ({ headers: new Headers(headers), ip: undefined }) as any;
const saved = { TRUST_PROXY: process.env.TRUST_PROXY, TRUST_PROXY_HOPS: process.env.TRUST_PROXY_HOPS, DISABLE_RATE_LIMIT: process.env.DISABLE_RATE_LIMIT };

afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe('clientIp', () => {
  test('ignores X-Forwarded-For unless TRUST_PROXY is set', () => {
    delete process.env.TRUST_PROXY;
    assert.equal(clientIp(fakeReq({ 'x-forwarded-for': '6.6.6.6', 'x-real-ip': '1.2.3.4' })), '1.2.3.4');
    assert.equal(clientIp(fakeReq({ 'x-forwarded-for': '6.6.6.6' })), 'unknown');
    assert.equal(clientIp(fakeReq()), 'unknown');
  });

  test('with TRUST_PROXY uses the rightmost untrusted hop', () => {
    process.env.TRUST_PROXY = 'true';
    delete process.env.TRUST_PROXY_HOPS;
    // a client-supplied value on the left can't pick the bucket
    assert.equal(clientIp(fakeReq({ 'x-forwarded-for': '6.6.6.6, 9.9.9.9' })), '9.9.9.9');
    process.env.TRUST_PROXY_HOPS = '2';
    assert.equal(clientIp(fakeReq({ 'x-forwarded-for': '6.6.6.6, 9.9.9.9, 10.0.0.2' })), '9.9.9.9');
    // shorter chain than hops → leftmost entry
    assert.equal(clientIp(fakeReq({ 'x-forwarded-for': '9.9.9.9' })), '9.9.9.9');
    // no header → falls back to X-Real-IP
    assert.equal(clientIp(fakeReq({ 'x-real-ip': '1.2.3.4' })), '1.2.3.4');
  });
});

describe('rateLimit', () => {
  test('returns 429 with a friendly message and retryAfter once the budget is spent', () => {
    delete process.env.DISABLE_RATE_LIMIT;
    const limit = rateLimit({ windowMs: 60_000, max: 2, message: 'Slow down please.' });
    const req = fakeReq({ 'x-real-ip': '203.0.113.7' });
    limit(req);
    limit(req);
    assert.throws(() => limit(req), (e: any) => {
      assert.ok(e instanceof HttpError);
      assert.equal(e.status, 429);
      assert.equal(e.message, 'Slow down please.');
      const retryAfter = Number(e.extra.retryAfter);
      assert.ok(retryAfter > 0 && retryAfter <= 60);
      return true;
    });
    // another client has its own budget
    limit(fakeReq({ 'x-real-ip': '203.0.113.8' }));
  });

  test('limiters with the same name share one budget', () => {
    delete process.env.DISABLE_RATE_LIMIT;
    const name = `shared-${Date.now()}`;
    const a = rateLimit({ name, windowMs: 60_000, max: 2 });
    const b = rateLimit({ name, windowMs: 60_000, max: 2 });
    const req = fakeReq({ 'x-real-ip': '203.0.113.9' });
    a(req);
    b(req);
    assert.throws(() => a(req), (e: any) => e.status === 429);
  });

  test('DISABLE_RATE_LIMIT turns limits off outside production', () => {
    process.env.DISABLE_RATE_LIMIT = 'true';
    const limit = rateLimit({ windowMs: 60_000, max: 1 });
    const req = fakeReq({ 'x-real-ip': '203.0.113.10' });
    limit(req);
    limit(req);
  });
});
