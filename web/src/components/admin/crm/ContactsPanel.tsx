'use client';
/** Client contacts: cards with quick actions, add / edit / delete, primary + billing flags. */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import Modal from '@/components/admin/Modal';
import { CardGridSkeleton, Spinner } from '@/components/ui/Loaders';
import {
  Phone, Mail, MessageCircle, Linkedin, Plus, Pencil, Trash2, Star, Receipt, Crown, UserRound, ListTodo,
} from 'lucide-react';
import { waDigits } from './crmMeta';
import TaskDrawer from './TaskDrawer';

const EMPTY = {
  name: '', designation: '', department: '', email: '', phone: '', mobile: '', linkedin: '',
  isPrimary: false, isBilling: false, isDecisionMaker: false, notes: '',
};

export default function ContactsPanel({ clientId }: { clientId: string }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<any | null>(null);
  const [form, setForm] = useState<any>(EMPTY);
  const [taskFor, setTaskFor] = useState<any | null>(null);

  const { data: contacts = [], isLoading } = useQuery({
    queryKey: ['client-contacts', clientId],
    queryFn: () => api.get(`/clients/${clientId}/contacts`).then(r => r.data),
  });

  function refresh() {
    qc.invalidateQueries({ queryKey: ['client-contacts', clientId] });
    qc.invalidateQueries({ queryKey: ['client-detail', clientId] });
    qc.invalidateQueries({ queryKey: ['clients'] });
  }

  const save = useMutation({
    mutationFn: () => editing?.id
      ? api.put(`/clients/${clientId}/contacts/${editing.id}`, form)
      : api.post(`/clients/${clientId}/contacts`, form),
    onSuccess: () => { refresh(); toast.success(editing?.id ? 'Contact updated' : 'Contact added'); setEditing(null); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to save contact'),
  });

  const patch = useMutation({
    mutationFn: ({ id, body }: { id: string; body: any }) => api.put(`/clients/${clientId}/contacts/${id}`, body),
    onSuccess: () => { refresh(); toast.success('Contact updated'); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to update contact'),
  });

  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/clients/${clientId}/contacts/${id}`),
    onSuccess: () => { refresh(); toast.success('Contact deleted'); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to delete contact'),
  });

  function open(c: any | null) {
    setEditing(c || {});
    setForm(c ? { ...EMPTY, ...Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v ?? ''])) } : EMPTY);
  }
  const set = (k: string, v: any) => setForm((f: any) => ({ ...f, [k]: v }));

  return (
    <div className="space-y-4" data-tour="crm-contacts">
      <div className="flex items-center justify-between">
        <div>
          <p className="font-bold text-gray-800">Contacts ({contacts.length})</p>
          <p className="text-xs text-gray-400">People you deal with at this company. The primary contact is used on invoices and portal emails.</p>
        </div>
        <button onClick={() => open(null)} data-tour="crm-contacts-add"
          className="flex items-center gap-1.5 bg-primary-400 text-white text-xs font-bold px-3 py-2 rounded-xl hover:bg-primary-500 shrink-0">
          <Plus size={13} /> Add Contact
        </button>
      </div>

      {isLoading ? (
        <CardGridSkeleton count={3} className="md:grid-cols-2" />
      ) : contacts.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 py-12 text-center text-gray-400 text-sm">No contacts yet</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {contacts.map((c: any) => {
            const phone = c.mobile || c.phone;
            return (
              <div key={c.id} className={`bg-white rounded-2xl border shadow-sm p-4 flex flex-col ${c.isPrimary ? 'border-amber-200' : 'border-gray-100'}`}>
                <div className="flex items-start gap-3">
                  <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 font-bold ${c.isPrimary ? 'bg-amber-50 text-amber-700' : 'bg-primary-50 text-primary-500'}`}>
                    {c.name?.[0]?.toUpperCase() || <UserRound size={16} />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-gray-900 text-sm truncate">{c.name}</p>
                    <p className="text-xs text-gray-500 truncate">{[c.designation, c.department].filter(Boolean).join(' · ') || '—'}</p>
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {c.isPrimary && <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700"><Star size={9} /> Primary</span>}
                      {c.isDecisionMaker && <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary-50 text-primary-500"><Crown size={9} /> Decision maker</span>}
                      {c.isBilling && <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-600"><Receipt size={9} /> Billing</span>}
                    </div>
                  </div>
                  <div className="flex gap-0.5">
                    <button onClick={() => open(c)} className="p-1.5 rounded-lg text-gray-400 hover:text-primary-500 hover:bg-gray-50" title="Edit"><Pencil size={13} /></button>
                    {!c.isPrimary && (
                      <button onClick={() => { if (confirm(`Delete ${c.name}?`)) del.mutate(c.id); }} disabled={del.isPending && del.variables === c.id} className="p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 disabled:opacity-60" title="Delete">{del.isPending && del.variables === c.id ? <Spinner size={13} /> : <Trash2 size={13} />}</button>
                    )}
                  </div>
                </div>

                <div className="mt-3 space-y-1 text-xs text-gray-500">
                  {c.email && <p className="flex items-center gap-1.5 truncate"><Mail size={11} className="text-gray-300" /> {c.email}</p>}
                  {c.phone && <p className="flex items-center gap-1.5"><Phone size={11} className="text-gray-300" /> {c.phone}</p>}
                  {c.mobile && c.mobile !== c.phone && <p className="flex items-center gap-1.5"><Phone size={11} className="text-gray-300" /> {c.mobile} <span className="text-gray-300">mobile</span></p>}
                  {c.notes && <p className="text-gray-400 line-clamp-2 pt-1">{c.notes}</p>}
                </div>

                <div className="mt-auto pt-3 flex flex-wrap gap-1.5">
                  {phone && <a href={`tel:${phone}`} className="flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-600 hover:border-primary-200 hover:text-primary-500"><Phone size={11} /> Call</a>}
                  {phone && <a href={`https://wa.me/${waDigits(phone)}`} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-600 hover:border-emerald-200 hover:text-emerald-600"><MessageCircle size={11} /> WhatsApp</a>}
                  {c.email && <a href={`mailto:${c.email}`} className="flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-600 hover:border-primary-200 hover:text-primary-500"><Mail size={11} /> Email</a>}
                  {c.linkedin && <a href={c.linkedin.startsWith('http') ? c.linkedin : `https://${c.linkedin}`} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-600 hover:border-primary-200 hover:text-primary-500"><Linkedin size={11} /></a>}
                  <button onClick={() => setTaskFor(c)} className="flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-600 hover:border-amber-200 hover:text-amber-700"><ListTodo size={11} /> Task</button>
                  {!c.isPrimary && (
                    <button onClick={() => patch.mutate({ id: c.id, body: { isPrimary: true } })} disabled={patch.isPending} className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1.5 text-gray-400 hover:text-amber-700 disabled:opacity-60">{patch.isPending && patch.variables?.id === c.id && <Spinner size={11} />}Make primary</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal isOpen={!!editing} onClose={() => setEditing(null)} title={editing?.id ? 'Edit Contact' : 'Add Contact'}>
        <form onSubmit={e => { e.preventDefault(); save.mutate(); }} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="label">Name *</label>
              <input required value={form.name} onChange={e => set('name', e.target.value)} className="input" />
            </div>
            <div><label className="label">Designation</label><input value={form.designation} onChange={e => set('designation', e.target.value)} className="input" placeholder="HR Manager" /></div>
            <div><label className="label">Department</label><input value={form.department} onChange={e => set('department', e.target.value)} className="input" placeholder="Human Resources" /></div>
            <div><label className="label">Email</label><input type="email" value={form.email} onChange={e => set('email', e.target.value)} className="input" /></div>
            <div><label className="label">Phone</label><input type="tel" value={form.phone} onChange={e => set('phone', e.target.value)} className="input" placeholder="+971 4 …" /></div>
            <div><label className="label">Mobile / WhatsApp</label><input type="tel" value={form.mobile} onChange={e => set('mobile', e.target.value)} className="input" placeholder="+971 50 …" /></div>
            <div><label className="label">LinkedIn</label><input value={form.linkedin} onChange={e => set('linkedin', e.target.value)} className="input" placeholder="linkedin.com/in/…" /></div>
            <div className="sm:col-span-2"><label className="label">Notes</label><textarea rows={2} value={form.notes} onChange={e => set('notes', e.target.value)} className="input resize-none" /></div>
          </div>
          <div className="flex flex-wrap gap-4 pt-1">
            {[['isPrimary', 'Primary contact'], ['isBilling', 'Billing contact'], ['isDecisionMaker', 'Decision maker']].map(([k, label]) => (
              <label key={k} className="flex items-center gap-2 text-sm text-gray-700">
                <input type="checkbox" checked={!!form[k]} disabled={k === 'isPrimary' && editing?.isPrimary}
                  onChange={e => set(k, e.target.checked)} className="rounded border-gray-300" />
                {label}
              </label>
            ))}
          </div>
          {form.isPrimary && !editing?.isPrimary && (
            <p className="text-[11px] text-amber-700 bg-amber-50 rounded-lg px-2.5 py-1.5">The client's main contact name, email and phone will be updated to this person.</p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditing(null)} className="btn-outline text-sm py-2 px-4">Cancel</button>
            <button type="submit" disabled={save.isPending || !form.name?.trim()} className="btn-primary text-sm py-2 px-4 disabled:opacity-50">
              {save.isPending && <Spinner size={14} onDark />}{save.isPending ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      </Modal>

      <TaskDrawer
        open={!!taskFor}
        onClose={() => setTaskFor(null)}
        defaults={{ clientId, contactId: taskFor?.id, subject: taskFor ? `Call ${taskFor.name}` : '' }}
      />
    </div>
  );
}
