'use client';
import { format } from 'date-fns';
import { Clock3, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { errorText, mailApi, mailKeys, useOutbox } from '@/lib/mail/api';
import { useMail } from '@/lib/mail/store';
import { displayName } from '@/lib/mail/format';
import { Skeleton } from '@/components/ui/Loaders';
import { useAccountMap } from '../hooks';
import EmptyState from '../EmptyState';
import { Button } from '../ui';

/** Scheduled view: queued sends from GET /outbox, each cancellable. */
export default function OutboxList() {
  const { data = [], isLoading } = useOutbox();
  const accountId = useMail((s) => s.accountId);
  const accounts = useAccountMap();
  const qc = useQueryClient();
  const items = data.filter((o) => (o.status === 'queued' || o.status === 'failed') && (o.scheduled !== false || o.status === 'failed') && (!accountId || o.accountId === accountId)).sort((a, b) => +new Date(a.sendAt) - +new Date(b.sendAt));

  const cancel = async (id: string) => {
    try {
      await mailApi.cancelSend(id);
      toast.success('Scheduled send cancelled');
    } catch (e: any) {
      toast.error(e?.response?.status === 409 ? 'Already sent' : errorText(e));
    }
    qc.invalidateQueries({ queryKey: mailKeys.outbox });
    qc.invalidateQueries({ queryKey: mailKeys.counts });
  };

  if (isLoading) return <div className="p-4 space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>;
  if (!items.length) return <EmptyState icon={<Clock3 size={26} />} title="Nothing scheduled" body="Use the arrow next to Send to pick a time. Scheduled mail waits here until then." />;

  return (
    <div className="flex-1 overflow-y-auto">
      {items.map((o) => {
        const to = (o.to || []).map((t: any) => (typeof t === 'string' ? t : displayName(t))).join(', ');
        const acc = accounts[o.accountId];
        return (
          <div key={o.id} className="flex items-center gap-3 px-4 py-3 border-b border-slate-100">
            <span className="w-9 h-9 rounded-full bg-[#C3A16A]/15 text-[#8A6A3B] flex items-center justify-center shrink-0"><Clock3 size={16} /></span>
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-semibold text-slate-800 truncate">{o.subject || '(no subject)'}</p>
              <p className="text-[12px] text-slate-500 truncate">
                {acc && <span className="inline-block w-2 h-2 rounded-full mr-1.5 align-middle" style={{ background: acc.color }} />}
                To {to || '—'} · {o.status === 'failed'
                  ? <span className="text-red-600 font-medium" title={o.error || ''}>Failed{o.error ? `: ${o.error}` : ''}</span>
                  : <span className="text-[#8A6A3B] font-medium">{format(new Date(o.sendAt), 'EEE d MMM, HH:mm')}</span>}
              </p>
            </div>
            <Button size="sm" variant="ghost" onClick={() => cancel(o.id)}><X size={14} /> Cancel</Button>
          </div>
        );
      })}
    </div>
  );
}
