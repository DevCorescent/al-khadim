'use client';
/**
 * Super Admin → Health & readiness. Live health checks (src/server/system/health.ts) and
 * the production readiness checklist (src/lib/readinessChecklist.ts). Manual items are
 * ticked here and saved in SiteConfig "system.readinessChecklist".
 */
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { AlertTriangle, CheckCircle2, ChevronDown, CircleDashed, Info, MailCheck, RefreshCw, ServerCog, ShieldCheck, XCircle } from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { LoadingButton, StatSkeleton, TableSkeleton } from '@/components/ui/Loaders';
import { CHECKLIST_CATEGORIES, type ChecklistItem } from '@/lib/readinessChecklist';

type Status = 'pass' | 'warn' | 'fail' | 'info';
interface Check { id: string; group: string; label: string; status: Status; detail: string; hint?: string; ms?: number }
interface Health { checkedAt: string; summary: Record<Status, number>; checks: Check[] }
interface Tick { done: boolean; byName?: string; at?: string; note?: string }

const STATUS_UI: Record<Status, { icon: typeof CheckCircle2; cls: string; label: string }> = {
  pass: { icon: CheckCircle2, cls: 'text-emerald-600 bg-emerald-50', label: 'Pass' },
  warn: { icon: AlertTriangle, cls: 'text-amber-600 bg-amber-50', label: 'Warning' },
  fail: { icon: XCircle, cls: 'text-red-600 bg-red-50', label: 'Fail' },
  info: { icon: Info, cls: 'text-gray-500 bg-gray-50', label: 'Info' },
};

function StatusIcon({ status, size = 16 }: { status: Status; size?: number }) {
  const { icon: Icon, cls, label } = STATUS_UI[status];
  return <span className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${cls}`} title={label} aria-label={label}><Icon size={size} /></span>;
}

export default function SystemPage() {
  const me = useAuth((s) => s.user);
  const qc = useQueryClient();
  const [verifying, setVerifying] = useState(false);

  const health = useQuery<Health>({
    queryKey: ['system-health'],
    queryFn: () => api.get('/system/health').then((r) => r.data),
    refetchInterval: 60_000,
  });
  const checklist = useQuery<{ items: ChecklistItem[]; ticks: Record<string, Tick> }>({
    queryKey: ['system-checklist'],
    queryFn: () => api.get('/system/checklist').then((r) => r.data),
  });

  const verifySmtp = async () => {
    setVerifying(true);
    try {
      const { data } = await api.get<Health>('/system/health', { params: { verifySmtp: 1 } });
      qc.setQueryData(['system-health'], data);
      const smtp = data.checks.find((c) => c.id === 'smtp');
      if (smtp?.status === 'pass') toast.success('SMTP login verified'); else toast.error(smtp?.detail || 'SMTP verification failed');
    } catch { toast.error('Verification failed'); } finally { setVerifying(false); }
  };

  const tick = useMutation({
    mutationFn: (v: { id: string; done: boolean }) => api.put('/system/checklist', v).then((r) => r.data),
    onMutate: async (v) => {
      qc.setQueryData(['system-checklist'], (old: any) => old && { ...old, ticks: { ...old.ticks, [v.id]: { ...old.ticks[v.id], done: v.done } } });
    },
    onSuccess: (d) => qc.setQueryData(['system-checklist'], (old: any) => old && { ...old, ticks: d.ticks }),
    onError: (e: any) => { toast.error(e?.response?.data?.error || 'Could not save'); qc.invalidateQueries({ queryKey: ['system-checklist'] }); },
  });

  const byId = useMemo(() => Object.fromEntries((health.data?.checks || []).map((c) => [c.id, c])), [health.data]);
  const groups = useMemo(() => {
    const out: Record<string, Check[]> = {};
    for (const c of health.data?.checks || []) (out[c.group] ||= []).push(c);
    return out;
  }, [health.data]);

  const itemStatus = (it: ChecklistItem): 'done' | 'todo' | Status => {
    if (it.check) return byId[it.check]?.status || 'info';
    return checklist.data?.ticks[it.id]?.done ? 'done' : 'todo';
  };
  const progress = useMemo(() => {
    const items = checklist.data?.items || [];
    const ok = items.filter((it) => { const s = itemStatus(it); return s === 'done' || s === 'pass'; }).length;
    return { ok, total: items.length, pct: items.length ? Math.round((ok / items.length) * 100) : 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checklist.data, byId]);

  if (me && me.role !== 'SUPER_ADMIN') {
    return <div className="rounded-2xl border border-gray-200 bg-white p-10 text-center text-sm text-gray-500">This page is only available to Super Admins.</div>;
  }

  const s = health.data?.summary;

  return (
    <div className="space-y-5 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8A6D42]">System</p>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Health & production readiness</h1>
          <p className="text-sm text-gray-500">Live checks of this server, and everything to tick off before (and after) going live.</p>
        </div>
        <div className="flex items-center gap-2">
          <LoadingButton loading={verifying} loadingText="Verifying…" spinnerOnDark={false} onClick={verifySmtp}
            className="flex-1 sm:flex-none px-4 py-2.5 border border-gray-200 bg-white text-gray-700 text-sm font-semibold rounded-xl hover:bg-gray-50">
            <MailCheck size={15} /> Verify SMTP
          </LoadingButton>
          <button onClick={() => health.refetch()} data-tour="system-recheck"
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2.5 bg-primary-400 text-white text-sm font-bold rounded-xl hover:bg-primary-500 shadow-sm">
            <RefreshCw size={15} className={health.isFetching ? 'animate-spin' : ''} /> Re-run checks
          </button>
        </div>
      </div>

      {/* Summary */}
      <div data-tour="system-summary">
        {health.isLoading ? <StatSkeleton count={4} /> : (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl border p-4 flex items-center gap-3 bg-primary-400 border-primary-400 text-white">
              <span className="w-10 h-10 rounded-xl flex items-center justify-center bg-white/10 text-[#C3A16A]"><ShieldCheck size={18} /></span>
              <span><span className="block text-2xl font-bold tabular-nums">{progress.pct}%</span><span className="block text-xs text-white/70">Readiness ({progress.ok}/{progress.total})</span></span>
            </div>
            {(['pass', 'warn', 'fail'] as Status[]).map((k) => {
              const { icon: Icon, cls, label } = STATUS_UI[k];
              return (
                <div key={k} className="rounded-2xl border border-gray-200 bg-white p-4 flex items-center gap-3">
                  <span className={`w-10 h-10 rounded-xl flex items-center justify-center ${cls}`}><Icon size={18} /></span>
                  <span><span className="block text-2xl font-bold tabular-nums text-gray-900">{s?.[k] ?? 0}</span><span className="block text-xs text-gray-500">{label === 'Pass' ? 'Checks passing' : label === 'Warning' ? 'Warnings' : 'Failing'}</span></span>
                </div>
              );
            })}
          </div>
        )}
        {health.data && <p className="mt-2 text-xs text-gray-400">Checked {new Date(health.data.checkedAt).toLocaleTimeString('en-GB')} · refreshes every minute</p>}
        {health.error && <p className="mt-2 text-sm text-red-600">Could not run the health checks.</p>}
      </div>

      {/* Health checks */}
      <section data-tour="system-health" className="space-y-3">
        <h2 className="text-sm font-bold text-gray-900 flex items-center gap-2"><ServerCog size={16} className="text-[#8A6D42]" /> Live health checks</h2>
        {health.isLoading ? <TableSkeleton rows={8} cols={3} /> : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
            {Object.entries(groups).map(([group, checks]) => (
              <div key={group} className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
                <h3 className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400 bg-[#F7F5F0]/60 border-b border-gray-100">{group}</h3>
                <ul className="divide-y divide-gray-100">
                  {checks.map((c) => (
                    <li key={c.id} className="px-4 py-3 flex items-start gap-3">
                      <StatusIcon status={c.status} />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-gray-900">{c.label}</p>
                        <p className="text-xs text-gray-600 break-words">{c.detail}</p>
                        {c.hint && c.status !== 'pass' && <p className="mt-1 text-xs text-[#8A6D42] break-words"><b>Fix:</b> {c.hint}</p>}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Checklist */}
      <section data-tour="system-checklist" className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <h2 className="flex-1 text-sm font-bold text-gray-900 flex items-center gap-2"><ShieldCheck size={16} className="text-[#8A6D42]" /> Production readiness checklist</h2>
          <p className="text-xs text-gray-500">Automated items update themselves · tick manual items when done · full guide in <code className="font-mono">docs/PRODUCTION_READINESS.md</code></p>
        </div>
        <div className="h-2 rounded-full bg-gray-100 overflow-hidden" aria-hidden><div className="h-full bg-[#C3A16A] transition-all" style={{ width: `${progress.pct}%` }} /></div>
        {checklist.isLoading ? <TableSkeleton rows={6} cols={2} /> : (
          <div className="space-y-2">
            {CHECKLIST_CATEGORIES.map((cat) => {
              const items = (checklist.data?.items || []).filter((i) => i.category === cat);
              if (!items.length) return null;
              const ok = items.filter((it) => ['done', 'pass'].includes(itemStatus(it))).length;
              return (
                <details key={cat} className="group rounded-2xl border border-gray-200 bg-white" open={ok < items.length}>
                  <summary className="list-none cursor-pointer px-4 py-3 flex items-center gap-3">
                    <span className="flex-1 text-sm font-bold text-gray-900">{cat}</span>
                    <span className={`text-xs font-semibold tabular-nums ${ok === items.length ? 'text-emerald-600' : 'text-gray-500'}`}>{ok}/{items.length}</span>
                    <ChevronDown size={16} className="text-gray-400 transition-transform group-open:rotate-180" />
                  </summary>
                  <ul className="border-t border-gray-100 divide-y divide-gray-100">
                    {items.map((it) => {
                      const st = itemStatus(it);
                      const t = checklist.data?.ticks[it.id];
                      const check = it.check ? byId[it.check] : undefined;
                      return (
                        <li key={it.id} className="px-4 py-3 flex items-start gap-3">
                          {it.check ? (
                            st === 'done' || st === 'todo' ? <CircleDashed size={18} className="text-gray-300 mt-1" /> : <StatusIcon status={st} size={14} />
                          ) : (
                            <input type="checkbox" checked={st === 'done'} onChange={(e) => tick.mutate({ id: it.id, done: e.target.checked })}
                              aria-label={`Mark “${it.label}” as done`} className="mt-1 w-[18px] h-[18px] rounded border-gray-300 accent-[#102638] shrink-0" />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className={`text-sm font-semibold ${st === 'done' ? 'text-gray-500 line-through decoration-gray-300' : 'text-gray-900'}`}>
                              {it.label}
                              <span className={`ml-2 align-middle text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${it.check ? 'bg-[#F7F5F0] text-[#8A6D42]' : 'bg-gray-50 text-gray-400'}`}>{it.check ? 'Automatic' : 'Manual'}</span>
                            </p>
                            <p className="text-xs text-gray-600">{it.detail}</p>
                            {check && check.status !== 'pass' && <p className="mt-1 text-xs text-[#8A6D42] break-words">Now: {check.detail}</p>}
                            {!it.check && t?.byName && t.at && <p className="mt-1 text-[11px] text-gray-400">{t.done ? 'Ticked' : 'Unticked'} by {t.byName} · {new Date(t.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</p>}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </details>
              );
            })}
          </div>
        )}
      </section>

      <p className="text-xs text-gray-500">Changes to this checklist are recorded in the <Link href="/admin/audit-logs?module=system" className="font-semibold text-primary-400 hover:underline">audit log</Link>.</p>
    </div>
  );
}
