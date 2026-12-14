'use client';
import { Fragment, useMemo, useState } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  ArrowLeft, Check, Columns3, Copy, LayoutGrid, Loader2, Lock, Pencil, Plus, Sparkles, Trash2, UserPlus, Users, X,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  MODULES, MODULE_GROUPS, MODULE_INFO, countPermissions, allPermissions, normalizePermissions, type Permissions,
} from '@/lib/permissionMatrix';
import PermissionEditor from '@/components/admin/access/PermissionEditor';
import { AccessSummary } from '@/components/admin/access/UserWizard';
import {
  GOLD, NAVY, SYSTEM_ROLES, apiError, templatePermissions, type CustomRole,
} from '@/components/admin/access/access';

const COLORS = ['#102638', '#C3A16A', '#2F4B66', '#8A6D42', '#5F7891', '#AA8A56', '#1B2F45', '#9AACBE', '#0F766E', '#7C3AED', '#B45309', '#BE123C'];
const TOTAL = countPermissions(allPermissions());

interface RoleRow {
  key: string;               // system role or custom:<name>
  name: string;
  description: string;
  color: string;
  icon: any;
  custom?: CustomRole;
  perms: Permissions;
  users: number;
}

export default function RolesPage() {
  const qc = useQueryClient();
  const isSuper = useAuth((s) => s.user?.role === 'SUPER_ADMIN');
  const [view, setView] = useState<'cards' | 'compare'>('cards');
  const [drawer, setDrawer] = useState<{ mode: 'view' | 'edit' | 'new'; row?: RoleRow; from?: Permissions } | null>(null);

  const { data, isLoading } = useQuery<{ roles: CustomRole[]; system: Record<string, number> }>({
    queryKey: ['custom-roles', 'with-system'],
    queryFn: () => api.get('/roles?withSystem=1').then((r) => r.data),
  });
  const customRoles = data?.roles ?? [];

  const rows: RoleRow[] = useMemo(() => [
    ...SYSTEM_ROLES.map((r) => ({
      key: r.role, name: r.label, description: r.description, icon: r.icon,
      color: r.role === 'SUPER_ADMIN' ? GOLD : NAVY,
      perms: templatePermissions(r.role, []), users: data?.system?.[r.role] ?? 0,
    })),
    ...customRoles.map((r) => ({
      key: `custom:${r.name}`, name: r.name, description: r.description || 'Custom role', icon: Sparkles,
      color: r.color, custom: r, perms: normalizePermissions(r.permissions), users: r.userCount ?? 0,
    })),
  ], [customRoles, data]);

  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/roles/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['custom-roles'] }); toast.success('Role deleted'); },
    onError: (e) => toast.error(apiError(e)),
  });

  return (
    <div className="space-y-5 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <Link href="/admin/users" aria-label="Back to users" className="mt-1 w-9 h-9 shrink-0 rounded-xl border border-gray-200 bg-white flex items-center justify-center text-gray-500 hover:bg-gray-50"><ArrowLeft size={16} /></Link>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8A6D42]">Team</p>
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Roles & permissions</h1>
            <p className="text-sm text-gray-500">Roles are permission templates. Assign one to a user, then fine-tune that person if needed.</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-xl border border-gray-200 p-0.5 bg-white">
            {([['cards', 'Roles', LayoutGrid], ['compare', 'Compare', Columns3]] as const).map(([k, label, Icon]) => (
              <button key={k} onClick={() => setView(k)}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-[10px] text-xs font-semibold ${view === k ? 'bg-primary-400 text-white' : 'text-gray-500 hover:text-gray-700'}`}>
                <Icon size={14} /> {label}
              </button>
            ))}
          </div>
          {isSuper && (
            <button onClick={() => setDrawer({ mode: 'new' })} data-tour="roles-new"
              className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2.5 bg-primary-400 text-white text-sm font-bold rounded-xl hover:bg-primary-500">
              <Plus size={15} /> New role
            </button>
          )}
        </div>
      </div>

      {!isSuper && (
        <div className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-600 flex items-center gap-2">
          <Lock size={14} className="text-gray-400" /> Only a Super Admin can create or change roles. You can view them and assign them to users.
        </div>
      )}

      {isLoading ? (
        <div className="flex justify-center py-20"><Loader2 size={24} className="animate-spin text-primary-400" /></div>
      ) : view === 'cards' ? (
        <>
          {[{ title: 'System roles', sub: 'Built in. Duplicate one to make your own version.', list: rows.filter((r) => !r.custom), tour: 'builtin' },
            { title: 'Custom roles', sub: 'Created for your organisation.', list: rows.filter((r) => r.custom), tour: 'custom' }].map((sec) => (
            <section key={sec.title} data-tour={`roles-${sec.tour}`}>
              <div className="flex items-baseline gap-2 mb-2.5">
                <h2 className="text-sm font-bold text-gray-900">{sec.title}</h2>
                <p className="text-xs text-gray-400">{sec.sub}</p>
              </div>
              {sec.list.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-gray-200 bg-white py-10 text-center">
                  <Sparkles size={26} className="mx-auto text-[#C3A16A] mb-2" />
                  <p className="text-sm font-semibold text-gray-600">No custom roles yet</p>
                  <p className="text-xs text-gray-400 mt-1">e.g. “Senior Recruiter”, “Payroll Officer”, “Sales Executive”</p>
                  {isSuper && <button onClick={() => setDrawer({ mode: 'new' })} className="mt-3 text-sm font-bold text-primary-400 hover:underline">Create a role →</button>}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                  {sec.list.map((r) => (
                    <RoleCard key={r.key} r={r} isSuper={isSuper}
                      onView={() => setDrawer({ mode: r.custom && isSuper ? 'edit' : 'view', row: r })}
                      onDuplicate={() => setDrawer({ mode: 'new', from: r.perms, row: { ...r, name: `${r.name} (copy)` } })}
                      onDelete={() => { if (confirm(`Delete the role “${r.name}”?`)) del.mutate(r.custom!.id); }} />
                  ))}
                </div>
              )}
            </section>
          ))}
        </>
      ) : (
        <CompareMatrix rows={rows} onOpen={(r) => setDrawer({ mode: r.custom && isSuper ? 'edit' : 'view', row: r })} />
      )}

      {drawer && <RoleDrawer {...drawer} rows={rows} onClose={() => setDrawer(null)} />}
    </div>
  );
}

function RoleCard({ r, isSuper, onView, onDuplicate, onDelete }: {
  r: RoleRow; isSuper: boolean; onView: () => void; onDuplicate: () => void; onDelete: () => void;
}) {
  const n = countPermissions(r.perms);
  const groupsCovered = MODULE_GROUPS.map((g) => ({
    g, on: Object.keys(r.perms).some((m) => MODULE_INFO[m]?.group === g && r.perms[m].length),
  }));
  return (
    <div className="group rounded-2xl border border-gray-200 bg-white p-4 flex flex-col hover:shadow-[0_8px_24px_-12px_rgba(16,38,56,0.25)] transition-shadow">
      <button onClick={onView} className="text-left flex items-start gap-3">
        <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: `${r.color}14`, color: r.color }}><r.icon size={18} /></span>
        <span className="flex-1 min-w-0">
          <span className="flex items-center gap-2">
            <span className="font-bold text-gray-900 truncate">{r.name}</span>
            {r.custom && <span className="text-[10px] font-bold uppercase tracking-wide text-[#8A6D42] bg-[#C3A16A]/15 px-1.5 py-0.5 rounded">Custom</span>}
          </span>
          <span className="block text-xs text-gray-500 mt-0.5 line-clamp-2 min-h-[2rem]">{r.description}</span>
        </span>
      </button>
      <div className="mt-3 flex items-center gap-1" title="Areas covered">
        {groupsCovered.map(({ g, on }) => (
          <span key={g} title={g} className="flex-1 h-1.5 rounded-full" style={{ background: on ? r.color : '#EEF0F2' }} />
        ))}
      </div>
      <div className="mt-2 flex items-center justify-between text-xs">
        <span className="text-gray-500"><b className="text-gray-900 tabular-nums">{n}</b> / {TOTAL} permissions</span>
        <Link href={`/admin/users?role=${encodeURIComponent(r.key)}`} className="inline-flex items-center gap-1 font-semibold text-gray-600 hover:text-primary-400">
          <Users size={12} /> {r.users} {r.users === 1 ? 'user' : 'users'}
        </Link>
      </div>
      <div className="mt-3 pt-3 border-t border-gray-100 flex items-center gap-1">
        <button onClick={onView} className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold text-gray-600 hover:bg-gray-50">
          {r.custom && isSuper ? <><Pencil size={13} /> Edit</> : <><Check size={13} /> View</>}
        </button>
        <Link href={`/admin/users?new=1&template=${encodeURIComponent(r.key)}`}
          className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold text-gray-600 hover:bg-gray-50">
          <UserPlus size={13} /> Add user
        </Link>
        {isSuper && r.key !== 'SUPER_ADMIN' && (
          <button onClick={onDuplicate} title="Duplicate as a custom role" className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-gray-400 hover:bg-gray-50 hover:text-gray-700"><Copy size={14} /></button>
        )}
        {isSuper && r.custom && (
          <button onClick={onDelete} title={r.users ? 'Move its users to another role first' : 'Delete role'}
            className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-gray-400 hover:bg-red-50 hover:text-red-500"><Trash2 size={14} /></button>
        )}
      </div>
    </div>
  );
}

/** Modules × roles grid for comparing access at a glance. */
function CompareMatrix({ rows, onOpen }: { rows: RoleRow[]; onOpen: (r: RoleRow) => void }) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
      {/* Phones: role names don't fit as column headers, so list them once as a legend */}
      <div className="md:hidden flex flex-wrap gap-1.5 px-3 pt-3">
        {rows.map((r) => (
          <button key={r.key} onClick={() => onOpen(r)} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-gray-700 bg-[#F7F5F0]">
            <span className="w-4 h-4 rounded flex items-center justify-center" style={{ background: `${r.color}18`, color: r.color }}><r.icon size={10} /></span>{r.name}
          </button>
        ))}
      </div>
      <div>
        <table className="w-full table-fixed text-sm border-separate border-spacing-0">
          <thead>
            <tr>
              <th className="w-24 sm:w-36 lg:w-44 bg-[#F7F5F0] text-left px-2 sm:px-4 py-3 text-[11px] uppercase tracking-wider text-gray-500 font-semibold border-b border-gray-200">Module</th>
              {rows.map((r) => (
                <th key={r.key} className="bg-[#F7F5F0] px-0.5 sm:px-1 py-3 border-b border-gray-200">
                  <button onClick={() => onOpen(r)} title={r.name} className="flex flex-col items-center gap-1 mx-auto max-w-full hover:opacity-80">
                    <span className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg flex items-center justify-center" style={{ background: `${r.color}18`, color: r.color }}><r.icon size={14} /></span>
                    <span className="hidden md:block text-[11px] xl:text-xs font-bold text-gray-800 max-w-full leading-tight line-clamp-2 break-words">{r.name}</span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {MODULE_GROUPS.map((g) => (
              <Fragment key={g}>
                <tr>
                  <td colSpan={rows.length + 1} className="bg-white px-2 sm:px-4 pt-4 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#8A6D42]">{g}</td>
                </tr>
                {Object.keys(MODULES).filter((m) => MODULE_INFO[m]?.group === g).map((m) => (
                  <tr key={m} className="hover:bg-[#F7F5F0]/50">
                    <td className="bg-white px-2 sm:px-4 py-2 border-b border-gray-100 text-xs sm:text-sm leading-tight font-medium text-gray-800 break-words">{MODULE_INFO[m]?.label}</td>
                    {rows.map((r) => {
                      const have = r.perms[m] || [];
                      const all = MODULES[m];
                      const full = have.length === all.length;
                      const onlyView = have.length === 1 && have[0] === 'view';
                      return (
                        <td key={r.key} className="px-0.5 sm:px-1 py-2 border-b border-gray-100 text-center" title={`${r.name}: ${have.join(', ') || 'No access'}`}>
                          {have.length === 0 ? <span className="text-gray-300">—</span>
                            : full ? <span className="inline-flex items-center gap-1 text-[11px] font-bold px-1 lg:px-2 py-0.5 rounded-md bg-primary-400 text-white"><Check size={10} strokeWidth={3} /><span className="hidden lg:inline">Full</span></span>
                              : onlyView ? <span className="text-[10px] sm:text-[11px] font-semibold px-1 lg:px-2 py-0.5 rounded-md bg-gray-100 text-gray-600"><span className="hidden lg:inline">View</span><span className="lg:hidden">V</span></span>
                                : <span className="text-[10px] sm:text-[11px] font-semibold px-0.5 sm:px-1 lg:px-2 py-0.5 rounded-md bg-[#C3A16A]/15 text-[#6B5330] tabular-nums whitespace-nowrap">{have.length}/{all.length}</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RoleDrawer({ mode, row, from, rows, onClose }: {
  mode: 'view' | 'edit' | 'new'; row?: RoleRow; from?: Permissions; rows: RoleRow[]; onClose: () => void;
}) {
  const qc = useQueryClient();
  const editable = mode !== 'view';
  const [name, setName] = useState(mode === 'new' ? (row?.name ?? '') : row?.name ?? '');
  const [desc, setDesc] = useState(mode === 'new' ? (row?.custom?.description ?? (row ? row.description : '')) : row?.custom?.description ?? '');
  const [color, setColor] = useState(row?.custom?.color ?? (mode === 'new' && row ? row.color : COLORS[0]));
  const [perms, setPerms] = useState<Permissions>(from ?? row?.perms ?? {});
  const [tab, setTab] = useState<'perms' | 'summary'>(editable ? 'perms' : 'summary');

  const save = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), description: desc.trim() || null, color, permissions: normalizePermissions(perms) };
      return mode === 'edit' && row?.custom ? api.put(`/roles/${row.custom.id}`, body) : api.post('/roles', body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['custom-roles'] });
      qc.invalidateQueries({ queryKey: ['users'] });
      toast.success(mode === 'edit' ? 'Role updated. Users with this role get the new permissions on their next request.' : 'Role created');
      onClose();
    },
    onError: (e) => toast.error(apiError(e)),
  });

  return createPortal(
    <div className="fixed inset-0 z-[70] flex justify-end">
      <motion.div className="absolute inset-0 bg-primary-900/40 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} onClick={onClose} />
      <motion.aside initial={{ x: '100%' }} animate={{ x: 0 }} transition={{ type: 'spring', damping: 32, stiffness: 320 }}
        role="dialog" aria-modal="true"
        className="relative w-full sm:max-w-2xl lg:max-w-3xl h-full bg-[#FBFAF7] shadow-2xl flex flex-col pb-[env(safe-area-inset-bottom)]">
        <div className="bg-primary-400 text-white px-5 sm:px-7 pt-5 pb-4 shrink-0">
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-white/10" style={{ color: color === NAVY ? '#E0CEAE' : color }}>
              {row && !row.custom && mode === 'view' ? <row.icon size={18} /> : <Sparkles size={18} />}
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C3A16A]">{mode === 'new' ? 'New role' : mode === 'edit' ? 'Edit role' : row?.custom ? 'Custom role' : 'System role'}</p>
              <h2 className="text-lg sm:text-xl font-bold truncate">{name || 'Untitled role'}</h2>
            </div>
            <button onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-xl hover:bg-white/10 flex items-center justify-center"><X size={18} /></button>
          </div>
          <div className="flex gap-1 mt-4">
            {(editable ? [['perms', 'Permissions'], ['summary', 'Summary']] : [['summary', 'Summary'], ['perms', 'All permissions']]).map(([k, l]) => (
              <button key={k} onClick={() => setTab(k as any)}
                className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${tab === k ? 'bg-white text-primary-400' : 'text-white/70 hover:text-white'}`}>{l}</button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-6 space-y-5">
          {editable && (
            <div className="rounded-2xl border border-gray-200 bg-white p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Role name *</label>
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Senior Recruiter" autoFocus={mode === 'new'}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/15 focus:border-primary-300" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Description</label>
                  <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="What this role is for"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/15 focus:border-primary-300" />
                </div>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {COLORS.map((c) => (
                    <button key={c} type="button" onClick={() => setColor(c)} aria-label={`Colour ${c}`}
                      className="w-6 h-6 rounded-full transition-transform hover:scale-110"
                      style={{ background: c, boxShadow: color === c ? `0 0 0 2px #fff, 0 0 0 4px ${c}` : 'none' }} />
                  ))}
                </div>
                <div data-tour="roles-presets" className="sm:ml-auto flex items-center gap-2">
                  <span className="text-xs text-gray-500 whitespace-nowrap">Copy from</span>
                  <select onChange={(e) => { const r = rows.find((x) => x.key === e.target.value); if (r) setPerms({ ...r.perms }); e.target.value = ''; }}
                    defaultValue="" className="border border-gray-200 rounded-xl px-2.5 py-2 text-sm bg-white">
                    <option value="" disabled>Choose a role…</option>
                    {rows.filter((r) => r.key !== row?.key).map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
                  </select>
                </div>
              </div>
              {mode === 'edit' && (row?.users ?? 0) > 0 && (
                <p className="text-xs text-[#6B5330] bg-[#C3A16A]/10 rounded-lg px-3 py-2">
                  {row!.users} {row!.users === 1 ? 'user has' : 'users have'} this role. Changes apply to them immediately (except users whose permissions were fine-tuned individually).
                </p>
              )}
            </div>
          )}

          <div data-tour="roles-permission-grid">
            {tab === 'perms'
              ? <PermissionEditor value={perms} onChange={editable ? setPerms : undefined} readOnly={!editable} grantedOnly={!editable} />
              : <AccessSummary perms={normalizePermissions(perms)} />}
          </div>
        </div>

        <div className="shrink-0 border-t border-gray-200 bg-white px-5 sm:px-7 py-3.5 flex items-center gap-2">
          <span className="text-xs text-gray-500 tabular-nums">{countPermissions(normalizePermissions(perms))} of {TOTAL} permissions</span>
          {row && !editable && (
            <Link href={`/admin/users?new=1&template=${encodeURIComponent(row.key)}`}
              className="ml-auto px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold text-gray-700 hover:bg-gray-50 flex items-center gap-2"><UserPlus size={15} /> Add user with this role</Link>
          )}
          {editable && (
            <>
              <button onClick={onClose} className="ml-auto px-4 py-2.5 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-100">Cancel</button>
              <button onClick={() => save.mutate()} disabled={!name.trim() || save.isPending} data-tour="roles-save"
                className="px-5 py-2.5 rounded-xl bg-primary-400 text-white text-sm font-bold hover:bg-primary-500 disabled:opacity-50 flex items-center gap-2">
                {save.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={15} />} {mode === 'edit' ? 'Save role' : 'Create role'}
              </button>
            </>
          )}
        </div>
      </motion.aside>
    </div>,
    document.body,
  );
}
