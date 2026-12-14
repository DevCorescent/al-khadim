// Ported from api/src/utils/audienceQuery.js
/**
 * Recipient segmentation layer for the email campaign manager. One resolver
 * per RecipientType, each translating a plain filter object into a Prisma
 * `where` clause and exposing count/preview/full-resolve + a static field
 * schema the frontend renders as a filter form.
 */
import { prisma } from '@/lib/prisma';
import { HttpError } from '../http';
import { pagination } from '../validate';

/** Safe skip/take for the preview helpers (defaults to 10 rows, at most 100). */
function pageOf({ page, limit }: PageOpts = {}) {
  return pagination({ page, limit }, { defaultLimit: 10, maxLimit: 100 });
}

export const MAX_CAMPAIGN_RECIPIENTS = Number(process.env.CAMPAIGN_MAX_RECIPIENTS) || 10000;

type Filters = Record<string, any>;
type Where = Record<string, any>;

export interface AudienceRecipient {
  id: string;
  name: string;
  email: string;
  /** Audience type the recipient was resolved from (e.g. CANDIDATES, CLIENT_CONTACTS). */
  type?: string;
  /** Per-recipient merge variables ({{firstName}}, {{companyName}}, …). */
  vars?: Record<string, any>;
}

export interface AudienceFilterField {
  key: string;
  label: string;
  type: string;
  options?: string[];
  source?: string;
}

export interface AudienceResolver {
  buildWhere: (filters?: Filters) => Where;
  /**
   * The Prisma delegate for this recipient type. Typed loosely because the
   * five delegates share only the count/findMany calls used here.
   */
  model: () => any;
  nameOf: (r: any) => string;
  fields: AudienceFilterField[];
  /** Prisma `include` needed by `vars` (e.g. the related client's name). */
  include?: Record<string, any>;
  /** Merge variables for one row. */
  vars?: (r: any) => Record<string, any>;
  /** Human label for the audience picker. */
  label?: string;
}

interface PageOpts {
  page?: number | string;
  limit?: number | string;
}

function searchOr(fields: string[], search: string) {
  return fields.map((f) => ({ [f]: { contains: search, mode: 'insensitive' } }));
}

function candidateWhere(filters: Filters = {}): Where {
  const where: Where = {};
  if (filters.status?.length) where.status = { in: filters.status };
  if (filters.nationality) where.nationality = { contains: filters.nationality, mode: 'insensitive' };
  if (filters.skills?.length) where.skills = { hasSome: filters.skills };
  if (filters.languages?.length) where.languages = { hasSome: filters.languages };
  if (filters.minExperience != null || filters.maxExperience != null) {
    where.experience = {};
    if (filters.minExperience != null) where.experience.gte = Number(filters.minExperience);
    if (filters.maxExperience != null) where.experience.lte = Number(filters.maxExperience);
  }
  if (filters.categoryId?.length) where.categoryId = { in: filters.categoryId };
  if (filters.industryId?.length) where.industryId = { in: filters.industryId };
  if (filters.isPublic != null) where.isPublic = !!filters.isPublic;
  if (filters.visaStatus) where.visaStatus = { contains: filters.visaStatus, mode: 'insensitive' };
  if (filters.source) where.source = { contains: filters.source, mode: 'insensitive' };
  if (filters.search) where.OR = searchOr(['firstName', 'lastName', 'email', 'cvId'], filters.search);
  return where;
}

function employeeWhere(filters: Filters = {}): Where {
  const where: Where = {};
  if (filters.status?.length) where.status = { in: filters.status };
  if (filters.department) where.department = { contains: filters.department, mode: 'insensitive' };
  if (filters.designation) where.designation = { contains: filters.designation, mode: 'insensitive' };
  if (filters.clientId?.length) where.clientId = { in: filters.clientId };
  if (filters.nationality) where.nationality = { contains: filters.nationality, mode: 'insensitive' };
  if (filters.search) where.OR = searchOr(['firstName', 'lastName', 'email', 'employeeId'], filters.search);
  return where;
}

function clientWhere(filters: Filters = {}): Where {
  const where: Where = {};
  if (filters.status?.length) where.status = { in: filters.status };
  if (filters.isActive != null) where.isActive = !!filters.isActive;
  if (filters.industryId?.length) where.industryId = { in: filters.industryId };
  if (filters.country) where.country = { contains: filters.country, mode: 'insensitive' };
  if (filters.city) where.city = { contains: filters.city, mode: 'insensitive' };
  if (filters.tags?.length) where.tags = { hasSome: filters.tags };
  if (filters.source) where.source = { contains: filters.source, mode: 'insensitive' };
  if (filters.search) where.OR = searchOr(['companyName', 'contactPerson', 'email'], filters.search);
  return where;
}

function clientUserWhere(filters: Filters = {}): Where {
  const where: Where = {};
  if (filters.role?.length) where.role = { in: filters.role };
  if (filters.isActive != null) where.isActive = !!filters.isActive;
  if (filters.clientId?.length) where.clientId = { in: filters.clientId };
  if (filters.accepted != null) where.acceptedAt = filters.accepted ? { not: null } : null;
  if (filters.search) where.OR = searchOr(['name', 'email'], filters.search);
  return where;
}

function clientContactWhere(filters: Filters = {}): Where {
  const where: Where = { email: { not: null } };
  const client: Where = {};
  if (filters.clientId?.length) where.clientId = { in: filters.clientId };
  if (filters.isPrimary) where.isPrimary = true;
  if (filters.isBilling) where.isBilling = true;
  if (filters.isDecisionMaker) where.isDecisionMaker = true;
  if (filters.department) where.department = { contains: filters.department, mode: 'insensitive' };
  if (filters.designation) where.designation = { contains: filters.designation, mode: 'insensitive' };
  if (filters.clientStatus?.length) client.status = { in: filters.clientStatus };
  if (filters.clientActive) client.isActive = true;
  if (filters.industryId?.length) client.industryId = { in: filters.industryId };
  if (filters.lifecycleStage?.length) client.lifecycleStage = { in: filters.lifecycleStage };
  if (filters.tags?.length) client.tags = { hasSome: filters.tags };
  if (Object.keys(client).length) where.client = client;
  if (filters.search) {
    where.AND = [{ OR: [...searchOr(['name', 'email', 'designation'], filters.search), { client: { companyName: { contains: filters.search, mode: 'insensitive' } } }] }];
  }
  return where;
}

const firstWord = (v: any) => String(v || '').trim().split(/\s+/)[0] || '';

function userWhere(filters: Filters = {}): Where {
  const where: Where = {};
  if (filters.role?.length) where.role = { in: filters.role };
  if (filters.customRole) where.customRole = { contains: filters.customRole, mode: 'insensitive' };
  if (filters.department) where.department = { contains: filters.department, mode: 'insensitive' };
  if (filters.isActive != null) where.isActive = !!filters.isActive;
  if (filters.search) where.OR = searchOr(['name', 'email'], filters.search);
  return where;
}

export const RESOLVERS: Record<string, AudienceResolver> = {
  CANDIDATES: {
    buildWhere: candidateWhere,
    model: () => prisma.candidate,
    nameOf: (r) => `${r.firstName} ${r.lastName}`.trim(),
    label: 'Candidates',
    vars: (r) => ({
      name: `${r.firstName} ${r.lastName}`.trim(), firstName: r.firstName, lastName: r.lastName, email: r.email,
      phone: r.phone, nationality: r.nationality, cvId: r.cvId, status: r.status, headline: r.headline,
      currentLocation: r.currentLocation, companyName: '',
    }),
    fields: [
      { key: 'status', label: 'Status', type: 'multiselect', options: ['NEW', 'SCREENING', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'INTERVIEWED', 'OFFERED', 'JOINED', 'REJECTED', 'ON_HOLD'] },
      { key: 'nationality', label: 'Nationality', type: 'text' },
      { key: 'skills', label: 'Skills', type: 'tags' },
      { key: 'languages', label: 'Languages', type: 'tags' },
      { key: 'minExperience', label: 'Min. experience (yrs)', type: 'number' },
      { key: 'maxExperience', label: 'Max. experience (yrs)', type: 'number' },
      { key: 'categoryId', label: 'Category', type: 'multiselect-remote', source: '/categories' },
      { key: 'industryId', label: 'Industry', type: 'multiselect-remote', source: '/industries' },
      { key: 'isPublic', label: 'Public profile only', type: 'boolean' },
      { key: 'visaStatus', label: 'Visa status', type: 'text' },
      { key: 'search', label: 'Search name/email/CV ID', type: 'text' },
    ],
  },
  EMPLOYEES: {
    buildWhere: employeeWhere,
    model: () => prisma.employee,
    nameOf: (r) => `${r.firstName} ${r.lastName}`.trim(),
    label: 'Employees (outsourced staff)',
    vars: (r) => ({
      name: `${r.firstName} ${r.lastName}`.trim(), firstName: r.firstName, lastName: r.lastName, email: r.email,
      phone: r.phone, employeeId: r.employeeId, designation: r.designation, department: r.department,
      nationality: r.nationality, companyName: '',
    }),
    fields: [
      { key: 'status', label: 'Status', type: 'multiselect', options: ['ACTIVE', 'INACTIVE', 'ON_LEAVE', 'TERMINATED', 'RESIGNED'] },
      { key: 'department', label: 'Department', type: 'text' },
      { key: 'designation', label: 'Designation', type: 'text' },
      { key: 'clientId', label: 'Outsourced to client', type: 'multiselect-remote', source: '/clients' },
      { key: 'nationality', label: 'Nationality', type: 'text' },
      { key: 'search', label: 'Search name/email/employee ID', type: 'text' },
    ],
  },
  CLIENTS: {
    buildWhere: clientWhere,
    model: () => prisma.client,
    nameOf: (r) => r.companyName,
    label: 'Clients (main contact)',
    vars: (r) => ({
      name: r.contactPerson || r.companyName, firstName: firstWord(r.contactPerson) || r.companyName,
      contactPerson: r.contactPerson, companyName: r.companyName, email: r.email, phone: r.phone,
      city: r.city, country: r.country,
    }),
    fields: [
      { key: 'status', label: 'Status', type: 'multiselect', options: ['PENDING', 'APPROVED', 'REJECTED'] },
      { key: 'isActive', label: 'Active only', type: 'boolean' },
      { key: 'industryId', label: 'Industry', type: 'multiselect-remote', source: '/industries' },
      { key: 'country', label: 'Country', type: 'text' },
      { key: 'city', label: 'City', type: 'text' },
      { key: 'tags', label: 'Tags', type: 'tags' },
      { key: 'source', label: 'Lead Source', type: 'text' },
      { key: 'search', label: 'Search company/contact/email', type: 'text' },
    ],
  },
  CLIENT_USERS: {
    buildWhere: clientUserWhere,
    model: () => prisma.clientUser,
    nameOf: (r) => r.name,
    label: 'Client portal users',
    include: { client: { select: { companyName: true } } },
    vars: (r) => ({
      name: r.name, firstName: firstWord(r.name), email: r.email, role: r.role,
      companyName: r.client?.companyName || '',
    }),
    fields: [
      { key: 'role', label: 'Role', type: 'multiselect', options: ['COMPANY_ADMIN', 'COMPANY_MEMBER'] },
      { key: 'isActive', label: 'Active only', type: 'boolean' },
      { key: 'clientId', label: 'Company', type: 'multiselect-remote', source: '/clients' },
      { key: 'accepted', label: 'Invite accepted', type: 'boolean' },
      { key: 'search', label: 'Search name/email', type: 'text' },
    ],
  },
  USERS: {
    buildWhere: userWhere,
    model: () => prisma.user,
    nameOf: (r) => r.name,
    label: 'Staff team',
    vars: (r) => ({
      name: r.name, firstName: firstWord(r.name), email: r.email, role: r.customRole || r.role,
      department: r.department, companyName: '',
    }),
    fields: [
      { key: 'role', label: 'Role', type: 'multiselect', options: ['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'RECRUITER', 'HR', 'ACCOUNTANT', 'VIEWER'] },
      { key: 'customRole', label: 'Custom role', type: 'text' },
      { key: 'department', label: 'Department', type: 'text' },
      { key: 'isActive', label: 'Active only', type: 'boolean' },
      { key: 'search', label: 'Search name/email', type: 'text' },
    ],
  },
};

/**
 * Client contacts (ClientContact rows) are an audience for campaigns only: they
 * are not a RecipientType enum value, so they can't be stored as static group
 * members — campaigns store them inside `filters.audiences` JSON instead.
 */
export const CLIENT_CONTACTS_RESOLVER: AudienceResolver = {
  buildWhere: clientContactWhere,
  model: () => prisma.clientContact,
  nameOf: (r) => r.name,
  label: 'Client contacts',
  include: { client: { select: { companyName: true } } },
  vars: (r) => ({
    name: r.name, firstName: firstWord(r.name), email: r.email, designation: r.designation,
    department: r.department, phone: r.phone || r.mobile, companyName: r.client?.companyName || '',
  }),
  fields: [
    { key: 'clientId', label: 'Company', type: 'multiselect-remote', source: '/clients' },
    { key: 'isPrimary', label: 'Primary contacts only', type: 'boolean' },
    { key: 'isBilling', label: 'Billing contacts only', type: 'boolean' },
    { key: 'isDecisionMaker', label: 'Decision makers only', type: 'boolean' },
    { key: 'clientStatus', label: 'Company status', type: 'multiselect', options: ['PENDING', 'APPROVED', 'REJECTED'] },
    { key: 'lifecycleStage', label: 'Company lifecycle', type: 'multiselect', options: ['LEAD', 'PROSPECT', 'CUSTOMER', 'INACTIVE', 'CHURNED'] },
    { key: 'clientActive', label: 'Active companies only', type: 'boolean' },
    { key: 'industryId', label: 'Industry', type: 'multiselect-remote', source: '/industries' },
    { key: 'tags', label: 'Company tags', type: 'tags' },
    { key: 'department', label: 'Department', type: 'text' },
    { key: 'designation', label: 'Designation', type: 'text' },
    { key: 'search', label: 'Search name/email/company', type: 'text' },
  ],
};

/** Every audience a campaign can target (RecipientType values + CLIENT_CONTACTS). */
export const AUDIENCE_RESOLVERS: Record<string, AudienceResolver> = {
  ...RESOLVERS,
  CLIENT_CONTACTS: CLIENT_CONTACTS_RESOLVER,
};

function resolverFor(recipientType: string): AudienceResolver {
  const resolver = AUDIENCE_RESOLVERS[recipientType];
  if (!resolver) throw new Error(`Unknown recipient type "${recipientType}"`);
  return resolver;
}

function toRecipient(type: string, resolver: AudienceResolver, r: any): AudienceRecipient {
  const name = resolver.nameOf(r);
  const vars = resolver.vars ? resolver.vars(r) : { name, email: r.email };
  return { id: r.id, name, email: r.email, type, vars: { firstName: firstWord(name), ...vars, email: r.email, recipientType: type } };
}

export async function countAudience(recipientType: string, filters?: Filters): Promise<number> {
  const { buildWhere, model } = resolverFor(recipientType);
  return model().count({ where: buildWhere(filters) });
}

export async function previewAudience(recipientType: string, filters?: Filters, opts: PageOpts = {}): Promise<{ total: number; sample: AudienceRecipient[] }> {
  const resolver = resolverFor(recipientType);
  const where = resolver.buildWhere(filters);
  const { skip, limit } = pageOf(opts);
  const [total, rows] = await Promise.all([
    resolver.model().count({ where }),
    resolver.model().findMany({ where, skip, take: limit, orderBy: { createdAt: 'desc' }, ...(resolver.include ? { include: resolver.include } : {}) }),
  ]);
  return { total, sample: rows.map((r: any) => toRecipient(recipientType, resolver, r)) };
}

/** Full recipient list for an actual send/schedule fan-out. Capped for safety. */
export async function resolveAudienceForSend(recipientType: string, filters?: Filters): Promise<AudienceRecipient[]> {
  const resolver = resolverFor(recipientType);
  const where = resolver.buildWhere(filters);
  const total = await resolver.model().count({ where });
  if (total > MAX_CAMPAIGN_RECIPIENTS) {
    throw new HttpError(400, `Audience of ${total} exceeds the ${MAX_CAMPAIGN_RECIPIENTS}-recipient campaign limit — narrow your filters.`);
  }
  const rows = await resolver.model().findMany({ where, ...(resolver.include ? { include: resolver.include } : {}) });
  return rows
    .filter((r: any) => !!r.email)
    .map((r: any) => toRecipient(recipientType, resolver, r));
}

export function filterMeta(recipientType: string): { recipientType: string; fields: AudienceFilterField[] } {
  const { fields } = resolverFor(recipientType);
  return { recipientType, fields };
}

/**
 * Full member list of a saved group. Dynamic groups (segments) are resolved
 * live from their recipientType + filters; static groups use the snapshot rows,
 * enriched with merge variables from the source records when they still exist.
 */
export async function resolveGroupAudience(groupId: string): Promise<AudienceRecipient[]> {
  const group = await prisma.emailGroup.findUnique({ where: { id: groupId } });
  if (!group) return [];
  if (group.isDynamic) {
    if (!group.recipientType) return [];
    return resolveAudienceForSend(group.recipientType, (group.filters as Filters) || {});
  }
  const members = await prisma.emailGroupMember.findMany({ where: { groupId } });
  return enrichRefs(members.map((m) => ({ id: m.recipientId, name: m.name, email: m.email, type: m.recipientType })));
}

/**
 * Adds merge variables to recipients that reference a source record
 * (static group members, hand-picked CUSTOM recipients). Unknown/missing
 * records keep just name/email/firstName.
 */
export async function enrichRefs(list: AudienceRecipient[]): Promise<AudienceRecipient[]> {
  const byType = new Map<string, string[]>();
  for (const r of list) {
    if (r.type && r.id && AUDIENCE_RESOLVERS[r.type]) byType.set(r.type, [...(byType.get(r.type) || []), String(r.id)]);
  }
  const varsByKey = new Map<string, Record<string, any>>();
  for (const [type, ids] of byType) {
    const resolver = AUDIENCE_RESOLVERS[type];
    for (let i = 0; i < ids.length; i += 1000) {
      try {
        const rows = await resolver.model().findMany({
          where: { id: { in: ids.slice(i, i + 1000) } },
          ...(resolver.include ? { include: resolver.include } : {}),
        });
        rows.forEach((row: any) => varsByKey.set(`${type}:${row.id}`, toRecipient(type, resolver, row).vars!));
      } catch {
        // enrichment is best-effort
      }
    }
  }
  return list.map((r) => {
    const base = { name: r.name, firstName: firstWord(r.name), email: r.email, companyName: '' };
    const found = r.type ? varsByKey.get(`${r.type}:${r.id}`) : undefined;
    // The snapshot email wins: it is the address this list was built with.
    return { ...r, vars: { ...base, ...(found || {}), ...(r.vars || {}), email: r.email } };
  });
}

/** Live count + a page of a saved group's members, for the audience-preview UI. */
export async function previewGroupAudience(groupId: string, opts: PageOpts = {}): Promise<{ total: number; sample: AudienceRecipient[] }> {
  const group = await prisma.emailGroup.findUnique({ where: { id: groupId }, select: { isDynamic: true, recipientType: true, filters: true } });
  if (group?.isDynamic) {
    if (!group.recipientType) return { total: 0, sample: [] };
    return previewAudience(group.recipientType, (group.filters as Filters) || {}, opts);
  }
  const { skip, limit } = pageOf(opts);
  const [total, rows] = await Promise.all([
    prisma.emailGroupMember.count({ where: { groupId } }),
    prisma.emailGroupMember.findMany({ where: { groupId }, skip, take: limit, orderBy: { addedAt: 'desc' } }),
  ]);
  return { total, sample: rows.map((m) => ({ id: m.recipientId, name: m.name, email: m.email })) };
}

/** Normalizes+paginates an already-resolved custom recipient list (no DB query needed). */
export function previewCustomAudience(customRecipients: any[] = [], opts: PageOpts = {}): { total: number; sample: any[] } {
  const list = Array.isArray(customRecipients) ? customRecipients : [];
  const { skip, limit } = pageOf(opts);
  return { total: list.length, sample: list.slice(skip, skip + limit) };
}

/* ── Multi-audience campaigns ─────────────────────────────────────────────
 * A FILTER campaign may target several audiences at once, stored as
 * `filters: { audiences: [{ type, filters }] }`. Recipients are unioned and
 * de-duplicated by lowercase email (first audience wins), and suppressed
 * addresses are excluded.
 */

export interface AudienceSpec {
  type: string;
  filters?: Filters;
}

/** The audiences array from a campaign's `filters` JSON, or null for a legacy single-type campaign. */
export function audiencesOf(filters: any): AudienceSpec[] | null {
  if (!filters || typeof filters !== 'object' || !Array.isArray(filters.audiences)) return null;
  return filters.audiences
    .filter((a: any) => a && typeof a.type === 'string' && AUDIENCE_RESOLVERS[a.type])
    .map((a: any) => ({ type: a.type, filters: a.filters && typeof a.filters === 'object' && !Array.isArray(a.filters) ? a.filters : {} }));
}

export function validateAudiences(raw: any): AudienceSpec[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new HttpError(400, 'Pick at least one audience');
  if (raw.length > 10) throw new HttpError(400, 'At most 10 audiences per campaign');
  return raw.map((a: any) => {
    if (!a || typeof a !== 'object' || typeof a.type !== 'string' || !AUDIENCE_RESOLVERS[a.type]) {
      throw new HttpError(400, `Unknown audience type "${a?.type}"`);
    }
    if (a.filters != null && (typeof a.filters !== 'object' || Array.isArray(a.filters))) throw new HttpError(400, 'Audience filters must be an object');
    return { type: a.type, filters: a.filters || {} };
  });
}

const lower = (e: string) => String(e || '').trim().toLowerCase();

async function suppressedEmails(emails: string[]): Promise<Set<string>> {
  // Imported lazily to keep this module free of a hard dependency cycle.
  const { suppressedSet } = await import('../automation/suppression');
  return suppressedSet(emails, 'marketing');
}

/** Union + dedupe + suppression for already-resolved recipient lists. */
export async function finalizeRecipients(lists: AudienceRecipient[][], { excludeSuppressed = true } = {}) {
  const seen = new Set<string>();
  const merged: AudienceRecipient[] = [];
  let duplicates = 0;
  for (const list of lists) {
    for (const r of list) {
      const e = lower(r.email);
      if (!e || !e.includes('@')) continue;
      if (seen.has(e)) { duplicates++; continue; }
      seen.add(e);
      merged.push(r);
    }
  }
  let suppressed = 0;
  let recipients = merged;
  if (excludeSuppressed && merged.length) {
    const blocked = await suppressedEmails(merged.map((r) => r.email));
    recipients = merged.filter((r) => !blocked.has(lower(r.email)));
    suppressed = merged.length - recipients.length;
  }
  return { recipients, duplicates, suppressed };
}

/** Full, de-duplicated, suppression-filtered recipient list for several audiences. */
export async function resolveMultiAudience(audiences: AudienceSpec[]): Promise<AudienceRecipient[]> {
  const lists: AudienceRecipient[][] = [];
  let running = 0;
  for (const a of audiences) {
    const list = await resolveAudienceForSend(a.type, a.filters || {});
    running += list.length;
    if (running > MAX_CAMPAIGN_RECIPIENTS * 2) {
      throw new HttpError(400, `Combined audience exceeds the ${MAX_CAMPAIGN_RECIPIENTS}-recipient campaign limit — narrow your filters.`);
    }
    lists.push(list);
  }
  const { recipients } = await finalizeRecipients(lists);
  if (recipients.length > MAX_CAMPAIGN_RECIPIENTS) {
    throw new HttpError(400, `Audience of ${recipients.length} exceeds the ${MAX_CAMPAIGN_RECIPIENTS}-recipient campaign limit — narrow your filters.`);
  }
  return recipients;
}

/** Live count (after dedupe + suppression) and a sample, for the campaign builder. */
export async function previewMultiAudience(audiences: AudienceSpec[], opts: PageOpts = {}) {
  const { limit } = pageOf(opts);
  const perAudience: { type: string; label: string; count: number }[] = [];
  const emailLists: AudienceRecipient[][] = [];
  for (const a of audiences) {
    const resolver = resolverFor(a.type);
    const where = resolver.buildWhere(a.filters || {});
    const count = await resolver.model().count({ where });
    perAudience.push({ type: a.type, label: resolver.label || a.type, count });
    if (count > MAX_CAMPAIGN_RECIPIENTS) { emailLists.push([]); continue; }
    const rows = await resolver.model().findMany({ where, select: { id: true, email: true } });
    emailLists.push(rows.filter((r: any) => !!r.email).map((r: any) => ({ id: r.id, name: '', email: r.email, type: a.type })));
  }
  const tooLarge = perAudience.some((p) => p.count > MAX_CAMPAIGN_RECIPIENTS);
  const { recipients, duplicates, suppressed } = await finalizeRecipients(emailLists);

  // Sample: first `limit` unique recipients, loaded with names + merge vars.
  const sampleRefs = recipients.slice(0, limit);
  const sample = await enrichRefs(sampleRefs.map((r) => ({ ...r, name: r.email })));
  const named = sample.map((r) => ({ id: r.id, type: r.type, email: r.email, name: r.vars?.name || r.email, vars: r.vars }));
  return {
    total: recipients.length,
    sample: named,
    perAudience,
    duplicates,
    suppressed,
    tooLarge,
    max: MAX_CAMPAIGN_RECIPIENTS,
  };
}

/**
 * Dispatches a live audience-preview across all three campaign targeting
 * modes, so the frontend can call one endpoint regardless of how the
 * campaign is being targeted.
 */
export async function previewCampaignAudience(
  { targetMode, recipientType, filters, groupId, customRecipients, audiences }: {
    targetMode?: string;
    recipientType?: string | null;
    filters?: Filters | null;
    groupId?: string | null;
    customRecipients?: any;
    audiences?: any;
  },
  opts: PageOpts = {},
): Promise<{ total: number; sample: any[]; [k: string]: any }> {
  if (targetMode === 'GROUP') {
    if (!groupId) return { total: 0, sample: [] };
    return previewGroupAudience(groupId, opts);
  }
  if (targetMode === 'CUSTOM') {
    return previewCustomAudience(customRecipients, opts);
  }
  const multi = Array.isArray(audiences) ? validateAudiences(audiences) : audiencesOf(filters);
  if (multi) return previewMultiAudience(multi, opts);
  if (!recipientType) return { total: 0, sample: [] };
  return previewAudience(recipientType, filters || {}, opts);
}

/**
 * Dispatches the FULL recipient list to actually fan out a send/schedule,
 * across all three campaign targeting modes. Always de-duplicated and with
 * suppressed (unsubscribed) addresses removed — campaigns are marketing mail.
 */
export async function resolveCampaignAudience(campaign: {
  targetMode?: string;
  recipientType?: string | null;
  filters?: any;
  groupId?: string | null;
  customRecipients?: any;
}): Promise<AudienceRecipient[]> {
  let list: AudienceRecipient[];
  if (campaign.targetMode === 'GROUP') {
    if (!campaign.groupId) return [];
    list = await resolveGroupAudience(campaign.groupId);
  } else if (campaign.targetMode === 'CUSTOM') {
    const raw: any[] = Array.isArray(campaign.customRecipients) ? campaign.customRecipients : [];
    list = await enrichRefs(raw.filter((r) => !!r?.email).map((r) => ({
      id: r.recipientId || r.id, name: r.name || r.email, email: r.email, type: r.recipientType,
    })));
  } else {
    const multi = audiencesOf(campaign.filters);
    if (multi) return resolveMultiAudience(multi);
    if (!campaign.recipientType) return [];
    list = await resolveAudienceForSend(campaign.recipientType, campaign.filters || {});
  }
  return (await finalizeRecipients([list])).recipients;
}
