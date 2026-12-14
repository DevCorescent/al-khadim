'use client';
import { useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import toast from 'react-hot-toast';
import Modal from '@/components/admin/Modal';
import CampaignStatusBadge from '@/components/admin/email/CampaignStatusBadge';
import { RECIPIENT_TYPES } from '@/components/admin/email/AudiencePicker';
import { ArrowLeft, Pencil, Ban, Trash2, ChevronLeft, ChevronRight, CheckCircle, AlertCircle, Clock, XCircle, Eye, MousePointerClick, Search } from 'lucide-react';
import { AUDIENCE_TYPES } from '@/lib/email/mergeTags';
import { PageSkeleton, Spinner } from '@/components/ui/Loaders';

const FILTERS = [
  { value: '', label: 'All' },
  { value: 'opened', label: 'Opened' },
  { value: 'clicked', label: 'Clicked' },
  { value: 'not_opened', label: 'Not opened' },
  { value: 'failed', label: 'Failed' },
];

const EMAIL_STATUS_COLORS: Record<string, string> = {
  PENDING:   'bg-amber-100 text-amber-700',
  SENT:      'bg-emerald-100 text-emerald-700',
  FAILED:    'bg-red-100 text-red-700',
  CANCELLED: 'bg-gray-100 text-gray-500',
};
const EMAIL_STATUS_ICONS: Record<string, any> = { PENDING: Clock, SENT: CheckCircle, FAILED: AlertCircle, CANCELLED: XCircle };

const fmtDate = (v?: string | null) => v ? new Date(v).toLocaleString('en-AE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

export default function CampaignDetailPage() {
  const router = useRouter();
  const params = useParams();
  const qc = useQueryClient();
  const id = params.id as string;
  const [page, setPage] = useState(1);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const [search, setSearch] = useState('');
  const can = useCan();

  const { data: campaign, isLoading, isFetching, isPlaceholderData } = useQuery({
    queryKey: ['email-campaign', id, page, filter, search],
    queryFn: () => api.get(`/emails/campaigns/${id}`, { params: { page, limit: 20, filter: filter || undefined, search: search || undefined } }).then(r => r.data),
    placeholderData: (prev: any) => prev,
    refetchInterval: (query) => (query.state.data?.status === 'SENDING' ? 5000 : false),
  });

  const cancel = useMutation({
    mutationFn: () => api.post(`/emails/campaigns/${id}/cancel`),
    onSuccess: () => {
      toast.success('Campaign cancelled');
      setCancelOpen(false);
      qc.invalidateQueries({ queryKey: ['email-campaign', id] });
      qc.invalidateQueries({ queryKey: ['email-campaigns'] });
    },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to cancel'),
  });

  // Drafts can be deleted (the API rejects anything that was scheduled or sent).
  const remove = useMutation({
    mutationFn: () => api.delete(`/emails/campaigns/${id}`),
    onSuccess: () => {
      toast.success('Draft deleted');
      qc.invalidateQueries({ queryKey: ['email-campaigns'] });
      router.push('/admin/emails/campaigns');
    },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to delete draft'),
  });

  if (isLoading || !campaign) {
    return <PageSkeleton variant="detail" />;
  }
  // Filter / search / page change: previous rows stay on screen, dimmed, while the new page loads.
  const refreshing = isFetching && isPlaceholderData;

  const breakdown: { status: string; _count: number }[] = campaign.recipientBreakdown || [];
  const scheduled = campaign.scheduledEmails || { data: [], total: 0, page: 1, limit: 20 };
  const totalPages = Math.ceil(scheduled.total / scheduled.limit);
  const canCancel = can('emails', 'send') && (campaign.status === 'SCHEDULED' || campaign.status === 'SENDING');
  const stats = campaign.stats || {};
  const audienceLabel = campaign.targetMode === 'GROUP'
    ? `Group: ${campaign.group?.name || '—'}`
    : campaign.targetMode === 'CUSTOM'
      ? 'Hand-picked recipients'
      : (campaign.audiences?.length
        ? campaign.audiences.map((a: any) => AUDIENCE_TYPES.find(t => t.value === a.type)?.label || a.type).join(' + ')
        : RECIPIENT_TYPES.find(rt => rt.value === campaign.recipientType)?.label || campaign.recipientType || '—');

  return (
    <div>
      <div className="flex items-center justify-between mb-5">
        <div className="flex items-center gap-3">
          <button onClick={() => router.push('/admin/emails/campaigns')} className="p-2 rounded-xl hover:bg-gray-100 text-gray-500 transition-colors">
            <ArrowLeft size={18} />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold text-gray-900">{campaign.name}</h1>
              <CampaignStatusBadge status={campaign.status} />
            </div>
            <p className="text-xs text-gray-400">{campaign.subject}</p>
          </div>
        </div>
        <div data-tour="campaign-detail-actions" className="flex items-center gap-2">
          {campaign.status === 'DRAFT' && can('emails', 'edit') && (
            <button onClick={() => router.push(`/admin/emails/campaigns/${id}/edit`)}
              className="text-sm font-semibold px-3.5 py-2 rounded-xl border border-gray-200 text-gray-600 hover:bg-gray-50 flex items-center gap-1.5">
              <Pencil size={13} /> Edit
            </button>
          )}
          {campaign.status === 'DRAFT' && can('emails', 'delete') && (
            <button onClick={() => { if (confirm(`Delete the draft “${campaign.name}”? This cannot be undone.`)) remove.mutate(); }}
              disabled={remove.isPending}
              className="text-sm font-semibold px-3.5 py-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 flex items-center gap-1.5 disabled:opacity-60">
              {remove.isPending ? <Spinner size={13} /> : <Trash2 size={13} />} Delete
            </button>
          )}
          {canCancel && (
            <button onClick={() => setCancelOpen(true)}
              className="text-sm font-semibold px-3.5 py-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 flex items-center gap-1.5">
              <Ban size={13} /> Cancel
            </button>
          )}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-gray-200 px-5 py-3 mb-3 text-sm text-gray-600">
        <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mr-2">Audience</span>{audienceLabel}
      </div>

      <div data-tour="campaign-detail-stats" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-5">
        <StatTile label="Recipients" value={(campaign.totalRecipients ?? 0).toLocaleString()} />
        <StatTile label="Delivered" value={(stats.sent ?? campaign.sentCount ?? 0).toLocaleString()}
          sub={stats.pending ? `${stats.pending} pending` : stats.skipped ? `${stats.skipped} skipped` : undefined} />
        <StatTile label="Failed" value={(stats.failed ?? campaign.failedCount ?? 0).toLocaleString()} tone={stats.failed ? 'red' : undefined} />
        <StatTile label="Unique opens" value={(stats.uniqueOpens ?? 0).toLocaleString()} sub={`${stats.openRate ?? 0}% open rate`} />
        <StatTile label="Unique clicks" value={(stats.uniqueClicks ?? 0).toLocaleString()} sub={`${stats.clickRate ?? 0}% CTR · ${stats.clickToOpenRate ?? 0}% CTOR`} />
        <StatTile label="Unsubscribes" value={(stats.unsubscribes ?? 0).toLocaleString()} />
      </div>
      {(stats.sent ?? 0) > 0 && (
        <p className="text-[11px] text-gray-400 -mt-3 mb-5">
          Opens are measured with a tracking pixel, so they undercount people whose mail app blocks images and can overcount where
          privacy features pre-load images (e.g. Apple Mail). Clicks are exact.
        </p>
      )}

      {breakdown.length > 0 && (
        <div className="bg-white rounded-2xl border border-gray-200 p-5 mb-5">
          <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">Recipient Status Breakdown</h3>
          <div className="flex flex-wrap gap-2">
            {breakdown.map(b => (
              <span key={b.status} className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full ${EMAIL_STATUS_COLORS[b.status] || 'bg-gray-100 text-gray-600'}`}>
                {b.status}: {b._count}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="grid sm:grid-cols-2 gap-3 mb-5">
        <StatTile label="Scheduled For" value={fmtDate(campaign.scheduledAt)} />
        <StatTile label="Sent At" value={fmtDate(campaign.sentAt)} />
      </div>

      <div data-tour="campaign-detail-recipients" className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <div className="px-5 py-3 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-gray-900">Recipients</h3>
            <span className="text-xs font-semibold bg-gray-100 text-gray-600 px-3 py-1 rounded-full">{scheduled.total}</span>
            {refreshing && <Spinner size={13} label="Updating" />}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex gap-1 bg-gray-100 rounded-lg p-0.5">
              {FILTERS.map(f => (
                <button key={f.value} onClick={() => { setFilter(f.value); setPage(1); }}
                  className={`text-[11px] font-semibold px-2.5 py-1 rounded-md ${filter === f.value ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}>
                  {f.label}
                </button>
              ))}
            </div>
            <div className="relative">
              <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input className="input text-xs py-1.5 pl-7 w-48" placeholder="Search email/name" value={search}
                onChange={e => { setSearch(e.target.value); setPage(1); }} />
            </div>
          </div>
        </div>
        {scheduled.data.length === 0 ? (
          <div className={`p-10 text-center text-gray-400 text-sm ${refreshing ? 'opacity-50' : ''}`}>No recipients yet</div>
        ) : (
          <div aria-busy={refreshing || undefined} className={`transition-opacity duration-200 ${refreshing ? 'opacity-50 pointer-events-none' : ''}`}>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] font-bold text-gray-400 uppercase tracking-wider bg-gray-50">
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Recipient</th>
                  <th className="hidden 2xl:table-cell px-3 py-2">To</th>
                  <th className="hidden sm:table-cell px-3 py-2">Opened</th>
                  <th className="hidden sm:table-cell px-3 py-2">Clicked</th>
                  <th className="hidden xl:table-cell px-3 py-2">Error</th>
                  <th className="hidden md:table-cell px-3 py-2 whitespace-nowrap">Sent At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {scheduled.data.map((e: any, i: number) => {
                  const Icon = EMAIL_STATUS_ICONS[e.status] || Clock;
                  const opened = e.openedAt
                    ? <span title={`First opened ${fmtDate(e.openedAt)}`} className="inline-flex items-center gap-1 text-emerald-700 font-semibold"><Eye size={11} /> {e.openCount}×</span>
                    : null;
                  const clicked = e.clickedAt
                    ? <span title={`First click ${fmtDate(e.clickedAt)}`} className="inline-flex items-center gap-1 text-amber-700 font-semibold"><MousePointerClick size={11} /> {e.clickCount}×</span>
                    : null;
                  return (
                    <tr key={i} className="hover:bg-gray-50">
                      <td className="px-3 py-2.5 whitespace-nowrap align-top">
                        <span className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full ${EMAIL_STATUS_COLORS[e.status] || 'bg-gray-100 text-gray-600'}`}>
                          <Icon size={10} /> {e.status}
                        </span>
                        {(opened || clicked) && <div className="sm:hidden flex gap-2 mt-1 text-[11px]">{opened}{clicked}</div>}
                      </td>
                      <td className="px-3 py-2.5 text-gray-700 max-w-0 w-full align-top">
                        <div className="truncate" title={e.recipientName || undefined}>{e.recipientName || '—'}</div>
                        <div className="2xl:hidden text-xs text-gray-500 truncate" title={e.to}>{e.to}</div>
                        {e.error && <div className="xl:hidden text-[11px] text-red-500 truncate" title={e.error}>{e.error}</div>}
                        <div className="md:hidden text-[11px] text-gray-400 truncate">{fmtDate(e.sentAt)}</div>
                      </td>
                      <td className="hidden 2xl:table-cell px-3 py-2.5 text-gray-700 align-top">
                        <div className="max-w-[16rem] truncate" title={e.to}>{e.to}</div>
                      </td>
                      <td className="hidden sm:table-cell px-3 py-2.5 text-xs whitespace-nowrap align-top">
                        {opened || <span className="text-gray-300">—</span>}
                      </td>
                      <td className="hidden sm:table-cell px-3 py-2.5 text-xs whitespace-nowrap align-top">
                        {clicked || <span className="text-gray-300">—</span>}
                      </td>
                      <td className="hidden xl:table-cell px-3 py-2.5 text-xs text-red-500 align-top" title={e.error || ''}>
                        <div className="max-w-[14rem] truncate">{e.error || '—'}</div>
                      </td>
                      <td className="hidden md:table-cell px-3 py-2.5 text-xs text-gray-500 whitespace-nowrap align-top">{fmtDate(e.sentAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {totalPages > 1 && (
          <div className="px-5 py-3 border-t border-gray-100 flex items-center justify-between text-xs text-gray-500">
            <span>Page {page} of {totalPages}</span>
            <div className="flex gap-2">
              <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page <= 1}
                className="p-1.5 rounded border border-gray-200 disabled:opacity-40 hover:bg-gray-50"><ChevronLeft size={14} /></button>
              <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page >= totalPages}
                className="p-1.5 rounded border border-gray-200 disabled:opacity-40 hover:bg-gray-50"><ChevronRight size={14} /></button>
            </div>
          </div>
        )}
      </div>

      <Modal isOpen={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel Campaign" size="sm" busy={cancel.isPending}>
        <p className="text-sm text-gray-600 mb-4">
          This cancels all remaining pending sends for &ldquo;{campaign.name}&rdquo;. Emails already sent are not affected. This cannot be undone.
        </p>
        <div className="flex justify-end gap-2">
          <button onClick={() => setCancelOpen(false)} disabled={cancel.isPending} className="text-sm font-semibold px-4 py-2 rounded-xl border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-50">
            Keep Campaign
          </button>
          <button onClick={() => cancel.mutate()} disabled={cancel.isPending}
            className="text-sm font-semibold px-4 py-2 rounded-xl bg-red-500 text-white hover:bg-red-600 disabled:opacity-60 disabled:cursor-not-allowed inline-flex items-center gap-2">
            {cancel.isPending && <Spinner size={13} onDark />}
            {cancel.isPending ? 'Cancelling…' : 'Cancel Campaign'}
          </button>
        </div>
      </Modal>
    </div>
  );
}

function StatTile({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: string; tone?: 'red' }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-200 p-4">
      <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">{label}</p>
      <p className={`text-lg font-bold ${tone === 'red' ? 'text-red-600' : 'text-gray-900'}`}>{value}</p>
      {sub && <p className="text-[11px] text-gray-400 mt-0.5">{sub}</p>}
    </div>
  );
}
