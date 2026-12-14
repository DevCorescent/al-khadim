'use client';
/**
 * Employee 360 → "Portal" button + modal: Employee Self-Service access status,
 * invite / resend invite, and enable / disable.
 * API: GET|POST /api/employees/[id]/portal-access, POST /api/employees/[id]/portal-invite
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { MonitorSmartphone, Send } from 'lucide-react';
import api from '@/lib/api';
import Modal from '@/components/admin/Modal';
import { Skeleton, Spinner } from '@/components/ui/Loaders';
import { btn, errMsg, fmtDateTime } from './EmployeeUi';

const LABEL: Record<string, { text: string; chip: string; dot: string }> = {
  NOT_INVITED: { text: 'Not invited', chip: 'bg-gray-100 text-gray-500', dot: 'bg-gray-300' },
  INVITED: { text: 'Invited', chip: 'bg-amber-50 text-amber-700', dot: 'bg-amber-400' },
  ACTIVE: { text: 'Active', chip: 'bg-primary-50 text-primary-600', dot: 'bg-primary-400' },
  DISABLED: { text: 'Disabled', chip: 'bg-gray-100 text-gray-500', dot: 'bg-gray-400' },
};

export default function EmployeePortalAccess({ employeeId, canEdit }: { employeeId: string; canEdit: boolean }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const { data: s, isLoading } = useQuery({
    queryKey: ['employee-portal', employeeId],
    queryFn: () => api.get(`/employees/${employeeId}/portal-access`).then((r) => r.data),
  });
  const refresh = (data: any) => {
    qc.setQueryData(['employee-portal', employeeId], data);
    qc.invalidateQueries({ queryKey: ['employee-logs', employeeId] });
  };
  const invite = useMutation({
    mutationFn: () => api.post(`/employees/${employeeId}/portal-invite`).then((r) => r.data),
    onSuccess: (d) => {
      refresh(d);
      toast.success(d.message || 'Invitation sent');
      if (d.devCode) toast(`Dev mode (no SMTP): activation code ${d.devCode}`, { duration: 15000 });
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const toggle = useMutation({
    mutationFn: (isActive: boolean) => api.post(`/employees/${employeeId}/portal-access`, { isActive }).then((r) => r.data),
    onSuccess: (d) => { refresh(d); toast.success(d.isActive ? 'Portal access enabled' : 'Portal access disabled'); },
    onError: (e) => toast.error(errMsg(e)),
  });

  if (isLoading) return <Skeleton className="h-9 w-32 rounded-xl" />;
  if (!s) return null;
  const l = LABEL[s.status] || LABEL.NOT_INVITED;

  return (
    <>
      <button data-tour="employee-portal" onClick={() => setOpen(true)} className={btn.ghost} title="Employee portal access">
        <MonitorSmartphone size={14} /> Portal
        <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${l.chip}`}>{l.text}</span>
      </button>
      {open && (
        <Modal isOpen onClose={() => setOpen(false)} title="Employee portal access" size="sm">
          <div className="space-y-4 text-sm">
            <div className="flex items-center gap-2">
              <span className={`h-2 w-2 rounded-full ${l.dot}`} />
              <span className="font-semibold text-gray-800">{l.text}</span>
              {s.blocked && <span className="ml-auto rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold text-gray-500">Exited — no access</span>}
            </div>
            <dl className="grid grid-cols-[110px_1fr] gap-y-1.5 text-xs">
              <dt className="text-gray-400">Login email</dt><dd className="font-medium text-gray-700">{s.email || <span className="text-red-500">No email on file</span>}</dd>
              <dt className="text-gray-400">Invited</dt><dd className="text-gray-700">{s.invitedAt ? fmtDateTime(s.invitedAt) : '—'}</dd>
              <dt className="text-gray-400">Activated</dt><dd className="text-gray-700">{s.activatedAt ? fmtDateTime(s.activatedAt) : '—'}</dd>
              <dt className="text-gray-400">Last login</dt><dd className="text-gray-700">{s.lastLogin ? fmtDateTime(s.lastLogin) : '—'}</dd>
            </dl>
            <p className="rounded-xl bg-gray-50 px-3 py-2 text-xs text-gray-500">
              The employee gets an email with a 6-digit code (valid 7 days) and a link to <b>/employee/activate</b> to set their password.
              {s.status === 'ACTIVE' && ' Re-sending lets them set a new password.'}
            </p>
            {canEdit ? (
              <div className="flex flex-wrap justify-end gap-2">
                {s.status !== 'NOT_INVITED' && (
                  <button disabled={toggle.isPending} onClick={() => toggle.mutate(!s.isActive)} className={s.isActive ? btn.danger : btn.ghost}>
                    {toggle.isPending && <Spinner size={14} />}{s.isActive ? 'Disable access' : 'Enable access'}
                  </button>
                )}
                <button disabled={invite.isPending || !s.email || s.blocked} onClick={() => invite.mutate()} className={btn.primary}>
                  {invite.isPending ? <Spinner size={14} onDark /> : <Send size={14} />} {invite.isPending ? 'Sending…' : s.status === 'NOT_INVITED' ? 'Invite to portal' : 'Resend invite'}
                </button>
              </div>
            ) : <p className="text-xs text-gray-400">You need edit access to employees to change portal access.</p>}
          </div>
        </Modal>
      )}
    </>
  );
}
