/**
 * Demo mailbox data for /mail (part of scripts/seed-demo.ts; also runnable on its own):
 *
 *   npx tsx scripts/seed-demo-mail.ts        (needs the demo users from seed-demo.ts)
 *
 * Two demo accounts owned by admin.demo@example.com (provider "demo": never synced, no
 * server; actions only change the database and sends go to the JSON transport), their
 * folders, ~120 messages across categories / threads / attachments (metadata only), and a
 * few labels. Ids all start with `demo_`, inserts use skipDuplicates (idempotent) and only
 * reserved example domains are used. Removed by scripts/seed-demo-clean.ts.
 */
import 'dotenv/config';
import { prisma } from '@/lib/prisma';
import { threadIdFor } from '@/server/mail/util';

const P = 'demo_';
const DAY = 86_400_000;

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
const rnd = (k: string) => (hash(k) % 10_000) / 10_000;

type Who = { name: string; email: string };
interface Spec {
  key: string;
  acc: 'work' | 'sales';
  folder?: 'inbox' | 'archive' | 'junk' | 'trash' | 'clients';
  category: 'primary' | 'updates' | 'promotions' | 'social' | 'notifications';
  from: Who;
  subject: string;
  body: string[]; // paragraphs of the first message
  replies?: { mine: boolean; body: string[]; hoursAfter: number }[];
  daysAgo: number;
  hour?: number;
  attachments?: { filename: string; contentType: string; size: number }[];
  flagged?: boolean; pinned?: boolean; labels?: string[]; priority?: 'high' | 'normal' | 'low';
  unsubscribe?: boolean; snoozeDays?: number; read?: boolean;
}

const ME_WORK: Who = { name: 'Omar Siddiqui', email: 'admin.demo@example.com' };
const ME_SALES: Who = { name: 'Al Khadim Sales', email: 'sales@example.com' };

function html(paras: string[], sign?: string) {
  const p = paras.map((x) => `<p>${x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`).join('');
  return `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1f2937">${p}${sign ? `<p style="color:#6b7280">${sign}</p>` : ''}</div>`;
}

export async function seedDemoMail(log: (...a: any[]) => void = console.log) {
  const owner = await prisma.user.findUnique({ where: { id: `${P}usr_admin` } });
  if (!owner) throw new Error('Demo user admin.demo@example.com not found: run scripts/seed-demo.ts first.');

  // CRM people so the reading pane's CRM chip has matches.
  const clients = await prisma.client.findMany({ where: { id: { startsWith: P } }, orderBy: { id: 'asc' }, take: 6, select: { companyName: true, contactPerson: true, email: true } });
  const cand = await prisma.candidate.findMany({ where: { id: { startsWith: P } }, orderBy: { id: 'asc' }, take: 3, select: { firstName: true, lastName: true, email: true } });
  const cli = (i: number, fallback: Who): Who => (clients[i] ? { name: clients[i].contactPerson, email: clients[i].email.toLowerCase() } : fallback);
  const co = (i: number, fallback: string) => clients[i]?.companyName || fallback;
  const cnd = (i: number, fallback: Who): Who => (cand[i] ? { name: `${cand[i].firstName} ${cand[i].lastName}`, email: cand[i].email.toLowerCase() } : fallback);

  /* ── accounts & folders ─────────────────────────────────────────────── */
  const accounts = [
    { id: `${P}mailacc_work`, email: ME_WORK.email, displayName: ME_WORK.name, color: '#C3A16A', isDefault: true, signatureHtml: '<p>Best regards,<br><strong>Omar Siddiqui</strong><br>Managing Director · Al Khadim (demo)</p>' },
    { id: `${P}mailacc_sales`, email: ME_SALES.email, displayName: ME_SALES.name, color: '#2563eb', isDefault: false, signatureHtml: '<p>Kind regards,<br>Sales Team · Al Khadim (demo)</p>' },
  ];
  const r1 = await prisma.mailAccount.createMany({
    skipDuplicates: true,
    data: accounts.map((a) => ({
      ...a, userId: owner.id, provider: 'demo', authType: 'password', imapHost: 'imap.example.com', imapPort: 993, imapSecure: true,
      smtpHost: 'smtp.example.com', smtpPort: 465, smtpSecure: 'ssl', username: a.email, secretSealed: 'demo-no-credentials',
      status: 'active', lastSyncAt: new Date(), createdAt: new Date(Date.now() - 40 * DAY),
    })),
  });
  const FOLDERS: [string, string, string | null][] = [
    ['inbox', 'INBOX', 'inbox'], ['sent', 'Sent', 'sent'], ['drafts', 'Drafts', 'drafts'], ['archive', 'Archive', 'archive'],
    ['junk', 'Spam', 'junk'], ['trash', 'Trash', 'trash'],
  ];
  const folderRows: any[] = [];
  for (const k of ['work', 'sales'] as const) {
    for (const [key, name, use] of FOLDERS) folderRows.push({ id: `${P}mailfld_${k}_${key}`, accountId: `${P}mailacc_${k}`, path: name, name, delimiter: '/', specialUse: use, uidValidity: BigInt(1), uidNext: BigInt(1000) });
  }
  folderRows.push({ id: `${P}mailfld_work_clients`, accountId: `${P}mailacc_work`, path: 'Clients', name: 'Clients', delimiter: '/', specialUse: null, uidValidity: BigInt(1), uidNext: BigInt(1000) });
  const r2 = await prisma.mailFolder.createMany({ skipDuplicates: true, data: folderRows });

  const r3 = await prisma.mailLabel.createMany({
    skipDuplicates: true,
    data: [['Clients', '#C3A16A'], ['Recruitment', '#2563eb'], ['Urgent', '#dc2626'], ['Finance', '#16a34a']].map(([name, color], i) => ({ id: `${P}maillbl_${i + 1}`, userId: owner.id, name, color })),
  });

  /* ── message specs ──────────────────────────────────────────────────── */
  const specs: Spec[] = [
    { key: 'mp1', acc: 'work', category: 'primary', from: cli(0, { name: 'Layla Haddad', email: 'layla.haddad@example.com' }), daysAgo: 0, hour: 9, priority: 'high', flagged: true, labels: ['Clients', 'Urgent'],
      subject: 'Manpower requirement: 25 cleaners for the Q1 contract', attachments: [{ filename: 'Q1_Manpower_Requirement.pdf', contentType: 'application/pdf', size: 248_310 }],
      body: [`Dear Omar,`, `Following our call, ${co(0, 'our company')} needs 25 cleaners and 3 supervisors from 1 February for the Q1 facilities contract. Please share your proposal with monthly rates, visa and accommodation terms by Thursday.`, `The detailed requirement is attached.`, `Thanks,\n${cli(0, { name: 'Layla Haddad', email: '' }).name}`],
      replies: [{ mine: true, hoursAfter: 2, body: ['Dear Layla,', 'Thank you for the requirement. We will send the proposal by Wednesday evening, including a mobilisation plan.', 'Best regards,\nOmar'] },
        { mine: false, hoursAfter: 5, body: ['Great, thank you. Please also include the uniform and PPE costs as a separate line.'] }] },
    { key: 'mp2', acc: 'work', category: 'primary', from: cli(1, { name: 'Rashid Al Mansoori', email: 'rashid.mansoori@example.org' }), daysAgo: 1, hour: 11, labels: ['Clients'],
      subject: 'Renewal of the security staffing agreement',
      body: ['Hi Omar,', `Our agreement with you ends next month. Management at ${co(1, 'our company')} would like to renew for another 12 months, ideally with the same team.`, 'Could we meet next week to review the rates?', 'Regards,\nRashid'],
      replies: [{ mine: true, hoursAfter: 3, body: ['Hi Rashid,', 'Happy to renew. Tuesday 10:00 or Wednesday 14:00 at your office both work for me.', 'Omar'] }] },
    { key: 'mp3', acc: 'work', category: 'primary', from: { name: 'Hannah Clarke', email: 'hannah.clarke@example.net' }, daysAgo: 0, hour: 8, read: false,
      subject: 'Introduction: hospitality group expanding in Abu Dhabi',
      body: ['Hello Omar,', 'A colleague recommended Al Khadim. We are opening two hotels in Abu Dhabi in spring and will need around 60 housekeeping and F&B staff.', 'Would you have 30 minutes this week for a call?', 'Best,\nHannah Clarke\nHR Director'] },
    { key: 'mp4', acc: 'work', category: 'primary', from: cnd(0, { name: 'Arjun Pillai', email: 'arjun.pillai@example.com' }), daysAgo: 2, hour: 15, labels: ['Recruitment'],
      subject: 'Re: Interview for Senior Electrician position', attachments: [{ filename: 'Updated_CV.pdf', contentType: 'application/pdf', size: 182_004 }, { filename: 'Trade_Certificate.jpg', contentType: 'image/jpeg', size: 690_112 }],
      body: ['Dear Sir,', 'Thank you for the interview invitation. I confirm I can attend on Sunday at 11 AM. Please find my updated CV and trade certificate attached.', 'Regards'] },
    { key: 'mp5', acc: 'work', category: 'primary', from: { name: 'Fatima Noor', email: 'fatima.noor@example.com' }, daysAgo: 3, hour: 10, pinned: true,
      subject: 'Board meeting agenda: please review before Sunday', attachments: [{ filename: 'Board_Agenda_Draft.docx', contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 54_220 }],
      body: ['Omar,', 'Attached is the draft agenda for the board meeting. Please add your operations update and the hiring forecast for Q1.', 'Thanks,\nFatima'],
      replies: [{ mine: true, hoursAfter: 20, body: ['Thanks Fatima, I added the operations update (section 4) and the Q1 hiring forecast.'] }, { mine: false, hoursAfter: 22, body: ['Perfect, thank you!'] }] },
    { key: 'mp6', acc: 'work', category: 'primary', from: cli(2, { name: 'Sanjay Mehta', email: 'sanjay.mehta@example.org' }), daysAgo: 4, hour: 13, labels: ['Clients', 'Finance'],
      subject: 'Query on invoice for November services',
      body: ['Hello,', 'We noticed the November invoice includes overtime for 12 staff on the 28th. Our records show 9. Could you check the timesheets and send a corrected invoice if needed?', 'Thanks,\nSanjay'],
      replies: [{ mine: true, hoursAfter: 4, body: ['Hi Sanjay,', 'You are right: 3 staff were logged twice. A credit note for the difference will follow today.', 'Omar'] }] },
    { key: 'mp7', acc: 'work', category: 'primary', from: { name: 'Youssef Karim', email: 'youssef.karim@example.net' }, daysAgo: 5, hour: 16,
      subject: 'Visa quota update for January',
      body: ['Dear Omar,', 'The new visa quota for January has been approved: 40 work permits. The applications can be submitted from Monday.', 'Kind regards,\nYoussef\nPRO Services'] },
    { key: 'mp8', acc: 'work', category: 'primary', from: { name: 'Grace Dela Cruz', email: 'hr.demo@example.com' }, daysAgo: 1, hour: 17, read: false,
      subject: 'Leave plan for the holiday season',
      body: ['Hi Omar,', 'Sharing the leave plan for the holiday season. Coverage is fine for all client sites except the Marina site on 31 December. Can we approve two extra relief staff?', 'Grace'] },
    { key: 'mp9', acc: 'work', category: 'primary', from: { name: 'Priya Nair', email: 'custom.demo@example.com' }, daysAgo: 6, hour: 9,
      subject: 'Shortlist for the warehouse supervisor role', labels: ['Recruitment'], attachments: [{ filename: 'Shortlist_Warehouse_Supervisor.xlsx', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 31_880 }],
      body: ['Hi Omar,', 'Attached is the shortlist of 6 candidates for the warehouse supervisor role. Three have forklift licences. Shall I schedule interviews for next week?', 'Priya'],
      replies: [{ mine: true, hoursAfter: 1, body: ['Yes please, go ahead with the top four.'] }] },
    { key: 'mp10', acc: 'work', category: 'primary', from: { name: 'Daniel Brooks', email: 'daniel.brooks@example.org' }, daysAgo: 8, hour: 12, folder: 'clients', labels: ['Clients'],
      subject: 'Site visit feedback: Jebel Ali warehouse',
      body: ['Omar,', 'Thank you for arranging the site visit. The team was impressed with the supervisors. One request: please make sure all staff carry their ID badges at all times.', 'Daniel'] },
    { key: 'mp11', acc: 'work', category: 'primary', from: { name: 'Mariam Saeed', email: 'mariam.saeed@example.com' }, daysAgo: 9, hour: 14, folder: 'clients', labels: ['Clients'],
      subject: 'Purchase order for additional drivers', attachments: [{ filename: 'PO-88213.pdf', contentType: 'application/pdf', size: 96_400 }],
      body: ['Dear Al Khadim team,', 'Please find attached PO-88213 for 4 additional drivers from the 15th.', 'Regards,\nMariam'] },
    { key: 'mp12', acc: 'work', category: 'primary', from: { name: 'Ahmed Farouk', email: 'ahmed.farouk@example.net' }, daysAgo: 0, hour: 7, read: false, snoozeDays: 2,
      subject: 'Reminder: trade licence renewal documents',
      body: ['Hi Omar,', 'Just a reminder that the trade licence renewal is due at the end of the month. I still need the signed MOA copy.', 'Ahmed'] },
    { key: 'mp13', acc: 'work', category: 'primary', from: { name: 'Sophie Laurent', email: 'sophie.laurent@example.org' }, daysAgo: 12, hour: 10, folder: 'archive',
      subject: 'Thank you for the smooth onboarding',
      body: ['Dear Omar,', 'A short note to thank your team for the smooth onboarding of our reception staff. Everything went exactly as planned.', 'Warm regards,\nSophie'] },
    { key: 'mp14', acc: 'work', category: 'primary', from: { name: 'Imran Qureshi', email: 'accountant.demo@example.com' }, daysAgo: 2, hour: 9, labels: ['Finance'], flagged: true,
      subject: 'Payroll approval needed by Thursday',
      body: ['Omar,', 'December payroll is ready for approval in the system: AED 1,284,500 for 412 employees. Please approve by Thursday so the WPS file goes out on time.', 'Imran'] },

    // updates
    { key: 'up1', acc: 'work', category: 'updates', from: { name: 'CloudHost Billing', email: 'billing@example.net' }, daysAgo: 1, hour: 6, attachments: [{ filename: 'Invoice_CH-2291.pdf', contentType: 'application/pdf', size: 61_200 }],
      subject: 'Your invoice CH-2291 is available', body: ['Hello,', 'Your invoice CH-2291 for AED 1,250.00 is now available. Payment will be charged to the card on file on the 20th.', 'CloudHost Billing'] },
    { key: 'up2', acc: 'work', category: 'updates', from: { name: 'Office Supplies Co.', email: 'orders@example.com' }, daysAgo: 3, hour: 12,
      subject: 'Order #4471 has shipped', body: ['Good news! Your order #4471 (printer paper, toner x4) has shipped and will arrive tomorrow between 9 AM and 1 PM.'] },
    { key: 'up3', acc: 'work', category: 'updates', from: { name: 'Emirates Business Bank', email: 'statements@example.org' }, daysAgo: 6, hour: 5, attachments: [{ filename: 'Statement_November.pdf', contentType: 'application/pdf', size: 312_900 }],
      subject: 'Your November account statement', body: ['Dear customer,', 'Your statement for November is attached. This is an automated message.'] },
    { key: 'up4', acc: 'work', category: 'updates', from: { name: 'Skyways Travel', email: 'bookings@example.net' }, daysAgo: 10, hour: 18,
      subject: 'Booking confirmation: DXB → LHR, 12 January', body: ['Your booking is confirmed.', 'Flight SK 107, Dubai (DXB) to London (LHR), 12 January 08:45. Booking reference QX7P2L.'] },
    { key: 'up5', acc: 'work', category: 'updates', from: { name: 'Fleet Services', email: 'service@example.com' }, daysAgo: 13, hour: 11,
      subject: 'Payment receipt for vehicle maintenance', body: ['Thank you for your payment of AED 3,480.00 for the maintenance of 3 vehicles. Receipt number FS-10982.'] },
    { key: 'up6', acc: 'work', category: 'updates', from: { name: 'Telecom Business', email: 'ebill@example.org' }, daysAgo: 17, hour: 7, read: true,
      subject: 'Your bill for December is ready', body: ['Your monthly bill of AED 2,145.70 is ready. Auto-pay is enabled.'] },

    // promotions
    ...['Year-end offer: 30% off office furniture', 'Webinar: Hiring trends in the GCC for 2027', 'New: smart attendance terminals for your sites', 'Last chance: early-bird tickets for the HR Summit', 'Our winter catalogue is here', 'Upgrade your fleet with zero-interest financing'].map((s, i): Spec => ({
      key: `pr${i + 1}`, acc: i % 3 === 2 ? 'sales' : 'work', category: 'promotions', unsubscribe: true, daysAgo: 1 + i * 3, hour: 10 + (i % 5),
      from: [{ name: 'Workspace Store', email: 'offers@example.com' }, { name: 'GCC HR Insights', email: 'newsletter@example.org' }, { name: 'TimeTrack Systems', email: 'hello@example.net' }, { name: 'HR Summit', email: 'events@example.com' }, { name: 'Uniforms & More', email: 'news@example.org' }, { name: 'AutoLease', email: 'promo@example.net' }][i],
      subject: s, body: [s + '.', 'Discover what is new this month and get exclusive offers for business customers.', 'You are receiving this because you subscribed. Unsubscribe at any time.'], read: i > 1,
    })),

    // social
    { key: 'so1', acc: 'work', category: 'social', from: { name: 'LinkedIn', email: 'messages-noreply@example.net' }, daysAgo: 0, hour: 6, read: false,
      subject: 'Hannah Clarke wants to connect', body: ['Hannah Clarke, HR Director, would like to join your professional network.'] },
    { key: 'so2', acc: 'work', category: 'social', from: { name: 'LinkedIn', email: 'messages-noreply@example.net' }, daysAgo: 4, hour: 19,
      subject: 'Your post was viewed 1,204 times', body: ['Your post about hiring 40 drivers reached 1,204 people this week.'] },
    { key: 'so3', acc: 'sales', category: 'social', from: { name: 'Business Network', email: 'notify@example.org' }, daysAgo: 7, hour: 9,
      subject: 'New comment on your company page', body: ['Someone commented on your company page: "Great team, highly recommended!"'] },

    // notifications
    { key: 'no1', acc: 'work', category: 'notifications', from: { name: 'Security', email: 'no-reply@example.com' }, daysAgo: 0, hour: 5, read: false,
      subject: 'New sign-in to your account from Chrome on Windows', body: ['We noticed a new sign-in to your account. If this was you, you can ignore this message.'] },
    { key: 'no2', acc: 'work', category: 'notifications', from: { name: 'Calendar', email: 'calendar-notification@example.com' }, daysAgo: 1, hour: 7,
      subject: 'Reminder: Client review with Rashid, Tuesday 10:00', body: ['This is a reminder for the event "Client review" on Tuesday at 10:00.'] },
    { key: 'no3', acc: 'work', category: 'notifications', from: { name: 'Shared Drive', email: 'drive-shares-noreply@example.net' }, daysAgo: 5, hour: 14,
      subject: 'Fatima Noor shared "Q1 Budget.xlsx" with you', body: ['Fatima Noor shared a spreadsheet with you: Q1 Budget.xlsx.'] },
    { key: 'no4', acc: 'sales', category: 'notifications', from: { name: 'Website Forms', email: 'noreply@example.org' }, daysAgo: 0, hour: 10, read: false,
      subject: 'New enquiry from the website contact form', body: ['A new enquiry was submitted: "We need 10 security guards for an event in Dubai Marina on 3 January."'] },
    { key: 'no5', acc: 'sales', category: 'notifications', from: { name: 'Website Forms', email: 'noreply@example.org' }, daysAgo: 2, hour: 15,
      subject: 'New enquiry from the website contact form', body: ['A new enquiry was submitted: "Please send rates for housekeeping staff on monthly contract."'] },

    // sales inbox
    { key: 'sa1', acc: 'sales', category: 'primary', from: cli(3, { name: 'Khalid Ibrahim', email: 'khalid.ibrahim@example.com' }), daysAgo: 0, hour: 11, read: false, priority: 'high',
      subject: 'Request for quotation: event staff for 3 January', attachments: [{ filename: 'Event_Brief.pdf', contentType: 'application/pdf', size: 140_380 }],
      body: ['Hello sales team,', 'We are organising a corporate event for 800 guests on 3 January and need 20 ushers, 10 security guards and 6 cleaners. Can you quote by Sunday?', 'Khalid'] },
    { key: 'sa2', acc: 'sales', category: 'primary', from: cli(4, { name: 'Nour El-Din', email: 'nour.eldin@example.org' }), daysAgo: 1, hour: 14,
      subject: 'Follow-up on the facilities management proposal',
      body: ['Hi,', 'We reviewed the proposal. Could you clarify whether the rates include the supervisors’ transport?', 'Best,\nNour'],
      replies: [{ mine: true, hoursAfter: 2, body: ['Hi Nour,', 'Yes, transport for supervisors is included. Transport for the rest of the team is optional (AED 180 per person per month).', 'Kind regards,\nSales Team'] },
        { mine: false, hoursAfter: 26, body: ['Thanks, that is clear. We will confirm by the end of the week.'] }] },
    { key: 'sa3', acc: 'sales', category: 'primary', from: { name: 'Olivia Turner', email: 'olivia.turner@example.net' }, daysAgo: 3, hour: 9,
      subject: 'Catering staff for a 6-month project', body: ['Hello,', 'We need 15 catering assistants for a 6-month project in Al Quoz starting February. What are your monthly rates?', 'Olivia'] },
    { key: 'sa4', acc: 'sales', category: 'primary', from: cli(5, { name: 'Victor Huang', email: 'victor.huang@example.com' }), daysAgo: 5, hour: 16, flagged: true,
      subject: 'Signed contract attached', attachments: [{ filename: 'Signed_Service_Agreement.pdf', contentType: 'application/pdf', size: 512_330 }],
      body: ['Please find the signed service agreement attached. Looking forward to working with you.', 'Victor'] },
    { key: 'sa5', acc: 'sales', category: 'primary', from: { name: 'Aisha Rahman', email: 'aisha.rahman@example.org' }, daysAgo: 8, hour: 12, folder: 'archive',
      subject: 'Not proceeding this quarter', body: ['Thank you for the proposal. We have decided not to proceed this quarter, but will reach out in Q2.'] },
    { key: 'sa6', acc: 'sales', category: 'primary', from: { name: 'Mohammed Al Zaabi', email: 'm.alzaabi@example.com' }, daysAgo: 11, hour: 10,
      subject: 'Meeting notes from Tuesday', body: ['Attaching the notes from our meeting. Key points: 3-month trial, 12 staff, start 1 March.'], attachments: [{ filename: 'Meeting_Notes.docx', contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 22_400 }] },

    // spam / trash
    { key: 'sp1', acc: 'work', category: 'promotions', folder: 'junk', from: { name: 'Prize Center', email: 'winner@example.net' }, daysAgo: 2, hour: 3, subject: 'You have won a luxury car!!!', body: ['Claim your prize now by sending your bank details.'] },
    { key: 'sp2', acc: 'work', category: 'promotions', folder: 'junk', from: { name: 'SEO Experts', email: 'seo@example.org' }, daysAgo: 6, hour: 4, subject: 'Rank #1 on search engines in 7 days', body: ['Guaranteed first page ranking. Reply for a free audit.'] },
    { key: 'sp3', acc: 'sales', category: 'promotions', folder: 'junk', from: { name: 'Crypto Desk', email: 'invest@example.net' }, daysAgo: 4, hour: 2, subject: 'Double your investment today', body: ['Limited offer. Act now.'] },
    { key: 'tr1', acc: 'work', category: 'promotions', folder: 'trash', from: { name: 'Gadget Hub', email: 'deals@example.com' }, daysAgo: 9, hour: 11, subject: 'Flash sale: headphones', body: ['Flash sale today only.'], read: true },
    { key: 'tr2', acc: 'sales', category: 'notifications', folder: 'trash', from: { name: 'Website Forms', email: 'noreply@example.org' }, daysAgo: 14, hour: 9, subject: 'Test enquiry (please ignore)', body: ['This is a test submission.'], read: true },
  ];

  // Older inbox filler so the list scrolls (seen, primary/updates mix).
  const FILLER = [
    ['Weekly site report', 'Attached is the weekly report for all client sites. No incidents this week.'],
    ['Uniform order confirmation', 'Your order of 120 uniforms is confirmed for delivery next Monday.'],
    ['Training schedule for new joiners', 'The induction training for 18 new joiners is scheduled for Sunday at 8 AM.'],
    ['Medical tests booked', 'Medical tests for 12 new employees are booked for Wednesday.'],
    ['Accommodation inspection results', 'The accommodation inspection passed with minor remarks (fire extinguisher tags).'],
    ['Overtime summary for approval', 'Please approve the overtime summary for the Marina site (64 hours).'],
    ['New client onboarding checklist', 'Here is the onboarding checklist for the new logistics client.'],
    ['Insurance renewal quote', 'The group medical insurance renewal quote is AED 412,000 for the coming year.'],
  ];
  const people: Who[] = [
    { name: 'Operations Desk', email: 'operations.demo@example.com' }, { name: 'Ravi Shankar', email: 'ravi.shankar@example.org' },
    { name: 'Elena Petrova', email: 'elena.petrova@example.net' }, { name: 'Tariq Hussain', email: 'tariq.hussain@example.com' },
  ];
  for (let i = 0; i < 61; i++) {
    const [s, b] = FILLER[i % FILLER.length];
    const acc = i % 4 === 3 ? 'sales' : 'work';
    specs.push({ key: `fi${i + 1}`, acc, category: i % 5 === 4 ? 'updates' : 'primary', from: people[i % people.length], daysAgo: 4 + Math.floor(i * 0.45), hour: 8 + (i % 9),
      subject: i >= FILLER.length ? `${s} (${`#${Math.floor(i / FILLER.length) + 1}`})` : s, body: ['Hi,', b, 'Thanks'], read: true,
      ...(i % 7 === 0 ? { attachments: [{ filename: `${s.replace(/\W+/g, '_')}.pdf`, contentType: 'application/pdf', size: 80_000 + i * 1000 }] } : {}) });
  }

  /* ── build rows ─────────────────────────────────────────────────────── */
  const now = Date.now();
  const rows: any[] = [];
  const uidSeq: Record<string, number> = {};
  const nextUid = (fid: string) => (uidSeq[fid] = (uidSeq[fid] || 100) + 1);
  const mk = (o: { key: string; acc: 'work' | 'sales'; folderKey: string; from: Who; to: Who[]; subject: string; date: Date; body: string[]; sign?: string;
    root: string; mid: string; inReplyTo?: string; refs?: string[]; seen: boolean; s: Spec; first: boolean }) => {
    const fid = `${P}mailfld_${o.acc}_${o.folderKey}`;
    const text = o.body.join('\n\n');
    const atts = o.first ? (o.s.attachments || []).map((a, i) => ({ id: `a${i + 1}`, ...a, inline: false })) : [];
    rows.push({
      id: `${P}mailmsg_${o.key}`, accountId: `${P}mailacc_${o.acc}`, folderId: fid, uid: BigInt(nextUid(fid)), messageId: o.mid, threadId: threadIdFor(o.root),
      inReplyTo: o.inReplyTo || null, references: o.refs?.length ? o.refs.join(' ') : null, subject: o.subject, fromName: o.from.name, fromEmail: o.from.email,
      to: o.to, cc: [], bcc: [], replyTo: [], date: o.date, snippet: text.replace(/\s+/g, ' ').slice(0, 200), size: 2000 + text.length + atts.reduce((s, a) => s + a.size, 0),
      hasAttachments: atts.length > 0, attachments: atts, bodyHtml: html(o.body, o.sign), bodyText: text, bodyFetchedAt: new Date(),
      seen: o.seen, flagged: !!o.s.flagged && o.first, answered: false, draft: false, category: o.folderKey === 'sent' ? 'primary' : o.s.category,
      priority: o.s.priority || (o.s.category === 'primary' ? 'normal' : 'low'), labels: o.s.labels || [], snoozedUntil: o.s.snoozeDays && o.first ? new Date(now + o.s.snoozeDays * DAY) : null,
      pinned: !!o.s.pinned && o.first, listUnsubscribe: o.s.unsubscribe ? '<mailto:unsubscribe@example.com>, <https://example.com/unsubscribe>' : null,
      createdAt: o.date,
    });
  };

  for (const s of specs) {
    const me = s.acc === 'work' ? ME_WORK : ME_SALES;
    const base = new Date(now - s.daysAgo * DAY);
    base.setUTCHours((s.hour ?? 10) - 4, Math.floor(rnd(s.key) * 59), 0, 0);
    if (base.getTime() > now) base.setTime(now - (1 + Math.floor(rnd(s.key + 'm') * 50)) * 60_000);
    const root = `<demo-${s.key}-0@${s.from.email.split('@')[1]}>`;
    const folderKey = s.folder || 'inbox';
    const recent = s.daysAgo <= 1;
    const seen = s.read ?? !(recent && rnd(s.key + 'seen') < 0.7);
    mk({ key: `${s.key}_0`, acc: s.acc, folderKey, from: s.from, to: [me], subject: s.subject, date: base, body: s.body, root, mid: root, seen, s, first: true });
    let prevIds = [root];
    (s.replies || []).forEach((r, i) => {
      const d = new Date(base.getTime() + r.hoursAfter * 3600_000);
      if (d.getTime() > now) return;
      const mid = `<demo-${s.key}-${i + 1}@${(r.mine ? me : s.from).email.split('@')[1]}>`;
      mk({ key: `${s.key}_${i + 1}`, acc: s.acc, folderKey: r.mine ? 'sent' : folderKey, from: r.mine ? me : s.from, to: [r.mine ? s.from : me],
        subject: s.subject.startsWith('Re:') ? s.subject : `Re: ${s.subject}`, date: d, body: r.body, root, mid, inReplyTo: prevIds[prevIds.length - 1], refs: [...prevIds],
        seen: r.mine ? true : (s.read ?? !(now - d.getTime() < DAY && rnd(s.key + i) < 0.7)), s: { ...s, attachments: [] }, first: false });
      prevIds = [...prevIds, mid];
    });
    // answered flag on messages I replied to
    if (s.replies?.some((r) => r.mine)) for (const row of rows) if (row.threadId === threadIdFor(root) && row.fromEmail !== me.email) row.answered = true;
  }

  // Sent-only messages (new conversations I started) and drafts.
  const SENT_ONLY: [string, 'work' | 'sales', Who, string, string[], number][] = [
    ['se1', 'work', { name: 'Hannah Clarke', email: 'hannah.clarke@example.net' }, 'Call on Thursday', ['Hi Hannah,', 'Thank you for reaching out. Thursday at 11:00 works well; I will send an invite.', 'Best regards,\nOmar'], 0],
    ['se2', 'work', { name: 'Youssef Karim', email: 'youssef.karim@example.net' }, 'Documents for the visa applications', ['Dear Youssef,', 'Please find the list of 40 candidates for the January visa quota. Passports will follow tomorrow.', 'Regards,\nOmar'], 4],
    ['se3', 'sales', { name: 'Olivia Turner', email: 'olivia.turner@example.net' }, 'Re: Catering staff for a 6-month project', ['Hi Olivia,', 'Thank you for your enquiry. Our monthly rate for catering assistants is AED 3,150 per person, all-inclusive. Proposal attached.', 'Kind regards,\nSales Team'], 2],
    ['se4', 'sales', { name: 'Khalid Ibrahim', email: 'khalid.ibrahim@example.com' }, 'Introduction: Al Khadim event staffing', ['Dear Khalid,', 'As discussed, here is a short introduction to our event staffing services.', 'Kind regards,\nSales Team'], 12],
  ];
  for (const [key, acc, to, subject, body, daysAgo] of SENT_ONLY) {
    const me = acc === 'work' ? ME_WORK : ME_SALES;
    const d = new Date(now - daysAgo * DAY - 3 * 3600_000);
    const mid = `<demo-${key}@example.com>`;
    mk({ key, acc, folderKey: 'sent', from: me, to: [to], subject, date: d, body, root: mid, mid, seen: true, s: { key, acc, category: 'primary', from: me, subject, body, daysAgo }, first: true });
  }
  const DRAFTS: [string, 'work' | 'sales', Who[], string, string[]][] = [
    ['dr1', 'work', [{ name: 'Fatima Noor', email: 'fatima.noor@example.com' }], 'Q1 hiring plan (draft)', ['Fatima,', 'Here is my first take on the Q1 hiring plan: 60 cleaners, 25 security guards, 12 drivers…']],
    ['dr2', 'work', [], 'Price revision letter', ['Dear valued client,', 'From 1 March our rates will be revised as follows:']],
    ['dr3', 'sales', [{ name: 'Nour El-Din', email: 'nour.eldin@example.org' }], 'Re: Follow-up on the facilities management proposal', ['Hi Nour,', 'Just checking whether you had a chance to review…']],
  ];
  for (const [key, acc, to, subject, body] of DRAFTS) {
    const me = acc === 'work' ? ME_WORK : ME_SALES;
    const d = new Date(now - (1 + Math.floor(rnd(key) * 3)) * DAY);
    const mid = `<demo-${key}@example.com>`;
    mk({ key, acc, folderKey: 'drafts', from: me, to, subject, date: d, body, root: mid, mid, seen: true, s: { key, acc, category: 'primary', from: me, subject, body, daysAgo: 1 }, first: true });
    rows[rows.length - 1].draft = true;
  }

  let inserted = 0;
  for (let i = 0; i < rows.length; i += 200) inserted += (await prisma.mailMessage.createMany({ data: rows.slice(i, i + 200), skipDuplicates: true })).count;
  log(`   mail: ${r1.count} accounts, ${r2.count} folders, ${r3.count} labels, ${inserted}/${rows.length} messages inserted (0 = already present)`);
  return { accounts: r1.count, folders: r2.count, labels: r3.count, messages: inserted, total: rows.length };
}

// Standalone run: `npx tsx scripts/seed-demo-mail.ts`
if (process.argv[1] && /seed-demo-mail\.ts$/.test(process.argv[1])) {
  seedDemoMail()
    .then(async () => { await prisma.$disconnect(); process.exit(0); })
    .catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
}
