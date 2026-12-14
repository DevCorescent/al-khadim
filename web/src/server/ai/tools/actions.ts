/**
 * Proposal ("write") tools. None of these change data: each resolves the records
 * the user named, validates the obvious, and returns a `pendingAction` that the UI
 * shows as a confirm card. Execution happens only through
 * POST /api/ai-assistant/actions/:id/confirm (src/server/ai/pendingActions.ts),
 * which re-checks permissions and runs the existing controller for the operation.
 */
import { prisma } from '@/lib/prisma';
import { AUTOMATION_TRIGGERS } from '../../automation/events';
import { TASK_PRIORITIES, TASK_TYPES as CRM_TASK_TYPES } from '../../crm/constants';
import { ACTION_KINDS, newPendingAction, type PendingField } from '../pendingActions';
import type { AiTool, AiToolResult } from './_registry';
import { ToolError } from './_registry';
import { argDate, day, fullName, resolveCandidate, resolveClient, resolveEmployee, resolveJob, resolveStaff } from './_util';

const TASK_TYPES = [...CRM_TASK_TYPES] as string[];
const PRIORITIES = [...TASK_PRIORITIES] as string[];
const DEAL_STAGES = ['LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'];
const ACTIVITY_TYPES = ['NOTE', 'CALL', 'MEETING', 'EMAIL', 'TASK'];
const RECIPIENT_TYPES = ['CANDIDATES', 'EMPLOYEES', 'CLIENTS', 'CLIENT_USERS', 'USERS'];
const TRIGGER_KEYS = AUTOMATION_TRIGGERS.map((t) => t.key) as string[];
const str = (v: unknown, n = 500) => (v === undefined || v === null ? '' : String(v).trim().slice(0, n));

function proposal(kind: string, summary: string, fields: PendingField[], payload: Record<string, any>, note = ''): AiToolResult {
  const pendingAction = newPendingAction(kind, summary, fields, payload);
  return {
    summary: `PROPOSED (not done yet): ${summary}. The user must review and press "Confirm" on the card before anything happens${note ? ` — ${note}` : ''}. Do not say it has been done.`,
    pendingAction,
  };
}
const perm = (kind: string) => ACTION_KINDS[kind].permission;

const tools: AiTool[] = [
  {
    name: 'proposeCreateTask',
    description: 'Propose a CRM task / follow-up (call, email, meeting, WhatsApp, to-do) optionally linked to a client, deal or candidate and assigned to a staff member. Creates nothing until the user confirms.',
    parameters: {
      type: 'object',
      properties: {
        subject: { type: 'string' },
        type: { type: 'string', enum: TASK_TYPES, description: 'Default CALL' },
        dueDate: { type: 'string', description: 'ISO date/time' },
        priority: { type: 'string', enum: PRIORITIES },
        description: { type: 'string' },
        clientName: { type: 'string' },
        dealTitle: { type: 'string', description: 'Deal title (of that client)' },
        candidateName: { type: 'string' },
        assigneeName: { type: 'string', description: 'Staff member; defaults to the current user' },
      },
      required: ['subject', 'dueDate'],
      additionalProperties: false,
    },
    permission: perm('createTask'), group: 'automate',
    handler: async (args, ctx) => {
      const subject = str(args.subject, 200);
      if (!subject) throw new ToolError('subject is required');
      const due = argDate(args.dueDate, 'dueDate');
      if (!due) throw new ToolError('dueDate is required');
      const types = TASK_TYPES;
      const type = types.includes(String(args.type || '').toUpperCase()) ? String(args.type).toUpperCase() : types[0];
      const client = args.clientName ? await resolveClient(args.clientName) : null;
      let deal: { id: string; title: string } | null = null;
      if (args.dealTitle) {
        const rows = await prisma.deal.findMany({ where: { title: { contains: str(args.dealTitle, 120), mode: 'insensitive' }, ...(client && { clientId: client.id }) }, select: { id: true, title: true }, take: 5 });
        if (rows.length !== 1) throw new ToolError(rows.length ? `Several deals match: ${rows.map((r) => r.title).join('; ')}` : `No deal matches "${args.dealTitle}"`);
        deal = rows[0];
      }
      const candidate = args.candidateName && ctx.can('candidates') ? await resolveCandidate(args.candidateName) : null;
      const assignee = args.assigneeName ? await resolveStaff(args.assigneeName) : null;
      const priority = PRIORITIES.includes(args.priority) ? args.priority : 'MEDIUM';
      const related = [deal?.title, client?.companyName, candidate ? fullName(candidate) : null].filter(Boolean).join(' · ');
      return proposal('createTask', `Create ${type.toLowerCase()} task "${subject}" due ${due.toISOString().slice(0, 16).replace('T', ' ')}${related ? ` for ${related}` : ''}`, [
        { key: 'subject', label: 'Task', value: subject, editable: true, input: 'text' },
        { key: 'type', label: 'Type', value: type, editable: true, input: 'select', options: types },
        { key: 'dueDate', label: 'Due', value: due.toISOString(), editable: true, input: 'datetime' },
        { key: 'priority', label: 'Priority', value: priority, editable: true, input: 'select', options: PRIORITIES },
        { key: 'description', label: 'Details', value: str(args.description, 2000) || null, editable: true, input: 'textarea' },
        { key: 'relatedTo', label: 'Related to', value: related || '—' },
        { key: 'assignee', label: 'Assigned to', value: assignee?.name || ctx.user.name || 'Me' },
      ], { subject, type, dueDate: due.toISOString(), priority, description: str(args.description, 2000), clientId: client?.id || null, dealId: deal?.id || null, candidateId: candidate?.id || null, assignedTo: assignee?.id || null },
      assignee && assignee.id !== ctx.user.id ? 'the assignee will be notified by any "Task assigned" automation' : '');
    },
  },
  {
    name: 'proposeCreateDeal',
    description: 'Propose a new sales deal for an existing client. Creates nothing until the user confirms.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        clientName: { type: 'string' },
        value: { type: 'number', description: 'Deal value in AED' },
        stage: { type: 'string', enum: DEAL_STAGES },
        expectedCloseDate: { type: 'string', description: 'ISO date' },
        serviceLine: { type: 'string', description: 'e.g. recruitment, outsourcing' },
        headcount: { type: 'integer', minimum: 0 },
      },
      required: ['title', 'clientName'],
      additionalProperties: false,
    },
    permission: perm('createDeal'), group: 'automate',
    handler: async (args) => {
      const client = await resolveClient(args.clientName);
      const title = str(args.title, 200);
      if (!title) throw new ToolError('title is required');
      const stage = DEAL_STAGES.includes(args.stage) ? args.stage : 'LEAD';
      if (stage === 'LOST') throw new ToolError('A new deal cannot start as LOST');
      const close = argDate(args.expectedCloseDate, 'expectedCloseDate');
      const value = Number(args.value) || 0;
      return proposal('createDeal', `Create deal "${title}" for ${client.companyName} worth ${value.toLocaleString()} AED in ${stage}`, [
        { key: 'title', label: 'Deal', value: title, editable: true, input: 'text' },
        { key: 'clientName', label: 'Client', value: client.companyName },
        { key: 'value', label: 'Value (AED)', value, editable: true, input: 'number' },
        { key: 'stage', label: 'Stage', value: stage, editable: true, input: 'select', options: DEAL_STAGES.filter((s) => s !== 'LOST') },
        { key: 'expectedCloseDate', label: 'Expected close', value: close ? day(close) : null, editable: true, input: 'date' },
      ], { title, clientId: client.id, clientName: client.companyName, value, stage, expectedCloseDate: close ? day(close) : null, serviceLine: str(args.serviceLine, 60) || null, headcount: Number.isInteger(args.headcount) ? args.headcount : null });
    },
  },
  {
    name: 'proposeLogClientActivity',
    description: 'Propose logging a note, call, meeting, email or task on a client timeline (optionally against one of its deals). Logs nothing until the user confirms.',
    parameters: {
      type: 'object',
      properties: {
        clientName: { type: 'string' },
        type: { type: 'string', enum: ACTIVITY_TYPES },
        content: { type: 'string', description: 'What happened' },
        dealTitle: { type: 'string' },
      },
      required: ['clientName', 'content'],
      additionalProperties: false,
    },
    permission: perm('logActivity'), group: 'automate',
    handler: async (args) => {
      const client = await resolveClient(args.clientName);
      const content = str(args.content, 4000);
      if (!content) throw new ToolError('content is required');
      const type = ACTIVITY_TYPES.includes(args.type) ? args.type : 'NOTE';
      let dealId: string | null = null;
      if (args.dealTitle) {
        const d = await prisma.deal.findMany({ where: { clientId: client.id, title: { contains: str(args.dealTitle, 120), mode: 'insensitive' } }, select: { id: true, title: true }, take: 3 });
        if (d.length !== 1) throw new ToolError(d.length ? `Several deals match: ${d.map((x) => x.title).join('; ')}` : `No deal of ${client.companyName} matches "${args.dealTitle}"`);
        dealId = d[0].id;
      }
      return proposal('logActivity', `Log a ${type.toLowerCase()} on ${client.companyName}`, [
        { key: 'clientName', label: 'Client', value: client.companyName },
        { key: 'type', label: 'Type', value: type, editable: true, input: 'select', options: ACTIVITY_TYPES },
        { key: 'content', label: 'Note', value: content, editable: true, input: 'textarea' },
      ], { clientId: client.id, clientName: client.companyName, dealId, type, content });
    },
  },
  {
    name: 'proposeLeaveDecision',
    description: "Propose approving or rejecting an employee's PENDING leave request (a rejection needs a reason). Changes nothing until the user confirms.",
    parameters: {
      type: 'object',
      properties: {
        decision: { type: 'string', enum: ['APPROVE', 'REJECT'] },
        employeeName: { type: 'string', description: 'Employee name or ID' },
        startDate: { type: 'string', description: 'ISO date of the leave start, if the employee has several pending requests' },
        reason: { type: 'string', description: 'Required for REJECT; optional note for APPROVE' },
      },
      required: ['decision', 'employeeName'],
      additionalProperties: false,
    },
    permission: [perm('approveLeave'), perm('rejectLeave')], group: 'automate',
    handler: async (args, ctx) => {
      const approve = args.decision === 'APPROVE';
      if (!ctx.can('leave', approve ? 'approve' : 'reject')) throw new ToolError(`You don't have permission to ${approve ? 'approve' : 'reject'} leave`);
      const emp = await resolveEmployee(args.employeeName);
      const start = argDate(args.startDate, 'startDate');
      const leaves = await prisma.leave.findMany({
        where: { employeeId: emp.id, status: approve ? 'PENDING' : { in: ['PENDING', 'APPROVED'] }, ...(start && { startDate: { gte: new Date(start.getTime() - 86_400_000), lte: new Date(start.getTime() + 86_400_000) } }) },
        orderBy: { startDate: 'asc' }, take: 6,
      });
      if (!leaves.length) throw new ToolError(`${fullName(emp)} has no ${approve ? 'pending' : 'pending or approved'} leave${start ? ' starting then' : ''}`);
      if (leaves.length > 1) throw new ToolError(`${fullName(emp)} has several requests — ask which: ${leaves.map((l) => `${l.leaveType} ${day(l.startDate)} → ${day(l.endDate)} (${l.status})`).join('; ')}`);
      const l = leaves[0];
      const reason = str(args.reason, 1000);
      const name = `${fullName(emp)} (${emp.employeeId})`;
      const fields: PendingField[] = [
        { key: 'employee', label: 'Employee', value: name },
        { key: 'leave', label: 'Leave', value: `${l.leaveType} · ${day(l.startDate)} → ${day(l.endDate)} · ${l.days} day${l.days === 1 ? '' : 's'}` },
        approve
          ? { key: 'note', label: 'Note (optional)', value: reason || null, editable: true, input: 'textarea' }
          : { key: 'reason', label: 'Reason', value: reason || null, editable: true, input: 'textarea' },
      ];
      return proposal(approve ? 'approveLeave' : 'rejectLeave', `${approve ? 'Approve' : 'Reject'} ${l.leaveType.toLowerCase()} leave for ${name}, ${day(l.startDate)} → ${day(l.endDate)}`, fields,
        { leaveId: l.id, employeeName: name, note: approve ? reason : undefined, reason: approve ? undefined : reason },
        approve ? 'the balance check runs on confirm' : (!reason ? 'a reason is required before it can be confirmed' : ''));
    },
  },
  {
    name: 'proposeApproveTimesheet',
    description: 'Propose approving an employee timesheet that is SUBMITTED or CLIENT_APPROVED. Changes nothing until the user confirms.',
    parameters: {
      type: 'object',
      properties: { employeeName: { type: 'string' }, periodStart: { type: 'string', description: 'ISO date in the period, if several are awaiting approval' } },
      required: ['employeeName'],
      additionalProperties: false,
    },
    permission: [perm('approveTimesheet'), { module: 'payroll', action: 'approve' }], group: 'automate',
    handler: async (args) => {
      const emp = await resolveEmployee(args.employeeName);
      const atArg = argDate(args.periodStart, 'periodStart');
      // Timesheet periods are stored days (UTC midnight): compare against that day's stored value.
      const at = atArg ? new Date(`${day(atArg)}T00:00:00.000Z`) : undefined;
      const rows = await prisma.timesheet.findMany({
        where: { employeeId: emp.id, status: { in: ['SUBMITTED', 'CLIENT_APPROVED'] }, ...(at && { periodStart: { lte: at }, periodEnd: { gte: at } }) },
        include: { client: { select: { companyName: true } } }, take: 6, orderBy: { periodStart: 'desc' },
      });
      if (!rows.length) throw new ToolError(`${fullName(emp)} has no timesheet awaiting approval${at ? ' for that period' : ''}`);
      if (rows.length > 1) throw new ToolError(`Several timesheets await approval — ask which: ${rows.map((t) => `${day(t.periodStart)} → ${day(t.periodEnd)}`).join('; ')}`);
      const t = rows[0];
      const period = `${day(t.periodStart)} → ${day(t.periodEnd)}`;
      return proposal('approveTimesheet', `Approve ${fullName(emp)}'s timesheet ${period} (${t.totalHours} h)`, [
        { key: 'employee', label: 'Employee', value: `${fullName(emp)} (${emp.employeeId})` },
        { key: 'period', label: 'Period', value: period },
        { key: 'hours', label: 'Hours', value: `${t.totalHours} total · ${t.overtimeHours} overtime` },
        { key: 'client', label: 'Client', value: t.client?.companyName || '—' },
        { key: 'status', label: 'Current status', value: t.status },
      ], { timesheetId: t.id, employeeName: fullName(emp), period });
    },
  },
  {
    name: 'proposeCreateCandidate',
    description: 'Propose adding a candidate with basic details (first/last name, email, phone required). Creates nothing until the user confirms.',
    parameters: {
      type: 'object',
      properties: {
        firstName: { type: 'string' }, lastName: { type: 'string' }, email: { type: 'string' }, phone: { type: 'string' },
        nationality: { type: 'string' }, currentLocation: { type: 'string' }, headline: { type: 'string', description: 'e.g. "Electrician, 6 yrs"' }, notes: { type: 'string' },
      },
      required: ['firstName', 'lastName', 'email', 'phone'],
      additionalProperties: false,
    },
    permission: perm('createCandidate'), group: 'automate',
    handler: async (args) => {
      const p = {
        firstName: str(args.firstName, 80), lastName: str(args.lastName, 80), email: str(args.email, 160).toLowerCase(), phone: str(args.phone, 40),
        nationality: str(args.nationality, 60), currentLocation: str(args.currentLocation, 80), headline: str(args.headline, 160), notes: str(args.notes, 2000),
      };
      for (const k of ['firstName', 'lastName', 'email', 'phone'] as const) if (!p[k]) throw new ToolError(`${k} is required`);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) throw new ToolError('email is not valid');
      const dup = await prisma.candidate.findUnique({ where: { email: p.email }, select: { firstName: true, lastName: true } });
      if (dup) throw new ToolError(`A candidate with ${p.email} already exists (${fullName(dup)})`);
      return proposal('createCandidate', `Add candidate ${p.firstName} ${p.lastName} <${p.email}>`, [
        { key: 'firstName', label: 'First name', value: p.firstName, editable: true, input: 'text' },
        { key: 'lastName', label: 'Last name', value: p.lastName, editable: true, input: 'text' },
        { key: 'email', label: 'Email', value: p.email, editable: true, input: 'text' },
        { key: 'phone', label: 'Phone', value: p.phone, editable: true, input: 'text' },
        { key: 'nationality', label: 'Nationality', value: p.nationality || null, editable: true, input: 'text' },
        { key: 'currentLocation', label: 'Location', value: p.currentLocation || null, editable: true, input: 'text' },
        { key: 'headline', label: 'Headline', value: p.headline || null, editable: true, input: 'text' },
      ], p);
    },
  },
  {
    name: 'proposeScheduleInterview',
    description: 'Propose scheduling an interview for a candidate on a job order. Creates nothing until the user confirms. Note: once confirmed, any "Interview scheduled" email automation will run.',
    parameters: {
      type: 'object',
      properties: {
        candidateName: { type: 'string', description: 'Candidate name, email or CV ID' },
        jobTitle: { type: 'string' },
        clientName: { type: 'string', description: 'Client of the job, to disambiguate' },
        scheduledAt: { type: 'string', description: 'ISO date-time (Gulf time if no offset)' },
        mode: { type: 'string', enum: ['ONLINE', 'OFFLINE'] },
        location: { type: 'string' }, meetLink: { type: 'string' },
        interviewers: { type: 'string', description: 'Comma-separated names' }, notes: { type: 'string' },
      },
      required: ['candidateName', 'jobTitle', 'scheduledAt'],
      additionalProperties: false,
    },
    permission: perm('scheduleInterview'), group: 'automate',
    handler: async (args) => {
      const cand = await resolveCandidate(args.candidateName);
      const job = await resolveJob(args.jobTitle, args.clientName);
      const when = argDate(args.scheduledAt, 'scheduledAt');
      if (!when) throw new ToolError('scheduledAt is required');
      if (when.getTime() < Date.now() - 3_600_000) throw new ToolError('scheduledAt is in the past');
      const mode = args.mode === 'OFFLINE' ? 'OFFLINE' : 'ONLINE';
      return proposal('scheduleInterview', `Schedule ${mode.toLowerCase()} interview: ${fullName(cand)} for ${job.title} (${job.client?.companyName || ''}) at ${when.toISOString().slice(0, 16).replace('T', ' ')} UTC`, [
        { key: 'candidate', label: 'Candidate', value: `${fullName(cand)} <${cand.email}>` },
        { key: 'job', label: 'Job order', value: `${job.title} — ${job.client?.companyName || ''}` },
        { key: 'scheduledAt', label: 'When', value: when.toISOString(), editable: true, input: 'datetime' },
        { key: 'mode', label: 'Mode', value: mode, editable: true, input: 'select', options: ['ONLINE', 'OFFLINE'] },
        { key: 'location', label: 'Location', value: str(args.location, 200) || null, editable: true, input: 'text' },
        { key: 'meetLink', label: 'Meeting link', value: str(args.meetLink, 300) || null, editable: true, input: 'text' },
        { key: 'interviewers', label: 'Interviewers', value: str(args.interviewers, 300) || null, editable: true, input: 'text' },
      ], { candidateId: cand.id, jobId: job.id, scheduledAt: when.toISOString(), mode, location: str(args.location, 200), meetLink: str(args.meetLink, 300), interviewers: str(args.interviewers, 300), notes: str(args.notes, 2000) },
      'the candidate may be emailed by an "Interview scheduled" automation');
    },
  },
  {
    name: 'proposeDraftEmailCampaign',
    description: 'Propose saving an email campaign as a DRAFT (never sent) for an audience type, with a subject and plain-text body (optionally starting from an email template). Saves nothing until the user confirms; sending stays a manual step in Emails → Campaigns.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Internal campaign name' },
        subject: { type: 'string' },
        body: { type: 'string', description: 'Plain text; blank lines separate paragraphs. Merge tags like {{firstName}} are allowed.' },
        recipientType: { type: 'string', enum: RECIPIENT_TYPES },
        templateName: { type: 'string', description: 'Optional existing email template to link' },
      },
      required: ['name', 'subject', 'body', 'recipientType'],
      additionalProperties: false,
    },
    permission: perm('draftEmailCampaign'), group: 'automate',
    handler: async (args) => {
      const name = str(args.name, 150); const subject = str(args.subject, 300); const body = str(args.body, 20000);
      if (!name || !subject || !body) throw new ToolError('name, subject and body are required');
      if (!RECIPIENT_TYPES.includes(args.recipientType)) throw new ToolError(`recipientType must be one of ${RECIPIENT_TYPES.join(', ')}`);
      let template: { id: string; name: string } | null = null;
      if (args.templateName) {
        template = await prisma.emailTemplate.findFirst({ where: { name: { contains: str(args.templateName, 120), mode: 'insensitive' } }, select: { id: true, name: true } });
        if (!template) throw new ToolError(`No email template matches "${args.templateName}"`);
      }
      return proposal('draftEmailCampaign', `Save draft campaign "${name}" to ${args.recipientType.toLowerCase().replace('_', ' ')} (not sent)`, [
        { key: 'name', label: 'Campaign', value: name, editable: true, input: 'text' },
        { key: 'recipientType', label: 'Audience', value: args.recipientType, editable: true, input: 'select', options: RECIPIENT_TYPES },
        { key: 'subject', label: 'Subject', value: subject, editable: true, input: 'text' },
        { key: 'body', label: 'Body', value: body, editable: true, input: 'textarea' },
        ...(template ? [{ key: 'template', label: 'Template', value: template.name }] : []),
      ], { name, subject, body, recipientType: args.recipientType, templateId: template?.id || null }, 'it is saved as a draft and never sent automatically');
    },
  },
  {
    name: 'proposeEmailAutomation',
    description: `Propose a new email automation rule, created switched OFF so a person reviews it before enabling. Triggers: ${AUTOMATION_TRIGGERS.map((t) => `${t.key} (${t.label})`).join(', ')}. Either link an existing email template by name or give a subject + plain-text body.`,
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        trigger: { type: 'string', enum: TRIGGER_KEYS },
        audience: { type: 'string', enum: ['SUBJECT', 'STAFF', 'CUSTOM'], description: 'SUBJECT = the record’s own contact (candidate, client, employee…). Default SUBJECT.' },
        delayMinutes: { type: 'integer', minimum: 0, maximum: 525600 },
        templateName: { type: 'string' },
        subject: { type: 'string' }, body: { type: 'string' }, description: { type: 'string' },
      },
      required: ['name', 'trigger'],
      additionalProperties: false,
    },
    permission: perm('createEmailAutomation'), group: 'automate',
    handler: async (args) => {
      const name = str(args.name, 150);
      if (!name) throw new ToolError('name is required');
      if (!TRIGGER_KEYS.includes(args.trigger)) throw new ToolError('Unknown trigger');
      let template: { id: string; name: string } | null = null;
      if (args.templateName) {
        template = await prisma.emailTemplate.findFirst({ where: { name: { contains: str(args.templateName, 120), mode: 'insensitive' } }, select: { id: true, name: true } });
        if (!template) throw new ToolError(`No email template matches "${args.templateName}"`);
      }
      const audience = ['SUBJECT', 'STAFF', 'CUSTOM'].includes(args.audience) ? args.audience : 'SUBJECT';
      const trig = AUTOMATION_TRIGGERS.find((t) => t.key === args.trigger)!;
      return proposal('createEmailAutomation', `Create automation "${name}" on "${trig.label}" (left OFF)`, [
        { key: 'name', label: 'Name', value: name, editable: true, input: 'text' },
        { key: 'trigger', label: 'When', value: trig.label },
        { key: 'audience', label: 'Send to', value: audience },
        { key: 'delayMinutes', label: 'Delay (minutes)', value: Number(args.delayMinutes) || 0, editable: true, input: 'number' },
        ...(template
          ? [{ key: 'template', label: 'Template', value: template.name }]
          : [{ key: 'subject', label: 'Subject', value: str(args.subject, 300) || null, editable: true, input: 'text' as const }, { key: 'body', label: 'Body', value: str(args.body, 20000) || null, editable: true, input: 'textarea' as const }]),
      ], { name, trigger: args.trigger, audience, delayMinutes: Number(args.delayMinutes) || 0, templateId: template?.id || null, subject: str(args.subject, 300), body: str(args.body, 20000), description: str(args.description, 500) },
      'it will be created switched off');
    },
  },
];

export default tools;
