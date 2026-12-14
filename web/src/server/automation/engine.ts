/**
 * Email automation engine.
 *
 * `handleAutomationEvent` is called (via emitAutomation in ./events) whenever a
 * business event happens. For every active EmailAutomation rule on that
 * trigger it:
 *   1. checks the rule's conditions,
 *   2. resolves recipients (SUBJECT → the person the event is about,
 *      STAFF → active users with one of `staffRoles`, CUSTOM → a fixed list),
 *   3. drops suppressed addresses (marketing rules: any unsubscribe;
 *      transactional rules: only scope "all"),
 *   4. claims an EmailAutomationRun (its unique key makes "send once" rules
 *      idempotent),
 *   5. renders the email (template or inline HTML, merge tags, brand theme,
 *      tracking) and queues one ScheduledEmail per recipient at now + delay.
 * The email scheduler delivers them.
 */
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import type { EmailAutomation, EmailTemplate } from '@/generated/prisma/client';
import type { AutomationSubject, AutomationTrigger, EmitOptions } from './events';
import { enrichSubject, type Enriched } from './enrich';
import { STAFF_ROLES } from './meta';
import { suppressedSet } from './suppression';
import { auditEvent } from '../audit/logger';
import { ensureDocument, instrumentHtml, withUnsubscribeFooter } from './instrument';
import { newTrackingToken, normEmail, publicBase, unsubscribePageUrl } from './links';
import { render, renderSubject } from '../utils/templateRenderer';
import { getEmailTheme } from '../utils/emailTheme';
import { isBuilderDesign } from '@/lib/email/blocks';
import { renderEmail } from '@/lib/email/render';
import type { EmailTheme } from '@/lib/email/theme';

export type Vars = Record<string, string | number | null | undefined>;
export type RuleWithTemplate = EmailAutomation & { template?: EmailTemplate | null };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function conditionsOf(rule: Pick<EmailAutomation, 'conditions'>): Record<string, any> {
  const c = rule.conditions as any;
  return c && typeof c === 'object' && !Array.isArray(c) ? c : {};
}

export function isMarketing(rule: Pick<EmailAutomation, 'conditions'>): boolean {
  return !!conditionsOf(rule).marketing;
}

/** Event-time conditions (timed triggers are filtered by the sweep instead). */
export function matchesConditions(rule: EmailAutomation, vars: Vars, enriched: Enriched): boolean {
  const c = conditionsOf(rule);
  const pick = (...keys: string[]) => {
    for (const k of keys) {
      const v = vars[k] ?? enriched.vars[k];
      if (v !== undefined && v !== null && v !== '') return String(v);
    }
    return '';
  };
  if (rule.trigger === 'CANDIDATE_STATUS_CHANGED' && Array.isArray(c.status) && c.status.length) {
    if (!c.status.includes(pick('status', 'newStatus', 'toStatus'))) return false;
  }
  if (rule.trigger === 'DEAL_STAGE_CHANGED' && Array.isArray(c.stage) && c.stage.length) {
    if (!c.stage.includes(pick('stage', 'toStage', 'newStage'))) return false;
  }
  return true;
}

export function parseEmailList(raw?: string | null): string[] {
  return [...new Set(String(raw || '').split(/[\s,;]+/).map(normEmail).filter((e) => EMAIL_RE.test(e)))];
}

interface Recipient { email: string; name: string; id?: string | null }

export async function resolveRecipients(
  rule: Pick<EmailAutomation, 'audience' | 'staffRoles' | 'customEmails'>,
  subjectEmail?: string | null,
  subjectName?: string | null,
  subjectId?: string | null,
): Promise<Recipient[]> {
  let list: Recipient[] = [];
  if (rule.audience === 'STAFF') {
    const roles = rule.staffRoles || [];
    if (!roles.length) return [];
    const users = await prisma.user.findMany({
      where: { isActive: true, OR: [{ role: { in: roles.filter((r) => STAFF_ROLES.includes(r)) as any } }, { customRole: { in: roles } }] },
      select: { id: true, email: true, name: true },
    });
    list = users.map((u) => ({ email: u.email, name: u.name, id: u.id }));
  } else if (rule.audience === 'CUSTOM') {
    list = parseEmailList(rule.customEmails).map((e) => ({ email: e, name: '' }));
  } else if (subjectEmail && EMAIL_RE.test(String(subjectEmail).trim())) {
    list = [{ email: String(subjectEmail).trim(), name: subjectName || '', id: subjectId }];
  }
  const seen = new Set<string>();
  return list.filter((r) => {
    const e = normEmail(r.email);
    if (!EMAIL_RE.test(e) || seen.has(e)) return false;
    seen.add(e);
    return true;
  });
}

/** Subject + HTML source of a rule: inline content wins over the linked template. */
export function ruleSource(rule: RuleWithTemplate, theme: EmailTheme): { subject: string; html: string } {
  const subject = (rule.subject && rule.subject.trim()) || rule.template?.subject || '';
  let html = rule.html && rule.html.trim() ? rule.html : '';
  if (!html && rule.template) {
    html = isBuilderDesign(rule.template.design)
      ? renderEmail(rule.template.design, theme, { assetBase: publicBase(), subject })
      : rule.template.html;
  }
  return { subject, html };
}

/** Renders one recipient's copy (merge tags, brand frame, unsubscribe footer, tracking). */
export function renderAutomationEmail(
  source: { subject: string; html: string },
  data: Record<string, any>,
  recipient: Recipient,
  theme: EmailTheme,
  { marketing, trackingToken }: { marketing: boolean; trackingToken: string | null },
) {
  const unsubscribeUrl = marketing ? unsubscribePageUrl(recipient.email, trackingToken) : '';
  const vars = { ...data, recipientName: recipient.name || data.name || '', recipientEmail: recipient.email, unsubscribeUrl };
  const subject = renderSubject(source.subject, vars);
  let html = ensureDocument(render(source.html, vars), theme, subject);
  if (marketing) html = withUnsubscribeFooter(html, unsubscribeUrl, theme);
  if (trackingToken) html = instrumentHtml(html, trackingToken);
  return { subject, html };
}

/** Merge data for an event: brand + loaded subject fields + caller vars (caller wins). */
export function buildData(theme: EmailTheme, subject: AutomationSubject, vars: Vars, enriched: Enriched) {
  const name = subject.name || enriched.name || '';
  const data: Record<string, any> = {
    appUrl: publicBase(),
    brandName: theme.brandName,
    adminUrl: `${publicBase()}/admin`,
    ...enriched.vars,
    name,
    firstName: enriched.vars.firstName || String(name).split(/\s+/)[0] || '',
    email: subject.email || enriched.email || '',
  };
  for (const [k, v] of Object.entries(vars || {})) if (v !== undefined && v !== null) data[k] = v;
  return data;
}

export interface FireResult { queued: number; skipped?: string }

/**
 * Fire one rule for one subject. `dedupeKey` + the rule's sendOnce decide
 * idempotency; `alwaysDedupe` (used by the timed sweep) dedupes even when the
 * rule is not "send once", because each sweep pass sees the same records.
 */
export async function fireRule(
  rule: RuleWithTemplate,
  subject: AutomationSubject,
  vars: Vars,
  opts: EmitOptions & { alwaysDedupe?: boolean; enriched?: Enriched } = {},
): Promise<FireResult> {
  const enriched = opts.enriched || (await enrichSubject(subject));
  const theme = await getEmailTheme();
  const data = buildData(theme, subject, vars, enriched);
  const source = ruleSource(rule, theme);
  if (!source.subject || !source.html) return { queued: 0, skipped: 'Rule has no subject/body (pick a template or write the email)' };

  const marketing = isMarketing(rule);
  let recipients = await resolveRecipients(rule, data.email, data.name, subject.id);
  if (recipients.length) {
    const blocked = await suppressedSet(recipients.map((r) => r.email), marketing ? 'marketing' : 'transactional');
    recipients = recipients.filter((r) => !blocked.has(normEmail(r.email)));
  }
  if (!recipients.length) return { queued: 0, skipped: 'No (unsuppressed) recipient' };

  // Claim the run. The unique (automation, subject, dedupeKey) makes a repeat a no-op.
  let dedupeKey = String(opts.dedupeKey || '');
  if (!rule.sendOnce && !opts.alwaysDedupe) dedupeKey = `${dedupeKey}#${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  let runId: string;
  try {
    const run = await prisma.emailAutomationRun.create({
      data: {
        automationId: rule.id, subjectType: subject.type, subjectId: String(subject.id), dedupeKey,
        recipient: recipients.map((r) => r.email).join(', ').slice(0, 1000),
      },
    });
    runId = run.id;
  } catch (e: any) {
    if (e?.code === 'P2002') return { queued: 0, skipped: 'Already sent for this record' };
    throw e;
  }

  const sendAt = new Date(Date.now() + Math.max(0, rule.delayMinutes || 0) * 60_000);
  const emailModule = rule.module || rule.template?.module || 'system';
  const ids: string[] = [];
  for (const r of recipients) {
    const trackingToken = newTrackingToken();
    const { subject: subj, html } = renderAutomationEmail(source, data, r, theme, { marketing, trackingToken });
    const row = await prisma.scheduledEmail.create({
      data: {
        module: emailModule, to: r.email, subject: subj, html, sendAt,
        kind: marketing ? 'marketing' : 'transactional',
        trackingToken, automationId: rule.id,
        recipientId: r.id ? String(r.id) : null,
        recipientName: r.name || null,
        createdBy: rule.createdBy || null,
      },
    });
    ids.push(row.id);
  }

  await prisma.$transaction([
    prisma.emailAutomationRun.update({ where: { id: runId }, data: { scheduledEmailId: ids[0] || null } }),
    prisma.emailAutomation.update({
      where: { id: rule.id },
      data: { sentCount: { increment: ids.length }, lastFiredAt: new Date() },
    }),
  ]);
  auditEvent({
    action: 'AUTOMATION_FIRED', module: 'emails', entity: 'EmailAutomation', entityId: rule.id,
    summary: `Automation “${rule.name}” queued ${ids.length} email${ids.length === 1 ? '' : 's'} (${subject.type.toLowerCase()} ${data.name || subject.id})`,
    actor: { type: 'system', id: 'automation', name: 'Email automation' },
    details: { trigger: rule.trigger, subjectType: subject.type, subjectId: subject.id, recipients: recipients.map((r) => r.email).slice(0, 20), sendAt },
  });
  return { queued: ids.length };
}

export async function handleAutomationEvent(
  trigger: AutomationTrigger,
  subject: AutomationSubject,
  vars: Vars,
  opts: EmitOptions,
): Promise<void> {
  if (!subject?.id) return;
  const rules = await prisma.emailAutomation.findMany({
    where: { trigger, isActive: true },
    include: { template: true },
  });
  if (!rules.length) return;
  const enriched = await enrichSubject(subject);
  for (const rule of rules) {
    try {
      if (!matchesConditions(rule, vars || {}, enriched)) continue;
      // Status/stage triggers are naturally keyed by the new value, so a
      // "send once" rule still fires again for a different status.
      let dedupeKey = opts?.dedupeKey;
      if (!dedupeKey && trigger === 'CANDIDATE_STATUS_CHANGED' && vars?.status) dedupeKey = `status:${vars.status}`;
      if (!dedupeKey && trigger === 'DEAL_STAGE_CHANGED' && (vars?.stage || vars?.toStage)) dedupeKey = `stage:${vars.stage || vars.toStage}`;
      await fireRule(rule, subject, vars || {}, { dedupeKey, enriched });
    } catch (e: any) {
      console.error('[automation]', trigger, rule.id, e?.message || e);
    }
  }
}
