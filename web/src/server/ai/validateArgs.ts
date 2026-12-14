/**
 * Validates and normalises a tool call's arguments against the tool's JSON
 * schema (the subset the tools use: string/integer/number/boolean/array, enum,
 * minimum/maximum, required, additionalProperties:false) before the handler
 * runs. Small slips are repaired (enum case, "5" → 5, "true" → true, a single
 * value for an array); anything else becomes one clear, model-readable error
 * listing the allowed values, so the model can correct its call in the next
 * hop instead of the handler failing obscurely or silently ignoring a filter.
 */
import { ToolError } from './tools/_registry';
import { argDate, dubaiKey } from './tools/_util';

const DATE_KEY = /(^date$|Date$|^asOf$)/;

function coerce(key: string, value: any, schema: any, problems: string[]): any {
  if (value === null || value === undefined) return undefined;
  const type = schema?.type;
  if (type === 'array') {
    const list = Array.isArray(value) ? value : [value];
    return list.map((v, i) => coerce(`${key}[${i}]`, v, schema.items || {}, problems)).filter((v) => v !== undefined);
  }
  if (type === 'integer' || type === 'number') {
    const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
    if (!Number.isFinite(n) || (type === 'integer' && !Number.isInteger(n))) { problems.push(`${key} must be ${type === 'integer' ? 'a whole number' : 'a number'}`); return undefined; }
    if (schema.minimum !== undefined && n < schema.minimum) { problems.push(`${key} must be ≥ ${schema.minimum}`); return undefined; }
    if (schema.maximum !== undefined && n > schema.maximum) { problems.push(`${key} must be ≤ ${schema.maximum}`); return undefined; }
    return n;
  }
  if (type === 'boolean') {
    if (typeof value === 'boolean') return value;
    if (value === 'true' || value === 'false') return value === 'true';
    problems.push(`${key} must be true or false`);
    return undefined;
  }
  if (type === 'string') {
    if (typeof value !== 'string') {
      if (typeof value === 'number' || typeof value === 'boolean') value = String(value);
      else { problems.push(`${key} must be a string`); return undefined; }
    }
    if (Array.isArray(schema.enum)) {
      if (schema.enum.includes(value)) return value;
      const fixed = schema.enum.find((e: string) => e.toLowerCase() === value.trim().toLowerCase().replace(/[\s-]+/g, '_') || e.toLowerCase() === value.trim().toLowerCase());
      if (fixed) return fixed;
      problems.push(`${key} must be one of ${schema.enum.join(', ')} (got "${value.slice(0, 40)}")`);
      return undefined;
    }
    const v = value.trim();
    if (DATE_KEY.test(key.replace(/\[\d+\]$/, '')) && v) {
      try { argDate(v, key); } catch (e: any) { problems.push(e.message); return undefined; }
    }
    return v === '' ? undefined : v;
  }
  return value;
}

export function validateArgs(toolName: string, args: any, schema: any): Record<string, any> {
  const input = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  const props: Record<string, any> = schema?.properties || {};
  const problems: string[] = [];
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(input)) {
    if (!props[k]) {
      if (schema?.additionalProperties === false) problems.push(`unknown argument "${k}" (allowed: ${Object.keys(props).join(', ') || 'none'})`);
      continue;
    }
    const c = coerce(k, v, props[k], problems);
    if (c !== undefined) out[k] = c;
  }
  for (const r of schema?.required || []) if (out[r] === undefined) problems.push(`${r} is required`);
  if (typeof out.fromDate === 'string' && typeof out.toDate === 'string' && !problems.length) {
    const f = argDate(out.fromDate, 'fromDate')!; const t = argDate(out.toDate, 'toDate')!;
    if (f > t) problems.push(`fromDate (${dubaiKey(f)}) is after toDate (${dubaiKey(t)})`);
  }
  if (problems.length) throw new ToolError(`Invalid arguments for ${toolName}: ${problems.join('; ')}. Fix them and call the tool again.`);
  return out;
}
