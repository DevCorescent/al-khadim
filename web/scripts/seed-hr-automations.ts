/**
 * Seeds starter HR email automations (contract ending, probation ending,
 * full document-expiry watch). Every rule is created INACTIVE — an admin
 * reviews the copy and switches it on in Admin → Emails → Automations.
 *
 *   npx tsx scripts/seed-hr-automations.ts          # create what's missing (matched by name)
 *   npx tsx scripts/seed-hr-automations.ts --force  # also refresh copy of existing rules
 *                                                    # (never changes their on/off state)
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

interface Seed {
  name: string; description: string; trigger: string; audience: 'SUBJECT' | 'STAFF' | 'CUSTOM';
  staffRoles?: string[]; delayMinutes?: number; module: string; sendOnce?: boolean;
  conditions?: Record<string, any>; subject: string; html: string;
}

const SEEDS: Seed[] = [
  {
    name: 'Contract ending — alert HR (60 / 30 / 14 days)',
    description: "Alerts HR and admins as an employee's employment contract approaches its end date, so it can be renewed or the exit planned.",
    trigger: 'CONTRACT_EXPIRING', audience: 'STAFF', staffRoles: ['HR', 'ADMIN'], module: 'employees',
    conditions: { daysBefore: [60, 30, 14] },
    subject: 'Contract for {{employeeName}} ends in {{daysLeft}} days ({{contractEnd}})',
    html: `<p>Hello {{recipientName}},</p>
<p>The employment contract below is approaching its end date. Please decide whether to renew it or begin the exit process.</p>
${rows([['Employee', '{{employeeName}} ({{employeeCode}})'], ['Designation', '{{designation}}'], ['Client / site', '{{clientName}}'], ['Contract type', '{{contractType}}'], ['Contract end', '<strong>{{contractEnd}}</strong>'], ['Days left', '<strong>{{daysLeft}}</strong>']])}
<p>Renewing in good time avoids gaps in the employee's work permit and visa status.</p>
${button('{{adminUrl}}', 'Open employee record')}
${note('Automated alert from the Al Khadim admin portal.')}`,
  },
  {
    name: 'Probation ending — alert HR (14 / 7 days)',
    description: "Reminds HR and admins to confirm or extend an employee's probation before it ends.",
    trigger: 'PROBATION_ENDING', audience: 'STAFF', staffRoles: ['HR', 'ADMIN'], module: 'employees',
    conditions: { daysBefore: [14, 7] },
    subject: 'Probation for {{employeeName}} ends on {{probationEnd}}',
    html: `<p>Hello {{recipientName}},</p>
<p>The probation period for the employee below ends soon. Please complete their probation review and record the decision (confirm, extend or end employment).</p>
${rows([['Employee', '{{employeeName}} ({{employeeCode}})'], ['Designation', '{{designation}}'], ['Client / site', '{{clientName}}'], ['Joined', '{{joiningDate}}'], ['Probation ends', '<strong>{{probationEnd}}</strong>'], ['Days left', '<strong>{{daysLeft}}</strong>']])}
${button('{{adminUrl}}', 'Open employee record')}
${note('Tip: add a performance review on the employee page to keep a record of the probation outcome.')}`,
  },
  {
    name: 'Compliance documents expiring — alert HR (all documents, 60 / 30 / 7 days)',
    description: 'Alerts HR when any compliance item expires soon: passport, visa, Emirates ID, labour card, health insurance, medical fitness, driving licence and uploaded documents.',
    trigger: 'DOCUMENT_EXPIRING', audience: 'STAFF', staffRoles: ['HR', 'ADMIN'], module: 'employees',
    conditions: { daysBefore: [60, 30, 7], documents: ['passport', 'visa', 'emiratesId', 'labourCard', 'insurance', 'medical', 'drivingLicense', 'documents'] },
    subject: '{{documentName}} for {{employeeName}} expires in {{daysLeft}} days',
    html: `<p>Hello {{recipientName}},</p>
<p>The following compliance document is approaching its expiry date. Start the renewal now to avoid MOHRE / GDRFA fines or interruption to the employee's work.</p>
${rows([['Employee', '{{employeeName}} ({{employeeCode}})'], ['Designation', '{{designation}}'], ['Document', '<strong>{{documentName}}</strong>'], ['Expiry date', '{{expiryDate}}'], ['Days left', '<strong>{{daysLeft}}</strong>']])}
${button('{{adminUrl}}', 'Open employee documents')}
${note('Mark the item "renewal in progress" in the Compliance centre so the team knows it is being handled.')}`,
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
  console.log(`HR automations: ${created} created, ${refreshed} refreshed, ${kept} already present (all new rules are OFF).`);
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
