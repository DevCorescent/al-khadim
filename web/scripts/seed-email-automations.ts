/**
 * Seeds the starter library of email automations. Every rule is created
 * INACTIVE — an admin reviews the copy and switches it on in
 * Admin → Emails → Automations.
 *
 *   npx tsx scripts/seed-email-automations.ts          # create what's missing (matched by name)
 *   npx tsx scripts/seed-email-automations.ts --force  # also refresh copy of existing rules
 *                                                       # (never changes their on/off state)
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const force = process.argv.includes('--force');

const NAVY = '#102638';
const GOLD = '#C3A16A';

const button = (href: string, label: string) => `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0">
  <tr><td bgcolor="${NAVY}" style="background:${NAVY};border-radius:8px">
    <a href="${href}" style="display:inline-block;padding:12px 24px;font-weight:700;font-size:14px;color:#FFFFFF;text-decoration:none;border-radius:8px">${label}</a>
  </td></tr>
</table>`;

const rows = (pairs: [string, string][]) => `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;margin:8px 0 18px;font-size:14px">
${pairs.map(([k, v], i) => `  <tr><td style="padding:9px 12px;${i % 2 ? '' : 'background:#F2F4F5;'}font-weight:700;width:42%;color:${NAVY}">${k}</td><td style="padding:9px 12px;${i % 2 ? '' : 'background:#F2F4F5;'}">${v}</td></tr>`).join('\n')}
</table>`;

const note = (text: string) => `<p style="margin:18px 0 0;padding:12px 14px;border-left:3px solid ${GOLD};background:#FBF8F2;font-size:13px;color:#5B6878">${text}</p>`;

const signoff = (team: string) => `<p>Kind regards,<br/><strong>${team}</strong><br/>Al Khadim LLC</p>`;

interface Seed {
  name: string; description: string; trigger: string; audience: 'SUBJECT' | 'STAFF' | 'CUSTOM';
  staffRoles?: string[]; delayMinutes?: number; module: string; sendOnce?: boolean;
  conditions?: Record<string, any>; subject: string; html: string;
}

const SEEDS: Seed[] = [
  {
    name: 'Invoice issued — send to client',
    description: 'Emails the client a summary of a newly issued invoice with the amount and due date.',
    trigger: 'INVOICE_ISSUED', audience: 'SUBJECT', module: 'invoices',
    subject: 'Invoice {{invoiceNo}} from Al Khadim — {{total}}',
    html: `<p>Dear {{firstName}},</p>
<p>Thank you for your continued trust in Al Khadim. Please find the details of your new invoice below.</p>
${rows([['Invoice number', '{{invoiceNo}}'], ['Company', '{{companyName}}'], ['Issue date', '{{issueDate}}'], ['Amount due', '<strong>{{total}}</strong>'], ['Due date', '{{dueDate}}']])}
<p>Payment can be made by bank transfer using the details shown on the invoice. Please quote <strong>{{invoiceNo}}</strong> as the payment reference so we can match it quickly.</p>
${note('Questions about this invoice? Simply reply to this email and our billing team will help.')}
${signoff('Billing Team')}`,
  },
  {
    name: 'Invoice due in 3 days — friendly reminder',
    description: 'A courteous heads-up three days before an unpaid invoice falls due.',
    trigger: 'INVOICE_DUE_SOON', audience: 'SUBJECT', module: 'invoices', conditions: { daysBefore: 3 },
    subject: 'Friendly reminder: invoice {{invoiceNo}} is due on {{dueDate}}',
    html: `<p>Dear {{firstName}},</p>
<p>This is a friendly reminder that invoice <strong>{{invoiceNo}}</strong> is due in <strong>{{daysUntilDue}} days</strong>, on {{dueDate}}.</p>
${rows([['Invoice number', '{{invoiceNo}}'], ['Balance due', '<strong>{{balance}}</strong>'], ['Due date', '{{dueDate}}']])}
<p>If you have already arranged payment, thank you — please disregard this message.</p>
${signoff('Billing Team')}`,
  },
  {
    name: 'Invoice overdue — reminder every 7 days (max 3)',
    description: 'Polite overdue reminders: on the first overdue day, then every 7 days, up to 3 reminders in total.',
    trigger: 'INVOICE_OVERDUE', audience: 'SUBJECT', module: 'invoices', conditions: { repeatEveryDays: 7, maxReminders: 3 },
    subject: 'Payment reminder: invoice {{invoiceNo}} is {{daysOverdue}} days overdue',
    html: `<p>Dear {{firstName}},</p>
<p>Our records show that invoice <strong>{{invoiceNo}}</strong> was due on {{dueDate}} and still has an outstanding balance. We would be grateful if you could arrange payment at your earliest convenience.</p>
${rows([['Invoice number', '{{invoiceNo}}'], ['Original due date', '{{dueDate}}'], ['Days overdue', '{{daysOverdue}}'], ['Outstanding balance', '<strong>{{balance}}</strong>']])}
<p>If payment has already been made, please reply with the transfer reference so we can update our records. If there is anything preventing payment, let us know — we are happy to help.</p>
${note('This is reminder {{reminderNumber}} for this invoice.')}
${signoff('Accounts Receivable')}`,
  },
  {
    name: 'Payment received — receipt to client',
    description: 'Thanks the client and confirms the amount received and any remaining balance.',
    trigger: 'PAYMENT_RECEIVED', audience: 'SUBJECT', module: 'invoices',
    subject: 'Payment received for invoice {{invoiceNo}} — thank you',
    html: `<p>Dear {{firstName}},</p>
<p>Thank you — we have received your payment towards invoice <strong>{{invoiceNo}}</strong>.</p>
${rows([['Invoice number', '{{invoiceNo}}'], ['Amount received', '<strong>{{paymentAmount}}</strong>'], ['Payment date', '{{paymentDate}}'], ['Invoice total', '{{total}}'], ['Balance remaining', '{{balance}}']])}
<p>Please keep this email for your records. We appreciate your prompt payment and your partnership with Al Khadim.</p>
${signoff('Billing Team')}`,
  },
  {
    name: 'Payslip issued — notify employee',
    description: 'Lets an employee know their salary has been processed for the period.',
    trigger: 'PAYSLIP_ISSUED', audience: 'SUBJECT', module: 'payroll',
    subject: 'Your salary for {{period}} has been processed',
    html: `<p>Dear {{firstName}},</p>
<p>Your salary for <strong>{{period}}</strong> has been processed.</p>
${rows([['Employee ID', '{{employeeId}}'], ['Pay period', '{{period}}'], ['Net salary', '<strong>{{netSalary}}</strong>'], ['Payment date', '{{paymentDate}}']])}
<p>Your detailed payslip is available from the HR team. If anything looks incorrect, please contact us within 7 days so we can review it.</p>
${note('Your salary information is confidential. Please do not forward this email.')}
${signoff('Payroll Team')}`,
  },
  {
    name: 'Interview reminder — 24 hours before (to candidate)',
    description: 'Reminds the candidate of their interview the day before, with time, place and meeting link.',
    trigger: 'INTERVIEW_REMINDER', audience: 'SUBJECT', module: 'interviews', conditions: { hoursBefore: 24 },
    subject: 'Reminder: your interview for {{jobTitle}} — {{interviewDate}}',
    html: `<p>Dear {{firstName}},</p>
<p>This is a reminder of your upcoming interview. We look forward to speaking with you!</p>
{{interviewDetailsHtml}}
<p><strong>A few tips:</strong></p>
<ul>
  <li>Join or arrive 10 minutes early.</li>
  <li>Keep a copy of your CV and passport handy.</li>
  <li>For online interviews, test your camera, microphone and internet connection beforehand.</li>
</ul>
<p>If you can no longer attend, please reply to this email as soon as possible so we can reschedule.</p>
${signoff('Recruitment Team')}`,
  },
  {
    name: 'Document expiring — alert HR (30 / 14 / 7 days)',
    description: "Alerts HR and admins when an employee's passport, visa, Emirates ID or an uploaded document is about to expire.",
    trigger: 'DOCUMENT_EXPIRING', audience: 'STAFF', staffRoles: ['HR', 'ADMIN'], module: 'employees',
    conditions: { daysBefore: [30, 14, 7], documents: ['passport', 'visa', 'emiratesId', 'documents'] },
    subject: '{{documentName}} for {{employeeName}} expires in {{daysLeft}} days',
    html: `<p>Hello {{recipientName}},</p>
<p>The following employee document is approaching its expiry date and may need renewal.</p>
${rows([['Employee', '{{employeeName}} ({{employeeId}})'], ['Designation', '{{designation}}'], ['Document', '<strong>{{documentName}}</strong>'], ['Expiry date', '{{expiryDate}}'], ['Days left', '<strong>{{daysLeft}}</strong>']])}
<p>Please start the renewal process in good time to avoid fines or interruptions to work.</p>
${button('{{adminUrl}}', 'Open employee records')}
<p style="font-size:12px;color:#5B6878">Automated alert from the Al Khadim admin portal.</p>`,
  },
  {
    name: 'New website enquiry — notify sales team',
    description: 'Alerts admins and managers the moment a new enquiry arrives from the website.',
    trigger: 'ENQUIRY_RECEIVED', audience: 'STAFF', staffRoles: ['ADMIN', 'MANAGER'], module: 'enquiries',
    subject: 'New enquiry from {{companyName}} — {{service}}',
    html: `<p>Hello {{recipientName}},</p>
<p>A new enquiry has just come in through the website. A quick response makes a strong first impression.</p>
${rows([['Company', '{{companyName}}'], ['Contact', '{{contactName}} {{designation}}'], ['Email', '{{email}}'], ['Phone', '{{phone}}'], ['Service', '{{service}}']])}
<p><strong>Message:</strong></p>
<p style="padding:12px 14px;background:#F2F4F5;border-radius:8px">{{message}}</p>
${button('{{adminUrl}}', 'View enquiry')}`,
  },
  {
    name: 'Task assigned — notify assignee',
    description: 'Tells a team member when a CRM task is assigned to them.',
    trigger: 'TASK_ASSIGNED', audience: 'SUBJECT', module: 'followUps',
    subject: 'New task for you: {{taskTitle}}',
    html: `<p>Hi {{firstName}},</p>
<p>A new task has been assigned to you in the Al Khadim CRM.</p>
${rows([['Task', '<strong>{{taskTitle}}</strong>'], ['Related to', '{{companyName}}'], ['Priority', '{{priority}}'], ['Due', '{{dueDate}}']])}
${button('{{adminUrl}}', 'Open my tasks')}`,
  },
  {
    name: 'Deal won — celebrate with managers',
    description: 'Shares the good news with managers and admins when a deal is marked as won.',
    trigger: 'DEAL_WON', audience: 'STAFF', staffRoles: ['MANAGER', 'ADMIN'], module: 'clients',
    subject: 'Deal won: {{dealTitle}} — {{value}}',
    html: `<p>Hello {{recipientName}},</p>
<p>Great news — a deal has just been <strong style="color:#1F7A4D">won</strong>!</p>
${rows([['Deal', '<strong>{{dealTitle}}</strong>'], ['Client', '{{companyName}}'], ['Value', '{{value}}'], ['Owner', '{{ownerName}}']])}
<p>Next steps: confirm the contract, hand over to operations and schedule the kick-off with the client.</p>
${button('{{adminUrl}}', 'View pipeline')}`,
  },
  {
    name: 'New company signed up — notify staff',
    description: 'Alerts the team when a company registers on the client portal and is waiting for approval. (Super admins/admins are already emailed from code — use this for other roles.)',
    trigger: 'CLIENT_SIGNED_UP', audience: 'STAFF', staffRoles: ['MANAGER'], module: 'clientAuth',
    subject: 'New company sign-up awaiting approval: {{companyName}}',
    html: `<p>Hello {{recipientName}},</p>
<p>A new company has registered on the Al Khadim client portal and is waiting for approval.</p>
${rows([['Company', '<strong>{{companyName}}</strong>'], ['Contact person', '{{contactPerson}}'], ['Email', '{{email}}'], ['Phone', '{{phone}}'], ['City', '{{city}}']])}
<p>Please review the company details and approve or reject the registration.</p>
${button('{{adminUrl}}', 'Review company')}`,
  },
  {
    name: 'Application received — thank the candidate (optional)',
    description: 'Optional: confirms receipt of a website job application. The welcome email after approval is already sent from code, so this only covers the moment of applying.',
    trigger: 'CANDIDATE_REGISTERED', audience: 'SUBJECT', module: 'registrations',
    subject: 'We have received your application, {{firstName}}',
    html: `<p>Dear {{firstName}},</p>
<p>Thank you for applying with Al Khadim. We have received your details and CV.</p>
<p>Our recruitment team reviews every application carefully. If your profile matches a current or upcoming opportunity, we will contact you directly.</p>
<p>In the meantime, you can browse open positions on our website.</p>
${button('{{appUrl}}/careers', 'View open positions')}
${signoff('Recruitment Team')}`,
  },
];

async function main() {
  let created = 0, refreshed = 0, kept = 0;
  for (const s of SEEDS) {
    const existing = await prisma.emailAutomation.findFirst({ where: { name: s.name } });
    const data = {
      name: s.name, description: s.description, trigger: s.trigger, audience: s.audience,
      staffRoles: s.staffRoles || [], delayMinutes: s.delayMinutes || 0, module: s.module,
      sendOnce: s.sendOnce ?? true, conditions: s.conditions || {}, subject: s.subject, html: s.html.trim(),
    };
    if (!existing) {
      await prisma.emailAutomation.create({ data: { ...data, isActive: false } });
      created++;
    } else if (force) {
      await prisma.emailAutomation.update({ where: { id: existing.id }, data });
      refreshed++;
    } else {
      kept++;
    }
  }
  console.log(`Email automations: ${created} created, ${refreshed} refreshed, ${kept} already present (all new rules are OFF).`);
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
