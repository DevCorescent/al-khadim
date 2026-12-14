'use client';
import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { Sparkles, Search } from 'lucide-react';
import DynamicFilterFields from './DynamicFilterFields';
import { RECIPIENT_TYPES } from './recipientTypes';
import { LoadingButton, Spinner } from '@/components/ui/Loaders';

/**
 * Filter editor for a dynamic group (segment). Members are never stored: the
 * segment is re-evaluated every time a campaign is sent to it.
 */
export default function DynamicSegmentEditor({ group, onSaved }: {
  group: { id: string; recipientType: string | null; filters: Record<string, any> | null };
  onSaved: () => void;
}) {
  const [recipientType, setRecipientType] = useState(group.recipientType || 'CANDIDATES');
  const [filters, setFilters] = useState<Record<string, any>>(group.filters || {});
  const [debounced, setDebounced] = useState(JSON.stringify(filters));
  useEffect(() => {
    const t = setTimeout(() => setDebounced(JSON.stringify(filters)), 400);
    return () => clearTimeout(t);
  }, [filters]);

  const { data: preview, isFetching } = useQuery({
    queryKey: ['segment-preview', recipientType, debounced],
    queryFn: () => api.post('/emails/campaigns/audience-preview', { targetMode: 'FILTER', recipientType, filters: JSON.parse(debounced) }).then(r => r.data),
  });

  const save = useMutation({
    mutationFn: () => api.put(`/emails/groups/${group.id}`, { isDynamic: true, recipientType, filters }),
    onSuccess: () => { toast.success('Segment saved'); onSaved(); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to save segment'),
  });

  return (
    <div data-tour="group-segment-editor" className="bg-white rounded-2xl border border-amber-200 p-5 mb-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-gray-900 flex items-center gap-1.5"><Sparkles size={14} className="text-amber-600" /> Dynamic segment</h3>
          <p className="text-[11px] text-gray-500 mt-0.5">Everyone matching these filters at the moment a campaign is sent — new records join automatically.</p>
        </div>
        <LoadingButton data-tour="group-segment-save" onClick={() => save.mutate()} loading={save.isPending} loadingText="Saving…" className="btn-primary text-sm py-2 px-4 disabled:opacity-60">
          Save filters
        </LoadingButton>
      </div>
      <div>
        <label className="label">Recipient type</label>
        <div className="flex flex-wrap gap-2">
          {RECIPIENT_TYPES.map(rt => (
            <button key={rt.value} type="button" onClick={() => { setRecipientType(rt.value); setFilters({}); }}
              className={`px-3 py-1.5 rounded-xl border text-xs font-semibold ${recipientType === rt.value ? 'bg-primary-50 border-primary-300 text-primary-700' : 'border-gray-200 text-gray-500 hover:border-gray-300'}`}>
              {rt.label}
            </button>
          ))}
        </div>
      </div>
      <DynamicFilterFields key={recipientType} recipientType={recipientType} filters={filters} onFiltersChange={setFilters} />
      <p className="text-sm font-bold text-gray-900 flex items-center gap-2">
        {isFetching ? <Spinner size={14} /> : <Search size={14} className="text-primary-500" />} {isFetching ? 'Counting…' : `${(preview?.total ?? 0).toLocaleString()} match right now`}
      </p>
    </div>
  );
}
