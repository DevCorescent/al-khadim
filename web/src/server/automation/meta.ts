/**
 * Per-trigger metadata for the automation editor: the merge tags each trigger
 * provides, its condition fields and sensible defaults. Served to the admin UI
 * by GET /api/emails/automations/meta (the client never imports events.ts,
 * whose dynamic import of the engine is server-only).
 */
import { AUTOMATION_TRIGGERS, type AutomationTrigger } from './events';

export interface TagDef { key: string; label: string; sample: string }
export interface ConditionField {
  key: string;
  label: string;
  type: 'multiselect' | 'number' | 'numberList' | 'checkboxes';
  options?: { value: string; label: string }[];
  default?: any;
  help?: string;
}

const opt = (values: string[]) => values.map((v) => ({ value: v, label: v.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) }));

export const COMMON_TAGS: TagDef[] = [
  { key: 'name', label: 'Recipient / subject name', sample: 'Aisha Rahman' },
  { key: 'firstName', label: 'First name', sample: 'Aisha' },
  { key: 'email', label: 'Subject email', sample: 'aisha@example.com' },
  { key: 'recipientName', label: 'Name of the person receiving this email', sample: 'Sara (HR)' },
  { key: 'appUrl', label: 'Website URL', sample: 'https://alkhadim.ae' },
  { key: 'brandName', label: 'Company brand name', sample: 'Al Khadim LLC' },
  { key: 'adminUrl', label: 'Link to the record in the admin', sample: 'https://alkhadim.ae/admin' },
  { key: 'unsubscribeUrl', label: 'Unsubscribe link (marketing only)', sample: 'https://alkhadim.ae/unsubscribe' },
];

const INVOICE_TAGS: TagDef[] = [
  { key: 'invoiceNo', label: 'Invoice number', sample: 'INV-2026-0142' },
  { key: 'companyName', label: 'Client company', sample: 'Gulf Logistics LLC' },
  { key: 'billingName', label: 'Billing name', sample: 'Gulf Logistics LLC' },
  { key: 'total', label: 'Invoice total (formatted)', sample: 'AED 12,600.00' },
  { key: 'balance', label: 'Balance due (formatted)', sample: 'AED 7,600.00' },
  { key: 'amountPaid', label: 'Amount paid so far (formatted)', sample: 'AED 5,000.00' },
  { key: 'currency', label: 'Currency', sample: 'AED' },
  { key: 'issueDate', label: 'Issue date', sample: '1 Dec 2026' },
  { key: 'dueDate', label: 'Due date', sample: '31 Dec 2026' },
];

const INTERVIEW_TAGS: TagDef[] = [
  { key: 'jobTitle', label: 'Job title', sample: 'Site Engineer' },
  { key: 'companyName', label: 'Hiring company', sample: 'Gulf Logistics LLC' },
  { key: 'interviewDate', label: 'Interview date', sample: 'Tuesday, 15 Dec 2026' },
  { key: 'interviewTime', label: 'Interview time (UAE)', sample: '10:30 AM' },
  { key: 'interviewMode', label: 'Mode (online / in person)', sample: 'Online' },
  { key: 'interviewType', label: 'Interview type', sample: 'VIDEO' },
  { key: 'meetLink', label: 'Meeting link', sample: 'https://meet.google.com/abc-defg-hij' },
  { key: 'location', label: 'Location', sample: 'Sharjah Media City' },
  { key: 'interviewDetailsHtml', label: 'Ready-made "where & when" block', sample: '<p>…</p>' },
];

const DEAL_TAGS: TagDef[] = [
  { key: 'dealTitle', label: 'Deal title', sample: '25 warehouse staff — Q1' },
  { key: 'companyName', label: 'Client company', sample: 'Gulf Logistics LLC' },
  { key: 'stage', label: 'Stage', sample: 'PROPOSAL' },
  { key: 'value', label: 'Deal value (formatted)', sample: 'AED 85,000.00' },
  { key: 'ownerName', label: 'Deal owner', sample: 'Omar Khalid' },
];

const EMPLOYEE_TAGS: TagDef[] = [
  { key: 'employeeName', label: 'Employee name', sample: 'Ravi Kumar' },
  { key: 'employeeCode', label: 'Employee code', sample: 'EMP-0042' },
  { key: 'employeeId', label: 'Employee ID', sample: 'EMP-0042' },
  { key: 'designation', label: 'Designation', sample: 'Site Supervisor' },
  { key: 'department', label: 'Department', sample: 'Operations' },
  { key: 'clientName', label: 'Current client', sample: 'Gulf Logistics LLC' },
  { key: 'joiningDate', label: 'Joining date', sample: '3 Feb 2025' },
];

export const TRIGGER_TAGS: Record<string, TagDef[]> = {
  CANDIDATE_REGISTERED: [
    { key: 'lastName', label: 'Last name', sample: 'Rahman' },
    { key: 'phone', label: 'Phone', sample: '+971 50 000 0000' },
  ],
  CANDIDATE_STATUS_CHANGED: [
    { key: 'status', label: 'New status', sample: 'SHORTLISTED' },
    { key: 'statusLabel', label: 'New status (readable)', sample: 'Shortlisted' },
    { key: 'previousStatus', label: 'Previous status', sample: 'SCREENING' },
    { key: 'cvId', label: 'CV ID', sample: 'AK-CV-1024' },
  ],
  INTERVIEW_SCHEDULED: INTERVIEW_TAGS,
  INTERVIEW_REMINDER: INTERVIEW_TAGS,
  CLIENT_SIGNED_UP: [
    { key: 'companyName', label: 'Company name', sample: 'Gulf Logistics LLC' },
    { key: 'contactPerson', label: 'Contact person', sample: 'Omar Khalid' },
    { key: 'phone', label: 'Phone', sample: '+971 4 000 0000' },
    { key: 'city', label: 'City', sample: 'Dubai' },
  ],
  CLIENT_APPROVED: [
    { key: 'companyName', label: 'Company name', sample: 'Gulf Logistics LLC' },
    { key: 'contactPerson', label: 'Contact person', sample: 'Omar Khalid' },
    { key: 'portalUrl', label: 'Company portal login', sample: 'https://alkhadim.ae/company/login' },
  ],
  ENQUIRY_RECEIVED: [
    { key: 'companyName', label: 'Company', sample: 'Gulf Logistics LLC' },
    { key: 'contactName', label: 'Contact name', sample: 'Omar Khalid' },
    { key: 'designation', label: 'Designation', sample: 'Operations Manager' },
    { key: 'phone', label: 'Phone', sample: '+971 50 000 0000' },
    { key: 'service', label: 'Service requested', sample: 'Manpower outsourcing' },
    { key: 'message', label: 'Message', sample: 'We need 20 warehouse helpers from January.' },
  ],
  DEAL_STAGE_CHANGED: [...DEAL_TAGS, { key: 'previousStage', label: 'Previous stage', sample: 'QUALIFIED' }],
  DEAL_WON: DEAL_TAGS,
  DEAL_LOST: [...DEAL_TAGS, { key: 'lossReason', label: 'Loss reason', sample: 'Budget' }],
  TASK_ASSIGNED: [
    { key: 'taskTitle', label: 'Task title', sample: 'Call Gulf Logistics about renewal' },
    { key: 'dueDate', label: 'Due date', sample: '15 Dec 2026' },
    { key: 'priority', label: 'Priority', sample: 'HIGH' },
    { key: 'companyName', label: 'Related company', sample: 'Gulf Logistics LLC' },
    { key: 'assignedBy', label: 'Assigned by', sample: 'Omar Khalid' },
  ],
  INVOICE_ISSUED: INVOICE_TAGS,
  INVOICE_DUE_SOON: [...INVOICE_TAGS, { key: 'daysUntilDue', label: 'Days until due', sample: '3' }],
  INVOICE_OVERDUE: [...INVOICE_TAGS,
    { key: 'daysOverdue', label: 'Days overdue', sample: '9' },
    { key: 'reminderNumber', label: 'Reminder number', sample: '2' }],
  PAYMENT_RECEIVED: [...INVOICE_TAGS,
    { key: 'paymentAmount', label: 'Payment amount (formatted)', sample: 'AED 5,000.00' },
    { key: 'paymentDate', label: 'Payment date', sample: '8 Dec 2026' }],
  PAYSLIP_ISSUED: [
    { key: 'period', label: 'Pay period', sample: 'November 2026' },
    { key: 'netSalary', label: 'Net salary (formatted)', sample: 'AED 4,250.00' },
    { key: 'grossSalary', label: 'Gross salary (formatted)', sample: 'AED 4,500.00' },
    { key: 'paymentDate', label: 'Payment date', sample: '30 Nov 2026' },
    { key: 'employeeId', label: 'Employee ID', sample: 'EMP-0042' },
  ],
  DOCUMENT_EXPIRING: [
    { key: 'employeeName', label: 'Employee name', sample: 'Ravi Kumar' },
    { key: 'employeeId', label: 'Employee ID', sample: 'EMP-0042' },
    { key: 'employeeCode', label: 'Employee code', sample: 'EMP-0042' },
    { key: 'designation', label: 'Designation', sample: 'Site Supervisor' },
    { key: 'clientName', label: 'Current client', sample: 'Gulf Logistics LLC' },
    { key: 'documentName', label: 'Document', sample: 'Visa' },
    { key: 'documentType', label: 'Document type', sample: 'Visa' },
    { key: 'expiryDate', label: 'Expiry date', sample: '7 Jan 2027' },
    { key: 'daysLeft', label: 'Days left', sample: '30' },
  ],
  EMPLOYEE_ONBOARDED: EMPLOYEE_TAGS,
  EMPLOYEE_PORTAL_INVITE: [
    ...EMPLOYEE_TAGS,
    { key: 'activationUrl', label: 'Activation link', sample: 'https://alkhadim.ae/employee/activate?email=ravi%40example.com' },
    { key: 'activationCode', label: 'Activation code', sample: '482913' },
    { key: 'loginUrl', label: 'Portal login link', sample: 'https://alkhadim.ae/employee/login' },
  ],
  CONTRACT_EXPIRING: [
    ...EMPLOYEE_TAGS,
    { key: 'contractType', label: 'Contract type', sample: 'LIMITED' },
    { key: 'contractEnd', label: 'Contract end date', sample: '31 Jan 2027' },
    { key: 'daysLeft', label: 'Days left', sample: '30' },
  ],
  PROBATION_ENDING: [
    ...EMPLOYEE_TAGS,
    { key: 'probationEnd', label: 'Probation end date', sample: '22 Dec 2026' },
    { key: 'daysLeft', label: 'Days left', sample: '14' },
  ],
};

export const CANDIDATE_STATUSES = ['NEW', 'SCREENING', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'INTERVIEWED', 'OFFERED', 'JOINED', 'REJECTED', 'ON_HOLD'];
export const DEAL_STAGES = ['LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'];
export const STAFF_ROLES = ['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'RECRUITER', 'HR', 'ACCOUNTANT', 'VIEWER'];

export const TRIGGER_CONDITIONS: Record<string, ConditionField[]> = {
  CANDIDATE_STATUS_CHANGED: [
    { key: 'status', label: 'Only when the new status is', type: 'multiselect', options: opt(CANDIDATE_STATUSES), help: 'Leave empty for any status change.' },
  ],
  DEAL_STAGE_CHANGED: [
    { key: 'stage', label: 'Only when the deal moves to', type: 'multiselect', options: opt(DEAL_STAGES), help: 'Leave empty for any stage.' },
  ],
  INVOICE_DUE_SOON: [
    { key: 'daysBefore', label: 'Days before the due date', type: 'number', default: 3 },
  ],
  INVOICE_OVERDUE: [
    { key: 'repeatEveryDays', label: 'Repeat every (days)', type: 'number', default: 7, help: '0 sends a single reminder.' },
    { key: 'maxReminders', label: 'Maximum reminders', type: 'number', default: 3 },
  ],
  INTERVIEW_REMINDER: [
    { key: 'hoursBefore', label: 'Hours before the interview', type: 'number', default: 24 },
  ],
  DOCUMENT_EXPIRING: [
    { key: 'daysBefore', label: 'Remind at (days before expiry)', type: 'numberList', default: [30, 14, 7] },
    {
      key: 'documents', label: 'Documents to watch', type: 'checkboxes', default: ['passport', 'visa', 'emiratesId', 'labourCard', 'insurance', 'medical', 'drivingLicense', 'documents'],
      options: [
        { value: 'passport', label: 'Passport' },
        { value: 'visa', label: 'Visa' },
        { value: 'emiratesId', label: 'Emirates ID' },
        { value: 'labourCard', label: 'Labour card' },
        { value: 'insurance', label: 'Health insurance' },
        { value: 'medical', label: 'Medical fitness' },
        { value: 'drivingLicense', label: 'Driving licence' },
        { value: 'documents', label: 'Uploaded employee documents with an expiry date' },
      ],
    },
  ],
  CONTRACT_EXPIRING: [
    { key: 'daysBefore', label: 'Remind at (days before the contract ends)', type: 'numberList', default: [60, 30, 14] },
  ],
  PROBATION_ENDING: [
    { key: 'daysBefore', label: 'Remind at (days before probation ends)', type: 'numberList', default: [14, 7] },
  ],
};

/** Who the SUBJECT audience is for each trigger (shown in the editor). */
export const SUBJECT_RECIPIENT: Record<string, string> = {
  CANDIDATE_REGISTERED: 'the candidate',
  CANDIDATE_STATUS_CHANGED: 'the candidate',
  INTERVIEW_SCHEDULED: 'the candidate',
  INTERVIEW_REMINDER: 'the candidate',
  CLIENT_SIGNED_UP: 'the company contact who signed up',
  CLIENT_APPROVED: 'the company contact',
  ENQUIRY_RECEIVED: 'the person who sent the enquiry',
  DEAL_STAGE_CHANGED: 'the deal owner',
  DEAL_WON: 'the deal owner',
  DEAL_LOST: 'the deal owner',
  TASK_ASSIGNED: 'the assignee',
  INVOICE_ISSUED: 'the client billing email',
  INVOICE_DUE_SOON: 'the client billing email',
  INVOICE_OVERDUE: 'the client billing email',
  PAYMENT_RECEIVED: 'the client billing email',
  PAYSLIP_ISSUED: 'the employee',
  DOCUMENT_EXPIRING: 'the employee',
  EMPLOYEE_ONBOARDED: 'the employee',
  EMPLOYEE_PORTAL_INVITE: 'the employee',
  CONTRACT_EXPIRING: 'the employee',
  PROBATION_ENDING: 'the employee',
};

export function isTrigger(key: string): key is AutomationTrigger {
  return AUTOMATION_TRIGGERS.some((t) => t.key === key);
}

export function triggerMeta() {
  return {
    triggers: AUTOMATION_TRIGGERS.map((t) => ({
      key: t.key, label: t.label, group: t.group, subject: t.subject, timed: !!(t as any).timed,
      subjectRecipient: SUBJECT_RECIPIENT[t.key] || 'the subject',
      tags: [...COMMON_TAGS, ...(TRIGGER_TAGS[t.key] || [])],
      conditions: TRIGGER_CONDITIONS[t.key] || [],
    })),
    staffRoles: STAFF_ROLES,
    audiences: [
      { value: 'SUBJECT', label: 'The person it is about' },
      { value: 'STAFF', label: 'Staff team (by role)' },
      { value: 'CUSTOM', label: 'Specific email addresses' },
    ],
  };
}
