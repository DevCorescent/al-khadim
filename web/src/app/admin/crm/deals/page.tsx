'use client';
import { useMemo, useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import api from '@/lib/api';
import { useCurrency } from '@/lib/useSettings';
import { useCan } from '@/lib/auth';
import toast from 'react-hot-toast';
import { LoadingOverlay, Skeleton, Spinner, StatSkeleton } from '@/components/ui/Loaders';
import Modal from '@/components/admin/Modal';
import {
  DndContext, useDraggable, useDroppable, PointerSensor, useSensor, useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  Plus, Search, DollarSign, TrendingUp, Percent, Target, Calendar, ArrowRight, Hourglass, Users,
} from 'lucide-react';
import DealFormModal from '@/components/admin/crm/DealFormModal';
import { ScoreChip, serviceTitle, useCrmUsers, useServiceLines } from '@/components/admin/crm/crmMeta';

const STAGES = ['LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'] as const;
type Stage = typeof STAGES[number];

const STAGE_LABELS: Record<Stage, string> = {
  LEAD: 'Lead', QUALIFIED: 'Qualified', PROPOSAL: 'Proposal Sent',
  NEGOTIATION: 'Negotiation', WON: 'Won', LOST: 'Lost',
};

const STAGE_COLORS: Record<Stage, string> = {
  LEAD: '#94a3b8', QUALIFIED: '#5F7891', PROPOSAL: '#8A6D42',
  NEGOTIATION: '#C3A16A', WON: '#1F8A57', LOST: '#D23A4C',
};

const fmt = (n: number, cur = 'AED') =>
  `${cur} ${(n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;

function KpiCard({ label, value, icon: Icon, color = '#102638' }: any) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-4 shadow-sm">
      <div className="w-9 h-9 rounded-xl flex items-center justify-center mb-3" style={{ background: color + '18' }}>
        <Icon size={16} style={{ color }} />
      </div>
      <p className="text-lg font-bold text-gray-900 tracking-tight leading-tight">{value}</p>
      <p className="text-xs font-semibold text-gray-400 mt-0.5">{label}</p>
    </div>
  );
}

function OwnerBadge({ name }: { name?: string }) {
  if (!name) return null;
  return (
    <span className="w-5 h-5 rounded-full bg-primary-100 text-primary-600 text-[9px] font-bold flex items-center justify-center shrink-0" title={name}>
      {name[0]?.toUpperCase()}
    </span>
  );
}

function DealCard({ deal, onOpen, disabled, services }: { deal: any; onOpen: () => void; disabled: boolean; services?: any[] }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: deal.id,
    data: { deal },
    disabled,
  });
  const style = transform
    ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`, zIndex: 20 }
    : undefined;

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      data-tour="crm-deals-card"
      onClick={onOpen}
      className={`relative bg-white rounded-xl border border-gray-200 p-3 shadow-sm hover:shadow-md transition-shadow cursor-pointer touch-none ${
        isDragging ? 'opacity-60 ring-2 ring-primary-300' : ''
      } ${disabled ? 'opacity-50 pointer-events-none' : ''}`}
    >
      {disabled && <span className="absolute top-2 right-2 z-10"><Spinner size={14} /></span>}
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-bold text-gray-800 leading-snug line-clamp-2">{deal.title}</p>
        <ScoreChip score={deal.score} label="Deal score" />
      </div>
      <p className="text-xs text-gray-400 mt-0.5 truncate">{deal.client?.companyName}</p>
      {(deal.serviceLine || deal.isStale || deal.headcount) && (
        <div className="flex flex-wrap items-center gap-1 mt-1.5">
          {deal.serviceLine && (
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-primary-50 text-primary-500 truncate max-w-[140px]">{serviceTitle(services, deal.serviceLine)}</span>
          )}
          {deal.headcount ? (
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-gray-100 text-gray-500 flex items-center gap-0.5"><Users size={9} />{deal.headcount}</span>
          ) : null}
          {deal.isStale && (
            <span title="No activity in 14 days" className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-700 flex items-center gap-0.5"><Hourglass size={9} />Stale</span>
          )}
        </div>
      )}
      <div className="flex items-center justify-between mt-2.5">
        <span className="text-sm font-bold text-gray-900">{fmt(deal.value, deal.currency)}</span>
        <OwnerBadge name={deal.owner?.name} />
      </div>
      {deal.nextStep && !['WON', 'LOST'].includes(deal.stage) && (
        <div className={`flex items-start gap-1 mt-2 text-[10px] rounded-lg px-2 py-1 ${deal.nextStepOverdue ? 'bg-red-50 text-red-600' : 'bg-gray-50 text-gray-500'}`}>
          <ArrowRight size={10} className="mt-0.5 shrink-0" />
          <span className="line-clamp-2">
            {deal.nextStep}
            {deal.nextStepAt && <span className="font-bold"> · {new Date(deal.nextStepAt).toLocaleDateString('en-AE', { day: '2-digit', month: 'short' })}</span>}
          </span>
        </div>
      )}
      {deal.expectedCloseDate && (
        <div className="flex items-center gap-1 mt-2 text-[10px] text-gray-400">
          <Calendar size={10} />
          {new Date(deal.expectedCloseDate).toLocaleDateString('en-AE', { day: '2-digit', month: 'short', year: 'numeric' })}
        </div>
      )}
    </div>
  );
}

function KanbanColumn({ stage, deals, onOpen, movingId, services }: { stage: Stage; deals: any[]; onOpen: (id: string) => void; movingId: string | null; services?: any[] }) {
  const cur = useCurrency();
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  const total = deals.reduce((s, d) => s + (d.value || 0), 0);

  return (
    <div
      ref={setNodeRef}
      data-tour={`crm-deals-column-${stage.toLowerCase()}`}
      className={`min-w-0 rounded-2xl border transition-colors ${
        isOver ? 'bg-primary-50/60 border-primary-300' : 'bg-gray-50 border-gray-100'
      }`}
    >
      <div className="px-3.5 py-3 border-b border-gray-200/70 sticky top-0">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full shrink-0" style={{ background: STAGE_COLORS[stage] }} />
            <p className="text-sm font-bold text-gray-800">{STAGE_LABELS[stage]}</p>
          </div>
          <span className="text-[11px] font-bold text-gray-400 bg-white border border-gray-200 rounded-full px-2 py-0.5">{deals.length}</span>
        </div>
        <p className="text-[11px] text-gray-400 mt-1 font-semibold">{fmt(total, cur)}</p>
      </div>
      <div className="p-2.5 space-y-2.5 min-h-[120px] max-h-[26rem] min-[1700px]:max-h-[calc(100vh-330px)] overflow-y-auto">
        {deals.length === 0 && <p className="text-[11px] text-gray-300 text-center py-6">No deals</p>}
        {deals.map(d => (
          <DealCard key={d.id} deal={d} onOpen={() => onOpen(d.id)} disabled={movingId === d.id} services={services} />
        ))}
      </div>
    </div>
  );
}

export default function DealsBoardPage() {
  const cur = useCurrency();
  const can = useCan();
  const router = useRouter();
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [tag, setTag] = useState('');
  const [serviceLine, setServiceLine] = useState('');
  const [staleOnly, setStaleOnly] = useState(false);
  const [wonPrompt, setWonPrompt] = useState<{ dealId: string } | null>(null);
  const [wonReason, setWonReason] = useState('');
  const { data: services = [] } = useServiceLines();
  const [newOpen, setNewOpen] = useState(false);
  // Deep link from dashboard quick actions: ?new=1 opens the create form.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('new') === '1') {
      setNewOpen(true);
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [lossPrompt, setLossPrompt] = useState<{ dealId: string; stage: Stage } | null>(null);
  const [lossReason, setLossReason] = useState('');

  const buildParams = () => {
    const p = new URLSearchParams({ limit: '500' });
    if (search) p.set('search', search);
    if (ownerId) p.set('ownerId', ownerId);
    if (tag) p.set('tags', tag);
    if (serviceLine) p.set('serviceLine', serviceLine);
    return p.toString();
  };

  const { data: dealsData, isLoading, isFetching, isPlaceholderData } = useQuery({
    queryKey: ['deals-board', search, ownerId, tag, serviceLine],
    queryFn: () => api.get(`/deals?${buildParams()}`).then(r => r.data),
    placeholderData: keepPreviousData,
  });

  const { data: stats, isLoading: statsLoading } = useQuery({
    queryKey: ['deals-stats'],
    queryFn: () => api.get('/deals/stats').then(r => r.data),
  });

  const { data: users } = useCrmUsers();

  const deals = (dealsData?.data || []).filter((d: any) => !staleOnly || d.isStale);
  const byStage = useMemo(() => {
    const grouped: Record<Stage, any[]> = { LEAD: [], QUALIFIED: [], PROPOSAL: [], NEGOTIATION: [], WON: [], LOST: [] };
    for (const d of deals) if (grouped[d.stage as Stage]) grouped[d.stage as Stage].push(d);
    return grouped;
  }, [deals]);

  const stageMutation = useMutation({
    mutationFn: ({ id, stage, lossReason: reason, wonReason: why }: { id: string; stage: Stage; lossReason?: string; wonReason?: string }) =>
      api.patch(`/deals/${id}/stage`, { stage, ...(reason ? { lossReason: reason } : {}), ...(why ? { wonReason: why } : {}) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['deals-board'] });
      qc.invalidateQueries({ queryKey: ['deals-stats'] });
      qc.invalidateQueries({ queryKey: ['crm-dashboard'] });
    },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to move deal'),
    onSettled: () => setMovingId(null),
  });

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  function handleDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over) return;
    const deal = active.data.current?.deal;
    const targetStage = over.id as Stage;
    if (!deal || deal.stage === targetStage) return;

    if (targetStage === 'LOST') {
      setLossPrompt({ dealId: deal.id, stage: targetStage });
      setLossReason('');
      return;
    }
    if (targetStage === 'WON') {
      setWonPrompt({ dealId: deal.id });
      setWonReason('');
      return;
    }
    setMovingId(deal.id);
    stageMutation.mutate({ id: deal.id, stage: targetStage });
  }

  function confirmLoss() {
    if (!lossPrompt || !lossReason.trim()) { toast.error('A loss reason is required'); return; }
    setMovingId(lossPrompt.dealId);
    stageMutation.mutate({ id: lossPrompt.dealId, stage: lossPrompt.stage, lossReason: lossReason.trim() });
    setLossPrompt(null);
  }

  function confirmWon() {
    if (!wonPrompt) return;
    setMovingId(wonPrompt.dealId);
    stageMutation.mutate({ id: wonPrompt.dealId, stage: 'WON', wonReason: wonReason.trim() || undefined });
    setWonPrompt(null);
  }

  return (
    <div className="p-5 min-h-screen">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Deal Pipeline</h1>
          <p className="text-xs text-gray-400 mt-0.5">Track opportunities from lead to close</p>
        </div>
        {can('clients', 'create') && <button
          data-tour="crm-deals-new"
          onClick={() => setNewOpen(true)}
          className="flex items-center gap-2 bg-primary-400 hover:bg-primary-500 text-white font-bold text-sm px-4 py-2.5 rounded-xl shadow-sm transition-colors"
        >
          <Plus size={15} /> New Deal
        </button>}
      </div>

      {/* KPI tiles */}
      {statsLoading && <StatSkeleton className="sm:grid-cols-4 mb-5" />}
      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5" data-tour="crm-deals-kpis">
          <KpiCard label="Total Open Value" value={fmt(stats.totalOpenValue, cur)} icon={DollarSign} color="#102638" />
          <KpiCard label="Weighted Forecast" value={fmt(stats.weightedForecast, cur)} icon={TrendingUp} color="#1F8A57" />
          <KpiCard label="Win Rate" value={`${stats.winRate}%`} icon={Percent} color="#C3A16A" />
          <KpiCard label="Open Deals" value={stats.openCount} icon={Target} color="#8A6D42" />
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap gap-3 mb-4" data-tour="crm-deals-filters">
        <div className="relative flex-1 basis-48 min-w-0 max-w-sm" data-tour="crm-deals-search">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search by title, client…"
            className="w-full pl-9 pr-4 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-400/30 bg-white"
          />
        </div>
        <select
          value={ownerId}
          onChange={e => setOwnerId(e.target.value)}
          className="text-sm border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none"
        >
          <option value="">All Owners</option>
          {(users || []).map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        <select
          value={serviceLine}
          onChange={e => setServiceLine(e.target.value)}
          className="text-sm border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none"
        >
          <option value="">All Service Lines</option>
          {services.map((s: any) => <option key={s.slug} value={s.slug}>{s.title}</option>)}
          <option value="none">Not set</option>
        </select>
        <input
          value={tag}
          onChange={e => setTag(e.target.value)}
          placeholder="Filter by tag…"
          className="text-sm border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none w-40"
        />
        <button onClick={() => setStaleOnly(v => !v)} data-tour="crm-deals-stale-toggle"
          className={`flex items-center gap-1.5 text-sm font-semibold px-3 py-2 rounded-xl border ${staleOnly ? 'border-amber-300 bg-amber-50 text-amber-700' : 'border-gray-200 bg-white text-gray-600'}`}>
          <Hourglass size={13} /> Stale only
        </button>
      </div>

      {/* Board */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 min-[1700px]:grid-cols-6 gap-3 pb-4" data-tour="crm-deals-board" role="status" aria-label="Loading deals">
          {STAGES.map(stage => (
            <div key={stage} className="min-w-0 rounded-2xl border border-gray-200 bg-gray-50/60 p-3 space-y-3">
              <div className="flex items-center justify-between"><Skeleton className="h-3.5 w-24" /><Skeleton className="h-4 w-6 rounded-full" /></div>
              {Array.from({ length: 3 }, (_, i) => (
                <div key={i} className="rounded-xl border border-gray-100 bg-white p-3 space-y-2">
                  <Skeleton className="h-3.5 w-4/5" />
                  <Skeleton className="h-2.5 w-1/2" />
                  <div className="flex items-center justify-between pt-1"><Skeleton className="h-3 w-16" /><Skeleton className="w-5 h-5 rounded-full" /></div>
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <LoadingOverlay show={isFetching && isPlaceholderData}>
        <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 min-[1700px]:grid-cols-6 gap-3 pb-4" data-tour="crm-deals-board">
            {STAGES.map(stage => (
              <KanbanColumn
                key={stage}
                stage={stage}
                deals={byStage[stage]}
                onOpen={id => router.push(`/admin/crm/deals/${id}`)}
                movingId={movingId}
                services={services}
              />
            ))}
          </div>
        </DndContext>
        </LoadingOverlay>
      )}

      {/* Loss reason modal */}
      <Modal isOpen={!!lossPrompt} onClose={() => setLossPrompt(null)} title="Mark Deal as Lost" size="sm">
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
            <button onClick={() => setLossPrompt(null)} className="btn-outline text-sm py-2 px-4">Cancel</button>
            <button
              onClick={confirmLoss}
              disabled={!lossReason.trim() || stageMutation.isPending}
              className="btn-primary text-sm py-2 px-4 disabled:opacity-50"
            >
              {stageMutation.isPending ? <span className="inline-flex items-center gap-2"><Spinner size={14} onDark /> Saving…</span> : 'Confirm Lost'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Won reason modal */}
      <Modal isOpen={!!wonPrompt} onClose={() => setWonPrompt(null)} title="Mark Deal as Won" size="sm">
        <div className="space-y-3">
          <p className="text-sm text-gray-500">What won this deal? This helps the team repeat it (optional).</p>
          <div>
            <label className="label">Win reason</label>
            <input autoFocus value={wonReason} onChange={e => setWonReason(e.target.value)}
              placeholder="e.g. Fast turnaround, competitive per-head rate…" className="input" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button onClick={() => setWonPrompt(null)} className="btn-outline text-sm py-2 px-4">Cancel</button>
            <button onClick={confirmWon} disabled={stageMutation.isPending}
              className="text-sm font-bold bg-emerald-600 text-white px-4 py-2 rounded-xl hover:bg-emerald-700 disabled:opacity-50">
              Confirm Won
            </button>
          </div>
        </div>
      </Modal>

      {/* New deal modal */}
      <DealFormModal isOpen={newOpen} onClose={() => setNewOpen(false)} onSaved={(d: any) => router.push(`/admin/crm/deals/${d.id}`)} />
    </div>
  );
}
