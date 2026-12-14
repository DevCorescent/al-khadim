/**
 * Suppression list helpers. A suppressed address with scope "marketing" never
 * receives campaigns or marketing automations; scope "all" additionally blocks
 * transactional automations. Direct transactional mail sent from code (OTP,
 * password resets, …) is never blocked.
 */
import { prisma } from '@/lib/prisma';
import { normEmail } from './links';

export type MailKind = 'marketing' | 'transactional';

export const SUPPRESSION_REASONS = ['UNSUBSCRIBED', 'BOUNCED', 'COMPLAINED', 'MANUAL'] as const;
export const SUPPRESSION_SCOPES = ['marketing', 'all'] as const;

/** Lowercased addresses (from `emails`) that must not receive mail of this kind. */
export async function suppressedSet(emails: string[], kind: MailKind): Promise<Set<string>> {
  const list = [...new Set(emails.map(normEmail).filter(Boolean))];
  const out = new Set<string>();
  for (let i = 0; i < list.length; i += 1000) {
    const chunk = list.slice(i, i + 1000);
    const rows = await prisma.emailSuppression.findMany({
      where: {
        email: { in: chunk },
        ...(kind === 'transactional' ? { scope: 'all' } : {}),
      },
      select: { email: true },
    });
    rows.forEach((r) => out.add(normEmail(r.email)));
  }
  return out;
}

export async function isSuppressed(email: string, kind: MailKind): Promise<boolean> {
  return (await suppressedSet([email], kind)).has(normEmail(email));
}

export async function suppress(email: string, opts: { reason?: string; scope?: string; source?: string } = {}) {
  const e = normEmail(email);
  const reason = SUPPRESSION_REASONS.includes(opts.reason as any) ? opts.reason! : 'UNSUBSCRIBED';
  const scope = SUPPRESSION_SCOPES.includes(opts.scope as any) ? opts.scope! : 'marketing';
  return prisma.emailSuppression.upsert({
    where: { email: e },
    create: { email: e, reason, scope, source: opts.source || null },
    update: { reason, scope, source: opts.source || undefined },
  });
}

export async function unsuppress(email: string) {
  await prisma.emailSuppression.deleteMany({ where: { email: normEmail(email) } });
}
