/**
 * Broad, permission-scoped read tools: global record lookup, business overview,
 * receivables, CRM tasks, HR (attendance, timesheets, leave balances, compliance,
 * headcount) and email stats. Wherever an existing controller/service already
 * computes the figure, it is reused (controllers are called in-process as the
 * signed-in user via callAsStaff, so their own permission checks apply too).
 */
import { prisma } from '@/lib/prisma';
import { callAsStaff } from '../../internalAuth';
import * as globalSearch from '../../controllers/globalSearch.controller';
import * as dashboardOverview from '../../controllers/dashboardOverview.controller';
import * as emailOverview from '../../controllers/emailOverview.controller';
import * as accounting from '../../controllers/accounting.controller';
import { complianceSnapshot } from '../../controllers/hrCompliance.controller';
import { taskFilters, viewWhere } from '../../controllers/followUps.controller';
import { arAging } from '../../accounting/reports';
import { dailyRegister } from '../../hr/attendance';
import { balancesTable } from '../../hr/leave';
import { currentAssignment } from '../../hr/employees';
import { todayKey } from '../../hr/timeUtil';
import { TIMESHEET_STATUSES } from '../../hr/timesheets';
import type { AiTool } from './_registry';
import { MAX_ROWS, argDate, argDateEnd, capNote, dubaiKey, day, fullName, plural, resolveClient, round } from './_util';

const V = (module: string) => ({ module, action: 'view' });
const SEARCHABLE = ['candidates', 'jobs', 'clients', 'enquiries', 'invoices', 'finance', 'employees', 'documents', 'interviews', 'emails', 'pages', 'users', 'payroll'];
const money = (n: number | null | undefined) => `${Math.round(Number(n) || 0).toLocaleString()} AED`;

const tools: AiTool[] = [
  // ── Global lookup ─────────────────────────────────────────────────────────
  {
    name: 'lookupRecords',
    description: 'Find any record by name, number, email, phone or ID across every module the user can see (candidates, job orders, clients, enquiries, invoices, expenses, employees, documents, interviews, email campaigns, pages, staff users, payroll). Use this first when the user mentions a specific person, company, invoice/expense number or ID.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Name, number, email, phone or ID to look for (min 2 characters)' },
        type: { type: 'string', enum: ['candidates', 'jobs', 'clients', 'enquiries', 'invoices', 'expenses', 'employees', 'documents', 'interviews', 'campaigns', 'pages', 'users', 'payroll'], description: 'Restrict to one record type' },
      },
      required: ['query'],
      additionalProperties: false,
    },
    permission: SEARCHABLE.map(V),
    group: 'ask',
    handler: async (args, ctx) => {
      const q = String(args.query || '').trim().slice(0, 80);
      if (q.length < 2) return { summary: 'Please give at least 2 characters to search for.' };
      const res = await callAsStaff(ctx.user.id, globalSearch.search, '/api/search', { query: { q, type: args.type } });
      const rows: any[] = [];
      for (const g of res.groups || []) {
        for (const h of g.items || []) {
          rows.push({ type: g.label, title: h.title, details: [h.subtitle, h.meta].filter(Boolean).join(' · ') || '—', status: h.badge || '—', link: h.href });
        }
      }
      const table = {
        columns: [{ key: 'type', label: 'Type' }, { key: 'title', label: 'Record' }, { key: 'details', label: 'Details' }, { key: 'status', label: 'Status' }, { key: 'link', label: 'Link' }],
        rows: rows.slice(0, MAX_ROWS),
      };
      if (!rows.length) return { summary: `No records match "${q}" in the modules you can access.` };
      return { summary: `${plural(rows.length, 'record')} match "${q}" (top hits per type).`, table };
    },
  },

  // ── Business overview (dashboard) ─────────────────────────────────────────
  {
    name: 'getBusinessOverview',
    description: "One-shot business overview for 'how is the business doing' questions: finance (month-to-date invoiced/collected/expenses, outstanding, overdue, collection rate, 12-month trend), CRM pipeline, recruitment funnel, workforce today and tasks, plus the items that need attention. Only sections the user may view are included.",
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    permission: V('dashboard'),
    group: 'report',
    handler: async (_args, ctx) => {
      const o = await callAsStaff(ctx.user.id, dashboardOverview.overview, '/api/dashboard/overview');
      const rows: { area: string; metric: string; value: any }[] = [];
      const add = (area: string, metric: string, value: any) => { if (value !== null && value !== undefined) rows.push({ area, metric, value }); };
      if (o.finance) {
        const f = o.finance;
        add('Finance', 'Invoiced this month', money(f.mtdInvoiced));
        add('Finance', 'Invoiced last month', money(f.lastMonthInvoiced));
        add('Finance', 'Collected this month', money(f.mtdCollected));
        if (f.mtdExpenses !== null) add('Finance', 'Expenses this month', money(f.mtdExpenses));
        add('Finance', 'Invoiced YTD', money(f.ytdInvoiced));
        add('Finance', 'Collected YTD', money(f.ytdCollected));
        add('Finance', 'Outstanding receivables', money(f.outstanding));
        add('Finance', 'Overdue', `${money(f.overdueAmount)} (${f.overdueCount} invoices)`);
        if (f.collectionRate !== null) add('Finance', 'Collection rate YTD', `${f.collectionRate}%`);
      }
      if (o.crm) {
        const c = o.crm;
        add('CRM', 'Open deals', c.openDeals);
        add('CRM', 'Pipeline value', money(c.pipelineValue));
        add('CRM', 'Weighted pipeline', money(c.weightedValue));
        add('CRM', 'Won this month', `${money(c.wonThisMonth)} (${c.wonCountThisMonth} deals)`);
        if (c.winRate !== null) add('CRM', 'Win rate (90 days)', `${c.winRate}%`);
        add('CRM', 'Clients', c.clientsTotal);
        add('CRM', 'New enquiries (not contacted)', c.openEnquiries);
      }
      if (o.recruitment) {
        const r = o.recruitment;
        add('Recruitment', 'Candidates', r.totalCandidates);
        add('Recruitment', 'New candidates this month', r.newThisMonth);
        add('Recruitment', 'Open job orders', r.openJobs);
        add('Recruitment', 'Open positions', r.openPositions);
        add('Recruitment', 'Interviews today', r.interviewsToday);
      }
      if (o.workforce) {
        const w = o.workforce;
        add('Workforce', 'Active employees', w.active);
        add('Workforce', 'Present today', w.present);
        add('Workforce', 'Late today', w.late);
        add('Workforce', 'Absent today', w.absent);
        add('Workforce', 'Not marked today', w.notMarked);
        add('Workforce', 'On leave today', w.onLeaveToday);
        add('Workforce', 'Pending leave requests', w.pendingLeaves);
        add('Workforce', 'Timesheets to approve', w.timesheets);
        add('Workforce', 'Documents expiring (30 days)', w.expiring);
        add('Workforce', 'Expired documents', w.expired);
      }
      if (o.tasks) {
        add('Tasks', 'Overdue tasks', o.tasks.overdue);
        add('Tasks', 'Due today', o.tasks.dueToday);
      }
      const attention = (o.attention || []).map((a: any) => `${a.label}: ${a.count}`).join('; ');
      const chart = o.finance?.series
        ? {
          type: 'bar' as const, xKey: 'month',
          series: [{ key: 'invoiced', label: 'Invoiced' }, { key: 'collected', label: 'Collected' }, ...(o.finance.mtdExpenses !== null ? [{ key: 'expenses', label: 'Expenses' }] : [])],
          data: o.finance.series,
        }
        : o.recruitment?.trend
          ? { type: 'line' as const, xKey: 'month', series: [{ key: 'value', label: 'New candidates' }], data: o.recruitment.trend }
          : undefined;
      return {
        summary: `Business overview as of ${day(o.generatedAt)}.${attention ? ` Needs attention: ${attention}.` : ' Nothing flagged for attention.'}`,
        table: { columns: [{ key: 'area', label: 'Area' }, { key: 'metric', label: 'Metric' }, { key: 'value', label: 'Value' }], rows },
        ...(chart && { chart }),
      };
    },
  },

  // ── Receivables ───────────────────────────────────────────────────────────
  {
    name: 'getReceivablesAging',
    description: 'Accounts-receivable aging: unpaid invoice balances per client bucketed into current, 1-30, 31-60, 61-90 and 90+ days overdue. Optionally for one client (then lists its open invoices).',
    parameters: {
      type: 'object',
      properties: {
        clientName: { type: 'string', description: 'Only this client (company name)' },
        asOf: { type: 'string', description: 'ISO date, defaults to today' },
      },
      additionalProperties: false,
    },
    permission: [V('invoices'), V('finance')],
    group: 'report',
    handler: async (args) => {
      const asOfArg = argDate(args.asOf, 'asOf');
      const asOf = new Date(`${dubaiKey(asOfArg || new Date())}T00:00:00.000Z`);
      const client = args.clientName ? await resolveClient(args.clientName) : null;
      const aging = await arAging(asOf, client?.id);
      const t = aging.totals;
      if (client) {
        const c = aging.clients[0];
        const inv = (c?.invoices || []) as any[];
        return {
          summary: `${client.companyName}: ${money(c?.total || 0)} outstanding as of ${aging.asOf} (current ${money(c?.current)}, 1-30 ${money(c?.d1_30)}, 31-60 ${money(c?.d31_60)}, 61-90 ${money(c?.d61_90)}, 90+ ${money(c?.d90p)}).`,
          table: {
            columns: [{ key: 'invoiceNo', label: 'Invoice' }, { key: 'issueDate', label: 'Issued' }, { key: 'dueDate', label: 'Due' }, { key: 'total', label: 'Total' }, { key: 'balance', label: 'Balance' }, { key: 'daysOverdue', label: 'Days overdue' }],
            rows: inv.slice(0, MAX_ROWS).map((i) => ({ invoiceNo: i.invoiceNo, issueDate: day(i.issueDate), dueDate: day(i.dueDate), total: round(i.total), balance: round(i.balance), daysOverdue: i.daysOverdue })),
          },
        };
      }
      const rows = aging.clients.slice(0, MAX_ROWS).map((c: any) => ({
        client: c.companyName, current: round(c.current), d1_30: round(c.d1_30), d31_60: round(c.d31_60), d61_90: round(c.d61_90), d90p: round(c.d90p), total: round(c.total),
      }));
      return {
        summary: `Receivables as of ${aging.asOf}: ${money(t.total)} outstanding across ${plural(aging.clients.length, 'client')} — current ${money(t.current)}, 1-30 days ${money(t.d1_30)}, 31-60 ${money(t.d31_60)}, 61-90 ${money(t.d61_90)}, 90+ ${money(t.d90p)}${capNote(rows.length, aging.clients.length)}.`,
        table: {
          columns: [{ key: 'client', label: 'Client' }, { key: 'current', label: 'Current' }, { key: 'd1_30', label: '1-30' }, { key: 'd31_60', label: '31-60' }, { key: 'd61_90', label: '61-90' }, { key: 'd90p', label: '90+' }, { key: 'total', label: 'Total' }],
          rows,
        },
        chart: {
          type: 'bar', xKey: 'bucket', series: [{ key: 'amount', label: 'Outstanding (AED)' }],
          data: [
            { bucket: 'Current', amount: round(t.current) }, { bucket: '1-30', amount: round(t.d1_30) }, { bucket: '31-60', amount: round(t.d31_60) },
            { bucket: '61-90', amount: round(t.d61_90) }, { bucket: '90+', amount: round(t.d90p) },
          ],
        },
      };
    },
  },
  {
    name: 'getClientStatement',
    description: 'Statement of account for one client: opening balance, invoices, payments and credit notes in a date range with running balance, and closing balance.',
    parameters: {
      type: 'object',
      properties: {
        clientName: { type: 'string', description: 'Client company name' },
        fromDate: { type: 'string', description: 'ISO date, defaults to Jan 1 of this year' },
        toDate: { type: 'string', description: 'ISO date, defaults to today' },
      },
      required: ['clientName'],
      additionalProperties: false,
    },
    permission: [V('invoices'), V('finance')],
    group: 'report',
    handler: async (args, ctx) => {
      const client = await resolveClient(args.clientName);
      argDate(args.fromDate, 'fromDate'); argDate(args.toDate, 'toDate');
      const s = await callAsStaff(ctx.user.id, accounting.statement, '/api/accounting/statement', {
        query: { clientId: client.id, from: args.fromDate ? String(args.fromDate).slice(0, 10) : undefined, to: args.toDate ? String(args.toDate).slice(0, 10) : undefined },
      });
      const rows = (s.rows || []) as any[];
      return {
        summary: `${client.companyName} statement ${s.from} → ${s.to}: opening ${money(s.openingBalance)}, charges ${money(s.totalDebit)}, payments/credits ${money(s.totalCredit)}, closing balance ${money(s.closingBalance)}${capNote(Math.min(rows.length, MAX_ROWS), rows.length)}.`,
        table: {
          columns: [{ key: 'date', label: 'Date' }, { key: 'type', label: 'Type' }, { key: 'number', label: 'Number' }, { key: 'description', label: 'Description' }, { key: 'debit', label: 'Debit' }, { key: 'credit', label: 'Credit' }, { key: 'balance', label: 'Balance' }],
          rows: rows.slice(0, MAX_ROWS).map((r) => ({ date: day(r.date), type: r.type, number: r.number, description: r.description, debit: r.debit, credit: r.credit, balance: r.balance })),
        },
      };
    },
  },

  // ── CRM tasks / follow-ups ────────────────────────────────────────────────
  {
    name: 'getTasks',
    description: "CRM tasks / follow-ups (calls, meetings, emails, to-dos). Views: 'overdue', 'today', 'upcoming', 'mine' (open tasks assigned to the user), 'team' (all open tasks), 'completed'. Optional client filter.",
    parameters: {
      type: 'object',
      properties: {
        view: { type: 'string', enum: ['overdue', 'today', 'upcoming', 'mine', 'team', 'completed'], description: "Defaults to 'mine'" },
        clientName: { type: 'string', description: 'Only tasks for this client' },
        priority: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] },
        limit: { type: 'integer', minimum: 1, maximum: MAX_ROWS },
      },
      additionalProperties: false,
    },
    permission: V('clients'),
    group: 'ask',
    handler: async (args, ctx) => {
      const view = args.view || 'mine';
      const q: Record<string, any> = {};
      if (args.priority) q.priority = args.priority;
      if (args.clientName) q.clientId = (await resolveClient(args.clientName)).id;
      const where = { ...taskFilters(q, ctx.user.id), ...viewWhere(view, ctx.user.id) };
      const take = Math.min(args.limit || 50, MAX_ROWS);
      const [rows, total] = await Promise.all([
        prisma.followUp.findMany({
          where, take, orderBy: view === 'completed' ? { completedAt: 'desc' } : { dueDate: 'asc' },
          include: { client: { select: { companyName: true } }, candidate: { select: { firstName: true, lastName: true } }, user: { select: { name: true } }, deal: { select: { title: true } } },
        }),
        prisma.followUp.count({ where }),
      ]);
      const now = Date.now();
      return {
        summary: `${plural(total, 'task')} in view "${view}"${capNote(rows.length, total)}.`,
        table: {
          columns: [{ key: 'subject', label: 'Task' }, { key: 'type', label: 'Type' }, { key: 'priority', label: 'Priority' }, { key: 'due', label: 'Due' }, { key: 'relatedTo', label: 'Related to' }, { key: 'assignee', label: 'Assignee' }, { key: 'status', label: 'Status' }],
          rows: rows.map((t) => ({
            subject: t.subject, type: t.type, priority: t.priority,
            due: `${day(t.dueDate)}${t.status !== 'DONE' && t.status !== 'CANCELLED' && t.dueDate.getTime() < now ? ' (overdue)' : ''}`,
            relatedTo: [t.deal?.title, t.client?.companyName, t.candidate ? fullName(t.candidate) : null].filter(Boolean).join(' · ') || '—',
            assignee: t.user?.name || 'Unassigned', status: t.status,
          })),
        },
      };
    },
  },

  // ── HR: attendance ────────────────────────────────────────────────────────
  {
    name: 'getAttendanceToday',
    description: "Daily attendance register for today (or a given date): present, late, absent, on leave, not marked, with the list of employees in a chosen state. Use for 'who is absent/late today', 'who hasn't clocked in'.",
    parameters: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD, defaults to today (Gulf time)' },
        show: { type: 'string', enum: ['exceptions', 'ABSENT', 'LATE', 'NOT_MARKED', 'ON_LEAVE', 'PRESENT', 'all'], description: "Which employees to list; 'exceptions' (default) = absent, late, not marked, on leave" },
      },
      additionalProperties: false,
    },
    permission: V('attendance'),
    group: 'ask',
    handler: async (args) => {
      const key = args.date && /^\d{4}-\d{2}-\d{2}$/.test(String(args.date)) ? String(args.date) : todayKey();
      const reg = await dailyRegister(key);
      const show = args.show || 'exceptions';
      const EXC = ['ABSENT', 'LATE', 'NOT_MARKED', 'ON_LEAVE'];
      const list = (reg.rows as any[]).filter((r) => show === 'all' || (show === 'exceptions' ? EXC.includes(r.status) : r.status === show));
      const k = reg.kpis;
      return {
        summary: `Attendance ${reg.date}${reg.holiday ? ` (holiday: ${reg.holiday})` : ''}: ${k.total} employees — ${k.present} present, ${k.late} late, ${k.absent} absent, ${k.onLeave} on leave, ${k.notMarked} not marked, ${k.off} off.${capNote(Math.min(list.length, MAX_ROWS), list.length)}`,
        table: {
          columns: [{ key: 'employee', label: 'Employee' }, { key: 'code', label: 'ID' }, { key: 'department', label: 'Department' }, { key: 'client', label: 'Client / site' }, { key: 'status', label: 'Status' }, { key: 'checkIn', label: 'Check-in' }],
          rows: list.slice(0, MAX_ROWS).map((r) => ({
            employee: r.employee.name, code: r.employee.employeeId, department: r.employee.department || '—', client: r.client?.name || '—',
            status: r.status, checkIn: r.attendance?.inTime || '—',
          })),
        },
        chart: {
          type: 'pie', xKey: 'status', series: [{ key: 'count', label: 'Employees' }],
          data: [
            { status: 'Present', count: k.present - k.late }, { status: 'Late', count: k.late }, { status: 'Absent', count: k.absent },
            { status: 'On leave', count: k.onLeave }, { status: 'Not marked', count: k.notMarked },
          ].filter((d) => d.count > 0),
        },
      };
    },
  },
  {
    name: 'getAttendanceByEmployee',
    description: 'Per-employee attendance totals for a month (present, late, absent, half days, leave days, overtime hours). Use for "who was absent most this month", monthly attendance reports.',
    parameters: {
      type: 'object',
      properties: {
        month: { type: 'integer', minimum: 1, maximum: 12, description: 'Defaults to the current month' },
        year: { type: 'integer', minimum: 2000, maximum: 2100 },
        sortBy: { type: 'string', enum: ['absent', 'late', 'overtime', 'present'], description: 'Defaults to absent' },
      },
      additionalProperties: false,
    },
    permission: V('attendance'),
    group: 'report',
    handler: async (args) => {
      const [ty, tm] = todayKey().split('-').map(Number);
      const year = args.year || ty;
      const month = args.month || tm;
      const from = new Date(Date.UTC(year, month - 1, 1));
      const to = new Date(Date.UTC(year, month, 1));
      const [groups, ot] = await Promise.all([
        prisma.attendance.groupBy({ by: ['employeeId', 'status'], where: { date: { gte: from, lt: to } }, _count: { _all: true } }),
        prisma.attendance.groupBy({ by: ['employeeId'], where: { date: { gte: from, lt: to } }, _sum: { overtime: true } }),
      ]);
      const ids = Array.from(new Set(groups.map((g) => g.employeeId)));
      const emps = await prisma.employee.findMany({ where: { id: { in: ids } }, select: { id: true, employeeId: true, firstName: true, lastName: true, department: true } });
      const byId = new Map<string, any>(emps.map((e) => [e.id, { employee: fullName(e), code: e.employeeId, department: e.department || '—', present: 0, late: 0, absent: 0, halfDay: 0, leave: 0, overtime: 0 }]));
      for (const g of groups) {
        const r = byId.get(g.employeeId); if (!r) continue;
        const n = g._count._all;
        if (g.status === 'ABSENT') r.absent += n;
        else if (g.status === 'LATE') { r.late += n; r.present += n; }
        else if (g.status === 'HALF_DAY') { r.halfDay += n; r.present += n; }
        else if (g.status === 'ON_LEAVE' || g.status === 'LEAVE') r.leave += n;
        else if (['PRESENT', 'WFH'].includes(g.status)) r.present += n;
      }
      for (const o of ot) { const r = byId.get(o.employeeId); if (r) r.overtime = round(o._sum.overtime || 0, 1); }
      const sortKey = args.sortBy || 'absent';
      const rows = Array.from(byId.values()).sort((a, b) => b[sortKey] - a[sortKey]);
      const tot = rows.reduce((s, r) => ({ present: s.present + r.present, absent: s.absent + r.absent, late: s.late + r.late }), { present: 0, absent: 0, late: 0 });
      return {
        summary: `Attendance ${year}-${String(month).padStart(2, '0')} for ${plural(rows.length, 'employee')}: ${tot.present} present days, ${tot.late} late arrivals, ${tot.absent} absences${capNote(Math.min(rows.length, MAX_ROWS), rows.length)}.`,
        table: {
          columns: [{ key: 'employee', label: 'Employee' }, { key: 'code', label: 'ID' }, { key: 'department', label: 'Department' }, { key: 'present', label: 'Present' }, { key: 'late', label: 'Late' }, { key: 'absent', label: 'Absent' }, { key: 'halfDay', label: 'Half days' }, { key: 'leave', label: 'Leave' }, { key: 'overtime', label: 'OT hours' }],
          rows: rows.slice(0, MAX_ROWS),
        },
      };
    },
  },
  {
    name: 'getTimesheetStatus',
    description: 'Timesheet status overview: counts and hours by status (DRAFT, SUBMITTED, CLIENT_APPROVED, APPROVED, REJECTED, INVOICED) and the list of timesheets in a status (default: awaiting approval).',
    parameters: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: [...TIMESHEET_STATUSES, 'AWAITING_APPROVAL'], description: "Defaults to AWAITING_APPROVAL (SUBMITTED + CLIENT_APPROVED)" },
        clientName: { type: 'string' },
        fromDate: { type: 'string', description: 'ISO date — period starts on/after' },
        toDate: { type: 'string', description: 'ISO date — period starts on/before' },
      },
      additionalProperties: false,
    },
    permission: V('attendance'),
    group: 'ask',
    handler: async (args) => {
      const base: any = {};
      if (args.clientName) base.clientId = (await resolveClient(args.clientName)).id;
      const from = argDate(args.fromDate, 'fromDate'); const to = argDateEnd(args.toDate, 'toDate');
      if (from || to) base.periodStart = { ...(from && { gte: from }), ...(to && { lte: to }) };
      const status = args.status || 'AWAITING_APPROVAL';
      const where = { ...base, status: status === 'AWAITING_APPROVAL' ? { in: ['SUBMITTED', 'CLIENT_APPROVED'] } : status };
      const [counts, rows, total] = await Promise.all([
        prisma.timesheet.groupBy({ by: ['status'], where: base, _count: { _all: true }, _sum: { totalHours: true } }),
        prisma.timesheet.findMany({ where, take: MAX_ROWS, orderBy: { periodStart: 'desc' }, include: { employee: { select: { firstName: true, lastName: true, employeeId: true } }, client: { select: { companyName: true } } } }),
        prisma.timesheet.count({ where }),
      ]);
      const summaryCounts = counts.map((c) => `${c.status} ${c._count._all}`).join(', ') || 'none';
      return {
        summary: `Timesheets by status: ${summaryCounts}. ${plural(total, 'timesheet')} ${status === 'AWAITING_APPROVAL' ? 'awaiting approval' : `in ${status}`}${capNote(rows.length, total)}.`,
        table: {
          columns: [{ key: 'employee', label: 'Employee' }, { key: 'client', label: 'Client' }, { key: 'period', label: 'Period' }, { key: 'hours', label: 'Hours' }, { key: 'overtime', label: 'OT' }, { key: 'status', label: 'Status' }],
          rows: rows.map((t) => ({ employee: `${fullName(t.employee)} (${t.employee.employeeId})`, client: t.client?.companyName || '—', period: `${day(t.periodStart)} → ${day(t.periodEnd)}`, hours: round(t.totalHours, 1), overtime: round(t.overtimeHours, 1), status: t.status })),
        },
        chart: { type: 'bar', xKey: 'status', series: [{ key: 'count', label: 'Timesheets' }], data: counts.map((c) => ({ status: c.status, count: c._count._all })) },
      };
    },
  },
  {
    name: 'getLeaveBalances',
    description: 'Leave balances per employee and leave policy for a year: entitled, carried, adjusted, taken, pending and remaining days. Filter by employee name/ID or department.',
    parameters: {
      type: 'object',
      properties: {
        employeeSearch: { type: 'string', description: 'Employee name or ID' },
        department: { type: 'string' },
        year: { type: 'integer', minimum: 2000, maximum: 2100 },
        policyCode: { type: 'string', description: 'Only one leave type, e.g. ANNUAL, SICK' },
      },
      additionalProperties: false,
    },
    permission: V('leave'),
    group: 'ask',
    handler: async (args) => {
      const year = args.year || Number(todayKey().slice(0, 4));
      const t = await balancesTable(year, { search: args.employeeSearch, department: args.department });
      const pol = new Map(t.policies.map((p: any) => [p.code, p]));
      const rows: any[] = [];
      for (const r of t.rows) {
        for (const [code, b] of Object.entries(r.balances) as [string, any][]) {
          if (args.policyCode && code.toUpperCase() !== String(args.policyCode).toUpperCase()) continue;
          const p: any = pol.get(code);
          rows.push({ employee: `${r.employee.name} (${r.employee.employeeId})`, department: r.employee.department || '—', policy: p?.name || code, entitled: b.entitled, carried: b.carried, adjusted: b.adjusted, taken: b.taken, pending: b.pending, remaining: p?.unlimited ? 'Unlimited' : b.remaining });
        }
      }
      return {
        summary: `${year} leave balances: ${plural(t.rows.length, 'employee')}, ${plural(rows.length, 'balance row')}${capNote(Math.min(rows.length, MAX_ROWS), rows.length)}.`,
        table: {
          columns: [{ key: 'employee', label: 'Employee' }, { key: 'department', label: 'Department' }, { key: 'policy', label: 'Leave type' }, { key: 'entitled', label: 'Entitled' }, { key: 'carried', label: 'Carried' }, { key: 'adjusted', label: 'Adjusted' }, { key: 'taken', label: 'Taken' }, { key: 'pending', label: 'Pending' }, { key: 'remaining', label: 'Remaining' }],
          rows: rows.slice(0, MAX_ROWS),
        },
      };
    },
  },
  {
    name: 'getComplianceStatus',
    description: 'HR document compliance (passport, visa, Emirates ID, labour card, insurance, medical…): KPIs (expired, expiring in 30/60/90 days, missing mandatory, average compliance score) and the list of expired / expiring / missing documents per employee. Optional client or department filter.',
    parameters: {
      type: 'object',
      properties: {
        focus: { type: 'string', enum: ['expired', 'expiring', 'missing', 'all'], description: "Defaults to 'all' (expired + expiring + missing)" },
        withinDays: { type: 'integer', minimum: 1, maximum: 365, description: 'Expiry window for "expiring" (default 30)' },
        clientName: { type: 'string', description: 'Only employees deployed at this client' },
        department: { type: 'string' },
      },
      additionalProperties: false,
    },
    permission: [V('employees'), V('documents')],
    group: 'report',
    handler: async (args) => {
      const filters: any = {};
      if (args.clientName) filters.clientId = (await resolveClient(args.clientName)).id;
      if (args.department) filters.department = args.department;
      const snap = await complianceSnapshot(filters);
      const focus = args.focus || 'all';
      const within = args.withinDays || 30;
      const rows: any[] = [];
      for (const r of snap.rows as any[]) {
        for (const i of Object.values(r.cells) as any[]) {
          const expired = i.daysLeft !== null && i.daysLeft < 0;
          const expiring = i.daysLeft !== null && i.daysLeft >= 0 && i.daysLeft <= within;
          const missing = i.state === 'missing' && i.mandatory;
          const keep = focus === 'expired' ? expired : focus === 'expiring' ? expiring : focus === 'missing' ? missing : expired || expiring || missing;
          if (!keep) continue;
          rows.push({
            employee: `${r.name} (${r.employeeId})`, client: r.client || '—', document: i.label,
            issue: missing ? 'Missing' : expired ? 'Expired' : 'Expiring', expiry: i.expiry || '—',
            daysLeft: i.daysLeft ?? '—', mandatory: i.mandatory ? 'Yes' : 'No',
          });
        }
      }
      rows.sort((a, b) => (typeof a.daysLeft === 'number' ? a.daysLeft : 9999) - (typeof b.daysLeft === 'number' ? b.daysLeft : 9999));
      const k = snap.kpis;
      return {
        summary: `Compliance across ${k.employees} employees: ${k.expired} expired, ${k.d30} expiring ≤30 days (${k.d90} ≤90), ${k.missing} missing mandatory, ${k.renewal} in renewal; average score ${k.avgScore}%, ${k.fullyCompliant} fully compliant. ${plural(rows.length, 'issue')} listed${capNote(Math.min(rows.length, MAX_ROWS), rows.length)}.`,
        table: {
          columns: [{ key: 'employee', label: 'Employee' }, { key: 'client', label: 'Client' }, { key: 'document', label: 'Document' }, { key: 'issue', label: 'Issue' }, { key: 'expiry', label: 'Expiry' }, { key: 'daysLeft', label: 'Days left' }, { key: 'mandatory', label: 'Mandatory' }],
          rows: rows.slice(0, MAX_ROWS),
        },
        chart: {
          type: 'bar', xKey: 'issue', series: [{ key: 'count', label: 'Documents' }],
          data: [{ issue: 'Expired', count: k.expired }, { issue: '≤30 days', count: k.d30 }, { issue: '31-60 days', count: k.d60 - k.d30 }, { issue: '61-90 days', count: k.d90 - k.d60 }, { issue: 'Missing', count: k.missing }],
        },
      };
    },
  },
  {
    name: 'getHeadcount',
    description: 'Employee headcount grouped by client (current deployment), department, status, nationality, employment type or designation. Active + on-leave employees by default.',
    parameters: {
      type: 'object',
      properties: {
        groupBy: { type: 'string', enum: ['client', 'department', 'status', 'nationality', 'employmentType', 'designation'], description: 'Defaults to client' },
        includeInactive: { type: 'boolean', description: 'Include inactive/terminated/resigned employees' },
      },
      additionalProperties: false,
    },
    permission: V('employees'),
    group: 'report',
    handler: async (args) => {
      const by = args.groupBy || 'client';
      const emps = await prisma.employee.findMany({
        where: args.includeInactive ? {} : { status: { in: ['ACTIVE', 'ON_LEAVE'] } },
        select: {
          status: true, department: true, nationality: true, employmentType: true, designation: true,
          outsourcings: { select: { clientName: true, startDate: true, endDate: true, isActive: true, client: { select: { companyName: true } } } },
        },
        take: 20000,
      });
      const now = new Date();
      const counts = new Map<string, number>();
      for (const e of emps) {
        let k: string | null | undefined;
        if (by === 'client') {
          const a = currentAssignment(e.outsourcings as any[], now) as any;
          k = a ? (a.client?.companyName || a.clientName) : 'Not deployed / internal';
        } else k = (e as any)[by];
        const key = (k || '').toString().trim() || 'Unspecified';
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      const rows = Array.from(counts.entries()).map(([name, count]) => ({ name, count, share: `${round((count / (emps.length || 1)) * 100, 1)}%` })).sort((a, b) => b.count - a.count);
      return {
        summary: `${plural(emps.length, 'employee')} by ${by}: ${rows.slice(0, 5).map((r) => `${r.name} ${r.count}`).join(', ')}${rows.length > 5 ? ', …' : ''}.`,
        table: { columns: [{ key: 'name', label: by === 'client' ? 'Client' : by[0].toUpperCase() + by.slice(1) }, { key: 'count', label: 'Headcount' }, { key: 'share', label: 'Share' }], rows: rows.slice(0, MAX_ROWS) },
        chart: { type: rows.length <= 6 ? 'pie' : 'bar', xKey: 'name', series: [{ key: 'count', label: 'Headcount' }], data: rows.slice(0, 15) },
      };
    },
  },

  // ── Emails ────────────────────────────────────────────────────────────────
  {
    name: 'getEmailStats',
    description: 'Email performance for the last 30 days (sent, failed, pending, open and click rates, recent campaigns with opens/clicks) plus the list of email automation rules with their on/off state and send counts.',
    parameters: { type: 'object', properties: { section: { type: 'string', enum: ['campaigns', 'automations'], description: 'Which table to return (default campaigns)' } }, additionalProperties: false },
    permission: V('emails'),
    group: 'report',
    handler: async (args, ctx) => {
      const o = await callAsStaff(ctx.user.id, emailOverview.overview, '/api/emails/overview');
      const head = `Last 30 days: ${o.sent} emails sent, ${o.failed} failed, ${o.pending} pending; open rate ${o.openRate}%, click rate ${o.clickRate}% (of ${o.tracked} tracked). ${o.campaignsSent} campaigns sent; ${o.activeAutomations} of ${o.totalAutomations} automations active; ${o.suppressed} suppressed addresses.`;
      if (args.section === 'automations') {
        const rules = await prisma.emailAutomation.findMany({ orderBy: { updatedAt: 'desc' }, take: MAX_ROWS, select: { name: true, trigger: true, isActive: true, audience: true, sentCount: true, lastFiredAt: true, delayMinutes: true } });
        return {
          summary: head,
          table: {
            columns: [{ key: 'name', label: 'Automation' }, { key: 'trigger', label: 'Trigger' }, { key: 'active', label: 'Active' }, { key: 'audience', label: 'Audience' }, { key: 'delay', label: 'Delay (min)' }, { key: 'sent', label: 'Sent' }, { key: 'last', label: 'Last fired' }],
            rows: rules.map((r) => ({ name: r.name, trigger: r.trigger, active: r.isActive ? 'On' : 'Off', audience: r.audience, delay: r.delayMinutes, sent: r.sentCount, last: day(r.lastFiredAt) })),
          },
        };
      }
      return {
        summary: head,
        table: {
          columns: [{ key: 'name', label: 'Campaign' }, { key: 'status', label: 'Status' }, { key: 'sent', label: 'Sent' }, { key: 'openRate', label: 'Open %' }, { key: 'clickRate', label: 'Click %' }, { key: 'date', label: 'Sent / scheduled' }],
          rows: (o.recentCampaigns || []).map((c: any) => ({ name: c.name, status: c.status, sent: c.sentCount, openRate: c.openRate, clickRate: c.clickRate, date: day(c.sentAt || c.scheduledAt) })),
        },
        chart: { type: 'line', xKey: 'date', series: [{ key: 'transactional', label: 'Transactional' }, { key: 'marketing', label: 'Marketing' }], data: o.series },
      };
    },
  },
];

export default tools;
