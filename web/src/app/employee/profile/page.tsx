'use client';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { KeyRound, Pencil } from 'lucide-react';
import { apiError, employeeApi, useEmployeeAuth } from '@/lib/employeeAuth';
import { Skeleton, SkeletonText, Spinner } from '@/components/ui/Loaders';
import { Card, PageHeader, SectionTitle, btnGhost, btnPrimary, fmtDate, humanize, input, label } from '../_components/ui';

const api = () => employeeApi();
const EDITABLE: [string, string, string][] = [
  ['phone', 'Phone', 'tel'], ['personalEmail', 'Personal email', 'email'], ['address', 'Address', 'text'],
  ['emergencyName', 'Emergency contact', 'text'], ['emergencyPhone', 'Emergency phone', 'tel'],
];

function Row({ k, v }: { k: string; v?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5 text-sm">
      <span className="text-[#102638]/50">{k}</span>
      <span className="text-right font-semibold text-[#102638]">{v || '—'}</span>
    </div>
  );
}

function ChangePassword() {
  const [f, setF] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [open, setOpen] = useState(false);
  const save = useMutation({
    mutationFn: () => api().post('/api/employee-portal/auth/change-password', { currentPassword: f.currentPassword, newPassword: f.newPassword }).then((r) => r.data),
    onSuccess: (d) => {
      useEmployeeAuth.getState().setTokens(d.accessToken, d.refreshToken);
      toast.success('Password changed');
      setF({ currentPassword: '', newPassword: '', confirm: '' });
      setOpen(false);
    },
    onError: (e) => toast.error(apiError(e)),
  });
  if (!open) return <button onClick={() => setOpen(true)} className={`${btnGhost} w-full`}><KeyRound size={15} /> Change password</button>;
  return (
    <Card>
      <SectionTitle>Change password</SectionTitle>
      <form onSubmit={(e) => {
        e.preventDefault();
        if (f.newPassword.length < 8) return toast.error('New password must be at least 8 characters');
        if (f.newPassword !== f.confirm) return toast.error('Passwords do not match');
        save.mutate();
      }} className="space-y-3">
        <div><label className={label}>Current password</label><input type="password" autoComplete="current-password" required value={f.currentPassword} onChange={(e) => setF({ ...f, currentPassword: e.target.value })} className={input} /></div>
        <div><label className={label}>New password</label><input type="password" autoComplete="new-password" required minLength={8} value={f.newPassword} onChange={(e) => setF({ ...f, newPassword: e.target.value })} className={input} /></div>
        <div><label className={label}>Confirm new password</label><input type="password" autoComplete="new-password" required value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} className={input} /></div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setOpen(false)} className={`${btnGhost} flex-1`}>Cancel</button>
          <button disabled={save.isPending} className={`${btnPrimary} flex-1`}>{save.isPending ? <><Spinner size={15} onDark /> Saving…</> : 'Update'}</button>
        </div>
      </form>
    </Card>
  );
}

export default function ProfilePage() {
  const qc = useQueryClient();
  const { data: me, isLoading } = useQuery({ queryKey: ['ess-me'], queryFn: () => api().get('/api/employee-portal/me').then((r) => r.data) });
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState<Record<string, string>>({});
  useEffect(() => {
    if (me) setF(Object.fromEntries(EDITABLE.map(([k]) => [k, me[k] || ''])));
  }, [me]);
  const save = useMutation({
    mutationFn: () => api().patch('/api/employee-portal/me', f).then((r) => r.data),
    onSuccess: (d) => { toast.success(d.changes ? 'Profile updated' : 'No changes'); qc.invalidateQueries({ queryKey: ['ess-me'] }); setEdit(false); },
    onError: (e) => toast.error(apiError(e)),
  });

  if (isLoading || !me) return (
    <div role="status" aria-label="Loading profile" className="space-y-5">
      <Skeleton className="h-7 w-36" />
      <Card className="flex items-center gap-4">
        <Skeleton className="h-16 w-16 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1 space-y-2"><Skeleton className="h-4 w-40 max-w-[70%]" /><Skeleton className="h-3 w-52 max-w-[85%]" /><Skeleton className="h-2.5 w-16" /></div>
      </Card>
      <Card><Skeleton className="mb-4 h-3 w-32" /><SkeletonText lines={5} /></Card>
      <Card><Skeleton className="mb-4 h-3 w-28" /><SkeletonText lines={6} /></Card>
    </div>
  );
  return (
    <div className="space-y-5">
      <PageHeader title="My profile" />
      <Card className="flex items-center gap-4">
        <div className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-[#102638] text-xl font-bold text-[#C3A16A]">{me.firstName[0]}{me.lastName[0]}</div>
        <div className="min-w-0">
          <p className="text-lg font-bold text-[#102638]">{me.firstName} {me.lastName}</p>
          <p className="text-sm text-[#102638]/60">{me.designation}{me.department ? ` · ${me.department}` : ''}</p>
          <p className="font-mono text-xs text-[#102638]/45">{me.employeeId}</p>
        </div>
      </Card>

      <Card>
        <SectionTitle action={!edit && <button onClick={() => setEdit(true)} className="flex items-center gap-1 text-xs font-semibold text-[#102638]"><Pencil size={12} /> Edit</button>}>Contact details</SectionTitle>
        {edit ? (
          <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="space-y-3">
            {EDITABLE.map(([k, l, type]) => (
              <div key={k}><label className={label}>{l}</label><input type={type} value={f[k] || ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} className={input} /></div>
            ))}
            <div className="flex gap-2">
              <button type="button" onClick={() => setEdit(false)} className={`${btnGhost} flex-1`}>Cancel</button>
              <button disabled={save.isPending} className={`${btnPrimary} flex-1`}>{save.isPending ? <><Spinner size={15} onDark /> Saving…</> : 'Save'}</button>
            </div>
            <p className="text-center text-[11px] text-[#102638]/45">For other changes (name, bank, visa details) please contact HR.</p>
          </form>
        ) : (
          <div className="divide-y divide-[#102638]/[0.06]">
            <Row k="Work email" v={me.email} />
            {EDITABLE.map(([k, l]) => <Row key={k} k={l} v={me[k]} />)}
          </div>
        )}
      </Card>

      <Card>
        <SectionTitle>Employment</SectionTitle>
        <div className="divide-y divide-[#102638]/[0.06]">
          <Row k="Joined" v={fmtDate(me.joiningDate)} />
          <Row k="Type" v={humanize(me.employmentType)} />
          {me.contractType && <Row k="Contract" v={`${humanize(me.contractType)}${me.contractEnd ? ` · until ${fmtDate(me.contractEnd)}` : ''}`} />}
          {me.probationEnd && <Row k="Probation ends" v={fmtDate(me.probationEnd)} />}
          <Row k="Manager" v={me.manager?.name} />
          <Row k="Shift" v={me.shift ? `${me.shift.name} (${me.shift.startTime}–${me.shift.endTime})` : null} />
          <Row k="Assignment" v={me.assignment ? `${me.assignment.clientName}${me.assignment.siteLocation ? ` · ${me.assignment.siteLocation}` : ''}` : null} />
          {me.assignment?.supervisorName && <Row k="Site supervisor" v={me.assignment.supervisorName} />}
          <Row k="Work location" v={me.workLocation} />
          {me.ibanLast4 && <Row k="Salary account" v={`${me.bankName || 'Bank'} ···· ${me.ibanLast4}`} />}
        </div>
      </Card>

      <ChangePassword />
      {me.account?.lastLogin && <p className="text-center text-[11px] text-[#102638]/40">Last sign-in {fmtDate(me.account.lastLogin, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>}
    </div>
  );
}
