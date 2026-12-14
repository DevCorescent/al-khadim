/**
 * Public (unauthenticated) email endpoints:
 *   GET  /api/email/t/o/:token          open pixel (1×1 gif)
 *   GET  /api/email/t/c/:token?u=&s=    signed click redirect (no open redirect)
 *   GET  /api/email/unsubscribe?e=&t=   subscription status for the /unsubscribe page
 *   POST /api/email/unsubscribe?e=&t=   RFC 8058 one-click unsubscribe, and the page's
 *                                       unsubscribe / resubscribe buttons ({ action })
 */
import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { body, handler, json, query } from '../http';
import { normEmail, publicBase, verifyClickSignature, verifyUnsubscribeToken } from '../automation/links';

const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const NO_CACHE = 'no-store, no-cache, must-revalidate, private, max-age=0';

function pixel() {
  return new NextResponse(GIF, {
    status: 200,
    headers: { 'Content-Type': 'image/gif', 'Content-Length': String(GIF.length), 'Cache-Control': NO_CACHE, Pragma: 'no-cache', Expires: '0' },
  });
}

const TOKEN_RE = /^[A-Za-z0-9_-]{10,64}$/;

async function recordOpen(token: string) {
  const now = new Date();
  await prisma.scheduledEmail.updateMany({ where: { trackingToken: token }, data: { openCount: { increment: 1 } } });
  await prisma.scheduledEmail.updateMany({ where: { trackingToken: token, openedAt: null }, data: { openedAt: now } });
}

export const open = async (_req: NextRequest, { params }: { params: { token: string } }) => {
  const token = String(params.token || '').replace(/\.gif$/i, '');
  if (TOKEN_RE.test(token)) {
    try { await recordOpen(token); } catch (e: any) { console.error('[email:open]', e?.message); }
  }
  return pixel();
};

export const click = async (req: NextRequest, { params }: { params: { token: string } }) => {
  const token = String(params.token || '');
  const url = req.nextUrl.searchParams.get('u') || '';
  const sig = req.nextUrl.searchParams.get('s') || '';
  // Only redirect to http(s) URLs that we signed for this token — never an open redirect.
  if (!TOKEN_RE.test(token) || !/^https?:\/\//i.test(url) || !verifyClickSignature(token, url, sig)) {
    return NextResponse.redirect(publicBase() || req.nextUrl.origin, 302);
  }
  try {
    const now = new Date();
    await prisma.scheduledEmail.updateMany({ where: { trackingToken: token }, data: { clickCount: { increment: 1 } } });
    await prisma.scheduledEmail.updateMany({ where: { trackingToken: token, clickedAt: null }, data: { clickedAt: now } });
    // A click proves the email was opened even when images were blocked.
    await prisma.scheduledEmail.updateMany({ where: { trackingToken: token, openedAt: null }, data: { openedAt: now, openCount: { increment: 1 } } });
  } catch (e: any) {
    console.error('[email:click]', e?.message);
  }
  return NextResponse.redirect(url, { status: 302, headers: { 'Cache-Control': NO_CACHE } });
};

/** Where the unsubscribe came from, via the email's tracking token (attribution only). */
async function sourceFor(ref?: string | null): Promise<string> {
  if (ref && TOKEN_RE.test(ref)) {
    const row = await prisma.scheduledEmail.findUnique({ where: { trackingToken: ref }, select: { campaignId: true, automationId: true } });
    if (row?.campaignId) return `campaign:${row.campaignId}`;
    if (row?.automationId) return `automation:${row.automationId}`;
  }
  return 'unsubscribe-link';
}

export const status = handler(async (req) => {
  const { e, t } = query(req);
  const email = normEmail(String(e || ''));
  if (!email || !verifyUnsubscribeToken(email, String(t || ''))) return json({ valid: false }, 400);
  const row = await prisma.emailSuppression.findUnique({ where: { email } });
  return json({ valid: true, email, suppressed: !!row, reason: row?.reason || null, scope: row?.scope || null });
});

export const unsubscribe = handler(async (req) => {
  const q = query(req);
  let b: any = {};
  try { b = (await body(req)) || {}; } catch { b = {}; }
  const email = normEmail(String(b.e || q.e || ''));
  const token = String(b.t || q.t || '');
  const ref = String(b.r || q.r || '') || null;
  if (!email || !verifyUnsubscribeToken(email, token)) return json({ error: 'This unsubscribe link is invalid or has expired.' }, 400);

  const action = b.action === 'resubscribe' ? 'resubscribe' : 'unsubscribe';
  const existing = await prisma.emailSuppression.findUnique({ where: { email } });

  if (action === 'resubscribe') {
    // Only self-service unsubscribes can be undone here — bounces, complaints
    // and manual blocks stay until an admin removes them.
    if (existing && existing.reason === 'UNSUBSCRIBED') await prisma.emailSuppression.delete({ where: { email } });
    const still = existing && existing.reason !== 'UNSUBSCRIBED';
    return json({ email, suppressed: !!still, message: still ? 'Please contact us to restore email delivery.' : 'You are subscribed again.' });
  }

  if (!existing) {
    await prisma.emailSuppression.create({
      data: { email, reason: 'UNSUBSCRIBED', scope: 'marketing', source: await sourceFor(ref) },
    }).catch((e: any) => { if (e?.code !== 'P2002') throw e; });
  }
  return json({ email, suppressed: true, message: 'You have been unsubscribed from marketing emails.' });
});
