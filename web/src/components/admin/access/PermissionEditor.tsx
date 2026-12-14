'use client';
import { useMemo, useState } from 'react';
import {
  AlertTriangle, BarChart3, Briefcase, Building2, Check, ChevronDown, Landmark, Megaphone,
  Search, Settings2, UserCog, X, type LucideIcon,
} from 'lucide-react';
import {
  ACTION_LABELS, MODULES, MODULE_GROUPS, MODULE_INFO, SENSITIVE, allPermissions, countPermissions,
  type Permissions,
} from '@/lib/permissionMatrix';
import { GOLD } from './access';

const GROUP_ICONS: Record<string, LucideIcon> = {
  Overview: BarChart3,
  Recruitment: Briefcase,
  'CRM & Sales': Building2,
  Finance: Landmark,
  HR: UserCog,
  'Marketing & Website': Megaphone,
  Administration: Settings2,
};

const modulesIn = (group: string) => Object.keys(MODULES).filter((m) => (MODULE_INFO[m]?.group || 'Other') === group);

/** Read-only access to everything: `view` on every module that has it. */
export const viewOnlyPermissions = (): Permissions =>
  Object.fromEntries(Object.entries(MODULES).filter(([, a]) => a.includes('view')).map(([m]) => [m, ['view']]));

interface Props {
  value: Permissions;
  onChange?: (p: Permissions) => void;
  /** Template permissions: differences are highlighted against these. */
  base?: Permissions | null;
  readOnly?: boolean;
  /** Hide modules with nothing granted (read-only summaries). */
  grantedOnly?: boolean;
}

export default function PermissionEditor({ value, onChange, base, readOnly, grantedOnly }: Props) {
  const [q, setQ] = useState('');
  const [closed, setClosed] = useState<string[]>([]);
  const edit = !readOnly && !!onChange;

  const set = (module: string, actions: string[]) => {
    const next = { ...value };
    if (actions.length) next[module] = MODULES[module].filter((a) => actions.includes(a));
    else delete next[module];
    onChange?.(next);
  };

  const toggleAction = (module: string, action: string) => {
    const cur = value[module] || [];
    if (cur.includes(action)) {
      // Everything else needs `view`, so removing it clears the module.
      set(module, action === 'view' ? [] : cur.filter((a) => a !== action));
    } else {
      const next = [...cur, action];
      if (MODULES[module].includes('view') && !next.includes('view')) next.push('view');
      set(module, next);
    }
  };

  const toggleModule = (module: string) => {
    const full = (value[module] || []).length === MODULES[module].length;
    set(module, full ? [] : [...MODULES[module]]);
  };

  const toggleGroup = (group: string) => {
    const mods = modulesIn(group);
    const full = mods.every((m) => (value[m] || []).length === MODULES[m].length);
    const next = { ...value };
    for (const m of mods) {
      if (full) delete next[m];
      else next[m] = [...MODULES[m]];
    }
    onChange?.(next);
  };

  const term = q.trim().toLowerCase();
  const groups = useMemo(() => MODULE_GROUPS.map((g) => ({
    group: g,
    modules: modulesIn(g).filter((m) => {
      if (grantedOnly && !(value[m] || []).length) return false;
      if (!term) return true;
      const info = MODULE_INFO[m];
      return `${g} ${info?.label} ${info?.description} ${MODULES[m].map((a) => ACTION_LABELS[a] || a).join(' ')}`.toLowerCase().includes(term);
    }),
  })).filter((g) => g.modules.length), [term, grantedOnly, value]);

  const total = countPermissions(allPermissions());
  const granted = countPermissions(value);

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a permission, e.g. approve, payroll…"
            className="w-full pl-9 pr-8 py-2 border border-gray-200 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary-400/15 focus:border-primary-300" />
          {q && (
            <button type="button" onClick={() => setQ('')} aria-label="Clear search" className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"><X size={14} /></button>
          )}
        </div>
        {edit && (
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide">
            <QuickBtn onClick={() => onChange!(allPermissions(['interview_credentials']))}>Full access</QuickBtn>
            <QuickBtn onClick={() => onChange!(viewOnlyPermissions())}>View everything</QuickBtn>
            {base && <QuickBtn onClick={() => onChange!({ ...base })}>Reset to template</QuickBtn>}
            <QuickBtn danger onClick={() => onChange!({})}>Clear</QuickBtn>
          </div>
        )}
      </div>

      <div className="flex items-center gap-3 text-xs text-gray-500">
        <div className="flex-1 h-1.5 rounded-full bg-gray-100 overflow-hidden">
          <div className="h-full rounded-full transition-all" style={{ width: `${(granted / total) * 100}%`, background: GOLD }} />
        </div>
        <span className="tabular-nums whitespace-nowrap"><b className="text-gray-800">{granted}</b> of {total} permissions</span>
      </div>

      {groups.length === 0 && (
        <p className="text-sm text-gray-400 text-center py-8">{grantedOnly ? 'No access granted.' : 'No permission matches your search.'}</p>
      )}

      {groups.map(({ group, modules }) => {
        const Icon = GROUP_ICONS[group] || Settings2;
        const all = modulesIn(group);
        const gGranted = all.reduce((n, m) => n + (value[m] || []).length, 0);
        const gTotal = all.reduce((n, m) => n + MODULES[m].length, 0);
        const isClosed = closed.includes(group) && !term;
        return (
          <section key={group} className="border border-gray-200 rounded-2xl bg-white overflow-hidden">
            <header className="flex items-center gap-3 px-3.5 py-2.5 bg-[#F7F5F0]/70 border-b border-gray-100">
              {edit && <TriCheck state={gGranted === 0 ? 'none' : gGranted === gTotal ? 'all' : 'some'} onClick={() => toggleGroup(group)} label={`All ${group} permissions`} />}
              <Icon size={15} className="text-primary-400 shrink-0" />
              <button type="button" onClick={() => setClosed((c) => (c.includes(group) ? c.filter((x) => x !== group) : [...c, group]))}
                className="flex-1 flex items-center gap-2 text-left min-w-0">
                <span className="text-sm font-bold text-gray-900 truncate">{group}</span>
                <span className={`text-[11px] font-semibold tabular-nums ${gGranted ? 'text-[#8A6D42]' : 'text-gray-400'}`}>{gGranted}/{gTotal}</span>
                <ChevronDown size={15} className={`ml-auto text-gray-400 transition-transform ${isClosed ? '-rotate-90' : ''}`} />
              </button>
            </header>
            {!isClosed && (
              <div className="divide-y divide-gray-100">
                {modules.map((m) => {
                  const info = MODULE_INFO[m];
                  const cur = value[m] || [];
                  const was = base?.[m] || [];
                  const actions = MODULES[m];
                  return (
                    <div key={m} className="flex flex-col md:flex-row md:items-center gap-2 md:gap-4 px-3.5 py-3">
                      <div className="flex items-start gap-3 md:w-72 shrink-0 min-w-0">
                        {edit && <TriCheck state={cur.length === 0 ? 'none' : cur.length === actions.length ? 'all' : 'some'} onClick={() => toggleModule(m)} label={`All ${info?.label} permissions`} />}
                        <div className="min-w-0">
                          <p className={`text-sm font-semibold ${cur.length ? 'text-gray-900' : 'text-gray-500'}`}>{info?.label || m}</p>
                          <p className="text-xs text-gray-400 leading-snug">{info?.description}</p>
                        </div>
                      </div>
                      <div className={`flex flex-wrap gap-1.5 ${edit ? 'pl-7 md:pl-0' : ''}`}>
                        {actions.map((a) => {
                          const on = cur.includes(a);
                          const added = !!base && on && !was.includes(a);
                          const removed = !!base && !on && was.includes(a);
                          const sensitive = SENSITIVE[m]?.includes(a);
                          if (readOnly && !on) return null;
                          return (
                            <button key={a} type="button" disabled={!edit} onClick={() => toggleAction(m, a)}
                              title={added ? 'Added for this user' : removed ? 'Removed from the template' : sensitive ? 'Sensitive permission' : undefined}
                              aria-pressed={on}
                              className={`relative inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-all ${
                                on
                                  ? 'bg-primary-400 text-white border-primary-400'
                                  : removed
                                    ? 'bg-white text-gray-400 border-dashed border-gray-300 line-through'
                                    : 'bg-white text-gray-500 border-gray-200 hover:border-gray-300 hover:text-gray-700'
                              } ${added ? 'ring-2 ring-offset-1 ring-[#C3A16A]' : ''} ${edit ? 'cursor-pointer' : 'cursor-default'}`}>
                              {on && <Check size={11} />}
                              {ACTION_LABELS[a] || a}
                              {sensitive && on && <AlertTriangle size={10} className="text-[#E0CEAE]" />}
                            </button>
                          );
                        })}
                        {readOnly && !cur.length && <span className="text-xs text-gray-400">No access</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}

      {base && edit && (
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-400">
          <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded ring-2 ring-[#C3A16A] bg-primary-400" /> Added beyond the template</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded border border-dashed border-gray-300" /> Removed from the template</span>
          <span className="inline-flex items-center gap-1.5"><AlertTriangle size={11} className="text-[#C3A16A]" /> Sensitive</span>
        </p>
      )}
    </div>
  );
}

function QuickBtn({ children, onClick, danger }: { children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick}
      className={`shrink-0 text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-colors whitespace-nowrap ${
        danger ? 'border-red-100 text-red-500 hover:bg-red-50' : 'border-gray-200 text-gray-600 hover:bg-gray-50'
      }`}>
      {children}
    </button>
  );
}

function TriCheck({ state, onClick, label }: { state: 'none' | 'some' | 'all'; onClick: () => void; label: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={state === 'all' ? true : state === 'some' ? 'mixed' : false} aria-label={label}
      onClick={onClick}
      className={`mt-0.5 w-[18px] h-[18px] rounded-md border flex items-center justify-center shrink-0 transition-colors ${
        state === 'none' ? 'border-gray-300 bg-white hover:border-gray-400' : 'border-primary-400 bg-primary-400 text-white'
      }`}>
      {state === 'all' && <Check size={12} strokeWidth={3} />}
      {state === 'some' && <span className="w-2 h-0.5 rounded bg-white" />}
    </button>
  );
}
