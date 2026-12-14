/**
 * Employee document compliance.
 *
 * A "key document" (passport, visa, Emirates ID …) can be evidenced two ways:
 *  - the expiry/number columns on the Employee row (typed in by HR), and
 *  - uploaded Document rows of the matching type (VALID / RENEWAL_IN_PROGRESS).
 * The effective expiry is the latest of those sources. PENDING_VERIFICATION
 * uploads alone don't count until someone verifies them.
 *
 * Mandatory documents per employment type live in SiteConfig key "hr"
 * (`mandatoryDocuments`), merged with UAE defaults. Compliance score =
 * valid mandatory docs ÷ mandatory docs (expired counts as missing).
 */
import { prisma } from '@/lib/prisma';

export const DAY = 86_400_000;

export type ComplianceState = 'valid' | 'expiring' | 'expired' | 'missing' | 'pending' | 'renewal';

export interface KeyDocDef {
  key: string;                // also the DocumentType
  label: string;
  short: string;
  expiryField?: string;       // Employee column carrying the expiry
  numberField?: string;       // Employee column carrying the number
}

export const KEY_DOCS: KeyDocDef[] = [
  { key: 'PASSPORT', label: 'Passport', short: 'Passport', expiryField: 'passportExpiry', numberField: 'passportNo' },
  { key: 'VISA', label: 'Residence visa', short: 'Visa', expiryField: 'visaExpiry', numberField: 'visaNo' },
  { key: 'EMIRATES_ID', label: 'Emirates ID', short: 'EID', expiryField: 'emiratesExpiry', numberField: 'emiratesId' },
  { key: 'LABOUR_CARD', label: 'Labour card / work permit', short: 'Labour', expiryField: 'labourCardExpiry', numberField: 'labourCardNo' },
  { key: 'HEALTH_INSURANCE', label: 'Health insurance', short: 'Insurance', expiryField: 'insuranceExpiry', numberField: 'insurancePolicyNo' },
  { key: 'MEDICAL_FITNESS', label: 'Medical fitness', short: 'Medical', expiryField: 'medicalExpiry' },
  { key: 'CONTRACT', label: 'Employment contract', short: 'Contract', expiryField: 'contractEnd' },
  { key: 'DRIVING_LICENSE', label: 'Driving licence', short: 'Licence', expiryField: 'drivingLicenseExpiry', numberField: 'drivingLicenseNo' },
];

/** Columns of the compliance matrix. */
export const MATRIX_KEYS = ['PASSPORT', 'VISA', 'EMIRATES_ID', 'LABOUR_CARD', 'HEALTH_INSURANCE', 'MEDICAL_FITNESS', 'CONTRACT'];

export const KEY_DOC_BY_TYPE: Record<string, KeyDocDef> = Object.fromEntries(KEY_DOCS.map((d) => [d.key, d]));

export interface HrSettings {
  mandatoryDocuments: Record<string, string[]>;
  expiringDays: number;
}

export const HR_DEFAULTS: HrSettings = {
  mandatoryDocuments: {
    OUTSOURCED: ['PASSPORT', 'VISA', 'EMIRATES_ID', 'LABOUR_CARD', 'HEALTH_INSURANCE', 'CONTRACT'],
    INTERNAL: ['PASSPORT', 'VISA', 'EMIRATES_ID', 'CONTRACT'],
  },
  expiringDays: 30,
};

const CACHE_MS = 30_000;
let _cache: HrSettings | undefined;
let _cachedAt = 0;

export async function getHrSettings(): Promise<HrSettings> {
  if (_cache && Date.now() - _cachedAt < CACHE_MS) return _cache;
  const row = await prisma.siteConfig.findUnique({ where: { key: 'hr' } }).catch(() => null);
  const v = (row?.value as any) || {};
  const md = v.mandatoryDocuments && typeof v.mandatoryDocuments === 'object' ? v.mandatoryDocuments : {};
  _cache = {
    mandatoryDocuments: {
      OUTSOURCED: Array.isArray(md.OUTSOURCED) ? md.OUTSOURCED : HR_DEFAULTS.mandatoryDocuments.OUTSOURCED,
      INTERNAL: Array.isArray(md.INTERNAL) ? md.INTERNAL : HR_DEFAULTS.mandatoryDocuments.INTERNAL,
    },
    expiringDays: Number(v.expiringDays) > 0 ? Number(v.expiringDays) : HR_DEFAULTS.expiringDays,
  };
  _cachedAt = Date.now();
  return _cache;
}

/** Saves the compliance settings, preserving any other keys stored under SiteConfig "hr". */
export async function saveHrSettings(input: Partial<HrSettings>, updatedBy?: string | null): Promise<HrSettings> {
  const valid = new Set(KEY_DOCS.map((d) => d.key));
  const clean = (list: any) => (Array.isArray(list) ? [...new Set(list.map(String).filter((k: string) => valid.has(k)))] : undefined);
  const row = await prisma.siteConfig.findUnique({ where: { key: 'hr' } });
  const current = ((row?.value as any) || {}) as Record<string, any>;
  const next: Record<string, any> = { ...current };
  if (input.mandatoryDocuments) {
    next.mandatoryDocuments = {
      ...(current.mandatoryDocuments || {}),
      ...(clean(input.mandatoryDocuments.OUTSOURCED) && { OUTSOURCED: clean(input.mandatoryDocuments.OUTSOURCED) }),
      ...(clean(input.mandatoryDocuments.INTERNAL) && { INTERNAL: clean(input.mandatoryDocuments.INTERNAL) }),
    };
  }
  if (input.expiringDays !== undefined) {
    const n = Math.round(Number(input.expiringDays));
    if (Number.isFinite(n) && n > 0 && n <= 365) next.expiringDays = n;
  }
  await prisma.siteConfig.upsert({
    where: { key: 'hr' },
    create: { key: 'hr', value: next, updatedBy: updatedBy ?? null },
    update: { value: next, updatedBy: updatedBy ?? null },
  });
  _cache = undefined;
  return getHrSettings();
}

export interface DocLite {
  id: string; type: string; status: string; expiryDate: Date | null; documentNo?: string | null; title?: string; createdAt?: Date;
}

export interface ComplianceItem {
  key: string;
  label: string;
  short: string;
  mandatory: boolean;
  state: ComplianceState;
  expiry: string | null;
  daysLeft: number | null;
  number: string | null;
  docId: string | null;
  docStatus: string | null;
}

export interface ComplianceResult {
  items: ComplianceItem[];
  mandatoryCount: number;
  validCount: number;
  score: number;            // 0–100
  expired: number;
  expiring: number;
  missing: number;
  nextExpiry: { key: string; label: string; date: string; daysLeft: number } | null;
}

/** Documents that count as current evidence. */
const LIVE = new Set(['VALID', 'RENEWAL_IN_PROGRESS']);

export function itemFor(def: KeyDocDef, emp: any, docs: DocLite[], mandatory: boolean, now: Date, expiringDays: number): ComplianceItem {
  const mine = docs.filter((d) => d.type === def.key && d.status !== 'SUPERSEDED' && d.status !== 'REJECTED');
  const live = mine.filter((d) => LIVE.has(d.status));
  const pending = mine.filter((d) => d.status === 'PENDING_VERIFICATION');
  const fieldExpiry: Date | null = def.expiryField ? (emp?.[def.expiryField] ? new Date(emp[def.expiryField]) : null) : null;
  const fieldNumber: string | null = def.numberField ? (emp?.[def.numberField] || null) : null;
  // CONTRACT: an unlimited contract has no end date — a start date is evidence enough.
  const fieldPresent = !!fieldExpiry || !!fieldNumber || (def.key === 'CONTRACT' && !!emp?.contractStart);

  let expiry: Date | null = fieldExpiry;
  let doc: DocLite | null = null;
  for (const d of live) {
    if (!doc || (d.expiryDate && (!doc.expiryDate || d.expiryDate > doc.expiryDate))) doc = d;
    if (d.expiryDate && (!expiry || d.expiryDate > expiry)) expiry = d.expiryDate;
  }
  const renewal = live.some((d) => d.status === 'RENEWAL_IN_PROGRESS') && !live.some((d) => d.status === 'VALID' && d.expiryDate && d.expiryDate > now);
  const present = fieldPresent || live.length > 0;
  const daysLeft = expiry ? Math.ceil((expiry.getTime() - now.getTime()) / DAY) : null;

  let state: ComplianceState;
  if (!present) state = pending.length ? 'pending' : 'missing';
  else if (daysLeft !== null && daysLeft < 0) state = renewal ? 'renewal' : 'expired';
  else if (renewal) state = 'renewal';
  else if (daysLeft !== null && daysLeft <= expiringDays) state = 'expiring';
  else state = 'valid';
  // An expired doc under renewal is still non-compliant for scoring (handled by caller via daysLeft).

  return {
    key: def.key, label: def.label, short: def.short, mandatory, state,
    expiry: expiry ? expiry.toISOString() : null, daysLeft,
    number: doc?.documentNo || fieldNumber,
    docId: doc?.id || pending[0]?.id || null,
    docStatus: doc?.status || pending[0]?.status || null,
  };
}

/** Whether an item counts as "valid" for the compliance score. */
export const countsValid = (i: ComplianceItem) =>
  (i.state === 'valid' || i.state === 'expiring' || i.state === 'renewal') && !(i.daysLeft !== null && i.daysLeft < 0);

export function computeCompliance(emp: any, docs: DocLite[], settings: HrSettings, now = new Date(), keys: string[] = KEY_DOCS.map((d) => d.key)): ComplianceResult {
  const mandatory = new Set(settings.mandatoryDocuments[emp?.employmentType === 'INTERNAL' ? 'INTERNAL' : 'OUTSOURCED'] || []);
  const items = KEY_DOCS.filter((d) => keys.includes(d.key) || mandatory.has(d.key))
    .map((def) => itemFor(def, emp, docs, mandatory.has(def.key), now, settings.expiringDays));
  const mand = items.filter((i) => i.mandatory);
  const validCount = mand.filter(countsValid).length;
  let nextExpiry: ComplianceResult['nextExpiry'] = null;
  for (const i of items) {
    if (!i.expiry || i.daysLeft === null) continue;
    if (!nextExpiry || i.daysLeft < nextExpiry.daysLeft) nextExpiry = { key: i.key, label: i.label, date: i.expiry, daysLeft: i.daysLeft };
  }
  return {
    items,
    mandatoryCount: mand.length,
    validCount,
    score: mand.length ? Math.round((validCount / mand.length) * 100) : 100,
    expired: items.filter((i) => i.daysLeft !== null && i.daysLeft < 0 && (i.mandatory || i.expiry)).length,
    expiring: items.filter((i) => i.daysLeft !== null && i.daysLeft >= 0 && i.daysLeft <= settings.expiringDays).length,
    missing: mand.filter((i) => i.state === 'missing' || i.state === 'pending').length,
    nextExpiry,
  };
}

/** Employee columns needed to compute compliance. */
export const COMPLIANCE_SELECT = {
  employmentType: true, passportNo: true, passportExpiry: true, visaNo: true, visaExpiry: true,
  emiratesId: true, emiratesExpiry: true, labourCardNo: true, labourCardExpiry: true,
  insurancePolicyNo: true, insuranceExpiry: true, medicalExpiry: true, contractStart: true, contractEnd: true,
  drivingLicenseNo: true, drivingLicenseExpiry: true,
} as const;

export const DOC_LITE_SELECT = { id: true, type: true, status: true, expiryDate: true, documentNo: true, title: true, createdAt: true } as const;
