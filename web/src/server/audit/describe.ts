/**
 * Turns an API request (+ the changes it made) into audit vocabulary: module, action,
 * entity, severity and a one-line human summary ("Updated invoice INV-0042").
 */
import type { AuditChange } from './context';

export type Severity = 'info' | 'warning' | 'critical';

/** First /api path segment → audit module (matches the admin nav groups). */
const MODULE_OF: Record<string, string> = {
  clients: 'crm', deals: 'crm', activities: 'crm', 'follow-ups': 'crm', tasks: 'crm', enquiries: 'crm', crm: 'crm',
  contacts: 'crm', 'client-users': 'crm', 'client-documents': 'crm',
  invoices: 'finance', 'invoice-templates': 'finance', accounting: 'finance', 'bank-accounts': 'finance', budgets: 'finance',
  expenses: 'finance', payroll: 'finance', receivables: 'finance',
  candidates: 'recruitment', jobs: 'recruitment', interviews: 'recruitment', registrations: 'recruitment',
  'profile-changes': 'recruitment', 'profile-shares': 'recruitment', 'candidate-tracking': 'recruitment',
  'document-requests': 'recruitment', 'recruitment-settings': 'recruitment',
  employees: 'hr', attendance: 'hr', leave: 'hr', 'leave-policies': 'hr', shifts: 'hr', timesheets: 'hr', outsourcing: 'hr',
  documents: 'hr', hr: 'hr',
  emails: 'emails', email: 'emails', mail: 'mail',
  pages: 'website',
  users: 'team', roles: 'team',
  'site-config': 'settings', categories: 'settings', industries: 'settings', 'onboarding-documents': 'settings',
  'ai-assistant': 'ai', 'ai-public': 'ai', 'ai-settings': 'ai',
  auth: 'auth', otp: 'auth',
  'candidate-auth': 'candidate-portal', 'client-auth': 'company-portal', 'employee-portal': 'employee-portal',
  'audit-logs': 'system', system: 'system', health: 'system', dashboard: 'system', reports: 'reports', search: 'system',
};

export const AUDIT_MODULES = [
  'auth', 'crm', 'finance', 'recruitment', 'hr', 'emails', 'mail', 'website', 'team', 'settings', 'ai', 'reports',
  'candidate-portal', 'company-portal', 'employee-portal', 'system',
];

const ID_RE = /^(c[a-z0-9]{20,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+|[A-Za-z0-9_-]{24,})$/;
export const isIdSegment = (s: string) => ID_RE.test(s);

/** `/api/invoices/ck…/send` → ['invoices', 'ck…', 'send'] */
export function apiSegments(pathname: string): string[] {
  return pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean).map((s) => decodeURIComponent(s));
}

/** Path with ids replaced, for grouping: /api/invoices/:id/send */
export function normalizePath(pathname: string): string {
  return '/' + ['api', ...apiSegments(pathname).map((s) => (isIdSegment(s) ? ':id' : s))].join('/');
}

export function moduleFor(pathname: string): string {
  const seg = apiSegments(pathname);
  return MODULE_OF[seg[0]] || seg[0] || 'system';
}

/** Verbs recognised as the last path segment (`/invoices/:id/send`). */
const VERBS = [
  'approve', 'reject', 'send', 'resend', 'cancel', 'confirm', 'run', 'import', 'export', 'upload', 'download', 'publish',
  'unpublish', 'duplicate', 'clone', 'convert', 'submit', 'verify', 'invite', 'activate', 'deactivate', 'toggle', 'restore',
  'archive', 'void', 'pay', 'record', 'generate', 'test', 'assign', 'reorder', 'mark', 'revoke', 'close', 'reopen', 'apply',
  'process', 'check-in', 'check-out', 'checkin', 'checkout', 'sync', 'refresh', 'reset', 'complete', 'accept', 'decline',
  'schedule', 'parse', 'bulk', 'merge', 'move', 'share', 'post', 'reverse', 'lock', 'unlock', 'finalize', 'issue',
];

const PAST: Record<string, string> = {
  send: 'Sent', resend: 'Resent', run: 'Ran', pay: 'Paid', reset: 'Reset', post: 'Posted', bulk: 'Bulk-updated',
  'check-in': 'Checked in', 'check-out': 'Checked out', checkin: 'Checked in', checkout: 'Checked out', set: 'Set',
  create: 'Created', update: 'Updated', delete: 'Deleted', upsert: 'Saved', deletemany: 'Deleted', updatemany: 'Updated',
  createmany: 'Created', submit: 'Submitted', cancel: 'Cancelled', share: 'Shared', test: 'Tested', move: 'Moved',
  upload: 'Uploaded', download: 'Downloaded', export: 'Exported', import: 'Imported', record: 'Recorded', issue: 'Issued',
};

export function pastTense(verb: string): string {
  const v = verb.toLowerCase().replace(/_/g, '-');
  if (PAST[v]) return PAST[v];
  const head = v.split('-')[0];
  const rest = v.split('-').slice(1).join(' ');
  const p = PAST[head] || (head.endsWith('e') ? `${head}d` : head.endsWith('y') && !/[aeiou]y$/.test(head) ? `${head.slice(0, -1)}ied` : `${head}ed`);
  const word = p.charAt(0).toUpperCase() + p.slice(1);
  return rest ? `${word} ${rest}` : word;
}

const singular = (w: string) =>
  w.endsWith('ies') ? `${w.slice(0, -3)}y` : /(ss|us|is)$/.test(w) ? w : w.endsWith('ses') ? w.slice(0, -2) : w.endsWith('s') ? w.slice(0, -1) : w;

/** "ClientEnquiry" → "client enquiry" */
export const modelWords = (model: string) => model.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
/** "follow-ups" → "FollowUp" */
export const modelFromSegment = (seg: string) =>
  singular(seg).split(/[-_]/).map((p) => (p ? p[0].toUpperCase() + p.slice(1) : '')).join('');
const words = (seg: string) => singular(seg).replace(/[-_]/g, ' ');

export interface RequestFacts {
  method: string;
  pathname: string;
  status: number;
  changes: AuditChange[];
  error?: string | null;
  /** Response was a file (content-disposition / non-JSON body). */
  isFile?: boolean;
  /** Body email for login attempts. */
  email?: string | null;
}

/** Auth-related actions, by path suffix. */
function authAction(seg: string[], method: string, ok: boolean, status: number): string | null {
  const tail = seg.slice(-1)[0] || '';
  const portal = ['auth', 'candidate-auth', 'client-auth', 'employee-portal', 'otp'].includes(seg[0]);
  if (!portal && !(seg[0] === 'users' && tail === 'reset-password')) return null;
  if (method !== 'POST' && method !== 'PUT' && method !== 'PATCH') return null;
  switch (tail) {
    case 'login': return ok ? 'LOGIN' : status === 429 ? 'LOGIN_RATE_LIMITED' : 'LOGIN_FAILED';
    case 'logout': return 'LOGOUT';
    case 'refresh': return ok ? 'TOKEN_REFRESH' : 'TOKEN_REFRESH_FAILED';
    case 'change-password': return ok ? 'PASSWORD_CHANGED' : 'PASSWORD_CHANGE_FAILED';
    case 'reset-password': return seg[0] === 'users' ? 'PASSWORD_RESET' : ok ? 'PASSWORD_RESET' : 'PASSWORD_RESET_FAILED';
    case 'forgot-password': return 'PASSWORD_RESET_REQUESTED';
    case 'register': return ok ? 'REGISTER' : 'REGISTER_FAILED';
    case 'activate': return ok ? 'ACCOUNT_ACTIVATED' : 'ACCOUNT_ACTIVATION_FAILED';
    case 'send': return seg[0] === 'otp' ? 'OTP_SENT' : null;
    case 'verify': return seg[0] === 'otp' ? (ok ? 'OTP_VERIFIED' : 'OTP_FAILED') : null;
  }
  if (seg[1] === 'accept-invite') return ok ? 'INVITE_ACCEPTED' : 'INVITE_ACCEPT_FAILED';
  return null;
}

const PORTAL_NAME: Record<string, string> = {
  auth: 'the admin panel', 'candidate-auth': 'the candidate portal', 'client-auth': 'the company portal',
  'employee-portal': 'the employee portal', otp: 'OTP',
};

const AUTH_SUMMARY: Record<string, (where: string, email?: string | null) => string> = {
  LOGIN: (w) => `Signed in to ${w}`,
  LOGIN_FAILED: (w, e) => `Failed sign-in to ${w}${e ? ` for ${e}` : ''}`,
  LOGIN_RATE_LIMITED: (w, e) => `Too many sign-in attempts to ${w}${e ? ` for ${e}` : ''}`,
  LOGOUT: (w) => `Signed out of ${w}`,
  TOKEN_REFRESH: (w) => `Refreshed session on ${w}`,
  TOKEN_REFRESH_FAILED: (w) => `Session refresh rejected on ${w}`,
  PASSWORD_CHANGED: () => 'Changed own password',
  PASSWORD_CHANGE_FAILED: () => 'Failed to change own password',
  PASSWORD_RESET: (w) => `Reset a password (${w})`,
  PASSWORD_RESET_FAILED: (w) => `Failed password reset (${w})`,
  PASSWORD_RESET_REQUESTED: (w, e) => `Requested a password reset on ${w}${e ? ` for ${e}` : ''}`,
  REGISTER: (w, e) => `Registered a new account on ${w}${e ? ` (${e})` : ''}`,
  REGISTER_FAILED: (w, e) => `Failed registration on ${w}${e ? ` (${e})` : ''}`,
  ACCOUNT_ACTIVATED: (w) => `Activated an account on ${w}`,
  ACCOUNT_ACTIVATION_FAILED: (w) => `Failed account activation on ${w}`,
  OTP_SENT: (_w, e) => `Sent a one-time code${e ? ` to ${e}` : ''}`,
  OTP_VERIFIED: (_w, e) => `Verified a one-time code${e ? ` for ${e}` : ''}`,
  OTP_FAILED: (_w, e) => `Wrong or expired one-time code${e ? ` for ${e}` : ''}`,
  INVITE_ACCEPTED: (w) => `Accepted an invitation to ${w}`,
  INVITE_ACCEPT_FAILED: (w) => `Failed to accept an invitation to ${w}`,
};

export interface Described {
  module: string;
  action: string;
  entity: string | null;
  entityId: string | null;
  summary: string;
  severity: Severity;
  success: boolean;
}

const SENSITIVE_MODULES = new Set(['team', 'settings']);
const CRITICAL_DELETE = new Set(['users', 'roles', 'invoices', 'payroll', 'accounting', 'audit-logs', 'bank-accounts']);

export function describeRequest(f: RequestFacts): Described {
  const seg = apiSegments(f.pathname);
  const method = f.method.toUpperCase();
  const success = f.status < 400;
  const auditModule = moduleFor(f.pathname);
  const changes = f.changes.filter((c) => c.op !== 'more');

  // entity from the path: the segment before the first id, e.g. /invoices/:id/payments → Invoice :id
  let entity: string | null = null;
  let entityId: string | null = null;
  const idIdx = seg.findIndex((s, i) => i > 0 && isIdSegment(s));
  if (idIdx > 0) {
    entityId = seg[idIdx];
    entity = changes.find((c) => c.id === entityId)?.model || modelFromSegment(seg[idIdx - 1]);
  }
  const primary = (entityId && changes.find((c) => c.id === entityId))
    || changes.find((c) => c.op === 'create' || c.op === 'delete' || c.op === 'update')
    || changes[0];
  if (!entity && primary) { entity = primary.model; entityId = primary.id ?? null; }
  if (!entity && seg[0]) entity = modelFromSegment(seg[seg.length - 1] && !VERBS.includes(seg[seg.length - 1]) ? seg[seg.length - 1] : seg[0]);

  // action
  const tail = seg[seg.length - 1] || '';
  let action = authAction(seg, method, success, f.status);
  let verbWord: string | null = null;
  if (!action) {
    if (f.status === 403) action = 'PERMISSION_DENIED';
    else if (method === 'GET' && f.isFile) action = /export|csv|xlsx|report/i.test(f.pathname) ? 'EXPORT' : 'DOWNLOAD';
    else if (method === 'GET' && /export|csv/i.test(tail)) action = 'EXPORT';
    else {
      const verb = seg.length > 1 ? VERBS.find((v) => tail === v || tail.startsWith(`${v}-`)) : undefined;
      if (verb && !isIdSegment(tail)) { action = tail.replace(/-/g, '_').toUpperCase(); verbWord = tail; }
      else if (method === 'DELETE') action = 'DELETE';
      else if (method === 'POST') action = primary?.op === 'update' && !changes.some((c) => c.op === 'create') ? 'UPDATE' : 'CREATE';
      else if (method === 'PUT' || method === 'PATCH') action = 'UPDATE';
      else action = method;
    }
  }

  // summary
  let summary: string;
  const where = PORTAL_NAME[seg[0]] || seg[0];
  if (AUTH_SUMMARY[action]) {
    summary = AUTH_SUMMARY[action](where, f.email);
    if (action === 'PASSWORD_RESET' && seg[0] === 'users') {
      const u = changes.find((c) => c.model === 'User');
      summary = `Reset the password of ${u?.label || 'a user'}`;
    }
  } else if (action === 'PERMISSION_DENIED') {
    summary = `Permission denied: ${method} ${normalizePath(f.pathname)}`;
  } else if (action === 'EXPORT' || action === 'DOWNLOAD') {
    summary = `${action === 'EXPORT' ? 'Exported' : 'Downloaded'} ${words(entity ? modelWords(entity) : seg[0] || 'file')} file`;
  } else if (primary && success) {
    const verb = verbWord ? pastTense(verbWord) : pastTense(primary.op === 'deleteMany' ? 'delete' : primary.op === 'updateMany' ? 'update' : primary.op === 'createMany' ? 'create' : primary.op);
    const what = primary.count && primary.op.endsWith('Many') ? `${primary.count} ${modelWords(primary.model)} record${primary.count === 1 ? '' : 's'}` : modelWords(primary.model);
    const label = primary.label ? ` ${primary.label}` : '';
    const fields = primary.op === 'update' && primary.fields?.length
      ? ` (${primary.fields.slice(0, 3).map((x) => x.field).join(', ')}${primary.fields.length > 3 ? ` +${primary.fields.length - 3}` : ''})`
      : '';
    const others = changes.length - 1;
    summary = `${verb} ${what}${label}${fields}${others > 0 ? ` and ${others} related record${others === 1 ? '' : 's'}` : ''}`;
  } else {
    const verb = verbWord || (method === 'DELETE' ? 'delete' : method === 'POST' ? (action === 'CREATE' ? 'create' : action.toLowerCase()) : 'update');
    const nounSeg = verbWord ? seg[seg.length - 2] && !isIdSegment(seg[seg.length - 2]) ? seg[seg.length - 2] : (idIdx > 0 ? seg[idIdx - 1] : seg[0]) : (idIdx > 0 ? seg[idIdx - 1] : tail || seg[0]);
    const noun = words(nounSeg || 'record');
    summary = success
      ? `${pastTense(verb)} ${noun}`
      : `Failed to ${verb.replace(/-/g, ' ')} ${noun}${f.error ? `: ${f.error}` : ''}`;
  }
  if (!success && primary == null && f.status >= 500 && !summary.startsWith('Failed')) summary = `Server error: ${summary}`;
  if (summary.length > 300) summary = `${summary.slice(0, 297)}…`;

  // severity
  let severity: Severity = 'info';
  if (f.status >= 500) severity = 'critical';
  else if (method === 'DELETE' && CRITICAL_DELETE.has(seg[0])) severity = 'critical';
  else if (action === 'LOGIN_RATE_LIMITED') severity = 'critical';
  else if (!success || method === 'DELETE' || action === 'EXPORT' || action.startsWith('PASSWORD_') || SENSITIVE_MODULES.has(auditModule) || seg[0] === 'ai-settings') severity = 'warning';
  else if (changes.some((c) => c.op === 'deleteMany' || c.op === 'delete')) severity = 'warning';
  if (success && action === 'PASSWORD_CHANGED') severity = 'info';

  return { module: auditModule, action, entity, entityId, summary, severity, success };
}
