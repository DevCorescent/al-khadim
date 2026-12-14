// Ported from api/src/routes/payroll.js
import { prisma } from '@/lib/prisma';
import { PayrollStatus } from '@/generated/prisma/client';
import { requirePermission } from '../permissions';
import { HttpError, body, handler, json, query } from '../http';
import { pickFields, toNumber } from '../validate';
import { postPayroll, postPayrollPayment } from '../accounting/posting';
import { ensureChartOfAccounts } from '../accounting/chart';
import { fmtMoney } from '../accounting/db';
import { emitAutomation } from '../automation/events';
import { payrollTimeFor, AUTO_NOTE_RE } from '../hr/payrollTime';
import { logEmployee, staffActor } from '../hr/employeeLog';

const TX_OPTIONS = { maxWait: 10_000, timeout: 120_000 };
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const STATUSES = Object.values(PayrollStatus) as string[];
const AMOUNT_FIELDS = ['basicSalary', 'allowances', 'overtime', 'deductions'] as const;
const UPDATE_FIELDS = [...AMOUNT_FIELDS, 'currency', 'paymentMethod', 'notes'];

function parseMonth(value: unknown) {
  const m = Number(value);
  if (!Number.isInteger(m) || m < 1 || m > 12) throw new HttpError(400, 'month must be a whole number between 1 and 12');
  return m;
}

function parseYear(value: unknown) {
  const y = Number(value);
  if (!Number.isInteger(y) || y < 2000 || y > 2100) throw new HttpError(400, 'year must be a whole number between 2000 and 2100');
  return y;
}

export const list = handler(async (req) => {
  await requirePermission(req, 'payroll', 'view');
  const { employeeId, month, year, status } = query(req);
  const where: any = {};
  if (employeeId) where.employeeId = employeeId;
  if (month) where.month = parseMonth(month);
  if (year) where.year = parseYear(year);
  if (status) {
    if (!STATUSES.includes(status)) return json({ error: 'Invalid status' }, 400);
    where.status = status;
  }

  const payrolls = await prisma.payroll.findMany({
    where,
    orderBy: [{ year: 'desc' }, { month: 'desc' }],
    include: { employee: { select: { id: true, firstName: true, lastName: true, employeeId: true, designation: true } } },
  });
  return json(payrolls);
});

export const processPayroll = handler(async (req) => {
  const user = await requirePermission(req, 'payroll', 'create');
  const { month: rawMonth, year: rawYear, employeeIds } = (await body(req)) || {};
  const month = parseMonth(rawMonth);
  const year = parseYear(rawYear);
  if (employeeIds !== undefined && (!Array.isArray(employeeIds) || employeeIds.some((id) => typeof id !== 'string'))) {
    return json({ error: 'employeeIds must be an array of ids' }, 400);
  }

  const employees = await prisma.employee.findMany({
    where: employeeIds ? { id: { in: employeeIds } } : { status: 'ACTIVE' },
  });
  const ids = employees.map((e) => e.id);

  const existing = await prisma.payroll.findMany({ where: { employeeId: { in: ids }, month, year } });
  const existingByEmployee = new Map(existing.map((p) => [p.employeeId, p]));

  // Payroll that has already been paid is never recalculated.
  const toProcess = employees.filter((emp) => existingByEmployee.get(emp.id)?.status !== 'PAID');

  // Overtime (approved timesheets, else attendance) and unpaid-leave deductions — src/server/hr/payrollTime.ts.
  const time = new Map<string, Awaited<ReturnType<typeof payrollTimeFor>>>();
  for (const emp of toProcess) time.set(emp.id, await payrollTimeFor(emp, month, year));

  try {
    await ensureChartOfAccounts();
    const payrolls = await prisma.$transaction(async (tx) => {
      const out = [];
      for (const emp of toProcess) {
      const t = time.get(emp.id)!;
      const overtimePay = t.overtimePay;
      const prev = existingByEmployee.get(emp.id);
      // Keep allowances/deductions already entered on an existing record; the automatic
      // unpaid-leave deduction (tagged in notes) is replaced, not added again.
      const prevAuto = Number(prev?.notes?.match(AUTO_NOTE_RE)?.[1] || 0);
      const allowances = prev ? prev.allowances || 0 : (emp.housingAllowance || 0) + (emp.transportAllowance || 0) + (emp.otherAllowance || 0);
      const manualDeductions = Math.max(0, (prev?.deductions || 0) - prevAuto);
      const deductions = Math.round((manualDeductions + t.unpaidDeduction) * 100) / 100;
      const grossSalary = emp.basicSalary + allowances + overtimePay;
      const netSalary = grossSalary - deductions;
      const notes = `${(prev?.notes || '').replace(AUTO_NOTE_RE, '').trim()}\n${t.note}`.trim();

      const saved = await tx.payroll.upsert({
        where: { employeeId_month_year: { employeeId: emp.id, month, year } },
        update: { basicSalary: emp.basicSalary, overtime: overtimePay, deductions, grossSalary, netSalary, notes, status: 'PROCESSED' },
        create: {
          employeeId: emp.id,
          month,
          year,
          basicSalary: emp.basicSalary,
          allowances,
          overtime: overtimePay,
          deductions,
          grossSalary,
          netSalary,
          notes,
          currency: emp.currency,
          status: 'PROCESSED',
        },
      });
      if (t.timesheetIds.length) {
        await tx.timesheet.updateMany({ where: { id: { in: t.timesheetIds }, payrollId: null }, data: { payrollId: saved.id } });
      }
      // Re-processing moves an approved record back to PROCESSED, which unposts it.
      await postPayroll(saved.id, { db: tx });
      out.push(saved);
      }
      return out;
    }, TX_OPTIONS);

    for (const p of payrolls) {
      const t = time.get(p.employeeId);
      void logEmployee({
        employeeId: p.employeeId, category: 'PAYROLL', action: 'generated',
        title: `Payroll ${MONTH_NAMES[month - 1]} ${year} generated: net ${fmtMoney(p.netSalary)}`,
        details: t ? t.breakdown.map((b) => `${b.label}: ${fmtMoney(b.amount)}`).join('\n') || null : null,
        ref: { type: 'PAYROLL', id: p.id }, actor: staffActor(user),
      });
    }
    return json({ processed: payrolls.length, payrolls, time: Object.fromEntries(time) });
  } catch (err: any) {
    return json({ error: err.message }, 400);
  }
});

export const update = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'payroll', 'create');
  const existing = await prisma.payroll.findUnique({ where: { id: params.id } });
  if (!existing) return json({ error: 'Payroll not found' }, 404);
  if (existing.status === 'PAID') return json({ error: 'Paid payroll cannot be edited' }, 400);

  const data: any = pickFields((await body(req)) || {}, UPDATE_FIELDS);
  for (const f of AMOUNT_FIELDS) {
    if (data[f] === undefined) continue;
    const n = toNumber(data[f], f);
    if (n === undefined || n < 0) throw new HttpError(400, `${f} must be a non-negative number`);
    data[f] = n;
  }
  // Amounts that weren't sent keep their stored values.
  const merged = { ...existing, ...data };
  data.grossSalary = merged.basicSalary + merged.allowances + merged.overtime;
  data.netSalary = data.grossSalary - merged.deductions;

  await ensureChartOfAccounts();
  const payroll = await prisma.$transaction(async (tx) => {
    const saved = await tx.payroll.update({ where: { id: params.id }, data });
    await postPayroll(saved.id, { db: tx });
    return saved;
  }, TX_OPTIONS);
  return json(payroll);
});

export const approve = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'payroll', 'approve');
  const existing = await prisma.payroll.findUnique({ where: { id: params.id }, select: { status: true } });
  if (!existing) return json({ error: 'Payroll not found' }, 404);
  if (existing.status === 'PAID') return json({ error: 'Already marked paid' }, 400);
  await ensureChartOfAccounts();
  const payroll = await prisma.$transaction(async (tx) => {
    const saved = await tx.payroll.update({
      where: { id: params.id },
      data: { status: 'APPROVED' },
    });
    await postPayroll(saved.id, { db: tx }); // Dr salaries, Cr salaries payable / deductions
    return saved;
  }, TX_OPTIONS);
  return json(payroll);
});

/* PATCH /:id/pay  (optionally posts an AccountTransaction) */
export const pay = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'payroll', 'approve', ['finance', 'approve']);
  const existing = await prisma.payroll.findUnique({ where: { id: params.id } });
  if (!existing) return json({ error: 'Payroll record not found' }, 404);
  if (existing.status === 'PAID') return json({ error: 'Already marked paid' }, 400);
  if (existing.status !== 'APPROVED') return json({ error: 'Only approved payroll can be paid' }, 400);

  const { accountId, paymentMethod } = (await body(req)) || {};
  await ensureChartOfAccounts();
  if (accountId) {
    const account = await prisma.bankAccount.findUnique({ where: { id: String(accountId) }, select: { id: true } });
    if (!account) return json({ error: 'Bank account not found' }, 400);
  }

  try {
    // The status guard is re-checked inside the transaction so two concurrent
    // requests can't both pay (and post two account transactions).
    const payroll = await prisma.$transaction(async (tx) => {
      const { count } = await tx.payroll.updateMany({
        where: { id: params.id, status: 'APPROVED' },
        data: {
          status: 'PAID',
          paymentDate: new Date(),
          paymentMethod: paymentMethod ? String(paymentMethod) : existing.paymentMethod,
        },
      });
      if (!count) throw new HttpError(400, 'Already marked paid');
      if (accountId) {
        await tx.accountTransaction.create({
          data: {
            accountId: String(accountId),
            type: 'PAYROLL_PAYMENT',
            amount: -Math.abs(existing.netSalary),
            description: `Payroll ${existing.month}/${existing.year}`,
            relatedPayrollId: existing.id,
            createdBy: user.id,
          },
        });
      }
      await postPayroll(existing.id, { db: tx, userId: user.id });
      await postPayrollPayment(existing.id, { db: tx, userId: user.id }); // Dr salaries payable, Cr bank
      return tx.payroll.findUnique({ where: { id: params.id }, include: { employee: { select: { id: true, firstName: true, lastName: true, email: true } } } });
    }, TX_OPTIONS);
    if (payroll) {
      const emp = payroll.employee;
      void emitAutomation('PAYSLIP_ISSUED', {
        type: 'EMPLOYEE', id: payroll.employeeId, email: emp?.email || null, name: emp ? `${emp.firstName} ${emp.lastName}`.trim() : null,
      }, {
        month: MONTH_NAMES[payroll.month - 1], year: payroll.year, period: `${MONTH_NAMES[payroll.month - 1]} ${payroll.year}`,
        netSalary: fmtMoney(payroll.netSalary), grossSalary: fmtMoney(payroll.grossSalary), currency: payroll.currency,
        paymentDate: (payroll.paymentDate || new Date()).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
      }, { dedupeKey: `${payroll.year}-${payroll.month}` });
    }
    return json(payroll);
  } catch (err: any) {
    if (err instanceof HttpError) throw err;
    return json({ error: err.message }, 400);
  }
});

/* GET /time-preview?month&year[&employeeId] — overtime pay & unpaid-leave deductions that
   "Process payroll" will apply (src/server/hr/payrollTime.ts). */
export const timePreview = handler(async (req) => {
  await requirePermission(req, 'payroll', 'view');
  const { month: rawMonth, year: rawYear, employeeId } = query(req);
  const month = parseMonth(rawMonth);
  const year = parseYear(rawYear);
  const employees = await prisma.employee.findMany({
    where: employeeId ? { id: String(employeeId) } : { status: 'ACTIVE' },
    select: { id: true, employeeId: true, firstName: true, lastName: true, basicSalary: true, hourlyRate: true, shiftId: true },
    take: 2000,
  });
  const rows = [];
  for (const emp of employees) {
    const t = await payrollTimeFor(emp, month, year);
    if (!t.overtimeHours && !t.unpaidDays && !employeeId) continue;
    rows.push({ employee: { id: emp.id, employeeId: emp.employeeId, name: `${emp.firstName} ${emp.lastName}`.trim() }, ...t });
  }
  return json(rows);
});
