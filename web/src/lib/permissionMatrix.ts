/**
 * Pure permission data shared by the server (src/server/permissions.ts) and the
 * admin UI (Roles & Permissions page, sidebar, page guards). No runtime deps, so it
 * is safe to import from both client and server code.
 */

export type Permissions = Record<string, string[]>;

/** Every module and the actions it supports. */
export const MODULES: Record<string, string[]> = {
  dashboard:   ['view'],
  candidates:  ['view', 'create', 'edit', 'delete', 'export', 'make_public'],
  jobs:        ['view', 'create', 'edit', 'delete'],
  clients:     ['view', 'create', 'edit', 'delete'],
  interviews:  ['view', 'create', 'edit', 'delete'],
  // Set / replace / revoke the login credentials a candidate uses to attend an
  // interview. Never granted by a preset: SUPER_ADMIN, or a role they assign it to.
  interview_credentials: ['manage'],
  employees:   ['view', 'create', 'edit', 'delete'],
  attendance:  ['view', 'create', 'edit'],
  leave:       ['view', 'approve', 'reject'],
  payroll:     ['view', 'create', 'approve'],
  documents:   ['view', 'upload', 'delete'],
  enquiries:   ['view', 'create', 'edit', 'delete'],
  invoices:    ['view', 'create', 'edit', 'delete'],
  finance:     ['view', 'create', 'edit', 'delete', 'approve'],
  emails:      ['view', 'create', 'edit', 'delete', 'send'],
  // Personal professional mailbox (/mail). Mailboxes are always private to their owner.
  mailbox:     ['view', 'connect'],
  reports:     ['view', 'export'],
  site_editor: ['view', 'edit'],
  pages:       ['view', 'create', 'edit', 'delete', 'publish'],
  users:       ['view', 'create', 'edit', 'delete'],
  settings:    ['view', 'edit'],
};

/** Every action on every module, minus the modules listed in `except`. */
export const allPermissions = (except: string[] = []): Permissions =>
  Object.fromEntries(
    Object.entries(MODULES).map(([m, actions]) => [m, except.includes(m) ? [] : [...actions]]),
  );

/** Default permissions per system role (START.md "Admin Roles"). */
export const ROLE_PRESETS: Record<string, Permissions> = {
  // All modules; user management without delete; system settings read-only.
  ADMIN: {
    ...allPermissions(['interview_credentials']),
    users: ['view', 'create', 'edit'],
    settings: ['view', 'edit'],
  },
  // CRM, ATS and reports.
  MANAGER: {
    dashboard: ['view'],
    mailbox: ['view', 'connect'],
    candidates: ['view', 'create', 'edit', 'export', 'make_public'],
    jobs: ['view', 'create', 'edit'],
    clients: ['view', 'create', 'edit'],
    interviews: ['view', 'create', 'edit', 'delete'],
    enquiries: ['view', 'create', 'edit'],
    documents: ['view', 'upload'],
    employees: ['view'],
    attendance: ['view'],
    leave: ['view', 'approve', 'reject'],
    invoices: ['view'],
    reports: ['view', 'export'],
  },
  // Candidates, jobs, interviews.
  RECRUITER: {
    dashboard: ['view'],
    mailbox: ['view', 'connect'],
    candidates: ['view', 'create', 'edit', 'export'],
    jobs: ['view', 'create', 'edit'],
    clients: ['view'],
    interviews: ['view', 'create', 'edit'],
    documents: ['view', 'upload'],
    reports: ['view'],
  },
  // Employees, attendance, leave, payroll.
  HR: {
    dashboard: ['view'],
    mailbox: ['view', 'connect'],
    employees: ['view', 'create', 'edit'],
    attendance: ['view', 'create', 'edit'],
    leave: ['view', 'approve', 'reject'],
    payroll: ['view'],
    documents: ['view', 'upload'],
    reports: ['view'],
  },
  // Payroll, invoices, finance, reports.
  ACCOUNTANT: {
    dashboard: ['view'],
    mailbox: ['view', 'connect'],
    payroll: ['view', 'create', 'approve'],
    invoices: ['view', 'create', 'edit'],
    finance: ['view', 'create', 'edit', 'approve'],
    clients: ['view'],
    employees: ['view'],
    reports: ['view', 'export'],
  },
  // Read-only.
  VIEWER: {
    dashboard: ['view'],
    mailbox: ['view', 'connect'],
    candidates: ['view'],
    jobs: ['view'],
    clients: ['view'],
    reports: ['view'],
  },
};

/* ── Labels, grouping and helpers shared by the Users / Roles UI and the server ── */

export interface ModuleInfo { label: string; description: string; group: string }

/** Human labels and grouping for every module in MODULES. */
export const MODULE_INFO: Record<string, ModuleInfo> = {
  dashboard:   { group: 'Overview',     label: 'Dashboard',         description: 'Business overview, KPIs and quick actions' },
  reports:     { group: 'Overview',     label: 'Reports',           description: 'Analytics, report builder and exports' },
  candidates:  { group: 'Recruitment',  label: 'Candidates',        description: 'Candidate database, profiles, tracking and sharing' },
  jobs:        { group: 'Recruitment',  label: 'Job orders',        description: 'Open positions and job postings' },
  interviews:  { group: 'Recruitment',  label: 'Interviews',        description: 'Scheduling and interview outcomes' },
  interview_credentials: { group: 'Recruitment', label: 'Interview logins', description: 'Set or revoke the logins candidates use for interviews' },
  clients:     { group: 'CRM & Sales',  label: 'Clients & deals',   description: 'Clients, contacts, pipeline, tasks and activities' },
  enquiries:   { group: 'CRM & Sales',  label: 'Enquiries',         description: 'Website and inbound enquiries' },
  invoices:    { group: 'Finance',      label: 'Invoices',          description: 'Invoices, payments and statements' },
  finance:     { group: 'Finance',      label: 'Accounting',        description: 'Expenses, ledgers, banking and approvals' },
  payroll:     { group: 'Finance',      label: 'Payroll',           description: 'Payroll runs and salary approvals' },
  employees:   { group: 'HR',           label: 'Employees',         description: 'Employee records, compliance, assets and offboarding' },
  attendance:  { group: 'HR',           label: 'Attendance & time', description: 'Attendance, shifts and timesheets' },
  leave:       { group: 'HR',           label: 'Leave',             description: 'Leave requests, approvals and policies' },
  documents:   { group: 'HR',           label: 'Documents',         description: 'Document uploads and expiry tracking' },
  mailbox:     { group: 'Overview',     label: 'Mailbox',           description: 'Connect and use your own professional mailboxes (private to you)' },
  emails:      { group: 'Marketing & Website', label: 'Emails',     description: 'Campaigns, templates and automations' },
  site_editor: { group: 'Marketing & Website', label: 'Website editor', description: 'Homepage and site appearance' },
  pages:       { group: 'Marketing & Website', label: 'Pages',      description: 'Service pages and the page builder' },
  users:       { group: 'Administration', label: 'Users & roles',   description: 'Create users and control what they can access' },
  settings:    { group: 'Administration', label: 'Settings',        description: 'Company, email and system settings' },
};

export const MODULE_GROUPS = ['Overview', 'Recruitment', 'CRM & Sales', 'Finance', 'HR', 'Marketing & Website', 'Administration'];

export const ACTION_LABELS: Record<string, string> = {
  view: 'View', create: 'Create', edit: 'Edit', delete: 'Delete', export: 'Export',
  approve: 'Approve', reject: 'Reject', upload: 'Upload', make_public: 'Make public',
  send: 'Send', publish: 'Publish', manage: 'Manage', connect: 'Connect',
};

/** Actions that deserve a warning when granted. */
export const SENSITIVE: Record<string, string[]> = {
  users: ['create', 'edit', 'delete'],
  settings: ['edit'],
  finance: ['approve', 'delete'],
  payroll: ['approve'],
  invoices: ['delete'],
  candidates: ['delete', 'export'],
  interview_credentials: ['manage'],
  emails: ['send'],
};

/**
 * Keeps only known modules/actions (in MODULES order), drops empties, and makes
 * every action imply `view` on its module so a user can always reach what they may edit.
 */
export function normalizePermissions(input: unknown): Permissions {
  const out: Permissions = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const [module, actions] of Object.entries(MODULES)) {
    const raw = (input as Record<string, unknown>)[module];
    if (!Array.isArray(raw)) continue;
    let picked = actions.filter((a) => raw.includes(a));
    if (picked.length && actions.includes('view') && !picked.includes('view')) picked = ['view', ...picked];
    if (picked.length) out[module] = picked;
  }
  return out;
}

/** Grants in `p` that `of` does not have, as `module.action` strings. */
export function permissionsMissing(p: Permissions, of: Permissions): string[] {
  const missing: string[] = [];
  for (const [m, acts] of Object.entries(p)) for (const a of acts) if (!of[m]?.includes(a)) missing.push(`${m}.${a}`);
  return missing;
}

export const countPermissions = (p: Permissions | null | undefined) =>
  Object.values(p || {}).reduce((n, a) => n + (Array.isArray(a) ? a.length : 0), 0);

export const samePermissions = (a: Permissions, b: Permissions) =>
  permissionsMissing(normalizePermissions(a), normalizePermissions(b)).length === 0
  && permissionsMissing(normalizePermissions(b), normalizePermissions(a)).length === 0;

/** Readable `Module: Action` label for a `module.action` string. */
export const grantLabel = (key: string) => {
  const [m, a] = key.split('.');
  return `${MODULE_INFO[m]?.label || m}: ${ACTION_LABELS[a] || a}`;
};
