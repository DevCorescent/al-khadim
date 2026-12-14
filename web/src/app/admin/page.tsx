'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  AlertTriangle, Briefcase, Building2, CalendarClock, Check, CircleDollarSign, ClipboardCheck,
  EyeOff, FilePlus2, GripVertical, Handshake, LayoutGrid, ListTodo, Maximize2, Minimize2, Plus,
  Receipt, RefreshCw, RotateCcw, Send, UserCheck, UserPlus, Users, Activity, Gauge,
} from 'lucide-react';
import { clsx } from 'clsx';
import api from '@/lib/api';
import { Skeleton } from '@/components/ui/Loaders';
import { useAuth } from '@/lib/auth';
import { useSettings } from '@/lib/useSettings';
import { canViewPath } from '@/lib/permissions';
import { QUICK_ACTIONS, canUseQuickAction } from '@/lib/quickActions';
import {
  ActivityWidget, AgendaWidget, AttentionWidget, CashflowWidget, KpiStrip, PipelineWidget,
  ReceivablesWidget, RecruitmentWidget, WorkforceWidget, NAVY, GOLD, IVORY,
  type Fmt, type Overview,
} from '@/components/admin/dashboard/widgets';

/* ───────────────────────── widget registry ───────────────────────── */

type Span = 4 | 6 | 8 | 12;
type WidgetDef = {
  id: string; title: string; icon: typeof Users;
  sizes: Span[]; size: Span;
  available: (d: Overview) => boolean;
  render: (d: Overview, fmt: Fmt) => React.ReactNode;
};

const WIDGETS: WidgetDef[] = [
  { id: 'kpis', title: 'Key metrics', icon: Gauge, sizes: [12], size: 12, available: () => true, render: (d, f) => <KpiStrip d={d} fmt={f} /> },
  { id: 'cashflow', title: 'Revenue & cash flow', icon: CircleDollarSign, sizes: [6, 8, 12], size: 8, available: d => !!d.finance, render: (d, f) => <CashflowWidget d={d} fmt={f} /> },
  { id: 'attention', title: 'Needs attention', icon: AlertTriangle, sizes: [4, 6, 8, 12], size: 4, available: () => true, render: d => <AttentionWidget d={d} /> },
  { id: 'pipeline', title: 'Sales pipeline', icon: Handshake, sizes: [4, 6, 8, 12], size: 4, available: d => !!d.crm, render: (d, f) => <PipelineWidget d={d} fmt={f} /> },
  { id: 'recruitment', title: 'Recruitment funnel', icon: Users, sizes: [4, 6, 8, 12], size: 4, available: d => !!d.recruitment?.funnel, render: d => <RecruitmentWidget d={d} /> },
  { id: 'workforce', title: 'Workforce today', icon: UserCheck, sizes: [4, 6, 8, 12], size: 4, available: d => d.workforce?.active != null, render: d => <WorkforceWidget d={d} /> },
  { id: 'receivables', title: 'Receivables', icon: Receipt, sizes: [4, 6, 8, 12], size: 4, available: d => !!d.finance, render: (d, f) => <ReceivablesWidget d={d} fmt={f} /> },
  { id: 'agenda', title: 'Agenda', icon: CalendarClock, sizes: [4, 6, 8, 12], size: 4, available: d => !!(d.tasks || d.recruitment?.upcomingInterviews), render: d => <AgendaWidget d={d} /> },
  { id: 'activity', title: 'Recent activity', icon: Activity, sizes: [4, 6, 8, 12], size: 4, available: d => d.activity.length > 0 || true, render: (d, f) => <ActivityWidget d={d} fmt={f} /> },
];
const BY_ID = Object.fromEntries(WIDGETS.map(w => [w.id, w]));

const SPAN_CLASS: Record<Span, string> = {
  4: 'col-span-12 md:col-span-6 xl:col-span-4',
  6: 'col-span-12 md:col-span-6',
  8: 'col-span-12 xl:col-span-8',
  12: 'col-span-12',
};
const SPAN_LABEL: Record<Span, string> = { 4: 'S', 6: 'M', 8: 'L', 12: 'XL' };

type Layout = { order: string[]; hidden: string[]; sizes: Record<string, Span> };
const DEFAULT_LAYOUT: Layout = { order: WIDGETS.map(w => w.id), hidden: [], sizes: {} };

function useLayout(userId?: string) {
  const key = `dash-layout-v1:${userId ?? 'anon'}`;
  const [layout, setLayout] = useState<Layout>(DEFAULT_LAYOUT);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) { setLayout(DEFAULT_LAYOUT); return; }
      const saved = JSON.parse(raw) as Layout;
      const known = saved.order.filter(id => BY_ID[id]);
      const added = WIDGETS.map(w => w.id).filter(id => !known.includes(id));
      setLayout({ order: [...known, ...added], hidden: (saved.hidden || []).filter(id => BY_ID[id]), sizes: saved.sizes || {} });
    } catch { setLayout(DEFAULT_LAYOUT); }
  }, [key]);
  const update = useCallback((fn: (l: Layout) => Layout) => {
    setLayout(prev => {
      const next = fn(prev);
      try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, [key]);
  const reset = useCallback(() => { try { localStorage.removeItem(key); } catch { /* ignore */ } setLayout(DEFAULT_LAYOUT); }, [key]);
  return { layout, update, reset };
}

/* ───────────────────────── quick actions ───────────────────────── */


/* ───────────────────────── page ───────────────────────── */

function greeting() {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Dubai' }).format(new Date()));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export default function AdminDashboard() {
  const user = useAuth(s => s.user);
  const { settings } = useSettings();
  const { data, isLoading, isFetching, refetch, dataUpdatedAt, isError } = useQuery<Overview>({
    queryKey: ['dashboard-overview'],
    queryFn: () => api.get('/dashboard/overview').then(r => r.data),
    refetchInterval: 5 * 60_000,
  });
  const { layout, update, reset } = useLayout(user?.id);
  const [editing, setEditing] = useState(false);

  const fmt: Fmt = useMemo(() => {
    const cur = settings.currency || 'AED';
    const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
    const cf = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
    return { currency: cur, money: n => `${cur} ${nf.format(Math.round(n || 0))}`, compact: n => cf.format(n || 0) };
  }, [settings.currency]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const available = useMemo(() => data ? layout.order.filter(id => BY_ID[id]?.available(data)) : [], [data, layout.order]);
  const visible = available.filter(id => !layout.hidden.includes(id));
  const hiddenAvail = available.filter(id => layout.hidden.includes(id));
  const actions = QUICK_ACTIONS.filter(a => a.dashboard && canUseQuickAction(user, a));

  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    update(l => {
      const from = l.order.indexOf(String(active.id)), to = l.order.indexOf(String(over.id));
      return { ...l, order: arrayMove(l.order, from, to) };
    });
  };
  const sizeOf = (id: string): Span => {
    const s = layout.sizes[id]; const def = BY_ID[id];
    return s && def.sizes.includes(s) ? s : def.size;
  };
  const cycleSize = (id: string, dir: 1 | -1) => update(l => {
    const def = BY_ID[id]; const cur = sizeOf(id); const i = def.sizes.indexOf(cur);
    const next = def.sizes[Math.min(def.sizes.length - 1, Math.max(0, i + dir))];
    return { ...l, sizes: { ...l.sizes, [id]: next } };
  });
  const hide = (id: string) => update(l => ({ ...l, hidden: [...l.hidden, id] }));
  const show = (id: string) => update(l => ({ ...l, hidden: l.hidden.filter(h => h !== id) }));

  const attentionCount = data?.attention.reduce((s, a) => s + a.count, 0) ?? 0;
  const today = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Dubai' }).format(new Date());

  return (
    <div className="max-w-[1600px] mx-auto space-y-5 pb-6">
      {/* ── Header ── */}
      <div className="flex flex-wrap items-end justify-between gap-4 pt-1">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em]" style={{ color: '#8A6D42' }}>{today}</p>
          <h1 className="mt-1 text-[26px] leading-tight font-bold tracking-tight" style={{ color: NAVY }}>
            {greeting()}, {user?.name?.split(' ')[0] ?? 'there'}
          </h1>
          <p className="mt-1 text-[13px] text-gray-500">
            {isLoading ? 'Loading your business overview…'
              : attentionCount ? <>You have <Link href="#attention" onClick={e => { e.preventDefault(); document.getElementById('w-attention')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }} className="font-semibold underline decoration-[#C3A16A] underline-offset-4" style={{ color: NAVY }}>{attentionCount} {attentionCount === 1 ? 'item' : 'items'}</Link> {attentionCount === 1 ? 'that needs' : 'that need'} attention today.</>
              : 'Everything is on track today.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => refetch()} title="Refresh" data-tour="dashboard-refresh"
            className="h-9 px-3 rounded-xl border border-[#102638]/10 bg-white text-[12px] font-medium text-gray-500 hover:text-[#102638] inline-flex items-center gap-2 transition-colors">
            <RefreshCw size={13} className={clsx(isFetching && 'animate-spin')} />
            <span className="hidden sm:inline">{dataUpdatedAt ? `Updated ${new Date(dataUpdatedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}` : 'Refresh'}</span>
          </button>
          <button onClick={() => setEditing(e => !e)} data-tour="dashboard-customize"
            className={clsx('h-9 px-3.5 rounded-xl text-[12.5px] font-semibold inline-flex items-center gap-2 transition-all',
              editing ? 'text-[#102638] shadow-[0_8px_18px_-10px_rgba(195,161,106,0.9)]' : 'text-white shadow-[0_8px_18px_-10px_rgba(16,38,56,0.7)]')}
            style={{ background: editing ? GOLD : NAVY }}>
            {editing ? <><Check size={14} /> Done</> : <><LayoutGrid size={14} /> Customize</>}
          </button>
        </div>
      </div>

      {/* ── Quick actions ── */}
      {actions.length > 0 && (
        <div data-tour="dashboard-quick-actions" className="flex gap-2 overflow-x-auto scrollbar-none -mx-3 px-3 sm:mx-0 sm:px-0 sm:flex-wrap sm:overflow-visible">
          {actions.map(a => (
            <Link key={a.label} href={a.href}
              className="group shrink-0 inline-flex items-center gap-2 h-10 pl-1.5 pr-3.5 rounded-xl bg-white border border-[#102638]/[0.07] text-[12.5px] font-semibold text-gray-600 hover:text-[#102638] hover:border-[#C3A16A]/50 hover:shadow-[0_8px_20px_-14px_rgba(16,38,56,0.45)] transition-all">
              <span className="w-7 h-7 rounded-lg flex items-center justify-center transition-colors group-hover:bg-[#102638] group-hover:text-[#C3A16A]" style={{ background: IVORY, color: NAVY }}>
                <a.icon size={14} />
              </span>
              {a.label}
            </Link>
          ))}
        </div>
      )}

      {/* ── Edit bar ── */}
      {editing && (
        <div data-tour="dashboard-edit-bar" className="rounded-2xl border border-dashed border-[#C3A16A]/60 px-4 py-3 flex flex-wrap items-center gap-3" style={{ background: IVORY }}>
          <GripVertical size={16} style={{ color: '#8A6D42' }} />
          <p className="text-[12.5px] text-gray-600 flex-1 min-w-[200px]">
            <span className="font-semibold" style={{ color: NAVY }}>Customize your dashboard.</span> Drag cards by the handle to rearrange, resize them, or hide what you don’t need. Changes are saved for your account on this browser.
          </p>
          {hiddenAvail.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-gray-400 mr-1">Add back:</span>
              {hiddenAvail.map(id => {
                const W = BY_ID[id];
                return (
                  <button key={id} onClick={() => show(id)}
                    className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg bg-white border border-[#102638]/10 text-[11.5px] font-medium text-gray-600 hover:text-[#102638] hover:border-[#C3A16A]">
                    <Plus size={12} />{W.title}
                  </button>
                );
              })}
            </div>
          )}
          <button onClick={reset} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium text-gray-500 hover:text-[#102638] hover:bg-white">
            <RotateCcw size={13} /> Reset layout
          </button>
        </div>
      )}

      {/* ── Widgets ── */}
      {isLoading ? <DashboardSkeleton /> : isError || !data ? (
        <div className="rounded-2xl bg-white border border-[#102638]/[0.06] p-10 text-center">
          <p className="text-[13px] text-gray-500 mb-3">The dashboard could not be loaded.</p>
          <button onClick={() => refetch()} className="text-[12.5px] font-semibold underline" style={{ color: NAVY }}>Try again</button>
        </div>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={visible} strategy={rectSortingStrategy}>
            <div data-tour="dashboard-widgets" className="grid grid-cols-12 gap-4">
              {visible.map(id => (
                <SortableWidget key={id} id={id} span={sizeOf(id)} editing={editing}
                  onHide={() => hide(id)} onGrow={() => cycleSize(id, 1)} onShrink={() => cycleSize(id, -1)}>
                  {BY_ID[id].render(data, fmt)}
                </SortableWidget>
              ))}
            </div>
          </SortableContext>
          {visible.length === 0 && (
            <div className="rounded-2xl border border-dashed border-[#102638]/15 p-10 text-center text-[13px] text-gray-500">
              All widgets are hidden. Use <span className="font-semibold">Customize → Add back</span> or reset the layout.
            </div>
          )}
        </DndContext>
      )}
    </div>
  );
}

function SortableWidget({ id, span, editing, children, onHide, onGrow, onShrink }: {
  id: string; span: Span; editing: boolean; children: React.ReactNode; onHide: () => void; onGrow: () => void; onShrink: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, disabled: !editing });
  const def = BY_ID[id];
  const canGrow = def.sizes.indexOf(span) < def.sizes.length - 1;
  const canShrink = def.sizes.indexOf(span) > 0;
  return (
    <div id={`w-${id}`} ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={clsx(SPAN_CLASS[span], 'relative min-w-0', isDragging && 'z-30', editing && 'rounded-2xl')}>
      {editing && (
        <div className="absolute -top-3 left-3 right-3 z-20 flex items-center justify-between pointer-events-none">
          <button ref={setActivatorNodeRef} {...attributes} {...listeners}
            className="pointer-events-auto inline-flex items-center gap-1.5 h-7 pl-1.5 pr-2.5 rounded-lg text-[11.5px] font-semibold shadow-md cursor-grab active:cursor-grabbing touch-none"
            style={{ background: NAVY, color: '#fff' }} aria-label={`Move ${def.title}`}>
            <GripVertical size={14} style={{ color: GOLD }} />{def.title}
          </button>
          <div className="pointer-events-auto inline-flex items-center gap-0.5 h-7 px-1 rounded-lg bg-white shadow-md ring-1 ring-[#102638]/10">
            {def.sizes.length > 1 && (
              <>
                <IconBtn onClick={onShrink} disabled={!canShrink} label="Make smaller"><Minimize2 size={12} /></IconBtn>
                <span className="text-[10.5px] font-bold w-5 text-center" style={{ color: NAVY }}>{SPAN_LABEL[span]}</span>
                <IconBtn onClick={onGrow} disabled={!canGrow} label="Make larger"><Maximize2 size={12} /></IconBtn>
                <span className="w-px h-4 bg-gray-200 mx-0.5" />
              </>
            )}
            <IconBtn onClick={onHide} label="Hide widget"><EyeOff size={12} /></IconBtn>
          </div>
        </div>
      )}
      <div className={clsx('h-full transition-[box-shadow,transform,opacity] duration-200',
        editing && 'outline outline-2 outline-dashed outline-[#C3A16A]/60 outline-offset-4 rounded-2xl [&_a]:pointer-events-none select-none',
        isDragging && 'opacity-90 scale-[1.01] shadow-[0_30px_60px_-20px_rgba(16,38,56,0.45)]')}>
        {children}
      </div>
    </div>
  );
}

function IconBtn({ onClick, disabled, label, children }: { onClick: () => void; disabled?: boolean; label: string; children: React.ReactNode }) {
  return (
    <button onClick={onClick} disabled={disabled} title={label} aria-label={label}
      className="w-6 h-6 rounded-md flex items-center justify-center text-gray-500 hover:text-[#102638] hover:bg-[#F7F5F0] disabled:opacity-30 disabled:pointer-events-none">
      {children}
    </button>
  );
}

function DashboardSkeleton() {
  const block = 'rounded-2xl border border-[#102638]/[0.05]';
  return (
    <div data-tour="dashboard-widgets" role="status" aria-label="Loading dashboard" className="grid grid-cols-12 gap-4">
      <div className="col-span-12 grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className={clsx(block, 'h-[112px]')} />)}
      </div>
      <Skeleton className={clsx(block, 'col-span-12 xl:col-span-8 h-[340px]')} />
      <Skeleton className={clsx(block, 'col-span-12 xl:col-span-4 h-[340px]')} />
      {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className={clsx(block, 'col-span-12 md:col-span-6 xl:col-span-4 h-[300px]')} />)}
    </div>
  );
}
