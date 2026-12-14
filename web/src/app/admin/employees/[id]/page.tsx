'use client';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  ArrowLeft, Award, Building2, ChevronRight, Clock, LogOut, Mail, MapPin, MoreHorizontal, Package, Pencil, Phone, RefreshCcw, Star, Upload,
} from 'lucide-react';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import Modal from '@/components/admin/Modal';
import { PageSkeleton, Spinner } from '@/components/ui/Loaders';
import {
  Avatar, ComplianceBadge, EMPLOYEE_STATUSES, StatusPill, TypePill, btn, errMsg, fmtDate, humanize, inputSm, money,
} from '@/components/admin/hr/EmployeeUi';
import EmployeeOverviewTab from '@/components/admin/hr/EmployeeOverviewTab';
import EmployeeAssignmentsTab from '@/components/admin/hr/EmployeeAssignmentsTab';
import EmployeeDocumentsTab, { EmployeeDocumentModal, type UploadTarget } from '@/components/admin/hr/EmployeeDocumentsTab';
import EmployeeTimeTab from '@/components/admin/hr/EmployeeTimeTabs';
import EmployeeAssetsTab, { EmployeeAssetModal } from '@/components/admin/hr/EmployeeAssetsTab';
import EmployeePerformanceTab, { EmployeeCaseModal, EmployeeReviewModal } from '@/components/admin/hr/EmployeePerformanceTab';
import EmployeeActivityTab from '@/components/admin/hr/EmployeeActivityTab';
import EmployeeOffboardModal from '@/components/admin/hr/EmployeeOffboardModal';
import EmployeePortalAccess from '@/components/admin/hr/EmployeePortalAccess';

const TABS = ['Overview', 'Assignments', 'Documents', 'Attendance', 'Timesheets', 'Leave', 'Payroll', 'Assets', 'Performance', 'Activity'] as const;
type Tab = (typeof TABS)[number];

function StatusModal({ employee, open, onClose }: { employee: any; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState(employee.status);
  const [note, setNote] = useState('');
  const save = useMutation({
    mutationFn: () => api.post(`/employees/${employee.id}/status`, { status, note }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['employee', employee.id] });
      qc.invalidateQueries({ queryKey: ['employee-logs', employee.id] });
      toast.success('Status updated'); onClose();
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  if (!open) return null;
  return (
    <Modal isOpen onClose={onClose} title="Change status" size="sm">
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-2">
          {EMPLOYEE_STATUSES.map((s) => (
            <label key={s} className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 ${status === s ? 'border-primary-300 bg-primary-50/50' : 'border-gray-100'}`}>
              <input type="radio" checked={status === s} onChange={() => setStatus(s)} /> <StatusPill status={s} />
            </label>
          ))}
        </div>
        {(status === 'TERMINATED' || status === 'RESIGNED') && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">For exits, use <b>Offboard</b> instead — it also ends the assignment, recovers assets and computes the final settlement.</p>
        )}
        <div><label className="label">Reason / note</label><textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={`${inputSm} resize-none`} /></div>
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className={btn.ghost}>Cancel</button>
          <button disabled={save.isPending || status === employee.status} onClick={() => save.mutate()} className={btn.primary}>{save.isPending && <Spinner size={14} onDark />}Save</button>
        </div>
      </div>
    </Modal>
  );
}

function Employee360() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const search = useSearchParams();
  const can = useCan();
  const initial = (search.get('tab') || 'Overview') as Tab;
  const [tab, setTabState] = useState<Tab>(TABS.includes(initial) ? initial : 'Overview');
  const [upload, setUpload] = useState<UploadTarget | null>(null);
  const [modal, setModal] = useState<null | 'asset' | 'case' | 'review' | 'status' | 'offboard'>(null);
  const [menu, setMenu] = useState(false);

  const setTab = (t: Tab) => {
    setTabState(t);
    const sp = new URLSearchParams(search.toString());
    sp.set('tab', t);
    router.replace(`/admin/employees/${id}?${sp.toString()}`, { scroll: false });
  };

  const { data: e, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['employee', id],
    queryFn: () => api.get(`/employees/${id}`).then((r) => r.data),
  });

  if (isLoading) return <div className="px-4 py-5 sm:px-6"><PageSkeleton variant="detail" /></div>;
  if (error || !e) return <div className="p-8 text-sm text-red-500">Employee not found or you don&apos;t have access.</div>;

  const canEdit = can('employees', 'edit');
  const canUpload = can('documents', 'upload');
  const exited = e.status === 'TERMINATED' || e.status === 'RESIGNED';
  const a = e.currentAssignment;
  const name = `${e.firstName} ${e.lastName}`;
  const counts: Partial<Record<Tab, number>> = {
    Assignments: e.outsourcings?.length, Documents: e.documents?.filter((d: any) => d.status !== 'SUPERSEDED').length,
    Assets: e.flags.assetsOut, Performance: e.reviews?.length + e.cases?.length,
  };

  return (
    <div className="min-h-full bg-gray-50">
      <div className="border-b border-gray-100 bg-white px-4 py-4 sm:px-6">
        <div className="mb-4 flex items-center gap-3">
          <button onClick={() => router.back()} className="flex h-8 w-8 items-center justify-center rounded-xl border border-gray-200 hover:bg-gray-50"><ArrowLeft size={15} className="text-gray-500" /></button>
          <div className="flex items-center gap-1.5 text-sm text-gray-400">
            <Link href="/admin/hr" className="hover:text-gray-600">HR</Link><ChevronRight size={12} />
            <Link href="/admin/employees" className="hover:text-gray-600">Employees</Link><ChevronRight size={12} />
            <span className="font-semibold text-gray-700">{name}</span>
          </div>
          <button onClick={() => refetch()} disabled={isFetching} title="Refresh" className="ml-auto text-gray-300 hover:text-gray-500"><RefreshCcw size={14} className={isFetching ? 'animate-spin' : ''} /></button>
        </div>

        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div className="flex items-start gap-4">
            <Avatar photo={e.photo} name={name} size={64} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold text-gray-900">{name}</h1>
                <span className="rounded-md bg-gray-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-gray-600">{e.employeeId}</span>
                <StatusPill status={e.status} />
                <TypePill type={e.employmentType} />
                {e.flags.probation && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">On probation until {fmtDate(e.probationEnd)}</span>}
              </div>
              <p className="mt-0.5 text-sm text-gray-600">{e.designation}{e.department && <span className="text-gray-400"> · {e.department}</span>}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500">
                {a ? (
                  <span className="flex items-center gap-1"><Building2 size={12} className="text-amber-600" />
                    {a.clientId ? <Link href={`/admin/crm/clients/${a.clientId}`} className="font-semibold text-gray-700 hover:underline">{a.client?.companyName || a.clientName}</Link> : <span className="font-semibold text-gray-700">{a.clientName}</span>}
                    {a.siteLocation && <><MapPin size={11} className="ml-1" />{a.siteLocation}</>}
                  </span>
                ) : <span className="flex items-center gap-1 text-gray-400"><Building2 size={12} />{e.employmentType === 'INTERNAL' ? 'Al Khadim office' : 'Not assigned'}</span>}
                <a href={`mailto:${e.email}`} className="flex items-center gap-1 hover:text-primary-500"><Mail size={12} />{e.email}</a>
                <span className="flex items-center gap-1"><Phone size={12} />{e.phone}</span>
                <span className="flex items-center gap-1"><Clock size={12} />Joined {fmtDate(e.joiningDate)} · {(e.serviceDays / 365).toFixed(1)} yrs</span>
                <span>Package <b className="text-gray-700">{money(e.pay.totalPackage, e.currency)}</b>/mo</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div data-tour="employee-compliance" className="flex items-center gap-2 rounded-2xl border border-gray-100 px-3 py-1.5">
              <ComplianceBadge score={e.compliance.score} size="lg" />
              <div className="text-xs">
                <p className="font-semibold text-gray-700">{e.compliance.validCount}/{e.compliance.mandatoryCount} valid</p>
                {e.compliance.nextExpiry && <p className="text-gray-400">{e.compliance.nextExpiry.label} {e.compliance.nextExpiry.daysLeft < 0 ? 'expired' : `in ${e.compliance.nextExpiry.daysLeft}d`}</p>}
              </div>
            </div>
            <EmployeePortalAccess employeeId={e.id} canEdit={canEdit} />
            {canEdit && <Link data-tour="employee-edit" href={`/admin/employees/${id}/edit`} className={btn.ghost}><Pencil size={14} /> Edit</Link>}
            {canUpload && <button data-tour="employee-upload-document" onClick={() => setUpload({ mode: 'new' })} className={btn.primary}><Upload size={14} /> Document</button>}
            {canEdit && (
              <div className="relative">
                <button data-tour="employee-actions" onClick={() => setMenu(!menu)} className={btn.ghost}><MoreHorizontal size={15} /> Actions</button>
                {menu && (
                  <div className="absolute right-0 z-30 mt-1 w-52 rounded-xl border border-gray-100 bg-white py-1 shadow-lg" onMouseLeave={() => setMenu(false)}>
                    {[
                      ['Issue asset', Package, () => setModal('asset')],
                      ['Record case', Award, () => setModal('case')],
                      ['Add review', Star, () => setModal('review')],
                      ['Change status', RefreshCcw, () => setModal('status')],
                    ].map(([label, Icon, fn]: any) => (
                      <button key={label} onClick={() => { setMenu(false); fn(); }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50"><Icon size={14} className="text-gray-400" />{label}</button>
                    ))}
                    {!exited && (
                      <button onClick={() => { setMenu(false); setModal('offboard'); }} className="flex w-full items-center gap-2 border-t border-gray-50 px-3 py-2 text-left text-sm font-semibold text-red-600 hover:bg-red-50"><LogOut size={14} />Offboard…</button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {exited && (
          <div className="mt-4 rounded-2xl border border-gray-200 bg-gray-50 px-4 py-2.5 text-xs text-gray-600">
            Exited — {humanize(e.exitReason)} · last working day {fmtDate(e.lastWorkingDay || e.terminationDate)}
            {e.flags.assetsOut > 0 && <span className="ml-2 font-semibold text-red-600">{e.flags.assetsOut} asset(s) not returned</span>}
          </div>
        )}

        <div data-tour="employee-tabs" className="mt-5 flex gap-0.5 overflow-x-auto">
          {TABS.map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold transition ${tab === t ? 'bg-primary-400 text-white shadow-sm' : 'text-gray-500 hover:bg-gray-100 hover:text-gray-900'}`}>
              {t}
              {!!counts[t] && <span className={`rounded-full px-1.5 text-[10px] ${tab === t ? 'bg-white/20' : 'bg-gray-100 text-gray-500'}`}>{counts[t]}</span>}
              {t === 'Documents' && (e.compliance.expired > 0 || e.compliance.missing > 0) && <span className="h-1.5 w-1.5 rounded-full bg-red-500" />}
            </button>
          ))}
        </div>
      </div>

      <div data-tour="employee-tab-content" className="w-full p-4 sm:p-6">
        {tab === 'Overview' && <EmployeeOverviewTab employee={e} />}
        {tab === 'Assignments' && <EmployeeAssignmentsTab employee={e} />}
        {tab === 'Documents' && <EmployeeDocumentsTab employee={e} onUpload={setUpload} />}
        {(tab === 'Attendance' || tab === 'Timesheets' || tab === 'Leave' || tab === 'Payroll') && <EmployeeTimeTab employee={e} section={tab} />}
        {tab === 'Assets' && <EmployeeAssetsTab employee={e} onIssue={() => setModal('asset')} />}
        {tab === 'Performance' && <EmployeePerformanceTab employee={e} onAddCase={() => setModal('case')} onAddReview={() => setModal('review')} />}
        {tab === 'Activity' && <EmployeeActivityTab employee={e} />}
      </div>

      <EmployeeDocumentModal employeeId={e.id} target={upload} onClose={() => setUpload(null)} />
      <EmployeeAssetModal employeeId={e.id} open={modal === 'asset'} onClose={() => setModal(null)} />
      <EmployeeCaseModal employeeId={e.id} open={modal === 'case'} onClose={() => setModal(null)} />
      {modal === 'review' && <EmployeeReviewModal employeeId={e.id} open onClose={() => setModal(null)} />}
      {modal === 'status' && <StatusModal employee={e} open onClose={() => setModal(null)} />}
      {modal === 'offboard' && <EmployeeOffboardModal employee={e} open onClose={() => setModal(null)} />}
    </div>
  );
}

export default function Employee360Page() {
  return <Suspense fallback={<div className="px-4 py-5 sm:px-6"><PageSkeleton variant="detail" /></div>}><Employee360 /></Suspense>;
}
