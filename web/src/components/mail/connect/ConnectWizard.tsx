'use client';
import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft, ArrowRight, Check, CheckCircle2, ChevronDown, ExternalLink, Eye, EyeOff, Info, Lock, Mail, RefreshCw, Server, ShieldCheck, X, XCircle,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { errorText, mailApi, mailKeys, useMailAccounts, useProviders } from '@/lib/mail/api';
import type { DetectResult, MailAccount, ProviderPreset, ServerSettings, TestResult } from '@/lib/mail/types';
import { ACCOUNT_COLORS, isEmail, textToHtml } from '@/lib/mail/format';
import { useMail } from '@/lib/mail/store';
import { Spinner } from '@/components/ui/Loaders';
import { Button, Dialog, Field, cx, inputCls } from '../ui';
import ProviderLogo from './ProviderLogo';

type Step = 'email' | 'auth' | 'test' | 'profile' | 'done';
const STEPS: { key: Step; label: string }[] = [
  { key: 'email', label: 'Email' }, { key: 'auth', label: 'Sign in' }, { key: 'test', label: 'Test' }, { key: 'profile', label: 'Details' }, { key: 'done', label: 'Done' },
];

type Imap = { host: string; port: number; secure: boolean };
type Smtp = { host: string; port: number; secure: 'ssl' | 'starttls' };
const toImap = (s?: ServerSettings): Imap => ({ host: s?.host || '', port: Number(s?.port) || 993, secure: s?.secure === undefined ? true : s.secure === true || s.secure === 'ssl' });
const toSmtp = (s?: ServerSettings): Smtp => ({ host: s?.host || '', port: Number(s?.port) || 465, secure: s?.secure === 'starttls' || (s?.secure === false) || Number(s?.port) === 587 ? 'starttls' : 'ssl' });

/** Turns raw IMAP/SMTP errors into something a person can act on. */
export function friendlyError(raw?: string, provider?: string | null) {
  const e = (raw || '').toLowerCase();
  if (!e) return 'Connection failed.';
  if (/auth|credential|password|login|535|invalid user|logon/.test(e)) {
    return ['google', 'yahoo', 'icloud', 'aol', 'zoho'].some((p) => provider?.startsWith(p))
      ? 'The password was rejected. This provider needs an app password, not your normal password. Follow the steps above.'
      : 'The email or password was rejected. Check them and try again.';
  }
  if (/enotfound|getaddrinfo|dns/.test(e)) return 'That server name could not be found. Check the host in Advanced settings.';
  if (/timeout|timed out|etimedout/.test(e)) return 'The server didn’t answer in time. Check the port and security setting.';
  if (/econnrefused|refused/.test(e)) return 'The server refused the connection. The port may be wrong.';
  if (/certificate|self.signed|tls|ssl/.test(e)) return 'A secure connection couldn’t be made (certificate or SSL/STARTTLS mismatch).';
  if (/imap.*disabled|not enabled|web login/.test(e)) return 'IMAP access is turned off for this mailbox. Enable IMAP in your mail settings.';
  return raw!;
}

export interface WizardProps {
  variant?: 'modal' | 'page';
  open?: boolean;
  onClose?: () => void;
  /** Re-authenticate an existing account instead of adding one. */
  reauth?: MailAccount | null;
}

export default function ConnectWizard({ variant = 'modal', open = true, onClose, reauth }: WizardProps) {
  const body = <WizardBody variant={variant} onClose={onClose} reauth={reauth} key={reauth?.id || 'new'} />;
  if (variant === 'page') return body;
  return (
    <Dialog open={open} onClose={() => onClose?.()} width={560} hideClose labelledBy="connect-title">
      {body}
    </Dialog>
  );
}

function WizardBody({ variant, onClose, reauth }: { variant: 'modal' | 'page'; onClose?: () => void; reauth?: MailAccount | null }) {
  const qc = useQueryClient();
  const navigate = useMail((s) => s.navigate);
  const { data: providers = [] } = useProviders();
  const { data: accounts = [] } = useMailAccounts();

  const [step, setStep] = useState<Step>(reauth ? 'auth' : 'email');
  const [email, setEmail] = useState(reauth?.email || '');
  const [detecting, setDetecting] = useState(false);
  const [detect, setDetect] = useState<DetectResult | null>(null);
  const [providerKey, setProviderKey] = useState<string | null>(reauth?.provider || null);
  const [choosing, setChoosing] = useState(false);
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [username, setUsername] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const [imap, setImap] = useState<Imap>(toImap());
  const [smtp, setSmtp] = useState<Smtp>(toSmtp());
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<TestResult | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [color, setColor] = useState(ACCOUNT_COLORS[accounts.length % ACCOUNT_COLORS.length]);
  const [signature, setSignature] = useState('');
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<MailAccount | null>(null);
  const [oauthBusy, setOauthBusy] = useState<string | null>(null);

  const provider: ProviderPreset | undefined = providers.find((p) => p.key === providerKey);
  const auth = provider?.auth || detect?.auth || ['password'];
  const help = provider?.help || (detect as any)?.help as ProviderPreset['help'] | undefined;
  const oauthKind = auth.find((a) => a.startsWith('oauth_')) as 'oauth_google' | 'oauth_microsoft' | undefined;
  const oauthReady = !!oauthKind && !!(provider?.oauthConfigured ?? (oauthKind === 'oauth_google' ? detect?.oauthConfigured?.google : detect?.oauthConfigured?.microsoft));
  const passwordAllowed = auth.includes('password');
  const domain = email.split('@')[1] || '';

  // Servers come from detection, the account being reconnected, or a preset the user picks.
  const applyPreset = (p: ProviderPreset) => {
    const sub = (h: string) => h.replace('example.com', domain || 'example.com').replace('<domain>', domain);
    setImap(toImap({ ...p.imap, host: sub(p.imap.host) }));
    setSmtp(toSmtp({ ...p.smtp, host: sub(p.smtp.host) }));
  };

  useEffect(() => {
    if (!reauth) return;
    setDisplayName(reauth.displayName); setColor(reauth.color);
    const r = reauth as any;
    if (r.imap) setImap(toImap(r.imap));
    if (r.smtp) setSmtp(toSmtp(r.smtp));
    if (r.username && r.username !== reauth.email) setUsername(r.username);
  }, [reauth]);

  const runDetect = async () => {
    if (!isEmail(email)) return toast.error('Enter a valid email address');
    setDetecting(true);
    try {
      const d = await mailApi.detect(email.trim());
      setDetect(d);
      setProviderKey(d.provider || null);
      if (!d.provider) setAdvanced(true);
      if (d.settings) { setImap(toImap(d.settings.imap)); setSmtp(toSmtp(d.settings.smtp)); }
      if (!displayName) setDisplayName(email.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()));
      setStep('auth');
    } catch (e) {
      // Detection is a convenience: fall back to manual settings.
      setProviderKey('custom'); setAdvanced(true); setStep('auth');
      toast.error(errorText(e, 'Couldn’t detect your provider. Enter the server settings below.'));
    } finally { setDetecting(false); }
  };

  const body = () => ({ email: email.trim(), username: username.trim() || undefined, password, imap, smtp });

  const runTest = async () => {
    setStep('test'); setTesting(true); setTest(null);
    try { setTest(await mailApi.test(body())); }
    catch (e) { setTest({ ok: false, imap: { ok: false, error: errorText(e) }, smtp: { ok: false, error: 'Not tested' } }); }
    finally { setTesting(false); }
  };

  const save = async () => {
    setSaving(true);
    try {
      if (reauth) {
        await mailApi.updateAccount(reauth.id, { password, imap, smtp, username: username.trim() || undefined, status: 'active' });
        toast.success('Account reconnected');
        qc.invalidateQueries({ queryKey: mailKeys.all });
        onClose?.();
        return;
      }
      const acc = await mailApi.createAccount({
        ...body(), displayName: displayName.trim() || email, color, provider: providerKey || 'custom',
        signatureHtml: signature.trim() ? textToHtml(signature.trim()) : undefined,
      });
      setCreated(acc);
      setStep('done');
      qc.invalidateQueries({ queryKey: mailKeys.all });
    } catch (e) { toast.error(errorText(e, 'Could not add the account')); } finally { setSaving(false); }
  };

  const oauth = async () => {
    const kind = oauthKind === 'oauth_google' ? 'google' : 'microsoft';
    setOauthBusy(kind);
    try { window.location.href = await mailApi.oauthStart(kind, email.trim() || undefined); }
    catch (e) { toast.error(errorText(e, 'Could not start sign-in')); setOauthBusy(null); }
  };

  const stepIndex = STEPS.findIndex((s) => s.key === step);
  const title = reauth ? `Reconnect ${reauth.email}` : step === 'done' ? 'You’re all set' : 'Connect your mailbox';

  return (
    <div className={cx(variant === 'page' && 'w-full')}>
      {/* Header */}
      <div className="flex items-start gap-3 pt-1">
        <div className="flex-1 min-w-0">
          <h2 id="connect-title" className="text-[18px] font-bold text-[#102638]">{title}</h2>
          <p className="text-[13px] text-slate-500 mt-0.5">
            {step === 'done' ? 'We’re fetching your recent mail now.' : 'Works with Google, Microsoft 365, Zoho, Titan, GoDaddy and any IMAP mailbox. Only you can read it.'}
          </p>
        </div>
        {variant === 'modal' && <button onClick={onClose} aria-label="Close" className="w-8 h-8 -mr-2 rounded-lg flex items-center justify-center text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X size={17} /></button>}
      </div>

      {/* Stepper */}
      {!reauth && (
        <ol className="flex items-center gap-1.5 mt-5 mb-6" aria-label="Progress">
          {STEPS.map((s, i) => (
            <li key={s.key} className="flex-1 min-w-0" aria-current={i === stepIndex ? 'step' : undefined}>
              <div className={cx('h-1 rounded-full transition-colors', i <= stepIndex ? 'bg-[#102638]' : 'bg-slate-200', i === stepIndex && 'bg-gradient-to-r from-[#102638] to-[#C3A16A]')} />
              <span className={cx('hidden sm:block mt-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em]', i <= stepIndex ? 'text-[#102638]' : 'text-slate-400')}>{s.label}</span>
            </li>
          ))}
        </ol>
      )}
      {reauth && <div className="h-5" />}

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={step + (choosing ? '-choose' : '')} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.16 }}>
          {/* ── Step 1: email ── */}
          {step === 'email' && (
            <form onSubmit={(e) => { e.preventDefault(); runDetect(); }} className="space-y-4">
              <Field label="Your work email">
                <div className="relative">
                  <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input data-autofocus autoFocus type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com" className={inputCls + ' pl-9 h-11 text-[14.5px]'} />
                </div>
              </Field>
              <Button type="submit" variant="primary" className="w-full h-11" loading={detecting} disabled={!email.trim()}>
                Continue <ArrowRight size={16} />
              </Button>
              <p className="flex items-center justify-center gap-1.5 text-[12px] text-slate-400"><Lock size={12} /> Credentials are encrypted. Nothing is sent without you.</p>
            </form>
          )}

          {/* ── Step 2: provider + auth ── */}
          {step === 'auth' && !choosing && (
            <div className="space-y-4">
              <div className="flex items-center gap-3 p-3 rounded-xl bg-[#F7F5F0] ring-1 ring-slate-200/70">
                <span className="w-11 h-11 rounded-xl bg-white ring-1 ring-slate-200 flex items-center justify-center shrink-0"><ProviderLogo providerKey={providerKey} logo={provider?.logo || detect?.logo || undefined} size={26} /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-bold text-[#102638] truncate">{provider?.name || detect?.name || 'Your mail server'}</p>
                  <p className="text-[12px] text-slate-500 truncate">{email}</p>
                </div>
                {!reauth && <Button size="sm" variant="ghost" onClick={() => setChoosing(true)}>Change</Button>}
              </div>

              {oauthKind && oauthReady && (
                <>
                  <button type="button" onClick={oauth} disabled={!!oauthBusy}
                    className="w-full h-12 rounded-xl ring-1 ring-slate-300 bg-white flex items-center justify-center gap-3 text-[14px] font-semibold text-slate-800 hover:bg-slate-50 hover:ring-slate-400 transition disabled:opacity-60">
                    {oauthBusy ? <Spinner size={16} /> : <ProviderLogo providerKey={oauthKind === 'oauth_google' ? 'google' : 'microsoft'} size={20} />}
                    Sign in with {oauthKind === 'oauth_google' ? 'Google' : 'Microsoft'}
                  </button>
                  <p className="text-[12px] text-slate-500 text-center -mt-1">Recommended: no password needed, and you can revoke access any time.</p>
                  {passwordAllowed && <Divider>or use an app password</Divider>}
                </>
              )}

              {oauthKind && !oauthReady && !passwordAllowed && (
                <div className="flex gap-3 p-3.5 rounded-xl bg-amber-50 ring-1 ring-amber-200 text-[13px] text-amber-900">
                  <Info size={17} className="shrink-0 mt-0.5 text-amber-600" />
                  <div>
                    <p className="font-semibold">Microsoft sign-in isn’t set up yet</p>
                    <p className="mt-0.5 text-amber-800/90">{help?.notes || 'Microsoft has turned off password sign-in for IMAP.'} A Super Admin can enable it in Admin → Settings → Mail integrations.</p>
                  </div>
                </div>
              )}

              {passwordAllowed && (
                <>
                  {!!help?.steps?.length && (
                    <div className="rounded-xl ring-1 ring-slate-200 p-4">
                      <p className="text-[12.5px] font-bold text-[#102638] mb-2.5">{oauthKind ? 'Create an app password' : 'Before you start'}</p>
                      <ol className="space-y-2">
                        {help!.steps.map((s, i) => (
                          <li key={i} className="flex gap-2.5 text-[13px] text-slate-600 leading-snug">
                            <span className="w-5 h-5 rounded-full bg-[#102638] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-px">{i + 1}</span>{s}
                          </li>
                        ))}
                      </ol>
                      {help!.appPasswordUrl && (
                        <a href={help!.appPasswordUrl} target="_blank" rel="noopener noreferrer"
                          className="mt-3 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#102638] hover:underline">
                          Open {(provider?.name || detect?.name || 'account').split(' ')[0]} security settings <ExternalLink size={12} />
                        </a>
                      )}
                      {help!.notes && <p className="mt-2 text-[12px] text-slate-500">{help!.notes}</p>}
                    </div>
                  )}
                  <Field label={oauthKind || help?.appPasswordUrl ? 'App password' : 'Password'}>
                    <div className="relative">
                      <input type={showPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password"
                        data-autofocus={!oauthReady || undefined} className={inputCls + ' pr-10 h-11'} placeholder={oauthKind || help?.appPasswordUrl ? 'Paste the app password' : 'Mailbox password'}
                        onKeyDown={(e) => { if (e.key === 'Enter' && password) runTest(); }} />
                      <button type="button" onClick={() => setShowPw((s) => !s)} aria-label={showPw ? 'Hide password' : 'Show password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700">
                        {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </Field>

                  <div className="rounded-xl ring-1 ring-slate-200 overflow-hidden">
                    <button type="button" onClick={() => setAdvanced((a) => !a)} aria-expanded={advanced}
                      className="w-full flex items-center gap-2 px-4 h-11 text-[13px] font-semibold text-slate-600 hover:bg-slate-50">
                      <Server size={15} className="text-slate-400" /> Advanced server settings
                      <span className="ml-2 text-[11.5px] font-normal text-slate-400 truncate hidden sm:inline">{imap.host || 'not set'}</span>
                      <ChevronDown size={15} className={cx('ml-auto text-slate-400 transition-transform', advanced && 'rotate-180')} />
                    </button>
                    {advanced && (
                      <div className="px-4 pb-4 pt-1 space-y-3 border-t border-slate-100">
                        <Field label="Username" hint="Usually your full email address."><input value={username} onChange={(e) => setUsername(e.target.value)} placeholder={email} className={inputCls} /></Field>
                        <ServerRow label="Incoming (IMAP)" host={imap.host} port={imap.port}
                          security={imap.secure ? 'ssl' : 'starttls'} onChange={(h, p, s) => setImap({ host: h, port: p, secure: s === 'ssl' })} />
                        <ServerRow label="Outgoing (SMTP)" host={smtp.host} port={smtp.port}
                          security={smtp.secure} onChange={(h, p, s) => setSmtp({ host: h, port: p, secure: s })} />
                      </div>
                    )}
                  </div>
                </>
              )}

              <div className="flex items-center gap-2 pt-1">
                {!reauth && <Button variant="ghost" onClick={() => setStep('email')}><ArrowLeft size={15} /> Back</Button>}
                {passwordAllowed && <Button variant="primary" className="ml-auto" disabled={!password || !imap.host || !smtp.host} onClick={runTest}>Test connection <ArrowRight size={15} /></Button>}
              </div>
            </div>
          )}

          {step === 'auth' && choosing && (
            <div>
              <p className="text-[13px] text-slate-500 mb-3">Choose your email provider</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-[46vh] overflow-y-auto p-0.5">
                {providers.map((p) => (
                  <button key={p.key} type="button" onClick={() => { setProviderKey(p.key); applyPreset(p); setChoosing(false); if (p.key === 'custom' || p.key === 'cpanel') setAdvanced(true); }}
                    className={cx('flex flex-col items-center gap-2 p-3 rounded-xl ring-1 text-center transition',
                      p.key === providerKey ? 'ring-2 ring-[#102638] bg-[#F7F5F0]' : 'ring-slate-200 hover:ring-slate-300 hover:bg-slate-50')}>
                    <ProviderLogo providerKey={p.key} logo={p.logo} size={28} />
                    <span className="text-[12px] font-semibold text-slate-700 leading-tight">{p.name}</span>
                  </button>
                ))}
              </div>
              <Button variant="ghost" className="mt-3" onClick={() => setChoosing(false)}><ArrowLeft size={15} /> Back</Button>
            </div>
          )}

          {/* ── Step 3: test ── */}
          {step === 'test' && (
            <div className="space-y-4">
              <div className="rounded-xl ring-1 ring-slate-200 divide-y divide-slate-100">
                <CheckRow label="Receiving mail" sub={`IMAP · ${imap.host}:${imap.port}`} state={testing ? 'busy' : test?.imap.ok ? 'ok' : 'fail'} error={test && !test.imap.ok ? friendlyError(test.imap.error, providerKey) : undefined} />
                <CheckRow label="Sending mail" sub={`SMTP · ${smtp.host}:${smtp.port}`} state={testing ? 'busy' : test?.smtp.ok ? 'ok' : 'fail'} error={test && !test.smtp.ok ? friendlyError(test.smtp.error, providerKey) : undefined} />
              </div>
              {!testing && test?.ok && (
                <p className="flex items-center gap-2 text-[13px] font-semibold text-emerald-700"><ShieldCheck size={16} /> Connected securely. No email was sent.</p>
              )}
              <div className="flex items-center gap-2">
                <Button variant="ghost" onClick={() => setStep('auth')} disabled={testing}><ArrowLeft size={15} /> {test && !test.ok ? 'Fix settings' : 'Back'}</Button>
                {!testing && test && !test.ok && <Button variant="secondary" onClick={runTest}><RefreshCw size={14} /> Try again</Button>}
                {!testing && test?.ok && (
                  reauth
                    ? <Button variant="primary" className="ml-auto" loading={saving} onClick={save}>Save &amp; reconnect</Button>
                    : <Button variant="primary" className="ml-auto" onClick={() => setStep('profile')}>Continue <ArrowRight size={15} /></Button>
                )}
              </div>
            </div>
          )}

          {/* ── Step 4: profile ── */}
          {step === 'profile' && (
            <div className="space-y-4">
              <Field label="Your name" hint="Shown to people you email."><input data-autofocus value={displayName} onChange={(e) => setDisplayName(e.target.value)} className={inputCls} /></Field>
              <div>
                <span className="block text-[12px] font-semibold text-slate-600 mb-2">Colour</span>
                <ColorSwatches value={color} onChange={setColor} />
              </div>
              <Field label="Signature" hint="Optional. Added to new messages from this account.">
                <textarea value={signature} onChange={(e) => setSignature(e.target.value)} rows={4} placeholder={`Best regards,\n${displayName || 'Your name'}\nAl Khadim`}
                  className={inputCls + ' h-auto py-2 resize-none'} />
              </Field>
              <div className="flex items-center gap-2 pt-1">
                <Button variant="ghost" onClick={() => setStep('test')}><ArrowLeft size={15} /> Back</Button>
                <Button variant="primary" className="ml-auto" loading={saving} onClick={save}>Add account</Button>
              </div>
            </div>
          )}

          {/* ── Step 5: done ── */}
          {step === 'done' && created && <DoneStep account={created} onOpen={() => { navigate({ view: 'inbox', accountId: created.id }); onClose?.(); }} />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function Divider({ children }: { children: React.ReactNode }) {
  return <div className="flex items-center gap-3 text-[11.5px] text-slate-400"><span className="flex-1 h-px bg-slate-200" />{children}<span className="flex-1 h-px bg-slate-200" /></div>;
}

export function ColorSwatches({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Account colour">
      {ACCOUNT_COLORS.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={value === c} aria-label={c} onClick={() => onChange(c)}
          className={cx('w-8 h-8 rounded-full flex items-center justify-center transition-transform hover:scale-110 ring-offset-2', value === c && 'ring-2 ring-[#102638]')}
          style={{ background: c }}>
          {value === c && <Check size={14} className="text-white" strokeWidth={3} />}
        </button>
      ))}
    </div>
  );
}

function ServerRow({ label, host, port, security, onChange }: { label: string; host: string; port: number; security: 'ssl' | 'starttls'; onChange: (h: string, p: number, s: 'ssl' | 'starttls') => void }) {
  return (
    <div>
      <span className="block text-[12px] font-semibold text-slate-600 mb-1.5">{label}</span>
      <div className="grid grid-cols-[1fr_76px] sm:grid-cols-[1fr_80px_120px] gap-2">
        <input aria-label={`${label} host`} value={host} onChange={(e) => onChange(e.target.value, port, security)} placeholder="mail.example.com" className={inputCls} />
        <input aria-label={`${label} port`} type="number" value={port} onChange={(e) => onChange(host, Number(e.target.value), security)} className={inputCls} />
        <select aria-label={`${label} security`} value={security} onChange={(e) => onChange(host, port, e.target.value as any)} className={inputCls + ' col-span-2 sm:col-span-1'}>
          <option value="ssl">SSL/TLS</option><option value="starttls">STARTTLS</option>
        </select>
      </div>
    </div>
  );
}

function CheckRow({ label, sub, state, error }: { label: string; sub: string; state: 'busy' | 'ok' | 'fail'; error?: string }) {
  return (
    <div className="flex items-start gap-3 p-4">
      <span className="w-8 h-8 flex items-center justify-center shrink-0">
        {state === 'busy' ? <Spinner size={20} /> : state === 'ok'
          ? <motion.span initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}><CheckCircle2 size={24} className="text-emerald-600" /></motion.span>
          : <XCircle size={24} className="text-red-500" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-semibold text-slate-800">{label}</p>
        <p className="text-[12px] text-slate-400 truncate">{sub}</p>
        {error && <p className="mt-1.5 text-[12.5px] text-red-600 leading-snug">{error}</p>}
      </div>
    </div>
  );
}

function DoneStep({ account, onOpen }: { account: MailAccount; onOpen: () => void }) {
  const { data: accounts = [] } = useMailAccounts();
  const live = accounts.find((a) => a.id === account.id) || account;
  const qc = useQueryClient();
  const synced = !!live.lastSyncAt;
  useEffect(() => {
    if (synced) return;
    const t = setInterval(() => qc.invalidateQueries({ queryKey: mailKeys.accounts }), 3000);
    return () => clearInterval(t);
  }, [synced, qc]);
  return (
    <div className="text-center py-2">
      <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }}
        className="mx-auto w-16 h-16 rounded-2xl flex items-center justify-center text-white shadow-[0_14px_30px_-12px_rgba(16,38,56,0.6)]" style={{ background: live.color }}>
        <Check size={30} strokeWidth={3} />
      </motion.div>
      <p className="mt-4 text-[15px] font-bold text-[#102638]">{live.displayName}</p>
      <p className="text-[13px] text-slate-500">{live.email}</p>
      <div className="mt-6 text-left rounded-xl ring-1 ring-slate-200 p-4">
        <div className="flex items-center justify-between text-[12.5px] mb-2">
          <span className="font-semibold text-slate-700">{synced ? 'First sync complete' : 'Syncing your recent mail…'}</span>
          <span className="text-slate-400">{live.status === 'error' ? 'Needs attention' : synced ? 'Done' : 'Usually under a minute'}</span>
        </div>
        <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
          {synced ? <div className="h-full w-full bg-emerald-500" /> : <motion.div className="h-full w-1/3 rounded-full bg-gradient-to-r from-[#102638] to-[#C3A16A]" animate={{ x: ['-100%', '300%'] }} transition={{ repeat: Infinity, duration: 1.4, ease: 'easeInOut' }} />}
        </div>
        {live.lastError && <p className="mt-2 text-[12px] text-red-600">{friendlyError(live.lastError)}</p>}
      </div>
      <Button variant="primary" className="mt-6 w-full h-11" onClick={onOpen}>Open inbox <ArrowRight size={15} /></Button>
    </div>
  );
}

