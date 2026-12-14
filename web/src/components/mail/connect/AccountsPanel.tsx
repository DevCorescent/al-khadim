'use client';
import { useEffect, useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { AlertTriangle, ChevronDown, KeyRound, Pause, Play, Plus, RefreshCw, Star, Unplug } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { errorText, mailApi, mailKeys, useMailAccounts } from '@/lib/mail/api';
import type { MailAccount } from '@/lib/mail/types';
import { htmlToText, textToHtml } from '@/lib/mail/format';
import { useMail } from '@/lib/mail/store';
import { useAuth } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import { Skeleton } from '@/components/ui/Loaders';
import { Button, Dialog, Field, cx, inputCls } from '../ui';
import ProviderLogo from './ProviderLogo';
import { ColorSwatches, friendlyError } from './ConnectWizard';

export default function AccountsPanel({ open, onClose, onReauth }: { open: boolean; onClose: () => void; onReauth: (a: MailAccount) => void }) {
  const { data: accounts = [], isLoading } = useMailAccounts();
  const setOverlay = useMail((s) => s.setOverlay);
  const canConnect = hasPermission(useAuth((s) => s.user), 'mailbox', 'connect');
  const [expanded, setExpanded] = useState<string | null>(null);

  return (
    <Dialog open={open} onClose={onClose} width={620} title="Mail accounts" description="Your connected mailboxes are private to you."
      footer={canConnect ? <Button variant="primary" onClick={() => setOverlay('connect')}><Plus size={15} /> Add account</Button> : undefined}>
      {isLoading ? <div className="space-y-2">{[0, 1].map((i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div> : (
        <div className="space-y-2 p-0.5">
          {!accounts.length && <p className="text-[13px] text-slate-500 py-6 text-center">No accounts connected yet.</p>}
          {accounts.map((a) => (
            <AccountRow key={a.id} a={a} open={expanded === a.id} onToggle={() => setExpanded((e) => (e === a.id ? null : a.id))} onReauth={() => onReauth(a)} />
          ))}
        </div>
      )}
    </Dialog>
  );
}

function AccountRow({ a, open, onToggle, onReauth }: { a: MailAccount; open: boolean; onToggle: () => void; onReauth: () => void }) {
  const qc = useQueryClient();
  const navigate = useMail((s) => s.navigate);
  const [name, setName] = useState(a.displayName);
  const [color, setColor] = useState(a.color);
  const [sig, setSig] = useState(htmlToText(a.signatureHtml || ''));
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => { setName(a.displayName); setColor(a.color); setSig(htmlToText(a.signatureHtml || '')); }, [a]);

  const update = async (key: string, body: Record<string, unknown>, msg: string) => {
    setBusy(key);
    try { await mailApi.updateAccount(a.id, body); toast.success(msg); qc.invalidateQueries({ queryKey: mailKeys.accounts }); }
    catch (e) { toast.error(errorText(e)); } finally { setBusy(null); }
  };
  const sync = async () => {
    setBusy('sync');
    try { await mailApi.syncAccount(a.id); toast.success('Sync started'); setTimeout(() => qc.invalidateQueries({ queryKey: mailKeys.all }), 4000); }
    catch (e) { toast.error(errorText(e)); } finally { setBusy(null); }
  };
  const disconnect = async () => {
    setBusy('delete');
    try {
      await mailApi.deleteAccount(a.id);
      toast.success(`${a.email} disconnected`);
      navigate({ view: 'inbox' });
      qc.invalidateQueries({ queryKey: mailKeys.all });
      setConfirm(false);
    } catch (e) { toast.error(errorText(e)); } finally { setBusy(null); }
  };
  const dirty = name !== a.displayName || color !== a.color || sig !== htmlToText(a.signatureHtml || '');

  return (
    <div className={cx('rounded-xl ring-1 transition', open ? 'ring-slate-300 shadow-[0_8px_24px_-16px_rgba(16,38,56,0.4)]' : 'ring-slate-200')}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="w-full flex items-center gap-3 p-3 text-left">
        <span className="relative w-10 h-10 rounded-xl bg-[#F7F5F0] ring-1 ring-slate-200 flex items-center justify-center shrink-0">
          <ProviderLogo providerKey={a.provider} size={22} />
          <span className="absolute -right-0.5 -bottom-0.5 w-3.5 h-3.5 rounded-full ring-2 ring-white" style={{ background: a.color }} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="text-[13.5px] font-semibold text-slate-800 truncate">{a.displayName}</span>
            {a.isDefault && <span className="text-[10px] font-bold uppercase tracking-wide text-[#8A6A3B] bg-[#C3A16A]/15 rounded px-1.5 py-px">Default</span>}
          </span>
          <span className="block text-[12px] text-slate-500 truncate">{a.email}</span>
        </span>
        <StatusPill a={a} />
        <ChevronDown size={16} className={cx('text-slate-400 transition-transform shrink-0', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="px-3 pb-3 pt-1 border-t border-slate-100 space-y-4">
          {a.status === 'error' && (
            <div className="flex gap-2.5 p-3 rounded-lg bg-amber-50 ring-1 ring-amber-200 text-[12.5px] text-amber-900 mt-3">
              <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-px" />
              <div className="flex-1">{friendlyError(a.lastError || 'Sign-in failed')}</div>
              <Button size="sm" variant="secondary" onClick={onReauth}><KeyRound size={13} /> Reconnect</Button>
            </div>
          )}
          <div className="flex flex-wrap gap-2 mt-3">
            <Button size="sm" variant="secondary" loading={busy === 'sync'} onClick={sync}><RefreshCw size={13} /> Sync now</Button>
            {!a.isDefault && <Button size="sm" variant="secondary" loading={busy === 'default'} onClick={() => update('default', { isDefault: true }, 'Default account updated')}><Star size={13} /> Make default</Button>}
            <Button size="sm" variant="secondary" onClick={onReauth}><KeyRound size={13} /> Update password</Button>
            {a.status === 'paused'
              ? <Button size="sm" variant="secondary" loading={busy === 'status'} onClick={() => update('status', { status: 'active' }, 'Sync resumed')}><Play size={13} /> Resume sync</Button>
              : <Button size="sm" variant="secondary" loading={busy === 'status'} onClick={() => update('status', { status: 'paused' }, 'Sync paused')}><Pause size={13} /> Pause sync</Button>}
            <Button size="sm" variant="ghost" className="text-red-600 hover:bg-red-50 sm:ml-auto" onClick={() => setConfirm(true)}><Unplug size={13} /> Disconnect</Button>
          </div>
          <Field label="Display name"><input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></Field>
          <div><span className="block text-[12px] font-semibold text-slate-600 mb-2">Colour</span><ColorSwatches value={color} onChange={setColor} /></div>
          <Field label="Signature"><textarea value={sig} onChange={(e) => setSig(e.target.value)} rows={4} className={inputCls + ' h-auto py-2 resize-none'} /></Field>
          <div className="flex justify-end">
            <Button size="sm" variant="primary" disabled={!dirty} loading={busy === 'save'}
              onClick={() => update('save', { displayName: name.trim() || a.email, color, signatureHtml: sig.trim() ? textToHtml(sig.trim()) : '' }, 'Account saved')}>Save changes</Button>
          </div>
        </div>
      )}
      <ConfirmDialog open={confirm} tone="danger" title={`Disconnect ${a.email}?`} confirmLabel="Disconnect" busy={busy === 'delete'} onCancel={() => setConfirm(false)} onConfirm={disconnect}>
        The account is removed from Mail and its cached messages are deleted here. Nothing is deleted from your mailbox on the server.
      </ConfirmDialog>
    </div>
  );
}

function StatusPill({ a }: { a: MailAccount }) {
  if (a.status === 'error') return <span className="hidden sm:inline-flex items-center gap-1 text-[11.5px] font-semibold text-amber-700"><AlertTriangle size={12} /> Needs attention</span>;
  if (a.status === 'paused') return <span className="hidden sm:inline text-[11.5px] font-semibold text-slate-400">Paused</span>;
  return <span className="hidden sm:inline text-[11.5px] text-slate-400">{a.lastSyncAt ? `Synced ${formatDistanceToNow(new Date(a.lastSyncAt), { addSuffix: true })}` : 'Syncing…'}</span>;
}
