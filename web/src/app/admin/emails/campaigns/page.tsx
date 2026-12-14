'use client';
import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import DataTable from '@/components/admin/DataTable';
import CampaignStatusBadge from '@/components/admin/email/CampaignStatusBadge';
import { RECIPIENT_TYPES } from '@/components/admin/email/AudiencePicker';
import { Eye } from 'lucide-react';
import { AUDIENCE_TYPES } from '@/lib/email/mergeTags';

function audienceLabel(row: any): string {
  if (row.targetMode === 'GROUP') return row.group?.name ? `Group: ${row.group.name}` : 'Group';
  if (row.targetMode === 'CUSTOM') return 'Hand-picked';
  const list: any[] = Array.isArray(row.filters?.audiences) ? row.filters.audiences : [];
  if (list.length) return list.map(a => AUDIENCE_TYPES.find(t => t.value === a.type)?.label || a.type).join(' + ');
  return RECIPIENT_TYPES.find(rt => rt.value === row.recipientType)?.label || row.recipientType || '—';
}

const STATUSES = ['DRAFT', 'SCHEDULED', 'SENDING', 'SENT', 'CANCELLED'];

const fmtDate = (v?: string | null) => v ? new Date(v).toLocaleString('en-AE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

const columns = [
  { key: 'name', label: 'Name', primary: true },
  {
    key: 'recipientType', label: 'Audience', hideBelow: 'lg',
    exportValue: (row: any) => audienceLabel(row),
    render: (_: string, row: any) => audienceLabel(row),
  },
  { key: 'status', label: 'Status', nowrap: true, render: (v: string) => <CampaignStatusBadge status={v} /> },
  { key: 'totalRecipients', label: 'Total', hideBelow: 'xl', nowrap: true, align: 'right' },
  { key: 'sentCount', label: 'Sent', nowrap: true, align: 'right' },
  { key: 'failedCount', label: 'Failed', hideBelow: 'xl', nowrap: true, align: 'right' },
  {
    key: 'scheduledAt', label: 'Scheduled / Sent', hideBelow: 'lg', nowrap: true,
    render: (_: any, row: any) => fmtDate(row.sentAt || row.scheduledAt),
  },
  { key: 'updatedAt', label: 'Updated', hideBelow: '2xl', nowrap: true, render: (v: string) => fmtDate(v) },
];

export default function CampaignsListPage() {
  const router = useRouter();
  const canCreate = useCan()('emails', 'create');
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [recipientType, setRecipientType] = useState('');

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['email-campaigns', page, status, recipientType],
    queryFn: () => api.get('/emails/campaigns', {
      params: { page, limit: 20, status: status || undefined, recipientType: recipientType || undefined },
    }).then(r => r.data),
    placeholderData: keepPreviousData,
  });

  return (
    <DataTable
      title={`Campaigns (${data?.total || 0})`}
      columns={columns}
      data={data?.data || []}
      total={data?.total}
      page={page}
      limit={20}
      isLoading={isLoading}
      isFetching={isFetching}
      onPageChange={setPage}
      onAdd={canCreate ? () => router.push('/admin/emails/campaigns/new') : undefined}
      addLabel="New Campaign"
      extraActions={
        <div data-tour="campaigns-filters" className="flex items-center gap-2">
          <select value={status} onChange={e => setStatus(e.target.value)} className="border border-gray-200 rounded-lg text-sm px-3 py-2">
            <option value="">All statuses</option>
            {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <select value={recipientType} onChange={e => setRecipientType(e.target.value)} className="border border-gray-200 rounded-lg text-sm px-3 py-2">
            <option value="">All recipient types</option>
            {RECIPIENT_TYPES.map(rt => <option key={rt.value} value={rt.value}>{rt.label}</option>)}
          </select>
        </div>
      }
      actions={(row) => (
        <Link href={`/admin/emails/campaigns/${row.id}`} className="p-1.5 hover:bg-primary-50 rounded-lg text-primary-600 transition-colors inline-flex" title="View campaign">
          <Eye size={14} />
        </Link>
      )}
    />
  );
}
