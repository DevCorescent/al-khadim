/**
 * Employee activity log — one timeline per employee covering every change and
 * event (profile edits with field-level diffs, documents, attendance, timesheets,
 * leave, payroll, assets, cases, portal activity).
 *
 * Every HR module writes through `logEmployee` so the timeline is complete.
 * Logging never throws: a failed log must not fail the business action.
 */
import { prisma } from '@/lib/prisma';

export type EmployeeLogCategory =
  | 'PROFILE' | 'STATUS' | 'CONTRACT' | 'ASSIGNMENT' | 'DOCUMENT' | 'ATTENDANCE'
  | 'TIMESHEET' | 'LEAVE' | 'PAYROLL' | 'ASSET' | 'CASE' | 'REVIEW' | 'PORTAL' | 'NOTE' | 'SYSTEM';

export interface LogActor {
  type?: 'STAFF' | 'EMPLOYEE' | 'CLIENT' | 'SYSTEM';
  id?: string | null;
  name?: string | null;
}

export interface FieldChange { field: string; label: string; from: unknown; to: unknown }

export interface EmployeeLogInput {
  employeeId: string;
  category: EmployeeLogCategory;
  action: string;            // created | updated | approved | rejected | checked_in | uploaded …
  title: string;             // human sentence: "Visa renewed until 12 Mar 2028"
  details?: string | null;
  changes?: FieldChange[] | null;
  ref?: { type: string; id: string } | null;
  actor?: LogActor | null;
}

/** Convenience: build an actor from a staff User row. */
export const staffActor = (u?: { id: string; name?: string | null } | null): LogActor =>
  u ? { type: 'STAFF', id: u.id, name: u.name ?? null } : { type: 'SYSTEM', name: 'System' };

export async function logEmployee(input: EmployeeLogInput, db: any = prisma): Promise<void> {
  try {
    await db.employeeLog.create({
      data: {
        employeeId: input.employeeId,
        category: input.category,
        action: input.action,
        title: input.title.slice(0, 300),
        details: input.details ?? null,
        changes: input.changes && input.changes.length ? (input.changes as any) : undefined,
        refType: input.ref?.type ?? null,
        refId: input.ref?.id ?? null,
        actorType: input.actor?.type ?? 'SYSTEM',
        actorId: input.actor?.id ?? null,
        actorName: input.actor?.name ?? (input.actor?.type === 'SYSTEM' || !input.actor ? 'System' : null),
      },
    });
  } catch (e: any) {
    console.error('[employeeLog]', e?.message || e);
  }
}

const norm = (v: unknown) => {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (v === undefined || v === '') return null;
  return v;
};

/**
 * Field-level diff between a record before and after an update, limited to
 * `labels` (field → human label). Dates compare by day.
 */
export function diffFields(
  before: Record<string, any>,
  after: Record<string, any>,
  labels: Record<string, string>,
): FieldChange[] {
  const out: FieldChange[] = [];
  for (const [field, label] of Object.entries(labels)) {
    if (!(field in after)) continue;
    const a = norm(before?.[field]);
    const b = norm(after?.[field]);
    if (JSON.stringify(a) !== JSON.stringify(b)) out.push({ field, label, from: a, to: b });
  }
  return out;
}
