/**
 * Mail provider presets (GET /api/mail/providers) and auto-detection
 * (POST /api/mail/detect): email domain first, then MX records, then the generic
 * `mail.<domain>` hosting fallback. See docs/mail/CONTRACT.md.
 */
import dns from 'dns';

export type AuthKind = 'password' | 'oauth_google' | 'oauth_microsoft';

export interface ServerSettings { host: string; port: number; secure: boolean | 'ssl' | 'starttls' }

export interface ProviderPreset {
  key: string;
  name: string;
  logo: string;
  imap: { host: string; port: number; secure: boolean };
  smtp: { host: string; port: number; secure: 'ssl' | 'starttls' };
  auth: AuthKind[];
  help: { steps: string[]; appPasswordUrl?: string; notes?: string };
}

const imap = (host: string, port = 993, secure = true) => ({ host, port, secure });
const smtp = (host: string, port = 465, secure: 'ssl' | 'starttls' = 'ssl') => ({ host, port, secure });

const GENERIC_STEPS = [
  'Use your full email address as the username.',
  'Use the password of the mailbox (the one you use for webmail).',
  'If your host requires it, enable IMAP access in the mailbox settings.',
];

export const PROVIDERS: ProviderPreset[] = [
  {
    key: 'google', name: 'Google Workspace / Gmail', logo: '/mail/providers/google.svg',
    imap: imap('imap.gmail.com'), smtp: smtp('smtp.gmail.com'),
    auth: ['oauth_google', 'password'],
    help: {
      steps: [
        'Turn on 2-Step Verification for your Google account (myaccount.google.com → Security).',
        'Open the App passwords page and create a password for "Mail".',
        'Copy the 16-character password and paste it here (spaces are fine).',
        'Workspace users: your admin must allow IMAP and app passwords for your organisation.',
      ],
      appPasswordUrl: 'https://myaccount.google.com/apppasswords',
      notes: 'Signing in with Google is recommended when your administrator has configured it.',
    },
  },
  {
    key: 'microsoft', name: 'Microsoft 365 / Outlook.com', logo: '/mail/providers/microsoft.svg',
    imap: imap('outlook.office365.com'), smtp: smtp('smtp.office365.com', 587, 'starttls'),
    auth: ['oauth_microsoft'],
    help: {
      steps: [
        'Click "Sign in with Microsoft" and approve access to your mailbox.',
        'Microsoft 365 admins: IMAP and authenticated SMTP must be enabled for the mailbox.',
      ],
      notes: 'Microsoft has disabled password (basic) authentication for IMAP. Sign-in with Microsoft must be configured by your administrator in Settings → Mail integrations.',
    },
  },
  {
    key: 'zoho', name: 'Zoho Mail (.com)', logo: '/mail/providers/zoho.svg',
    imap: imap('imap.zoho.com'), smtp: smtp('smtp.zoho.com'), auth: ['password'],
    help: {
      steps: [
        'In Zoho Mail open Settings → Mail Accounts → IMAP and enable IMAP access.',
        'If two-factor authentication is on, create an application-specific password.',
        'Use that password here.',
      ],
      appPasswordUrl: 'https://accounts.zoho.com/home#security/app_password',
    },
  },
  {
    key: 'zoho_eu', name: 'Zoho Mail (.eu)', logo: '/mail/providers/zoho.svg',
    imap: imap('imap.zoho.eu'), smtp: smtp('smtp.zoho.eu'), auth: ['password'],
    help: { steps: ['Enable IMAP in Zoho Mail settings.', 'Use an application-specific password if 2FA is on.'], appPasswordUrl: 'https://accounts.zoho.eu/home#security/app_password' },
  },
  {
    key: 'zoho_in', name: 'Zoho Mail (.in)', logo: '/mail/providers/zoho.svg',
    imap: imap('imap.zoho.in'), smtp: smtp('smtp.zoho.in'), auth: ['password'],
    help: { steps: ['Enable IMAP in Zoho Mail settings.', 'Use an application-specific password if 2FA is on.'], appPasswordUrl: 'https://accounts.zoho.in/home#security/app_password' },
  },
  {
    key: 'titan', name: 'Titan (Hostinger, GoDaddy)', logo: '/mail/providers/titan.svg',
    imap: imap('imap.titan.email'), smtp: smtp('smtp.titan.email'), auth: ['password'],
    help: { steps: ['Use your full Titan email address and mailbox password.', 'IMAP is enabled by default on Titan mailboxes.'] },
  },
  {
    key: 'godaddy', name: 'GoDaddy Professional Email', logo: '/mail/providers/godaddy.svg',
    imap: imap('imap.secureserver.net'), smtp: smtp('smtpout.secureserver.net'), auth: ['password'],
    help: { steps: ['Use your full email address and mailbox password.', 'Microsoft 365 from GoDaddy mailboxes should use "Microsoft 365" instead.'] },
  },
  {
    key: 'hostinger', name: 'Hostinger Email', logo: '/mail/providers/hostinger.svg',
    imap: imap('imap.hostinger.com'), smtp: smtp('smtp.hostinger.com'), auth: ['password'],
    help: { steps: ['Use your full email address and the mailbox password set in hPanel → Emails.'] },
  },
  {
    key: 'namecheap', name: 'Namecheap Private Email', logo: '/mail/providers/namecheap.svg',
    imap: imap('mail.privateemail.com'), smtp: smtp('mail.privateemail.com'), auth: ['password'],
    help: { steps: ['Use your full email address and the Private Email mailbox password.'] },
  },
  {
    key: 'yahoo', name: 'Yahoo Mail', logo: '/mail/providers/yahoo.svg',
    imap: imap('imap.mail.yahoo.com'), smtp: smtp('smtp.mail.yahoo.com'), auth: ['password'],
    help: {
      steps: ['Open Yahoo Account Security.', 'Generate an app password for "Other app".', 'Paste it here.'],
      appPasswordUrl: 'https://login.yahoo.com/account/security',
    },
  },
  {
    key: 'icloud', name: 'iCloud Mail', logo: '/mail/providers/icloud.svg',
    imap: imap('imap.mail.me.com'), smtp: smtp('smtp.mail.me.com', 587, 'starttls'), auth: ['password'],
    help: {
      steps: ['Sign in at appleid.apple.com.', 'Under Sign-In and Security choose App-Specific Passwords and create one.', 'Use your iCloud address and that password.'],
      appPasswordUrl: 'https://appleid.apple.com/account/manage',
    },
  },
  {
    key: 'aol', name: 'AOL Mail', logo: '/mail/providers/aol.svg',
    imap: imap('imap.aol.com'), smtp: smtp('smtp.aol.com'), auth: ['password'],
    help: { steps: ['Open AOL Account Security.', 'Generate an app password and paste it here.'], appPasswordUrl: 'https://login.aol.com/account/security' },
  },
  {
    key: 'fastmail', name: 'Fastmail', logo: '/mail/providers/fastmail.svg',
    imap: imap('imap.fastmail.com'), smtp: smtp('smtp.fastmail.com'), auth: ['password'],
    help: { steps: ['In Fastmail open Settings → Privacy & Security → Integrations.', 'Create an app password with IMAP and SMTP access.'], appPasswordUrl: 'https://app.fastmail.com/settings/security/integrations' },
  },
  {
    key: 'yandex', name: 'Yandex Mail', logo: '/mail/providers/yandex.svg',
    imap: imap('imap.yandex.com'), smtp: smtp('smtp.yandex.com'), auth: ['password'],
    help: { steps: ['Enable IMAP in Yandex Mail settings → Email clients.', 'Create an app password for mail and use it here.'], appPasswordUrl: 'https://id.yandex.com/security/app-passwords' },
  },
  {
    key: 'rackspace', name: 'Rackspace Email', logo: '/mail/providers/rackspace.svg',
    imap: imap('secure.emailsrvr.com'), smtp: smtp('secure.emailsrvr.com'), auth: ['password'],
    help: { steps: ['Use your full email address and mailbox password.'] },
  },
  {
    key: 'cpanel', name: 'cPanel / web hosting', logo: 'server',
    imap: imap('mail.<domain>'), smtp: smtp('mail.<domain>'), auth: ['password'],
    help: { steps: GENERIC_STEPS, notes: 'Most hosting control panels (cPanel, Plesk, DirectAdmin) use mail.<your domain>. Check "Connect devices" in your control panel for the exact server names.' },
  },
  {
    key: 'custom', name: 'Other (manual setup)', logo: 'settings',
    imap: imap(''), smtp: smtp(''), auth: ['password'],
    help: { steps: ['Enter the IMAP and SMTP server details from your email provider.'] },
  },
];

export const PROVIDER_KEYS = new Set(PROVIDERS.map((p) => p.key));
export const providerByKey = (key: string) => PROVIDERS.find((p) => p.key === key) || null;

/** Domains that identify a provider directly. */
const DOMAIN_MAP: Record<string, string> = {
  'gmail.com': 'google', 'googlemail.com': 'google',
  'outlook.com': 'microsoft', 'hotmail.com': 'microsoft', 'live.com': 'microsoft', 'msn.com': 'microsoft',
  'outlook.ae': 'microsoft', 'hotmail.co.uk': 'microsoft',
  'zoho.com': 'zoho', 'zohomail.com': 'zoho', 'zoho.eu': 'zoho_eu', 'zohomail.eu': 'zoho_eu', 'zoho.in': 'zoho_in', 'zohomail.in': 'zoho_in',
  'yahoo.com': 'yahoo', 'ymail.com': 'yahoo', 'rocketmail.com': 'yahoo', 'yahoo.co.uk': 'yahoo', 'yahoo.co.in': 'yahoo',
  'icloud.com': 'icloud', 'me.com': 'icloud', 'mac.com': 'icloud',
  'aol.com': 'aol',
  'fastmail.com': 'fastmail', 'fastmail.fm': 'fastmail',
  'yandex.com': 'yandex', 'yandex.ru': 'yandex', 'ya.ru': 'yandex',
  'titan.email': 'titan',
};

/** MX host → provider. Order matters: the first match wins. */
const MX_RULES: [RegExp, string][] = [
  [/(^|\.)(google\.com|googlemail\.com)$/i, 'google'],
  [/(^|\.)protection\.outlook\.com$/i, 'microsoft'],
  [/(^|\.)mail\.protection\.office365\.(com|us)$/i, 'microsoft'],
  [/^mx\d*\.zoho\.eu$/i, 'zoho_eu'],
  [/^mx\d*\.zoho\.in$/i, 'zoho_in'],
  [/^mx\d*\.zoho(mail)?\.[a-z.]+$/i, 'zoho'],
  [/(^|\.)titan\.email$/i, 'titan'],
  [/(^|\.)secureserver\.net$/i, 'godaddy'],
  [/(^|\.)hostinger\.[a-z.]+$/i, 'hostinger'],
  [/(^|\.)privateemail\.com$/i, 'namecheap'],
  [/(^|\.)yahoodns\.net$/i, 'yahoo'],
  [/(^|\.)icloud\.com$/i, 'icloud'],
  [/(^|\.)messagingengine\.com$/i, 'fastmail'],
  [/(^|\.)yandex\.(net|ru|com)$/i, 'yandex'],
  [/(^|\.)emailsrvr\.com$/i, 'rackspace'],
];

export function mxToProvider(exchanges: string[]): string | null {
  for (const host of exchanges) {
    const h = host.replace(/\.$/, '').toLowerCase();
    for (const [re, key] of MX_RULES) if (re.test(h)) return key;
  }
  return null;
}

export function domainOf(email: string): string | null {
  const m = /^[^\s@]+@([^\s@]+\.[^\s@]+)$/.exec(String(email || '').trim().toLowerCase());
  return m ? m[1] : null;
}

/** Concrete server settings for a preset (fills `<domain>` for the hosting preset). */
export function settingsFor(p: ProviderPreset, domain: string) {
  const fill = (h: string) => h.replace('<domain>', domain);
  return { imap: { ...p.imap, host: fill(p.imap.host) }, smtp: { ...p.smtp, host: fill(p.smtp.host) } };
}

async function resolveMxWithTimeout(domain: string, ms = 4000): Promise<string[]> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const recs = await Promise.race([
      dns.promises.resolveMx(domain),
      new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), ms); }),
    ]);
    return recs.sort((a, b) => a.priority - b.priority).map((r) => r.exchange);
  } catch {
    return [];
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface DetectResult {
  provider: string | null;
  confidence: 'high' | 'medium' | 'low';
  source: 'domain' | 'mx' | 'fallback';
  settings: { imap: ProviderPreset['imap']; smtp: ProviderPreset['smtp'] };
  auth: AuthKind[];
}

export async function detectProvider(email: string, mxLookup = resolveMxWithTimeout): Promise<DetectResult | null> {
  const domain = domainOf(email);
  if (!domain) return null;
  const direct = DOMAIN_MAP[domain];
  if (direct) {
    const p = providerByKey(direct)!;
    return { provider: p.key, confidence: 'high', source: 'domain', ...{ settings: settingsFor(p, domain) }, auth: p.auth };
  }
  const mx = await mxLookup(domain);
  const fromMx = mxToProvider(mx);
  if (fromMx) {
    const p = providerByKey(fromMx)!;
    return { provider: p.key, confidence: 'high', source: 'mx', settings: settingsFor(p, domain), auth: p.auth };
  }
  const generic = providerByKey('cpanel')!;
  return { provider: null, confidence: 'low', source: 'fallback', settings: settingsFor(generic, domain), auth: generic.auth };
}
