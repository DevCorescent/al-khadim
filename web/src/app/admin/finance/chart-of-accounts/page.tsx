'use client';
import { Suspense, useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { LoadingOverlay, Spinner, TableSkeleton } from '@/components/ui/Loaders';
import { useRouter, useSearchParams } from 'next/navigation';
import api from '@/lib/api';
import Modal from '@/components/admin/Modal';
import toast from 'react-hot-toast';
import { Plus, Pencil, Trash2, Search, Lock, Landmark } from 'lucide-react';
import {
  PageHeader, AsOfBar, Card, Loading, Empty, ErrorBox, ReportExport, money, todayIso,
  th, td, num, AccountLink, TYPE_LABELS, TYPE_ORDER,
} from '../_components/ui';

type Account = {
  id: string; code: string; name: string; type: string; subtype?: string | null; parentId?: string | null;
  systemKey?: string | null; expenseCategory?: string | null; bankAccountId?: string | null; isActive: boolean;
  description?: string | null; debit: number; credit: number; balance: number; totalBalance: number; lineCount: number;
};

const isSystem = (a: Account) => !!(a.systemKey || a.expenseCategory || a.bankAccountId);
const errMsg = (e: any, fallback: string) => e?.response?.data?.error || fallback;

const EXPORT_COLUMNS = [
  { key: 'code', label: 'Code' },
  { key: 'name', label: 'Name' },
  { key: 'type', label: 'Type', exportValue: (r: Account) => TYPE_LABELS[r.type] || r.type },
  { key: 'subtype', label: 'Subtype' },
  { key: 'parent', label: 'Parent code', exportValue: (r: any) => r._parentCode || '' },
  { key: 'debit', label: 'Debit' },
  { key: 'credit', label: 'Credit' },
  { key: 'balance', label: 'Balance' },
  { key: 'totalBalance', label: 'Balance incl. sub-accounts' },
  { key: 'isActive', label: 'Active', exportValue: (r: Account) => (r.isActive ? 'Yes' : 'No') },
  { key: 'system', label: 'System', exportValue: (r: Account) => (isSystem(r) ? 'Yes' : 'No') },
];

export default function Page() {
  return <Suspense fallback={<Loading />}><ChartOfAccounts /></Suspense>;
}

function ChartOfAccounts() {
  const router = useRouter();
  const sp = useSearchParams();
  const qc = useQueryClient();
  const asOf = sp.get('asOf') || todayIso();
  const [showInactive, setShowInactive] = useState(false);
  const [hideZero, setHideZero] = useState(false);
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);

  const setAsOf = (v: string) => {
    const p = new URLSearchParams(sp.toString());
    if (v) p.set('asOf', v); else p.delete('asOf');
    router.replace(`?${p}`);
  };

  const { data, isLoading, error, isPlaceholderData } = useQuery<Account[]>({
    queryKey: ['ledger-accounts', asOf],
    placeholderData: keepPreviousData,
    queryFn: () => api.get('/accounting/accounts', { params: { asOf } }).then((r) => r.data),
  });
  const accounts = data || [];
  const byId = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/accounting/accounts/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['ledger-accounts'] }); toast.success('Account deleted'); },
    onError: (e: any) => toast.error(errMsg(e, 'Failed to delete account')),
  });

  // Build a depth-first ordered list per type, applying filters (a parent stays visible if any child matches).
  const sections = useMemo(() => {
    const q = search.trim().toLowerCase();
    const children = new Map<string, Account[]>();
    const roots: Account[] = [];
    for (const a of accounts) {
      const p = a.parentId ? byId.get(a.parentId) : null;
      if (p && p.type === a.type) {
        if (!children.has(p.id)) children.set(p.id, []);
        children.get(p.id)!.push(a);
      } else roots.push(a);
    }
    const sortFn = (x: Account, y: Account) => x.code.localeCompare(y.code, undefined, { numeric: true });
    const selfMatch = (a: Account) => {
      if (!showInactive && !a.isActive) return false;
      if (hideZero && Math.abs(a.totalBalance) < 0.005 && Math.abs(a.balance) < 0.005) return false;
      if (q && !(`${a.code} ${a.name} ${a.subtype || ''}`.toLowerCase().includes(q))) return false;
      return true;
    };
    const walk = (list: Account[], depth: number, out: { a: Account; depth: number; hasChildren: boolean }[]) => {
      for (const a of [...list].sort(sortFn)) {
        const kids = children.get(a.id) || [];
        const sub: typeof out = [];
        walk(kids, depth + 1, sub);
        if (selfMatch(a) || sub.length) {
          out.push({ a, depth, hasChildren: kids.length > 0 });
          out.push(...sub);
        }
      }
    };
    return TYPE_ORDER.map((type) => {
      const rows: { a: Account; depth: number; hasChildren: boolean }[] = [];
      walk(roots.filter((r) => r.type === type), 0, rows);
      const total = roots.filter((r) => r.type === type && (showInactive || r.isActive)).reduce((s, r) => s + (r.totalBalance || 0), 0);
      return { type, rows, total };
    });
  }, [accounts, byId, search, showInactive, hideZero]);

  const exportRows = useMemo(
    () => accounts.map((a) => ({ ...a, _parentCode: a.parentId ? byId.get(a.parentId)?.code : '' })),
    [accounts, byId],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="Chart of accounts"
        subtitle="The ledger accounts every transaction is posted to. Balances in AED."
        actions={<>
          <ReportExport columns={EXPORT_COLUMNS} rows={exportRows} filename="Chart of accounts" title={`Chart of accounts — as of ${asOf}`} />
          <button data-tour="coa-new" onClick={() => setCreateOpen(true)} className="btn-primary text-sm py-2 px-4"><Plus size={14} /> New account</button>
        </>}
      />

      <AsOfBar value={asOf} onChange={setAsOf}>
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-300" />
          <input data-tour="coa-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search code or name…"
            className="text-sm border border-gray-200 rounded-xl pl-8 pr-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-primary-400/30 w-56" />
        </div>
        <label className="flex items-center gap-2 text-xs font-semibold text-gray-500 px-2 py-2 cursor-pointer">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Show inactive
        </label>
        <label className="flex items-center gap-2 text-xs font-semibold text-gray-500 px-2 py-2 cursor-pointer">
          <input type="checkbox" checked={hideZero} onChange={(e) => setHideZero(e.target.checked)} /> Hide zero balances
        </label>
      </AsOfBar>

      {isLoading ? <TableSkeleton rows={8} cols={4} /> : error ? <ErrorBox error={error} /> : !accounts.length ? <Empty>No accounts yet.</Empty> : (
        <LoadingOverlay show={isPlaceholderData}>
        <div data-tour="coa-sections" className="space-y-4">
          {sections.map((s) => (
            <Card key={s.type} title={TYPE_LABELS[s.type] || s.type}
              actions={<span className="text-sm font-bold text-gray-900 tabular-nums">AED {money(s.total)}</span>}>
              {!s.rows.length ? <Empty>No accounts match.</Empty> : (
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="text-left border-b border-gray-50">
                        <th className={th}>Account</th>
                        <th className={th}>Details</th>
                        <th className={`${th} text-right`}>Balance</th>
                        <th className={`${th} text-right`}>Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {s.rows.map(({ a, depth, hasChildren }) => {
                        const bal = hasChildren ? a.totalBalance : a.balance;
                        return (
                          <tr key={a.id} className={`hover:bg-gray-50/60 ${!a.isActive ? 'opacity-60' : ''}`}>
                            <td className={td}>
                              <div style={{ paddingLeft: depth * 20 }} className={`flex items-center gap-1.5 ${hasChildren ? 'font-semibold text-gray-900' : 'text-gray-700'}`}>
                                {depth > 0 && <span className="text-gray-200">└</span>}
                                <AccountLink id={a.id} code={a.code} name={a.name} />
                              </div>
                            </td>
                            <td className={td}>
                              <div className="flex flex-wrap items-center gap-1">
                                {a.subtype && <span className="badge bg-gray-50 text-gray-500">{a.subtype}</span>}
                                {(a.systemKey || a.expenseCategory) && <span className="badge bg-amber-50 text-amber-700"><Lock size={10} className="inline mr-0.5" />System</span>}
                                {a.bankAccountId && <span className="badge bg-primary-400/10 text-primary-400"><Landmark size={10} className="inline mr-0.5" />Bank</span>}
                                {!a.isActive && <span className="badge bg-gray-100 text-gray-500">Inactive</span>}
                              </div>
                            </td>
                            <td className={`${td} ${num} ${bal < -0.004 ? 'text-red-500' : 'text-gray-900'} ${hasChildren ? 'font-bold' : ''}`}>
                              {money(bal)}
                              {hasChildren && Math.abs(a.balance) > 0.004 && (
                                <div className="text-[10px] text-gray-400 font-normal">own {money(a.balance)}</div>
                              )}
                            </td>
                            <td className={`${td} text-right whitespace-nowrap`}>
                              <button onClick={() => setEditing(a)} title="Edit"
                                className="p-1.5 rounded-lg text-gray-400 hover:text-primary-400 hover:bg-gray-100"><Pencil size={14} /></button>
                              {a.lineCount === 0 && !isSystem(a) && (
                                <button title="Delete" disabled={del.isPending}
                                  onClick={() => { if (confirm(`Delete account ${a.code} ${a.name}?`)) del.mutate(a.id); }}
                                  className="p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 disabled:opacity-50">{del.isPending && del.variables === a.id ? <Spinner size={14} /> : <Trash2 size={14} />}</button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          ))}
        </div>
        </LoadingOverlay>
      )}

      {createOpen && <AccountModal accounts={accounts} onClose={() => setCreateOpen(false)} />}
      {editing && <AccountModal accounts={accounts} account={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function AccountModal({ accounts, account, onClose }: { accounts: Account[]; account?: Account; onClose: () => void }) {
  const qc = useQueryClient();
  const editing = !!account;
  const system = account ? isSystem(account) : false;
  const [form, setForm] = useState({
    code: account?.code || '',
    name: account?.name || '',
    type: account?.type || 'EXPENSE',
    parentId: account?.parentId || '',
    subtype: account?.subtype || '',
    description: account?.description || '',
    isActive: account ? account.isActive : true,
  });
  const set = (k: keyof typeof form, v: any) => setForm((f) => ({ ...f, [k]: v }));

  // Exclude self and descendants from the parent choices.
  const excluded = useMemo(() => {
    const out = new Set<string>();
    if (!account) return out;
    out.add(account.id);
    let grew = true;
    while (grew) {
      grew = false;
      for (const a of accounts) if (a.parentId && out.has(a.parentId) && !out.has(a.id)) { out.add(a.id); grew = true; }
    }
    return out;
  }, [accounts, account]);
  const parents = accounts
    .filter((a) => a.type === form.type && !excluded.has(a.id) && (a.isActive || a.id === form.parentId))
    .sort((x, y) => x.code.localeCompare(y.code, undefined, { numeric: true }));

  const save = useMutation({
    mutationFn: () => {
      if (editing) {
        const body: any = {
          code: form.code.trim(), description: form.description, parentId: form.parentId || null,
          subtype: form.subtype,
        };
        if (!account!.bankAccountId) body.name = form.name.trim();
        if (!system) { body.type = form.type; body.isActive = form.isActive; }
        return api.put(`/accounting/accounts/${account!.id}`, body);
      }
      return api.post('/accounting/accounts', {
        code: form.code.trim(), name: form.name.trim(), type: form.type,
        parentId: form.parentId || undefined, subtype: form.subtype || undefined, description: form.description || undefined,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ledger-accounts'] });
      toast.success(editing ? 'Account updated' : 'Account created');
      onClose();
    },
    onError: (e: any) => toast.error(errMsg(e, 'Failed to save account')),
  });

  const systemReason = account?.bankAccountId
    ? 'This account is linked to a bank / cash account. Rename it from Finance → Bank & cash; its type is fixed and it cannot be deactivated.'
    : account?.expenseCategory
      ? `This account is the ledger account for the "${account.expenseCategory}" expense category; its type is fixed and it cannot be deactivated.`
      : account?.systemKey
        ? 'This is a system account used by automatic postings; its type is fixed and it cannot be deactivated.'
        : null;

  return (
    <Modal isOpen onClose={onClose} title={editing ? `Edit ${account!.code} ${account!.name}` : 'New ledger account'} size="md">
      <form data-tour="coa-form" onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="space-y-4">
        {systemReason && (
          <div className="flex gap-2 rounded-xl bg-amber-50 border border-amber-100 text-amber-800 text-xs px-3 py-2.5">
            <Lock size={14} className="shrink-0 mt-0.5" /> {systemReason}
          </div>
        )}
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="label">Code *</label>
            <input className="input font-mono" required value={form.code} onChange={(e) => set('code', e.target.value)} placeholder="6100" />
          </div>
          <div className="col-span-2">
            <label className="label">Name *</label>
            <input className="input" required value={form.name} disabled={!!account?.bankAccountId}
              onChange={(e) => set('name', e.target.value)} placeholder="e.g. Office supplies" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Type *</label>
            <select className="input" value={form.type} disabled={system || (editing && account!.lineCount > 0)}
              onChange={(e) => setForm((f) => ({ ...f, type: e.target.value, parentId: '' }))}>
              {TYPE_ORDER.map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
            </select>
            {editing && !system && account!.lineCount > 0 && (
              <p className="text-[11px] text-gray-400 mt-1">Has postings — type can&apos;t be changed.</p>
            )}
          </div>
          <div>
            <label className="label">Subtype</label>
            <input className="input" value={form.subtype} disabled={system} onChange={(e) => set('subtype', e.target.value)} placeholder="optional" />
          </div>
        </div>
        <div>
          <label className="label">Parent account</label>
          <select className="input" value={form.parentId} onChange={(e) => set('parentId', e.target.value)}>
            <option value="">— None (top level) —</option>
            {parents.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
          </select>
          <p className="text-[11px] text-gray-400 mt-1">Only {TYPE_LABELS[form.type]?.toLowerCase()} accounts can be parents.</p>
        </div>
        <div>
          <label className="label">Description</label>
          <textarea className="input" rows={2} value={form.description} onChange={(e) => set('description', e.target.value)} />
        </div>
        {editing && (
          <label className={`flex items-center gap-2 text-sm ${system ? 'text-gray-400' : 'text-gray-700'}`}>
            <input type="checkbox" checked={form.isActive} disabled={system} onChange={(e) => set('isActive', e.target.checked)} />
            Active {system && <span className="text-[11px]">(system accounts can&apos;t be deactivated)</span>}
          </label>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="text-sm font-semibold text-gray-500 px-4 py-2 rounded-xl hover:bg-gray-100">Cancel</button>
          <button type="submit" disabled={save.isPending} className="btn-primary text-sm py-2 px-4">
            {save.isPending ? <span className="inline-flex items-center gap-2"><Spinner size={14} onDark /> Saving…</span> : editing ? 'Save changes' : 'Create account'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
