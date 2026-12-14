'use client';
/** Create / edit a deal, including contact, service line, headcount, fee type and next step. */
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import Modal from '@/components/admin/Modal';
import { Spinner } from '@/components/ui/Loaders';
import { useAuth } from '@/lib/auth';
import { useCurrency } from '@/lib/useSettings';
import {
  FEE_TYPES, FEE_TYPE_LABELS, STAGES, STAGE_LABELS, toDateInput, toLocalInput, useCrmUsers, useServiceLines,
} from './crmMeta';
import { CLIENT_SOURCE_OPTIONS } from './ClientFormModal';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** Deal to edit; omit to create. */
  deal?: any;
  /** Fixes the client (client detail page). */
  clientId?: string;
  onSaved?: (deal: any) => void;
}

export default function DealFormModal({ isOpen, onClose, deal, clientId: fixedClientId, onSaved }: Props) {
  const qc = useQueryClient();
  const me = useAuth(s => s.user);
  const { data: users = [] } = useCrmUsers();
  const { data: services = [] } = useServiceLines();
  const [form, setForm] = useState<any>({});
  const [titleTouched, setTitleTouched] = useState(false);
  const editing = !!deal?.id;
  // Company currency (Settings → General) is the default for new deals; read via a ref so
  // settings arriving late don't reset a form that is already open.
  const companyCurrency = useCurrency();
  const curRef = useRef(companyCurrency);
  curRef.current = companyCurrency;

  useEffect(() => {
    if (!isOpen) return;
    setTitleTouched(editing);
    setForm(editing ? {
      title: deal.title, clientId: deal.clientId, value: deal.value ?? '', currency: deal.currency || curRef.current,
      expectedCloseDate: toDateInput(deal.expectedCloseDate), ownerId: deal.ownerId || '', contactId: deal.contactId || '',
      serviceLine: deal.serviceLine || '', headcount: deal.headcount ?? '', feeType: deal.feeType || '', source: deal.source || '',
      nextStep: deal.nextStep || '', nextStepAt: toLocalInput(deal.nextStepAt), probability: deal.probability ?? '',
    } : {
      title: '', clientId: fixedClientId || '', value: '', currency: curRef.current, stage: 'LEAD', expectedCloseDate: '',
      ownerId: me?.id || '', contactId: '', serviceLine: '', headcount: '', feeType: '', source: '', nextStep: '', nextStepAt: '',
    });
  }, [isOpen, deal, editing, fixedClientId, me?.id]);

  const { data: clients = [], isLoading: clientsLoading } = useQuery({
    queryKey: ['clients-picker'],
    queryFn: () => api.get('/clients', { params: { limit: 500, sort: 'name' } }).then(r => r.data.data),
    enabled: isOpen && !fixedClientId,
    staleTime: 60_000,
  });
  const { data: contacts = [], isLoading: contactsLoading } = useQuery({
    queryKey: ['client-contacts', form.clientId],
    queryFn: () => api.get(`/clients/${form.clientId}/contacts`).then(r => r.data),
    enabled: isOpen && !!form.clientId,
  });

  // Default the contact to the client's primary contact on create.
  useEffect(() => {
    if (!editing && isOpen && contacts.length && !form.contactId) {
      const primary = contacts.find((c: any) => c.isPrimary) || contacts[0];
      setForm((f: any) => ({ ...f, contactId: primary.id }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contacts]);

  function set(k: string, v: any) {
    setForm((f: any) => {
      const next = { ...f, [k]: v };
      if (k === 'clientId') {
        next.contactId = '';
        if (!titleTouched) {
          const c = clients.find((c: any) => c.id === v);
          if (c) next.title = `${c.companyName} — ${services.find(s => s.slug === f.serviceLine)?.title || 'Opportunity'}`;
        }
      }
      if (k === 'serviceLine' && !titleTouched && !editing) {
        const cName = clients.find((c: any) => c.id === f.clientId)?.companyName;
        const sTitle = services.find(s => s.slug === v)?.title;
        if (cName) next.title = `${cName} — ${sTitle || 'Opportunity'}`;
      }
      return next;
    });
  }

  const save = useMutation({
    mutationFn: () => {
      const payload: any = {
        ...form,
        value: form.value === '' ? 0 : Number(form.value),
        headcount: form.headcount === '' ? null : Number(form.headcount),
        expectedCloseDate: form.expectedCloseDate || null,
        nextStepAt: form.nextStepAt ? new Date(form.nextStepAt).toISOString() : null,
        ownerId: form.ownerId || null,
      };
      if (editing) {
        delete payload.stage;
        if (payload.probability === '') delete payload.probability;
        return api.put(`/deals/${deal.id}`, payload).then(r => r.data);
      }
      delete payload.probability;
      return api.post('/deals', payload).then(r => r.data);
    },
    onSuccess: (saved: any) => {
      for (const k of ['deals-board', 'deals-stats', 'deal-detail', 'client-deals', 'crm-dashboard']) qc.invalidateQueries({ queryKey: [k] });
      toast.success(editing ? 'Deal updated' : 'Deal created');
      onClose();
      onSaved?.(saved);
    },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to save deal'),
  });

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={editing ? 'Edit Deal' : 'New Deal'} size="lg">
      <form onSubmit={e => { e.preventDefault(); save.mutate(); }} className="space-y-4" data-tour="crm-deal-form">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {!fixedClientId && (
            <div className="sm:col-span-2">
              <label className="label inline-flex items-center gap-1.5">Client * {clientsLoading && <Spinner size={11} />}</label>
              <select value={form.clientId || ''} onChange={e => set('clientId', e.target.value)} className="input" required>
                <option value="">{clientsLoading ? 'Loading clients…' : 'Select client…'}</option>
                {clients.map((c: any) => <option key={c.id} value={c.id}>{c.companyName}</option>)}
              </select>
            </div>
          )}
          <div>
            <label className="label">Service line</label>
            <select value={form.serviceLine || ''} onChange={e => set('serviceLine', e.target.value)} className="input">
              <option value="">Select…</option>
              {services.map(s => <option key={s.slug} value={s.slug}>{s.title}</option>)}
              {form.serviceLine && !services.some(s => s.slug === form.serviceLine) && <option value={form.serviceLine}>{form.serviceLine}</option>}
            </select>
          </div>
          <div>
            <label className="label inline-flex items-center gap-1.5">Contact {contactsLoading && !!form.clientId && <Spinner size={11} />}</label>
            <select value={form.contactId || ''} onChange={e => set('contactId', e.target.value)} className="input" disabled={!form.clientId}>
              <option value="">{contactsLoading && form.clientId ? 'Loading contacts…' : 'None'}</option>
              {contacts.map((c: any) => (
                <option key={c.id} value={c.id}>{c.name}{c.designation ? ` — ${c.designation}` : ''}{c.isDecisionMaker ? ' ★' : ''}</option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="label">Deal title *</label>
            <input required value={form.title || ''} onChange={e => { set('title', e.target.value); setTitleTouched(true); }}
              className="input" placeholder="e.g. Acme — 25 warehouse staff (outsourcing)" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className="label">Value</label>
              <input type="number" min={0} step="0.01" value={form.value} onChange={e => set('value', e.target.value)} className="input" placeholder="0" />
            </div>
            <div>
              <label className="label">Currency</label>
              <select value={form.currency || companyCurrency} onChange={e => set('currency', e.target.value)} className="input">
                {Array.from(new Set([companyCurrency, 'AED', 'USD', 'EUR', 'GBP', 'SAR', 'INR'])).map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="label">Fee type</label>
              <select value={form.feeType || ''} onChange={e => set('feeType', e.target.value)} className="input">
                <option value="">—</option>
                {FEE_TYPES.map(f => <option key={f} value={f}>{FEE_TYPE_LABELS[f]}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Headcount</label>
              <input type="number" min={0} step={1} value={form.headcount} onChange={e => set('headcount', e.target.value)} className="input" placeholder="—" />
            </div>
          </div>
          {!editing ? (
            <div>
              <label className="label">Stage</label>
              <select value={form.stage || 'LEAD'} onChange={e => set('stage', e.target.value)} className="input">
                {STAGES.filter(s => s !== 'LOST').map(s => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
              </select>
            </div>
          ) : (
            <div>
              <label className="label">Probability (%)</label>
              <input type="number" min={0} max={100} value={form.probability} onChange={e => set('probability', e.target.value)} className="input" />
            </div>
          )}
          <div>
            <label className="label">Expected close</label>
            <input type="date" value={form.expectedCloseDate || ''} onChange={e => set('expectedCloseDate', e.target.value)} className="input" />
          </div>
          <div>
            <label className="label">Owner</label>
            <select value={form.ownerId || ''} onChange={e => set('ownerId', e.target.value)} className="input">
              <option value="">Unassigned</option>
              {users.map(u => <option key={u.id} value={u.id}>{u.name}{u.id === me?.id ? ' (me)' : ''}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Source</label>
            <select value={form.source || ''} onChange={e => set('source', e.target.value)} className="input">
              <option value="">—</option>
              {CLIENT_SOURCE_OPTIONS.map(o => <option key={o} value={o}>{o}</option>)}
              {form.source && !CLIENT_SOURCE_OPTIONS.includes(form.source) && <option value={form.source}>{form.source}</option>}
            </select>
          </div>
        </div>

        <div className="rounded-2xl border border-amber-100 bg-amber-50/40 p-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="label">Next step</label>
            <input value={form.nextStep || ''} onChange={e => set('nextStep', e.target.value)} className="input" placeholder="e.g. Send proposal with rate card" />
          </div>
          <div>
            <label className="label">By</label>
            <input type="datetime-local" value={form.nextStepAt || ''} onChange={e => set('nextStepAt', e.target.value)} className="input" />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="btn-outline text-sm py-2 px-4">Cancel</button>
          <button type="submit" data-tour="crm-deal-form-save" disabled={save.isPending || !form.title?.trim() || !form.clientId} className="btn-primary text-sm py-2 px-4 disabled:opacity-50">
            {save.isPending && <Spinner size={14} onDark />}{save.isPending ? 'Saving…' : editing ? 'Save changes' : 'Create deal'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
