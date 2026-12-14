/**
 * Redaction and size capping for anything written to the audit log.
 * Secrets never reach the audit table: matching keys are replaced by "[REDACTED]"
 * at any depth, long strings are truncated and big arrays/objects are cut.
 */

/** Keys whose values are secrets (matched case-insensitively against the key name). */
const SECRET_KEY =
  /(password|passwd|passphrase|(^|_|smtp|mail)pass$|secret|token|api_?key|otp|credential|authorization|cookie|private_?key|signature|hash|salt|encrypted|cipher|cvv|^code$)/i;
/** Encrypted columns end in `Enc` (e.g. passwordEnc, usernameEnc). */
const ENC_SUFFIX = /Enc$/;

export const REDACTED = '[REDACTED]';

export function isSecretKey(key: string): boolean {
  return SECRET_KEY.test(key) || ENC_SUFFIX.test(key);
}

const MAX_STRING = 500;
const MAX_ARRAY = 25;
const MAX_KEYS = 60;
const MAX_DEPTH = 5;

/** Deep copy with secrets redacted and sizes capped. Safe for any value (cycles, BigInt, Buffers…). */
export function redact(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value ?? null;
  const t = typeof value;
  if (t === 'string') {
    const s = value as string;
    // data: URLs / base64 blobs (inline images, files) are noise in an audit trail.
    if (s.startsWith('data:') && s.length > 100) return `[data URL, ${s.length} chars]`;
    return s.length > MAX_STRING ? `${s.slice(0, MAX_STRING)}… [+${s.length - MAX_STRING} chars]` : s;
  }
  if (t === 'number' || t === 'boolean') return value;
  if (t === 'bigint') return (value as bigint).toString();
  if (t === 'function' || t === 'symbol') return undefined;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value.toISOString();
  // Prisma Decimal and similar value objects
  if (t === 'object' && typeof (value as any).toFixed === 'function' && typeof (value as any).toString === 'function' && (value as any).constructor?.name?.includes('Decimal')) {
    return (value as any).toString();
  }
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(value)) return `[binary, ${(value as Buffer).length} bytes]`;
  if (value instanceof Uint8Array) return `[binary, ${value.length} bytes]`;
  if (depth >= MAX_DEPTH) return '[…]';
  const obj = value as object;
  if (seen.has(obj)) return '[circular]';
  seen.add(obj);
  if (Array.isArray(value)) {
    const out = value.slice(0, MAX_ARRAY).map((v) => redact(v, depth + 1, seen));
    if (value.length > MAX_ARRAY) out.push(`… +${value.length - MAX_ARRAY} more`);
    return out;
  }
  const out: Record<string, unknown> = {};
  const keys = Object.keys(obj);
  for (const k of keys.slice(0, MAX_KEYS)) {
    const v = (obj as any)[k];
    if (isSecretKey(k)) { out[k] = v === null || v === undefined || v === '' ? v ?? null : REDACTED; continue; }
    const r = redact(v, depth + 1, seen);
    if (r !== undefined) out[k] = r;
  }
  if (keys.length > MAX_KEYS) out['…'] = `+${keys.length - MAX_KEYS} more keys`;
  return out;
}

/** Hard cap on the JSON size of one value; oversize values are replaced by a note + preview. */
export function capJson(value: unknown, maxBytes = 16_000): unknown {
  if (value === null || value === undefined) return null;
  let s: string;
  try { s = JSON.stringify(value); } catch { return '[unserializable]'; }
  if (s === undefined) return null;
  if (s.length <= maxBytes) return value;
  return { truncated: true, bytes: s.length, preview: s.slice(0, Math.min(2000, maxBytes)) };
}

/** Redact + cap in one go. */
export const safe = (value: unknown, maxBytes?: number) => capJson(redact(value), maxBytes);
