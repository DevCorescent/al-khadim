/**
 * Fixed-window, per-IP rate limiter (in-memory, per server process) standing
 * in for express-rate-limit. Create one at module scope and call it at the top
 * of a controller (before reading the body): `const limiter = rateLimit({ name, windowMs, max }); ... limiter(req);`
 *
 * A `name` keeps the counters on globalThis, so limiters with the same name share one
 * budget across route bundles (each Next route bundle evaluates this module separately;
 * without a name, every route gets its own counters). The client address comes from
 * clientIp() — see TRUST_PROXY in src/server/http.ts.
 *
 * Over the limit → HttpError 429 `{ error: message, retryAfter: seconds }`.
 */
import type { NextRequest } from 'next/server';
import { HttpError, clientIp } from './http';

interface Options {
  windowMs: number;
  max: number;
  message?: string;
  /** Shared counter name (see above). */
  name?: string;
}

type Hits = Map<string, { count: number; resetAt: number }>;
const g = globalThis as unknown as { __akRateLimits?: Map<string, Hits> };
const named = g.__akRateLimits ?? (g.__akRateLimits = new Map());

export const RATE_LIMIT_MESSAGE = 'Too many requests, please try again later.';

export function rateLimit({ windowMs, max, message = RATE_LIMIT_MESSAGE, name }: Options) {
  let hits: Hits;
  if (name) {
    hits = named.get(name) ?? new Map();
    named.set(name, hits);
  } else {
    hits = new Map();
  }
  return (req: NextRequest) => {
    // Escape hatch for the automated API tests; never set this in production.
    if (process.env.DISABLE_RATE_LIMIT === 'true' && process.env.NODE_ENV !== 'production') return;
    const now = Date.now();
    const key = clientIp(req);
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
      if (hits.size > 10_000) {
        hits.forEach((v, k) => {
          if (v.resetAt <= now) hits.delete(k);
        });
      }
    }
    if (++entry.count > max) {
      throw new HttpError(429, message, { retryAfter: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) });
    }
  };
}
