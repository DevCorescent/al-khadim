/**
 * Merge tags available to campaign emails, per audience. Isomorphic (used by
 * the campaign builder to document tags; the server fills them per recipient in
 * src/server/utils/audienceQuery.ts `vars`).
 */
export interface MergeTagInfo {
  key: string;
  label: string;
  sample: string;
}

export const AUDIENCE_TYPES: { value: string; label: string; hint: string }[] = [
  { value: 'CANDIDATES',      label: 'Candidates',             hint: 'Job seekers in the talent pool' },
  { value: 'CLIENTS',         label: 'Clients (main contact)', hint: 'The main email on each company record' },
  { value: 'CLIENT_CONTACTS', label: 'Client contacts',        hint: 'Every contact person saved under a company' },
  { value: 'CLIENT_USERS',    label: 'Client portal users',    hint: 'People who log in to the company portal' },
  { value: 'EMPLOYEES',       label: 'Employees',              hint: 'Outsourced staff on your payroll' },
  { value: 'USERS',           label: 'Staff team',             hint: 'Internal Al Khadim users, by role' },
];

export const COMMON_CAMPAIGN_TAGS: MergeTagInfo[] = [
  { key: 'name', label: 'Full name', sample: 'Aisha Rahman' },
  { key: 'firstName', label: 'First name', sample: 'Aisha' },
  { key: 'email', label: 'Email', sample: 'aisha@example.com' },
  { key: 'companyName', label: 'Company name', sample: 'Gulf Logistics LLC' },
  { key: 'unsubscribeUrl', label: 'Unsubscribe link', sample: 'https://alkhadim.ae/unsubscribe' },
  { key: 'appUrl', label: 'Website URL', sample: 'https://alkhadim.ae' },
];

export const AUDIENCE_TAGS: Record<string, MergeTagInfo[]> = {
  CANDIDATES: [
    { key: 'lastName', label: 'Last name', sample: 'Rahman' },
    { key: 'phone', label: 'Phone', sample: '+971 50 000 0000' },
    { key: 'nationality', label: 'Nationality', sample: 'Indian' },
    { key: 'cvId', label: 'CV ID', sample: 'AK-CV-1024' },
    { key: 'status', label: 'Candidate status', sample: 'SHORTLISTED' },
    { key: 'headline', label: 'Headline', sample: 'Senior Accountant' },
    { key: 'currentLocation', label: 'Current location', sample: 'Dubai' },
  ],
  CLIENTS: [
    { key: 'contactPerson', label: 'Contact person', sample: 'Omar Khalid' },
    { key: 'phone', label: 'Phone', sample: '+971 4 000 0000' },
    { key: 'city', label: 'City', sample: 'Sharjah' },
    { key: 'country', label: 'Country', sample: 'UAE' },
  ],
  CLIENT_CONTACTS: [
    { key: 'designation', label: 'Designation', sample: 'HR Manager' },
    { key: 'department', label: 'Department', sample: 'Human Resources' },
    { key: 'phone', label: 'Phone', sample: '+971 50 000 0000' },
  ],
  CLIENT_USERS: [
    { key: 'role', label: 'Portal role', sample: 'COMPANY_ADMIN' },
  ],
  EMPLOYEES: [
    { key: 'lastName', label: 'Last name', sample: 'Rahman' },
    { key: 'employeeId', label: 'Employee ID', sample: 'EMP-0042' },
    { key: 'designation', label: 'Designation', sample: 'Site Supervisor' },
    { key: 'department', label: 'Department', sample: 'Operations' },
    { key: 'phone', label: 'Phone', sample: '+971 50 000 0000' },
  ],
  USERS: [
    { key: 'role', label: 'Role', sample: 'RECRUITER' },
    { key: 'department', label: 'Department', sample: 'Recruitment' },
  ],
};

/** Tags available for a set of audiences (common + each audience's extras, de-duplicated). */
export function tagsForAudiences(types: string[]): MergeTagInfo[] {
  const out = new Map<string, MergeTagInfo>();
  for (const t of COMMON_CAMPAIGN_TAGS) out.set(t.key, t);
  for (const type of types) for (const t of AUDIENCE_TAGS[type] || []) if (!out.has(t.key)) out.set(t.key, t);
  return [...out.values()];
}
