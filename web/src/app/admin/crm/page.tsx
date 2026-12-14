'use client';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import { CardGridSkeleton, LoadingOverlay, StatSkeleton, TableSkeleton } from '@/components/ui/Loaders';
import ClientFormModal, { CLIENT_FORM_FIELDS } from '@/components/admin/crm/ClientFormModal';
import toast from 'react-hot-toast';
import {
  Building2, Search, Plus, Pencil, Trash2, Eye, Phone, Mail,
  MapPin, Briefcase, DollarSign, CheckCircle2,
  LayoutGrid, List, Upload, FileText, AlertTriangle, BadgeCheck,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useIndustries } from '@/lib/taxonomy';
import ExportMenu from '@/components/admin/ExportMenu';
import ImportCSVModal from '@/components/admin/ImportCSVModal';
import RowActionsMenu from '@/components/ui/RowActionsMenu';
import { useCurrency } from '@/lib/useSettings';
import {
  LIFECYCLE, LIFECYCLE_LABELS, LifecycleBadge, RATINGS, RatingBadge, ScoreChip, fmtCompact, useCrmUsers,
} from '@/components/admin/crm/crmMeta';

const EXPORT_COLUMNS = [
  { key: 'companyName',   label: 'Company Name' },
  { key: 'contactPerson', label: 'Contact Person' },
  { key: 'email',         label: 'Email' },
  { key: 'phone',         label: 'Phone' },
  { key: 'city',          label: 'City' },
  { key: 'country',       label: 'Country' },
  { key: 'industry',      label: 'Industry', exportValue: (r: any) => r.industryRef?.name || r.industry || '' },
  { key: '_count',        label: 'Jobs', exportValue: (r: any) => r._count?.jobs || 0 },
  { key: 'totalRevenue',  label: 'Total Revenue' },
  { key: 'owner',         label: 'Owner', exportValue: (r: any) => r.owner?.name || '' },
  { key: 'lifecycleStage', label: 'Lifecycle' },
  { key: 'rating',        label: 'Rating' },
  { key: 'leadScore',     label: 'Lead Score' },
  { key: 'outstanding',   label: 'Outstanding', exportValue: (r: any) => r.outstanding ?? '' },
  { key: 'creditLimit',   label: 'Credit Limit', exportValue: (r: any) => r.creditLimit ?? '' },
  { key: 'isActive',      label: 'Status', exportValue: (r: any) => r.isActive ? 'Active' : 'Inactive' },
  { key: 'status',        label: 'Approval' },
];

const STATUS_STYLE: Record<string, string> = {
  PENDING: 'bg-amber-100 text-amber-700',
  APPROVED: 'bg-emerald-100 text-emerald-700',
  REJECTED: 'bg-red-100 text-red-700',
};

function ClientStatusBadge({ status }: { status?: string }) {
  if (!status || status === 'APPROVED') return null;
  return (
    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${STATUS_STYLE[status] || 'bg-gray-100 text-gray-400'}`}>
      {status === 'PENDING' ? 'Pending Approval' : status}
    </span>
  );
}

function StatCard({ label, value, icon: Icon, color }: any) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-4 shadow-sm flex items-center gap-3">
      <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: color + '18' }}>
        <Icon size={17} style={{ color }} />
      </div>
      <div>
        <p className="text-xl font-bold text-gray-900 tracking-tight">{value}</p>
        <p className="text-xs font-semibold text-gray-400">{label}</p>
      </div>
    </div>
  );
}

const fmtDue = (d: string) => new Date(d).toLocaleDateString('en-AE', { day: 'numeric', month: 'short' });

/** Every requested document has been approved. */
const isVerified = (docs: any) => !!docs && docs.total > 0 && docs.approved === docs.total;

function VerifiedBadge({ docs }: { docs: any }) {
  if (!isVerified(docs)) return null;
  return (
    <span title="All requested business documents are approved"
      className="inline-flex items-center gap-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 shrink-0">
      <BadgeCheck size={11} /> Verified
    </span>
  );
}

/** Chips summarising a client's requested documents (Super Admin only; `docs` is null for others). */
function DocChips({ docs }: { docs: any }) {
  const open = docs.requested + docs.rejected;
  return (
    <div className="flex flex-wrap gap-1">
      {docs.overdue > 0 && (
        <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-red-100 text-red-700">
          <AlertTriangle size={9} /> {docs.overdue} overdue
        </span>
      )}
      {open - docs.overdue > 0 && (
        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700">{open - docs.overdue} not uploaded</span>
      )}
      {docs.uploaded > 0 && (
        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700">{docs.uploaded} to review</span>
      )}
    </div>
  );
}

function DocumentStatus({ docs, onOpen }: { docs: any; onOpen: () => void }) {
  // Not a Super Admin (undefined) or nothing requested yet (null): show nothing.
  if (!docs) return null;
  if (isVerified(docs)) {
    return (
      <button type="button" onClick={onOpen} title="Open this client's documents"
        className="w-full mb-4 flex items-center gap-1.5 rounded-xl border border-emerald-100 bg-emerald-50/50 px-2.5 py-2 text-[11px] font-semibold text-emerald-700 hover:border-emerald-200">
        <BadgeCheck size={13} /> Verified · all {docs.total} documents approved
      </button>
    );
  }
  const received = docs.uploaded + docs.approved;
  const pct = docs.total ? Math.round((docs.approved / docs.total) * 100) : 0;
  const tone = docs.overdue > 0 ? 'border-red-100 bg-red-50/40' : docs.requested + docs.rejected > 0 ? 'border-amber-100 bg-amber-50/40' : 'border-gray-100';
  return (
    <button type="button" onClick={onOpen} title="Open this client's documents"
      className={`w-full text-left mb-4 rounded-xl border p-2.5 space-y-1.5 hover:border-primary-200 transition-colors ${tone}`}>
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1 text-[11px] font-bold text-gray-600"><FileText size={11} /> Documents</span>
        <span className="text-[10px] font-semibold text-gray-500">{received}/{docs.total} uploaded · {docs.approved} approved</span>
      </div>
      <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
        <div className="h-full bg-emerald-400 rounded-full" style={{ width: `${pct}%` }} />
      </div>
      <DocChips docs={docs} />
      {docs.missing?.length > 0 && (
        <p className="text-[10px] text-gray-500 leading-snug">
          <span className="font-semibold text-gray-600">Missing: </span>
          {docs.missing.slice(0, 3).map((m: any, i: number) => (
            <span key={i} className={m.overdue ? 'text-red-600 font-semibold' : ''}>
              {i > 0 && ', '}{m.title}{m.rejected ? ' (re-upload)' : ''}{m.dueDate ? ` · due ${fmtDue(m.dueDate)}` : ''}
            </span>
          ))}
          {docs.missing.length > 3 && <span> +{docs.missing.length - 3} more</span>}
        </p>
      )}
    </button>
  );
}

function ClientCard({ client, onEdit, onDelete, onView }: any) {
  const cur = useCurrency();
  const totalRevenue = client.totalRevenue || 0;
  const paidRevenue  = client.paidRevenue  || 0;

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm hover:shadow-md transition-all duration-200 overflow-hidden">
      <div className="h-1 w-full bg-gradient-to-r from-primary-400 to-primary-300" />
      <div className="p-5">
        {/* Header */}
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-primary-50 to-primary-100 border border-primary-100 flex items-center justify-center shrink-0">
              <span className="text-primary-600 font-bold text-lg">{client.companyName[0]}</span>
            </div>
            <div>
              <p className="font-bold text-gray-900 text-sm leading-snug flex flex-wrap items-center gap-1.5">
                {client.companyName} <VerifiedBadge docs={client.documents} />
              </p>
              {(client.industryRef?.name || client.industry) && <p className="text-[10px] text-gray-400 font-medium mt-0.5">{client.industryRef?.name || client.industry}</p>}
            </div>
          </div>
          <div className="flex flex-col items-end gap-1">
            <ClientStatusBadge status={client.status} />
            <LifecycleBadge stage={client.lifecycleStage} />
            <RatingBadge rating={client.rating} />
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
              client.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-400'
            }`}>
              {client.isActive ? 'Active' : 'Inactive'}
            </span>
          </div>
        </div>

        {/* Contact */}
        <div className="space-y-1 mb-3">
          <p className="flex items-center gap-1.5 text-xs text-gray-500"><CheckCircle2 size={11} className="text-gray-300" /> {client.contactPerson}</p>
          <p className="flex items-center gap-1.5 text-xs text-gray-400"><Mail size={11} className="text-gray-300" /> {client.email}</p>
          <p className="flex items-center gap-1.5 text-xs text-gray-400"><Phone size={11} className="text-gray-300" /> {client.phone}</p>
          {client.city && <p className="flex items-center gap-1.5 text-xs text-gray-400"><MapPin size={11} className="text-gray-300" /> {client.city}{client.country ? `, ${client.country}` : ''}</p>}
          <p className="flex items-center justify-between gap-1.5 text-xs text-gray-400 pt-1">
            <span>Owner: <span className="font-semibold text-gray-600">{client.owner?.name || 'Unassigned'}</span></span>
            <span className="flex items-center gap-1">Score <ScoreChip score={client.leadScore} label="Lead score" /></span>
          </p>
        </div>

        {client.outstanding > 0 && (
          <div className={`mb-3 flex items-center justify-between rounded-xl px-2.5 py-1.5 text-[11px] font-semibold ${client.overCreditLimit ? 'bg-red-50 text-red-600' : 'bg-gray-50 text-gray-600'}`}>
            <span className="flex items-center gap-1">{client.overCreditLimit && <AlertTriangle size={11} />} Outstanding</span>
            <span>{cur} {fmtCompact(client.outstanding)}{client.creditLimit ? ` / ${fmtCompact(client.creditLimit)}` : ''}</span>
          </div>
        )}

        {/* Metrics */}
        <div className="grid grid-cols-3 gap-2 mb-4 pt-3 border-t border-gray-50">
          <div className="text-center">
            <p className="text-sm font-bold text-gray-800">{client._count?.jobs || 0}</p>
            <p className="text-[10px] text-gray-400 font-medium">Jobs</p>
          </div>
          <div className="text-center">
            <p className="text-sm font-bold text-gray-800">{client._count?.invoices || 0}</p>
            <p className="text-[10px] text-gray-400 font-medium">Invoices</p>
          </div>
          <div className="text-center">
            <p className="text-sm font-bold text-indigo-600">{totalRevenue > 0 ? `${(totalRevenue/1000).toFixed(0)}k` : '—'}</p>
            <p className="text-[10px] text-gray-400 font-medium">Revenue</p>
          </div>
        </div>

        {/* Revenue bar */}
        {totalRevenue > 0 && (
          <div className="mb-4">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] text-gray-400 font-medium">Collection rate</span>
              <span className="text-[10px] font-bold text-emerald-600">{((paidRevenue / totalRevenue) * 100).toFixed(0)}%</span>
            </div>
            <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
              <div className="h-full bg-emerald-400 rounded-full" style={{ width: `${Math.min(100, (paidRevenue / totalRevenue) * 100)}%` }} />
            </div>
          </div>
        )}

        <DocumentStatus docs={client.documents} onOpen={() => onView(client.id, 'Documents')} />

        {/* Actions */}
        <div className="flex items-center gap-2">
          <button onClick={() => onView(client.id)}
            className="flex-1 flex items-center justify-center gap-1.5 text-xs font-bold bg-primary-400 text-white py-2 rounded-xl hover:bg-primary-500 transition-colors">
            <Eye size={12} /> View Details
          </button>
          {onEdit && <button onClick={() => onEdit(client)}
            className="w-8 h-8 flex items-center justify-center rounded-xl border border-gray-200 text-gray-400 hover:text-blue-500 hover:border-blue-200 hover:bg-blue-50 transition-colors">
            <Pencil size={13} />
          </button>}
          {onDelete && <button onClick={() => onDelete(client.id)}
            className="w-8 h-8 flex items-center justify-center rounded-xl border border-gray-200 text-gray-400 hover:text-red-500 hover:border-red-200 hover:bg-red-50 transition-colors">
            <Trash2 size={13} />
          </button>}
        </div>
      </div>
    </div>
  );
}

function ClientRow({ client, onEdit, onDelete, onView, showDocs, showMoney }: any) {
  const cur = useCurrency();
  const totalRevenue = client.totalRevenue || 0;
  const paidRevenue  = client.paidRevenue  || 0;
  const industry = client.industryRef?.name || client.industry;
  const contactLine = [client.contactPerson, client.email, client.phone].filter(Boolean).join(' · ');
  return (
    <tr className="hover:bg-gray-50 transition-colors border-b border-gray-50 align-top">
      <td className="px-3 py-3 max-w-0 w-full">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-primary-50 border border-primary-100 flex items-center justify-center shrink-0">
            <span className="text-primary-600 font-bold text-sm">{client.companyName[0]}</span>
          </div>
          <div className="min-w-0">
            <button onClick={() => onView(client.id)} className="block max-w-full font-bold text-gray-800 text-sm truncate hover:text-primary-500 text-left" title={client.companyName}>{client.companyName}</button>
            {(industry || client.city) && (
              <p className="text-[10px] text-gray-400 truncate">{[industry, client.city].filter(Boolean).join(' · ')}</p>
            )}
            {contactLine && <p className="xl:hidden text-[11px] text-gray-500 truncate" title={contactLine}>{contactLine}</p>}
            <p className="lg:hidden text-[11px] text-gray-400 truncate">
              {client._count?.jobs || 0} jobs · <span className="text-indigo-600 font-semibold">{totalRevenue > 0 ? `${cur} ${(totalRevenue/1000).toFixed(0)}k` : '—'}</span>
            </p>
            {showMoney && client.outstanding > 0 && (
              <p className={`xl:hidden text-[11px] font-semibold truncate ${client.overCreditLimit || client.overdueBalance > 0 ? 'text-red-500' : 'text-gray-500'}`}>
                Outstanding {cur} {fmtCompact(client.outstanding)}
                {client.overCreditLimit ? ` · over limit (${fmtCompact(client.creditLimit)})` : client.overdueBalance > 0 ? ` · ${cur} ${fmtCompact(client.overdueBalance)} overdue` : ''}
              </p>
            )}
          </div>
        </div>
      </td>
      <td className="hidden xl:table-cell px-3 py-3">
        <div className="w-44 2xl:w-52 min-w-0">
          <p className="text-sm text-gray-600 truncate" title={client.contactPerson}>{client.contactPerson}</p>
          <p className="text-xs text-gray-400 truncate" title={client.email}>{client.email}</p>
          <p className="text-xs text-gray-400 truncate">{client.phone}</p>
        </div>
      </td>
      <td className="hidden lg:table-cell px-3 py-3 whitespace-nowrap tabular-nums">
        <p className="text-sm font-semibold text-indigo-600">{totalRevenue > 0 ? `${cur} ${(totalRevenue/1000).toFixed(0)}k` : '—'}</p>
        <p className="text-[10px] text-gray-400">{client._count?.jobs || 0} jobs</p>
      </td>
      <td className="hidden 2xl:table-cell px-3 py-3 text-xs text-gray-600 whitespace-nowrap">{client.owner?.name || <span className="text-gray-300">—</span>}</td>
      <td className="px-3 py-3">
        <div className="flex flex-col items-start gap-1 whitespace-nowrap">
          <LifecycleBadge stage={client.lifecycleStage} />
          <RatingBadge rating={client.rating} />
          <ScoreChip score={client.leadScore} label="Lead score" />
          <span className="2xl:hidden text-[10px] text-gray-400 max-w-[8rem] truncate">{client.owner?.name || 'Unassigned'}</span>
        </div>
      </td>
      {showMoney && (
        <td className="hidden xl:table-cell px-3 py-3 whitespace-nowrap tabular-nums">
          {client.outstanding > 0 ? (
            <div>
              <p className={`text-sm font-semibold ${client.overCreditLimit ? 'text-red-600' : 'text-gray-700'}`}>{cur} {fmtCompact(client.outstanding)}</p>
              {client.overCreditLimit && (
                <p className="text-[10px] font-bold text-red-500 flex items-center gap-0.5"><AlertTriangle size={9} /> Over limit ({fmtCompact(client.creditLimit)})</p>
              )}
              {!client.overCreditLimit && client.overdueBalance > 0 && (
                <p className="text-[10px] font-semibold text-red-500">{cur} {fmtCompact(client.overdueBalance)} overdue</p>
              )}
            </div>
          ) : <span className="text-[11px] text-gray-300">—</span>}
        </td>
      )}
      {showDocs && (
        <td className="hidden 2xl:table-cell px-3 py-3">
          {isVerified(client.documents) ? (
            <span className="text-[11px] font-semibold text-emerald-700 whitespace-nowrap">All {client.documents.total} approved</span>
          ) : client.documents ? (
            <button onClick={() => onView(client.id, 'Documents')} className="text-left space-y-1 w-36" title="Open this client's documents">
              <p className="text-[11px] font-semibold text-gray-600">
                {client.documents.uploaded + client.documents.approved}/{client.documents.total} uploaded
              </p>
              <DocChips docs={client.documents} />
            </button>
          ) : <span className="text-[11px] text-gray-300">—</span>}
        </td>
      )}
      <td className="px-3 py-3">
        <div className="flex flex-col items-start gap-1 whitespace-nowrap">
          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
            client.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-400'
          }`}>
            {client.isActive ? 'Active' : 'Inactive'}
          </span>
          <ClientStatusBadge status={client.status} />
          <VerifiedBadge docs={client.documents} />
          {showDocs && client.documents && !isVerified(client.documents) && (
            <button onClick={() => onView(client.id, 'Documents')} className="2xl:hidden text-left text-[10px] font-semibold text-gray-500 hover:text-primary-500" title="Open this client's documents">
              <FileText size={9} className="inline -mt-0.5" /> {client.documents.uploaded + client.documents.approved}/{client.documents.total} docs
              {client.documents.overdue > 0 && <span className="text-red-600"> · {client.documents.overdue} overdue</span>}
            </button>
          )}
        </div>
      </td>
      <td className="px-3 py-3">
        <div className="flex items-center justify-end gap-0.5">
          <button onClick={() => onView(client.id)}
            className="flex items-center gap-1 text-[11px] font-bold text-primary-500 hover:underline px-1">
            <Eye size={11} /> View
          </button>
          {(onEdit || onDelete) && <RowActionsMenu actions={[
            ...(onEdit ? [{ label: 'Edit', icon: <Pencil size={14} />, onClick: () => onEdit(client) }] : []),
            ...(onDelete ? [{ label: 'Delete', icon: <Trash2 size={14} />, danger: true, onClick: () => onDelete(client.id) }] : []),
          ]} />}
        </div>
      </td>
    </tr>
  );
}


export default function ClientsPage() {
  const cur = useCurrency();
  const can = useCan();
  const qc     = useQueryClient();
  const router = useRouter();
  const [search,       setSearch]       = useState('');
  const [industryId,   setIndustryId]   = useState('');
  const [activeFilter, setActiveFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [docsFilter,   setDocsFilter]   = useState('');
  const [ownerFilter,  setOwnerFilter]  = useState('');
  const [lifecycle,    setLifecycle]    = useState('');
  const [ratingFilter, setRatingFilter] = useState('');
  const [sort,         setSort]         = useState('');
  const { data: crmUsers = [] } = useCrmUsers();
  const meId = useAuth(s => s.user?.id);
  const isSuperAdmin = useAuth(s => s.user?.role) === 'SUPER_ADMIN';
  const [page,         setPage]         = useState(1);
  const [modal,        setModal]        = useState(false);
  // Deep link from dashboard quick actions: ?new=1 opens the create form.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('new') === '1') {
      setModal(true);
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);
  const [editing,      setEditing]      = useState<any>(null);
  const [viewMode,     setViewMode]     = useState<'grid' | 'list'>('grid');
  const [importOpen,   setImportOpen]   = useState(false);
  const { data: industries } = useIndustries();

  function openAdd() {
    setEditing(null);
    setModal(true);
  }

  function openEdit(cl: any) {
    setEditing(cl);
    setModal(true);
  }

  const { data, isLoading, isFetching, isPlaceholderData } = useQuery({
    queryKey: ['clients', page, search, industryId, activeFilter, statusFilter, docsFilter, ownerFilter, lifecycle, ratingFilter, sort],
    queryFn: () => api.get(`/clients?${clientParams(page, 20)}`).then(r => r.data),
    staleTime: 0,
    placeholderData: keepPreviousData,
  });

  /** Query string for the current filters (shared by the list and the export). */
  function clientParams(pageNo: number, limit: number) {
    const params = new URLSearchParams({ page: String(pageNo), limit: String(limit) });
    if (search)       params.set('search', search);
    if (industryId)   params.set('industryId', industryId);
    if (activeFilter) params.set('isActive', activeFilter);
    if (statusFilter) params.set('status', statusFilter);
    if (docsFilter)   params.set('docs', docsFilter);
    if (ownerFilter)  params.set('ownerId', ownerFilter === 'me' ? (meId || '') : ownerFilter);
    if (lifecycle)    params.set('lifecycleStage', lifecycle);
    if (ratingFilter) params.set('rating', ratingFilter);
    if (sort)         params.set('sort', sort);
    return params.toString();
  }
  // Export every client matching the filters, not just the 20 on screen.
  const fetchAllClients = () => api.get(`/clients?${clientParams(1, 500)}`).then(r => r.data?.data || []);

  const clients   = data?.data || [];
  const total     = data?.total || 0;
  const active    = clients.filter((c: any) => c.isActive).length;
  const totalRev  = clients.reduce((s: number, c: any) => s + (c.totalRevenue || 0), 0);
  const openJobs  = clients.reduce((s: number, c: any) => s + (c.openJobs || 0), 0);
  const docTotals = data?.documentTotals;
  const showMoney = clients.some((c: any) => c.outstanding !== undefined);

  // Alert the Super Admin once per visit about documents companies still owe or that need review.
  const alerted = useRef(false);
  useEffect(() => {
    if (!docTotals || alerted.current) return;
    alerted.current = true;
    const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
    if (docTotals.overdue > 0) {
      toast.error(`${plural(docTotals.overdue, 'document')} overdue from ${plural(docTotals.clientsWithOverdue, 'client')}`,
        { id: 'docs-overdue', duration: 6000 });
    }
    const notOverdue = docTotals.pending - docTotals.overdue;
    if (notOverdue > 0) {
      toast(`${plural(notOverdue, 'requested document')} not uploaded yet (${plural(docTotals.clientsWithPending, 'client')})`,
        { id: 'docs-pending', icon: '📄', duration: 6000 });
    }
    if (docTotals.awaitingReview > 0) {
      toast(`${plural(docTotals.awaitingReview, 'uploaded document')} waiting for your review`,
        { id: 'docs-review', icon: '🔎', duration: 6000 });
    }
  }, [docTotals]);

  const save = useMutation({
    mutationFn: (d: any) => editing ? api.put(`/clients/${editing.id}`, d) : api.post('/clients', d),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['clients'] });
      toast.success(editing ? 'Client updated' : 'Client added');
      setModal(false); setEditing(null);
    },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Error'),
  });

  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/clients/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['clients'] }); toast.success('Client deleted'); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Error'),
  });


  return (
    <div className="p-4 sm:p-6">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Clients</h1>
          <p className="text-sm text-gray-400 mt-0.5">{total} total client{total !== 1 ? 's' : ''}</p>
        </div>
        <div className="flex items-center gap-2" data-tour="crm-clients-actions">
          <ExportMenu columns={EXPORT_COLUMNS} data={clients} fetchAll={fetchAllClients} filename="clients" title="Clients" disabled={isLoading} />
          {can('clients', 'create') && <button onClick={() => setImportOpen(true)} title="Import" data-tour="crm-clients-import"
            className="p-2.5 border border-gray-200 rounded-xl hover:bg-gray-50 transition-colors">
            <Upload size={15} className="text-gray-600" />
          </button>}
          {can('clients', 'create') && <button
            data-tour="crm-clients-add"
            onClick={openAdd}
            className="flex items-center gap-2 bg-primary-400 hover:bg-primary-500 text-white font-bold text-sm px-4 py-2.5 rounded-xl transition-colors shadow-sm shadow-primary-400/30"
          >
            <Plus size={15} /> Add Client
          </button>}
        </div>
      </div>

      {/* Stats */}
      {isLoading ? (
        <div data-tour="crm-clients-stats"><StatSkeleton className="sm:grid-cols-4 gap-4 mb-6" /></div>
      ) : (
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6" data-tour="crm-clients-stats">
        <StatCard label="Total Clients"  value={total}                                                          icon={Building2}    color="#102638" />
        <StatCard label="Active"         value={active}                                                         icon={CheckCircle2} color="#1F8A57" />
        <StatCard label="Total Revenue"  value={totalRev > 0 ? `${cur} ${(totalRev/1000).toFixed(0)}k` : `${cur} 0`} icon={DollarSign}   color="#C3A16A" />
        <StatCard label="Open Jobs"      value={openJobs}                                                       icon={Briefcase}    color="#5F7891" />
      </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap gap-3 mb-5" data-tour="crm-clients-filters">
        <div className="relative flex-1 max-w-xs" data-tour="crm-clients-search">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search} onChange={e => { setSearch(e.target.value); setPage(1); }}
            placeholder="Search clients…"
            className="w-full pl-9 pr-4 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-400/30"
          />
        </div>
        <select value={industryId} onChange={e => { setIndustryId(e.target.value); setPage(1); }}
          className="text-sm border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary-400/30">
          <option value="">All Industries</option>
          {(industries || []).map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
        </select>
        <select value={activeFilter} onChange={e => { setActiveFilter(e.target.value); setPage(1); }}
          className="text-sm border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary-400/30">
          <option value="">All Status</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </select>
        <select value={statusFilter} onChange={e => { setStatusFilter(e.target.value); setPage(1); }}
          className="text-sm border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary-400/30">
          <option value="">All Approvals</option>
          <option value="PENDING">Pending Approval</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
        </select>
        <select value={ownerFilter} onChange={e => { setOwnerFilter(e.target.value); setPage(1); }}
          className="text-sm border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary-400/30">
          <option value="">All Owners</option>
          <option value="me">My accounts</option>
          <option value="none">Unassigned</option>
          {crmUsers.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        <select value={lifecycle} onChange={e => { setLifecycle(e.target.value); setPage(1); }}
          className="text-sm border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary-400/30">
          <option value="">All Lifecycle</option>
          {LIFECYCLE.map(l => <option key={l} value={l}>{LIFECYCLE_LABELS[l]}</option>)}
        </select>
        <select value={ratingFilter} onChange={e => { setRatingFilter(e.target.value); setPage(1); }}
          className="text-sm border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary-400/30">
          <option value="">All Ratings</option>
          {RATINGS.map(r => <option key={r} value={r}>{r.charAt(0) + r.slice(1).toLowerCase()}</option>)}
        </select>
        <select value={sort} onChange={e => { setSort(e.target.value); setPage(1); }}
          className="text-sm border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary-400/30">
          <option value="">Newest first</option>
          <option value="leadScore">Lead score</option>
          <option value="name">Name A–Z</option>
        </select>
        {isSuperAdmin && (
          <select value={docsFilter} onChange={e => { setDocsFilter(e.target.value); setPage(1); }}
            className="text-sm border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary-400/30">
            <option value="">All Documents</option>
            <option value="pending">Documents not uploaded</option>
            <option value="overdue">Documents overdue</option>
            <option value="review">Uploaded, needs review</option>
            <option value="complete">All documents approved</option>
          </select>
        )}
        <div className="flex items-center border border-gray-200 rounded-xl overflow-hidden ml-auto" data-tour="crm-clients-view-toggle">
          <button onClick={() => setViewMode('grid')}
            className={`w-9 h-9 flex items-center justify-center transition-colors ${viewMode === 'grid' ? 'bg-primary-400 text-white' : 'text-gray-400 hover:bg-gray-50'}`}>
            <LayoutGrid size={14} />
          </button>
          <button onClick={() => setViewMode('list')}
            className={`w-9 h-9 flex items-center justify-center transition-colors ${viewMode === 'list' ? 'bg-primary-400 text-white' : 'text-gray-400 hover:bg-gray-50'}`}>
            <List size={14} />
          </button>
        </div>
      </div>

      {/* Content */}
      <LoadingOverlay show={(isFetching && isPlaceholderData) || del.isPending} label={del.isPending ? 'Deleting…' : undefined}>
      {isLoading ? (
        <div data-tour="crm-clients-list">
          {viewMode === 'grid'
            ? <CardGridSkeleton count={6} className="lg:grid-cols-3" />
            : <TableSkeleton rows={8} cols={8} />}
        </div>
      ) : clients.length === 0 ? (
        <div className="text-center py-16 text-gray-400" data-tour="crm-clients-list">
          <Building2 size={36} className="mx-auto mb-3 opacity-30" />
          <p className="font-semibold">No clients found</p>
          <p className="text-sm mt-1">Try adjusting filters or add a new client.</p>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4" data-tour="crm-clients-list">
          {clients.map((c: any) => (
            <ClientCard key={c.id} client={c}
              onView={(id: string, tab?: string) => router.push(`/admin/crm/clients/${id}${tab ? `?tab=${tab}` : ''}`)}
              onEdit={can('clients', 'edit') ? openEdit : undefined}
              onDelete={can('clients', 'delete') ? (id: string) => { if (confirm('Delete this client?')) del.mutate(id); } : undefined}
            />
          ))}
        </div>
      ) : (
        <div data-tour="crm-clients-list">
        <div className="md:hidden grid grid-cols-1 sm:grid-cols-2 gap-4">
          {clients.map((c: any) => (
            <ClientCard key={c.id} client={c}
              onView={(id: string, tab?: string) => router.push(`/admin/crm/clients/${id}${tab ? `?tab=${tab}` : ''}`)}
              onEdit={can('clients', 'edit') ? openEdit : undefined}
              onDelete={can('clients', 'delete') ? (id: string) => { if (confirm('Delete this client?')) del.mutate(id); } : undefined}
            />
          ))}
        </div>
        <div className="hidden md:block bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-100">
                <tr>
                  {([
                    ['Company', ''], ['Contact', 'hidden xl:table-cell'], ['Revenue', 'hidden lg:table-cell'],
                    ['Owner', 'hidden 2xl:table-cell'], ['Lifecycle', ''],
                    ...(showMoney ? [['Outstanding', 'hidden xl:table-cell']] : []),
                    ...(docTotals ? [['Documents', 'hidden 2xl:table-cell']] : []),
                    ['Status', ''], ['Actions', 'text-right'],
                  ] as [string, string][]).map(([h, cls]) => (
                    <th key={h} className={`text-left px-3 py-3 text-[11px] font-bold text-gray-400 uppercase tracking-wide whitespace-nowrap ${cls}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {clients.map((c: any) => (
                  <ClientRow key={c.id} client={c}
                    onView={(id: string, tab?: string) => router.push(`/admin/crm/clients/${id}${tab ? `?tab=${tab}` : ''}`)}
                    showDocs={!!docTotals}
                    showMoney={showMoney}
                    onEdit={can('clients', 'edit') ? openEdit : undefined}
                    onDelete={can('clients', 'delete') ? (id: string) => { if (confirm('Delete this client?')) del.mutate(id); } : undefined}
                  />
                ))}
              </tbody>
            </table>
        </div>
        </div>
      )}
      </LoadingOverlay>

      {/* Pagination */}
      {total > 20 && (
        <div className="flex items-center justify-center gap-2 mt-6">
          <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}
            className="px-3 py-1.5 text-sm font-semibold border border-gray-200 rounded-lg disabled:opacity-40 hover:bg-gray-50">
            Prev
          </button>
          <span className="text-sm text-gray-500">Page {page} of {Math.ceil(total / 20)}</span>
          <button onClick={() => setPage(p => p + 1)} disabled={page >= Math.ceil(total / 20)}
            className="px-3 py-1.5 text-sm font-semibold border border-gray-200 rounded-lg disabled:opacity-40 hover:bg-gray-50">
            Next
          </button>
        </div>
      )}

      {/* Modal */}
      <ClientFormModal
        isOpen={modal}
        onClose={() => { setModal(false); setEditing(null); }}
        editing={editing}
        saving={save.isPending}
        onSubmit={body => save.mutate(body)}
      />

      <ImportCSVModal
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        title="Clients"
        endpoint="/clients"
        fields={[...CLIENT_FORM_FIELDS.map(f => ({ key: f.name, label: f.label.replace(/\s*\*$/, ''), required: !!f.required })), { key: 'source', label: 'Source', required: false }]}
        onDone={() => qc.invalidateQueries({ queryKey: ['clients'] })}
      />
    </div>
  );
}
