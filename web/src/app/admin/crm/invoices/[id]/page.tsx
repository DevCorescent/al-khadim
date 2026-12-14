'use client';
import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { PageSkeleton, Spinner } from '@/components/ui/Loaders';
import {
  ArrowLeft, ChevronRight, Edit2, Copy, Trash2, Printer,
  Mail, CheckCircle2, AlertCircle, Repeat, Wallet,
} from 'lucide-react';
import { buildPrintHTML } from '../_components/printEngine';
import RecordPaymentModal from '../_components/RecordPaymentModal';
import InvoiceAccountsPanel from '../_components/InvoiceAccountsPanel';
import PrintPreview from '../_components/PrintPreview';
import DownloadMenu from '../_components/DownloadMenu';

/** API invoice → print-engine input. */
function printable(doc: any) {
  return {
    ...doc,
    items: doc.items || [],
    dateFormat: doc.designOptions?.dateFormat || doc.dateFormat || 'DD/MM/YYYY',
    issueDate: doc.issueDate ? doc.issueDate.split('T')[0] : '',
    dueDate:   doc.dueDate   ? doc.dueDate.split('T')[0]   : '',
    validUntil:doc.validUntil? doc.validUntil.split('T')[0]: '',
  };
}

const STATUS_COLORS: Record<string,string> = {
  DRAFT:'bg-gray-100 text-gray-500', SENT:'bg-blue-100 text-blue-700',
  PAID:'bg-emerald-100 text-emerald-700', OVERDUE:'bg-red-100 text-red-600',
  PARTIALLY_PAID:'bg-amber-100 text-amber-700', CANCELLED:'bg-gray-100 text-gray-400', ACCEPTED:'bg-teal-100 text-teal-700',
  REJECTED:'bg-red-100 text-red-700', PENDING:'bg-amber-100 text-amber-700',
};
const DOC_LABELS: Record<string,string> = { INVOICE:'INVOICE', PROFORMA_INVOICE:'PROFORMA INVOICE', QUOTATION:'QUOTATION' };
const fmtN = (n: number, cur = 'AED') =>
  `${cur} ${(n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}`;

export default function InvoiceViewPage() {
  const { id }   = useParams<{ id: string }>();
  const router   = useRouter();
  const qc       = useQueryClient();

  const { data: doc, isLoading } = useQuery({
    queryKey: ['invoice', id],
    queryFn: () => api.get(`/invoices/${id}`).then(r => r.data),
  });

  function handlePrint() {
    if (!doc) return;
    const html = buildPrintHTML(printable(doc));
    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) { toast.error('Allow pop-ups for this site to print or save the PDF'); return; }
    win.document.write(html);
    win.document.close();
    // Print once images (the logo) have loaded, or after 3s at most.
    const images = Array.from(win.document.images);
    const loaded = Promise.all(images.map(img => img.complete ? null : new Promise(r => { img.onload = img.onerror = r; })));
    Promise.race([loaded, new Promise(r => setTimeout(r, 3000))])
      .then(() => setTimeout(() => { win.focus(); win.print(); }, 200));
  }

  const [payOpen, setPayOpen] = useState<null | 'full' | 'part'>(null);

  const del = useMutation({
    mutationFn: () => api.delete(`/invoices/${id}`),
    onSuccess: () => { toast.success('Deleted'); router.push('/admin/crm/invoices'); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to delete'),
  });

  const updateStatus = useMutation({
    mutationFn: ({ status }: { status: string }) => api.put(`/invoices/${id}`, { status }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['invoice', id] });
      qc.invalidateQueries({ queryKey: ['invoices'] });
      toast.success('Status updated');
    },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to update status'),
  });

  const duplicate = useMutation({
    mutationFn: () => api.post(`/invoices/${id}/duplicate`).then(r => r.data),
    onSuccess: (d: any) => { router.push(`/admin/crm/invoices/${d.id}/edit`); toast.success('Duplicated'); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to duplicate'),
  });

  if (isLoading) return <div className="p-4 sm:p-6"><PageSkeleton variant="detail" /></div>;
  if (!doc) return <p className="p-8 text-red-500">Document not found.</p>;

  const items     = doc.items || [];
  const docLabel  = DOC_LABELS[doc.docType] || doc.docType;
  const isTaxInvoice = doc.docType === 'INVOICE';
  const isOverdue = isTaxInvoice && doc.status !== 'OVERDUE' && doc.dueDate && new Date(doc.dueDate) < new Date()
    && !['PAID', 'DRAFT', 'CANCELLED'].includes(doc.status) && (doc.balanceDue ?? 0) > 0.005;

  return (
    <div className="min-h-screen">
      {/* Action bar */}
      <div data-tour="invoice-action-bar" className="bg-white border-b border-gray-100 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 shadow-sm sticky top-0 z-10">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <button onClick={() => router.push('/admin/crm/invoices')}
            className="w-8 h-8 flex items-center justify-center rounded-xl border border-gray-200 hover:bg-gray-50">
            <ArrowLeft size={15} className="text-gray-500"/>
          </button>
          <div className="flex items-center gap-1.5 text-sm text-gray-400">
            <Link href="/admin/crm/invoices" className="hover:text-gray-600">Documents</Link>
            <ChevronRight size={12}/>
            <span className="text-gray-700 font-bold font-mono">{doc.invoiceNo}</span>
          </div>
          <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${STATUS_COLORS[doc.status]||'bg-gray-100 text-gray-500'}`}>
            {doc.status.replace('_', ' ')}
          </span>
          {isOverdue && <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-red-100 text-red-600 flex items-center gap-1"><AlertCircle size={9}/> OVERDUE</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Quick status actions */}
          {doc.status === 'DRAFT' && (
            <button data-tour="invoice-mark-sent" onClick={() => updateStatus.mutate({ status: 'SENT' })} disabled={updateStatus.isPending}
              className="flex items-center gap-1.5 text-xs font-bold text-blue-600 bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-xl hover:bg-blue-100 transition-colors disabled:opacity-60">
              {updateStatus.isPending ? <Spinner size={12}/> : <Mail size={12}/>} Mark Sent
            </button>
          )}
          {isTaxInvoice && ['SENT','OVERDUE','PARTIALLY_PAID'].includes(doc.status) && (
            <>
              <button data-tour="invoice-record-payment" onClick={() => setPayOpen('part')}
                className="flex items-center gap-1.5 text-xs font-bold text-gray-600 border border-gray-200 bg-white px-3 py-1.5 rounded-xl hover:bg-gray-50 transition-colors">
                <Wallet size={12}/> Record Payment
              </button>
              <button data-tour="invoice-mark-paid" onClick={() => setPayOpen('full')}
                className="flex items-center gap-1.5 text-xs font-bold text-emerald-600 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl hover:bg-emerald-100 transition-colors">
                <CheckCircle2 size={12}/> Mark Paid
              </button>
            </>
          )}
          {isTaxInvoice && (doc.recurring ? (
            <Link href="/admin/finance/recurring" title={doc.recurring.name}
              className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-xl hover:bg-amber-100 transition-colors">
              <Repeat size={12}/> Recurring
            </Link>
          ) : (
            <Link href={`/admin/finance/recurring?sourceInvoiceId=${doc.id}`}
              className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 border border-gray-200 bg-white px-3 py-1.5 rounded-xl hover:bg-gray-50 transition-colors">
              <Repeat size={12}/> Make Recurring
            </Link>
          ))}
          <button data-tour="invoice-print" onClick={handlePrint}
            className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 border border-gray-200 bg-white px-3 py-1.5 rounded-xl hover:bg-gray-50 transition-colors">
            <Printer size={12}/> Print
          </button>
          <DownloadMenu getInvoice={() => (doc ? printable(doc) : null)} />
          <button onClick={() => duplicate.mutate()} disabled={duplicate.isPending}
            className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 border border-gray-200 bg-white px-3 py-1.5 rounded-xl hover:bg-gray-50 transition-colors disabled:opacity-60">
            {duplicate.isPending ? <Spinner size={12}/> : <Copy size={12}/>} Duplicate
          </button>
          <button data-tour="invoice-edit" onClick={() => router.push(`/admin/crm/invoices/${id}/edit`)}
            className="flex items-center gap-1.5 text-xs font-bold text-white bg-primary-400 hover:bg-primary-500 px-3 py-1.5 rounded-xl transition-colors">
            <Edit2 size={12}/> Edit
          </button>
          <button onClick={() => { if(confirm('Delete this document?')) del.mutate(); }} disabled={del.isPending}
            className="p-1.5 hover:bg-red-50 rounded-xl text-red-400 border border-transparent hover:border-red-200 transition-colors disabled:opacity-60">
            {del.isPending ? <Spinner size={14}/> : <Trash2 size={14}/>}
          </button>
        </div>
      </div>

      {/* Document — the real print output, so what you see is exactly what prints */}
      <div className="w-full p-4 sm:p-6">
        <div data-tour="invoice-preview" className="max-w-[880px] mx-auto">
          <PrintPreview invoice={printable(doc)} />
        </div>

        {isTaxInvoice && <InvoiceAccountsPanel doc={doc} onRecordPayment={() => setPayOpen('part')} />}

        {/* Client link */}
        {doc.client && (
          <div className="max-w-[880px] mx-auto mt-4 flex items-center justify-between bg-white rounded-xl border border-gray-100 shadow-sm px-4 py-3">
            <span className="text-sm text-gray-500">Client: <span className="font-semibold text-gray-800">{doc.client.companyName}</span></span>
            <Link href={`/admin/crm/clients/${doc.clientId}`}
              className="text-xs font-bold text-primary-500 hover:underline">View Client Profile →</Link>
          </div>
        )}
      </div>
      <RecordPaymentModal invoice={payOpen ? doc : null} fullBalance={payOpen === 'full'} onClose={() => setPayOpen(null)} />
    </div>
  );
}
