'use client';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import toast from 'react-hot-toast';
import { Zap, Plus, Clock, Users, User, AtSign, RefreshCw, Pencil, Timer } from 'lucide-react';
import { Skeleton, Spinner } from '@/components/ui/Loaders';

interface Rule {
  id: string; name: string; description: string | null; trigger: string; isActive: boolean;
  delayMinutes: number; audience: string; staffRoles: string[]; customEmails: string | null;
  sentCount: number; lastFiredAt: string | null; template?: { name: string } | null;
  delivery: Record<string, number>;
}

const GROUP_ORDER = ['Recruitment', 'Clients & CRM', 'Finance', 'Workforce'];

function formatDelay(min: number) {
  if (!min) return 'Immediately';
  if (min % 1440 === 0) return `After ${min / 1440} day${min === 1440 ? '' : 's'}`;
  if (min % 60 === 0) return `After ${min / 60} hour${min === 60 ? '' : 's'}`;
  return `After ${min} min`;
}

const fmt = (v?: string | null) => v ? new Date(v).toLocaleString('en-AE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Never';

export default function AutomationsPage() {
  const qc = useQueryClient();
  const { data: meta } = useQuery({ queryKey: ['automation-meta'], queryFn: () => api.get('/emails/automations/meta').then(r => r.data) });
  const { data: rules = [], isLoading } = useQuery<Rule[]>({ queryKey: ['automations'], queryFn: () => api.get('/emails/automations').then(r => r.data) });

  const toggle = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => api.put(`/emails/automations/${id}`, { isActive }),
    onSuccess: (_r, v) => { toast.success(v.isActive ? 'Automation turned on' : 'Automation paused'); qc.invalidateQueries({ queryKey: ['automations'] }); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Could not update'),
  });
  const sweep = useMutation({
    mutationFn: () => api.post('/emails/automations/sweep'),
    onSuccess: () => { toast.success('Timed automations checked'); qc.invalidateQueries({ queryKey: ['automations'] }); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed'),
  });

  const triggers: any[] = meta?.triggers || [];
  const trig = (k: string) => triggers.find(t => t.key === k);
  const groups = GROUP_ORDER.filter(g => triggers.some(t => t.group === g));
  const active = rules.filter(r => r.isActive).length;

  function audienceText(r: Rule) {
    if (r.audience === 'STAFF') return { icon: Users, text: `Staff: ${r.staffRoles.join(', ') || '—'}` };
    if (r.audience === 'CUSTOM') return { icon: AtSign, text: r.customEmails || '—' };
    return { icon: User, text: `To ${trig(r.trigger)?.subjectRecipient || 'the subject'}` };
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center"><Zap size={18} /></div>
          <div>
            <h1 className="text-lg font-bold text-gray-900">Automations</h1>
            <p className="text-xs text-gray-400">Emails that send themselves when something happens — {active} of {rules.length} switched on</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button data-tour="automations-run-checks" onClick={() => sweep.mutate()} disabled={sweep.isPending}
            title="Timed automations (due dates, reminders, expiring documents) are checked every 5 minutes. Run the check now."
            className="text-sm font-semibold px-3.5 py-2 rounded-xl border border-gray-200 text-gray-600 hover:bg-gray-50 flex items-center gap-1.5 disabled:opacity-50">
            <RefreshCw size={13} className={sweep.isPending ? 'animate-spin' : ''} /> {sweep.isPending ? 'Running checks…' : 'Run timed checks'}
          </button>
          <Link data-tour="automations-new" href="/admin/emails/automations/new" className="btn-primary text-sm py-2 px-4 flex items-center gap-1.5">
            <Plus size={14} /> New automation
          </Link>
        </div>
      </div>

      {isLoading || !meta ? (
        <div role="status" aria-label="Loading automations" className="space-y-5">
          {[0, 1, 2].map(g => (
            <div key={g} className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
              <div className="px-5 py-3 border-b border-gray-100 flex items-center justify-between"><Skeleton className="h-3.5 w-32" /><Skeleton className="h-2.5 w-20" /></div>
              {[0, 1].map(i => (
                <div key={i} className="px-5 py-3.5 flex items-center gap-4 border-b border-gray-50 last:border-0">
                  <Skeleton className="w-10 h-6 rounded-full shrink-0" />
                  <div className="flex-1 min-w-0 space-y-1.5"><Skeleton className="h-3" style={{ width: `${45 + ((g + i) * 13) % 35}%` }} /><Skeleton className="h-2.5 w-2/3" /></div>
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <div data-tour="automations-list" className="space-y-5">
          {groups.map(group => {
            const groupTriggers = triggers.filter(t => t.group === group).map(t => t.key);
            const groupRules = rules.filter(r => groupTriggers.includes(r.trigger));
            return (
              <section key={group} className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
                <div className="px-5 py-3 border-b border-gray-100 flex items-center justify-between">
                  <h2 className="text-sm font-bold text-gray-900">{group}</h2>
                  <span className="text-[11px] text-gray-400">{groupRules.filter(r => r.isActive).length} on · {groupRules.length} total</span>
                </div>
                {groupRules.length === 0 ? (
                  <div className="px-5 py-6 text-sm text-gray-400">
                    No automations yet.{' '}
                    <Link href={`/admin/emails/automations/new?trigger=${groupTriggers[0]}`} className="text-primary-600 font-semibold hover:underline">Create one</Link>
                  </div>
                ) : (
                  <ul className="divide-y divide-gray-50">
                    {groupRules.map(r => {
                      const t = trig(r.trigger);
                      const aud = audienceText(r);
                      const failed = r.delivery?.FAILED || 0;
                      return (
                        <li key={r.id} className="px-5 py-3.5 flex flex-wrap items-center gap-4 hover:bg-gray-50/60">
                          <button data-tour="automations-toggle" type="button" role="switch" aria-checked={r.isActive} aria-label={r.isActive ? 'Turn off' : 'Turn on'}
                            onClick={() => toggle.mutate({ id: r.id, isActive: !r.isActive })} disabled={toggle.isPending} aria-busy={(toggle.isPending && toggle.variables?.id === r.id) || undefined}
                            className={`relative w-10 h-6 rounded-full transition-colors shrink-0 disabled:cursor-wait ${r.isActive ? 'bg-emerald-500' : 'bg-gray-200'}`}>
                            <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform flex items-center justify-center ${r.isActive ? 'translate-x-4' : ''}`}>
                              {toggle.isPending && toggle.variables?.id === r.id && <Spinner size={11} />}
                            </span>
                          </button>
                          <Link href={`/admin/emails/automations/${r.id}`} className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-gray-900 truncate">{r.name}</p>
                            <p className="text-[11px] text-gray-500 flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5">
                              <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                                {t?.timed ? <Timer size={11} /> : <Zap size={11} />} {t?.label || r.trigger}
                              </span>
                              <span className="inline-flex items-center gap-1"><aud.icon size={11} /> <span className="truncate max-w-[220px]">{aud.text}</span></span>
                              <span className="inline-flex items-center gap-1"><Clock size={11} /> {formatDelay(r.delayMinutes)}</span>
                            </p>
                          </Link>
                          <div className="text-right text-[11px] text-gray-500 w-36 shrink-0">
                            <p><span className="font-bold text-gray-800">{r.sentCount.toLocaleString()}</span> queued</p>
                            <p>Last: {fmt(r.lastFiredAt)}</p>
                            {failed > 0 && <p className="text-red-600 font-semibold">{failed} failed</p>}
                          </div>
                          <Link href={`/admin/emails/automations/${r.id}`} title="Edit"
                            className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-500"><Pencil size={14} /></Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
