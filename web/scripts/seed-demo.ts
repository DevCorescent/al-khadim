/**
 * Demo data for a full production-readiness test: fills every dashboard, list, report and
 * portal with realistic UAE data (CRM, finance + ledger, recruitment, HR, emails, website
 * analytics, audit trail) relative to the date the script runs.
 *
 *   npx tsx scripts/seed-demo.ts                 (or: npm run db:seed:demo)
 *   npx tsx scripts/seed-demo.ts --skip-rollup   (skip the analytics_daily roll-up step)
 *
 * Remove everything again with scripts/seed-demo-clean.ts (npm run db:seed:demo:clean).
 *
 * Rules this script follows:
 *  - Every row it writes directly has an id starting with `demo_` (see DEMO_PREFIX). Rows the
 *    app's own services create for it (journal entries, receipts, credit notes, bank
 *    transactions, leave balances) hang off demo rows and are found through them.
 *    Manual journal entries carry a reference starting with `DEMO-`.
 *  - Idempotent: inserts use deterministic ids + skipDuplicates, ledger postings are synced
 *    (not duplicated), payments/credit notes are only recorded on invoices that have none.
 *  - Writes straight to the database (no HTTP), never sends email, fires no automation
 *    (payments are recorded with emit:false, demo automations are INACTIVE, no PENDING
 *    email is due before the scheduled campaign ~40 days out).
 *  - Only reserved example domains (example.com / .org / .net) for every email address.
 *  - Never touches the existing admin account or any other non-demo row.
 *  - Mailbox demo data (two provider "demo" accounts of admin.demo) is in scripts/seed-demo-mail.ts,
 *    which can also be run on its own once the demo users exist.
 */
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { ensureChartOfAccounts, expenseAccount, sysAccount } from '@/server/accounting/chart';
import {
  postBankTxn, postExpense, postExpensePayment, postInvoice, postOpening, postPayroll, postPayrollPayment,
} from '@/server/accounting/posting';
import { createCreditNote, recordPayment, refreshInvoice } from '@/server/accounting/receivables';
import { postManualEntry, reverseEntry } from '@/server/accounting/ledger';
import { countLeaveDays, ensureBalances } from '@/server/hr/leave';
import { holidaySet } from '@/server/hr/holidays';
import { isWorkDay } from '@/server/hr/shifts';
import { addDays, atLocal, dayDate, todayKey } from '@/server/hr/timeUtil';

export const DEMO_PREFIX = 'demo_';
export const DEMO_PASSWORD = 'Demo@2026!';
const SKIP_ROLLUP = process.argv.includes('--skip-rollup');

/* ═══ helpers ════════════════════════════════════════════════════════════ */

const NOW = new Date();
const DAY = 86_400_000;
const TODAY = todayKey(); // Asia/Dubai day key
const OPTS = { ignoreLock: true } as const;

/** Small seeded PRNG per key, so every entity's random choices are stable across runs. */
function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function R(key: string) {
  let a = hash(key) || 1;
  const next = () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    f: next,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: <T>(arr: readonly T[]): T => arr[Math.floor(next() * arr.length)],
    chance: (p: number) => next() < p,
    some: <T>(arr: readonly T[], n: number): T[] => [...arr].sort(() => next() - 0.5).slice(0, n),
  };
}

const keyAgo = (n: number) => addDays(TODAY, -n);
/** Instant `n` days ago at a Dubai local hour/minute (negative = future). */
const atRaw = (daysAgo: number, hour = 10, min = 0) => new Date(dayDate(keyAgo(daysAgo)).getTime() + ((hour - 4) * 60 + min) * 60_000);
/** Same, but "today" never lands in the future (keeps createdAt values in the past). */
const at = (daysAgo: number, hour = 10, min = 0) => {
  const d = atRaw(daysAgo, hour, min);
  return daysAgo >= 0 && d > NOW ? new Date(NOW.getTime() - ((hour * 60 + min) % 180 + 1) * 60_000) : d;
};
const dayAgo = (n: number) => dayDate(keyAgo(n));
const round2 = (n: number) => Math.round(n * 100) / 100;
const pad = (n: number, w = 2) => String(n).padStart(w, '0');
const id = (kind: string, n: number | string) => `${DEMO_PREFIX}${kind}_${typeof n === 'number' ? pad(n, 3) : n}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthStartKey = (offset: number) => {
  const [y, m] = TODAY.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + offset, 1));
  return d.toISOString().slice(0, 10);
};
const monthEndKey = (offset: number) => addDays(monthStartKey(offset + 1), -1);
const ym = (offset: number) => { const k = monthStartKey(offset); return { year: Number(k.slice(0, 4)), month: Number(k.slice(5, 7)) }; };
const minKey = (a: string, b: string) => (a < b ? a : b);
const maxKey = (a: string, b: string) => (a > b ? a : b);
const daysFromToday = (key: string) => Math.round((dayDate(key).getTime() - dayDate(TODAY).getTime()) / DAY);
const phone = (rk: string) => { const r = R(rk); return `+9715${r.pick(['0', '2', '4', '5', '6', '8'])}${r.int(1000000, 9999999)}`; };

const counts: Record<string, number> = {};
const bump = (k: string, n = 1) => { counts[k] = (counts[k] || 0) + n; };

async function insert(model: string, rows: any[], chunk = 500) {
  let n = 0;
  for (let i = 0; i < rows.length; i += chunk) {
    const res = await (prisma as any)[model].createMany({ data: rows.slice(i, i + chunk), skipDuplicates: true });
    n += res.count;
  }
  bump(model, n);
  return n;
}
const log = (...a: any[]) => console.log('  ', ...a);

/* ═══ static reference data ═══════════════════════════════════════════════ */

const NAMES: Record<string, { first: string[]; last: string[]; f?: string[] }> = {
  Indian: { first: ['Rahul', 'Vikram', 'Sanjay', 'Anil', 'Rohit', 'Suresh', 'Deepak', 'Manoj'], f: ['Anjali', 'Divya', 'Sneha', 'Meera', 'Kavya'], last: ['Nair', 'Pillai', 'Sharma', 'Verma', 'Iyer', 'Menon', 'Reddy', 'Kumar', 'Joseph', 'Thomas'] },
  Pakistani: { first: ['Usman', 'Bilal', 'Hamza', 'Faisal', 'Adeel', 'Asad'], f: ['Ayesha', 'Sana', 'Hira'], last: ['Butt', 'Malik', 'Chaudhry', 'Raza', 'Javed', 'Iqbal'] },
  Filipino: { first: ['Mark', 'John Paul', 'Rodel', 'Jerome', 'Ariel'], f: ['Maricel', 'Joy', 'Kristine', 'Rowena', 'Lovely'], last: ['Santos', 'Reyes', 'Bautista', 'Villanueva', 'Garcia', 'Mendoza', 'Aquino'] },
  Egyptian: { first: ['Mohamed', 'Ahmed', 'Karim', 'Mostafa', 'Tarek'], f: ['Mariam', 'Nour', 'Yasmin'], last: ['Hassan', 'Abdelrahman', 'Fathy', 'Mahmoud', 'Saleh'] },
  Nepali: { first: ['Ramesh', 'Bikash', 'Suman', 'Dipak'], f: ['Sita', 'Anita'], last: ['Gurung', 'Thapa', 'Shrestha', 'Magar', 'Tamang'] },
  Bangladeshi: { first: ['Rafiq', 'Kamal', 'Shahin', 'Mizanur'], f: ['Nasrin'], last: ['Hossain', 'Rahman', 'Islam', 'Uddin'] },
  'Sri Lankan': { first: ['Nuwan', 'Chaminda', 'Kasun'], f: ['Dilani', 'Nadeesha'], last: ['Perera', 'Fernando', 'Silva', 'Jayasuriya'] },
  Jordanian: { first: ['Laith', 'Omar', 'Zaid'], f: ['Rania', 'Dana', 'Lina'], last: ['Haddad', 'Khalil', 'Nasser', 'Qasem'] },
  Lebanese: { first: ['Georges', 'Rami', 'Elie'], f: ['Maya', 'Rita', 'Nadine'], last: ['Khoury', 'Haddad', 'Saad', 'Aoun'] },
  Kenyan: { first: ['Brian', 'Kevin', 'Dennis'], f: ['Faith', 'Mercy', 'Esther'], last: ['Otieno', 'Wanjiru', 'Mwangi', 'Kiptoo'] },
  British: { first: ['James', 'Oliver', 'Daniel'], f: ['Emma', 'Sophie', 'Charlotte'], last: ['Turner', 'Bennett', 'Hughes', 'Clarke'] },
  Sudanese: { first: ['Mohammed', 'Osman', 'Elfatih'], f: ['Amna'], last: ['Abdalla', 'Elhassan', 'Ibrahim'] },
};
const NATS = Object.keys(NAMES);
const NAT_WEIGHTED = ['Indian', 'Indian', 'Indian', 'Indian', 'Pakistani', 'Pakistani', 'Filipino', 'Filipino', 'Filipino', 'Egyptian', 'Egyptian', 'Nepali', 'Bangladeshi', 'Sri Lankan', 'Jordanian', 'Lebanese', 'Kenyan', 'British', 'Sudanese'];
const NAT_CITY: Record<string, string> = {
  Indian: 'Kochi, India', Pakistani: 'Lahore, Pakistan', Filipino: 'Manila, Philippines', Egyptian: 'Cairo, Egypt', Nepali: 'Kathmandu, Nepal',
  Bangladeshi: 'Dhaka, Bangladesh', 'Sri Lankan': 'Colombo, Sri Lanka', Jordanian: 'Amman, Jordan', Lebanese: 'Beirut, Lebanon',
  Kenyan: 'Nairobi, Kenya', British: 'London, United Kingdom', Sudanese: 'Dubai, UAE',
};
const NAT_LANG: Record<string, string[]> = {
  Indian: ['English', 'Hindi', 'Malayalam'], Pakistani: ['English', 'Urdu', 'Punjabi'], Filipino: ['English', 'Tagalog / Filipino'],
  Egyptian: ['Arabic', 'English'], Nepali: ['Nepali', 'Hindi', 'English'], Bangladeshi: ['Bengali', 'English'], 'Sri Lankan': ['Sinhala', 'English'],
  Jordanian: ['Arabic', 'English'], Lebanese: ['Arabic', 'French', 'English'], Kenyan: ['English', 'Swahili'], British: ['English'], Sudanese: ['Arabic', 'English'],
};
function person(key: string, nat?: string) {
  const r = R(key);
  const n = nat || r.pick(NAT_WEIGHTED);
  const set = NAMES[n];
  const female = !!set.f && r.chance(0.35);
  return { nat: n, female, first: female ? r.pick(set.f!) : r.pick(set.first), last: r.pick(set.last) };
}
const slugEmail = (first: string, last: string, tag: string, domain = 'example.com') =>
  `${first}.${last}.${tag}`.toLowerCase().replace(/[^a-z0-9.]+/g, '') + `@${domain}`;

const CLIENTS = [
  { name: 'Gulf Horizon Contracting LLC', city: 'Dubai', area: 'Al Quoz Industrial Area 3', ind: 'CONSTRUCTION', life: 'CUSTOMER', out: true, terms: 30 },
  { name: 'Al Noor Facilities Management LLC', city: 'Abu Dhabi', area: 'Mussafah M-9', ind: 'GENERAL', life: 'CUSTOMER', out: true, terms: 45 },
  { name: 'Desert Pearl Hospitality Group', city: 'Dubai', area: 'Business Bay', ind: 'HOSPITALITY', life: 'CUSTOMER', out: true, terms: 30 },
  { name: 'Emirates Crest Medical Centre', city: 'Sharjah', area: 'Al Majaz 2', ind: 'MEDICAL', life: 'CUSTOMER', out: true, terms: 30 },
  { name: 'BlueWave Logistics FZE', city: 'Dubai', area: 'Jebel Ali Free Zone South', ind: 'AUTOMOBILE_LOGISTICS', life: 'CUSTOMER', out: true, terms: 60 },
  { name: 'Falcon Ridge Engineering Services LLC', city: 'Abu Dhabi', area: 'Khalifa Industrial Zone (KIZAD)', ind: 'OIL_GAS', life: 'CUSTOMER', out: true, terms: 45 },
  { name: 'Sandstone Retail Trading LLC', city: 'Sharjah', area: 'Al Nahda', ind: 'RETAIL', life: 'CUSTOMER', out: false, terms: 30 },
  { name: 'Marina Bay Technologies FZ-LLC', city: 'Dubai', area: 'Dubai Internet City', ind: 'TECHNOLOGY', life: 'CUSTOMER', out: false, terms: 30 },
  { name: 'Al Waha Private School', city: 'Al Ain', area: 'Al Jimi', ind: 'EDUCATION', life: 'CUSTOMER', out: false, terms: 30 },
  { name: 'Crescent Finance Advisory DMCC', city: 'Dubai', area: 'Jumeirah Lakes Towers', ind: 'FINANCE', life: 'CUSTOMER', out: false, terms: 15 },
  { name: 'Palm Coast Hotels & Resorts', city: 'Ras Al Khaimah', area: 'Al Marjan Island', ind: 'HOSPITALITY', life: 'CUSTOMER', out: false, terms: 30 },
  { name: 'Oasis Steel Fabrication LLC', city: 'Sharjah', area: 'Industrial Area 13', ind: 'MANUFACTURING', life: 'CUSTOMER', out: false, terms: 60 },
  { name: 'Skyline Aviation Services LLC', city: 'Dubai', area: 'Dubai Airport Free Zone', ind: 'AVIATION', life: 'CUSTOMER', out: false, terms: 30 },
  { name: 'Najm Legal Consultants', city: 'Abu Dhabi', area: 'Al Maryah Island', ind: 'LEGAL', life: 'INACTIVE', out: false, terms: 30 },
  { name: 'Green Valley Polyclinic', city: 'Ajman', area: 'Al Nuaimiya', ind: 'MEDICAL', life: 'CUSTOMER', out: false, terms: 30 },
  { name: 'Arabian Gate Construction Co. LLC', city: 'Abu Dhabi', area: 'Al Reem Island', ind: 'CONSTRUCTION', life: 'PROSPECT', out: false, terms: 45 },
  { name: 'Al Reem Supermarkets LLC', city: 'Abu Dhabi', area: 'Khalifa City', ind: 'RETAIL', life: 'PROSPECT', out: false, terms: 30 },
  { name: 'Coral Tech Solutions LLC', city: 'Sharjah', area: 'Sharjah Research Technology and Innovation Park', ind: 'TECHNOLOGY', life: 'PROSPECT', out: false, terms: 30 },
  { name: 'Seven Sands Event Management', city: 'Dubai', area: 'Dubai Design District', ind: 'OTHER', life: 'LEAD', out: false, terms: 30 },
  { name: 'Petrolink Offshore Services FZE', city: 'Fujairah', area: 'Fujairah Free Zone', ind: 'OIL_GAS', life: 'LEAD', out: false, terms: 60 },
  { name: 'Al Majaz Auto Services LLC', city: 'Sharjah', area: 'Industrial Area 6', ind: 'AUTOMOBILE_LOGISTICS', life: 'CHURNED', out: false, terms: 30 },
  { name: 'Unity Care Home Healthcare LLC', city: 'Dubai', area: 'Al Barsha 1', ind: 'MEDICAL', life: 'LEAD', out: false, terms: 30 },
  { name: 'Horizon Smart Schools', city: 'Dubai', area: 'Al Warqa', ind: 'EDUCATION', life: 'LEAD', out: false, terms: 30, status: 'PENDING' },
  { name: 'Saffron Kitchen Restaurants LLC', city: 'Dubai', area: 'Jumeirah 1', ind: 'HOSPITALITY', life: 'LEAD', out: false, terms: 30, status: 'PENDING' },
  { name: 'Zenith General Trading LLC', city: 'Ajman', area: 'Ajman Free Zone', ind: 'OTHER', life: 'LEAD', out: false, terms: 30, status: 'REJECTED' },
] as const;
const cid = (i: number) => id('cli', i + 1);
const handle = (name: string) => name.toLowerCase().replace(/&/g, 'and').replace(/\b(llc|fze|fz-llc|dmcc|co\.?|group)\b/g, '').replace(/[^a-z0-9]+/g, '').slice(0, 18);

/* ═══ main ═══════════════════════════════════════════════════════════════ */

async function main() {
  console.log(`Seeding demo data (today = ${TODAY}, Asia/Dubai)…`);
  const admin = await prisma.user.findFirst({ where: { role: 'SUPER_ADMIN', email: 'admin@alkhadim.ae' } })
    ?? await prisma.user.findFirst({ where: { role: 'SUPER_ADMIN' }, orderBy: { createdAt: 'asc' } });
  if (!admin) throw new Error('No SUPER_ADMIN user found — run `npx prisma db seed` first.');

  const industries = await prisma.industry.findMany();
  const indByKey = new Map(industries.map((i) => [i.key, i]));
  const categories = await prisma.category.findMany();
  const catByName = new Map(categories.map((c) => [c.name, c.id]));
  const shifts = await prisma.shift.findMany();
  const shiftByStart = (start: string) => shifts.find((s) => s.startTime === start) ?? shifts.find((s) => s.isDefault) ?? null;

  /* ── 1. Staff users & roles ─────────────────────────────────────────── */
  console.log('Users & roles');
  const hashed = await bcrypt.hash(DEMO_PASSWORD, 10);
  const ROLES = [
    { id: id('role', 1), name: 'Sales Executive', color: '#0ea5e9', description: 'Demo role — business development: clients, deals, enquiries, quotations.',
      permissions: { dashboard: ['view'], clients: ['view', 'create', 'edit'], enquiries: ['view', 'create', 'edit'], invoices: ['view', 'create'], candidates: ['view'], jobs: ['view'], reports: ['view'] } },
    { id: id('role', 2), name: 'Operations Coordinator', color: '#f59e0b', description: 'Demo role — outsourced staff operations: attendance, timesheets, leave, documents.',
      permissions: { dashboard: ['view'], employees: ['view', 'edit'], attendance: ['view', 'create', 'edit'], leave: ['view', 'approve', 'reject'], documents: ['view', 'upload'], clients: ['view'], reports: ['view'] } },
    { id: id('role', 3), name: 'Marketing Specialist', color: '#ec4899', description: 'Demo role — campaigns, website pages and analytics.',
      permissions: { dashboard: ['view'], emails: ['view', 'create', 'edit', 'send'], pages: ['view', 'create', 'edit', 'publish'], site_editor: ['view', 'edit'], reports: ['view'] } },
  ];
  await insert('customRole', ROLES.map((r) => ({ ...r, createdAt: at(200) })));

  const STAFF = [
    { key: 'admin', name: 'Omar Siddiqui', role: 'ADMIN', department: 'Management' },
    { key: 'manager', name: 'Farah Mansour', role: 'MANAGER', department: 'Business Development' },
    { key: 'recruiter', name: 'Arjun Menon', role: 'RECRUITER', department: 'Recruitment' },
    { key: 'hr', name: 'Grace Dela Cruz', role: 'HR', department: 'Human Resources' },
    { key: 'accountant', name: 'Imran Qureshi', role: 'ACCOUNTANT', department: 'Finance' },
    { key: 'viewer', name: 'Nadia Haddad', role: 'VIEWER', department: 'Management' },
    { key: 'sales', name: 'Karim Aziz', role: 'VIEWER', customRole: 'Sales Executive', department: 'Business Development' },
    { key: 'custom', name: 'Priya Nair', role: 'RECRUITER', department: 'Recruitment',
      permissions: { dashboard: ['view'], candidates: ['view', 'create', 'edit', 'export'], jobs: ['view', 'create', 'edit'], interviews: ['view', 'create', 'edit'], clients: ['view'], enquiries: ['view'], emails: ['view', 'create', 'send'], reports: ['view', 'export'] } },
  ];
  const uid = (k: string) => id('usr', k);
  await insert('user', STAFF.map((s, i) => ({
    id: uid(s.key), name: s.name, email: `${s.key}.demo@example.com`, password: hashed, role: s.role,
    customRole: (s as any).customRole ?? null, permissions: (s as any).permissions ?? undefined,
    phone: phone('staff' + s.key), department: s.department, isActive: true,
    lastLogin: at(R('ll' + s.key).int(0, 6), 9, 15), createdAt: at(330 - i * 7),
  })));
  const owners = [uid('manager'), uid('sales'), uid('admin'), admin.id];
  const recruiters = [uid('recruiter'), uid('custom')];

  /* ── 2. CRM: clients, contacts, portal users ────────────────────────── */
  console.log('CRM');
  const clientRows = CLIENTS.map((c, i) => {
    const r = R('client' + i);
    const p = person('clientcontact' + i, r.pick(['Indian', 'Egyptian', 'Jordanian', 'Lebanese', 'British', 'Pakistani']));
    const h = handle(c.name);
    const created = i < 3 ? 330 - i * 5 : Math.max(2, Math.round(340 - i * 13.5 + r.int(-6, 6)));
    const status = (c as any).status || 'APPROVED';
    return {
      id: cid(i), companyName: c.name, contactPerson: `${p.first} ${p.last}`, email: `contact.${h}@example.com`,
      phone: `+971${r.pick(['4', '2', '6'])}${r.int(2000000, 8999999)}`, altPhone: phone('cliAlt' + i),
      industry: indByKey.get(c.ind)?.name ?? null, industryId: indByKey.get(c.ind)?.id ?? null, country: 'UAE', city: c.city,
      address: `${c.area}, ${c.city}, United Arab Emirates`, website: `https://${h}.example.com`,
      notes: 'Demo client (seed-demo).', isActive: c.life !== 'CHURNED', source: r.pick(['Referral', 'Website', 'LinkedIn', 'Exhibition', 'Cold call']),
      status, approvedAt: status === 'APPROVED' ? at(created - 1) : null, approvedByUserId: status === 'APPROVED' ? admin.id : null,
      rejectedAt: status === 'REJECTED' ? at(created - 2) : null, rejectionReason: status === 'REJECTED' ? 'Trade licence could not be verified.' : null,
      createdAt: at(created, r.int(9, 16)), ownerId: owners[i % owners.length], lifecycleStage: c.life,
      leadScore: r.int(15, 95), rating: r.pick(['HOT', 'WARM', 'COLD']), trn: status === 'APPROVED' ? `100${r.int(100000000, 999999999)}00003`.slice(0, 15) : null,
      paymentTermsDays: c.terms, creditLimit: c.out ? r.pick([150000, 250000, 400000]) : r.pick([null, 50000, 100000]),
      lastContactedAt: at(r.int(1, 40)), tags: c.out ? ['outsourcing', 'key-account'] : r.chance(0.5) ? ['recruitment'] : [],
    };
  });
  await insert('client', clientRows);
  const approvedIdx = CLIENTS.map((c, i) => ({ c, i })).filter(({ c }) => !(c as any).status);
  const outsourcingIdx = CLIENTS.map((c, i) => ({ c, i })).filter(({ c }) => c.out).map(({ i }) => i);

  const DESIG = ['HR Manager', 'Procurement Manager', 'Operations Director', 'Finance Manager', 'Talent Acquisition Lead', 'Site Manager', 'General Manager'];
  const contacts: any[] = [];
  CLIENTS.forEach((c, i) => {
    const n = i < 8 ? 3 : 2;
    for (let k = 0; k < n; k++) {
      const p = k === 0 ? { first: clientRows[i].contactPerson.split(' ')[0], last: clientRows[i].contactPerson.split(' ').slice(1).join(' ') } : person(`ct${i}-${k}`);
      contacts.push({
        id: id('con', `${pad(i + 1)}_${k + 1}`), clientId: cid(i), name: `${p.first} ${p.last}`,
        designation: k === 0 ? 'HR Manager' : DESIG[(i + k) % DESIG.length], department: k === 2 ? 'Finance' : 'Human Resources',
        email: slugEmail(p.first, p.last, `c${i + 1}${k}`, k % 2 ? 'example.org' : 'example.com'), phone: clientRows[i].phone, mobile: phone(`ctm${i}${k}`),
        isPrimary: k === 0, isBilling: k === 2 || (n === 2 && k === 1), isDecisionMaker: k <= 1, createdAt: clientRows[i].createdAt,
      });
    }
  });
  await insert('clientContact', contacts);
  const primaryContact = (i: number) => id('con', `${pad(i + 1)}_1`);

  // Company portal: Gulf Horizon (client 1) — admin login, a member, a pending invite.
  await insert('clientUser', [
    { id: id('cu', 1), clientId: cid(0), name: clientRows[0].contactPerson, email: 'company.demo@example.com', password: hashed, role: 'COMPANY_ADMIN',
      isActive: true, acceptedAt: at(300), lastLogin: at(1, 11), invitedByStaffId: admin.id, createdAt: at(301) },
    { id: id('cu', 2), clientId: cid(0), name: 'Sameer Joseph', email: 'sameer.joseph.portal@example.com', password: hashed, role: 'COMPANY_MEMBER',
      isActive: true, acceptedAt: at(120), lastLogin: at(9, 15), invitedByClientUserId: id('cu', 1), createdAt: at(121) },
    { id: id('cu', 3), clientId: cid(0), name: 'Hiba Nasser', email: 'hiba.nasser.portal@example.com', password: null, role: 'COMPANY_MEMBER',
      isActive: true, inviteToken: `${DEMO_PREFIX}invite_${hash('cu3').toString(36)}`, inviteExpiresAt: new Date(NOW.getTime() + 5 * DAY), invitedByClientUserId: id('cu', 1), createdAt: at(2) },
    { id: id('cu', 4), clientId: cid(3), name: clientRows[3].contactPerson, email: 'portal.emiratescrest@example.org', password: hashed, role: 'COMPANY_ADMIN',
      isActive: true, acceptedAt: at(200), lastLogin: at(20), invitedByStaffId: admin.id, createdAt: at(201) },
    { id: id('cu', 5), clientId: cid(22), name: clientRows[22].contactPerson, email: 'signup.horizonsmart@example.net', password: hashed, role: 'COMPANY_ADMIN',
      isActive: true, acceptedAt: at(3), createdAt: at(3) },
  ]);

  // Enquiries (website/contact forms), some converted to clients/deals.
  const SERVICES = ['Recruitment', 'Manpower Outsourcing', 'Executive Search', 'Visa & PRO Services', 'HR Consultancy', 'Payroll & Compliance', 'Employee Transport', 'Accommodation'];
  const ENQ_STATUS = ['NEW', 'NEW', 'NEW', 'IN_PROGRESS', 'IN_PROGRESS', 'CONVERTED', 'CLOSED'];
  const enquiries: any[] = [];
  for (let i = 0; i < 32; i++) {
    const r = R('enq' + i);
    const p = person('enqp' + i);
    const ago = i < 5 ? r.int(0, 6) : r.int(7, 350);
    const status = ago < 4 ? 'NEW' : r.pick(ENQ_STATUS);
    const svc = r.pick(SERVICES);
    const co = i < 12 ? CLIENTS[i % 22].name : `${r.pick(['Al Saqr', 'Bright Path', 'Nakheel View', 'Royal Sands', 'Metro Star', 'Silver Line', 'Golden Dunes', 'Prime Link'])} ${r.pick(['Trading', 'Contracting', 'Services', 'Clinic', 'Hospitality', 'Technologies'])} LLC`;
    enquiries.push({
      id: id('enq', i + 1), companyName: co, contactName: `${p.first} ${p.last}`, designation: r.pick(DESIG), email: slugEmail(p.first, p.last, `e${i + 1}`, 'example.net'),
      phone: phone('enqph' + i), service: svc,
      message: r.pick([
        `We need ${r.int(3, 25)} ${r.pick(['site labourers', 'electricians', 'housekeeping staff', 'drivers', 'nurses', 'cashiers', 'security guards'])} from next month. Please share rates and timelines.`,
        `Looking for a recruitment partner for a ${r.pick(['Finance Manager', 'HSE Officer', 'Sales Manager', 'Software Engineer', 'Head Chef'])} role in ${r.pick(['Dubai', 'Abu Dhabi', 'Sharjah'])}.`,
        'Please send your company profile and fee structure for recruitment and outsourcing services.',
        'We would like a quotation for visa processing and PRO services for our new staff.',
      ]),
      status, clientId: status === 'CONVERTED' && i < 12 ? cid(i % 22) : null, createdAt: at(ago, r.int(8, 20), r.int(0, 59)),
    });
  }
  await insert('clientEnquiry', enquiries);

  // Deals across the pipeline.
  const STAGES = ['LEAD', 'LEAD', 'QUALIFIED', 'QUALIFIED', 'PROPOSAL', 'PROPOSAL', 'NEGOTIATION', 'WON', 'WON', 'WON', 'LOST', 'LOST'];
  const PROB: Record<string, number> = { LEAD: 10, QUALIFIED: 25, PROPOSAL: 50, NEGOTIATION: 75, WON: 100, LOST: 0 };
  const DEAL_TITLES = ['Manpower supply contract — {n} staff', 'Recruitment retainer — {role}', 'Annual PRO & visa services', 'Outsourced reception & admin team', 'Executive search — {role}', 'HR policy & WPS compliance review', 'Seasonal staffing — {n} staff'];
  const ROLES_FOR_DEALS = ['Finance Manager', 'HSE Manager', 'Head Nurse', 'IT Manager', 'Sales Director', 'Hotel Operations Manager'];
  const deals: any[] = [];
  const convertedEnq = enquiries.filter((e) => e.status === 'CONVERTED' && e.clientId);
  for (let i = 0; i < 42; i++) {
    const r = R('deal' + i);
    const stage = i < 3 ? 'WON' : STAGES[i % STAGES.length];
    const ci = r.pick(approvedIdx).i;
    const created = r.int(5, 330);
    const closed = stage === 'WON' || stage === 'LOST';
    const closeAgo = closed ? (i < 3 ? r.int(0, 8) : Math.max(0, created - r.int(10, 60))) : null;
    const n = r.int(4, 40);
    const title = r.pick(DEAL_TITLES).replace('{n}', String(n)).replace('{role}', r.pick(ROLES_FOR_DEALS));
    const value = i < 3 ? r.int(45, 160) * 1000
      : title.startsWith('Manpower') || title.startsWith('Seasonal') ? Math.min(n, 20) * r.int(3500, 6500) * r.int(3, 12)
      : title.startsWith('Outsourced') ? r.int(180, 600) * 1000 : r.int(15, 95) * 1000;
    const enq = i < convertedEnq.length ? convertedEnq[i] : null;
    deals.push({
      id: id('deal', i + 1), title, clientId: enq ? enq.clientId : cid(ci), value, currency: 'AED', stage, probability: PROB[stage],
      expectedCloseDate: closed ? null : new Date(NOW.getTime() + r.int(-20, 75) * DAY), actualCloseDate: closeAgo != null ? at(closeAgo) : null,
      lossReason: stage === 'LOST' ? r.pick(['Price — competitor quoted 12% lower', 'Client paused hiring', 'Went with in-house recruitment', 'Visa quota not approved']) : null,
      source: r.pick(['Website', 'Referral', 'LinkedIn', 'Existing client', 'Exhibition']), ownerId: owners[i % owners.length],
      enquiryId: enq?.id ?? null, createdBy: owners[(i + 1) % owners.length], createdAt: at(created), updatedAt: closeAgo != null ? at(closeAgo) : at(r.int(0, Math.min(created, 30))),
      contactId: primaryContact(enq ? Number(enq.clientId.slice(-3)) - 1 : ci), serviceLine: r.pick(['recruitment', 'outsourcing', 'visa-pro-services', 'hr-consultancy', 'executive-search']),
      headcount: n, feeType: r.pick(['PERCENT_SALARY', 'FIXED', 'MONTHLY_RATE', 'PER_HEAD']),
      nextStep: closed ? null : r.pick(['Send revised proposal', 'Site visit with operations team', 'Share shortlisted CVs', 'Agree payment terms', 'Contract signature']),
      nextStepAt: closed ? null : new Date(NOW.getTime() + r.int(-3, 14) * DAY), score: r.int(10, 90),
    });
  }
  await insert('deal', deals);

  // Activities timeline.
  const ACT = [
    ['CALL', 'Call with {c}: discussed headcount for next quarter and rate card.'],
    ['MEETING', 'Met {c} at their office — walked through the outsourcing SLA and replacement policy.'],
    ['EMAIL', 'Sent company profile, rate card and sample contract to {c}.'],
    ['NOTE', '{c} prefers candidates with UAE driving licence and prior GCC experience.'],
    ['TASK', 'Follow-up completed: CVs shared for review.'],
  ] as const;
  const activities: any[] = [];
  for (let i = 0; i < 170; i++) {
    const r = R('act' + i);
    const d = r.chance(0.6) ? deals[i % deals.length] : null;
    const clientId = d ? d.clientId : cid(r.pick(approvedIdx).i);
    const ci = Number(clientId.slice(-3)) - 1;
    const [type, text] = r.pick(ACT);
    activities.push({
      id: id('act', i + 1), clientId, dealId: d?.id ?? null, type, content: text.replace('{c}', clientRows[ci].contactPerson),
      createdBy: r.pick([...owners.slice(0, 3), admin.id]), createdAt: at(r.int(0, 320), r.int(8, 18), r.int(0, 59)),
    });
  }
  deals.filter((d) => d.stage !== 'LEAD').forEach((d, k) => activities.push({
    id: id('act', `stage_${k + 1}`), clientId: d.clientId, dealId: d.id, type: 'STAGE_CHANGE', content: `Stage changed to ${d.stage}`,
    metadata: { from: 'LEAD', to: d.stage }, createdBy: d.ownerId, createdAt: d.updatedAt,
  }));
  await insert('activity', activities);

  // Tasks / follow-ups: overdue, today, upcoming and done.
  const TASK_SUBJ = ['Call back about rate revision', 'Send revised quotation', 'Collect signed contract', 'Chase overdue payment', 'Share 5 CVs for review', 'Arrange site visit', 'Renewal discussion for manpower contract', 'Confirm interview slots with client', 'Visa status update to client', 'Quarterly business review'];
  const tasks: any[] = [];
  for (let i = 0; i < 64; i++) {
    const r = R('task' + i);
    const bucket = i % 8; // 0-1 overdue, 2 today, 3-5 upcoming, 6-7 done
    const due = bucket <= 1 ? -r.int(1, 25) : bucket === 2 ? 0 : bucket <= 5 ? r.int(1, 30) : -r.int(1, 200);
    const done = bucket >= 6;
    const d = r.chance(0.5) ? deals[i % deals.length] : null;
    const ci = d ? Number(d.clientId.slice(-3)) - 1 : r.pick(approvedIdx).i;
    const dueAt = new Date(dayDate(addDays(TODAY, due)).getTime() + (r.int(9, 16) - 4) * 3600_000);
    const assignee = i % 5 === 0 ? admin.id : r.pick([uid('manager'), uid('sales'), uid('recruiter'), uid('accountant'), uid('admin')]);
    tasks.push({
      id: id('task', i + 1), type: r.pick(['CALL', 'EMAIL', 'MEETING', 'WHATSAPP', 'TASK']), subject: r.pick(TASK_SUBJ), notes: null,
      description: `Demo task for ${clientRows[ci].companyName}.`, dueDate: dueAt, isCompleted: done, completedAt: done ? new Date(dueAt.getTime() + 2 * 3600_000) : null,
      status: done ? 'DONE' : r.chance(0.25) ? 'IN_PROGRESS' : 'OPEN', priority: r.pick(['LOW', 'MEDIUM', 'MEDIUM', 'HIGH', 'URGENT']),
      outcome: done ? r.pick(['Client agreed — proceed', 'Left voicemail, emailed summary', 'Payment promised by end of week']) : null,
      clientId: cid(ci), dealId: d?.id ?? null, contactId: primaryContact(ci), assignedTo: assignee, createdById: owners[i % 3],
      remindAt: null, createdAt: new Date(Math.min(NOW.getTime(), dueAt.getTime()) - r.int(2, 20) * DAY),
    });
  }
  await insert('followUp', tasks);

  // Documents requested from clients through the company portal.
  const CDR = ['Trade licence (current)', 'VAT registration certificate (TRN)', 'Establishment card', 'Signed manpower supply agreement', 'Authorised signatory Emirates ID', 'MOHRE quota approval'];
  const cdrRows: any[] = [];
  for (let i = 0; i < 14; i++) {
    const r = R('cdr' + i);
    const ci = i < 6 ? 0 : r.pick(approvedIdx).i;
    const status = i < 6 ? ['REQUESTED', 'UPLOADED', 'APPROVED', 'APPROVED', 'REJECTED', 'REQUESTED'][i] : r.pick(['REQUESTED', 'UPLOADED', 'APPROVED']);
    const created = r.int(2, 150);
    const up = status !== 'REQUESTED';
    cdrRows.push({
      id: id('cdr', i + 1), clientId: cid(ci), title: CDR[i % CDR.length], description: 'Needed for our client file and MOHRE submissions.',
      dueDate: new Date(NOW.getTime() + (i % 3 === 0 ? -5 : 10) * DAY), status,
      filePath: up ? 'demo/client-documents/placeholder.pdf' : null, fileName: up ? `${CDR[i % CDR.length].replace(/[^A-Za-z]+/g, '_')}.pdf` : null,
      fileSize: up ? r.int(80_000, 900_000) : null, mimeType: up ? 'application/pdf' : null, uploadedAt: up ? at(Math.max(0, created - 3)) : null,
      uploadedByClientUserId: up && ci === 0 ? id('cu', 1) : null, uploadedByName: up ? clientRows[ci].contactPerson : null,
      requestedById: r.pick([admin.id, uid('manager')]), reviewedById: ['APPROVED', 'REJECTED'].includes(status) ? admin.id : null,
      reviewedAt: ['APPROVED', 'REJECTED'].includes(status) ? at(Math.max(0, created - 5)) : null,
      reviewNote: status === 'REJECTED' ? 'Copy is expired — please upload the renewed licence.' : null, createdAt: at(created),
    });
  }
  await insert('clientDocumentRequest', cdrRows);

  /* ── 3. Recruitment ─────────────────────────────────────────────────── */
  console.log('Recruitment');
  const JOBS = [
    { t: 'Site Supervisor (Civil)', c: 0, ind: 'CONSTRUCTION', cat: 'Engineering', s: [6000, 8500], n: 3, st: 'OPEN' },
    { t: 'Electrician — Building Maintenance', c: 1, ind: 'GENERAL', cat: 'Operations', s: [2500, 3500], n: 6, st: 'OPEN' },
    { t: 'Front Office Associate', c: 2, ind: 'HOSPITALITY', cat: 'Operations', s: [3500, 4500], n: 4, st: 'OPEN' },
    { t: 'Registered Nurse (DHA licensed)', c: 3, ind: 'MEDICAL', cat: 'Other', s: [8000, 11000], n: 5, st: 'OPEN' },
    { t: 'Heavy Truck Driver', c: 4, ind: 'AUTOMOBILE_LOGISTICS', cat: 'Operations', s: [3500, 4500], n: 8, st: 'OPEN' },
    { t: 'HSE Officer (NEBOSH)', c: 5, ind: 'OIL_GAS', cat: 'Engineering', s: [9000, 13000], n: 2, st: 'OPEN' },
    { t: 'Store Manager', c: 6, ind: 'RETAIL', cat: 'Sales', s: [9000, 12000], n: 1, st: 'ON_HOLD' },
    { t: 'Full-Stack Developer (React/Node)', c: 7, ind: 'TECHNOLOGY', cat: 'Technology', s: [15000, 22000], n: 2, st: 'OPEN' },
    { t: 'Mathematics Teacher (British curriculum)', c: 8, ind: 'EDUCATION', cat: 'Other', s: [11000, 14000], n: 1, st: 'FILLED' },
    { t: 'Senior Accountant (IFRS)', c: 9, ind: 'FINANCE', cat: 'Finance', s: [12000, 16000], n: 1, st: 'OPEN' },
    { t: 'Commis Chef', c: 10, ind: 'HOSPITALITY', cat: 'Operations', s: [2800, 3500], n: 6, st: 'FILLED' },
    { t: 'Welder (6G certified)', c: 11, ind: 'MANUFACTURING', cat: 'Engineering', s: [2800, 3800], n: 10, st: 'OPEN' },
    { t: 'Ground Operations Agent', c: 12, ind: 'AVIATION', cat: 'Operations', s: [4500, 6000], n: 4, st: 'CLOSED' },
    { t: 'Legal Secretary (Arabic/English)', c: 13, ind: 'LEGAL', cat: 'Legal', s: [7000, 9000], n: 1, st: 'CLOSED' },
    { t: 'General Practitioner', c: 14, ind: 'MEDICAL', cat: 'Other', s: [22000, 30000], n: 1, st: 'OPEN' },
    { t: 'HR Executive', c: 0, ind: 'GENERAL', cat: 'HR', s: [7000, 9000], n: 1, st: 'FILLED' },
    { t: 'Housekeeping Attendant', c: 2, ind: 'HOSPITALITY', cat: 'Operations', s: [1800, 2300], n: 12, st: 'OPEN' },
    { t: 'Digital Marketing Executive', c: 7, ind: 'TECHNOLOGY', cat: 'Marketing', s: [9000, 12000], n: 1, st: 'ON_HOLD' },
  ];
  const jobRows = JOBS.map((j, i) => {
    const r = R('job' + i);
    const created = j.st === 'OPEN' ? r.int(5, 120) : r.int(90, 320);
    const filled = j.st === 'FILLED' ? j.n : j.st === 'OPEN' ? r.int(0, Math.floor(j.n / 2)) : r.int(0, j.n);
    return {
      id: id('job', i + 1), title: j.t, clientId: cid(j.c), description: `${CLIENTS[j.c].name} is hiring a ${j.t} for its ${CLIENTS[j.c].city} operations. Immediate joining preferred; visa, medical insurance and annual air ticket provided.`,
      requirements: '• Minimum 3 years of relevant experience (GCC experience preferred)\n• Valid passport with at least 12 months validity\n• Good communication in English; Arabic is a plus',
      location: `${CLIENTS[j.c].city}, UAE`, country: 'UAE', salaryMin: j.s[0], salaryMax: j.s[1], currency: 'AED', positionsCount: j.n, filledCount: filled,
      status: j.st, jobType: r.pick(['FULL_TIME', 'FULL_TIME', 'CONTRACT']), experience: `${r.int(2, 4)}-${r.int(5, 10)} years`,
      deadline: j.st === 'OPEN' ? new Date(NOW.getTime() + (i % 4 === 0 ? r.int(1, 6) : r.int(10, 60)) * DAY) : at(created - 30),
      source: i === 15 ? 'COMPANY_REQUEST' : 'STAFF', requestedByClientUserId: i === 15 ? id('cu', 1) : null,
      isPublished: j.st === 'OPEN', publishedAt: j.st === 'OPEN' ? at(created - 1) : null, publishedByUserId: j.st === 'OPEN' ? r.pick(recruiters) : null,
      categoryId: catByName.get(j.cat) ?? null, industryId: indByKey.get(j.ind)?.id ?? null, createdAt: at(created),
    };
  });
  await insert('job', jobRows);

  const SKILLS: Record<string, string[]> = {
    CONSTRUCTION: ['AutoCAD', 'Site supervision', 'Quantity surveying', 'Primavera P6', 'HSE'], GENERAL: ['MS Office', 'Customer service', 'Electrical maintenance', 'Data entry'],
    HOSPITALITY: ['Opera PMS', 'Guest relations', 'Food safety (HACCP)', 'Housekeeping'], MEDICAL: ['BLS/ACLS', 'Patient care', 'DHA licence', 'Electronic medical records'],
    AUTOMOBILE_LOGISTICS: ['UAE heavy licence', 'Warehouse management', 'Forklift', 'SAP MM'], OIL_GAS: ['NEBOSH IGC', 'Permit to work', 'Risk assessment', 'ISO 45001'],
    RETAIL: ['Visual merchandising', 'POS systems', 'Inventory control'], TECHNOLOGY: ['React', 'Node.js', 'TypeScript', 'PostgreSQL', 'AWS', 'SEO', 'Google Ads'],
    EDUCATION: ['IGCSE', 'Classroom management', 'Lesson planning'], FINANCE: ['IFRS', 'UAE VAT', 'Excel', 'Oracle NetSuite', 'Audit'],
    MANUFACTURING: ['6G welding', 'Fabrication drawings', 'Quality control'], AVIATION: ['Ramp safety', 'DCS (Altea)', 'Customer service'], LEGAL: ['Legal drafting', 'Arabic typing', 'Court filing'],
  };
  const DEMO_CAND = 26; // first INTERVIEW_SCHEDULED slot: the candidate-portal demo login
  const FUNNEL: [string, number][] = [['NEW', 10], ['SCREENING', 8], ['SHORTLISTED', 8], ['INTERVIEW_SCHEDULED', 7], ['INTERVIEWED', 6], ['OFFERED', 5], ['JOINED', 8], ['REJECTED', 6], ['ON_HOLD', 2]];
  const statuses = FUNNEL.flatMap(([s, n]) => Array(n).fill(s));
  const candRows: any[] = [];
  statuses.forEach((status, i) => {
    const r = R('cand' + i);
    const p = i === DEMO_CAND ? { nat: 'Indian', female: true, first: 'Anjali', last: 'Menon' } : person('candp' + i);
    const job = JOBS[i % JOBS.length];
    const inUae = r.chance(0.55);
    const created = status === 'NEW' ? r.int(0, 25) : status === 'JOINED' ? r.int(90, 340) : r.int(10, 300);
    candRows.push({
      id: id('cand', i + 1), firstName: p.first, lastName: p.last, email: i === DEMO_CAND ? 'candidate.demo@example.com' : slugEmail(p.first, p.last, `k${i + 1}`),
      phone: phone('cph' + i), nationality: p.nat, passportNo: `${p.nat.slice(0, 1)}${r.int(1000000, 9999999)}`, passportExpiry: new Date(NOW.getTime() + r.int(-30, 2500) * DAY),
      visaStatus: inUae ? r.pick(['Employment Visa', 'Visit Visa', 'Cancelled Visa', 'Golden Visa', 'Family / Dependent Visa']) : 'No Visa — outside UAE',
      currentLocation: inUae ? r.pick(['Dubai, UAE', 'Sharjah, UAE', 'Abu Dhabi, UAE', 'Ajman, UAE']) : NAT_CITY[p.nat],
      currentSalary: r.int(job.s[0] * 0.8, job.s[1] * 0.95), expectedSalary: r.int(job.s[0], job.s[1] * 1.1), currency: 'AED', experience: r.int(1, 15),
      skills: r.some(SKILLS[job.ind] ?? SKILLS.GENERAL, 3), education: r.pick(['B.Sc. Nursing', 'Diploma in Civil Engineering', 'B.Com', 'MBA', 'B.Tech Computer Science', 'High School', 'ITI Electrician', 'BA Hospitality Management']),
      languages: NAT_LANG[p.nat], status, source: r.pick(['Website', 'LinkedIn', 'Referral', 'Bayt.com', 'Walk-in', 'Naukrigulf', 'Indeed']),
      notes: 'Demo candidate (seed-demo).', headline: `${job.t} · ${r.int(2, 12)} yrs experience`,
      summary: `Experienced ${job.t.toLowerCase()} with ${r.int(2, 12)} years in ${r.pick(['the UAE', 'the GCC', 'India and the UAE', 'Saudi Arabia and Qatar'])}. Available ${r.pick(['immediately', 'within 30 days', 'after notice period'])}.`,
      linkedIn: r.chance(0.4) ? `https://www.linkedin.com/in/demo-${p.first.toLowerCase().replace(/\s+/g, '')}-${i + 1}` : null,
      isPublic: ['SHORTLISTED', 'INTERVIEWED', 'OFFERED'].includes(status) || r.chance(0.2),
      categoryId: catByName.get(job.cat) ?? null, industryId: indByKey.get(job.ind)?.id ?? null, createdAt: at(created, r.int(8, 21), r.int(0, 59)),
    });
  });
  await insert('candidate', candRows);

  // Applications: every candidate applies to their main job (+ some a second one).
  const apps: any[] = [];
  candRows.forEach((c, i) => {
    const j = i % JOBS.length;
    apps.push({ id: id('app', `${pad(i + 1)}_1`), candidateId: c.id, jobId: jobRows[j].id, status: c.status, appliedAt: new Date(c.createdAt.getTime() + DAY), notes: null });
    if (i % 3 === 0) {
      const j2 = (j + 7) % JOBS.length;
      apps.push({ id: id('app', `${pad(i + 1)}_2`), candidateId: c.id, jobId: jobRows[j2].id, status: R('app2' + i).pick(['NEW', 'SCREENING', 'REJECTED']), appliedAt: new Date(c.createdAt.getTime() + 3 * DAY) });
    }
  });
  await insert('candidateJob', apps);

  // Profile shares to clients (client 1 = company portal sees several).
  const SHARE_FIELDS = ['firstName', 'lastName', 'nationality', 'currentLocation', 'headline', 'summary', 'skills', 'languages', 'education', 'experience', 'expectedSalary', 'currency', 'visaStatus'];
  const shareable = candRows.filter((c) => ['SHORTLISTED', 'INTERVIEW_SCHEDULED', 'INTERVIEWED', 'OFFERED', 'JOINED', 'REJECTED'].includes(c.status));
  const shares: any[] = [];
  const shareEvents: any[] = [];
  shareable.slice(0, 30).forEach((c, k) => {
    const r = R('share' + k);
    const ci = Number(apps.find((a) => a.candidateId === c.id)!.jobId.slice(-3)) - 1;
    const clientIdx = k % 3 === 0 ? 0 : JOBS[ci].c;
    const sentAgo = Math.max(1, Math.round((NOW.getTime() - c.createdAt.getTime()) / DAY) - r.int(5, 20));
    const status = c.status === 'REJECTED' ? 'REJECTED' : c.status === 'SHORTLISTED' ? r.pick(['SENT', 'VIEWED', 'SHORTLISTED']) : c.status === 'INTERVIEW_SCHEDULED' ? 'INTERVIEW_SCHEDULED' : ['INTERVIEWED', 'OFFERED', 'JOINED'].includes(c.status) ? 'SHORTLISTED' : 'VIEWED';
    const responded = ['SHORTLISTED', 'REJECTED', 'INTERVIEW_REQUESTED', 'INTERVIEW_SCHEDULED'].includes(status);
    const method = r.pick(['PORTAL', 'PORTAL', 'BOTH', 'EMAIL']);
    const sid = id('shr', k + 1);
    const fields = Object.fromEntries(SHARE_FIELDS.map((f) => [f, c[f] ?? null]));
    shares.push({
      id: sid, candidateId: c.id, clientId: cid(clientIdx), jobId: jobRows.find((j) => j.clientId === cid(clientIdx))?.id ?? null,
      sharedFields: SHARE_FIELDS, sharedDocumentIds: [], snapshotData: { fields, documents: [] }, method,
      accessToken: method !== 'PORTAL' ? `${DEMO_PREFIX}share_${hash(sid).toString(36)}` : null, tokenExpiresAt: method !== 'PORTAL' ? new Date(NOW.getTime() + 20 * DAY) : null,
      status, message: 'Please find the profile below for your review. Happy to arrange an interview at your convenience.',
      sentByUserId: r.pick(recruiters), sentAt: at(sentAgo), respondedByClientUserId: responded && clientIdx === 0 ? id('cu', 1) : null,
      respondedAt: responded ? at(Math.max(0, sentAgo - r.int(1, 4))) : null, createdAt: at(sentAgo),
    });
    const ev = (n: number, eventType: string, actorType: string, daysLater: number, actorName: string) => shareEvents.push({
      id: id('she', `${pad(k + 1)}_${n}`), shareId: sid, eventType, actorType, actorName, createdAt: at(Math.max(0, sentAgo - daysLater)),
    });
    ev(1, 'CREATED', 'STAFF', 0, 'Recruitment team');
    if (method !== 'PORTAL') ev(2, 'EMAIL_SENT', 'SYSTEM', 0, 'System');
    if (status !== 'SENT') ev(3, 'VIEWED', 'CLIENT_USER', 1, clientRows[clientIdx].contactPerson);
    if (responded) ev(4, status, 'CLIENT_USER', 2, clientRows[clientIdx].contactPerson);
  });
  await insert('profileShare', shares);
  await insert('profileShareEvent', shareEvents);

  // Interviews: completed in the past, upcoming (incl. today) and a few no-shows/cancellations.
  const interviews: any[] = [];
  const INTERVIEWERS = ['Arjun Menon', 'Priya Nair', 'Farah Mansour', 'Client panel'];
  candRows.forEach((c, i) => {
    const r = R('int' + i);
    const app = apps.find((a) => a.candidateId === c.id)!;
    const share = shares.find((s) => s.candidateId === c.id);
    const base = { candidateId: c.id, jobId: app.jobId, interviewers: r.some(INTERVIEWERS, 2), profileShareId: share?.id ?? null };
    const mode = r.chance(0.6) ? 'ONLINE' : 'OFFLINE';
    const place = mode === 'ONLINE' ? { meetLink: `https://meet.example.com/${hash(c.id).toString(36).slice(0, 10)}` } : { location: clientRows[JOBS[Number(app.jobId.slice(-3)) - 1].c].address };
    if (c.status === 'INTERVIEW_SCHEDULED') {
      const ahead = i % 3 === 0 ? 0 : r.int(1, 12);
      const hour = ahead === 0 ? r.int(16, 19) : r.int(9, 17);
      interviews.push({ id: id('int', `${pad(i + 1)}_1`), ...base, ...place, mode, type: mode === 'ONLINE' ? 'VIDEO' : 'IN_PERSON', status: 'SCHEDULED',
        scheduledAt: atRaw(-ahead, hour, r.pick([0, 30])), notes: 'Please carry original passport and certificates.', createdAt: at(r.int(1, 6)) });
    } else if (['INTERVIEWED', 'OFFERED', 'JOINED', 'REJECTED'].includes(c.status)) {
      const ago = Math.max(1, Math.round((NOW.getTime() - c.createdAt.getTime()) / DAY) - r.int(8, 30));
      const rating = c.status === 'REJECTED' ? r.int(1, 2) : r.int(3, 5);
      interviews.push({ id: id('int', `${pad(i + 1)}_1`), ...base, ...place, mode, type: r.pick(['VIDEO', 'IN_PERSON', 'TECHNICAL']), status: 'COMPLETED',
        scheduledAt: at(ago, r.int(9, 16)), rating, feedback: rating >= 4 ? 'Strong technical knowledge and good communication. Recommended for next round.' : rating === 3 ? 'Meets requirements; salary expectation slightly above budget.' : 'Lacks required hands-on experience for this role.',
        createdAt: at(ago + 5) });
      if (i % 4 === 0 && c.status !== 'REJECTED') {
        interviews.push({ id: id('int', `${pad(i + 1)}_2`), ...base, mode: 'OFFLINE', location: 'Client office', type: 'IN_PERSON', status: 'COMPLETED', scheduledAt: at(Math.max(0, ago - 5), 11), rating: r.int(4, 5), feedback: 'Final round with client — positive.', createdAt: at(ago) });
      }
    } else if (c.status === 'ON_HOLD' || (c.status === 'SHORTLISTED' && i % 4 === 0)) {
      interviews.push({ id: id('int', `${pad(i + 1)}_1`), ...base, ...place, mode, type: 'PHONE', status: i % 2 ? 'NO_SHOW' : 'CANCELLED', scheduledAt: at(r.int(3, 40), 14),
        notes: i % 2 ? 'Candidate did not join the call.' : 'Client postponed hiring.', createdAt: at(r.int(41, 60)) });
    }
  });
  // Two more upcoming next week for the dashboard widget.
  [1, 2].forEach((n) => interviews.push({ id: id('int', `extra_${n}`), candidateId: candRows[16 + n].id, jobId: jobRows[(16 + n) % JOBS.length].id, interviewers: ['Arjun Menon'],
    mode: 'ONLINE', meetLink: `https://meet.example.com/extra-${n}`, type: 'VIDEO', status: 'SCHEDULED', scheduledAt: atRaw(-(n + 2), 11), createdAt: at(1) }));
  await insert('interview', interviews);

  // Industry tracking scorecards (from each industry's own template).
  const tracked = candRows.filter((c, i) => i % 3 === 0 && c.industryId);
  const tracking: any[] = [];
  for (const c of tracked) {
    const ind = industries.find((x) => x.id === c.industryId);
    const target = ind?.hasTracking ? ind : indByKey.get('GENERAL');
    if (!target?.hasTracking) continue;
    const r = R('trk' + c.id);
    const data: Record<string, any> = {};
    for (const sec of (target.trackingSections as any[]) || []) {
      const out: Record<string, any> = {};
      for (const f of sec.fields || []) {
        if (f.type === 'number') out[f.key] = /\(1-5\)|\/5/.test(f.label) ? r.int(2, 5) : r.int(55, 95);
        else if (f.type === 'select' && f.options?.length) out[f.key] = r.pick(f.options);
        else if (f.type === 'boolean') out[f.key] = r.chance(0.15);
        else if (f.type === 'date') out[f.key] = keyAgo(r.int(5, 60));
        else if (f.type === 'text') out[f.key] = r.pick(['Good', 'Verified', 'As per JD', 'Pending client feedback']);
        else if (f.type === 'textarea') out[f.key] = 'Assessed by recruiter during screening call; documents verified.';
      }
      data[sec.key] = out;
    }
    tracking.push({ id: id('trk', c.id.slice(-3)), candidateId: c.id, industryId: target.id, visibility: r.pick(['PRIVATE', 'PUBLIC']),
      visibleToCandidate: r.chance(0.5), visibleToCompany: r.chance(0.6), data, updatedByUserId: r.pick(recruiters), createdAt: c.createdAt });
  }
  await insert('candidateTracking', tracking);

  // Candidate documents (CV, passport, certificates) + document requests.
  const candDocs: any[] = [];
  candRows.slice(0, 30).forEach((c, i) => {
    const r = R('cdoc' + i);
    candDocs.push({ id: id('cdoc', `${pad(i + 1)}_cv`), type: 'CV', title: `CV — ${c.firstName} ${c.lastName}`, filePath: 'demo/candidates/cv-placeholder.pdf', fileSize: r.int(90_000, 400_000), mimeType: 'application/pdf', candidateId: c.id, uploadedBy: 'candidate', createdAt: c.createdAt, source: 'PORTAL' });
    candDocs.push({ id: id('cdoc', `${pad(i + 1)}_pp`), type: 'PASSPORT', title: 'Passport copy', filePath: 'demo/candidates/passport-placeholder.pdf', fileSize: r.int(200_000, 900_000), mimeType: 'application/pdf', candidateId: c.id, expiryDate: c.passportExpiry, documentNo: c.passportNo, createdAt: c.createdAt });
    if (i % 3 === 0) candDocs.push({ id: id('cdoc', `${pad(i + 1)}_ed`), type: 'EDUCATION', title: `${c.education} — attested`, filePath: 'demo/candidates/certificate-placeholder.pdf', mimeType: 'application/pdf', candidateId: c.id, createdAt: c.createdAt, status: i % 2 ? 'VALID' : 'PENDING_VERIFICATION' });
  });
  await insert('document', candDocs);

  const DR = ['Attested degree certificate', 'Passport copy (front & back)', 'Police clearance certificate', 'DHA Dataflow report', 'Experience letter from last employer', 'Passport-size photo (white background)'];
  const docReqs: any[] = [];
  candRows.slice(0, 16).forEach((c, i) => {
    const r = R('dreq' + i);
    const status = i === 0 ? 'REQUESTED' : r.pick(['REQUESTED', 'UPLOADED', 'VERIFIED', 'VERIFIED', 'REJECTED']);
    const ago = r.int(1, 60);
    docReqs.push({
      id: id('dreq', i + 1), candidateId: c.id, trackingId: tracking.find((t) => t.candidateId === c.id)?.id ?? null, title: DR[i % DR.length],
      description: 'Required by the client before the offer can be issued.', status, visibleToCompany: r.chance(0.5),
      filePath: status !== 'REQUESTED' ? 'demo/candidates/request-placeholder.pdf' : null, mimeType: status !== 'REQUESTED' ? 'application/pdf' : null,
      requestedByUserId: r.pick(recruiters), requestedAt: at(ago), uploadedAt: status !== 'REQUESTED' ? at(Math.max(0, ago - 2)) : null,
      verifiedByUserId: status === 'VERIFIED' ? r.pick(recruiters) : null, verifiedAt: status === 'VERIFIED' ? at(Math.max(0, ago - 3)) : null,
      rejectionReason: status === 'REJECTED' ? 'Document is blurred — please re-upload a clear scan.' : null, createdAt: at(ago),
    });
  });
  // Extra open request for the demo candidate.
  docReqs.push({ id: id('dreq', 'demo_1'), candidateId: candRows[DEMO_CAND].id, title: 'Attested degree certificate', description: 'Required by the client before the offer can be issued.', status: 'UPLOADED',
    filePath: 'demo/candidates/request-placeholder.pdf', mimeType: 'application/pdf', requestedByUserId: uid('recruiter'), requestedAt: at(6), uploadedAt: at(4), createdAt: at(6) });
  docReqs.push({ id: id('dreq', 'demo_2'), candidateId: candRows[DEMO_CAND].id, title: 'Good conduct certificate', description: 'Please upload before your client interview.', status: 'REQUESTED',
    requestedByUserId: uid('recruiter'), requestedAt: at(1), createdAt: at(1) });
  await insert('documentRequest', docReqs);

  // Self-service profile changes awaiting approval.
  const pcs = [
    { c: DEMO_CAND, st: 'PENDING', ch: { expectedSalary: { old: candRows[DEMO_CAND].expectedSalary, new: candRows[DEMO_CAND].expectedSalary + 1500 }, currentLocation: { old: candRows[DEMO_CAND].currentLocation, new: 'Dubai, UAE' } }, reason: 'Moved to Dubai and updated my salary expectation.' },
    { c: 4, st: 'PENDING', ch: { phone: { old: candRows[4].phone, new: phone('pcnew4') } }, reason: 'New UAE mobile number.' },
    { c: 9, st: 'PENDING', ch: { skills: { old: candRows[9].skills, new: [...candRows[9].skills, 'Team leadership'] } }, reason: 'Added new skill after training.' },
    { c: 13, st: 'PENDING', ch: { visaStatus: { old: candRows[13].visaStatus, new: 'Employment Visa' } }, reason: 'Visa status changed.' },
    { c: 20, st: 'APPROVED', ch: { headline: { old: candRows[20].headline, new: 'Senior ' + candRows[20].headline } }, reason: 'Promotion.' },
    { c: 25, st: 'APPROVED', ch: { languages: { old: candRows[25].languages, new: [...candRows[25].languages, 'Arabic'] } }, reason: 'Learnt Arabic.' },
    { c: 31, st: 'REJECTED', ch: { experience: { old: candRows[31].experience, new: (candRows[31].experience || 0) + 6 } }, reason: 'Corrected my experience.' },
  ];
  await insert('candidateProfileChange', pcs.map((p, k) => ({
    id: id('pchg', k + 1), candidateId: candRows[p.c].id, changes: p.ch, reason: p.reason, status: p.st,
    reviewedById: p.st === 'PENDING' ? null : admin.id, reviewedAt: p.st === 'PENDING' ? null : at(10 + k),
    reviewNote: p.st === 'REJECTED' ? 'Experience does not match the CV — please share experience letters.' : null, createdAt: at(p.st === 'PENDING' ? k + 1 : 15 + k),
  })));
  await insert('candidateEditHistory', candRows.slice(0, 12).map((c, k) => ({
    id: id('ceh', k + 1), candidateId: c.id, editedBy: k % 3 ? 'admin' : 'candidate', editorName: k % 3 ? 'Arjun Menon' : `${c.firstName} ${c.lastName}`,
    editorId: k % 3 ? uid('recruiter') : c.id, changes: { status: { old: 'NEW', new: c.status } }, reason: 'Pipeline update', createdAt: new Date(c.createdAt.getTime() + 4 * DAY),
  })));

  // Public "request this profile" enquiries.
  await insert('profileRequest', candRows.filter((c) => c.isPublic).slice(0, 7).map((c, k) => {
    const p = person('preq' + k);
    return { id: id('preq', k + 1), candidateId: c.id, requesterName: `${p.first} ${p.last}`, companyName: CLIENTS[(k * 3) % 22].name, email: slugEmail(p.first, p.last, `pr${k}`, 'example.org'),
      phone: phone('preqp' + k), position: c.headline?.split(' · ')[0], message: 'We are interested in this profile — please share availability.', status: ['NEW', 'NEW', 'CONTACTED', 'CLOSED'][k % 4], createdAt: at(R('preq' + k).int(1, 90)) };
  }));

  // Website registrations awaiting review.
  await insert('candidateRegistration', Array.from({ length: 12 }, (_, k) => {
    const r = R('reg' + k);
    const p = person('regp' + k);
    const status = k < 6 ? 'NEW' : k < 9 ? 'APPROVED' : 'REJECTED';
    return {
      id: id('reg', k + 1), firstName: p.first, lastName: p.last, email: slugEmail(p.first, p.last, `r${k + 1}`, 'example.net'), phone: phone('regph' + k), nationality: p.nat,
      experience: String(r.int(1, 12)), skills: r.some(SKILLS.GENERAL.concat(SKILLS.HOSPITALITY), 3).join(', '), education: 'Bachelor degree', headline: r.pick(['Accountant', 'Sales Executive', 'Nurse', 'Electrician', 'Receptionist']),
      currentLocation: r.pick(['Dubai, UAE', 'Sharjah, UAE', NAT_CITY[p.nat]]), languages: NAT_LANG[p.nat].join(', '), status,
      notes: status === 'REJECTED' ? 'Incomplete documents.' : null, createdAt: at(status === 'NEW' ? r.int(0, 10) : r.int(20, 200)),
    };
  }));

  // Candidate portal login (+ a few other activated accounts).
  await insert('candidateAccount', [DEMO_CAND, 5, 12, 22, 40].map((ix, k) => ({
    id: id('cacc', k + 1), candidateId: candRows[ix].id, password: hashed, isActive: true, lastLogin: at(k * 3, 20), createdAt: candRows[ix].createdAt,
  })));

  /* ── 4. HR ──────────────────────────────────────────────────────────── */
  console.log('HR');
  await insert('shift', [{ id: id('shf', 1), name: 'Retail 10–7 (Mon–Sat)', startTime: '10:00', endTime: '19:00', breakMinutes: 60, graceMinutes: 15, workDays: [1, 2, 3, 4, 5, 6], overtimeAfterHours: 8, isDefault: false, isActive: true, createdAt: at(300) }]);
  const allShifts = await prisma.shift.findMany();
  const SH = {
    GEN: shiftByStart('09:00'), SITE: shiftByStart('07:00'), NIGHT: shiftByStart('22:00'),
    RETAIL: allShifts.find((s) => s.id === id('shf', 1)) ?? null,
  };

  type EmpDef = { d: string; dept: string; sal: number; nat?: string; f?: boolean; c?: number; sh: keyof typeof SH; st?: string; joined: number; lic?: boolean };
  const EMPS: EmpDef[] = [
    // Internal Al Khadim team
    { d: 'Operations Manager', dept: 'Operations', sal: 18000, nat: 'Jordanian', sh: 'GEN', joined: 1400 },
    { d: 'Senior Recruiter', dept: 'Recruitment', sal: 11000, nat: 'Indian', sh: 'GEN', joined: 1100 },
    { d: 'Recruitment Coordinator', dept: 'Recruitment', sal: 7500, nat: 'Filipino', f: true, sh: 'GEN', joined: 420 },
    { d: 'HR Executive', dept: 'Human Resources', sal: 8500, nat: 'Indian', f: true, sh: 'GEN', joined: 800 },
    { d: 'Accountant', dept: 'Finance', sal: 9000, nat: 'Pakistani', sh: 'GEN', joined: 950 },
    { d: 'PRO Officer', dept: 'Government Relations', sal: 7000, nat: 'Egyptian', sh: 'GEN', joined: 600, lic: true },
    { d: 'Business Development Executive', dept: 'Sales', sal: 9500, nat: 'Lebanese', sh: 'GEN', joined: 300 },
    { d: 'Office Administrator', dept: 'Administration', sal: 5500, nat: 'Sri Lankan', f: true, sh: 'GEN', joined: 25 },
    // Outsourced to clients
    { d: 'Site Supervisor', dept: 'Outsourced — Construction', sal: 7000, nat: 'Indian', c: 0, sh: 'SITE', joined: 700 },
    { d: 'Foreman', dept: 'Outsourced — Construction', sal: 4500, nat: 'Pakistani', c: 0, sh: 'SITE', joined: 520 },
    { d: 'Mason', dept: 'Outsourced — Construction', sal: 2200, nat: 'Nepali', c: 0, sh: 'SITE', joined: 380 },
    { d: 'Scaffolder', dept: 'Outsourced — Construction', sal: 2100, nat: 'Bangladeshi', c: 0, sh: 'SITE', joined: 250 },
    { d: 'Electrician', dept: 'Outsourced — Facilities', sal: 2800, nat: 'Indian', c: 1, sh: 'SITE', joined: 640 },
    { d: 'HVAC Technician', dept: 'Outsourced — Facilities', sal: 3200, nat: 'Filipino', c: 1, sh: 'SITE', joined: 470 },
    { d: 'Security Guard', dept: 'Outsourced — Facilities', sal: 2300, nat: 'Kenyan', c: 1, sh: 'NIGHT', joined: 330 },
    { d: 'Plumber', dept: 'Outsourced — Facilities', sal: 2600, nat: 'Nepali', c: 1, sh: 'SITE', joined: 190, st: 'ON_LEAVE' },
    { d: 'Front Office Associate', dept: 'Outsourced — Hospitality', sal: 4200, nat: 'Filipino', f: true, c: 2, sh: 'RETAIL', joined: 560 },
    { d: 'Housekeeping Attendant', dept: 'Outsourced — Hospitality', sal: 2000, nat: 'Filipino', f: true, c: 2, sh: 'RETAIL', joined: 280 },
    { d: 'Barista', dept: 'Outsourced — Hospitality', sal: 2400, nat: 'Kenyan', f: true, c: 2, sh: 'RETAIL', joined: 150 },
    { d: 'Registered Nurse', dept: 'Outsourced — Healthcare', sal: 9500, nat: 'Indian', f: true, c: 3, sh: 'GEN', joined: 610 },
    { d: 'Medical Receptionist', dept: 'Outsourced — Healthcare', sal: 4500, nat: 'Egyptian', f: true, c: 3, sh: 'GEN', joined: 230 },
    { d: 'Heavy Truck Driver', dept: 'Outsourced — Logistics', sal: 3800, nat: 'Pakistani', c: 4, sh: 'SITE', joined: 900, lic: true },
    { d: 'Warehouse Assistant', dept: 'Outsourced — Logistics', sal: 2300, nat: 'Sri Lankan', c: 4, sh: 'SITE', joined: 340 },
    { d: 'Forklift Operator', dept: 'Outsourced — Logistics', sal: 2700, nat: 'Indian', c: 4, sh: 'SITE', joined: 120, lic: true },
    { d: 'HSE Officer', dept: 'Outsourced — Oil & Gas', sal: 11000, nat: 'British', c: 5, sh: 'GEN', joined: 480 },
    { d: 'Mechanical Technician', dept: 'Outsourced — Oil & Gas', sal: 5200, nat: 'Indian', c: 5, sh: 'SITE', joined: 410 },
    { d: 'Document Controller', dept: 'Outsourced — Oil & Gas', sal: 6000, nat: 'Filipino', f: true, c: 5, sh: 'GEN', joined: 75 },
    { d: 'Light Vehicle Driver', dept: 'Outsourced — Logistics', sal: 2600, nat: 'Bangladeshi', c: 4, sh: 'SITE', joined: 12, lic: true },
    // Offboarded
    { d: 'Sales Associate', dept: 'Outsourced — Retail', sal: 3000, nat: 'Indian', c: 6, sh: 'RETAIL', joined: 600, st: 'RESIGNED' },
    { d: 'Cashier', dept: 'Outsourced — Retail', sal: 2500, nat: 'Nepali', c: 6, sh: 'RETAIL', joined: 500, st: 'TERMINATED' },
  ];
  const empRows: any[] = [];
  EMPS.forEach((e, i) => {
    const r = R('emp' + i);
    const p = i === 19 ? { nat: 'Indian', female: true, first: 'Divya', last: 'Pillai' } : person('empp' + i, e.nat);
    const first = e.f && !p.female && NAMES[p.nat].f ? r.pick(NAMES[p.nat].f!) : p.first;
    const joinedKey = keyAgo(e.joined);
    const offboard = e.st === 'RESIGNED' || e.st === 'TERMINATED';
    const lwd = offboard ? keyAgo(e.st === 'RESIGNED' ? 45 : 70) : null;
    // visa: 2-year cycle from (re)issue; spread so some expired / within 30 days.
    const visaExp = [3, 14, 21].includes(i) ? addDays(TODAY, -r.int(3, 40)) : [5, 9, 12, 17, 24].includes(i) ? addDays(TODAY, r.int(4, 28)) : addDays(TODAY, r.int(60, 700));
    const passExp = i === 10 ? addDays(TODAY, -12) : i === 22 ? addDays(TODAY, 19) : addDays(TODAY, r.int(300, 3000));
    const insExp = [6, 15].includes(i) ? addDays(TODAY, -r.int(2, 20)) : [2, 18, 26].includes(i) ? addDays(TODAY, r.int(5, 29)) : addDays(TODAY, r.int(45, 360));
    const contractEnd = r.chance(0.5) ? (i === 7 || i === 27 ? addDays(TODAY, r.int(10, 25)) : addDays(TODAY, r.int(60, 720))) : null;
    const housing = Math.round(e.sal * (e.sal > 6000 ? 0.35 : 0.2) / 50) * 50;
    const transport = e.sal > 6000 ? 800 : 300;
    empRows.push({
      id: id('emp', i + 1), employeeId: `DEMO-${pad(i + 1, 4)}`, firstName: first, lastName: p.last,
      email: i === 19 ? 'employee.demo@example.com' : slugEmail(first, p.last, `w${i + 1}`), phone: phone('eph' + i), nationality: p.nat,
      passportNo: `${p.nat.slice(0, 1)}${r.int(1000000, 9999999)}`, passportExpiry: dayDate(passExp), visaNo: `201/${r.int(2019, 2026)}/${r.int(1000000, 9999999)}`, visaExpiry: dayDate(visaExp),
      emiratesId: `784-${r.int(1970, 2002)}-${r.int(1000000, 9999999)}-${r.int(1, 9)}`, emiratesExpiry: dayDate(addDays(visaExp, r.int(-3, 3))),
      designation: e.d, department: e.dept, joiningDate: dayDate(joinedKey), terminationDate: lwd ? dayDate(lwd) : null,
      status: e.st || 'ACTIVE', basicSalary: e.sal, currency: 'AED', bankName: r.pick(['Emirates NBD', 'ADCB', 'Mashreq', 'FAB', 'RAKBANK']),
      bankAccount: String(r.int(1000000000, 9999999999)), iban: `AE${r.int(10, 99)}0${r.int(10, 99)}000${r.int(1000000000, 9999999999)}${r.int(100, 999)}`.slice(0, 23),
      address: e.c != null ? r.pick(['Al Quoz labour accommodation, Dubai', 'Sonapur, Dubai', 'Mussafah, Abu Dhabi', 'Al Nahda, Sharjah']) : r.pick(['Al Nahda, Dubai', 'Al Taawun, Sharjah', 'International City, Dubai']),
      emergencyName: `${person('emg' + i, p.nat).first} ${p.last}`, emergencyPhone: phone('emgp' + i), notes: 'Demo employee (seed-demo).', clientId: e.c != null ? cid(e.c) : null,
      gender: e.f || p.female ? 'FEMALE' : 'MALE', dateOfBirth: dayDate(`${r.int(1975, 2001)}-${pad(r.int(1, 12))}-${pad(r.int(1, 28))}`), maritalStatus: r.pick(['SINGLE', 'MARRIED']),
      employmentType: e.c != null ? 'OUTSOURCED' : 'INTERNAL', contractType: contractEnd ? 'LIMITED' : 'UNLIMITED',
      contractStart: dayDate(joinedKey), contractEnd: contractEnd ? dayDate(contractEnd) : null, probationEnd: dayDate(addDays(joinedKey, 180)), noticeDays: 30,
      workLocation: e.c != null ? CLIENTS[e.c].city : 'Sharjah Media City', managerId: i === 0 ? null : e.c == null ? id('emp', 1) : id('emp', i <= 9 ? 1 : 9),
      shiftId: SH[e.sh]?.id ?? null, housingAllowance: housing, transportAllowance: transport, otherAllowance: e.sal > 8000 ? 500 : 0,
      labourCardNo: String(r.int(10000000, 99999999)), labourCardExpiry: dayDate(addDays(visaExp, r.int(-2, 2))), molPersonCode: `1${r.int(1000000000000, 9999999999999)}`,
      insuranceProvider: r.pick(['Daman', 'AXA Gulf', 'Oman Insurance', 'Sukoon', 'GIG Gulf']), insurancePolicyNo: `POL-${r.int(100000, 999999)}`, insuranceExpiry: dayDate(insExp),
      medicalExpiry: dayDate(addDays(visaExp, -5)), drivingLicenseNo: e.lic ? String(r.int(1000000, 9999999)) : null, drivingLicenseExpiry: e.lic ? dayDate(i === 27 ? addDays(TODAY, 9) : addDays(TODAY, r.int(200, 1500))) : null,
      accommodation: e.c != null ? 'Company provided' : 'Own', exitReason: e.st === 'RESIGNED' ? 'RESIGNATION' : e.st === 'TERMINATED' ? 'TERMINATION' : null, lastWorkingDay: lwd ? dayDate(lwd) : null,
      createdAt: at(e.joined + 2),
    });
  });
  // Managers first (self-relation), then everybody else.
  await insert('employee', empRows.filter((e) => !e.managerId));
  await insert('employee', empRows.filter((e) => e.managerId === id('emp', 1)));
  await insert('employee', empRows.filter((e) => e.managerId && e.managerId !== id('emp', 1)));
  const empById = new Map(empRows.map((e) => [e.id, e]));

  // Assignments (outsourcing) with billing.
  const assigns: any[] = [];
  EMPS.forEach((e, i) => {
    if (e.c == null) return;
    const emp = empRows[i];
    const r = R('asg' + i);
    const billing = Math.round(e.sal * r.pick([1.6, 1.75, 1.9]) / 50) * 50 + emp.housingAllowance + emp.transportAllowance;
    assigns.push({
      id: id('asg', i + 1), employeeId: emp.id, clientName: CLIENTS[e.c].name, clientId: cid(e.c), startDate: emp.joiningDate, endDate: emp.lastWorkingDay,
      designation: e.d, salary: e.sal, currency: 'AED', visaStatus: 'Al Khadim sponsored', accommodation: 'Company provided', insurance: true,
      isActive: !emp.lastWorkingDay, billingRate: billing, billingType: 'MONTHLY', overtimeRate: round2(billing / 26 / 8 * 1.25),
      siteLocation: clientRows[e.c].address, supervisorName: clientRows[e.c].contactPerson, supervisorEmail: `site.${handle(CLIENTS[e.c].name)}@example.com`, hoursPerDay: 8,
      createdAt: emp.createdAt,
    });
  });
  await insert('outsourcing', assigns);

  // Employee documents with a spread of expiries (some expired, some within 30 days).
  const empDocs: any[] = [];
  empRows.forEach((e, i) => {
    const r = R('edoc' + i);
    const mk = (type: string, title: string, exp: Date | null, no: string | null, authority: string, k: string) => {
      const daysLeft = exp ? Math.round((exp.getTime() - NOW.getTime()) / DAY) : 999;
      empDocs.push({
        id: id('edoc', `${pad(i + 1)}_${k}`), type, title, filePath: 'demo/employees/document-placeholder.pdf', fileSize: r.int(120_000, 900_000), mimeType: 'application/pdf',
        expiryDate: exp, employeeId: e.id, documentNo: no, issueDate: exp ? new Date(exp.getTime() - (type === 'PASSPORT' ? 3650 : type === 'HEALTH_INSURANCE' ? 365 : 730) * DAY) : e.joiningDate,
        issuingAuthority: authority, status: daysLeft < 30 && daysLeft > -60 && r.chance(0.4) ? 'RENEWAL_IN_PROGRESS' : i === 7 && k === 'ins' ? 'PENDING_VERIFICATION' : 'VALID',
        verifiedById: uid('hr'), verifiedAt: e.createdAt, uploadedBy: 'Grace Dela Cruz', source: i === 19 && k === 'med' ? 'PORTAL' : 'ADMIN', createdAt: e.createdAt,
      });
    };
    mk('PASSPORT', 'Passport', e.passportExpiry, e.passportNo, `Government of ${e.nationality}`, 'pp');
    mk('VISA', 'UAE residence visa', e.visaExpiry, e.visaNo, 'GDRFA Dubai', 'visa');
    mk('EMIRATES_ID', 'Emirates ID', e.emiratesExpiry, e.emiratesId, 'ICP', 'eid');
    mk('LABOUR_CARD', 'Labour card / work permit', e.labourCardExpiry, e.labourCardNo, 'MOHRE', 'lc');
    mk('HEALTH_INSURANCE', 'Health insurance card', e.insuranceExpiry, e.insurancePolicyNo, e.insuranceProvider, 'ins');
    mk('MEDICAL_FITNESS', 'Medical fitness certificate', e.medicalExpiry, null, 'DHA', 'med');
    mk('CONTRACT', 'Employment contract (MOHRE)', e.contractEnd, `MB${r.int(100000000, 999999999)}`, 'MOHRE', 'ctr');
    if (e.drivingLicenseNo) mk('DRIVING_LICENSE', 'UAE driving licence', e.drivingLicenseExpiry, e.drivingLicenseNo, 'RTA', 'dl');
  });
  await insert('document', empDocs);

  // Employee portal login.
  await insert('employeeAccount', [{ id: id('eacc', 1), employeeId: id('emp', 20), password: hashed, isActive: true, invitedAt: at(200), activatedAt: at(199), lastLogin: at(0, 8, 5), createdAt: at(200) }]);

  // Leave requests (approved history, one ongoing, pending, rejected, cancelled).
  const activeEmps = empRows.filter((e) => ['ACTIVE', 'ON_LEAVE'].includes(e.status));
  const leaves: any[] = [];
  const L = (k: string, empIx: number, type: string, startAgo: number, len: number, status: string, extra: any = {}) => {
    const emp = empRows[empIx];
    const s = keyAgo(startAgo);
    const e = addDays(s, len - 1);
    if (s < emp.joiningDate.toISOString().slice(0, 10)) return;
    leaves.push({ id: id('lv', k), employeeId: emp.id, leaveType: type, startDate: dayDate(s), endDate: dayDate(e), days: len, status,
      reason: { ANNUAL: 'Annual vacation to home country', SICK: 'Fever — medical certificate attached', COMPASSIONATE: 'Family emergency', UNPAID: 'Personal matters', STUDY: 'Professional exam' }[type] ?? 'Leave',
      approvedBy: ['APPROVED', 'REJECTED'].includes(status) ? 'Grace Dela Cruz' : null, approvedAt: ['APPROVED', 'REJECTED'].includes(status) ? at(Math.max(0, startAgo + 5)) : null,
      rejectReason: status === 'REJECTED' ? 'Peak project period — please reschedule after month end.' : null, source: empIx === 19 ? 'PORTAL' : 'ADMIN',
      createdAt: at(Math.max(0, startAgo + 10)), ...extra });
  };
  let lk = 0;
  for (let i = 0; i < 28; i++) {
    const r = R('lv' + i);
    if (r.chance(0.7)) L(String(++lk), i, 'ANNUAL', r.int(70, 330), r.int(5, 21), 'APPROVED');
    if (r.chance(0.5)) L(String(++lk), i, 'SICK', r.int(5, 200), r.int(1, 3), 'APPROVED');
  }
  L('ongoing', 15, 'ANNUAL', 4, 18, 'APPROVED');           // ON_LEAVE plumber, back in two weeks
  L('today2', 13, 'SICK', 0, 2, 'APPROVED');
  L('p1', 19, 'ANNUAL', -12, 10, 'PENDING');                // employee portal user
  L('p2', 2, 'ANNUAL', -20, 7, 'PENDING');
  L('p3', 9, 'COMPASSIONATE', -2, 3, 'PENDING');
  L('p4', 16, 'ANNUAL', -35, 14, 'PENDING');
  L('p5', 24, 'STUDY', -9, 2, 'PENDING');
  L('p6', 11, 'UNPAID', -15, 5, 'PENDING');
  L('r1', 4, 'ANNUAL', -5, 10, 'REJECTED');
  L('r2', 17, 'ANNUAL', 30, 6, 'REJECTED');
  L('r3', 21, 'UNPAID', 60, 4, 'REJECTED');
  L('c1', 6, 'ANNUAL', 40, 3, 'CANCELLED');
  L('f1', 25, 'ANNUAL', -40, 21, 'APPROVED');              // approved, upcoming
  // Working-day counts from the app's own calculator.
  for (const l of leaves) {
    try {
      l.days = (await countLeaveDays(l.employeeId, l.startDate.toISOString().slice(0, 10), l.endDate.toISOString().slice(0, 10), { policyCode: l.leaveType })).days || l.days;
    } catch { /* keep calendar days */ }
  }
  await insert('leave', leaves);

  // Attendance: last ~60 working days (+ today so far).
  const fromKey = keyAgo(86);
  const holidays = await holidaySet(fromKey, TODAY);
  const nowLocalMin = (() => { const d = new Date(NOW.getTime() + 4 * 3600_000); return d.getUTCHours() * 60 + d.getUTCMinutes(); })();
  const hm = (min: number) => `${pad(Math.floor(((min % 1440) + 1440) % 1440 / 60))}:${pad(((min % 60) + 60) % 60)}`;
  const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  const leaveOn = (empId: string, key: string) => leaves.some((l) => l.employeeId === empId && l.status === 'APPROVED' && l.startDate.toISOString().slice(0, 10) <= key && l.endDate.toISOString().slice(0, 10) >= key);
  const att: any[] = [];
  empRows.forEach((e, i) => {
    const shift = allShifts.find((s) => s.id === e.shiftId);
    if (!shift) return;
    const joined = e.joiningDate.toISOString().slice(0, 10);
    const last = e.lastWorkingDay ? e.lastWorkingDay.toISOString().slice(0, 10) : TODAY;
    const internal = e.employmentType === 'INTERNAL';
    for (let k = fromKey; k <= last; k = addDays(k, 1)) {
      if (k < joined || !isWorkDay(shift, k) || holidays.has(k)) continue;
      const r = R(`att${i}${k}`);
      const sMin = toMin(shift.startTime);
      let eMin = toMin(shift.endTime);
      if (eMin <= sMin) eMin += 1440;
      const isToday = k === TODAY;
      if (isToday && (shift.startTime > shift.endTime || nowLocalMin < sMin + 20)) continue;
      const base = { id: id('att', `${pad(i + 1)}_${k.replace(/-/g, '')}`), employeeId: e.id, date: dayDate(k), shiftId: shift.id, clientId: e.clientId };
      if (leaveOn(e.id, k)) { att.push({ ...base, status: 'ON_LEAVE', hoursWorked: 0, source: 'MANUAL', notes: 'Approved leave' }); continue; }
      const roll = r.f();
      const status = roll < 0.035 ? 'ABSENT' : roll < 0.12 ? 'LATE' : roll < 0.14 ? 'HALF_DAY' : internal && roll < 0.19 ? 'REMOTE' : 'PRESENT';
      if (status === 'ABSENT') { att.push({ ...base, status, hoursWorked: 0, source: 'MANUAL', notes: r.pick(['No show, not reachable', 'Informed sick, no certificate']) }); continue; }
      const late = status === 'LATE' ? r.int(shift.graceMinutes + 3, 75) : 0;
      const inMin = sMin + (status === 'LATE' ? late : r.int(-12, Math.max(0, shift.graceMinutes - 2)));
      const ot = !internal && r.chance(0.25) ? r.int(30, 150) : 0;
      let outMin = status === 'HALF_DAY' ? sMin + 270 : eMin + r.int(-4, 25) + ot;
      const openToday = isToday && nowLocalMin < outMin;
      if (openToday) outMin = 0;
      const worked = openToday ? null : round2((outMin - inMin - (status === 'HALF_DAY' ? 0 : shift.breakMinutes)) / 60);
      const checkIn = atLocal(k, hm(inMin));
      const checkOut = openToday ? null : new Date(atLocal(k, '00:00').getTime() + outMin * 60_000);
      att.push({
        ...base, status, checkIn, checkOut, hoursWorked: worked, overtime: worked != null ? round2(Math.max(0, worked - shift.overtimeAfterHours)) : null,
        lateMinutes: late, earlyLeaveMinutes: status === 'HALF_DAY' ? eMin - outMin : 0, breakMinutes: status === 'HALF_DAY' ? 0 : shift.breakMinutes,
        source: i === 19 ? 'PORTAL' : internal ? r.pick(['BIOMETRIC', 'PORTAL']) : r.pick(['BIOMETRIC', 'IMPORT', 'MANUAL']),
        notes: status === 'REMOTE' ? 'Working from home (approved)' : status === 'LATE' ? r.pick(['Traffic on E311', 'Metro delay', 'Bus from accommodation late']) : null,
        regularized: r.chance(0.02), regularizeReason: null,
      });
    }
  });
  await insert('attendance', att, 1000);
  log(`attendance rows: ${att.length}`);

  // Leave balances for the current year via the app's own entitlement logic.
  await ensureBalances({ employeeIds: activeEmps.map((e) => e.id) });

  // Timesheets for outsourced staff: 2 months ago approved, last month in review, this month draft.
  const sheets: any[] = [];
  const entries: any[] = [];
  assigns.forEach((a, n) => {
    const emp = empById.get(a.employeeId)!;
    const shift = allShifts.find((s) => s.id === emp.shiftId)!;
    for (const off of [-2, -1, 0]) {
      const ps = monthStartKey(off);
      const pe = monthEndKey(off);
      const joined = emp.joiningDate.toISOString().slice(0, 10);
      const lastDay = emp.lastWorkingDay ? emp.lastWorkingDay.toISOString().slice(0, 10) : addDays(TODAY, -1);
      if (lastDay < ps || joined > pe) continue;
      const r = R(`ts${n}${off}`);
      const status = off === -2 ? 'APPROVED' : off === 0 ? 'DRAFT' : a.clientId === cid(0) ? r.pick(['SUBMITTED', 'CLIENT_APPROVED']) : r.pick(['SUBMITTED', 'CLIENT_APPROVED', 'APPROVED', 'APPROVED', 'REJECTED']);
      const tsId = id('ts', `${pad(n + 1)}_${ps.slice(0, 7).replace('-', '')}`);
      let reg = 0, otH = 0, days = 0;
      for (let k = maxKey(ps, joined); k <= minKey(pe, lastDay); k = addDays(k, 1)) {
        if (!isWorkDay(shift, k) || holidays.has(k) || leaveOn(emp.id, k)) continue;
        const ot = r.chance(0.2) ? r.pick([1, 1.5, 2]) : 0;
        reg += 8; otH += ot; days++;
        entries.push({ id: id('tse', `${tsId.slice(8)}_${k.slice(8)}`), timesheetId: tsId, date: dayDate(k), hours: 8, overtimeHours: ot,
          task: r.pick(['Routine duties', 'Site works — block B', 'Shift handover & checks', 'Preventive maintenance', 'Guest services']), location: a.siteLocation });
      }
      const submitted = status !== 'DRAFT';
      sheets.push({
        id: tsId, employeeId: emp.id, assignmentId: a.id, clientId: a.clientId, periodStart: dayDate(ps), periodEnd: dayDate(pe), status,
        regularHours: reg, overtimeHours: otH, totalHours: reg + otH, daysWorked: days,
        submittedAt: submitted ? dayDate(addDays(pe, Math.min(2, -daysFromToday(pe)))) : null, submittedBy: submitted ? 'Grace Dela Cruz' : null,
        clientApprovedAt: ['CLIENT_APPROVED', 'APPROVED'].includes(status) && a.clientId === cid(0) ? at(3) : null, clientApprovedBy: status === 'CLIENT_APPROVED' && a.clientId === cid(0) ? id('cu', 1) : null,
        approvedAt: status === 'APPROVED' ? at(off === -2 ? 35 : 2) : null, approvedById: status === 'APPROVED' ? uid('hr') : null,
        rejectReason: status === 'REJECTED' ? 'Overtime on 3 days not confirmed by site supervisor.' : null, notes: null, createdAt: dayDate(ps),
      });
    }
  });
  await insert('timesheet', sheets);
  await insert('timesheetEntry', entries, 1000);

  // Payroll rows (DRAFT current month; last 6 months approved/paid — posted in the finance step).
  const payrollRows: any[] = [];
  for (const off of [-6, -5, -4, -3, -2, -1, 0]) {
    const { year, month } = ym(off);
    const ps = monthStartKey(off), pe = monthEndKey(off);
    empRows.forEach((e, i) => {
      const joined = e.joiningDate.toISOString().slice(0, 10);
      const last = e.lastWorkingDay ? e.lastWorkingDay.toISOString().slice(0, 10) : '9999-12-31';
      if (joined > pe || last < ps) return;
      const r = R(`pay${i}${year}${month}`);
      const allowances = e.housingAllowance + e.transportAllowance + e.otherAllowance;
      const overtime = e.employmentType === 'OUTSOURCED' && r.chance(0.5) ? round2(r.int(4, 22) * (e.basicSalary / 30 / 8) * 1.25) : 0;
      const deductions = r.chance(0.12) ? r.pick([150, 250, 500, round2(e.basicSalary / 30)]) : 0;
      const gross = round2(e.basicSalary + allowances + overtime);
      const status = off === 0 ? (i % 3 ? 'DRAFT' : 'PROCESSED') : off === -1 && i % 6 === 0 ? 'APPROVED' : 'PAID';
      payrollRows.push({
        id: id('pay', `${pad(i + 1)}_${year}${pad(month)}`), employeeId: e.id, month, year, basicSalary: e.basicSalary, allowances, overtime, deductions,
        grossSalary: gross, netSalary: round2(gross - deductions), currency: 'AED', status,
        paymentDate: status === 'PAID' ? dayDate(addDays(monthStartKey(off + 1), r.int(0, 3))) : null, paymentMethod: status === 'PAID' ? 'WPS' : null,
        notes: deductions ? 'Deduction: salary advance recovery / unpaid absence' : null, createdAt: new Date(Math.min(dayDate(addDays(pe, -3)).getTime(), NOW.getTime())),
      });
    });
  }
  // A payroll row can only be dated after its payment day; drop payments in the future.
  payrollRows.forEach((p) => { if (p.paymentDate && p.paymentDate > NOW) { p.status = 'APPROVED'; p.paymentDate = null; p.paymentMethod = null; } });
  await insert('payroll', payrollRows);

  // Assets, cases, reviews, activity log.
  const ASSET = [['LAPTOP', 'Dell Latitude 5440', 4200], ['PHONE', 'Samsung Galaxy A54', 1400], ['SIM', 'du business SIM', 0], ['ACCESS_CARD', 'Site access card', 0], ['UNIFORM', 'Uniform set (2 pcs)', 180], ['PPE', 'PPE kit — helmet, vest, boots', 350], ['VEHICLE', 'Toyota Hiace 2022 (Dubai plate)', 95000], ['TOOLS', 'Electrician tool kit', 900]] as const;
  const assets: any[] = [];
  empRows.forEach((e, i) => {
    const r = R('ast' + i);
    const picks = e.employmentType === 'INTERNAL' ? [ASSET[0], ASSET[1], ASSET[2]] : e.designation.includes('Driver') ? [ASSET[6], ASSET[3]] : e.designation.includes('Electrician') ? [ASSET[7], ASSET[5]] : [ASSET[5], ASSET[4], ASSET[3]];
    picks.slice(0, i % 2 ? 2 : 3).forEach(([type, name, value], k) => assets.push({
      id: id('ast', `${pad(i + 1)}_${k + 1}`), employeeId: e.id, type, name, serialNo: type === 'LAPTOP' || type === 'PHONE' ? `SN${r.int(10000000, 99999999)}` : null, value,
      assignedAt: e.joiningDate, returnedAt: e.lastWorkingDay ?? (r.chance(0.05) ? at(r.int(5, 60)) : null), condition: r.pick(['New', 'Good', 'Good', 'Fair']), createdAt: e.joiningDate,
    }));
  });
  await insert('employeeAsset', assets);
  await insert('employeeCase', [
    { i: 10, type: 'WARNING', severity: 'MEDIUM', title: 'Repeated late arrival', st: 'OPEN', ago: 6 },
    { i: 14, type: 'INCIDENT', severity: 'HIGH', title: 'Near-miss at loading bay', st: 'OPEN', ago: 12 },
    { i: 8, type: 'COMMENDATION', severity: 'LOW', title: 'Client appreciation — zero LTI quarter', st: 'CLOSED', ago: 40 },
    { i: 16, type: 'GRIEVANCE', severity: 'MEDIUM', title: 'Accommodation AC not working', st: 'RESOLVED', ago: 25 },
    { i: 24, type: 'TRAINING', severity: 'LOW', title: 'H2S awareness refresher', st: 'CLOSED', ago: 70 },
    { i: 29, type: 'WARNING', severity: 'HIGH', title: 'Cash shortage at POS (final warning)', st: 'CLOSED', ago: 90 },
  ].map((c, k) => ({ id: id('case', k + 1), employeeId: empRows[c.i].id, type: c.type, severity: c.severity, title: c.title, description: `${c.title}. Recorded by HR.`,
    date: dayAgo(c.ago), status: c.st, resolution: c.st !== 'OPEN' ? 'Discussed with employee and supervisor; actions agreed.' : null, createdBy: uid('hr'), createdAt: at(c.ago) })));
  await insert('performanceReview', [1, 3, 8, 12, 16, 19, 22, 24].map((i, k) => {
    const r = R('rev' + i);
    const s = { punctuality: r.int(3, 5), quality: r.int(3, 5), teamwork: r.int(3, 5), safety: r.int(3, 5), attendance: r.int(3, 5) };
    return { id: id('rev', k + 1), employeeId: empRows[i].id, periodLabel: `${Number(TODAY.slice(0, 4)) - (k < 4 ? 0 : 1)} H${k < 4 ? 1 : 2}`, reviewDate: dayAgo(k < 4 ? 160 : 330),
      reviewerId: uid('hr'), reviewerName: 'Grace Dela Cruz', rating: round2(Object.values(s).reduce((a, b) => a + b, 0) / 5), scores: s,
      strengths: 'Reliable, good rapport with client supervisors.', improvements: 'Documentation and timely timesheet submission.', goals: 'Complete first-aid certification.',
      clientFeedback: empRows[i].clientId ? 'Very satisfied with performance.' : null, status: r.pick(['SHARED', 'ACKNOWLEDGED', 'DRAFT']), createdAt: at(k < 4 ? 160 : 330) };
  }));
  const elogs: any[] = [];
  empRows.forEach((e, i) => {
    elogs.push({ id: id('elog', `${pad(i + 1)}_1`), employeeId: e.id, category: 'PROFILE', action: 'created', title: 'Employee record created', actorType: 'STAFF', actorId: uid('hr'), actorName: 'Grace Dela Cruz', createdAt: e.createdAt });
    if (e.clientId) elogs.push({ id: id('elog', `${pad(i + 1)}_2`), employeeId: e.id, category: 'ASSIGNMENT', action: 'assigned', title: `Assigned to ${clientRows.find((c) => c.id === e.clientId)!.companyName}`, actorType: 'STAFF', actorName: 'Omar Siddiqui', createdAt: new Date(e.createdAt.getTime() + DAY) });
    if (i % 4 === 0) elogs.push({ id: id('elog', `${pad(i + 1)}_3`), employeeId: e.id, category: 'DOCUMENT', action: 'renewed', title: 'Emirates ID renewal submitted', actorType: 'STAFF', actorName: 'Grace Dela Cruz', createdAt: at(R('el' + i).int(0, 20), 11) });
    if (e.lastWorkingDay) elogs.push({ id: id('elog', `${pad(i + 1)}_4`), employeeId: e.id, category: 'STATUS', action: 'offboarded', title: `Offboarded — ${e.exitReason?.toLowerCase()}`, details: 'Final settlement processed; visa cancellation filed.', actorType: 'STAFF', actorName: 'Grace Dela Cruz', createdAt: e.lastWorkingDay });
  });
  leaves.filter((l) => l.status !== 'PENDING').slice(0, 25).forEach((l, k) => elogs.push({ id: id('elog', `lv_${k + 1}`), employeeId: l.employeeId, category: 'LEAVE', action: l.status.toLowerCase(), title: `${l.leaveType.toLowerCase()} leave ${l.status.toLowerCase()}`, actorType: 'STAFF', actorName: 'Grace Dela Cruz', createdAt: l.approvedAt ?? l.createdAt }));
  await insert('employeeLog', elogs);

  /* ── 5. Finance (posted through the app's ledger services) ──────────── */
  console.log('Finance');
  await ensureChartOfAccounts();
  const BANKS = [
    { id: id('bank', 1), name: 'Operating Account', type: 'BANK', bankName: 'Emirates NBD', accountNumber: '1015000000101', iban: 'AE070260001015000000101', openingBalance: 450000 },
    { id: id('bank', 2), name: 'Payroll (WPS) Account', type: 'BANK', bankName: 'ADCB', accountNumber: '11223344550001', iban: 'AE460030011223344550001', openingBalance: 250000 },
    { id: id('bank', 3), name: 'Petty Cash — Sharjah Office', type: 'PETTY_CASH', bankName: null, accountNumber: null, iban: null, openingBalance: 5000 },
  ];
  await insert('bankAccount', BANKS.map((b) => ({ ...b, currency: 'AED', isActive: true, createdAt: at(365) })));
  for (const b of BANKS) await postOpening(b.id, OPTS);
  const [OPS, WPS, PETTY] = BANKS.map((b) => b.id);

  // Template / sender details from the company's default invoice template (never changed).
  const tpl = await prisma.invoiceTemplate.findFirst({ where: { isDefault: true } });
  const t: any = tpl?.data || {};
  const senderFields = Object.fromEntries(Object.entries({
    fromName: t.fromName, fromAddress: t.fromAddress, fromEmail: t.fromEmail, fromPhone: t.fromPhone, fromTaxNo: t.fromTaxNo, fromWebsite: t.fromWebsite,
    bankName: t.bankName, bankAccount: t.bankAccount, bankIBAN: t.bankIBAN, bankSwift: t.bankSwift, bankBranch: t.bankBranch,
    template: t.template, primaryColor: t.primaryColor, fontFamily: t.fontFamily, logoUrl: t.logoUrl, logoShape: t.logoShape, tableStyle: t.tableStyle,
    footerText: t.footerText, notes: t.notes, designOptions: t.designOptions,
  }).filter(([, v]) => v !== undefined && v !== null && v !== ''));

  // Invoice plan: monthly manpower invoices for outsourcing clients + recruitment/PRO/consultancy fees.
  type Plan = { key: string; ci: number; issue: string; items: { description: string; qty: number; unit: string; unitPrice: number; from?: string; to?: string }[]; docType: string; status: string; subject: string };
  const plans: Plan[] = [];
  for (let off = -11; off <= 0; off++) {
    const ms = monthStartKey(off), me = monthEndKey(off);
    const label = `${MONTHS[Number(ms.slice(5, 7)) - 1]} ${ms.slice(0, 4)}`;
    // Manpower: billed on the 1st–3rd of the following month for the previous month.
    if (off <= -1) for (const ci of outsourcingIdx) {
      const staff = assigns.filter((a) => a.clientId === cid(ci) && a.startDate.toISOString().slice(0, 10) <= me && (!a.endDate || a.endDate.toISOString().slice(0, 10) >= ms));
      if (!staff.length) continue;
      const issue = addDays(monthStartKey(off + 1), R(`mi${ci}${off}`).int(0, 3));
      if (issue > TODAY) continue;
      plans.push({ key: `m${pad(ci + 1)}_${ms.slice(0, 7)}`, ci, issue, docType: 'INVOICE', status: 'ISSUED', subject: `Manpower supply — ${label}`,
        items: staff.map((a) => ({ description: `${a.designation} — ${empById.get(a.employeeId)!.firstName} ${empById.get(a.employeeId)!.lastName}`, qty: 1, unit: 'Month', unitPrice: a.billingRate, from: ms, to: me })) });
    }
    // Recruitment fees, PRO services, consultancy.
    const r = R('fees' + off);
    const nFees = r.int(3, 6);
    for (let k = 0; k < nFees; k++) {
      const ci = r.pick(approvedIdx.filter(({ c }) => c.life !== 'LEAD')).i;
      const issue = addDays(ms, r.int(3, 26));
      if (issue > TODAY) continue;
      const kind = r.pick(['REC', 'REC', 'PRO', 'CONS']);
      const items = kind === 'REC'
        ? [{ description: `Recruitment fee — ${r.pick(['Senior Accountant', 'HSE Officer', 'Registered Nurse', 'Store Manager', 'Software Engineer', 'Sous Chef', 'Site Engineer'])} placement (8.33% of annual package)`, qty: 1, unit: 'Placement', unitPrice: r.int(9, 38) * 1000 }]
        : kind === 'PRO'
          ? [{ description: 'Employment visa processing incl. medical & Emirates ID', qty: r.int(2, 8), unit: 'Each', unitPrice: r.pick([1850, 2250, 2600]) }, { description: 'PRO & typing services', qty: 1, unit: 'Lot', unitPrice: r.int(6, 15) * 100 }]
          : [{ description: `HR advisory — policies, WPS & MOHRE compliance (${label})`, qty: r.int(12, 40), unit: 'Hour', unitPrice: 450 }];
      plans.push({ key: `f${ms.slice(0, 7)}_${k + 1}`, ci, issue, docType: 'INVOICE', status: 'ISSUED', items,
        subject: kind === 'REC' ? 'Recruitment services' : kind === 'PRO' ? 'Visa & PRO services' : 'HR consultancy' });
    }
  }
  // Drafts, a cancelled invoice, proformas and quotations.
  plans.push({ key: 'draft1', ci: 7, issue: TODAY, docType: 'INVOICE', status: 'DRAFT', subject: 'Recruitment services', items: [{ description: 'Recruitment fee — Full-Stack Developer placement', qty: 1, unit: 'Placement', unitPrice: 28500 }] });
  plans.push({ key: 'draft2', ci: 0, issue: keyAgo(1), docType: 'INVOICE', status: 'DRAFT', subject: 'Additional manpower — weekend shifts', items: [{ description: 'Weekend overtime — site team (12 staff)', qty: 96, unit: 'Hour', unitPrice: 38 }] });
  plans.push({ key: 'draft3', ci: 9, issue: keyAgo(2), docType: 'INVOICE', status: 'DRAFT', subject: 'HR consultancy', items: [{ description: 'Payroll audit & gratuity provision review', qty: 16, unit: 'Hour', unitPrice: 450 }] });
  plans.push({ key: 'cancel1', ci: 12, issue: keyAgo(75), docType: 'INVOICE', status: 'CANCELLED', subject: 'Ground staff (cancelled order)', items: [{ description: 'Ground Operations Agent — 4 staff', qty: 4, unit: 'Month', unitPrice: 7800 }] });
  plans.push({ key: 'pi1', ci: 15, issue: keyAgo(6), docType: 'PROFORMA_INVOICE', status: 'SENT', subject: 'Advance — mobilisation of 20 labourers', items: [{ description: 'Mobilisation advance (visa, medical, tickets) — 20 staff', qty: 20, unit: 'Each', unitPrice: 2400 }] });
  plans.push({ key: 'pi2', ci: 16, issue: keyAgo(20), docType: 'PROFORMA_INVOICE', status: 'SENT', subject: 'Advance — cashier recruitment', items: [{ description: 'Recruitment retainer (50%)', qty: 1, unit: 'Lot', unitPrice: 12000 }] });
  [['qt1', 15, 3, 'SENT'], ['qt2', 16, 12, 'ACCEPTED'], ['qt3', 17, 30, 'REJECTED'], ['qt4', 18, 1, 'DRAFT'], ['qt5', 19, 45, 'ACCEPTED']].forEach(([key, ci, ago, status]) =>
    plans.push({ key: key as string, ci: ci as number, issue: keyAgo(ago as number), docType: 'QUOTATION', status: status as string, subject: 'Quotation — manpower & recruitment services',
      items: [{ description: 'Manpower supply — general labour (monthly rate per head)', qty: 15, unit: 'Month', unitPrice: 2950 }, { description: 'Recruitment fee per hire', qty: 3, unit: 'Placement', unitPrice: 6500 }] }));

  // Numbers continue each prefix/year after the highest non-demo number.
  plans.sort((a, b) => (a.issue < b.issue ? -1 : a.issue > b.issue ? 1 : a.key < b.key ? -1 : 1));
  const PREFIX: Record<string, string> = { INVOICE: 'INV', PROFORMA_INVOICE: 'PI', QUOTATION: 'QT' };
  const seqBase = new Map<string, number>();
  const existingInv = await prisma.invoice.findMany({ where: { NOT: { id: { startsWith: DEMO_PREFIX } } }, select: { invoiceNo: true } });
  for (const { invoiceNo } of existingInv) {
    const m = /^([A-Z]+-\d{4})-(\d+)$/.exec(invoiceNo);
    if (m) seqBase.set(m[1], Math.max(seqBase.get(m[1]) || 0, Number(m[2])));
  }
  const seqNext = new Map<string, number>();
  const invRows: any[] = [];
  const itemRows: any[] = [];
  for (const p of plans) {
    const pre = `${PREFIX[p.docType]}-${p.issue.slice(0, 4)}`;
    const n = (seqNext.get(pre) ?? seqBase.get(pre) ?? 0) + 1;
    seqNext.set(pre, n);
    const c = clientRows[p.ci];
    const subtotal = round2(p.items.reduce((s, it) => s + it.qty * it.unitPrice, 0));
    const tax = round2(subtotal * 0.05);
    const due = p.docType === 'QUOTATION' ? null : addDays(p.issue, CLIENTS[p.ci].terms);
    const invId = id('inv', p.key);
    const issueAt = new Date(dayDate(p.issue).getTime() + 6 * 3600_000 + n * 1000);
    invRows.push({
      id: invId, invoiceNo: `${pre}-${pad(n, 4)}`, docType: p.docType, clientId: c.id, subtotal, discount: 0, tax, taxRate: 5, amount: round2(subtotal + tax), totalAmount: round2(subtotal + tax), currency: 'AED',
      status: p.status === 'ISSUED' ? (due && due < TODAY ? 'OVERDUE' : 'SENT') : p.status, issueDate: dayDate(p.issue), dueDate: due ? dayDate(due) : null,
      validUntil: p.docType === 'QUOTATION' ? dayDate(addDays(p.issue, 30)) : null, billingName: c.companyName, billingAddress: c.address, billingEmail: `accounts.${handle(c.companyName)}@example.com`,
      billingPhone: c.phone, billingTaxNo: c.trn, paymentTerms: `Net ${CLIENTS[p.ci].terms}`, subject: p.subject, taxLabel: 'VAT', paymentMethod: 'BANK_TRANSFER',
      ...senderFields, createdAt: issueAt, updatedAt: issueAt,
    });
    p.items.forEach((it, k) => itemRows.push({ id: id('invi', `${p.key}_${k + 1}`), invoiceId: invId, description: it.description, qty: it.qty, unit: it.unit, unitPrice: it.unitPrice,
      total: round2(it.qty * it.unitPrice), fromDate: it.from ? dayDate(it.from) : null, toDate: it.to ? dayDate(it.to) : null, sortOrder: k, createdAt: issueAt }));
  }
  await insert('invoice', invRows);
  await insert('invoiceItem', itemRows, 1000);

  // Post issued invoices, then credit notes and receipts through the receivables service.
  const issued = invRows.filter((i) => i.docType === 'INVOICE' && !['DRAFT', 'CANCELLED'].includes(i.status));
  let posted = 0;
  for (const inv of issued) { await postInvoice(inv.id, OPTS); posted++; }
  log(`invoices posted: ${posted}`);
  const existingPay = new Set((await prisma.invoicePayment.findMany({ where: { invoiceId: { startsWith: DEMO_PREFIX } }, select: { invoiceId: true } })).map((p) => p.invoiceId));
  const existingCn = new Set((await prisma.creditNote.findMany({ where: { clientId: { startsWith: DEMO_PREFIX } }, select: { invoiceId: true } })).map((c) => c.invoiceId));
  const cnTargets = new Set(issued.filter((_, k) => k % 17 === 5).map((i) => i.id));
  let pays = 0, cns = 0;
  // The receivables services run in interactive transactions; on a heavily loaded database
  // Prisma occasionally reports P2028 (transaction closed). Retry only when nothing was written.
  const paymentsOf = (invoiceId: string) => prisma.invoicePayment.count({ where: { invoiceId } });
  const pay = async (invoiceId: string, input: any) => {
    for (let attempt = 1; ; attempt++) {
      const before = await paymentsOf(invoiceId);
      try { return await recordPayment(invoiceId, input, uid('accountant'), { emit: false }); }
      catch (e: any) {
        if (e?.code !== 'P2028' || attempt >= 4 || (await paymentsOf(invoiceId)) !== before) { console.error(`  payment on ${invoiceId} failed:`, e?.message?.split('\n').pop()); return null; }
        await new Promise((res) => setTimeout(res, 500 * attempt));
      }
    }
  };
  for (const inv of issued) {
    const r = R('pmt' + inv.id);
    const age = -daysFromToday(inv.issueDate.toISOString().slice(0, 10));
    let balance = inv.totalAmount;
    if (cnTargets.has(inv.id) && !existingCn.has(inv.id)) {
      const sub = round2(inv.subtotal * r.pick([0.05, 0.1, 0.15]));
      const cnDate = dayDate(addDays(inv.issueDate.toISOString().slice(0, 10), r.int(3, Math.max(4, Math.min(20, age)))));
      if (cnDate <= NOW) {
        try { await createCreditNote({ invoiceId: inv.id, date: cnDate, subtotal: sub, reason: r.pick(['Rate correction as per revised contract', 'Absence days deducted — staff on unpaid leave', 'Goodwill discount — delayed mobilisation']) }, uid('accountant')); } catch (e: any) { console.error(`  credit note on ${inv.id} failed:`, e?.message); }
        balance = round2(balance - sub * 1.05);
        cns++;
      }
    }
    if (existingPay.has(inv.id)) continue;
    const fresh = await prisma.invoice.findUnique({ where: { id: inv.id }, select: { totalAmount: true, amountPaid: true, amountCredited: true } });
    balance = round2(fresh!.totalAmount - fresh!.amountPaid - fresh!.amountCredited);
    if (balance <= 0.005) continue;
    // Older invoices are mostly collected; recent ones mostly open.
    const pFull = age > 90 ? 0.86 : age > 45 ? 0.62 : age > 20 ? 0.35 : 0.12;
    const pPart = age > 90 ? 0.08 : age > 45 ? 0.18 : 0.15;
    const roll = r.f();
    if (roll >= pFull + pPart) continue;
    const full = roll < pFull;
    const payDays = Math.min(age, r.int(7, Math.max(8, CLIENTS[Number(inv.clientId.slice(-3)) - 1].terms + 25)));
    const payDate = dayDate(addDays(inv.issueDate.toISOString().slice(0, 10), payDays));
    if (payDate > NOW) continue;
    const bank = r.chance(0.85) ? OPS : WPS;
    const method = r.pick(['BANK_TRANSFER', 'BANK_TRANSFER', 'BANK_TRANSFER', 'CHEQUE', 'ONLINE']);
    if (full) {
      // Sometimes in two instalments.
      if (balance > 20000 && r.chance(0.3)) {
        const first = round2(balance * 0.5);
        const d1 = dayDate(addDays(inv.issueDate.toISOString().slice(0, 10), Math.max(1, Math.floor(payDays / 2))));
        await pay(inv.id, { date: d1, amount: first, method, bankAccountId: bank, reference: `TT${r.int(100000, 999999)}`, notes: 'Instalment 1' });
        await pay(inv.id, { date: payDate, amount: round2(balance - first), method, bankAccountId: bank, reference: `TT${r.int(100000, 999999)}`, notes: 'Final instalment' });
        pays += 2;
      } else {
        await pay(inv.id, { date: payDate, amount: balance, method, bankAccountId: method === 'CASH' ? null : bank, reference: method === 'CHEQUE' ? `CHQ ${r.int(100000, 999999)}` : `TT${r.int(100000, 999999)}` });
        pays++;
      }
    } else {
      await pay(inv.id, { date: payDate, amount: round2(balance * r.pick([0.3, 0.4, 0.5, 0.6])), method, bankAccountId: bank, reference: `TT${r.int(100000, 999999)}`, notes: 'Part payment' });
      pays++;
    }
  }
  // Statuses derived from payments (PAID / PARTIALLY_PAID / SENT / OVERDUE).
  for (const inv of issued) await refreshInvoice(inv.id, OPTS);
  await prisma.invoice.updateMany({ where: { id: { startsWith: DEMO_PREFIX }, docType: 'INVOICE', status: 'SENT', dueDate: { lt: dayDate(TODAY) } }, data: { status: 'OVERDUE' } });
  log(`receipts recorded: ${pays}, credit notes: ${cns}`);
  bump('invoicePayment(new)', pays);
  bump('creditNote(new)', cns);

  // Recurring invoices (next run next month; auto-email off).
  const lastManpower = (ci: number) => invRows.filter((i) => i.clientId === cid(ci) && i.subject?.startsWith('Manpower')).at(-1)?.id ?? null;
  await insert('recurringInvoice', [
    { id: id('rec', 1), name: 'Monthly manpower — Gulf Horizon', clientId: cid(0), sourceInvoiceId: lastManpower(0), frequency: 'MONTHLY', intervalCount: 1, nextRunDate: dayDate(monthStartKey(1)), dueDays: 30, autoIssue: true, autoEmail: false, isActive: true, lastRunAt: dayDate(monthStartKey(0)), runCount: 9, createdBy: uid('accountant'), createdAt: at(280) },
    { id: id('rec', 2), name: 'Monthly manpower — Al Noor FM', clientId: cid(1), sourceInvoiceId: lastManpower(1), frequency: 'MONTHLY', intervalCount: 1, nextRunDate: dayDate(addDays(monthStartKey(1), 1)), dueDays: 45, autoIssue: false, autoEmail: false, isActive: true, lastRunAt: dayDate(monthStartKey(0)), runCount: 6, createdBy: uid('accountant'), createdAt: at(200) },
    { id: id('rec', 3), name: 'Quarterly HR retainer — Crescent Finance', clientId: cid(9), sourceInvoiceId: null, frequency: 'QUARTERLY', intervalCount: 1, nextRunDate: dayDate(monthStartKey(2)), dueDays: 15, autoIssue: true, autoEmail: false, isActive: false, runCount: 2, createdBy: uid('accountant'), createdAt: at(250) },
  ]);

  // Expenses (paid history, approved-unpaid, pending approval, draft, rejected).
  type ExpPlan = { key: string; cat: string; vendor: string; desc: string; amount: number; date: string; vat: boolean };
  const ep: ExpPlan[] = [];
  for (let off = -11; off <= 0; off++) {
    const ms = monthStartKey(off);
    const label = `${MONTHS[Number(ms.slice(5, 7)) - 1]} ${ms.slice(0, 4)}`;
    const r = R('exp' + off);
    const add = (k: string, cat: string, vendor: string, desc: string, amount: number, day: number, vat = true) => {
      const date = addDays(ms, day);
      if (date <= TODAY) ep.push({ key: `${ms.slice(0, 7)}_${k}`, cat, vendor, desc, amount, date, vat });
    };
    add('rent', 'RENT', 'Sharjah Media City (Shams)', `Office rent — ${label}`, 12500, 0, false);
    add('dewa', 'UTILITIES', 'SEWA', `Electricity & water — ${label}`, r.int(1400, 2600), 8);
    add('tel', 'UTILITIES', 'Etisalat by e&', `Internet & landlines — ${label}`, 949, 5);
    add('m365', 'IT_SOFTWARE', 'Microsoft (CSP reseller)', `Microsoft 365 Business — ${label}`, 1260, 2);
    add('ats', 'IT_SOFTWARE', 'Zoho Corporation', `Job board & ATS subscriptions — ${label}`, r.int(900, 1800), 3);
    add('mkt', 'MARKETING', r.pick(['LinkedIn Ireland', 'Google Gulf', 'Bayt.com', 'Naukrigulf']), `Job postings & ads — ${label}`, r.int(2500, 8500), 10);
    if (r.chance(0.6)) add('trv', 'TRAVEL', r.pick(['Careem', 'RTA Nol top-up', 'Emirates (air tickets)', 'ENOC fuel card']), 'Client visits & candidate travel', r.int(600, 6500), 14);
    add('pro', 'PROFESSIONAL_FEES', r.pick(['Tasheel Centre', 'Amer Centre', 'ICP e-channels']), 'Visa, Emirates ID & MOHRE fees', r.int(3000, 14000), 12, false);
    if (r.chance(0.5)) add('ofs', 'OFFICE_SUPPLIES', r.pick(['Jumbo Electronics', 'Office Depot UAE', 'Lulu Hypermarket']), 'Stationery, toner & pantry supplies', r.int(300, 1800), 16);
    if (r.chance(0.3)) add('mnt', 'MAINTENANCE', 'Al Fajer AC Services', 'AC servicing — office & accommodation', r.int(450, 2200), 18);
    if (Number(ms.slice(5, 7)) % 3 === 1) add('ins', 'INSURANCE', 'Daman (Abu Dhabi National Insurance)', 'Staff medical insurance — quarterly premium', r.int(18000, 26000), 4, false);
    add('bnk', 'BANK_CHARGES', 'Emirates NBD', 'WPS & transfer charges', r.int(120, 420), 27, false);
  }
  ep.push({ key: 'audit', cat: 'PROFESSIONAL_FEES', vendor: 'Rashid & Partners Chartered Accountants', desc: 'Statutory audit FY — final fee', amount: 18500, date: keyAgo(40), vat: true });
  ep.push({ key: 'laptops', cat: 'IT_SOFTWARE', vendor: 'Sharaf DG', desc: '3 × laptops for recruitment team', amount: 11700, date: keyAgo(3), vat: true });
  ep.push({ key: 'expo', cat: 'MARKETING', vendor: 'Dubai World Trade Centre', desc: 'Careers UAE exhibition stand', amount: 24000, date: keyAgo(1), vat: true });
  ep.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.key < b.key ? -1 : 1));
  const expBase = new Map<string, number>();
  for (const { expenseNo } of await prisma.expense.findMany({ where: { NOT: { id: { startsWith: DEMO_PREFIX } } }, select: { expenseNo: true } })) {
    const m = /^EXP-(\d{4})-(\d+)$/.exec(expenseNo);
    if (m) expBase.set(m[1], Math.max(expBase.get(m[1]) || 0, Number(m[2])));
  }
  const expNext = new Map<string, number>();
  const expRows = ep.map((e, k) => {
    const r = R('expst' + e.key);
    const yr = e.date.slice(0, 4);
    const n = (expNext.get(yr) ?? expBase.get(yr) ?? 0) + 1;
    expNext.set(yr, n);
    const age = -daysFromToday(e.date);
    const status = e.key === 'expo' ? 'PENDING_APPROVAL' : e.key === 'laptops' ? 'DRAFT' : age > 25 ? (r.chance(0.04) ? 'REJECTED' : 'PAID') : age > 8 ? r.pick(['PAID', 'APPROVED', 'APPROVED']) : r.pick(['PENDING_APPROVAL', 'APPROVED', 'DRAFT']);
    const tax = e.vat ? round2(e.amount * 0.05) : 0;
    const paid = status === 'PAID' ? addDays(e.date, Math.min(age, r.int(0, 10))) : null;
    const acct = e.cat === 'OFFICE_SUPPLIES' || e.cat === 'TRAVEL' && e.amount < 1500 ? PETTY : e.cat === 'PROFESSIONAL_FEES' || e.cat === 'INSURANCE' ? WPS : OPS;
    return {
      id: id('exp', e.key), expenseNo: `EXP-${yr}-${pad(n, 4)}`, category: e.cat, vendor: e.vendor, description: e.desc, amount: e.amount, taxAmount: tax, totalAmount: round2(e.amount + tax),
      currency: 'AED', date: dayDate(e.date), dueDate: dayDate(addDays(e.date, 15)), paidDate: paid ? dayDate(paid) : null, status,
      paymentMethod: status === 'PAID' ? (acct === PETTY ? 'CASH' : r.pick(['BANK_TRANSFER', 'CARD', 'CHEQUE'])) : null, paymentRef: status === 'PAID' ? `PV-${r.int(10000, 99999)}` : null,
      isRecurring: ['RENT', 'UTILITIES', 'IT_SOFTWARE'].includes(e.cat), recurrenceInterval: ['RENT', 'UTILITIES', 'IT_SOFTWARE'].includes(e.cat) ? 'MONTHLY' : null,
      receiptPath: r.chance(0.5) ? 'demo/receipts/receipt-placeholder.pdf' : null, notes: status === 'REJECTED' ? 'Rejected — duplicate claim.' : null,
      accountId: status === 'PAID' ? acct : null, approvedByUserId: ['APPROVED', 'PAID'].includes(status) ? r.pick([admin.id, uid('accountant')]) : null,
      createdBy: uid('accountant'), createdAt: new Date(dayDate(e.date).getTime() + 7 * 3600_000 + k * 1000),
    };
  });
  await insert('expense', expRows);
  const expTx = expRows.filter((e) => e.status === 'PAID').map((e) => ({
    id: id('atx', `exp_${e.id.slice(9)}`), accountId: e.accountId, type: 'EXPENSE_PAYMENT', amount: -e.totalAmount, description: `Payment for ${e.expenseNo} — ${e.description}`,
    relatedExpenseId: e.id, date: e.paidDate, createdBy: uid('accountant'), createdAt: e.paidDate,
  }));
  await insert('accountTransaction', expTx);
  for (const e of expRows) {
    if (['APPROVED', 'PAID'].includes(e.status)) await postExpense(e.id, OPTS);
    if (e.status === 'PAID') await postExpensePayment(e.id, OPTS);
  }
  log(`expenses posted: ${expRows.filter((e) => ['APPROVED', 'PAID'].includes(e.status)).length}`);

  // Payroll postings + WPS payments.
  const payTx = payrollRows.filter((p) => p.status === 'PAID').map((p) => ({
    id: id('atx', `pay_${p.id.slice(9)}`), accountId: WPS, type: 'PAYROLL_PAYMENT', amount: -p.netSalary, description: `Payroll ${p.month}/${p.year} (WPS)`,
    relatedPayrollId: p.id, date: p.paymentDate, createdBy: uid('accountant'), createdAt: p.paymentDate,
  }));
  await insert('accountTransaction', payTx);
  for (const p of payrollRows) {
    if (['APPROVED', 'PAID'].includes(p.status)) await postPayroll(p.id, OPTS);
    if (p.status === 'PAID') await postPayrollPayment(p.id, OPTS);
  }
  log(`payroll posted: ${payrollRows.filter((p) => ['APPROVED', 'PAID'].includes(p.status)).length}`);

  // Manual bank transactions: capital injection, monthly WPS funding transfers, petty cash top-ups, bank charges.
  const bankTx: any[] = [];
  bankTx.push({ id: id('atx', 'cap_1'), accountId: OPS, type: 'DEPOSIT', amount: 300000, description: 'Partner capital contribution', date: dayAgo(300), counter: 'OWNER_CAPITAL' });
  for (let off = -11; off <= 0; off++) {
    const d = addDays(monthStartKey(off), 25);
    if (d > TODAY) continue;
    const yymm = d.slice(0, 7).replace('-', '');
    const amt = off >= -6 ? 150000 : 40000;
    bankTx.push({ id: id('atx', `wpsout_${yymm}`), accountId: OPS, type: 'TRANSFER_OUT', amount: -amt, description: `Fund WPS account ${d.slice(0, 7)}`, date: dayDate(d), pair: id('atx', `wpsin_${yymm}`) });
    bankTx.push({ id: id('atx', `wpsin_${yymm}`), accountId: WPS, type: 'TRANSFER_IN', amount: amt, description: `Fund WPS account ${d.slice(0, 7)}`, date: dayDate(d) });
    const p = addDays(monthStartKey(off), 1);
    if (p <= TODAY) {
      bankTx.push({ id: id('atx', `ptyout_${yymm}`), accountId: OPS, type: 'TRANSFER_OUT', amount: -2500, description: `Petty cash top-up ${p.slice(0, 7)}`, date: dayDate(p), pair: id('atx', `ptyin_${yymm}`) });
      bankTx.push({ id: id('atx', `ptyin_${yymm}`), accountId: PETTY, type: 'TRANSFER_IN', amount: 2500, description: `Petty cash top-up ${p.slice(0, 7)}`, date: dayDate(p) });
    }
    const ch = addDays(monthStartKey(off), 28);
    if (ch <= TODAY) bankTx.push({ id: id('atx', `chg_${yymm}`), accountId: OPS, type: 'WITHDRAWAL', amount: -52.5, description: 'Monthly account maintenance fee', date: dayDate(ch), counter: 'BANK_CHARGES' });
  }
  await insert('accountTransaction', bankTx.map(({ counter, pair, ...t }) => ({ ...t, createdBy: uid('accountant'), createdAt: t.date })));
  for (const t of bankTx) {
    if (t.type === 'TRANSFER_IN') continue;
    const counterAccountId = t.counter === 'BANK_CHARGES' ? await expenseAccount('BANK_CHARGES') : t.counter ? await sysAccount(t.counter) : undefined;
    await postBankTxn(t.id, { ...OPTS, counterAccountId, pairId: t.pair });
  }

  // Manual journals: audit accrual (later reversed), office equipment, prepaid insurance.
  const manual = [
    { ref: 'DEMO-JV-ACCRUAL', date: dayAgo(100), memo: 'Accrue statutory audit fee (year-end estimate)', lines: [{ accountId: await expenseAccount('PROFESSIONAL_FEES'), debit: 15000 }, { accountId: await sysAccount('ACCRUED'), credit: 15000 }], reverseOn: dayAgo(40) },
    { ref: 'DEMO-JV-FA', date: dayAgo(150), memo: 'Office furniture & partitions capitalised (supplier on credit)', lines: [{ accountId: await sysAccount('FIXED_ASSETS'), debit: 38000 }, { accountId: await sysAccount('AP'), credit: 38000 }] },
    { ref: 'DEMO-JV-PREPAID', date: dayAgo(60), memo: 'Prepaid trade licence renewal — 12 months', lines: [{ accountId: await sysAccount('PREPAYMENTS'), debit: 9600 }, { accountId: await sysAccount('AP'), credit: 9600 }] },
  ];
  for (const m of manual) {
    let entry = await prisma.journalEntry.findFirst({ where: { reference: m.ref, sourceType: 'MANUAL' } });
    if (!entry) { entry = await postManualEntry({ date: m.date, memo: m.memo, reference: m.ref, lines: m.lines }, uid('accountant')); bump('journalEntry(manual)'); }
    if (m.reverseOn && !(await prisma.journalEntry.count({ where: { sourceType: 'REVERSAL', sourceId: entry.id } }))) {
      await reverseEntry(entry.id, m.reverseOn, uid('accountant'));
      bump('journalEntry(reversal)');
    }
  }

  // Budgets for the current year.
  const yearNow = Number(TODAY.slice(0, 4));
  const BUD: [string, number][] = [['RENT', 12500], ['UTILITIES', 3200], ['IT_SOFTWARE', 3000], ['MARKETING', 6000], ['TRAVEL', 3000], ['PROFESSIONAL_FEES', 9000], ['OFFICE_SUPPLIES', 1200], ['BANK_CHARGES', 400], ['MAINTENANCE', 1000]];
  const budgets: any[] = [];
  BUD.forEach(([cat, amt]) => { for (let m = 1; m <= 12; m++) budgets.push({ id: id('bud', `${cat.toLowerCase()}_${yearNow}${pad(m)}`), category: cat, period: 'MONTHLY', year: yearNow, month: m, amount: amt, currency: 'AED', createdBy: uid('accountant'), createdAt: dayDate(`${yearNow}-01-02`) }); });
  [1, 2, 3, 4].forEach((q) => budgets.push({ id: id('bud', `insurance_${yearNow}q${q}`), category: 'INSURANCE', period: 'QUARTERLY', year: yearNow, quarter: q, amount: 24000, currency: 'AED', createdBy: uid('accountant'), createdAt: dayDate(`${yearNow}-01-02`) }));
  budgets.push({ id: id('bud', `marketing_${yearNow + 1}`), category: 'MARKETING', period: 'YEARLY', year: yearNow + 1, amount: 90000, currency: 'AED', notes: 'Draft budget for next year', createdBy: uid('accountant'), createdAt: at(5) });
  await insert('budget', budgets);

  /* ── 6. Emails ──────────────────────────────────────────────────────── */
  console.log('Emails');
  const wrap = (title: string, body: string) => `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto"><h2 style="color:#102638">${title}</h2>${body}<p style="color:#64748b;font-size:12px">Al Khadim LLC · Sharjah Media City, UAE · <a href="{{unsubscribeUrl}}">Unsubscribe</a></p></div>`;
  const TPL = [
    { id: id('etpl', 1), slug: 'demo-campaign-monthly-newsletter', name: 'Monthly client newsletter', recipientType: 'CLIENTS', subject: '{{companyName}}: UAE hiring trends this month', html: wrap('UAE hiring trends', '<p>Dear {{name}},</p><p>Salary benchmarks, visa updates and our latest available talent.</p>') },
    { id: id('etpl', 2), slug: 'demo-campaign-job-alert', name: 'Job alert for candidates', recipientType: 'CANDIDATES', subject: 'New openings that match your profile', html: wrap('New jobs for you', '<p>Hi {{firstName}},</p><p>We have new openings in Dubai, Abu Dhabi and Sharjah. Reply to this email to apply.</p>') },
    { id: id('etpl', 3), slug: 'demo-campaign-client-update', name: 'Quarterly client update', recipientType: 'CLIENTS', subject: 'Your quarterly manpower report', html: wrap('Quarterly update', '<p>Dear {{name}},</p><p>Attendance, replacements and compliance summary for your outsourced team.</p>') },
  ];
  await insert('emailTemplate', TPL.map((x) => ({ ...x, category: 'CAMPAIGN', module: 'marketing', isActive: true, createdBy: uid('admin'), createdAt: at(250) })));
  const medCands = candRows.filter((c) => c.industryId === indByKey.get('MEDICAL')?.id || c.industryId === indByKey.get('HOSPITALITY')?.id);
  await insert('emailGroup', [
    { id: id('egrp', 1), name: 'Healthcare & hospitality candidates', description: 'Nurses, front office and F&B candidates in the UAE.', createdBy: uid('custom'), createdAt: at(220) },
    { id: id('egrp', 2), name: 'Key accounts — HR decision makers', description: 'Primary HR contacts of outsourcing clients.', createdBy: uid('manager'), createdAt: at(260) },
    { id: id('egrp', 3), name: 'New candidates (dynamic)', description: 'Candidates with status NEW — resolved at send time.', isDynamic: true, recipientType: 'CANDIDATES', filters: { status: ['NEW'] }, createdBy: uid('custom'), createdAt: at(90) },
    { id: id('egrp', 4), name: 'Approved companies (dynamic)', description: 'All approved client companies.', isDynamic: true, recipientType: 'CLIENTS', filters: { status: ['APPROVED'] }, createdBy: uid('manager'), createdAt: at(90) },
  ]);
  const members = [
    ...medCands.map((c, k) => ({ id: id('egm', `1_${k + 1}`), groupId: id('egrp', 1), recipientType: 'CANDIDATES', recipientId: c.id, name: `${c.firstName} ${c.lastName}`, email: c.email, addedAt: at(200) })),
    ...clientRows.filter((_, i) => i < 15).map((c, k) => ({ id: id('egm', `2_${k + 1}`), groupId: id('egrp', 2), recipientType: 'CLIENTS', recipientId: c.id, name: c.contactPerson, email: c.email, addedAt: at(250) })),
  ];
  await insert('emailGroupMember', members);
  const CAMP = [
    { k: 1, name: 'November newsletter — UAE hiring trends', tpl: 0, grp: 2, status: 'SENT', ago: 25, list: members.filter((m) => m.groupId === id('egrp', 2)) },
    { k: 2, name: 'Job alert: nurses & front office (DHA)', tpl: 1, grp: 1, status: 'SENT', ago: 58, list: members.filter((m) => m.groupId === id('egrp', 1)) },
    { k: 3, name: 'Q3 client update', tpl: 2, grp: null, status: 'SENT', ago: 96, list: clientRows.slice(0, 10).map((c) => ({ recipientId: c.id, name: c.contactPerson, email: c.email })) },
    { k: 4, name: 'Year-end greetings & 2027 rate card', tpl: 0, grp: null, status: 'SCHEDULED', ago: -40, list: clientRows.slice(0, 12).map((c) => ({ recipientId: c.id, name: c.contactPerson, email: c.email })) },
    { k: 5, name: 'Ramadan working hours notice', tpl: 2, grp: null, status: 'DRAFT', ago: 0, list: [] },
    { k: 6, name: 'Webinar invite: WPS & gratuity changes', tpl: 0, grp: 4, status: 'DRAFT', ago: 0, list: [] },
    { k: 7, name: 'Summer job fair invitation', tpl: 1, grp: 3, status: 'CANCELLED', ago: 150, list: [] },
  ];
  const sched: any[] = [];
  const camps = CAMP.map((c) => {
    const tp = TPL[c.tpl];
    const custom = c.grp == null && c.list.length ? c.list.map((x) => ({ name: x.name, email: x.email })) : null;
    let sent = 0, failed = 0;
    c.list.forEach((m, n) => {
      const r = R(`cm${c.k}_${n}`);
      const ok = c.status === 'SCHEDULED' ? null : r.chance(0.95);
      if (ok === true) sent++; else if (ok === false) failed++;
      const opened = ok && r.chance(0.48);
      const clicked = opened && r.chance(0.35);
      const when = c.status === 'SCHEDULED' ? new Date(NOW.getTime() + 40 * DAY) : at(c.ago, 10, n % 50);
      sched.push({
        id: id('sem', `c${c.k}_${n + 1}`), module: 'marketing', to: m.email, subject: tp.subject.replace('{{companyName}}', 'Al Khadim'), html: tp.html, sendAt: when,
        status: c.status === 'SCHEDULED' ? 'PENDING' : ok ? 'SENT' : 'FAILED', attempts: c.status === 'SCHEDULED' ? 0 : ok ? 1 : 3, error: ok === false ? '550 5.1.1 Recipient address rejected: user unknown' : null,
        sentAt: ok ? when : null, createdBy: uid('custom'), campaignId: id('ecmp', c.k), recipientId: m.recipientId, recipientName: m.name, kind: 'marketing',
        trackingToken: `${DEMO_PREFIX}tk_${c.k}_${n + 1}_${hash(m.email).toString(36)}`, openCount: opened ? r.int(1, 4) : 0, openedAt: opened ? new Date(when.getTime() + r.int(1, 48) * 3600_000) : null,
        clickCount: clicked ? r.int(1, 2) : 0, clickedAt: clicked ? new Date(when.getTime() + r.int(2, 60) * 3600_000) : null, createdAt: c.status === 'SCHEDULED' ? at(2) : when,
      });
    });
    return {
      id: id('ecmp', c.k), name: c.name, templateId: tp.id, subject: tp.subject, html: tp.html, module: 'marketing',
      targetMode: c.grp ? 'GROUP' : c.list.length ? 'CUSTOM' : 'FILTER', recipientType: tp.recipientType, filters: c.grp || c.list.length ? undefined : { status: ['APPROVED'] },
      groupId: c.grp ? id('egrp', c.grp) : null, customRecipients: custom ?? undefined, status: c.status,
      scheduledAt: c.status === 'SCHEDULED' ? new Date(NOW.getTime() + 40 * DAY) : c.status === 'SENT' ? at(c.ago, 10) : null, sentAt: c.status === 'SENT' ? at(c.ago, 11) : null,
      totalRecipients: c.list.length, sentCount: sent, failedCount: failed, createdBy: uid('custom'), createdAt: at(Math.max(0, c.ago) + 3),
    };
  });
  await insert('emailCampaign', camps);
  // Transactional send history (interview invites, invoices, payslips, OTPs).
  const TX_KINDS = [
    ['recruitment', 'Interview invitation — {job}', 'cand'], ['finance', 'Invoice {inv} from Al Khadim LLC', 'client'], ['finance', 'Payment received — thank you', 'client'],
    ['hr', 'Your payslip for {month} is ready', 'emp'], ['system', 'Your verification code', 'cand'], ['recruitment', 'Your profile was shared with a client', 'cand'],
  ] as const;
  for (let n = 0; n < 140; n++) {
    const r = R('txm' + n);
    const [mod, subj, who] = r.pick(TX_KINDS);
    const target = who === 'cand' ? r.pick(candRows) : who === 'emp' ? r.pick(empRows) : r.pick(clientRows);
    const email = (target as any).email;
    const name = who === 'client' ? (target as any).contactPerson : `${(target as any).firstName} ${(target as any).lastName}`;
    const when = at(r.int(0, 120), r.int(8, 20), r.int(0, 59));
    const ok = r.chance(0.96);
    const opened = ok && r.chance(0.6);
    sched.push({
      id: id('sem', `t_${n + 1}`), module: mod, to: email, subject: subj.replace('{job}', r.pick(JOBS).t).replace('{inv}', r.pick(invRows).invoiceNo).replace('{month}', MONTHS[(Number(TODAY.slice(5, 7)) + 10) % 12]),
      html: '<p>Demo transactional email (seed-demo).</p>', sendAt: when, status: ok ? 'SENT' : 'FAILED', attempts: ok ? 1 : 3, error: ok ? null : 'Connection timeout to mail server', sentAt: ok ? when : null,
      recipientId: (target as any).id, recipientName: name, kind: 'transactional', trackingToken: `${DEMO_PREFIX}tk_t_${n + 1}`,
      openCount: opened ? 1 : 0, openedAt: opened ? new Date(when.getTime() + 3600_000) : null, createdAt: when,
    });
  }
  await insert('scheduledEmail', sched);
  await insert('emailSuppression', [
    ['bounced.candidate@example.com', 'BOUNCED', 'all'], ['no.more.alerts@example.org', 'UNSUBSCRIBED', 'marketing'], ['complaint.user@example.net', 'COMPLAINED', 'all'],
    ['old.contact.zenith@example.com', 'MANUAL', 'all'], ['jobseeker.optout@example.com', 'UNSUBSCRIBED', 'marketing'], ['mailbox.full@example.org', 'BOUNCED', 'marketing'],
  ].map(([email, reason, scope], k) => ({ id: id('sup', k + 1), email, reason, scope, source: reason === 'UNSUBSCRIBED' ? 'unsubscribe link' : reason === 'BOUNCED' ? 'smtp' : 'admin', createdAt: at(10 + k * 20) })));
  await insert('emailAutomation', [
    { id: id('eauto', 1), name: 'Demo — welcome new candidates', description: 'Demo automation (inactive).', trigger: 'CANDIDATE_REGISTERED', isActive: false, templateId: TPL[1].id, audience: 'SUBJECT', module: 'recruitment', sentCount: 42, lastFiredAt: at(30), createdBy: uid('admin'), createdAt: at(240) },
    { id: id('eauto', 2), name: 'Demo — notify managers when a deal is won', description: 'Demo automation (inactive).', trigger: 'DEAL_WON', isActive: false, audience: 'STAFF', staffRoles: ['MANAGER', 'ADMIN'], subject: 'Deal won: {{dealTitle}}', html: '<p>Great news — {{dealTitle}} was won.</p>', module: 'system', sentCount: 9, lastFiredAt: at(12), createdBy: uid('admin'), createdAt: at(240) },
    { id: id('eauto', 3), name: 'Demo — interview reminder 24h', description: 'Demo automation (inactive).', trigger: 'INTERVIEW_REMINDER', isActive: false, delayMinutes: 0, audience: 'SUBJECT', subject: 'Reminder: your interview tomorrow', html: '<p>See you tomorrow!</p>', module: 'recruitment', sentCount: 57, lastFiredAt: at(2), createdBy: uid('admin'), createdAt: at(240) },
  ]);
  await insert('emailAutomationRun', candRows.slice(0, 20).map((c, k) => ({ id: id('erun', k + 1), automationId: id('eauto', k % 2 ? 3 : 1), subjectType: 'CANDIDATE', subjectId: c.id, dedupeKey: '', recipient: c.email, createdAt: new Date(c.createdAt.getTime() + 600_000) })));

  /* ── 7. Website analytics (raw events + daily roll-ups) ─────────────── */
  console.log('Analytics');
  const already = await prisma.analyticsEvent.count({ where: { id: { startsWith: DEMO_PREFIX } } });
  if (!already) {
    const PAGES = [['/', 'Al Khadim LLC — HR & Recruitment Consultancy in the UAE', 30], ['/careers', 'Careers', 18], ['/services', 'Services', 9], ['/services/recruitment', 'Recruitment', 6], ['/services/outsourcing', 'Manpower Outsourcing', 6],
      ['/services/visa-pro-services', 'Visa & PRO Services', 4], ['/services/executive-search', 'Executive Search', 2], ['/services/payroll-compliance', 'Payroll & Compliance', 2], ['/about', 'About us', 5], ['/contact', 'Contact', 4],
      ['/enquiry', 'Enquiry', 4], ['/candidates', 'Candidates', 4], ['/register', 'Register', 3], ...jobRows.filter((j) => j.status === 'OPEN').slice(0, 6).map((j) => [`/careers/${j.id}`, j.title, 1])] as [string, string, number][];
    const totalW = PAGES.reduce((s, p) => s + p[2], 0);
    const pickPage = (f: number) => { let x = f * totalW; for (const p of PAGES) { x -= p[2]; if (x <= 0) return p; } return PAGES[0]; };
    const REF = [[null, 40], ['www.google.com', 30], ['www.linkedin.com', 9], ['www.bing.com', 3], ['www.facebook.com', 4], ['l.instagram.com', 3], ['www.bayt.com', 4], ['chatgpt.com', 2], ['duckduckgo.com', 1]] as [string | null, number][];
    const COUNTRIES = [['AE', 52], ['IN', 15], ['PK', 6], ['PH', 6], ['SA', 4], ['EG', 3], ['GB', 3], ['NP', 2], ['US', 2], ['KE', 1], [null, 2]] as [string | null, number][];
    const wpick = <T>(arr: [T, number][], f: number): T => { const tw = arr.reduce((s, a) => s + a[1], 0); let x = f * tw; for (const a of arr) { x -= a[1]; if (x <= 0) return a[0]; } return arr[0][0]; };
    const events: any[] = [];
    let n = 0;
    for (let d = 364; d >= 0; d--) {
      const key = keyAgo(d);
      const r = R('an' + key);
      const wd = dayDate(key).getUTCDay();
      const trend = 55 + (364 - d) * 0.12;                 // growth over the year
      const weekend = wd === 0 || wd === 6 ? 0.65 : 1;
      const campaign = (d > 25 && d < 32) || (d > 58 && d < 63) ? 1.6 : 1;   // email campaign bumps
      let sessions = Math.round(trend * weekend * campaign * (0.85 + r.f() * 0.3));
      if (d === 0) sessions = Math.round(sessions * Math.min(1, ((NOW.getTime() + 4 * 3600_000) % DAY) / DAY));
      for (let s = 0; s < sessions; s++) {
        const sr = R(`as${key}_${s}`);
        const visitor = `${DEMO_PREFIX}v_${key}_${sr.int(0, Math.max(1, Math.round(sessions * 0.85)))}`;
        const session = `${DEMO_PREFIX}s_${key}_${s}`;
        const mobile = sr.f();
        const device = mobile < 0.58 ? 'mobile' : mobile < 0.62 ? 'tablet' : 'desktop';
        const browser = device === 'desktop' ? sr.pick(['Chrome', 'Chrome', 'Edge', 'Safari', 'Firefox']) : sr.pick(['Chrome', 'Safari', 'Safari', 'Samsung Internet']);
        const os = device === 'desktop' ? sr.pick(['Windows', 'Windows', 'macOS']) : browser === 'Safari' ? 'iOS' : 'Android';
        const ref = wpick(REF, sr.f());
        const utm = (d > 25 && d < 32 && sr.chance(0.4)) ? ['newsletter', 'email', 'november-newsletter'] : (d > 58 && d < 63 && sr.chance(0.4)) ? ['job-alert', 'email', 'nurses-dha'] : sr.chance(0.06) ? ['linkedin', 'paid', 'careers-uae'] : sr.chance(0.04) ? ['google', 'cpc', 'recruitment-agency-dubai'] : null;
        const country = wpick(COUNTRIES, sr.f());
        const pages = sr.chance(0.42) ? 1 : sr.int(2, 6);
        const hour = sr.chance(0.8) ? sr.int(8, 22) : sr.int(0, 23);
        let tms = dayDate(key).getTime() + (hour - 4) * 3600_000 + sr.int(0, 3599) * 1000;
        if (d === 0 && tms > NOW.getTime()) tms = NOW.getTime() - sr.int(60, 3 * 3600) * 1000;
        let page = sr.chance(0.35) ? PAGES[1] : pickPage(sr.f());
        for (let p = 0; p < pages; p++) {
          events.push({ id: `${DEMO_PREFIX}ae_${++n}`, type: 'pageview', path: page[0], title: page[1], referrerHost: p === 0 ? ref : null,
            utmSource: p === 0 && utm ? utm[0] : null, utmMedium: p === 0 && utm ? utm[1] : null, utmCampaign: p === 0 && utm ? utm[2] : null,
            device, browser, os, country, visitorId: visitor, sessionId: session, createdAt: new Date(tms) });
          tms += sr.int(15, 240) * 1000;
          page = pickPage(sr.f());
        }
        // Conversions (~3% of sessions) and careers searches.
        const cr = sr.f();
        const conv = cr < 0.012 ? 'enquiry_submitted' : cr < 0.02 ? 'contact_submitted' : cr < 0.032 ? 'candidate_registered' : cr < 0.045 ? 'job_applied' : cr < 0.09 ? 'careers_search' : null;
        if (conv) events.push({ id: `${DEMO_PREFIX}ae_${++n}`, type: 'event', name: conv, path: conv === 'enquiry_submitted' ? '/enquiry' : conv === 'contact_submitted' ? '/contact' : conv === 'candidate_registered' ? '/register' : '/careers',
          device, browser, os, country, visitorId: visitor, sessionId: session, props: conv === 'careers_search' ? { q: sr.pick(['nurse', 'driver', 'accountant', 'electrician', 'dubai']) } : undefined, createdAt: new Date(tms) });
      }
    }
    // A few hits in the last minutes for the realtime widget.
    for (let k = 0; k < 6; k++) events.push({ id: `${DEMO_PREFIX}ae_rt_${k}`, type: 'pageview', path: k % 2 ? '/careers' : '/', title: 'Careers', device: 'mobile', browser: 'Chrome', os: 'Android', country: 'AE',
      visitorId: `${DEMO_PREFIX}v_rt_${k}`, sessionId: `${DEMO_PREFIX}s_rt_${k}`, createdAt: new Date(NOW.getTime() - k * 45_000) });
    await insert('analyticsEvent', events, 2000);
    log(`analytics events: ${events.length}`);
  } else log(`analytics events already present (${already}) — skipped`);
  if (!SKIP_ROLLUP) {
    const { rollupDay } = await import('@/server/analytics/sweep');
    const t0 = Date.now();
    const yesterday = addDays(TODAY, -1);
    let rolled = 0;
    for (let d = 364; d >= 1; d--) {
      const key = keyAgo(d);
      if (key > yesterday) break;
      await rollupDay(key);
      rolled++;
      if (rolled % 60 === 0) log(`rolled up ${rolled} days…`);
    }
    log(`analytics_daily: rolled up ${rolled} days in ${Math.round((Date.now() - t0) / 1000)}s`);
    bump('analyticsDaily(days rolled)', rolled);
  }

  /* ── 8. Audit trail ─────────────────────────────────────────────────── */
  console.log('Audit logs');
  const ACTORS = STAFF.map((s) => ({ id: uid(s.key), name: s.name, email: `${s.key}.demo@example.com`, role: s.role }));
  const UA = ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'];
  const IPS = ['192.0.2.', '198.51.100.', '203.0.113.'];
  const AUD = [
    // [w, action, module, entity, method, path, summary, severity]
    [30, 'LOGIN', 'auth', 'User', 'POST', '/api/auth/login', 'Signed in to the admin panel', 'info'],
    [5, 'LOGIN_FAILED', 'auth', 'Auth', 'POST', '/api/auth/login', 'Failed sign-in (wrong password)', 'warning'],
    [8, 'CREATE', 'recruitment', 'Candidate', 'POST', '/api/candidates', 'Created candidate {cand}', 'info'],
    [10, 'UPDATE', 'recruitment', 'Candidate', 'PUT', '/api/candidates/:id', 'Updated candidate {cand}', 'info'],
    [4, 'CREATE', 'recruitment', 'Interview', 'POST', '/api/interviews', 'Scheduled interview for {cand}', 'info'],
    [4, 'SHARE', 'recruitment', 'ProfileShare', 'POST', '/api/profile-shares', 'Shared profile of {cand} with {client}', 'info'],
    [6, 'CREATE', 'finance', 'Invoice', 'POST', '/api/invoices', 'Created invoice {inv}', 'info'],
    [5, 'RECORD', 'finance', 'InvoicePayment', 'POST', '/api/invoices/:id/payments', 'Recorded payment on {inv}', 'info'],
    [3, 'APPROVE', 'finance', 'Expense', 'POST', '/api/expenses/:id/approve', 'Approved expense', 'info'],
    [2, 'PAY', 'finance', 'Payroll', 'POST', '/api/payroll/:id/pay', 'Paid payroll', 'warning'],
    [1, 'DELETE', 'finance', 'Invoice', 'DELETE', '/api/invoices/:id', 'Deleted draft invoice', 'warning'],
    [6, 'UPDATE', 'crm', 'Deal', 'PUT', '/api/deals/:id', 'Moved deal to next stage', 'info'],
    [5, 'CREATE', 'crm', 'Client', 'POST', '/api/clients', 'Created client {client}', 'info'],
    [5, 'APPROVE', 'hr', 'Leave', 'POST', '/api/leave/:id/approve', 'Approved leave for {emp}', 'info'],
    [6, 'UPDATE', 'hr', 'Employee', 'PUT', '/api/employees/:id', 'Updated employee {emp}', 'info'],
    [3, 'IMPORT', 'hr', 'Attendance', 'POST', '/api/attendance/import', 'Imported attendance CSV', 'info'],
    [3, 'EXPORT', 'reports', 'Report', 'GET', '/api/reports/finance', 'Exported finance report', 'info'],
    [2, 'PERMISSION_DENIED', 'finance', 'Invoice', 'DELETE', '/api/invoices/:id', 'Permission denied: invoices.delete', 'warning'],
    [2, 'UPDATE', 'team', 'User', 'PUT', '/api/users/:id', 'Changed permissions of a user', 'critical'],
    [1, 'UPDATE', 'settings', 'SiteConfig', 'PUT', '/api/site-config/general', 'Updated company settings', 'warning'],
    [3, 'SEND', 'emails', 'EmailCampaign', 'POST', '/api/emails/campaigns/:id/send', 'Sent campaign', 'info'],
    [2, 'PUBLISH', 'website', 'Page', 'POST', '/api/pages/:id/publish', 'Published page', 'info'],
    [4, 'LOGIN', 'candidate-portal', 'Candidate', 'POST', '/api/candidate-auth/login', 'Candidate signed in', 'info'],
    [3, 'LOGIN', 'company-portal', 'ClientUser', 'POST', '/api/client-auth/login', 'Company user signed in', 'info'],
    [4, 'CHECK-IN', 'employee-portal', 'Attendance', 'POST', '/api/employee-portal/clock-in', 'Clocked in', 'info'],
    [4, 'SYSTEM_JOB', 'system', null, null, null, 'Scheduled sweeps finished', 'info'],
    [1, 'SYSTEM_JOB_FAILED', 'emails', null, null, null, 'Email scheduler failed: SMTP connection timeout', 'critical'],
  ] as const;
  const totalAw = AUD.reduce((s, a) => s + a[0], 0);
  const audits: any[] = [];
  for (let k = 0; k < 360; k++) {
    const r = R('aud' + k);
    let x = r.f() * totalAw;
    const a = AUD.find((row) => (x -= row[0]) <= 0) ?? AUD[0];
    const [, action, module, entity, method, path, summaryT, severity] = a;
    const actor = r.pick(ACTORS);
    const cand = r.pick(candRows), cli = r.pick(clientRows), emp = r.pick(empRows), inv = r.pick(invRows);
    const summary = summaryT.replace('{cand}', `${cand.firstName} ${cand.lastName}`).replace('{client}', cli.companyName).replace('{emp}', `${emp.firstName} ${emp.lastName}`).replace('{inv}', inv.invoiceNo);
    const portal = module === 'candidate-portal' ? 'candidate' : module === 'company-portal' ? 'client' : module === 'employee-portal' ? 'employee' : null;
    const sys = action.startsWith('SYSTEM_JOB');
    const failed = action === 'LOGIN_FAILED' || action === 'PERMISSION_DENIED' || action === 'SYSTEM_JOB_FAILED' || r.chance(0.02);
    const entId = entity === 'Candidate' ? cand.id : entity === 'Client' ? cli.id : entity === 'Employee' || entity === 'Leave' ? emp.id : entity === 'Invoice' || entity === 'InvoicePayment' ? inv.id : null;
    audits.push({
      id: id('aud', k + 1), userId: portal || sys || action === 'LOGIN_FAILED' ? null : actor.id,
      actorType: sys ? 'system' : portal ?? (action === 'LOGIN_FAILED' ? 'anonymous' : 'staff'),
      actorId: sys ? 'sweeps' : portal === 'candidate' ? cand.id : portal === 'client' ? id('cu', 1) : portal === 'employee' ? id('emp', 20) : action === 'LOGIN_FAILED' ? null : actor.id,
      actorName: sys ? 'Scheduler' : portal === 'candidate' ? `${cand.firstName} ${cand.lastName}` : portal === 'client' ? clientRows[0].contactPerson : portal === 'employee' ? `${empRows[19].firstName} ${empRows[19].lastName}` : action === 'LOGIN_FAILED' ? null : actor.name,
      actorEmail: action === 'LOGIN_FAILED' ? r.pick([actor.email, 'unknown.user@example.net']) : portal || sys ? null : actor.email,
      action, module, recordId: entId, entity, entityId: entId, summary,
      changes: action === 'UPDATE' && entity === 'Candidate' ? [{ model: 'Candidate', op: 'update', id: cand.id, label: `${cand.firstName} ${cand.lastName}`, fields: [{ field: 'status', from: 'SCREENING', to: cand.status }] }]
        : action === 'UPDATE' && entity === 'Deal' ? [{ model: 'Deal', op: 'update', id: r.pick(deals).id, label: 'Deal', fields: [{ field: 'stage', from: 'QUALIFIED', to: 'PROPOSAL' }] }] : undefined,
      newData: method ? { actorRole: portal ? undefined : actor.role, ...(failed && action !== 'SYSTEM_JOB_FAILED' ? { error: action === 'LOGIN_FAILED' ? 'Invalid credentials' : 'Insufficient permissions' } : {}) } : undefined,
      method, path, statusCode: method ? (action === 'LOGIN_FAILED' ? 401 : action === 'PERMISSION_DENIED' ? 403 : failed ? 500 : action.startsWith('CREATE') ? 201 : 200) : null,
      durationMs: r.int(18, failed ? 1800 : 650), success: !failed, severity: failed && severity === 'info' ? 'warning' : severity,
      source: sys ? 'system' : 'http', requestId: hash('rq' + k).toString(16).padStart(8, '0') + hash('rq2' + k).toString(16), ipAddress: sys ? null : `${r.pick(IPS)}${r.int(2, 250)}`,
      userAgent: sys ? null : r.pick(UA), createdAt: at(Math.floor(Math.pow(r.f(), 1.6) * 360), r.int(7, 22), r.int(0, 59)),
    });
  }
  await insert('auditLog', audits);

  /* ── 12. Mailbox (/mail): demo accounts of admin.demo ───────────────── */
  console.log('Mailbox');
  const { seedDemoMail } = await import('./seed-demo-mail');
  await seedDemoMail();

  /* ── done ───────────────────────────────────────────────────────────── */
  console.log('\nRows inserted this run (0 = already present):');
  for (const [k, v] of Object.entries(counts)) console.log(`  ${k.padEnd(28)} ${v}`);
  console.log(`\nDemo password for every demo login: ${DEMO_PASSWORD}`);
  console.log('  staff:    admin.demo / manager.demo / recruiter.demo / hr.demo / accountant.demo / viewer.demo / sales.demo / custom.demo  @example.com');
  console.log('  company:  company.demo@example.com   candidate: candidate.demo@example.com   employee: employee.demo@example.com');
}

main()
  .then(async () => { await prisma.$disconnect(); process.exit(0); })
  .catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
