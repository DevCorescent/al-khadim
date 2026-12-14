'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  CheckCircle2, Clock, Eye, EyeOff, KeyRound, Loader2, MoreHorizontal, Pencil, Power, RefreshCw,
  Search, Shield, SlidersHorizontal, Trash2, UserPlus, Users, X, XCircle,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuth, useCan } from '@/lib/auth';
import { countPermissions } from '@/lib/permissionMatrix';
import UserWizard from '@/components/admin/access/UserWizard';
import {
  SYSTEM_ROLES, accessBadge, apiError, effectiveOf, generatePassword, hasOverrides, initials, relativeTime,
  type CustomRole, type StaffUser,
} from '@/components/admin/access/access';

type Status = 'all' | 'active' | 'inactive';

export default function UsersPage() {
  const me = useAuth((s) => s.user);
  const qc = useQueryClient();
  const can = useCan();
  const canCreate = can('users', 'create');
  const canEdit = can('users', 'edit');
  const isSuper = me?.role === 'SUPER_ADMIN';
  const canManage = (u: StaffUser) => canEdit && (u.role !== 'SUPER_ADMIN' || isSuper);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [status, setStatus] = useState<Status>('all');
  const [wizard, setWizard] = useState<{ editing: StaffUser | null; template?: string } | null>(null);
  const [resetUser, setResetUser] = useState<StaffUser | null>(null);

  // Deep links: /admin/users?new=1 and ?role=custom:<name>
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('new') === '1' && canCreate) {
      setWizard({ editing: null, template: sp.get('template') || undefined });
      window.history.replaceState(null, '', window.location.pathname);
    } else if (sp.get('role')) {
      setRoleFilter(sp.get('role')!);
    }
  }, [canCreate]);

  const { data: users = [], isLoading, isFetching, refetch } = useQuery<StaffUser[]>({
    queryKey: ['users'],
    queryFn: () => api.get('/users').then((r) => r.data),
  });
  const { data: customRoles = [] } = useQuery<CustomRole[]>({
    queryKey: ['custom-roles'],
    queryFn: () => api.get('/roles').then((r) => r.data),
  });

  const toggleActive = useMutation({
    mutationFn: (id: string) => api.patch(`/users/${id}/toggle-active`).then((r) => r.data),
    onSuccess: (u: StaffUser) => { qc.invalidateQueries({ queryKey: ['users'] }); toast.success(u.isActive ? `${u.name} enabled` : `${u.name} disabled`); },
    onError: (e) => toast.error(apiError(e)),
  });
  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/users/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['users'] }); qc.invalidateQueries({ queryKey: ['custom-roles'] }); toast.success('User deleted'); },
    onError: (e) => toast.error(apiError(e, 'Could not delete the user')),
  });

  const roleKey = (u: StaffUser) => (u.customRole ? `custom:${u.customRole}` : u.role);
  const roleCounts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const u of users) c[roleKey(u)] = (c[roleKey(u)] || 0) + 1;
    return c;
  }, [users]);

  const filtered = useMemo(() => {
    const t = search.trim().toLowerCase();
    return users.filter((u) => {
      if (status === 'active' && !u.isActive) return false;
      if (status === 'inactive' && u.isActive) return false;
      if (roleFilter !== 'all' && roleKey(u) !== roleFilter) return false;
      if (!t) return true;
      return [u.name, u.email, u.department, u.phone, u.customRole, SYSTEM_ROLES.find((r) => r.role === u.role)?.label]
        .some((v) => v && v.toLowerCase().includes(t));
    });
  }, [users, search, status, roleFilter]);

  const departments = useMemo(() => Array.from(new Set(users.map((u) => u.department).filter(Boolean) as string[])).sort(), [users]);
  const stats = {
    total: users.length,
    active: users.filter((u) => u.isActive).length,
    inactive: users.filter((u) => !u.isActive).length,
    tuned: users.filter(hasOverrides).length,
    never: users.filter((u) => !u.lastLogin).length,
  };

  const chips: { key: string; label: string; count: number; color?: string }[] = [
    { key: 'all', label: 'All', count: users.length },
    ...SYSTEM_ROLES.map((r) => ({ key: r.role, label: r.label, count: roleCounts[r.role] || 0 })),
    ...customRoles.map((r) => ({ key: `custom:${r.name}`, label: r.name, count: roleCounts[`custom:${r.name}`] || 0, color: r.color })),
  ].filter((c) => c.key === 'all' || c.count > 0 || c.key === roleFilter);

  return (
    <div className="space-y-5 pb-10">
      {/* Title */}
      <div className="flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8A6D42]">Team</p>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Users & access</h1>
          <p className="text-sm text-gray-500">Create logins and decide exactly what each person can see and do.</p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/admin/users/roles" data-tour="users-manage-roles"
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2.5 border border-gray-200 bg-white text-gray-700 text-sm font-semibold rounded-xl hover:bg-gray-50">
            <Shield size={15} /> Roles & permissions
          </Link>
          {canCreate && (
            <button onClick={() => setWizard({ editing: null })} data-tour="users-new"
              className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2.5 bg-primary-400 text-white text-sm font-bold rounded-xl hover:bg-primary-500 shadow-sm">
              <UserPlus size={15} /> New user
            </button>
          )}
        </div>
      </div>

      {/* Stats */}
      <div data-tour="users-stats" className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: 'Total users', value: stats.total, icon: Users, onClick: () => { setStatus('all'); setRoleFilter('all'); } },
          { label: 'Active', value: stats.active, icon: CheckCircle2, onClick: () => setStatus('active') },
          { label: 'Disabled', value: stats.inactive, icon: XCircle, onClick: () => setStatus('inactive') },
          { label: 'Fine-tuned access', value: stats.tuned, icon: SlidersHorizontal },
          { label: 'Never signed in', value: stats.never, icon: Clock },
        ].map(({ label, value, icon: Icon, onClick }, i) => (
          <button key={label} type="button" onClick={onClick} disabled={!onClick}
            className={`text-left rounded-2xl border p-4 flex items-center gap-3 transition-colors ${i === 0 ? 'bg-primary-400 border-primary-400 text-white' : 'bg-white border-gray-200 hover:border-gray-300'} ${i === 4 ? 'col-span-2 lg:col-span-1' : ''} disabled:cursor-default`}>
            <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${i === 0 ? 'bg-white/10 text-[#C3A16A]' : 'bg-[#F7F5F0] text-primary-400'}`}><Icon size={18} /></span>
            <span>
              <span className={`block text-2xl font-bold tabular-nums ${i === 0 ? 'text-white' : 'text-gray-900'}`}>{value}</span>
              <span className={`block text-xs font-medium ${i === 0 ? 'text-white/70' : 'text-gray-500'}`}>{label}</span>
            </span>
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="rounded-2xl border border-gray-200 bg-white p-3 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email, department or role…" data-tour="users-search"
              className="w-full pl-9 pr-8 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/15 focus:border-primary-300" />
            {search && <button onClick={() => setSearch('')} aria-label="Clear search" className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400"><X size={14} /></button>}
          </div>
          <div className="flex gap-2">
            <div className="flex rounded-xl border border-gray-200 p-0.5 bg-gray-50 flex-1 sm:flex-none">
              {(['all', 'active', 'inactive'] as Status[]).map((s) => (
                <button key={s} onClick={() => setStatus(s)}
                  className={`flex-1 sm:flex-none px-3 py-2 rounded-[10px] text-xs font-semibold capitalize transition-colors ${status === s ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
                  {s === 'inactive' ? 'Disabled' : s}
                </button>
              ))}
            </div>
            <button onClick={() => refetch()} aria-label="Refresh" className="px-3 rounded-xl border border-gray-200 text-gray-500 hover:bg-gray-50">
              <RefreshCw size={15} className={isFetching ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>
        <div data-tour="users-role-filter" className="flex gap-1.5 overflow-x-auto scrollbar-hide -mx-1 px-1">
          {chips.map((c) => (
            <button key={c.key} onClick={() => setRoleFilter(c.key)}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                roleFilter === c.key ? 'bg-primary-400 text-white border-primary-400' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'
              }`}>
              {c.color && <span className="w-2 h-2 rounded-full" style={{ background: c.color }} />}
              {c.label}
              <span className={`tabular-nums ${roleFilter === c.key ? 'text-white/70' : 'text-gray-400'}`}>{c.count}</span>
            </button>
          ))}
        </div>
      </div>

      {/* List */}
      <div data-tour="users-list">
        {isLoading ? (
          <div className="flex justify-center py-20"><Loader2 size={24} className="animate-spin text-primary-400" /></div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-gray-200 bg-white py-16 text-center">
            <Users size={30} className="text-gray-300 mx-auto mb-3" />
            <p className="font-semibold text-gray-600">{users.length ? 'No users match these filters' : 'No users yet'}</p>
            {canCreate && !users.length && <button onClick={() => setWizard({ editing: null })} className="mt-3 text-sm font-bold text-primary-400 hover:underline">Create the first user →</button>}
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden md:block rounded-2xl border border-gray-200 bg-white overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wider text-gray-400 bg-[#F7F5F0]/60 border-b border-gray-100">
                    <th className="px-4 py-3 font-semibold">User</th>
                    <th className="px-4 py-3 font-semibold">Role & access</th>
                    <th className="px-4 py-3 font-semibold hidden lg:table-cell">Department</th>
                    <th className="px-4 py-3 font-semibold">Last sign-in</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 w-12" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filtered.map((u) => (
                    <tr key={u.id} className={`group hover:bg-[#F7F5F0]/50 ${u.isActive ? '' : 'opacity-60'} ${canManage(u) ? 'cursor-pointer' : ''}`}
                      onClick={() => canManage(u) && setWizard({ editing: u })}>
                      <td className="w-full max-w-0 px-4 py-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar name={u.name} />
                          <div className="min-w-0">
                            <p className="font-semibold text-gray-900 flex items-center gap-1.5 min-w-0" title={u.name}><span className="truncate">{u.name}</span>{u.id === me?.id && <span className="shrink-0 text-[10px] font-bold text-[#8A6D42] bg-[#C3A16A]/15 px-1.5 rounded">You</span>}</p>
                            <p className="text-xs text-gray-500 truncate" title={u.email}>{u.email}{u.department ? <span className="lg:hidden text-gray-400"> · {u.department}</span> : null}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3"><AccessCell u={u} roles={customRoles} /></td>
                      <td className="px-4 py-3 text-gray-600 hidden lg:table-cell max-w-[180px]"><div className="truncate" title={u.department || ''}>{u.department || <span className="text-gray-300">—</span>}</div></td>
                      <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{relativeTime(u.lastLogin)}</td>
                      <td className="px-4 py-3 whitespace-nowrap"><StatusPill active={u.isActive} /></td>
                      <td className="px-2 py-3" onClick={(e) => e.stopPropagation()}>
                        <RowMenu u={u} me={me?.id} canManage={canManage(u)} canDelete={isSuper}
                          onEdit={() => setWizard({ editing: u })} onReset={() => setResetUser(u)}
                          onToggle={() => toggleActive.mutate(u.id)}
                          onDelete={() => { if (confirm(`Delete ${u.name}? This cannot be undone. Consider disabling the account instead.`)) del.mutate(u.id); }} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="md:hidden space-y-2.5">
              {filtered.map((u) => (
                <div key={u.id} className={`rounded-2xl border border-gray-200 bg-white p-4 ${u.isActive ? '' : 'opacity-60'}`}>
                  <div className="flex items-start gap-3">
                    <Avatar name={u.name} />
                    <div className="flex-1 min-w-0" onClick={() => canManage(u) && setWizard({ editing: u })}>
                      <p className="font-semibold text-gray-900 truncate">{u.name}</p>
                      <p className="text-xs text-gray-500 truncate">{u.email}</p>
                    </div>
                    <RowMenu u={u} me={me?.id} canManage={canManage(u)} canDelete={isSuper}
                      onEdit={() => setWizard({ editing: u })} onReset={() => setResetUser(u)}
                      onToggle={() => toggleActive.mutate(u.id)}
                      onDelete={() => { if (confirm(`Delete ${u.name}? This cannot be undone.`)) del.mutate(u.id); }} />
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <AccessCell u={u} roles={customRoles} />
                    <StatusPill active={u.isActive} />
                  </div>
                  <div className="mt-2 flex items-center gap-3 text-xs text-gray-500">
                    {u.department && <span className="truncate">{u.department}</span>}
                    <span className="ml-auto whitespace-nowrap flex items-center gap-1"><Clock size={11} /> {relativeTime(u.lastLogin)}</span>
                  </div>
                </div>
              ))}
            </div>
            <p className="text-xs text-gray-400 mt-3">{filtered.length} of {users.length} users</p>
          </>
        )}
      </div>

      {wizard && (
        <UserWizard editing={wizard.editing} initialTemplate={wizard.template} customRoles={customRoles} departments={departments}
          onClose={() => setWizard(null)} />
      )}
      {resetUser && <ResetPasswordModal user={resetUser} onClose={() => setResetUser(null)} />}
    </div>
  );
}

function Avatar({ name }: { name: string }) {
  return (
    <span className="w-9 h-9 rounded-full bg-primary-400 text-[#E0CEAE] text-xs font-bold flex items-center justify-center shrink-0 ring-2 ring-white">
      {initials(name)}
    </span>
  );
}

function StatusPill({ active }: { active: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2 py-0.5 rounded-full ${active ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-emerald-500' : 'bg-gray-400'}`} /> {active ? 'Active' : 'Disabled'}
    </span>
  );
}

function AccessCell({ u, roles }: { u: StaffUser; roles: CustomRole[] }) {
  const b = accessBadge(u, roles);
  const n = countPermissions(effectiveOf(u, roles));
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2 py-1 rounded-lg" style={{ background: `${b.color}14`, color: b.color === '#C3A16A' ? '#8A6D42' : b.color }}>
        <b.icon size={12} /> {b.label}
      </span>
      {hasOverrides(u) && (
        <span title="Permissions fine-tuned for this user" className="inline-flex items-center gap-1 text-[11px] font-semibold px-1.5 py-0.5 rounded-md bg-[#C3A16A]/15 text-[#8A6D42]">
          <SlidersHorizontal size={10} /> Fine-tuned
        </span>
      )}
      <span className="text-[11px] text-gray-400 tabular-nums">{n} perms</span>
    </div>
  );
}

function RowMenu({ u, me, canManage, canDelete, onEdit, onReset, onToggle, onDelete }: {
  u: StaffUser; me?: string; canManage: boolean; canDelete: boolean;
  onEdit: () => void; onReset: () => void; onToggle: () => void; onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => { window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close); };
  }, [open]);
  const self = u.id === me;
  const items = [
    canManage && { label: 'Edit details & access', icon: Pencil, onClick: onEdit },
    canManage && { label: 'Reset password', icon: KeyRound, onClick: onReset },
    canManage && !self && { label: u.isActive ? 'Disable account' : 'Enable account', icon: Power, onClick: onToggle },
    canDelete && !self && { label: 'Delete user', icon: Trash2, onClick: onDelete, danger: true },
  ].filter(Boolean) as { label: string; icon: any; onClick: () => void; danger?: boolean }[];
  if (!items.length) return null;
  return (
    <>
      <button ref={btn} aria-label={`Actions for ${u.name}`} onClick={(e) => {
        e.stopPropagation();
        const r = btn.current!.getBoundingClientRect();
        setPos({ top: Math.min(r.bottom + 6, window.innerHeight - 200), left: Math.max(8, r.right - 220) });
        setOpen((v) => !v);
      }}
        className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:bg-gray-100 hover:text-gray-700">
        <MoreHorizontal size={17} />
      </button>
      {open && createPortal(
        <>
          <div className="fixed inset-0 z-[60]" onClick={() => setOpen(false)} />
          <div className="fixed z-[61] w-[220px] rounded-xl border border-gray-200 bg-white shadow-xl py-1.5" style={pos}>
            {items.map((it) => (
              <button key={it.label} onClick={() => { setOpen(false); it.onClick(); }}
                className={`w-full flex items-center gap-2.5 px-3.5 py-2 text-sm text-left ${it.danger ? 'text-red-600 hover:bg-red-50' : 'text-gray-700 hover:bg-gray-50'}`}>
                <it.icon size={15} /> {it.label}
              </button>
            ))}
          </div>
        </>,
        document.body,
      )}
    </>
  );
}

function ResetPasswordModal({ user, onClose }: { user: StaffUser; onClose: () => void }) {
  const [pw, setPw] = useState(() => generatePassword());
  const [show, setShow] = useState(true);
  const reset = useMutation({
    mutationFn: () => api.post(`/users/${user.id}/reset-password`, { newPassword: pw }),
    onSuccess: () => {
      navigator.clipboard?.writeText(pw).catch(() => {});
      toast.success('Password reset and copied. Their other sessions were signed out.');
      onClose();
    },
    onError: (e) => toast.error(apiError(e)),
  });
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center sm:p-4">
      <div className="absolute inset-0 bg-primary-900/40 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-3 mb-4">
          <span className="w-10 h-10 rounded-xl bg-[#F7F5F0] text-primary-400 flex items-center justify-center"><KeyRound size={18} /></span>
          <div className="min-w-0">
            <p className="font-bold text-gray-900">Reset password</p>
            <p className="text-xs text-gray-500 truncate">{user.name} · {user.email}</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="ml-auto w-8 h-8 rounded-lg hover:bg-gray-100 flex items-center justify-center text-gray-400"><X size={16} /></button>
        </div>
        <label className="block text-xs font-semibold text-gray-600 mb-1.5">New password</label>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <input value={pw} onChange={(e) => setPw(e.target.value)} type={show ? 'text' : 'password'}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 pr-10 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary-400/15" />
            <button type="button" onClick={() => setShow((v) => !v)} aria-label="Toggle visibility" className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400">{show ? <EyeOff size={15} /> : <Eye size={15} />}</button>
          </div>
          <button type="button" onClick={() => setPw(generatePassword())} title="Generate" className="px-3 rounded-xl border border-gray-200 text-gray-600 hover:bg-gray-50"><RefreshCw size={15} /></button>
        </div>
        <p className="text-xs text-gray-400 mt-1.5">At least 8 characters. It is copied to your clipboard when you confirm.</p>
        <div className="flex gap-2 mt-5">
          <button onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold text-gray-600 hover:bg-gray-50">Cancel</button>
          <button onClick={() => reset.mutate()} disabled={pw.length < 8 || reset.isPending}
            className="flex-1 py-2.5 rounded-xl bg-primary-400 text-white text-sm font-bold hover:bg-primary-500 disabled:opacity-50 flex items-center justify-center gap-2">
            {reset.isPending && <Loader2 size={14} className="animate-spin" />} Reset password
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
