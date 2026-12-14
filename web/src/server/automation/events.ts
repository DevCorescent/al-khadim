/**
 * Automation event bus — the contract between business modules and email automation.
 *
 * Modules call `emitAutomation(trigger, subject, vars)` at the moment something
 * happens (an invoice is issued, a deal is won …). The automation engine looks up
 * active EmailAutomation rules for that trigger and schedules the emails.
 *
 * Time-based triggers (marked `timed`) are not emitted by modules: the automation
 * sweep scans the data on a schedule and fires them itself.
 *
 * Rules for callers:
 *  - Fire-and-forget: `void emitAutomation(...)`. It never throws and never blocks
 *    the request on email work.
 *  - Pass flat, human-readable `vars` (strings/numbers); they become merge tags
 *    such as {{invoiceNo}} in templates. `name` and `email` of the subject are added
 *    automatically when known.
 */

export const AUTOMATION_TRIGGERS = [
  // Recruitment
  { key: 'CANDIDATE_REGISTERED',     label: 'Candidate registered',            group: 'Recruitment', subject: 'CANDIDATE' },
  { key: 'CANDIDATE_STATUS_CHANGED', label: 'Candidate status changed',        group: 'Recruitment', subject: 'CANDIDATE' },
  { key: 'INTERVIEW_SCHEDULED',      label: 'Interview scheduled',             group: 'Recruitment', subject: 'CANDIDATE' },
  { key: 'INTERVIEW_REMINDER',       label: 'Interview in 24 hours',           group: 'Recruitment', subject: 'CANDIDATE', timed: true },
  // Clients & CRM
  { key: 'CLIENT_SIGNED_UP',         label: 'Company signed up on the portal', group: 'Clients & CRM', subject: 'CLIENT' },
  { key: 'CLIENT_APPROVED',          label: 'Company approved',                group: 'Clients & CRM', subject: 'CLIENT' },
  { key: 'ENQUIRY_RECEIVED',         label: 'Website enquiry received',        group: 'Clients & CRM', subject: 'ENQUIRY' },
  { key: 'DEAL_STAGE_CHANGED',       label: 'Deal moved to a new stage',       group: 'Clients & CRM', subject: 'DEAL' },
  { key: 'DEAL_WON',                 label: 'Deal won',                        group: 'Clients & CRM', subject: 'DEAL' },
  { key: 'DEAL_LOST',                label: 'Deal lost',                       group: 'Clients & CRM', subject: 'DEAL' },
  { key: 'TASK_ASSIGNED',            label: 'Task assigned to a team member',  group: 'Clients & CRM', subject: 'USER' },
  // Finance
  { key: 'INVOICE_ISSUED',           label: 'Invoice issued',                  group: 'Finance', subject: 'INVOICE' },
  { key: 'INVOICE_DUE_SOON',         label: 'Invoice due in 3 days',           group: 'Finance', subject: 'INVOICE', timed: true },
  { key: 'INVOICE_OVERDUE',          label: 'Invoice overdue',                 group: 'Finance', subject: 'INVOICE', timed: true },
  { key: 'PAYMENT_RECEIVED',         label: 'Payment received',                group: 'Finance', subject: 'INVOICE' },
  { key: 'PAYSLIP_ISSUED',           label: 'Salary paid (payslip)',           group: 'Finance', subject: 'EMPLOYEE' },
  // Workforce
  { key: 'DOCUMENT_EXPIRING',        label: 'Visa / passport / Emirates ID / document expiring', group: 'Workforce', subject: 'EMPLOYEE', timed: true },
  { key: 'EMPLOYEE_ONBOARDED',       label: 'Employee added / onboarded',      group: 'Workforce', subject: 'EMPLOYEE' },
  { key: 'EMPLOYEE_PORTAL_INVITE',   label: 'Employee invited to the portal',  group: 'Workforce', subject: 'EMPLOYEE' },
  { key: 'LEAVE_REQUESTED',          label: 'Leave requested',                 group: 'Workforce', subject: 'EMPLOYEE' },
  { key: 'LEAVE_DECIDED',            label: 'Leave approved / rejected',       group: 'Workforce', subject: 'EMPLOYEE' },
  { key: 'TIMESHEET_SUBMITTED',      label: 'Timesheet submitted',             group: 'Workforce', subject: 'EMPLOYEE' },
  { key: 'TIMESHEET_APPROVED',       label: 'Timesheet approved / rejected',   group: 'Workforce', subject: 'EMPLOYEE' },
  { key: 'ATTENDANCE_MISSING',       label: 'No check-in by mid-shift',        group: 'Workforce', subject: 'EMPLOYEE', timed: true },
  { key: 'CONTRACT_EXPIRING',        label: 'Employment contract ending',      group: 'Workforce', subject: 'EMPLOYEE', timed: true },
  { key: 'PROBATION_ENDING',         label: 'Probation ending',                group: 'Workforce', subject: 'EMPLOYEE', timed: true },
] as const;

export type AutomationTrigger = (typeof AUTOMATION_TRIGGERS)[number]['key'];

export type AutomationSubjectType =
  | 'CANDIDATE' | 'CLIENT' | 'CLIENT_USER' | 'EMPLOYEE' | 'USER'
  | 'INVOICE' | 'DEAL' | 'ENQUIRY' | 'INTERVIEW' | 'TASK';

export interface AutomationSubject {
  type: AutomationSubjectType;
  id: string;
  /** Where SUBJECT-audience emails go (e.g. the client's billing email for an invoice). */
  email?: string | null;
  name?: string | null;
}

export interface EmitOptions {
  /**
   * Distinguishes repeat fires for the same subject when the rule is "send once"
   * (e.g. 'stage:PROPOSAL', or a due date for overdue reminders).
   */
  dedupeKey?: string;
}

/**
 * Fire an automation trigger. Implemented by the automation engine
 * (src/server/automation/engine.ts). Never throws.
 */
export async function emitAutomation(
  trigger: AutomationTrigger,
  subject: AutomationSubject,
  vars: Record<string, string | number | null | undefined> = {},
  opts: EmitOptions = {},
): Promise<void> {
  try {
    const { handleAutomationEvent } = await import('./engine');
    await handleAutomationEvent(trigger, subject, vars, opts);
  } catch (e: any) {
    console.error('[automation]', trigger, e?.message || e);
  }
}
