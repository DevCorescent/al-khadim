/**
 * OAuth 2.0 for Google and Microsoft mailboxes (IMAP/SMTP via XOAUTH2).
 * Client credentials come from SiteConfig "mail" (./settings.ts). The `state` is a
 * short-lived JWT naming the staff user who started the flow.
 */
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { loadMailSettings, redirectUri, type MailSettings } from './settings';

export type OAuthProvider = 'google' | 'microsoft';

export const SCOPES: Record<OAuthProvider, string> = {
  google: 'https://mail.google.com/ openid email',
  microsoft: 'offline_access https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send openid email',
};

const endpoints = (p: OAuthProvider, s: MailSettings) =>
  p === 'google'
    ? { auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token' }
    : {
        auth: `https://login.microsoftonline.com/${encodeURIComponent(s.microsoft.tenant || 'common')}/oauth2/v2.0/authorize`,
        token: `https://login.microsoftonline.com/${encodeURIComponent(s.microsoft.tenant || 'common')}/oauth2/v2.0/token`,
      };

function client(p: OAuthProvider, s: MailSettings) {
  const c = p === 'google' ? s.google : s.microsoft;
  if (!c.clientId || !c.clientSecret) return null;
  return { id: c.clientId, secret: c.clientSecret };
}

export class OAuthError extends Error {
  constructor(message: string, public invalidGrant = false) { super(message); }
}

const STATE_TTL = '10m';
const statePurpose = 'mail_oauth';

export function signState(userId: string, provider: OAuthProvider, email: string | null) {
  return jwt.sign({ p: statePurpose, uid: userId, prov: provider, email, n: crypto.randomBytes(8).toString('hex') }, process.env.JWT_SECRET!, { expiresIn: STATE_TTL });
}

export function verifyState(state: string, provider: OAuthProvider): { uid: string; email: string | null } {
  let d: any;
  try { d = jwt.verify(state, process.env.JWT_SECRET!); } catch { throw new OAuthError('The sign-in link expired. Please try again.'); }
  if (d?.p !== statePurpose || d.prov !== provider || typeof d.uid !== 'string') throw new OAuthError('Invalid sign-in state');
  return { uid: d.uid, email: d.email || null };
}

export async function authorizeUrl(provider: OAuthProvider, userId: string, email: string | null): Promise<string> {
  const s = await loadMailSettings();
  const c = client(provider, s);
  if (!c) throw new OAuthError(`Sign-in with ${provider === 'google' ? 'Google' : 'Microsoft'} is not configured. Ask your administrator to set it up in Settings → Mail integrations.`);
  const params = new URLSearchParams({
    client_id: c.id,
    redirect_uri: redirectUri(provider),
    response_type: 'code',
    scope: SCOPES[provider],
    state: signState(userId, provider, email),
  });
  if (provider === 'google') {
    params.set('access_type', 'offline');
    params.set('prompt', 'consent');
    params.set('include_granted_scopes', 'true');
  } else {
    params.set('response_mode', 'query');
    params.set('prompt', 'select_account');
  }
  if (email) params.set('login_hint', email);
  return `${endpoints(provider, s).auth}?${params}`;
}

interface TokenResponse { access_token: string; refresh_token?: string; expires_in?: number; id_token?: string; error?: string; error_description?: string }

async function tokenRequest(provider: OAuthProvider, body: Record<string, string>): Promise<TokenResponse> {
  const s = await loadMailSettings();
  const c = client(provider, s);
  if (!c) throw new OAuthError('OAuth is not configured');
  const res = await fetch(endpoints(provider, s).token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, ...body }),
    signal: AbortSignal.timeout(15_000),
  });
  const data: TokenResponse = await res.json().catch(() => ({} as TokenResponse));
  if (!res.ok || !data.access_token) {
    const invalid = data.error === 'invalid_grant';
    throw new OAuthError(invalid ? 'Access was revoked or expired. Please sign in again.' : `Token request failed${data.error ? ` (${data.error})` : ''}`, invalid);
  }
  return data;
}

/** Email claimed by the provider's id_token (decoded only: it came straight from the token endpoint over TLS). */
function idTokenEmail(idToken?: string): string | null {
  if (!idToken) return null;
  const d: any = jwt.decode(idToken);
  const e = d?.email || d?.preferred_username || d?.upn;
  return typeof e === 'string' && e.includes('@') ? e.toLowerCase() : null;
}

export async function exchangeCode(provider: OAuthProvider, code: string) {
  const t = await tokenRequest(provider, { grant_type: 'authorization_code', code, redirect_uri: redirectUri(provider), scope: SCOPES[provider] });
  if (!t.refresh_token) throw new OAuthError('The provider did not return a refresh token. Remove the app from your account permissions and try again.');
  return {
    accessToken: t.access_token,
    refreshToken: t.refresh_token,
    expiresAt: new Date(Date.now() + (Number(t.expires_in) || 3600) * 1000),
    email: idTokenEmail(t.id_token),
  };
}

export async function refreshAccessToken(provider: OAuthProvider, refreshToken: string) {
  const extra: Record<string, string> = provider === 'microsoft' ? { scope: SCOPES.microsoft } : {};
  const t = await tokenRequest(provider, { grant_type: 'refresh_token', refresh_token: refreshToken, ...extra });
  return {
    accessToken: t.access_token,
    refreshToken: t.refresh_token || null, // Microsoft rotates refresh tokens
    expiresAt: new Date(Date.now() + (Number(t.expires_in) || 3600) * 1000),
  };
}
