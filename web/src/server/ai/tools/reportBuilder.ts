/**
 * buildReport — a flexible, whitelisted report builder for the assistant.
 *
 * The model picks an entity, optional filters, a group-by field (optionally a
 * second "split" field that becomes chart series) and a metric. Everything it
 * can name is a key in the ENTITIES table below: model input never becomes a
 * field name, a Prisma path or SQL. Each entity is gated by its own module
 * permission at call time (the tool itself is offered when the user can view at
 * least one of them, and the enum the model sees lists only those).
 *
 * Rows are fetched with a fixed `select`, filtered in the database by date range,
 * status and client/department, capped at ROW_CAP, then aggregated in JS (which
 * is what makes month bucketing and relation group-bys uniform).
 */
import { prisma } from '@/lib/prisma';
import type { AiTool, AiToolContext } from './_registry';
import { ToolError } from './_registry';
import { argDate, argDateEnd, dubaiKey, dubaiYM, plural, resolveClient, round } from './_util';
import { ATTENDANCE_STATUSES } from '../../hr/attendance';

const ROW_CAP = 20000;
const MAX_GROUPS = 50;
const MAX_SERIES = 8;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type Row = Record<string, any>;
interface Dim { label: string; get: (r: Row) => unknown }
interface Num { label: string; get: (r: Row) => number | null | undefined }
interface EntityDef {
  label: string;
  module: string;
  find: (args: { where: any; select: any; take: number }) => Promise<Row[]>;
  select: Record<string, any>;
  /** date field key → label; first is the default */
  dates: Record<string, string>;
  status?: { field: string; values: string[]; /** free-text column: any UPPER_CASE value accepted */ free?: boolean };
  /** extra fixed where (e.g. invoices default to real invoices) */
  baseWhere?: (args: any) => any;
  clientWhere?: (clientId: string) => any;
  departmentWhere?: (dept: string) => any;
  groups: Record<string, Dim>;
  metrics: Record<string, Num>;
  /** Virtual date (payroll period): where-builder + getter instead of a real column. */
  virtualDate?: { where: (from?: Date, to?: Date) => any; get: (r: Row) => Date };
}

const name = (r?: { firstName?: string | null; lastName?: string | null } | null) => (r ? `${r.firstName || ''} ${r.lastName || ''}`.trim() : null);
const EMP_SELECT = { select: { firstName: true, lastName: true, department: true } };
const ins = (v: string) => ({ equals: v, mode: 'insensitive' as const });

const ENTITIES: Record<string, EntityDef> = {
  candidates: {
    label: 'Candidates', module: 'candidates',
    find: (a) => prisma.candidate.findMany(a),
    select: { createdAt: true, status: true, source: true, nationality: true, currentLocation: true, experience: true, expectedSalary: true, currentSalary: true, visaStatus: true, category: { select: { name: true } }, industry: { select: { name: true } } },
    dates: { createdAt: 'Registered' },
    status: { field: 'status', values: ['NEW', 'SCREENING', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'INTERVIEWED', 'OFFERED', 'JOINED', 'REJECTED', 'ON_HOLD'] },
    groups: {
      status: { label: 'Status', get: (r) => r.status }, source: { label: 'Source', get: (r) => r.source },
      nationality: { label: 'Nationality', get: (r) => r.nationality }, location: { label: 'Current location', get: (r) => r.currentLocation },
      category: { label: 'Category', get: (r) => r.category?.name }, industry: { label: 'Industry', get: (r) => r.industry?.name },
      visaStatus: { label: 'Visa status', get: (r) => r.visaStatus },
    },
    metrics: { experience: { label: 'Experience (yrs)', get: (r) => r.experience }, expectedSalary: { label: 'Expected salary', get: (r) => r.expectedSalary }, currentSalary: { label: 'Current salary', get: (r) => r.currentSalary } },
  },
  jobs: {
    label: 'Job orders', module: 'jobs',
    find: (a) => prisma.job.findMany(a),
    select: { createdAt: true, deadline: true, status: true, location: true, jobType: true, source: true, positionsCount: true, filledCount: true, salaryMin: true, salaryMax: true, client: { select: { companyName: true } }, category: { select: { name: true } } },
    dates: { createdAt: 'Created', deadline: 'Deadline' },
    status: { field: 'status', values: ['OPEN', 'CLOSED', 'ON_HOLD', 'FILLED'] },
    clientWhere: (id) => ({ clientId: id }),
    groups: {
      status: { label: 'Status', get: (r) => r.status }, client: { label: 'Client', get: (r) => r.client?.companyName },
      location: { label: 'Location', get: (r) => r.location }, jobType: { label: 'Job type', get: (r) => r.jobType },
      source: { label: 'Source', get: (r) => r.source }, category: { label: 'Category', get: (r) => r.category?.name },
    },
    metrics: {
      positions: { label: 'Positions', get: (r) => r.positionsCount }, filled: { label: 'Filled', get: (r) => r.filledCount },
      openPositions: { label: 'Open positions', get: (r) => Math.max(0, r.positionsCount - r.filledCount) },
      salaryMin: { label: 'Salary min', get: (r) => r.salaryMin }, salaryMax: { label: 'Salary max', get: (r) => r.salaryMax },
    },
  },
  clients: {
    label: 'Clients', module: 'clients',
    find: (a) => prisma.client.findMany(a),
    select: { createdAt: true, status: true, industry: true, city: true, country: true, source: true, lifecycleStage: true, rating: true, leadScore: true, creditLimit: true, paymentTermsDays: true },
    dates: { createdAt: 'Created' },
    status: { field: 'status', values: ['PENDING', 'APPROVED', 'REJECTED'] },
    groups: {
      status: { label: 'Status', get: (r) => r.status }, industry: { label: 'Industry', get: (r) => r.industry }, city: { label: 'City', get: (r) => r.city },
      country: { label: 'Country', get: (r) => r.country }, source: { label: 'Source', get: (r) => r.source },
      lifecycleStage: { label: 'Lifecycle stage', get: (r) => r.lifecycleStage }, rating: { label: 'Rating', get: (r) => r.rating },
    },
    metrics: { leadScore: { label: 'Lead score', get: (r) => r.leadScore }, creditLimit: { label: 'Credit limit', get: (r) => r.creditLimit }, paymentTermsDays: { label: 'Payment terms (days)', get: (r) => r.paymentTermsDays } },
  },
  deals: {
    label: 'Deals', module: 'clients',
    find: (a) => prisma.deal.findMany(a),
    select: { createdAt: true, expectedCloseDate: true, actualCloseDate: true, stage: true, source: true, serviceLine: true, value: true, probability: true, headcount: true, client: { select: { companyName: true } }, owner: { select: { name: true } } },
    dates: { createdAt: 'Created', expectedCloseDate: 'Expected close', actualCloseDate: 'Closed' },
    status: { field: 'stage', values: ['LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'] },
    clientWhere: (id) => ({ clientId: id }),
    groups: {
      stage: { label: 'Stage', get: (r) => r.stage }, client: { label: 'Client', get: (r) => r.client?.companyName }, owner: { label: 'Owner', get: (r) => r.owner?.name },
      source: { label: 'Source', get: (r) => r.source }, serviceLine: { label: 'Service line', get: (r) => r.serviceLine },
    },
    metrics: {
      value: { label: 'Value', get: (r) => r.value }, weightedValue: { label: 'Weighted value', get: (r) => (r.value * (r.probability || 0)) / 100 },
      probability: { label: 'Probability %', get: (r) => r.probability }, headcount: { label: 'Headcount', get: (r) => r.headcount },
    },
  },
  invoices: {
    label: 'Invoices', module: 'invoices',
    find: (a) => prisma.invoice.findMany(a),
    select: { issueDate: true, dueDate: true, paidDate: true, status: true, docType: true, currency: true, totalAmount: true, amountPaid: true, amountCredited: true, client: { select: { companyName: true } } },
    dates: { issueDate: 'Issued', dueDate: 'Due', paidDate: 'Paid' },
    status: { field: 'status', values: ['DRAFT', 'SENT', 'PAID', 'OVERDUE', 'CANCELLED', 'ACCEPTED', 'REJECTED', 'PARTIALLY_PAID'] },
    baseWhere: (args) => ({ docType: ['INVOICE', 'PROFORMA_INVOICE', 'QUOTATION'].includes(args.docType) ? args.docType : 'INVOICE' }),
    clientWhere: (id) => ({ clientId: id }),
    groups: { status: { label: 'Status', get: (r) => r.status }, client: { label: 'Client', get: (r) => r.client?.companyName }, currency: { label: 'Currency', get: (r) => r.currency } },
    metrics: {
      totalAmount: { label: 'Total amount', get: (r) => r.totalAmount }, amountPaid: { label: 'Amount paid', get: (r) => r.amountPaid },
      balance: { label: 'Balance due', get: (r) => Math.max(0, r.totalAmount - (r.amountPaid || 0) - (r.amountCredited || 0)) },
    },
  },
  expenses: {
    label: 'Expenses', module: 'finance',
    find: (a) => prisma.expense.findMany(a),
    select: { date: true, paidDate: true, status: true, category: true, vendor: true, paymentMethod: true, amount: true, taxAmount: true, totalAmount: true },
    dates: { date: 'Expense date', paidDate: 'Paid' },
    status: { field: 'status', values: ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'PAID', 'REJECTED'] },
    groups: { category: { label: 'Category', get: (r) => r.category }, status: { label: 'Status', get: (r) => r.status }, vendor: { label: 'Vendor', get: (r) => r.vendor }, paymentMethod: { label: 'Payment method', get: (r) => r.paymentMethod } },
    metrics: { totalAmount: { label: 'Total (incl. VAT)', get: (r) => r.totalAmount }, amount: { label: 'Amount (excl. VAT)', get: (r) => r.amount }, taxAmount: { label: 'VAT', get: (r) => r.taxAmount } },
  },
  employees: {
    label: 'Employees', module: 'employees',
    find: (a) => prisma.employee.findMany(a),
    select: { joiningDate: true, terminationDate: true, status: true, department: true, nationality: true, employmentType: true, designation: true, contractType: true, gender: true, workLocation: true, basicSalary: true, housingAllowance: true, transportAllowance: true, otherAllowance: true },
    dates: { joiningDate: 'Joined', terminationDate: 'Left' },
    status: { field: 'status', values: ['ACTIVE', 'INACTIVE', 'ON_LEAVE', 'TERMINATED', 'RESIGNED'] },
    departmentWhere: (d) => ({ department: ins(d) }),
    groups: {
      status: { label: 'Status', get: (r) => r.status }, department: { label: 'Department', get: (r) => r.department }, nationality: { label: 'Nationality', get: (r) => r.nationality },
      employmentType: { label: 'Employment type', get: (r) => r.employmentType }, designation: { label: 'Designation', get: (r) => r.designation },
      contractType: { label: 'Contract type', get: (r) => r.contractType }, gender: { label: 'Gender', get: (r) => r.gender }, workLocation: { label: 'Work location', get: (r) => r.workLocation },
    },
    metrics: {
      basicSalary: { label: 'Basic salary', get: (r) => r.basicSalary },
      totalSalary: { label: 'Total package', get: (r) => r.basicSalary + r.housingAllowance + r.transportAllowance + r.otherAllowance },
    },
  },
  attendance: {
    label: 'Attendance records', module: 'attendance',
    find: (a) => prisma.attendance.findMany(a),
    select: { date: true, status: true, source: true, hoursWorked: true, overtime: true, lateMinutes: true, employee: EMP_SELECT },
    dates: { date: 'Date' },
    status: { field: 'status', values: [...ATTENDANCE_STATUSES] },
    clientWhere: (id) => ({ clientId: id }),
    departmentWhere: (d) => ({ employee: { department: ins(d) } }),
    groups: { status: { label: 'Status', get: (r) => r.status }, employee: { label: 'Employee', get: (r) => name(r.employee) }, department: { label: 'Department', get: (r) => r.employee?.department }, source: { label: 'Source', get: (r) => r.source } },
    metrics: { hoursWorked: { label: 'Hours worked', get: (r) => r.hoursWorked }, overtime: { label: 'Overtime hours', get: (r) => r.overtime }, lateMinutes: { label: 'Late minutes', get: (r) => r.lateMinutes } },
  },
  leaves: {
    label: 'Leave requests', module: 'leave',
    find: (a) => prisma.leave.findMany(a),
    select: { startDate: true, createdAt: true, status: true, leaveType: true, days: true, employee: EMP_SELECT },
    dates: { startDate: 'Leave start', createdAt: 'Requested' },
    status: { field: 'status', values: ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] },
    departmentWhere: (d) => ({ employee: { department: ins(d) } }),
    groups: { status: { label: 'Status', get: (r) => r.status }, leaveType: { label: 'Leave type', get: (r) => r.leaveType }, employee: { label: 'Employee', get: (r) => name(r.employee) }, department: { label: 'Department', get: (r) => r.employee?.department } },
    metrics: { days: { label: 'Days', get: (r) => r.days } },
  },
  timesheets: {
    label: 'Timesheets', module: 'attendance',
    find: (a) => prisma.timesheet.findMany(a),
    select: { periodStart: true, status: true, totalHours: true, regularHours: true, overtimeHours: true, daysWorked: true, client: { select: { companyName: true } }, employee: EMP_SELECT },
    dates: { periodStart: 'Period start' },
    status: { field: 'status', values: ['DRAFT', 'SUBMITTED', 'CLIENT_APPROVED', 'APPROVED', 'REJECTED', 'INVOICED'] },
    clientWhere: (id) => ({ clientId: id }),
    departmentWhere: (d) => ({ employee: { department: ins(d) } }),
    groups: { status: { label: 'Status', get: (r) => r.status }, client: { label: 'Client', get: (r) => r.client?.companyName }, employee: { label: 'Employee', get: (r) => name(r.employee) }, department: { label: 'Department', get: (r) => r.employee?.department } },
    metrics: { totalHours: { label: 'Total hours', get: (r) => r.totalHours }, regularHours: { label: 'Regular hours', get: (r) => r.regularHours }, overtimeHours: { label: 'Overtime hours', get: (r) => r.overtimeHours }, daysWorked: { label: 'Days worked', get: (r) => r.daysWorked } },
  },
  payroll: {
    label: 'Payroll records', module: 'payroll',
    find: (a) => prisma.payroll.findMany(a),
    select: { year: true, month: true, status: true, basicSalary: true, allowances: true, overtime: true, deductions: true, grossSalary: true, netSalary: true, employee: EMP_SELECT },
    dates: { period: 'Payroll month' },
    virtualDate: {
      where: (from, to) => (from || to ? { year: { ...(from && { gte: dubaiYM(from).year }), ...(to && { lte: dubaiYM(to).year }) } } : {}),
      get: (r) => new Date(Date.UTC(r.year, r.month - 1, 1)),
    },
    status: { field: 'status', values: ['DRAFT', 'PROCESSED', 'APPROVED', 'PAID'] },
    departmentWhere: (d) => ({ employee: { department: ins(d) } }),
    groups: { status: { label: 'Status', get: (r) => r.status }, employee: { label: 'Employee', get: (r) => name(r.employee) }, department: { label: 'Department', get: (r) => r.employee?.department } },
    metrics: {
      grossSalary: { label: 'Gross salary', get: (r) => r.grossSalary }, netSalary: { label: 'Net salary', get: (r) => r.netSalary }, basicSalary: { label: 'Basic salary', get: (r) => r.basicSalary },
      allowances: { label: 'Allowances', get: (r) => r.allowances }, overtime: { label: 'Overtime pay', get: (r) => r.overtime }, deductions: { label: 'Deductions', get: (r) => r.deductions },
    },
  },
  interviews: {
    label: 'Interviews', module: 'interviews',
    find: (a) => prisma.interview.findMany(a),
    select: { scheduledAt: true, createdAt: true, status: true, mode: true, type: true, rating: true, job: { select: { title: true, client: { select: { companyName: true } } } } },
    dates: { scheduledAt: 'Scheduled for', createdAt: 'Created' },
    status: { field: 'status', values: ['SCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW', 'RESCHEDULED'], free: true },
    clientWhere: (id) => ({ job: { clientId: id } }),
    groups: { status: { label: 'Status', get: (r) => r.status }, mode: { label: 'Mode', get: (r) => r.mode }, type: { label: 'Type', get: (r) => r.type }, job: { label: 'Job order', get: (r) => r.job?.title }, client: { label: 'Client', get: (r) => r.job?.client?.companyName } },
    metrics: { rating: { label: 'Rating', get: (r) => r.rating } },
  },
};

export const REPORT_ENTITIES = Object.keys(ENTITIES);

/** Human-readable catalogue for the tool description (fields the model may use). */
function catalogue(only?: string[]) {
  return Object.entries(ENTITIES).filter(([k]) => !only || only.includes(k)).map(([k, e]) =>
    `${k}: groupBy [month, ${Object.keys(e.groups).join(', ')}]; metrics [count, ${Object.keys(e.metrics).join(', ')}]; dateField [${Object.keys(e.dates).join(', ')}]${e.status ? `; status [${e.status.values.join(', ')}]` : ''}${e.clientWhere ? '; clientName filter' : ''}${e.departmentWhere ? '; department filter' : ''}`,
  ).join('\n');
}

/** Calendar month in Gulf time (stored day columns at UTC midnight stay in their own month). */
const monthKey = (d: Date) => dubaiKey(d).slice(0, 7);
const monthLabel = (k: string) => `${MONTHS[Number(k.slice(5)) - 1]} ${k.slice(0, 4)}`;

export async function runReport(args: any, ctx: Pick<AiToolContext, 'can'>) {
  const entity = ENTITIES[args.entity];
  if (!entity) throw new ToolError(`entity must be one of ${REPORT_ENTITIES.join(', ')}`);
  if (!ctx.can(entity.module, 'view')) throw new ToolError(`You don't have permission to report on ${entity.label.toLowerCase()}`);

  const dateKey = args.dateField && entity.dates[args.dateField] ? args.dateField : Object.keys(entity.dates)[0];
  const groupKey = args.groupBy || 'month';
  const splitKey = args.splitBy || null;
  for (const [k, v] of [['groupBy', groupKey], ['splitBy', splitKey]] as const) {
    if (v && v !== 'month' && !entity.groups[v]) throw new ToolError(`${k} for ${args.entity} must be one of month, ${Object.keys(entity.groups).join(', ')}`);
  }
  if (splitKey && splitKey === groupKey) throw new ToolError('splitBy must differ from groupBy');
  const metric = args.metric || 'count';
  if (!['count', 'sum', 'avg', 'min', 'max'].includes(metric)) throw new ToolError('metric must be count, sum, avg, min or max');
  if (metric !== 'count' && !entity.metrics[args.field]) {
    const hint = args.entity === 'clients'
      ? ' For money per client use entity "invoices" with groupBy "client" (field totalAmount, amountPaid or balance), or entity "deals" with groupBy "client" (field value).'
      : args.entity === 'employees' && /pay|net|gross/i.test(String(args.field)) ? ' For paid salaries use entity "payroll".' : '';
    throw new ToolError(`field for ${metric} on ${args.entity} must be one of ${Object.keys(entity.metrics).join(', ')}.${hint}`);
  }

  // ── where (only whitelisted shapes) ──
  const from = argDate(args.fromDate, 'fromDate');
  const to = argDateEnd(args.toDate, 'toDate');
  if (from && to && from > to) throw new ToolError('fromDate is after toDate');
  const and: any[] = [];
  if (entity.baseWhere) and.push(entity.baseWhere(args));
  if (entity.virtualDate) and.push(entity.virtualDate.where(from, to));
  else if (from || to) and.push({ [dateKey]: { ...(from && { gte: from }), ...(to && { lte: to }) } });
  if (args.status) {
    const list = (Array.isArray(args.status) ? args.status : [args.status]).map((v: unknown) => String(v).trim().toUpperCase().replace(/[\s-]+/g, '_'));
    if (!entity.status) throw new ToolError(`${args.entity} has no status filter`);
    const bad = list.filter((s: string) => (entity.status!.free ? !/^[A-Z_]{2,30}$/.test(s) : !entity.status!.values.includes(s)));
    if (bad.length) throw new ToolError(`status for ${args.entity} must be among ${entity.status.values.join(', ')}`);
    and.push({ [entity.status.field]: { in: list } });
  }
  let clientLabel = '';
  if (args.clientName) {
    if (!entity.clientWhere) throw new ToolError(`${args.entity} can't be filtered by client`);
    const c = await resolveClient(args.clientName);
    clientLabel = ` for ${c.companyName}`;
    and.push(entity.clientWhere(c.id));
  }
  if (args.department) {
    if (!entity.departmentWhere) throw new ToolError(`${args.entity} can't be filtered by department`);
    and.push(entity.departmentWhere(String(args.department).slice(0, 80)));
  }

  let rows = await entity.find({ where: and.length ? { AND: and } : {}, select: entity.select, take: ROW_CAP + 1 });
  const truncated = rows.length > ROW_CAP;
  if (truncated) rows = rows.slice(0, ROW_CAP);
  const dateOf = (r: Row): Date | null => (entity.virtualDate ? entity.virtualDate.get(r) : r[dateKey] ? new Date(r[dateKey]) : null);
  if (entity.virtualDate && (from || to)) {
    // Payroll months: keep months between the from-month and the to-month (Gulf time), inclusive.
    const fromYM = from ? dubaiKey(from).slice(0, 7) : ''; const toYM = to ? dubaiKey(to).slice(0, 7) : '';
    rows = rows.filter((r) => { const k = monthKey(dateOf(r)!); return (!fromYM || k >= fromYM) && (!toYM || k <= toYM); });
  }

  const dimValue = (key: string, r: Row): string => {
    if (key === 'month') { const d = dateOf(r); return d ? monthKey(d) : 'No date'; }
    const v = entity.groups[key].get(r);
    return v === null || v === undefined || v === '' ? 'Unspecified' : String(v);
  };
  const num = metric === 'count' ? null : entity.metrics[args.field];

  // ── aggregate ──
  type Acc = { n: number; sum: number; cnt: number; min: number; max: number };
  const blank = (): Acc => ({ n: 0, sum: 0, cnt: 0, min: Infinity, max: -Infinity });
  const cells = new Map<string, Map<string, Acc>>();
  const totals = new Map<string, Acc>();
  const seriesTotals = new Map<string, number>();
  for (const r of rows) {
    const g = dimValue(groupKey, r);
    const s = splitKey ? dimValue(splitKey, r) : '__all';
    if (!cells.has(g)) cells.set(g, new Map());
    const row = cells.get(g)!;
    for (const [m, key] of [[row, s], [totals, g]] as const) {
      if (!m.has(key)) m.set(key, blank());
      const a = m.get(key)!;
      a.n++;
      if (num) {
        const v = Number(num.get(r));
        if (Number.isFinite(v)) { a.sum += v; a.cnt++; a.min = Math.min(a.min, v); a.max = Math.max(a.max, v); }
      }
    }
    seriesTotals.set(s, (seriesTotals.get(s) || 0) + 1);
  }
  const value = (a?: Acc) => {
    if (!a) return 0;
    switch (metric) {
      case 'count': return a.n;
      case 'sum': return round(a.sum);
      case 'avg': return a.cnt ? round(a.sum / a.cnt) : 0;
      case 'min': return a.cnt ? round(a.min) : 0;
      default: return a.cnt ? round(a.max) : 0;
    }
  };

  let groups = Array.from(cells.keys());
  if (groupKey === 'month') groups.sort();
  else groups.sort((a, b) => value(totals.get(b)) - value(totals.get(a)));
  const groupCount = groups.length;
  groups = groups.slice(0, MAX_GROUPS);
  const series = splitKey
    ? Array.from(seriesTotals.entries()).sort((a, b) => b[1] - a[1]).slice(0, MAX_SERIES).map(([k]) => k)
    : ['__all'];

  const metricLabel = metric === 'count' ? `Number of ${entity.label.toLowerCase()}` : `${metric[0].toUpperCase()}${metric.slice(1)} of ${num!.label.toLowerCase()}`;
  const groupLabel = groupKey === 'month' ? `Month (${entity.dates[dateKey]})` : entity.groups[groupKey].label;
  const keyFor = (s: string, i: number) => (s === '__all' ? 'value' : `s${i}`);
  const tableRows = groups.map((g) => {
    const out: Row = { group: groupKey === 'month' && g !== 'No date' ? monthLabel(g) : g };
    series.forEach((s, i) => { out[keyFor(s, i)] = value(cells.get(g)!.get(s)); });
    if (splitKey) out.total = value(totals.get(g));
    return out;
  });
  const columns = [
    { key: 'group', label: groupLabel },
    ...series.map((s, i) => ({ key: keyFor(s, i), label: s === '__all' ? metricLabel : s })),
    ...(splitKey ? [{ key: 'total', label: 'Total' }] : []),
  ];
  const chartType: 'bar' | 'line' | 'pie' = ['bar', 'line', 'pie'].includes(args.chartType)
    ? args.chartType
    : groupKey === 'month' ? 'line' : !splitKey && groups.length <= 6 && metric !== 'avg' ? 'pie' : 'bar';

  const grand = metric === 'count' ? rows.length : metric === 'sum' ? round(Array.from(totals.values()).reduce((s, a) => s + a.sum, 0)) : null;
  const range = from || to ? ` (${entity.dates[dateKey]} ${from ? `from ${dubaiKey(from)}` : ''}${to ? ` to ${dubaiKey(to)}` : ''})` : ' (all dates — no period filter)';
  const notes = [
    truncated ? `only the first ${ROW_CAP.toLocaleString()} records were included` : '',
    groupCount > MAX_GROUPS ? `showing top ${MAX_GROUPS} of ${groupCount} groups` : '',
    splitKey && seriesTotals.size > MAX_SERIES ? `top ${MAX_SERIES} of ${seriesTotals.size} ${entity.groups[splitKey!]?.label.toLowerCase() || 'series'} values shown as columns` : '',
  ].filter(Boolean).join('; ');
  return {
    summary: `${metricLabel} by ${groupLabel.toLowerCase()}${splitKey ? ` and ${(splitKey === 'month' ? 'month' : entity.groups[splitKey].label).toLowerCase()}` : ''}${clientLabel}${range}: ${plural(rows.length, 'record')} across ${plural(groupCount, 'group')}${grand !== null ? `, total ${grand.toLocaleString()}` : ''}.${notes ? ` Note: ${notes}.` : ''}`,
    table: { columns, rows: tableRows },
    chart: {
      type: chartType, xKey: 'group',
      series: series.map((s, i) => ({ key: keyFor(s, i), label: s === '__all' ? metricLabel : s })),
    },
    report: { entity: args.entity, groupBy: groupKey, splitBy: splitKey, metric, field: args.field || null },
  };
}

const tools: AiTool[] = [
  {
    name: 'buildReport',
    description: buildReportDescription(),
    parameters: {
      type: 'object',
      properties: {
        entity: { type: 'string', enum: REPORT_ENTITIES },
        groupBy: { type: 'string', description: "A groupBy field for the entity, or 'month' (default)" },
        splitBy: { type: 'string', description: 'Optional second groupBy field (or month) — each value becomes a column/series' },
        metric: { type: 'string', enum: ['count', 'sum', 'avg', 'min', 'max'], description: 'Default count' },
        field: { type: 'string', description: 'Numeric metric field (required unless metric is count)' },
        dateField: { type: 'string', description: 'Which date the range/month uses (default: first listed for the entity)' },
        fromDate: { type: 'string', description: 'ISO date (inclusive)' },
        toDate: { type: 'string', description: 'ISO date (inclusive)' },
        status: { type: 'array', items: { type: 'string' }, description: 'Only these status values' },
        clientName: { type: 'string', description: 'Only records for this client (where supported)' },
        department: { type: 'string', description: 'Only this employee department (HR entities)' },
        docType: { type: 'string', enum: ['INVOICE', 'PROFORMA_INVOICE', 'QUOTATION'], description: 'invoices only; default INVOICE' },
        chartType: { type: 'string', enum: ['bar', 'line', 'pie'], description: 'Override the chart type' },
      },
      required: ['entity'],
      additionalProperties: false,
    },
    permission: Array.from(new Set(Object.values(ENTITIES).map((e) => e.module))).map((module) => ({ module, action: 'view' })),
    group: 'report',
    handler: (args, ctx) => runReport(args, ctx),
  },
];

/** Tool description, optionally listing only the entities this user may report on. */
export function buildReportDescription(entities?: string[]) {
  return `Build a custom report/chart on one entity: filter (date range on a date field, status, client, department), group by a field or by month (Gulf time), optionally split by a second field (becomes chart series), and aggregate a metric (count, or sum/avg/min/max of a numeric field). Returns a table and a chart. Use it for breakdowns/trends/rankings not covered by a dedicated tool (e.g. "top clients by invoiced amount" = entity invoices, groupBy client, metric sum, field totalAmount). Always pass fromDate/toDate when the user names a period. Allowed fields per entity:\n${catalogue(entities)}`;
}

/** Entities this user may build reports on (used to narrow the tool's enum per request). */
export function reportEntitiesFor(can: (m: string, a?: string) => boolean) {
  return REPORT_ENTITIES.filter((k) => can(ENTITIES[k].module, 'view'));
}

export default tools;
