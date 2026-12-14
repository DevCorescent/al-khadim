'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import {
  ArrowLeft, Save, FlaskConical, Trash2, Zap, Timer, Braces, Eye, MousePointerClick, CheckCircle, AlertCircle, Clock, XCircle,
  ChevronLeft, ChevronRight, Info,
} from 'lucide-react';
import { wrapEmailHtml, isFullHtmlDocument } from '@/lib/email/render';
import { DEFAULT_EMAIL_THEME, normalizeEmailTheme } from '@/lib/email/theme';
import ScaledEmailFrame from './builder/ScaledEmailFrame';
import { PageSkeleton, Spinner, TableSkeleton } from '@/components/ui/Loaders';

interface TagDef { key: string; label: string; sample: string }
interface CondField { key: string; label: string; type: 'multiselect' | 'number' | 'numberList' | 'checkboxes'; options?: { value: string; label: string }[]; default?: any; help?: string }
interface TriggerMeta { key: string; label: string; group: string; timed: boolean; subjectRecipient: string; tags: TagDef[]; conditions: CondField[] }

interface FormState {
  name: string; description: string; trigger: string; isActive: boolean; sendOnce: boolean;
  delayValue: number; delayUnit: 'minutes' | 'hours' | 'days';
  audience: 'SUBJECT' | 'STAFF' | 'CUSTOM'; staffRoles: string[]; customEmails: string;
  contentMode: 'template' | 'inline'; templateId: string; subject: string; html: string;
  module: string; conditions: Record<string, any>;
}

const STATUS_COLORS: Record<string, string> = {
  PENDING: 'bg-amber-100 text-amber-700', SENT: 'bg-emerald-100 text-emerald-700',
  FAILED: 'bg-red-100 text-red-700', CANCELLED: 'bg-gray-100 text-gray-500',
};
const STATUS_ICONS: Record<string, any> = { PENDING: Clock, SENT: CheckCircle, FAILED: AlertCircle, CANCELLED: XCircle };
const fmt = (v?: string | null) => v ? new Date(v).toLocaleString('en-AE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

function splitDelay(min: number): { delayValue: number; delayUnit: FormState['delayUnit'] } {
  if (min && min % 1440 === 0) return { delayValue: min / 1440, delayUnit: 'days' };
  if (min && min % 60 === 0) return { delayValue: min / 60, delayUnit: 'hours' };
  return { delayValue: min || 0, delayUnit: 'minutes' };
}
const toMinutes = (v: number, u: FormState['delayUnit']) => Math.round((Number(v) || 0) * (u === 'days' ? 1440 : u === 'hours' ? 60 : 1));

const escapeHtml = (v: string) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export default function AutomationEditor({ id, initialTrigger }: { id?: string; initialTrigger?: string }) {
  const router = useRouter();
  const qc = useQueryClient();
  const isNew = !id;
  const htmlRef = useRef<HTMLTextAreaElement>(null);
  const [runsPage, setRunsPage] = useState(1);

  const { data: meta } = useQuery({ queryKey: ['automation-meta'], queryFn: () => api.get('/emails/automations/meta').then(r => r.data) });
  const { data: rule, isLoading } = useQuery({
    queryKey: ['automation', id],
    queryFn: () => api.get(`/emails/automations/${id}`).then(r => r.data),
    enabled: !!id,
  });
  const { data: templates = [] } = useQuery<any[]>({ queryKey: ['email-templates', 'all'], queryFn: () => api.get('/emails/templates').then(r => r.data) });
  const { data: identities = [] } = useQuery<any[]>({ queryKey: ['email-identities'], queryFn: () => api.get('/emails/identities').then(r => r.data) });
  const { data: themeData } = useQuery({ queryKey: ['email-theme'], queryFn: () => api.get('/emails/theme').then(r => r.data), staleTime: 60_000 });
  const { data: runs, isLoading: runsLoading, isFetching: runsFetching } = useQuery({
    queryKey: ['automation-runs', id, runsPage],
    queryFn: () => api.get(`/emails/automations/${id}/runs`, { params: { page: runsPage, limit: 15 } }).then(r => r.data),
    enabled: !!id,
    placeholderData: keepPreviousData,
  });

  const [form, setForm] = useState<FormState | null>(null);
  const set = (patch: Partial<FormState>) => setForm(f => (f ? { ...f, ...patch } : f));

  // Hydrate once: from the saved rule, or defaults for a new one.
  useEffect(() => {
    if (form || !meta) return;
    if (id && !rule) return;
    if (rule) {
      setForm({
        name: rule.name, description: rule.description || '', trigger: rule.trigger, isActive: rule.isActive, sendOnce: rule.sendOnce,
        ...splitDelay(rule.delayMinutes),
        audience: rule.audience, staffRoles: rule.staffRoles || [], customEmails: rule.customEmails || '',
        contentMode: rule.html ? 'inline' : (rule.templateId ? 'template' : 'inline'),
        templateId: rule.templateId || '', subject: rule.subject || '', html: rule.html || '',
        module: rule.module || 'system', conditions: rule.conditions || {},
      });
    } else {
      const trigger = initialTrigger && meta.triggers.some((t: any) => t.key === initialTrigger) ? initialTrigger : meta.triggers[0].key;
      setForm({
        name: '', description: '', trigger, isActive: false, sendOnce: true, delayValue: 0, delayUnit: 'minutes',
        audience: 'SUBJECT', staffRoles: [], customEmails: '', contentMode: 'inline', templateId: '',
        subject: '', html: '<p>Dear {{firstName}},</p>\n<p></p>\n<p>Kind regards,<br/>Al Khadim Team</p>',
        module: 'system', conditions: defaultsFor(meta.triggers.find((t: any) => t.key === trigger)),
      });
    }
  }, [meta, rule, id, form, initialTrigger]);

  const trigger: TriggerMeta | undefined = meta?.triggers?.find((t: TriggerMeta) => t.key === form?.trigger);
  const theme = normalizeEmailTheme(themeData?.theme || DEFAULT_EMAIL_THEME);
  const assetBase = themeData?.assetBase || (typeof window !== 'undefined' ? window.location.origin : '');

  function defaultsFor(t?: TriggerMeta): Record<string, any> {
    const out: Record<string, any> = {};
    for (const c of t?.conditions || []) if (c.default !== undefined) out[c.key] = c.default;
    return out;
  }

  function payload() {
    const f = form!;
    return {
      name: f.name, description: f.description || null, trigger: f.trigger, isActive: f.isActive, sendOnce: f.sendOnce,
      delayMinutes: toMinutes(f.delayValue, f.delayUnit), audience: f.audience, staffRoles: f.staffRoles,
      customEmails: f.customEmails || null, module: f.module, conditions: f.conditions,
      templateId: f.contentMode === 'template' ? (f.templateId || null) : null,
      subject: f.contentMode === 'inline' ? f.subject : (f.subject || null),
      html: f.contentMode === 'inline' ? f.html : null,
    };
  }

  const save = useMutation({
    mutationFn: () => (isNew ? api.post('/emails/automations', payload()) : api.put(`/emails/automations/${id}`, payload())),
    onSuccess: (res) => {
      toast.success('Automation saved');
      qc.invalidateQueries({ queryKey: ['automations'] });
      qc.invalidateQueries({ queryKey: ['automation', id] });
      if (isNew) router.replace(`/admin/emails/automations/${res.data.id}`);
    },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to save'),
  });
  const test = useMutation({
    mutationFn: () => api.post('/emails/automations/test', payload()),
    onSuccess: (res) => toast.success(res.data?.message || 'Test sent'),
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to send test'),
  });
  const remove = useMutation({
    mutationFn: () => api.delete(`/emails/automations/${id}`),
    onSuccess: () => { toast.success('Automation deleted'); qc.invalidateQueries({ queryKey: ['automations'] }); router.push('/admin/emails/automations'); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to delete'),
  });

  function insertTag(key: string) {
    const tag = `{{${key}}}`;
    const el = htmlRef.current;
    if (!el || form?.contentMode !== 'inline') {
      navigator.clipboard?.writeText(tag).then(() => toast.success(`Copied ${tag}`)).catch(() => {});
      return;
    }
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    const next = el.value.slice(0, start) + tag + el.value.slice(end);
    set({ html: next });
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + tag.length, start + tag.length); });
  }

  const selectedTemplate = templates.find((t: any) => t.id === form?.templateId);
  const previewDoc = useMemo(() => {
    if (!form || form.contentMode !== 'inline') return '';
    const samples: Record<string, string> = {};
    for (const t of trigger?.tags || []) samples[t.key] = t.sample;
    const fill = (s: string, html: boolean) => s.replace(/\{\{\{?\s*([a-zA-Z0-9_.]+)\s*\}?\}\}/g, (_m, k) => {
      const v = samples[k] ?? '';
      return html && !/(Html|Block)$/.test(k) ? escapeHtml(v) : v;
    });
    const subject = fill(form.subject, false);
    const body = fill(form.html || '', true);
    return isFullHtmlDocument(body) ? body : wrapEmailHtml(body, theme, { assetBase, subject });
  }, [form, trigger, theme, assetBase]);

  if ((id && isLoading) || !form || !meta) return <PageSkeleton variant="form" />;

  const groups: string[] = [...new Set<string>(meta.triggers.map((t: TriggerMeta) => t.group))];
  const stats = rule?.stats;
  const marketing = !!form.conditions.marketing;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button onClick={() => router.push('/admin/emails/automations')} className="p-2 rounded-xl hover:bg-gray-100 text-gray-500"><ArrowLeft size={18} /></button>
          <div>
            <h1 className="text-lg font-bold text-gray-900">{isNew ? 'New automation' : form.name || 'Automation'}</h1>
            <p className="text-xs text-gray-400">{trigger?.label} → email {form.audience === 'SUBJECT' ? trigger?.subjectRecipient : form.audience === 'STAFF' ? 'staff' : 'fixed addresses'}</p>
          </div>
        </div>
        <div data-tour="automation-header-actions" className="flex items-center gap-2">
          <label data-tour="automation-active-toggle" className="flex items-center gap-2 text-sm font-semibold text-gray-700 mr-2 cursor-pointer">
            <button type="button" role="switch" aria-checked={form.isActive} onClick={() => set({ isActive: !form.isActive })}
              className={`relative w-10 h-6 rounded-full transition-colors ${form.isActive ? 'bg-emerald-500' : 'bg-gray-200'}`}>
              <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${form.isActive ? 'translate-x-4' : ''}`} />
            </button>
            {form.isActive ? 'On' : 'Off'}
          </label>
          <button data-tour="automation-send-test" onClick={() => test.mutate()} disabled={test.isPending}
            className="text-sm font-semibold px-3.5 py-2 rounded-xl border border-gray-200 text-gray-600 hover:bg-gray-50 flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed">
            {test.isPending ? <Spinner size={13} /> : <FlaskConical size={13} />} {test.isPending ? 'Sending…' : 'Send test to me'}
          </button>
          <button data-tour="automation-save" onClick={() => { if (!form.name.trim()) return toast.error('Give the automation a name'); save.mutate(); }} disabled={save.isPending}
            className="btn-primary text-sm py-2 px-4 flex items-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed">
            {save.isPending ? <Spinner size={14} onDark /> : <Save size={14} />} {save.isPending ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>

      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {[
            ['Queued', rule.sentCount], ['Delivered', stats.sent], ['Failed', stats.failed],
            ['Opened', stats.opened], ['Clicked', stats.clicked],
          ].map(([l, v]) => (
            <div key={l as string} className="bg-white rounded-2xl border border-gray-200 p-3.5">
              <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-0.5">{l}</p>
              <p className={`text-lg font-bold ${l === 'Failed' && Number(v) > 0 ? 'text-red-600' : 'text-gray-900'}`}>{Number(v || 0).toLocaleString()}</p>
            </div>
          ))}
        </div>
      )}

      <div className="grid lg:grid-cols-5 gap-5">
        <div className="lg:col-span-3 space-y-5">
          {/* When */}
          <section data-tour="automation-when" className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
            <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider">When</h3>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="label">Name *</label>
                <input className="input" value={form.name} onChange={e => set({ name: e.target.value })} placeholder="e.g. Invoice overdue reminder" />
              </div>
              <div>
                <label className="label">Trigger</label>
                <select className="input" value={form.trigger}
                  onChange={e => { const t = meta.triggers.find((x: any) => x.key === e.target.value); set({ trigger: e.target.value, conditions: { ...defaultsFor(t), marketing: form.conditions.marketing } }); }}>
                  {groups.map(g => (
                    <optgroup key={g} label={g}>
                      {meta.triggers.filter((t: TriggerMeta) => t.group === g).map((t: TriggerMeta) => (
                        <option key={t.key} value={t.key}>{t.label}{t.timed ? ' (timed)' : ''}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
            </div>
            {trigger?.timed && (
              <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2 flex items-start gap-1.5">
                <Timer size={12} className="mt-0.5 shrink-0" /> Timed trigger: checked automatically every 5 minutes. Each reminder is sent once per record and threshold.
              </p>
            )}
            {(trigger?.conditions?.length ?? 0) > 0 && (
              <div className="space-y-3">
                {trigger!.conditions.map(c => (
                  <ConditionInput key={c.key} field={c} value={form.conditions[c.key]}
                    onChange={v => set({ conditions: { ...form.conditions, [c.key]: v } })} />
                ))}
              </div>
            )}
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="label">Send</label>
                <div className="flex gap-2">
                  <input type="number" min={0} className="input w-24" value={form.delayValue}
                    onChange={e => set({ delayValue: Math.max(0, Number(e.target.value) || 0) })} />
                  <select className="input" value={form.delayUnit} onChange={e => set({ delayUnit: e.target.value as any })}>
                    <option value="minutes">minutes after</option>
                    <option value="hours">hours after</option>
                    <option value="days">days after</option>
                  </select>
                </div>
                <p className="text-[11px] text-gray-400 mt-1">0 = as soon as it happens (within a minute).</p>
              </div>
              {!trigger?.timed && (
                <label className="flex items-start gap-2 text-sm text-gray-700 cursor-pointer pt-6">
                  <input type="checkbox" className="mt-0.5" checked={form.sendOnce} onChange={e => set({ sendOnce: e.target.checked })} />
                  <span>Send only once per record<span className="block text-[11px] text-gray-400">Prevents duplicates if the same event fires again.</span></span>
                </label>
              )}
            </div>
          </section>

          {/* Who */}
          <section data-tour="automation-who" className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
            <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider">Who receives it</h3>
            <div className="grid sm:grid-cols-3 gap-2">
              {meta.audiences.map((a: any) => (
                <button key={a.value} type="button" onClick={() => set({ audience: a.value })}
                  className={`text-left px-3 py-2.5 rounded-xl border text-xs transition-colors ${form.audience === a.value ? 'bg-primary-50 border-primary-300 text-primary-700' : 'border-gray-200 text-gray-600 hover:border-gray-300'}`}>
                  <span className="block font-bold">{a.label}</span>
                  {a.value === 'SUBJECT' && <span className="block text-[11px] text-gray-400">Here: {trigger?.subjectRecipient}</span>}
                </button>
              ))}
            </div>
            {form.audience === 'STAFF' && (
              <div>
                <label className="label">Staff roles</label>
                <div className="flex flex-wrap gap-1.5">
                  {meta.staffRoles.map((r: string) => {
                    const on = form.staffRoles.includes(r);
                    return (
                      <button key={r} type="button" onClick={() => set({ staffRoles: on ? form.staffRoles.filter(x => x !== r) : [...form.staffRoles, r] })}
                        className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border ${on ? 'bg-primary-400 border-primary-400 text-white' : 'bg-white border-gray-200 text-gray-600 hover:border-primary-300'}`}>
                        {r.replace(/_/g, ' ')}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-gray-400 mt-1">Every active user with one of these roles (system or custom role) gets a copy.</p>
              </div>
            )}
            {form.audience === 'CUSTOM' && (
              <div>
                <label className="label">Email addresses</label>
                <textarea className="input" rows={2} value={form.customEmails} onChange={e => set({ customEmails: e.target.value })}
                  placeholder="accounts@alkhadim.ae, ops@alkhadim.ae" />
              </div>
            )}
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="label">Send from</label>
                <select className="input" value={form.module} onChange={e => set({ module: e.target.value })}>
                  {identities.map((i: any) => <option key={i.module} value={i.module}>{i.name} — {i.address}</option>)}
                </select>
              </div>
              <label className="flex items-start gap-2 text-sm text-gray-700 cursor-pointer pt-6">
                <input type="checkbox" className="mt-0.5" checked={marketing}
                  onChange={e => set({ conditions: { ...form.conditions, marketing: e.target.checked } })} />
                <span>Marketing email<span className="block text-[11px] text-gray-400">Adds an unsubscribe link and skips anyone who unsubscribed. Leave off for service emails (invoices, reminders) — those only skip addresses blocked for all mail.</span></span>
              </label>
            </div>
          </section>

          {/* What */}
          <section data-tour="automation-email" className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider">Email</h3>
              <div className="flex gap-1 bg-gray-100 rounded-lg p-0.5">
                {(['inline', 'template'] as const).map(m => (
                  <button key={m} type="button" onClick={() => set({ contentMode: m })}
                    className={`text-xs font-semibold px-3 py-1 rounded-md ${form.contentMode === m ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}>
                    {m === 'inline' ? 'Write it here' : 'Use a saved template'}
                  </button>
                ))}
              </div>
            </div>
            {form.contentMode === 'template' ? (
              <div className="space-y-3">
                <select className="input" value={form.templateId} onChange={e => set({ templateId: e.target.value })}>
                  <option value="">Select a template…</option>
                  {templates.map((t: any) => <option key={t.id} value={t.id}>{t.name}{t.category ? ` · ${t.category.toLowerCase()}` : ''}</option>)}
                </select>
                <div>
                  <label className="label">Subject override <span className="font-normal text-gray-400">(optional)</span></label>
                  <input className="input" value={form.subject} onChange={e => set({ subject: e.target.value })} placeholder={selectedTemplate?.subject || 'Uses the template subject'} />
                </div>
                <p className="text-[11px] text-gray-400 flex items-start gap-1.5"><Info size={12} className="mt-0.5 shrink-0" />The template is rendered in your brand theme, with this trigger&apos;s merge tags filled in.</p>
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="label">Subject *</label>
                  <input className="input" value={form.subject} onChange={e => set({ subject: e.target.value })} placeholder="e.g. Invoice {{invoiceNo}} is now overdue" />
                </div>
                <div>
                  <label className="label">Body (HTML) *</label>
                  <textarea ref={htmlRef} className="w-full font-mono text-xs p-3 rounded-xl border border-gray-200 outline-none focus:ring-2 focus:ring-primary-400/30 resize-y h-64"
                    value={form.html} onChange={e => set({ html: e.target.value })} spellCheck={false} />
                  <p className="text-[11px] text-gray-400 mt-1">Write the message only — the branded header, footer and styling are added automatically. Use &lt;p&gt;, &lt;strong&gt;, &lt;a href&gt;, &lt;ul&gt;.</p>
                </div>
              </div>
            )}
          </section>
        </div>

        <div className="lg:col-span-2 space-y-5">
          <section data-tour="automation-merge-tags" className="bg-white rounded-2xl border border-gray-200 p-5">
            <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2 flex items-center gap-1.5"><Braces size={12} /> Merge tags for this trigger</h3>
            <p className="text-[11px] text-gray-400 mb-3">{form.contentMode === 'inline' ? 'Click to insert at the cursor.' : 'Click to copy.'}</p>
            <div className="space-y-1 max-h-72 overflow-y-auto pr-1">
              {(trigger?.tags || []).filter(t => marketing || t.key !== 'unsubscribeUrl').map(t => (
                <button key={t.key} type="button" onClick={() => insertTag(t.key)}
                  className="w-full flex items-center justify-between gap-2 text-left px-2 py-1.5 rounded-lg hover:bg-amber-50">
                  <span className="font-mono text-[11px] font-semibold text-gray-800">{`{{${t.key}}}`}</span>
                  <span className="text-[11px] text-gray-400 truncate">{t.label}</span>
                </button>
              ))}
            </div>
          </section>

          {form.contentMode === 'inline' && previewDoc && (
            <section className="bg-white rounded-2xl border border-gray-200 p-4">
              <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">Preview (sample data)</h3>
              <ScaledEmailFrame srcDoc={previewDoc} width={theme.contentWidth + 40} />
            </section>
          )}

          {!isNew && (
            <button onClick={() => { if (remove.isPending) return; if (confirm('Delete this automation? Its history is kept on the sent emails.')) remove.mutate(); }}
              disabled={remove.isPending}
              className="w-full text-sm font-semibold px-4 py-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 flex items-center justify-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed">
              {remove.isPending ? <Spinner size={13} /> : <Trash2 size={13} />} {remove.isPending ? 'Deleting…' : 'Delete automation'}
            </button>
          )}
        </div>
      </div>

      {!isNew && (
        <section className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
          <div className="px-5 py-3 border-b border-gray-100 flex items-center justify-between">
            <h3 className="text-sm font-bold text-gray-900 flex items-center gap-1.5"><Zap size={14} className="text-amber-600" /> Run history {runsFetching && !runsLoading && <Spinner size={12} label="Updating" />}</h3>
            <span className="text-xs font-semibold bg-gray-100 text-gray-600 px-3 py-1 rounded-full">{runs?.total ?? 0}</span>
          </div>
          {runsLoading ? (
            <TableSkeleton rows={4} cols={6} className="border-0 rounded-none" />
          ) : !runs?.data?.length ? (
            <div className="p-8 text-center text-gray-400 text-sm">Nothing sent by this automation yet</div>
          ) : (
            <div aria-busy={runsFetching || undefined} className={`overflow-x-auto transition-opacity duration-200 ${runsFetching ? 'opacity-50 pointer-events-none' : ''}`}>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[10px] font-bold text-gray-400 uppercase tracking-wider bg-gray-50">
                    <th className="px-4 py-2">Status</th><th className="px-4 py-2">To</th><th className="px-4 py-2">Subject</th>
                    <th className="px-4 py-2">Send at</th><th className="px-4 py-2">Opened</th><th className="px-4 py-2">Clicked</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {runs.data.map((e: any) => {
                    const Icon = STATUS_ICONS[e.status] || Clock;
                    return (
                      <tr key={e.id} className="hover:bg-gray-50">
                        <td className="px-4 py-2.5">
                          <span title={e.error || ''} className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full ${STATUS_COLORS[e.status] || 'bg-gray-100 text-gray-600'}`}>
                            <Icon size={10} /> {e.status}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-gray-700">{e.recipientName ? `${e.recipientName} · ` : ''}<span className="text-gray-500">{e.to}</span></td>
                        <td className="px-4 py-2.5 text-gray-700 max-w-[260px] truncate">{e.subject}</td>
                        <td className="px-4 py-2.5 text-xs text-gray-500">{fmt(e.sentAt || e.sendAt)}</td>
                        <td className="px-4 py-2.5 text-xs">{e.openedAt ? <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold"><Eye size={11} /> {e.openCount}×</span> : <span className="text-gray-300">—</span>}</td>
                        <td className="px-4 py-2.5 text-xs">{e.clickedAt ? <span className="inline-flex items-center gap-1 text-amber-700 font-semibold"><MousePointerClick size={11} /> {e.clickCount}×</span> : <span className="text-gray-300">—</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {runs && runs.total > runs.limit && (
            <div className="px-5 py-3 border-t border-gray-100 flex items-center justify-between text-xs text-gray-500">
              <span>Page {runsPage} of {Math.ceil(runs.total / runs.limit)}</span>
              <div className="flex gap-2">
                <button onClick={() => setRunsPage(p => Math.max(1, p - 1))} disabled={runsPage <= 1} className="p-1.5 rounded border border-gray-200 disabled:opacity-40"><ChevronLeft size={14} /></button>
                <button onClick={() => setRunsPage(p => p + 1)} disabled={runsPage >= Math.ceil(runs.total / runs.limit)} className="p-1.5 rounded border border-gray-200 disabled:opacity-40"><ChevronRight size={14} /></button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function ConditionInput({ field, value, onChange }: { field: CondField; value: any; onChange: (v: any) => void }) {
  if (field.type === 'number') {
    return (
      <div className="max-w-xs">
        <label className="label">{field.label}</label>
        <input type="number" min={0} className="input" value={value ?? field.default ?? ''}
          onChange={e => onChange(e.target.value === '' ? undefined : Number(e.target.value))} />
        {field.help && <p className="text-[11px] text-gray-400 mt-1">{field.help}</p>}
      </div>
    );
  }
  if (field.type === 'numberList') {
    const arr: number[] = Array.isArray(value) ? value : (field.default || []);
    return (
      <div className="max-w-xs">
        <label className="label">{field.label}</label>
        <input className="input" defaultValue={arr.join(', ')} placeholder="30, 14, 7"
          onBlur={e => onChange(e.target.value.split(/[\s,]+/).map(Number).filter(n => Number.isFinite(n) && n > 0))} />
        <p className="text-[11px] text-gray-400 mt-1">Comma-separated, e.g. 30, 14, 7 — one email at each point.</p>
      </div>
    );
  }
  const selected: string[] = Array.isArray(value) ? value : (field.type === 'checkboxes' ? (field.default || []) : []);
  const toggle = (v: string) => onChange(selected.includes(v) ? selected.filter(x => x !== v) : [...selected, v]);
  return (
    <div>
      <label className="label">{field.label}</label>
      <div className="flex flex-wrap gap-1.5">
        {(field.options || []).map(o => (
          <button key={o.value} type="button" onClick={() => toggle(o.value)}
            className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border ${selected.includes(o.value) ? 'bg-primary-400 border-primary-400 text-white' : 'bg-white border-gray-200 text-gray-600 hover:border-primary-300'}`}>
            {o.label}
          </button>
        ))}
      </div>
      {field.help && <p className="text-[11px] text-gray-400 mt-1">{field.help}</p>}
    </div>
  );
}
