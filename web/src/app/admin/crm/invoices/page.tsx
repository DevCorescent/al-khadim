'use client';
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';
import { useCurrency } from '@/lib/useSettings';
import { useCan } from '@/lib/auth';
import toast from 'react-hot-toast';
import { LoadingOverlay, Skeleton, Spinner, StatSkeleton, TableSkeleton } from '@/components/ui/Loaders';
import {
  Plus, Search, FileText, DollarSign, TrendingUp, Clock,
  CheckCircle2, AlertCircle, Eye, Copy, Trash2, ChevronDown,
  BarChart2, ArrowUpRight, LayoutTemplate } from 'lucide-react';
import {
  ComposedChart, Bar, Line, PieChart, Pie, Cell,
  BarChart, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from 'recharts';
import ExportMenu from '@/components/admin/ExportMenu';
import RecordPaymentModal, { invoiceBalance } from './_components/RecordPaymentModal';
import RowActionsMenu from '@/components/ui/RowActionsMenu';

const EXPORT_COLUMNS = [
  { key: 'invoiceNo',   label: 'Number' },
  { key: 'docType',     label: 'Type' },
  { key: 'client',      label: 'Client', exportValue: (r: any) => r.client?.companyName || '' },
  { key: 'subject',     label: 'Subject' },
  { key: 'issueDate',   label: 'Issue Date', exportValue: (r: any) => r.issueDate ? new Date(r.issueDate).toLocaleDateString('en-GB') : '' },
  { key: 'dueDate',     label: 'Due / Valid', exportValue: (r: any) => (r.dueDate || r.validUntil) ? new Date(r.dueDate || r.validUntil).toLocaleDateString('en-GB') : '' },
  { key: 'totalAmount', label: 'Amount' },
  { key: 'amountPaid',  label: 'Paid', exportValue: (r: any) => r.docType === 'INVOICE' ? (r.amountPaid || 0) : '' },
  { key: 'balance',     label: 'Balance', exportValue: (r: any) => r.docType === 'INVOICE' && !['DRAFT','CANCELLED'].includes(r.status) ? invoiceBalance(r) : '' },
  { key: 'currency',    label: 'Currency' },
  { key: 'status',      label: 'Status' },
];

const DOC_TYPES  = ['ALL', 'INVOICE', 'PROFORMA_INVOICE', 'QUOTATION'];
const DOC_LABELS: Record<string, string> = { ALL: 'All', INVOICE: 'Invoices', PROFORMA_INVOICE: 'Proforma', QUOTATION: 'Quotations' };
const DOC_SHORT:  Record<string, string> = { INVOICE: 'INV', PROFORMA_INVOICE: 'PI', QUOTATION: 'QT' };

const STATUS_COLORS: Record<string, string> = {
  DRAFT:'bg-gray-100 text-gray-500', SENT:'bg-blue-100 text-blue-700',
  PAID:'bg-emerald-100 text-emerald-700', OVERDUE:'bg-red-100 text-red-600',
  PARTIALLY_PAID:'bg-amber-100 text-amber-700',
  CANCELLED:'bg-gray-100 text-gray-400', ACCEPTED:'bg-teal-100 text-teal-700',
  REJECTED:'bg-red-100 text-red-700', PENDING:'bg-amber-100 text-amber-700',
};
const CHART_COLORS = ['#102638','#C3A16A','#5F7891','#8A6D42','#9AACBE','#E0CEAE','#2F4B66','#D2B88C'];

const fmt = (n: number, cur = 'AED') =>
  `${cur} ${(n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}`;

function KpiCard({ label, value, icon: Icon, color = '#102638' }: any) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-4 shadow-sm">
      <div className="w-9 h-9 rounded-xl flex items-center justify-center mb-3" style={{ background: color+'18' }}>
        <Icon size={16} style={{ color }} />
      </div>
      <p className="text-lg font-bold text-gray-900 tracking-tight leading-tight">{value}</p>
      <p className="text-xs font-semibold text-gray-400 mt-0.5">{label}</p>
    </div>
  );
}

function StatusDropdown({ doc, onUpdate }: { doc: any; onUpdate: (s: string) => void }) {
  const [open, setOpen] = useState(false);
  // Payment statuses of a tax invoice come from recorded payments; "PAID" opens the payment dialog.
  const hasMoney = (doc.amountPaid || 0) > 0.005 || (doc.amountCredited || 0) > 0.005;
  const statuses = doc.docType === 'QUOTATION'
    ? ['DRAFT','SENT','ACCEPTED','REJECTED','CANCELLED']
    : doc.docType === 'INVOICE' && hasMoney
      ? (doc.status === 'PAID' ? ['PAID'] : [doc.status, 'PAID'])
      : ['DRAFT','SENT','PAID','OVERDUE','CANCELLED'];
  return (
    <div className="relative">
      <button onClick={() => setOpen(o=>!o)}
        className={`text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 ${STATUS_COLORS[doc.status]||'bg-gray-100 text-gray-500'}`}>
        {doc.status.replace('_',' ')} <ChevronDown size={9}/>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-full mt-1 bg-white rounded-xl border border-gray-100 shadow-xl z-20 min-w-[130px] overflow-hidden">
            {statuses.map(s => (
              <button key={s} onClick={() => { onUpdate(s); setOpen(false); }}
                className={`w-full text-left px-3 py-2 text-xs font-bold hover:bg-gray-50 ${s===doc.status?'text-primary-600':'text-gray-600'}`}>
                {s.replace('_',' ')}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export default function InvoicesPage() {
  const router = useRouter();
  const cur = useCurrency(); // company currency for totals and charts
  const can = useCan();
  const [newMenu, setNewMenu] = useState(false);
  const qc     = useQueryClient();
  const [docType,    setDocType]    = useState('ALL');
  const [status,     setStatus]     = useState('');
  const [search,     setSearch]     = useState('');
  const [year,       setYear]       = useState(String(new Date().getFullYear()));
  const [page,       setPage]       = useState(1);
  const [showStats,  setShowStats]  = useState(true);

  const buildParams = (pageNo = page, limit = 30) => {
    const p = new URLSearchParams({ page: String(pageNo), limit: String(limit), year });
    if (docType !== 'ALL') p.set('docType', docType);
    if (status)  p.set('status', status);
    if (search)  p.set('search', search);
    return p.toString();
  };

  const { data, isLoading, isFetching, isPlaceholderData } = useQuery({
    queryKey: ['invoices', docType, status, search, page, year],
    queryFn: () => api.get(`/invoices?${buildParams()}`).then(r => r.data),
    placeholderData: keepPreviousData,
  });
  const { data: stats, isLoading: statsLoading, isFetching: statsFetching, isPlaceholderData: statsStale } = useQuery({
    queryKey: ['invoice-stats', year],
    queryFn: () => api.get(`/invoices/stats?year=${year}`).then(r => r.data),
    placeholderData: keepPreviousData,
  });

  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/invoices/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['invoices'] }); qc.invalidateQueries({ queryKey: ['invoice-stats'] }); toast.success('Deleted'); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Delete failed'),
  });
  const duplicate = useMutation({
    mutationFn: (id: string) => api.post(`/invoices/${id}/duplicate`).then(r => r.data),
    onSuccess: (doc: any) => { qc.invalidateQueries({ queryKey: ['invoices'] }); toast.success('Duplicated'); router.push(`/admin/crm/invoices/${doc.id}/edit`); },
    onError: () => toast.error('Duplicate failed'),
  });
  const [payingDoc, setPayingDoc] = useState<any>(null);
  const updateStatus = useMutation({
    mutationFn: ({ id, status: s, accountId }: { id: string; status: string; accountId?: string }) =>
      api.put(`/invoices/${id}`, accountId ? { status: s, accountId } : { status: s }),
    onSuccess: (_r, vars) => {
      qc.invalidateQueries({ queryKey: ['invoices'] });
      qc.invalidateQueries({ queryKey: ['invoice-stats'] });
      if (vars.accountId) qc.invalidateQueries({ queryKey: ['bank-accounts'] });
      toast.success(vars.status === 'PAID' && vars.accountId ? 'Marked paid and recorded in Accounts' : 'Updated');
      setPayingDoc(null);
    },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to update status'),
  });

  /** Moving a tax invoice to PAID records a payment for its balance (with date, account, reference). */
  function changeStatus(doc: any, s: string) {
    if (s === doc.status) return;
    if (s === 'PAID' && doc.docType === 'INVOICE') { setPayingDoc(doc); return; }
    updateStatus.mutate({ id: doc.id, status: s });
  }

  const docs  = data?.data  || [];
  const total = data?.total || 0;

  const rowActions = (doc: any) => [
    { label: 'View', icon: <Eye size={14}/>, onClick: () => router.push(`/admin/crm/invoices/${doc.id}`) },
    ...(can('invoices', 'edit') ? [{ label: 'Edit', icon: <FileText size={14}/>, onClick: () => router.push(`/admin/crm/invoices/${doc.id}/edit`) }] : []),
    ...(!can('invoices', 'create') ? [] : [{ label: 'Duplicate', icon: duplicate.isPending && duplicate.variables === doc.id ? <Spinner size={14}/> : <Copy size={14}/>,
      onClick: () => duplicate.mutate(doc.id), disabled: duplicate.isPending }]),
    ...(!can('invoices', 'delete') ? [] : [{ label: 'Delete', icon: del.isPending && del.variables === doc.id ? <Spinner size={14}/> : <Trash2 size={14}/>, danger: true,
      onClick: () => { if(confirm(`Delete ${doc.invoiceNo}?`)) del.mutate(doc.id); }, disabled: del.isPending && del.variables === doc.id }]),
  ];
  const kpis  = stats?.kpis || {};

  return (
    <div className="p-5 min-h-screen">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Documents</h1>
          <p className="text-xs text-gray-400 mt-0.5">Invoices · Proforma Invoices · Quotations</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button data-tour="invoices-reports-toggle" onClick={() => setShowStats(s=>!s)}
            className={`flex items-center gap-1.5 text-sm font-semibold px-3 py-2 rounded-xl border transition-colors ${showStats?'bg-primary-50 text-primary-600 border-primary-200':'bg-white text-gray-500 border-gray-200'}`}>
            <BarChart2 size={14}/> Reports
          </button>
          <button data-tour="invoices-templates" onClick={() => router.push('/admin/crm/invoices/templates')}
            className="flex items-center gap-1.5 text-sm font-semibold px-3 py-2 rounded-xl border bg-white text-gray-500 border-gray-200 hover:bg-gray-50 transition-colors">
            <LayoutTemplate size={14}/> Templates
          </button>
          <ExportMenu columns={EXPORT_COLUMNS} data={docs} fetchAll={() => api.get(`/invoices?${buildParams(1, 500)}`).then(r => r.data?.data || [])} filename="invoices" title="Invoices" disabled={isLoading} />
          {/* New doc dropdown */}
          {can('invoices', 'create') && <div data-tour="invoice-new" className="relative group" onMouseLeave={() => setNewMenu(false)}>
            <button type="button" onClick={() => setNewMenu(o => !o)} aria-haspopup="menu" aria-expanded={newMenu} className="flex items-center gap-2 bg-primary-400 hover:bg-primary-500 text-white font-bold text-sm px-4 py-2.5 rounded-xl shadow-sm transition-colors">
              <Plus size={15}/> New <ChevronDown size={13}/>
            </button>
            <div className={`absolute right-0 top-full mt-1 bg-white rounded-xl border border-gray-100 shadow-xl z-20 min-w-[190px] ${newMenu ? 'block' : 'hidden'} group-hover:block overflow-hidden`}>
              {[['INVOICE','Invoice'],['PROFORMA_INVOICE','Proforma Invoice'],['QUOTATION','Quotation']].map(([t,l]) => (
                <button key={t} onClick={() => router.push(`/admin/crm/invoices/new?type=${t}`)}
                  className="w-full text-left px-4 py-3 text-sm font-semibold text-gray-700 hover:bg-gray-50 flex items-center gap-2">
                  <FileText size={13} className="text-primary-400"/> {l}
                </button>
              ))}
            </div>
          </div>}
        </div>
      </div>

      {/* Financial reports */}
      {showStats && statsLoading && (
        <div className="mb-6 space-y-4" role="status" aria-label="Loading reports">
          <StatSkeleton count={6} className="sm:grid-cols-3 lg:grid-cols-6" />
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <Skeleton className="lg:col-span-2 h-[260px] rounded-2xl" />
            <Skeleton className="h-[260px] rounded-2xl" />
          </div>
        </div>
      )}
      {showStats && stats && (
        <LoadingOverlay show={statsFetching && statsStale} className="mb-6">
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <KpiCard label="Total Invoiced"  value={fmt(kpis.totalInvoiced, cur)}    icon={DollarSign}   color="#102638"/>
            <KpiCard label="Collected"        value={fmt(kpis.totalPaid, cur)}        icon={CheckCircle2} color="#1F8A57"/>
            <KpiCard label="Outstanding"      value={fmt(kpis.totalOutstanding, cur)} icon={Clock}        color="#C3A16A"/>
            <KpiCard label="Overdue"          value={fmt(kpis.totalOverdue, cur)}     icon={AlertCircle}  color="#D23A4C"/>
            <KpiCard label="Collection Rate"  value={`${kpis.collectionRate}%`}  icon={TrendingUp}   color="#5F7891"/>
            <KpiCard label="Draft"            value={fmt(kpis.totalDraft, cur)}       icon={FileText}     color="#8A6D42"/>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 min-w-0 overflow-hidden bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm font-bold text-gray-700">Monthly Revenue</p>
                <select value={year} onChange={e => setYear(e.target.value)}
                  className="text-xs border border-gray-200 rounded-lg px-2 py-1">
                  {[2023,2024,2025,2026].map(y => <option key={y}>{y}</option>)}
                </select>
              </div>
              <ResponsiveContainer width="100%" height={200}>
                <ComposedChart data={stats.monthly||[]} margin={{top:0,right:0,left:-20,bottom:0}}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6"/>
                  <XAxis dataKey="month" tick={{fontSize:11}}/>
                  <YAxis tick={{fontSize:11}} tickFormatter={v => v>=1000?`${(v/1000).toFixed(0)}k`:v}/>
                  <Tooltip allowEscapeViewBox={{ x: false, y: false }} wrapperStyle={{ outline: 'none', maxWidth: '100%' }} formatter={(v:any) => `${cur} ${Number(v).toLocaleString()}`}/>
                  <Legend iconSize={10}/>
                  <Bar dataKey="invoiced" fill="#10263820" stroke="#102638" strokeWidth={1} name="Invoiced" radius={[4,4,0,0]}/>
                  <Line dataKey="paid" stroke="#1F8A57" strokeWidth={2} dot={false} name="Paid"/>
                  <Line dataKey="overdue" stroke="#D23A4C" strokeWidth={2} dot={false} name="Overdue" strokeDasharray="4 2"/>
                </ComposedChart>
              </ResponsiveContainer>
            </div>

            <div className="min-w-0 overflow-hidden bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
              <p className="text-sm font-bold text-gray-700 mb-3">By Status</p>
              <ResponsiveContainer width="100%" height={150}>
                <PieChart>
                  <Pie data={stats.byStatus||[]} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={40} outerRadius={65} paddingAngle={3}>
                    {(stats.byStatus||[]).map((_:any,i:number) => <Cell key={i} fill={CHART_COLORS[i%CHART_COLORS.length]}/>)}
                  </Pie>
                  <Tooltip allowEscapeViewBox={{ x: false, y: false }} wrapperStyle={{ outline: 'none', maxWidth: '100%' }} formatter={(v:any) => `${cur} ${Number(v).toLocaleString()}`}/>
                </PieChart>
              </ResponsiveContainer>
              <div className="space-y-1 mt-2">
                {(stats.byStatus||[]).map((s:any,i:number) => (
                  <div key={s.name} className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full" style={{background:CHART_COLORS[i%CHART_COLORS.length]}}/>
                      <span className="text-gray-500">{s.name}</span>
                    </span>
                    <span className="font-bold text-gray-700">{s.count}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {(stats.topClients||[]).length > 0 && (
            <div className="min-w-0 overflow-hidden bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
              <p className="text-sm font-bold text-gray-700 mb-3">Top Clients by Revenue</p>
              <ResponsiveContainer width="100%" height={180}>
                <BarChart data={stats.topClients||[]} layout="vertical" margin={{top:0,right:0,left:-10,bottom:0}}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" horizontal={false}/>
                  <XAxis type="number" tick={{fontSize:11}} tickFormatter={v=>`${(v/1000).toFixed(0)}k`}/>
                  <YAxis type="category" dataKey="name" tick={{fontSize:11}} width={110}/>
                  <Tooltip allowEscapeViewBox={{ x: false, y: false }} wrapperStyle={{ outline: 'none', maxWidth: '100%' }} formatter={(v:any)=>`${cur} ${Number(v).toLocaleString()}`}/>
                  <Bar dataKey="value" fill="#102638" radius={[0,4,4,0]} name="Revenue"/>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
        </LoadingOverlay>
      )}

      {/* Doc type tabs */}
      <div data-tour="invoices-type-tabs" className="flex items-center gap-1 bg-white rounded-2xl border border-gray-100 shadow-sm p-1 mb-4">
        {DOC_TYPES.map(dt => (
          <button key={dt} onClick={() => { setDocType(dt); setPage(1); }}
            className={`flex-1 py-2 px-3 text-sm font-bold rounded-xl transition-colors ${docType===dt?'bg-primary-400 text-white':'text-gray-400 hover:text-gray-600'}`}>
            {DOC_LABELS[dt]}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div data-tour="invoices-filters" className="flex flex-wrap gap-3 mb-4">
        <div className="relative flex-1 min-w-0 basis-48 max-w-sm">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"/>
          <input value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} placeholder="Search by number, client…"
            className="w-full pl-9 pr-4 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-400/30 bg-white"/>
        </div>
        <select value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}
          className="text-sm border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none">
          <option value="">All Status</option>
          {['DRAFT','SENT','PARTIALLY_PAID','PAID','OVERDUE','ACCEPTED','REJECTED','CANCELLED'].map(s=><option key={s} value={s}>{s.replace('_',' ')}</option>)}
        </select>
        <select value={year} onChange={e=>setYear(e.target.value)}
          className="text-sm border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none">
          {[2023,2024,2025,2026].map(y=><option key={y}>{y}</option>)}
        </select>
      </div>

      {/* Table */}
      <LoadingOverlay show={(isFetching && isPlaceholderData) || del.isPending || duplicate.isPending}
        label={del.isPending ? 'Deleting…' : duplicate.isPending ? 'Duplicating…' : undefined}>
      {isLoading ? (
        <div data-tour="invoices-table"><TableSkeleton rows={8} cols={8} /></div>
      ) : docs.length === 0 ? (
        <div data-tour="invoices-table" className="text-center py-16 text-gray-400 bg-white rounded-2xl border border-gray-100">
          <FileText size={36} className="mx-auto mb-3 opacity-30"/>
          <p className="font-semibold">No documents found</p>
          {can('invoices', 'create') && <button onClick={() => router.push('/admin/crm/invoices/new?type=INVOICE')}
            className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-primary-500 border border-primary-200 bg-primary-50 px-5 py-2.5 rounded-xl hover:bg-primary-100 transition-colors">
            <Plus size={14}/> Create first document
          </button>}
        </div>
      ) : (
        <div data-tour="invoices-table" className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          {/* Mobile: stacked cards */}
          <ul className="md:hidden divide-y divide-gray-50">
            {docs.map((doc:any) => (
              <li key={doc.id} className="px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <button onClick={() => router.push(`/admin/crm/invoices/${doc.id}`)} className="min-w-0 text-left">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-gray-600">{doc.invoiceNo}</span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        doc.docType==='INVOICE'?'bg-indigo-100 text-indigo-700':
                        doc.docType==='PROFORMA_INVOICE'?'bg-blue-100 text-blue-700':'bg-amber-100 text-amber-700'}`}>
                        {DOC_SHORT[doc.docType]||doc.docType}
                      </span>
                    </div>
                    <p className="font-semibold text-gray-800 text-sm truncate mt-0.5">{doc.client?.companyName}</p>
                    {doc.subject && <p className="text-xs text-gray-400 truncate">{doc.subject}</p>}
                  </button>
                  <RowActionsMenu actions={rowActions(doc)} />
                </div>
                <div className="flex items-center justify-between gap-3 mt-2">
                  <div className="flex items-center gap-1.5">
                    <StatusDropdown doc={doc} onUpdate={s => changeStatus(doc, s)}/>
                    {updateStatus.isPending && updateStatus.variables?.id === doc.id && <Spinner size={13}/>}
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-gray-800 text-sm tabular-nums whitespace-nowrap">{fmt(doc.totalAmount,doc.currency)}</p>
                    <p className="text-[11px] text-gray-400 whitespace-nowrap">
                      {new Date(doc.issueDate).toLocaleDateString('en-GB')}
                      {(doc.dueDate||doc.validUntil) && <> → {new Date(doc.dueDate||doc.validUntil).toLocaleDateString('en-GB')}</>}
                    </p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <table className="hidden md:table w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-100">
                <tr>
                  <th className="text-left px-3 py-3 text-[11px] font-bold text-gray-400 uppercase tracking-wide whitespace-nowrap">#</th>
                  <th className="text-left px-3 py-3 text-[11px] font-bold text-gray-400 uppercase tracking-wide whitespace-nowrap">Client</th>
                  <th className="hidden xl:table-cell text-left px-3 py-3 text-[11px] font-bold text-gray-400 uppercase tracking-wide whitespace-nowrap">Issue Date</th>
                  <th className="hidden lg:table-cell text-left px-3 py-3 text-[11px] font-bold text-gray-400 uppercase tracking-wide whitespace-nowrap">Due / Valid</th>
                  <th className="text-right px-3 py-3 text-[11px] font-bold text-gray-400 uppercase tracking-wide whitespace-nowrap">Amount</th>
                  <th className="hidden 2xl:table-cell text-right px-3 py-3 text-[11px] font-bold text-gray-400 uppercase tracking-wide whitespace-nowrap">Paid</th>
                  <th className="hidden xl:table-cell text-right px-3 py-3 text-[11px] font-bold text-gray-400 uppercase tracking-wide whitespace-nowrap">Balance</th>
                  <th className="text-left px-3 py-3 text-[11px] font-bold text-gray-400 uppercase tracking-wide whitespace-nowrap">Status</th>
                  <th className="px-3 py-3"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {docs.map((doc:any) => {
                  const due = doc.dueDate||doc.validUntil;
                  const dueCls = doc.dueDate&&new Date(doc.dueDate)<new Date()&&!['PAID','CANCELLED','DRAFT'].includes(doc.status)&&doc.docType==='INVOICE'?'text-red-500 font-semibold':'text-gray-400';
                  const isInv = doc.docType==='INVOICE';
                  const showBal = isInv && !['DRAFT','CANCELLED'].includes(doc.status);
                  return (
                  <tr key={doc.id} className="border-b border-gray-50 hover:bg-gray-50 transition-colors">
                    <td className="px-3 py-3 whitespace-nowrap align-top">
                      <div className="font-mono text-xs font-bold text-gray-600">{doc.invoiceNo}</div>
                      <span className={`inline-block mt-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        doc.docType==='INVOICE'?'bg-indigo-100 text-indigo-700':
                        doc.docType==='PROFORMA_INVOICE'?'bg-blue-100 text-blue-700':'bg-amber-100 text-amber-700'}`}>
                        {DOC_SHORT[doc.docType]||doc.docType}
                      </span>
                    </td>
                    <td className="px-3 py-3 max-w-0 w-full align-top">
                      <div className="font-semibold text-gray-800 truncate" title={doc.client?.companyName}>{doc.client?.companyName}</div>
                      <div className="text-xs text-gray-400 truncate" title={doc.subject||undefined}>{doc.subject||'—'}</div>
                      <div className="lg:hidden text-[11px] text-gray-400 truncate">
                        {new Date(doc.issueDate).toLocaleDateString('en-GB')}
                        {due && <> → <span className={dueCls}>{new Date(due).toLocaleDateString('en-GB')}</span></>}
                      </div>
                      <div className="hidden lg:block xl:hidden text-[11px] text-gray-400 truncate">
                        Issued {new Date(doc.issueDate).toLocaleDateString('en-GB')}
                      </div>
                    </td>
                    <td className="hidden xl:table-cell px-3 py-3 text-xs text-gray-400 whitespace-nowrap align-top tabular-nums">
                      {new Date(doc.issueDate).toLocaleDateString('en-GB')}
                    </td>
                    <td className="hidden lg:table-cell px-3 py-3 text-xs whitespace-nowrap align-top tabular-nums">
                      {due ? (
                        <span className={dueCls}>
                          {new Date(due).toLocaleDateString('en-GB')}
                        </span>
                      ) : '—'}
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap align-top tabular-nums">
                      <div className="font-bold text-gray-800">{fmt(doc.totalAmount,doc.currency)}</div>
                      {isInv && (doc.amountPaid||0) > 0 && (
                        <div className="2xl:hidden text-[11px] text-emerald-600 font-semibold">Paid {fmt(doc.amountPaid,doc.currency)}</div>
                      )}
                      {showBal && invoiceBalance(doc) > 0.005 && (
                        <div className={`xl:hidden text-[11px] font-bold ${doc.status==='OVERDUE'?'text-red-500':'text-gray-500'}`}>Balance {fmt(invoiceBalance(doc),doc.currency)}</div>
                      )}
                    </td>
                    <td className="hidden 2xl:table-cell px-3 py-3 text-right text-xs whitespace-nowrap text-emerald-600 font-semibold align-top tabular-nums">
                      {isInv && (doc.amountPaid||0) > 0 ? fmt(doc.amountPaid,doc.currency) : <span className="text-gray-300">—</span>}
                    </td>
                    <td className="hidden xl:table-cell px-3 py-3 text-right text-xs whitespace-nowrap font-bold align-top tabular-nums">
                      {showBal
                        ? (invoiceBalance(doc) > 0.005
                          ? <span className={doc.status==='OVERDUE'?'text-red-500':'text-gray-800'}>{fmt(invoiceBalance(doc),doc.currency)}</span>
                          : <span className="text-gray-300">0.00</span>)
                        : <span className="text-gray-300">—</span>}
                    </td>
                    <td className="px-3 py-3 align-top">
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <StatusDropdown doc={doc} onUpdate={s => changeStatus(doc, s)}/>
                        {updateStatus.isPending && updateStatus.variables?.id === doc.id && <Spinner size={13}/>}
                      </div>
                    </td>
                    <td className="px-3 py-3 align-top">
                      <div className="flex items-center justify-end gap-0.5">
                        <button onClick={() => router.push(`/admin/crm/invoices/${doc.id}`)}
                          title="View" className="p-1.5 hover:bg-indigo-50 rounded-lg text-indigo-400"><Eye size={13}/></button>
                        <RowActionsMenu actions={rowActions(doc).slice(1)} />
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          {total > 30 && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-gray-50">
              <p className="text-xs text-gray-400">Showing {(page-1)*30+1}–{Math.min(page*30,total)} of {total}</p>
              <div className="flex items-center gap-2">
                <button onClick={() => setPage(p=>Math.max(1,p-1))} disabled={page===1}
                  className="px-3 py-1.5 text-xs font-semibold border border-gray-200 rounded-lg disabled:opacity-40 hover:bg-gray-50">Prev</button>
                <span className="text-xs text-gray-500">Page {page}</span>
                <button onClick={() => setPage(p=>p+1)} disabled={page*30>=total}
                  className="px-3 py-1.5 text-xs font-semibold border border-gray-200 rounded-lg disabled:opacity-40 hover:bg-gray-50">Next</button>
              </div>
            </div>
          )}
        </div>
      )}
      </LoadingOverlay>
      <RecordPaymentModal invoice={payingDoc} fullBalance onClose={() => setPayingDoc(null)} />
    </div>
  );
}
