'use client';
import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import toast from 'react-hot-toast';
import { PageSkeleton, Spinner } from '@/components/ui/Loaders';
import Modal from '@/components/admin/Modal';
import ActivityTimeline from '@/components/admin/crm/ActivityTimeline';
import TasksPanel from '@/components/admin/crm/TasksPanel';
import DealFormModal from '@/components/admin/crm/DealFormModal';
import {
  FEE_TYPE_LABELS, ScoreChip, fmtDate, fmtDateTime, serviceTitle, useServiceLines, waDigits,
} from '@/components/admin/crm/crmMeta';
import {
  ArrowLeft, ChevronRight, Pencil, Trash2, DollarSign, Percent,
  Calendar, Building2, Check, X, ArrowRight, ThumbsUp, ThumbsDown,
  Phone, Mail, MessageCircle, Crown, Users, Briefcase, Tag, Gauge,
} from 'lucide-react';

const STAGES = ['LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'] as const;
type Stage = typeof STAGES[number];

const STAGE_LABELS: Record<Stage, string> = {
  LEAD: 'Lead', QUALIFIED: 'Qualified', PROPOSAL: 'Proposal Sent',
  NEGOTIATION: 'Negotiation', WON: 'Won', LOST: 'Lost',
};

const STAGE_COLORS: Record<Stage, string> = {
  LEAD: 'bg-gray-100 text-gray-600', QUALIFIED: 'bg-blue-100 text-blue-700',
  PROPOSAL: 'bg-purple-100 text-purple-700', NEGOTIATION: 'bg-amber-100 text-amber-700',
  WON: 'bg-emerald-100 text-emerald-700', LOST: 'bg-red-100 text-red-600',
};

const FORWARD_STAGES: Stage[] = ['LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON'];

const fmt = (n: number, cur = 'AED') =>
  `${cur} ${(n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;

export default function DealDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  // Deals use the clients module: changing one needs clients.edit, deleting clients.delete.
  const can = useCan();
  const canEdit = can('clients', 'edit');
  const canDelete = can('clients', 'delete');

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [lossOpen, setLossOpen] = useState(false);
  const [lossReason, setLossReason] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [wonOpen, setWonOpen] = useState(false);
  const [wonReason, setWonReason] = useState('');
  const { data: services = [] } = useServiceLines();

  const { data: deal, isLoading, error } = useQuery({
    queryKey: ['deal-detail', id],
    queryFn: () => api.get(`/deals/${id}`).then(r => r.data),
    enabled: !!id,
  });

  const stageMutation = useMutation({
    mutationFn: ({ stage, reason, why }: { stage: Stage; reason?: string; why?: string }) =>
      api.patch(`/deals/${id}/stage`, { stage, ...(reason ? { lossReason: reason } : {}), ...(why ? { wonReason: why } : {}) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['deal-detail', id] });
      qc.invalidateQueries({ queryKey: ['deals-board'] });
      qc.invalidateQueries({ queryKey: ['deals-stats'] });
      qc.invalidateQueries({ queryKey: ['activities'] });
      toast.success('Stage updated');
    },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to update stage'),
  });

  const titleMutation = useMutation({
    mutationFn: (title: string) => api.put(`/deals/${id}`, { title }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['deal-detail', id] });
      qc.invalidateQueries({ queryKey: ['deals-board'] });
      setEditingTitle(false);
      toast.success('Title updated');
    },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to update title'),
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/deals/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['deals-board'] });
      qc.invalidateQueries({ queryKey: ['deals-stats'] });
      toast.success('Deal deleted');
      router.push('/admin/crm/deals');
    },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to delete deal'),
  });

  if (isLoading) return <div className="p-4 sm:p-6"><PageSkeleton variant="detail" /></div>;
  if (error || !deal) return <div className="p-8 text-red-500">Failed to load deal.</div>;

  const stage: Stage = deal.stage;
  const closed = stage === 'WON' || stage === 'LOST';
  const nextIdx = FORWARD_STAGES.indexOf(stage);
  const nextStage = !closed && nextIdx >= 0 && nextIdx < FORWARD_STAGES.length - 1 ? FORWARD_STAGES[nextIdx + 1] : null;

  function handleMarkLost() {
    setLossReason('');
    setLossOpen(true);
  }
  function confirmLost() {
    if (!lossReason.trim()) { toast.error('A loss reason is required'); return; }
    stageMutation.mutate({ stage: 'LOST', reason: lossReason.trim() });
    setLossOpen(false);
  }

  return (
    <div className="min-h-full bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b border-gray-100 px-6 py-4">
        <div className="flex items-center gap-3 mb-4">
          <button onClick={() => router.back()}
            className="w-8 h-8 flex items-center justify-center rounded-xl border border-gray-200 hover:bg-gray-50 transition-colors">
            <ArrowLeft size={15} className="text-gray-500" />
          </button>
          <div className="flex items-center gap-1.5 text-sm text-gray-400">
            <Link href="/admin/crm/deals" className="hover:text-gray-600">Deal Pipeline</Link>
            <ChevronRight size={12} />
            <span className="text-gray-700 font-semibold truncate max-w-[300px]">{deal.title}</span>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              {editingTitle ? (
                <div className="flex items-center gap-1.5">
                  <input
                    autoFocus
                    value={titleDraft}
                    onChange={e => setTitleDraft(e.target.value)}
                    className="input text-lg font-bold py-1.5 px-2.5 w-80"
                  />
                  <button onClick={() => titleDraft.trim() && titleMutation.mutate(titleDraft.trim())} disabled={titleMutation.isPending}
                    className="w-7 h-7 flex items-center justify-center rounded-lg bg-emerald-100 text-emerald-600 hover:bg-emerald-200 disabled:opacity-60">
                    {titleMutation.isPending ? <Spinner size={13} /> : <Check size={14} />}
                  </button>
                  <button onClick={() => setEditingTitle(false)}
                    className="w-7 h-7 flex items-center justify-center rounded-lg bg-gray-100 text-gray-500 hover:bg-gray-200">
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <>
                  <h1 className="text-xl font-bold text-gray-900">{deal.title}</h1>
                  {canEdit && <button onClick={() => { setTitleDraft(deal.title); setEditingTitle(true); }}
                    className="w-6 h-6 flex items-center justify-center rounded-lg text-gray-300 hover:text-gray-600 hover:bg-gray-100 transition-colors">
                    <Pencil size={12} />
                  </button>}
                </>
              )}
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${STAGE_COLORS[stage]}`}>
                {STAGE_LABELS[stage]}
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] text-gray-400"><Gauge size={11} /><ScoreChip score={deal.score} label="Deal score" /></span>
            </div>

            <div className="flex flex-wrap items-center gap-3 mt-2">
              <Link href={`/admin/crm/clients/${deal.client?.id}`}
                className="text-xs text-primary-500 flex items-center gap-1 hover:underline font-semibold">
                <Building2 size={11} /> {deal.client?.companyName}
              </Link>
              <span className="text-xs text-gray-500 flex items-center gap-1"><DollarSign size={11} /> {fmt(deal.value, deal.currency)}</span>
              <span className="text-xs text-gray-500 flex items-center gap-1"><Percent size={11} /> {deal.probability}% probability</span>
              {deal.expectedCloseDate && (
                <span className="text-xs text-gray-500 flex items-center gap-1">
                  <Calendar size={11} /> Expected {new Date(deal.expectedCloseDate).toLocaleDateString('en-AE', { day: '2-digit', month: 'short', year: 'numeric' })}
                </span>
              )}
              {deal.owner?.name && <span className="text-xs text-gray-500">Owner: {deal.owner.name}</span>}
            </div>
            {stage === 'LOST' && deal.lossReason && (
              <p className="text-xs text-red-500 mt-2">Loss reason: {deal.lossReason}</p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap" data-tour="crm-deal-actions">
            {canEdit && !closed && nextStage && (
              <button
                data-tour="crm-deal-advance"
                onClick={() => stageMutation.mutate({ stage: nextStage })}
                disabled={stageMutation.isPending}
                className="text-sm font-semibold border border-gray-200 px-3.5 py-2 rounded-xl hover:bg-gray-50 transition-colors text-gray-600 flex items-center gap-1.5 disabled:opacity-50"
              >
                Advance to {STAGE_LABELS[nextStage]} {stageMutation.isPending && stageMutation.variables?.stage === nextStage ? <Spinner size={13} /> : <ArrowRight size={13} />}
              </button>
            )}
            {canEdit && <button onClick={() => setEditOpen(true)} data-tour="crm-deal-edit"
              className="text-sm font-semibold border border-gray-200 px-3.5 py-2 rounded-xl hover:bg-gray-50 transition-colors text-gray-600 flex items-center gap-1.5">
              <Pencil size={13} /> Edit
            </button>}
            {canEdit && !closed && (
              <button
                data-tour="crm-deal-mark-won"
                onClick={() => { setWonReason(''); setWonOpen(true); }}
                disabled={stageMutation.isPending}
                className="text-sm font-bold bg-emerald-500 text-white px-3.5 py-2 rounded-xl hover:bg-emerald-600 transition-colors flex items-center gap-1.5 disabled:opacity-50"
              >
                {stageMutation.isPending && stageMutation.variables?.stage === 'WON' ? <Spinner size={13} onDark /> : <ThumbsUp size={13} />} Mark Won
              </button>
            )}
            {canEdit && !closed && (
              <button
                data-tour="crm-deal-mark-lost"
                onClick={handleMarkLost}
                disabled={stageMutation.isPending}
                className="text-sm font-bold border border-red-200 text-red-600 px-3.5 py-2 rounded-xl hover:bg-red-50 transition-colors flex items-center gap-1.5 disabled:opacity-50"
              >
                {stageMutation.isPending && stageMutation.variables?.stage === 'LOST' ? <Spinner size={13} /> : <ThumbsDown size={13} />} Mark Lost
              </button>
            )}
            {canDelete && <button
              onClick={() => setDeleteOpen(true)}
              title="Delete Deal"
              className="w-9 h-9 flex items-center justify-center rounded-xl border border-gray-200 text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors"
            >
              <Trash2 size={14} />
            </button>}
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="p-4 sm:p-6 w-full grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 space-y-5 order-2 xl:order-1">
          <TasksPanel dealId={deal.id} dealClientId={deal.client.id} title="Deal tasks" />
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5" data-tour="crm-deal-activity">
            <p className="font-bold text-gray-800 mb-4">Activity</p>
            <ActivityTimeline clientId={deal.client.id} dealId={deal.id} />
          </div>
        </div>

        <div className="space-y-5 order-1 xl:order-2">
          {/* Next step */}
          <div data-tour="crm-deal-next-step" className={`rounded-2xl border p-4 shadow-sm ${deal.nextStepAt && new Date(deal.nextStepAt) < new Date() && !closed ? 'bg-red-50/60 border-red-100' : 'bg-amber-50/50 border-amber-100'}`}>
            <div className="flex items-center justify-between mb-1">
              <p className="text-xs font-bold uppercase tracking-wide text-amber-700">Next step</p>
              {canEdit && <button onClick={() => setEditOpen(true)} className="text-[11px] font-semibold text-gray-500 hover:text-gray-800">Change</button>}
            </div>
            {deal.nextStep ? (
              <>
                <p className="text-sm font-semibold text-gray-800">{deal.nextStep}</p>
                {deal.nextStepAt && (
                  <p className={`text-xs mt-0.5 ${new Date(deal.nextStepAt) < new Date() && !closed ? 'text-red-600 font-bold' : 'text-gray-500'}`}>
                    {fmtDateTime(deal.nextStepAt)}{new Date(deal.nextStepAt) < new Date() && !closed ? ' · overdue' : ''}
                  </p>
                )}
              </>
            ) : <p className="text-sm text-gray-400">No next step set — every open deal should have one.</p>}
          </div>

          {/* Details */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-3" data-tour="crm-deal-details">
            <p className="text-sm font-bold text-gray-700">Details</p>
            {[
              { icon: Briefcase, label: 'Service line', value: serviceTitle(services, deal.serviceLine) || '—' },
              { icon: Users, label: 'Headcount', value: deal.headcount ?? '—' },
              { icon: DollarSign, label: 'Fee type', value: deal.feeType ? FEE_TYPE_LABELS[deal.feeType] : '—' },
              { icon: Tag, label: 'Source', value: deal.source || '—' },
              { icon: Calendar, label: 'Created', value: fmtDate(deal.createdAt) },
              ...(deal.actualCloseDate ? [{ icon: Calendar, label: 'Closed', value: fmtDate(deal.actualCloseDate) }] : []),
            ].map(r => (
              <div key={r.label} className="flex items-center justify-between text-sm">
                <span className="text-gray-400 flex items-center gap-1.5"><r.icon size={12} /> {r.label}</span>
                <span className="font-semibold text-gray-700 text-right">{r.value}</span>
              </div>
            ))}
            {deal.enquiry && (
              <div className="pt-2 border-t border-gray-50">
                <p className="text-[11px] font-bold text-gray-400 uppercase">From enquiry</p>
                {deal.enquiry.message && <p className="text-xs text-gray-600 mt-1 line-clamp-4">{deal.enquiry.message}</p>}
              </div>
            )}
          </div>

          {/* Contact */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
            <p className="text-sm font-bold text-gray-700 mb-3">Contact</p>
            {deal.contact ? (
              <div>
                <p className="font-bold text-gray-900 text-sm flex items-center gap-1.5">
                  {deal.contact.name}
                  {deal.contact.isDecisionMaker && <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-primary-50 text-primary-500"><Crown size={9} /> Decision maker</span>}
                </p>
                {deal.contact.designation && <p className="text-xs text-gray-500">{deal.contact.designation}</p>}
                <div className="flex flex-wrap gap-1.5 mt-3">
                  {(deal.contact.mobile || deal.contact.phone) && (
                    <>
                      <a href={`tel:${deal.contact.mobile || deal.contact.phone}`} className="flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-600 hover:text-primary-500"><Phone size={11} /> Call</a>
                      <a href={`https://wa.me/${waDigits(deal.contact.mobile || deal.contact.phone)}`} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-600 hover:text-emerald-600"><MessageCircle size={11} /> WhatsApp</a>
                    </>
                  )}
                  {deal.contact.email && <a href={`mailto:${deal.contact.email}`} className="flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-600 hover:text-primary-500"><Mail size={11} /> Email</a>}
                </div>
              </div>
            ) : (
              <p className="text-sm text-gray-400">No contact linked. <button onClick={() => setEditOpen(true)} className="text-primary-500 font-semibold hover:underline">Add one</button></p>
            )}
          </div>
        </div>
      </div>

      <DealFormModal isOpen={editOpen} onClose={() => setEditOpen(false)} deal={deal} />

      {/* Won reason modal */}
      <Modal isOpen={wonOpen} onClose={() => setWonOpen(false)} title="Mark Deal as Won" size="sm">
        <div className="space-y-3">
          <p className="text-sm text-gray-500">What won this deal? (optional)</p>
          <input autoFocus value={wonReason} onChange={e => setWonReason(e.target.value)} className="input"
            placeholder="e.g. Fast turnaround, competitive per-head rate…" />
          <div className="flex justify-end gap-2 pt-2">
            <button onClick={() => setWonOpen(false)} className="btn-outline text-sm py-2 px-4">Cancel</button>
            <button onClick={() => { stageMutation.mutate({ stage: 'WON', why: wonReason.trim() || undefined }); setWonOpen(false); }}
              disabled={stageMutation.isPending}
              className="text-sm font-bold bg-emerald-600 text-white px-4 py-2 rounded-xl hover:bg-emerald-700 disabled:opacity-50">
              Confirm Won
            </button>
          </div>
        </div>
      </Modal>

      {/* Loss reason modal */}
      <Modal isOpen={lossOpen} onClose={() => setLossOpen(false)} title="Mark Deal as Lost" size="sm">
        <div className="space-y-3">
          <p className="text-sm text-gray-500">Please provide a reason for marking this deal as lost.</p>
          <div>
            <label className="label">Loss Reason</label>
            <input
              autoFocus
              value={lossReason}
              onChange={e => setLossReason(e.target.value)}
              placeholder="e.g. Budget constraints, chose a competitor…"
              className="input"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button onClick={() => setLossOpen(false)} className="btn-outline text-sm py-2 px-4">Cancel</button>
            <button
              onClick={confirmLost}
              disabled={!lossReason.trim() || stageMutation.isPending}
              className="btn-primary text-sm py-2 px-4 disabled:opacity-50"
            >
              {stageMutation.isPending ? <span className="inline-flex items-center gap-2"><Spinner size={14} onDark /> Saving…</span> : 'Confirm Lost'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Delete confirm modal */}
      <Modal isOpen={deleteOpen} onClose={() => setDeleteOpen(false)} title="Delete Deal" size="sm">
        <div className="space-y-3">
          <p className="text-sm text-gray-500">
            Are you sure you want to delete <span className="font-bold text-gray-700">{deal.title}</span>? This cannot be undone.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <button onClick={() => setDeleteOpen(false)} className="btn-outline text-sm py-2 px-4">Cancel</button>
            <button
              onClick={() => deleteMutation.mutate()}
              disabled={deleteMutation.isPending}
              className="text-sm font-bold bg-red-500 text-white px-4 py-2 rounded-xl hover:bg-red-600 transition-colors disabled:opacity-50"
            >
              {deleteMutation.isPending ? <span className="inline-flex items-center gap-2"><Spinner size={14} onDark /> Deleting…</span> : 'Delete'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
