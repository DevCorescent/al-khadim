/**
 * Shared employee-record helpers: field whitelist/conversion, human labels for
 * change logs, and the "current assignment" rule.
 */
import { EmployeeStatus, Prisma } from '@/generated/prisma/client';
import { HttpError } from '../http';
import { pickFields, scalarFields, toDate, toNumber } from '../validate';

export const STATUSES = Object.values(EmployeeStatus) as string[];
export const EMPLOYMENT_TYPES = ['INTERNAL', 'OUTSOURCED'];
export const CONTRACT_TYPES = ['LIMITED', 'UNLIMITED', 'PART_TIME', 'TEMPORARY', 'PROBATION'];
export const EXIT_REASONS = ['RESIGNATION', 'TERMINATION', 'CONTRACT_END', 'ABSCONDING', 'RETIREMENT', 'DEATH', 'OTHER'];

// Everything except the photo (set only from an uploaded file) and the exit fields (set by offboarding).
export const EMPLOYEE_FIELDS = scalarFields(Prisma.EmployeeScalarFieldEnum, ['photo']);
export const REQUIRED = ['employeeId', 'firstName', 'lastName', 'email', 'phone', 'designation', 'joiningDate', 'basicSalary'];
export const DATE_FIELDS = [
  'joiningDate', 'terminationDate', 'passportExpiry', 'visaExpiry', 'emiratesExpiry', 'dateOfBirth', 'contractStart',
  'contractEnd', 'probationEnd', 'labourCardExpiry', 'insuranceExpiry', 'medicalExpiry', 'drivingLicenseExpiry', 'lastWorkingDay',
];
export const MONEY_FIELDS = ['basicSalary', 'housingAllowance', 'transportAllowance', 'otherAllowance', 'hourlyRate'];
const DEFAULT_ZERO = ['housingAllowance', 'transportAllowance', 'otherAllowance'];
/** Optional relation/id-ish strings that must become null when blank. */
const NULLABLE_IDS = ['managerId', 'shiftId', 'clientId'];

export const FIELD_LABELS: Record<string, string> = {
  employeeId: 'Employee code', firstName: 'First name', lastName: 'Last name', email: 'Email', phone: 'Phone',
  personalEmail: 'Personal email', gender: 'Gender', dateOfBirth: 'Date of birth', maritalStatus: 'Marital status',
  nationality: 'Nationality', address: 'Address',
  designation: 'Designation', department: 'Department', employmentType: 'Employment type', contractType: 'Contract type',
  joiningDate: 'Joining date', contractStart: 'Contract start', contractEnd: 'Contract end', probationEnd: 'Probation end',
  noticeDays: 'Notice period (days)', workLocation: 'Work location', managerId: 'Manager', shiftId: 'Shift', clientId: 'Client',
  status: 'Status', terminationDate: 'Termination date', lastWorkingDay: 'Last working day', exitReason: 'Exit reason',
  basicSalary: 'Basic salary', currency: 'Currency', housingAllowance: 'Housing allowance', transportAllowance: 'Transport allowance',
  otherAllowance: 'Other allowance', hourlyRate: 'Hourly rate',
  bankName: 'Bank', bankAccount: 'Bank account', iban: 'IBAN',
  passportNo: 'Passport no.', passportExpiry: 'Passport expiry', visaNo: 'Visa no.', visaExpiry: 'Visa expiry',
  emiratesId: 'Emirates ID', emiratesExpiry: 'Emirates ID expiry', labourCardNo: 'Labour card no.', labourCardExpiry: 'Labour card expiry',
  molPersonCode: 'MOHRE person code', insuranceProvider: 'Insurance provider', insurancePolicyNo: 'Insurance policy no.',
  insuranceExpiry: 'Insurance expiry', medicalExpiry: 'Medical fitness expiry', drivingLicenseNo: 'Driving licence no.',
  drivingLicenseExpiry: 'Driving licence expiry', accommodation: 'Accommodation',
  emergencyName: 'Emergency contact', emergencyPhone: 'Emergency phone', notes: 'Notes', photo: 'Photo',
};

/** Which log category a changed field belongs to. */
const CONTRACT_FIELDS = new Set(['contractType', 'contractStart', 'contractEnd', 'probationEnd', 'noticeDays', 'basicSalary',
  'housingAllowance', 'transportAllowance', 'otherAllowance', 'hourlyRate', 'designation', 'employmentType', 'joiningDate']);
const DOC_FIELDS = new Set(['passportNo', 'passportExpiry', 'visaNo', 'visaExpiry', 'emiratesId', 'emiratesExpiry', 'labourCardNo',
  'labourCardExpiry', 'molPersonCode', 'insuranceProvider', 'insurancePolicyNo', 'insuranceExpiry', 'medicalExpiry',
  'drivingLicenseNo', 'drivingLicenseExpiry']);

export function categorize(field: string): 'CONTRACT' | 'DOCUMENT' | 'STATUS' | 'PROFILE' {
  if (field === 'status') return 'STATUS';
  if (CONTRACT_FIELDS.has(field)) return 'CONTRACT';
  if (DOC_FIELDS.has(field)) return 'DOCUMENT';
  return 'PROFILE';
}

/**
 * Whitelists and converts submitted fields (form posts send strings). Blank
 * optional fields become null; blank required ones are rejected.
 */
export function employeeData(body: any, isCreate: boolean) {
  const data: any = pickFields(body || {}, EMPLOYEE_FIELDS);
  if (isCreate) {
    const missing = REQUIRED.filter((f) => data[f] === undefined || data[f] === null || String(data[f]).trim() === '');
    if (missing.length) throw new HttpError(400, `Missing required fields: ${missing.join(', ')}`);
  }
  for (const f of MONEY_FIELDS) {
    if (data[f] === undefined) continue;
    const n = toNumber(data[f], f);
    if (n === undefined) {
      if (f === 'basicSalary') throw new HttpError(400, 'basicSalary is required');
      data[f] = DEFAULT_ZERO.includes(f) ? 0 : null;
      continue;
    }
    if (n < 0) throw new HttpError(400, `${FIELD_LABELS[f] || f} must not be negative`);
    data[f] = n;
  }
  if (data.noticeDays !== undefined) {
    const n = toNumber(data.noticeDays, 'noticeDays');
    data.noticeDays = n === undefined ? 30 : Math.max(0, Math.round(n));
  }
  for (const f of DATE_FIELDS) {
    if (data[f] === undefined) continue;
    data[f] = toDate(data[f], f);
    if (f === 'joiningDate' && data[f] === null) throw new HttpError(400, 'joiningDate is required');
  }
  if (data.status !== undefined && !STATUSES.includes(data.status)) throw new HttpError(400, 'Invalid status');
  if (data.employmentType !== undefined && !EMPLOYMENT_TYPES.includes(data.employmentType)) {
    if (!data.employmentType) delete data.employmentType;
    else throw new HttpError(400, 'employmentType must be INTERNAL or OUTSOURCED');
  }
  for (const f of ['employeeId', 'firstName', 'lastName', 'email', 'phone', 'designation']) {
    if (data[f] !== undefined && String(data[f]).trim() === '') throw new HttpError(400, `${f} is required`);
    if (typeof data[f] === 'string') data[f] = data[f].trim();
  }
  for (const f of NULLABLE_IDS) if (data[f] !== undefined && !data[f]) data[f] = null;
  // Other optional strings: blank → null.
  for (const [k, v] of Object.entries(data)) if (v === '') data[k] = null;
  if (data.currency === null) data.currency = 'AED';
  if (data.contractStart && data.contractEnd && data.contractEnd < data.contractStart) {
    throw new HttpError(400, 'Contract end must not be before contract start');
  }
  return data;
}

export const fullName = (e: { firstName?: string | null; lastName?: string | null }) => `${e.firstName || ''} ${e.lastName || ''}`.trim();

export const fmtDay = (d?: Date | string | null) => {
  if (!d) return '—';
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? '—' : x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Dubai' });
};

export const humanize = (v?: string | null) => String(v || '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

/** The assignment an employee is currently working on (active, started, not ended). */
export function currentAssignment<T extends { isActive: boolean; startDate: Date; endDate: Date | null }>(list: T[], now = new Date()): T | null {
  const active = list.filter((a) => a.isActive && (!a.endDate || a.endDate >= new Date(now.getTime() - 86_400_000)));
  active.sort((a, b) => b.startDate.getTime() - a.startDate.getTime());
  return active[0] || null;
}

export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return [header.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\r\n');
}

export function csvResponse(name: string, csv: string): Response {
  return new Response('﻿' + csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${name.replace(/[^\w.-]/g, '_')}"`,
    },
  });
}
