'use client';
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  AlertTriangle, ArrowLeft, ArrowRight, Check, CheckCircle2, Copy, Eye, EyeOff, KeyRound, Loader2,
  Lock, Mail, RefreshCw, SlidersHorizontal, Sparkles, X,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { clientPermissions } from '@/lib/permissions';
import {
  MODULE_GROUPS, MODULE_INFO, SENSITIVE, countPermissions, grantLabel, normalizePermissions,
  permissionsMissing, samePermissions, type Permissions,
} from '@/lib/permissionMatrix';
import PermissionEditor from './PermissionEditor';
import {
  GOLD, SYSTEM_ROLES, apiError, effectiveOf, generatePassword, hasOverrides, templateOf,
  templatePermissions, type CustomRole, type StaffUser,
} from './access';

type Step = 'details' | 'access' | 'review' | 'done';

const input = 'w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary-400/15 focus:border-primary-300 disabled:bg-gray-50 disabled:text-gray-400';
const labelCls = 'block text-xs font-semibold text-gray-600 mb-1.5';

export default function UserWizard({ editing, customRoles, onClose, initialTemplate, departments }: {
  editing: StaffUser | null;
  customRoles: CustomRole[];
  onClose: () => void;
  initialTemplate?: string;
  departments: string[];
}) {
  const qc = useQueryClient();
  const me = useAuth((s) => s.user);
  const isSuper = me?.role === 'SUPER_ADMIN';
  const myPerms = clientPermissions(me);
  const self = !!editing && editing.id === me?.id;

  const [step, setStep] = useState<Step>(editing ? 'details' : 'details');
  const [name, setName] = useState(editing?.name ?? '');
  const [email, setEmail] = useState(editing?.email ?? '');
  const [phone, setPhone] = useState(editing?.phone ?? '');
  const [department, setDepartment] = useState(editing?.department ?? '');
  const [password, setPassword] = useState(() => (editing ? '' : generatePassword()));
  const [showPass, setShowPass] = useState(false);
  const [sendInvite, setSendInvite] = useState(true);
  const [includePassword, setIncludePassword] = useState(true);

  const [template, setTemplate] = useState(editing ? templateOf(editing) : initialTemplate || 'RECRUITER');
  const base = useMemo(() => templatePermissions(template, customRoles), [template, customRoles]);
  const [customise, setCustomise] = useState(!!editing && hasOverrides(editing));
  const [perms, setPerms] = useState<Permissions>(() => (editing ? effectiveOf(editing, customRoles) : templatePermissions(initialTemplate || 'RECRUITER', customRoles)));
  const [created, setCreated] = useState<{ user: StaffUser; invited: boolean | string } | null>(null);

  const finalPerms = template === 'SUPER_ADMIN' ? base : customise ? normalizePermissions(perms) : base;
  const overrides = template !== 'SUPER_ADMIN' && customise && !samePermissions(perms, base);

  // Non-super-admins can only hand out what they hold (enforced on the server too).
  const beyond = (p: Permissions) => (isSuper ? [] : permissionsMissing(normalizePermissions(p), myPerms));
  const missing = beyond(finalPerms);

  const pickTemplate = (t: string) => {
    setTemplate(t);
    if (!customise) setPerms(templatePermissions(t, customRoles));
  };

  const detailsError =
    !name.trim() ? 'Enter the person’s name'
      : !/^\S+@\S+\.\S+$/.test(email.trim()) ? 'Enter a valid email address'
        : !editing && password.length < 8 ? 'The password needs at least 8 characters'
          : null;

  const payload = () => ({
    name: name.trim(),
    phone: phone.trim() || null,
    department: department.trim() || null,
    role: template.startsWith('custom:') ? 'VIEWER' : template,
    customRole: template.startsWith('custom:') ? template.slice(7) : null,
    permissions: overrides ? normalizePermissions(perms) : null,
  });

  const save = useMutation({
    mutationFn: async () => {
      if (editing) {
        const body: any = payload();
        if (self) { delete body.role; delete body.customRole; delete body.permissions; }
        return (await api.put(`/users/${editing.id}`, body)).data;
      }
      return (await api.post('/users', { ...payload(), email: email.trim(), password, sendInvite, includePassword })).data;
    },
    onSuccess: (data: any) => {
      qc.invalidateQueries({ queryKey: ['users'] });
      qc.invalidateQueries({ queryKey: ['custom-roles'] });
      if (editing) {
        toast.success('Changes saved');
        onClose();
      } else {
        setCreated({ user: data, invited: data.invited });
        setStep('done');
      }
    },
    onError: (e) => toast.error(apiError(e, 'Could not save the user')),
  });

  const steps: { key: Step; label: string }[] = editing
    ? [{ key: 'details', label: 'Details' }, { key: 'access', label: 'Access' }]
    : [{ key: 'details', label: 'Details' }, { key: 'access', label: 'Access' }, { key: 'review', label: 'Review' }];
  const idx = steps.findIndex((s) => s.key === step);

  const next = () => {
    if (step === 'details') {
      if (detailsError) return toast.error(detailsError);
      setStep('access');
    } else if (step === 'access') {
      if (missing.length) return toast.error('Remove the permissions you don’t hold yourself first');
      setStep('review');
    }
  };

  const copy = (text: string, what: string) => {
    navigator.clipboard?.writeText(text).then(() => toast.success(`${what} copied`), () => toast.error('Copy failed'));
  };

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="fixed inset-0 z-[70] flex justify-end">
      <motion.div className="absolute inset-0 bg-primary-900/40 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} onClick={onClose} />
      <motion.aside
        initial={{ x: '100%' }} animate={{ x: 0 }} transition={{ type: 'spring', damping: 32, stiffness: 320 }}
        role="dialog" aria-modal="true" aria-label={editing ? 'Edit user' : 'New user'}
        className="relative w-full sm:max-w-2xl lg:max-w-3xl h-full bg-[#FBFAF7] shadow-2xl flex flex-col pb-[env(safe-area-inset-bottom)]">
        {/* Header */}
        <div className="bg-primary-400 text-white px-5 sm:px-7 pt-5 pb-4 shrink-0">
          <div className="flex items-start gap-3">
            <div className="flex-1 min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C3A16A]">{editing ? 'Edit user' : 'New user'}</p>
              <h2 className="text-lg sm:text-xl font-bold truncate mt-0.5">{step === 'done' ? 'User created' : editing ? editing.name : name.trim() || 'Add a team member'}</h2>
            </div>
            <button onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-xl hover:bg-white/10 flex items-center justify-center"><X size={18} /></button>
          </div>
          {step !== 'done' && (
            <div className="flex items-center gap-2 mt-4">
              {steps.map((s, i) => (
                <button key={s.key} type="button"
                  onClick={() => { if (editing || i < idx) setStep(s.key); else if (i === idx + 1) next(); }}
                  className="flex items-center gap-2 group">
                  <span className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center transition-colors ${
                    i < idx ? 'bg-[#C3A16A] text-primary-400' : i === idx ? 'bg-white text-primary-400' : 'bg-white/15 text-white/70'
                  }`}>{i < idx ? <Check size={12} strokeWidth={3} /> : i + 1}</span>
                  <span className={`text-sm font-semibold ${i === idx ? 'text-white' : 'text-white/60 group-hover:text-white/80'}`}>{s.label}</span>
                  {i < steps.length - 1 && <span className="w-6 sm:w-10 h-px bg-white/20 mx-1" />}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Body */}
        <div data-tour="users-form" className="flex-1 overflow-y-auto px-5 sm:px-7 py-6">
          {step === 'details' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>Full name *</label>
                  <input className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Fatima Al Mansoori" autoFocus />
                </div>
                <div>
                  <label className={labelCls}>Work email *</label>
                  <input className={input} type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={!!editing} placeholder="name@company.ae" />
                  {editing && <p className="text-[11px] text-gray-400 mt-1">Email is the login and can’t be changed.</p>}
                </div>
                <div>
                  <label className={labelCls}>Phone</label>
                  <input className={input} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+971 50 000 0000" />
                </div>
                <div>
                  <label className={labelCls}>Department</label>
                  <input className={input} value={department} onChange={(e) => setDepartment(e.target.value)} list="user-departments" placeholder="e.g. Recruitment" />
                  <datalist id="user-departments">{departments.map((d) => <option key={d} value={d} />)}</datalist>
                </div>
              </div>

              {!editing && (
                <div className="rounded-2xl border border-gray-200 bg-white p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <KeyRound size={15} className="text-primary-400" />
                    <p className="text-sm font-bold text-gray-900">Sign-in password</p>
                  </div>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <input className={`${input} pr-10 font-mono`} type={showPass ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} />
                      <button type="button" onClick={() => setShowPass((v) => !v)} aria-label={showPass ? 'Hide password' : 'Show password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">{showPass ? <EyeOff size={15} /> : <Eye size={15} />}</button>
                    </div>
                    <button type="button" onClick={() => { setPassword(generatePassword()); setShowPass(true); }} title="Generate a strong password"
                      className="px-3 rounded-xl border border-gray-200 bg-white text-gray-600 hover:bg-gray-50"><RefreshCw size={15} /></button>
                    <button type="button" onClick={() => copy(password, 'Password')} title="Copy password"
                      className="px-3 rounded-xl border border-gray-200 bg-white text-gray-600 hover:bg-gray-50"><Copy size={15} /></button>
                  </div>
                  <PasswordStrength value={password} />
                </div>
              )}
              {editing && (
                <p className="text-xs text-gray-500 flex items-center gap-2"><Lock size={13} /> Use “Reset password” on the user’s row to change their password.</p>
              )}
            </div>
          )}

          {step === 'access' && (
            <div className="space-y-6">
              {self && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 flex gap-2">
                  <Lock size={15} className="shrink-0 mt-0.5" /> You can’t change your own access. Ask another administrator.
                </div>
              )}
              <div>
                <p className="text-sm font-bold text-gray-900">Start from a role</p>
                <p className="text-xs text-gray-500 mb-3">Pick the closest match. You can fine-tune individual permissions below.</p>
                <div data-tour="users-form-role" className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {[
                    ...SYSTEM_ROLES.filter((r) => r.role !== 'SUPER_ADMIN' || isSuper).map((r) => ({
                      key: r.role, label: r.label, description: r.description, Icon: r.icon, color: r.role === 'SUPER_ADMIN' ? GOLD : '#102638', custom: false,
                    })),
                    ...customRoles.map((r) => ({
                      key: `custom:${r.name}`, label: r.name, description: r.description || 'Custom role', Icon: Sparkles, color: r.color, custom: true,
                    })),
                  ].map((t) => {
                    const p = templatePermissions(t.key, customRoles);
                    const blocked = beyond(p).length > 0;
                    const active = template === t.key;
                    return (
                      <button key={t.key} type="button" disabled={self || (blocked && !active)} onClick={() => pickTemplate(t.key)}
                        className={`text-left rounded-2xl border p-3.5 transition-all flex gap-3 ${
                          active ? 'border-primary-400 bg-white shadow-[0_0_0_3px_rgba(16,38,56,0.08)]' : 'border-gray-200 bg-white hover:border-gray-300'
                        } disabled:opacity-50 disabled:cursor-not-allowed`}>
                        <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: `${t.color}14`, color: t.color }}>
                          <t.Icon size={16} />
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="flex items-center gap-2">
                            <span className="text-sm font-bold text-gray-900 truncate">{t.label}</span>
                            {t.custom && <span className="text-[10px] font-bold uppercase tracking-wide text-[#8A6D42] bg-[#C3A16A]/15 px-1.5 py-0.5 rounded">Custom</span>}
                            {active && <CheckCircle2 size={15} className="ml-auto text-primary-400 shrink-0" />}
                          </span>
                          <span className="block text-xs text-gray-500 leading-snug mt-0.5 line-clamp-2">{t.description}</span>
                          <span className="block text-[11px] text-gray-400 mt-1">
                            {blocked ? 'Includes access you don’t have' : `${countPermissions(p)} permissions`}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {template === 'SUPER_ADMIN' ? (
                <div className="rounded-2xl border border-[#C3A16A]/40 bg-[#C3A16A]/10 px-4 py-3 text-sm text-[#6B5330] flex gap-2">
                  <AlertTriangle size={15} className="shrink-0 mt-0.5" /> Super Admins have every permission, including managing roles and other Super Admins. Give this to as few people as possible.
                </div>
              ) : (
                <div className="space-y-3">
                  <label className={`flex items-start gap-3 rounded-2xl border bg-white p-3.5 ${self ? 'opacity-50' : 'cursor-pointer'} ${customise ? 'border-primary-300' : 'border-gray-200'}`}>
                    <input type="checkbox" className="mt-1 accent-[#102638] w-4 h-4" disabled={self} checked={customise}
                      onChange={(e) => { setCustomise(e.target.checked); setPerms(base); }} />
                    <span>
                      <span className="flex items-center gap-2 text-sm font-bold text-gray-900"><SlidersHorizontal size={14} /> Fine-tune permissions for this person</span>
                      <span className="block text-xs text-gray-500 mt-0.5">Add or remove individual permissions on top of the role. Later changes to the role won’t affect them.</span>
                    </span>
                  </label>
                  <PermissionEditor value={customise ? perms : base} onChange={customise && !self ? setPerms : undefined}
                    readOnly={!customise || self} base={customise ? base : null} grantedOnly={!customise} />
                </div>
              )}

              {missing.length > 0 && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  <p className="font-semibold flex items-center gap-2"><AlertTriangle size={14} /> You can only give access you have yourself</p>
                  <p className="text-xs mt-1">Remove: {missing.slice(0, 6).map(grantLabel).join(', ')}{missing.length > 6 ? ` and ${missing.length - 6} more` : ''}</p>
                </div>
              )}
            </div>
          )}

          {step === 'review' && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5">
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
                  <Row k="Name" v={name} />
                  <Row k="Email" v={email} />
                  <Row k="Department" v={department || '—'} />
                  <Row k="Phone" v={phone || '—'} />
                  <Row k="Role" v={template.startsWith('custom:') ? template.slice(7) : SYSTEM_ROLES.find((r) => r.role === template)?.label} />
                  <Row k="Permissions" v={`${countPermissions(finalPerms)}${overrides ? ' (fine-tuned)' : ''}`} />
                </dl>
              </div>
              <AccessSummary perms={finalPerms} />
              <div className="rounded-2xl border border-gray-200 bg-white p-4 space-y-3">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input type="checkbox" className="mt-1 accent-[#102638] w-4 h-4" checked={sendInvite} onChange={(e) => setSendInvite(e.target.checked)} />
                  <span>
                    <span className="flex items-center gap-2 text-sm font-bold text-gray-900"><Mail size={14} /> Email a welcome message with the sign-in link</span>
                    <span className="block text-xs text-gray-500 mt-0.5">Sent to {email || 'their email'} from the system mailbox.</span>
                  </span>
                </label>
                {sendInvite && (
                  <label className="flex items-start gap-3 cursor-pointer pl-7">
                    <input type="checkbox" className="mt-1 accent-[#102638] w-4 h-4" checked={includePassword} onChange={(e) => setIncludePassword(e.target.checked)} />
                    <span className="text-sm text-gray-700">Include the temporary password <span className="block text-xs text-gray-500">Otherwise, share it with them yourself.</span></span>
                  </label>
                )}
              </div>
            </div>
          )}

          {step === 'done' && created && (
            <div className="space-y-5">
              <div className="flex flex-col items-center text-center py-4">
                <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', damping: 14 }}
                  className="w-16 h-16 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mb-3"><CheckCircle2 size={32} /></motion.div>
                <p className="text-lg font-bold text-gray-900">{created.user.name} can now sign in</p>
                <p className="text-sm text-gray-500 mt-1">
                  {created.invited === true ? `A welcome email was sent to ${created.user.email}.`
                    : typeof created.invited === 'string' ? 'The account was created, but the welcome email could not be sent.' : 'No email was sent. Share the details below.'}
                </p>
                {typeof created.invited === 'string' && <p className="text-xs text-red-500 mt-1">{created.invited}</p>}
              </div>
              <div className="rounded-2xl border border-gray-200 bg-white divide-y divide-gray-100">
                {[['Sign-in page', `${window.location.origin}/login`], ['Email', created.user.email], ['Password', password]].map(([k, v]) => (
                  <div key={k} className="flex items-center gap-3 px-4 py-3">
                    <span className="text-xs font-semibold text-gray-500 w-24 shrink-0">{k}</span>
                    <span className="flex-1 text-sm font-mono text-gray-900 truncate">{v}</span>
                    <button type="button" onClick={() => copy(v, k)} className="text-gray-400 hover:text-primary-400" aria-label={`Copy ${k}`}><Copy size={15} /></button>
                  </div>
                ))}
              </div>
              <button type="button" onClick={() => copy(`Sign in: ${window.location.origin}/login\nEmail: ${created.user.email}\nPassword: ${password}`, 'Login details')}
                className="w-full py-2.5 rounded-xl border border-gray-200 bg-white text-sm font-semibold text-gray-700 hover:bg-gray-50 flex items-center justify-center gap-2">
                <Copy size={14} /> Copy all login details
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 border-t border-gray-200 bg-white px-5 sm:px-7 py-3.5 flex items-center gap-2">
          {step === 'done' ? (
            <>
              <button type="button" onClick={() => {
                setCreated(null); setName(''); setEmail(''); setPhone(''); setPassword(generatePassword()); setStep('details');
              }} className="px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold text-gray-700 hover:bg-gray-50">Add another</button>
              <button type="button" onClick={onClose} className="ml-auto px-5 py-2.5 rounded-xl bg-primary-400 text-white text-sm font-bold hover:bg-primary-500">Done</button>
            </>
          ) : (
            <>
              {!editing && idx > 0 ? (
                <button type="button" onClick={() => setStep(steps[idx - 1].key)} className="px-3.5 py-2.5 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-100 flex items-center gap-1.5"><ArrowLeft size={15} /> Back</button>
              ) : (
                <button type="button" onClick={onClose} className="px-3.5 py-2.5 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-100">Cancel</button>
              )}
              <span className="hidden sm:block text-xs text-gray-400 ml-2">{template !== 'SUPER_ADMIN' && overrides ? 'Fine-tuned permissions' : ''}</span>
              {editing ? (
                <button type="button" disabled={save.isPending || !!detailsError || missing.length > 0} onClick={() => save.mutate()}
                  className="ml-auto px-5 py-2.5 rounded-xl bg-primary-400 text-white text-sm font-bold hover:bg-primary-500 disabled:opacity-50 flex items-center gap-2">
                  {save.isPending && <Loader2 size={14} className="animate-spin" />} Save changes
                </button>
              ) : step === 'review' ? (
                <button type="button" disabled={save.isPending} onClick={() => save.mutate()}
                  className="ml-auto px-5 py-2.5 rounded-xl bg-primary-400 text-white text-sm font-bold hover:bg-primary-500 disabled:opacity-50 flex items-center gap-2">
                  {save.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={15} />} Create user
                </button>
              ) : (
                <button type="button" onClick={next}
                  className="ml-auto px-5 py-2.5 rounded-xl bg-primary-400 text-white text-sm font-bold hover:bg-primary-500 flex items-center gap-2">
                  Continue <ArrowRight size={15} />
                </button>
              )}
            </>
          )}
        </div>
      </motion.aside>
    </div>,
    document.body,
  );
}

function Row({ k, v }: { k: string; v?: string | null }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-gray-500">{k}</dt>
      <dd className="font-semibold text-gray-900 truncate">{v || '—'}</dd>
    </div>
  );
}

function PasswordStrength({ value }: { value: string }) {
  const score = [value.length >= 8, value.length >= 12, /[A-Z]/.test(value) && /[a-z]/.test(value), /\d/.test(value), /[^A-Za-z0-9]/.test(value)].filter(Boolean).length;
  const label = score <= 2 ? 'Weak' : score <= 3 ? 'Fair' : score === 4 ? 'Good' : 'Strong';
  const color = score <= 2 ? '#DC2626' : score <= 3 ? '#D97706' : score === 4 ? GOLD : '#059669';
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1 grid grid-cols-5 gap-1">
        {[0, 1, 2, 3, 4].map((i) => <span key={i} className="h-1 rounded-full" style={{ background: i < score ? color : '#E5E7EB' }} />)}
      </div>
      <span className="text-xs font-semibold" style={{ color }}>{label}</span>
    </div>
  );
}

/** Plain-language summary of what a set of permissions allows, with sensitive grants called out. */
export function AccessSummary({ perms }: { perms: Permissions }) {
  const sensitive = Object.entries(perms).flatMap(([m, acts]) => acts.filter((a) => SENSITIVE[m]?.includes(a)).map((a) => `${m}.${a}`));
  const groups = MODULE_GROUPS.map((g) => ({
    g,
    items: Object.keys(perms).filter((m) => MODULE_INFO[m]?.group === g && perms[m].length),
  })).filter((x) => x.items.length);
  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-gray-200 bg-white p-4">
        <p className="text-sm font-bold text-gray-900 mb-3">What they can do</p>
        {groups.length === 0 ? <p className="text-sm text-gray-400">No access. They will only be able to sign in.</p> : (
          <div className="space-y-3">
            {groups.map(({ g, items }) => (
              <div key={g}>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 mb-1.5">{g}</p>
                <ul className="space-y-1">
                  {items.map((m) => {
                    const acts = perms[m];
                    const onlyView = acts.length === 1 && acts[0] === 'view';
                    return (
                      <li key={m} className="flex items-start gap-2 text-sm">
                        <Check size={14} className="text-emerald-600 mt-0.5 shrink-0" />
                        <span><b className="font-semibold text-gray-900">{MODULE_INFO[m]?.label}</b>
                          <span className="text-gray-500"> — {onlyView ? 'view only' : acts.filter((a) => a !== 'view').map((a) => grantLabel(`${m}.${a}`).split(': ')[1].toLowerCase()).join(', ')}</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
      {sensitive.length > 0 && (
        <div className="rounded-2xl border border-[#C3A16A]/40 bg-[#C3A16A]/10 p-4">
          <p className="text-sm font-bold text-[#6B5330] flex items-center gap-2"><AlertTriangle size={14} /> Sensitive permissions</p>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {sensitive.map((s) => <span key={s} className="text-xs font-semibold px-2 py-1 rounded-lg bg-white/70 text-[#6B5330]">{grantLabel(s)}</span>)}
          </div>
        </div>
      )}
    </div>
  );
}
