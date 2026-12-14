/**
 * Short-TTL in-process cache for expensive, read-only assistant tools
 * (business overview, aging, KPI summaries…). Entries are keyed by the user id,
 * a hash of the user's effective permissions and the exact arguments, so one
 * user's (or one permission set's) figures are never served to another. The
 * permission re-check in executeTool() always runs before the cache is read.
 *
 * Any confirmed assistant action clears the cache (see confirmAction), and the
 * TTL is short, so a figure is at most ~a minute stale.
 */
import { createHash } from 'crypto';

/** Tool name → TTL (ms). Only side-effect-free tools belong here. */
export const CACHEABLE_TOOLS: Record<string, number> = {
  getBusinessOverview: 60_000,
  getReceivablesAging: 60_000,
  getCompanyKPISummary: 60_000,
  getFinancialKPISummary: 60_000,
  getHeadcount: 120_000,
  getComplianceStatus: 120_000,
  getCandidatePipelineSummary: 60_000,
  getSalesPipelineReport: 60_000,
  getEmailStats: 120_000,
};

const MAX_ENTRIES = 300;
const store = new Map<string, { at: number; ttl: number; value: Promise<any> }>();

function stable(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${stable((v as any)[k])}`).join(',')}}`;
}

export function cacheKey(tool: string, userId: string, perms: unknown, args: unknown) {
  const permHash = createHash('sha1').update(stable(perms)).digest('base64url').slice(0, 16);
  return `${tool}|${userId}|${permHash}|${stable(args)}`;
}

/**
 * Returns the cached promise for `key`, or runs `fn` and caches it. Failed
 * results are evicted so an error is never cached. Concurrent identical calls
 * share one in-flight promise.
 */
export function cached<T>(key: string, ttl: number, fn: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = store.get(key);
  if (hit && now - hit.at < hit.ttl) return hit.value;
  const value = fn();
  store.set(key, { at: now, ttl, value });
  value.catch(() => { if (store.get(key)?.value === value) store.delete(key); });
  if (store.size > MAX_ENTRIES) {
    for (const [k, e] of store) { if (now - e.at >= e.ttl || store.size > MAX_ENTRIES) store.delete(k); if (store.size <= MAX_ENTRIES * 0.8) break; }
  }
  return value;
}

/** Drop everything (after a confirmed action changed data). */
export function clearToolCache() {
  store.clear();
}
