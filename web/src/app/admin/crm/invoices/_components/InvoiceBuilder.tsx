'use client';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';
import { useCurrency } from '@/lib/useSettings';
import toast from 'react-hot-toast';
import MarkPaidModal from './MarkPaidModal';
import PrintPreview from './PrintPreview';
import DesignOptionsPanel from './DesignOptionsPanel';
import { Spinner } from '@/components/ui/Loaders';
import { formatInvoiceNumber, normalizeDesign } from '@/lib/invoiceDesign';
import { Plus, Trash2, ChevronDown, Save, Eye, ArrowLeft, Info, RefreshCw, Palette, CheckSquare, ImagePlus, LayoutTemplate, BookmarkPlus } from 'lucide-react';

/* ─── Currency data ──────────────────────────────────────────── */
const CURRENCIES = [
  { code:'USD', symbol:'$',  name:'US Dollar' },
  { code:'EUR', symbol:'€',  name:'Euro' },
  { code:'GBP', symbol:'£',  name:'British Pound' },
  { code:'AED', symbol:'د.إ', name:'UAE Dirham' },
  { code:'SAR', symbol:'ر.س', name:'Saudi Riyal' },
  { code:'QAR', symbol:'ر.ق', name:'Qatari Riyal' },
  { code:'KWD', symbol:'د.ك', name:'Kuwaiti Dinar' },
  { code:'BHD', symbol:'.د.ب', name:'Bahraini Dinar' },
  { code:'OMR', symbol:'ر.ع.', name:'Omani Rial' },
  { code:'INR', symbol:'₹',  name:'Indian Rupee' },
  { code:'PKR', symbol:'₨',  name:'Pakistani Rupee' },
  { code:'BDT', symbol:'৳',  name:'Bangladeshi Taka' },
  { code:'LKR', symbol:'Rs', name:'Sri Lankan Rupee' },
  { code:'NPR', symbol:'Rs', name:'Nepalese Rupee' },
  { code:'PHP', symbol:'₱',  name:'Philippine Peso' },
  { code:'MYR', symbol:'RM', name:'Malaysian Ringgit' },
  { code:'SGD', symbol:'S$', name:'Singapore Dollar' },
  { code:'IDR', symbol:'Rp', name:'Indonesian Rupiah' },
  { code:'THB', symbol:'฿',  name:'Thai Baht' },
  { code:'CNY', symbol:'¥',  name:'Chinese Yuan' },
  { code:'JPY', symbol:'¥',  name:'Japanese Yen' },
  { code:'KRW', symbol:'₩',  name:'South Korean Won' },
  { code:'AUD', symbol:'A$', name:'Australian Dollar' },
  { code:'CAD', symbol:'C$', name:'Canadian Dollar' },
  { code:'NZD', symbol:'NZ$', name:'New Zealand Dollar' },
  { code:'CHF', symbol:'Fr', name:'Swiss Franc' },
  { code:'ZAR', symbol:'R',  name:'South African Rand' },
  { code:'NGN', symbol:'₦',  name:'Nigerian Naira' },
  { code:'KES', symbol:'KSh', name:'Kenyan Shilling' },
  { code:'EGP', symbol:'E£', name:'Egyptian Pound' },
  { code:'TRY', symbol:'₺',  name:'Turkish Lira' },
  { code:'BRL', symbol:'R$', name:'Brazilian Real' },
  { code:'MXN', symbol:'$',  name:'Mexican Peso' },
  { code:'ARS', symbol:'$',  name:'Argentine Peso' },
  { code:'CLP', symbol:'$',  name:'Chilean Peso' },
  { code:'COP', symbol:'$',  name:'Colombian Peso' },
];

const TAX_LABELS = ['VAT','GST','HST','PST','Sales Tax','Service Tax','Withholding Tax','No Tax'];

const PAYMENT_METHODS = [
  { value:'BANK_TRANSFER', label:'Bank Transfer' },
  { value:'CHEQUE',        label:'Cheque' },
  { value:'CASH',          label:'Cash' },
  { value:'ONLINE',        label:'Online Payment' },
  { value:'CARD',          label:'Credit / Debit Card' },
  { value:'CRYPTO',        label:'Cryptocurrency' },
  { value:'OTHER',         label:'Other' },
];

const DATE_FORMATS = ['DD/MM/YYYY','DD-MM-YYYY','MM/DD/YYYY','YYYY-MM-DD','DD MMM YYYY'];
const PAYMENT_TERMS = ['Immediately','Due on receipt','Net 7','Net 15','Net 30','Net 45','Net 60'];

const TEMPLATES = [
  { key:'letterhead', label:'Letterhead', desc:'Tax invoice on your letterhead: bordered table, amount in words, stamp' },
  { key:'classic',    label:'Classic',    desc:'Traditional header with ruled lines' },
  { key:'modern',     label:'Modern',     desc:'Bold gradient header with card sections' },
  { key:'minimal',    label:'Minimal',    desc:'Clean typography, no background fills' },
  { key:'corporate',  label:'Corporate',  desc:'Color bar header with structured layout' },
];

const FONT_FAMILIES = [
  { value:'helvetica', label:'Helvetica / Arial' },
  { value:'georgia',   label:'Georgia (Serif)' },
  { value:'courier',   label:'Courier (Mono)' },
  { value:'trebuchet', label:'Trebuchet MS' },
  { value:'inter',     label:'Inter' },
  { value:'calibri',   label:'Calibri (office documents)' },
];

const TABLE_STYLES = [
  { value:'striped',  label:'Striped rows' },
  { value:'bordered', label:'Bordered cells' },
  { value:'minimal',  label:'Minimal lines' },
  { value:'clean',    label:'Clean (no lines)' },
];

const LOGO_SHAPES = [
  { value:'rounded', label:'Rounded' },
  { value:'circle',  label:'Circle' },
  { value:'square',  label:'Square' },
];

const WATERMARK_PRESETS = ['','PAID','DRAFT','CONFIDENTIAL','VOID','APPROVED','SAMPLE'];

const PRESET_COLORS = [
  '#102638','#081520','#2F4B66','#5F7891','#C3A16A','#8A6D42',
  '#D2B88C','#E0CEAE','#F7F5F0','#9AACBE','#1B2F45','#5B6878',
];

/* ─── types ──────────────────────────────────────────────────── */
interface Item { id?: string; description: string; qty: number; unit: string; unitPrice: number; total: number; fromDate?: string; toDate?: string; }
interface FormState {
  docType: string; clientId: string; subject: string; status: string;
  currency: string; dateFormat: string;
  issueDate: string; dueDate: string; validUntil: string;
  fromName: string; fromAddress: string; fromEmail: string; fromPhone: string;
  fromTaxNo: string; fromRegNo: string;
  billingName: string; billingAddress: string; billingEmail: string; billingPhone: string; billingHsnSac: string;
  billingTaxNo: string; paymentTerms: string; fromWebsite: string; fromEmailAlt: string;
  bankAccountName: string; bankBranch: string;
  designOptions: any;
  discount: number; discountType: string; taxRate: number; taxLabel: string;
  paymentMethod: string; paymentRef: string;
  bankName: string; bankAccount: string; bankIBAN: string; bankSwift: string;
  bankRoutingNo: string; bankSortCode: string;
  terms: string; notes: string; description: string;
  items: Item[];
  // Design
  template: string; primaryColor: string; accentColor: string; fontFamily: string;
  logoText: string; logoUrl: string; logoShape: string; tableStyle: string;
  watermark: string; watermarkOpacity: number;
  showHeader: boolean; showFooter: boolean; showSignature: boolean; footerText: string;
}

const DOC_LABELS: Record<string,string> = { INVOICE:'Invoice', PROFORMA_INVOICE:'Proforma Invoice', QUOTATION:'Quotation' };

const BLANK: FormState = {
  docType:'INVOICE', clientId:'', subject:'', status:'DRAFT',
  currency:'AED', dateFormat:'DD/MM/YYYY',
  issueDate: new Date().toISOString().split('T')[0],
  dueDate:'', validUntil:'',
  fromName:'', fromAddress:'', fromEmail:'', fromPhone:'', fromTaxNo:'', fromRegNo:'',
  billingName:'', billingAddress:'', billingEmail:'', billingPhone:'', billingHsnSac:'',
  billingTaxNo:'', paymentTerms:'', fromWebsite:'', fromEmailAlt:'', bankAccountName:'', bankBranch:'',
  designOptions: null,
  discount:0, discountType:'FIXED', taxRate:0, taxLabel:'VAT',
  paymentMethod:'BANK_TRANSFER', paymentRef:'',
  bankName:'', bankAccount:'', bankIBAN:'', bankSwift:'', bankRoutingNo:'', bankSortCode:'',
  terms:'Payment is due within 30 days of invoice date.\nPlease make payment via bank transfer to the details provided.',
  notes:'', description:'',
  items:[{ description:'', qty:1, unit:'', unitPrice:0, total:0 }],
  // Design defaults
  template:'classic', primaryColor:'#102638', accentColor:'#ffffff', fontFamily:'helvetica',
  logoText:'', logoUrl:'', logoShape:'rounded', tableStyle:'striped',
  watermark:'', watermarkOpacity:12,
  showHeader:true, showFooter:true, showSignature:false, footerText:'',
};

function calcTotals(items: Item[], discount: number, discountType: string, taxRate: number) {
  const subtotal = items.reduce((s,i) => s + (Number(i.qty)||0) * (Number(i.unitPrice)||0), 0);
  const discAmt  = discountType === 'PERCENT' ? subtotal * (discount/100) : Number(discount)||0;
  const taxable  = Math.max(0, subtotal - discAmt);
  const taxAmt   = taxable * ((Number(taxRate)||0)/100);
  return { subtotal, discAmt, taxAmt, total: taxable + taxAmt };
}

function fmtDate(iso: string, fmt: string) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const dd = String(d.getDate()).padStart(2,'0');
  const mm = String(d.getMonth()+1).padStart(2,'0');
  const yyyy = String(d.getFullYear());
  const mon = d.toLocaleString('default',{month:'short'});
  return fmt.replace('DD',dd).replace('MMM',mon).replace('MM',mm).replace('YYYY',yyyy);
}

function isDark(hex: string) {
  const h = hex.replace('#','');
  const r = parseInt(h.slice(0,2),16), g = parseInt(h.slice(2,4),16), b = parseInt(h.slice(4,6),16);
  return (r*299+g*587+b*114)/1000 < 128;
}

/* ─── component ──────────────────────────────────────────────── */
/**
 * The API stores `discount` as the computed AMOUNT even for PERCENT discounts, so convert it back
 * to a percentage of the subtotal when loading a PERCENT invoice into the form.
 */
function loadDiscount(existing: any): number {
  const stored = Number(existing.discount) || 0;
  if (existing.discountType !== 'PERCENT' || !stored) return stored;
  const subtotal = Number(existing.subtotal)
    || (existing.items || []).reduce((s: number, i: any) => s + (Number(i.qty) || 0) * (Number(i.unitPrice) || 0), 0);
  if (!subtotal) return 0;
  return Math.round((stored / subtotal) * 100 * 10000) / 10000;
}

/** Form fields a saved template carries. Never client, dates, status or billing (those are per invoice). */
const TEMPLATE_KEYS = [
  'docType', 'currency', 'dateFormat', 'subject', 'description',
  'fromName', 'fromAddress', 'fromEmail', 'fromPhone', 'fromTaxNo', 'fromRegNo', 'fromWebsite', 'fromEmailAlt',
  'discount', 'discountType', 'taxRate', 'taxLabel', 'paymentMethod', 'paymentRef', 'paymentTerms',
  'bankName', 'bankAccount', 'bankIBAN', 'bankSwift', 'bankRoutingNo', 'bankSortCode', 'bankAccountName', 'bankBranch',
  'terms', 'notes',
  'template', 'primaryColor', 'accentColor', 'fontFamily', 'logoText', 'logoUrl', 'logoShape', 'tableStyle',
  'watermark', 'watermarkOpacity', 'showHeader', 'showFooter', 'showSignature', 'footerText',
  'designOptions',
] as const;

function applyTemplate(f: FormState, data: any, { keepDocType = false } = {}): FormState {
  const next: any = { ...f };
  for (const k of TEMPLATE_KEYS) {
    if (keepDocType && k === 'docType') continue;
    if (data[k] !== undefined && data[k] !== null) next[k] = k === 'designOptions' ? JSON.parse(JSON.stringify(data[k])) : data[k];
  }
  if (Array.isArray(data.items) && data.items.length) {
    next.items = data.items.map((i: any) => ({
      description: i.description, qty: i.qty || 1, unit: i.unit || '', unitPrice: i.unitPrice || 0,
      total: (i.qty || 1) * (i.unitPrice || 0),
    }));
  }
  return next;
}

/**
 * `templateMode` turns the builder into the template studio: no client,
 * number, dates or status; saving writes an invoice template instead.
 */
export default function InvoiceBuilder({ existing, defaultType = 'INVOICE', defaultClientId = '', templateId = '', templateMode }: {
  existing?: any; defaultType?: string; defaultClientId?: string; templateId?: string;
  templateMode?: { template: any | null };
}) {
  const isTemplate = !!templateMode;
  const router  = useRouter();
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<'details'|'from'|'billing'|'payment'|'design'>('details');

  const init = useCallback((): FormState => {
    if (templateMode) {
      const t = templateMode.template;
      return t ? applyTemplate({ ...BLANK, items: [] }, t.data || {}) : { ...BLANK, taxRate: 5, items: [] };
    }
    if (!existing) return { ...BLANK, docType: defaultType, clientId: defaultClientId };
    return {
      docType:       existing.docType       || defaultType,
      clientId:      existing.clientId      || '',
      subject:       existing.subject       || '',
      status:        existing.status        || 'DRAFT',
      currency:      existing.currency      || BLANK.currency,
      dateFormat:    existing.designOptions?.dateFormat || existing.dateFormat || 'DD/MM/YYYY',
      issueDate:     existing.issueDate     ? existing.issueDate.split('T')[0]   : BLANK.issueDate,
      dueDate:       existing.dueDate       ? existing.dueDate.split('T')[0]     : '',
      validUntil:    existing.validUntil    ? existing.validUntil.split('T')[0]  : '',
      fromName:      existing.fromName      || '',
      fromAddress:   existing.fromAddress   || '',
      fromEmail:     existing.fromEmail     || '',
      fromPhone:     existing.fromPhone     || '',
      fromTaxNo:     existing.fromTaxNo     || '',
      fromRegNo:     existing.fromRegNo     || '',
      billingName:   existing.billingName   || existing.client?.companyName || '',
      billingAddress:existing.billingAddress|| [existing.client?.address, existing.client?.city, existing.client?.country].filter(Boolean).join(', ') || '',
      billingEmail:  existing.billingEmail  || existing.client?.email || '',
      billingPhone:  existing.billingPhone  || existing.client?.phone || '',
      billingHsnSac: existing.billingHsnSac || existing.client?.hsnSac || '',
      billingTaxNo:  existing.billingTaxNo  || '',
      paymentTerms:  existing.paymentTerms  || '',
      fromWebsite:   existing.fromWebsite   || '',
      fromEmailAlt:  existing.fromEmailAlt  || '',
      bankAccountName: existing.bankAccountName || '',
      bankBranch:    existing.bankBranch    || '',
      designOptions: existing.designOptions || null,
      discount:      loadDiscount(existing),
      discountType:  existing.discountType  || 'FIXED',
      taxRate:       existing.taxRate       ?? 0,
      taxLabel:      existing.taxLabel      || 'VAT',
      paymentMethod: existing.paymentMethod || 'BANK_TRANSFER',
      paymentRef:    existing.paymentRef    || '',
      bankName:      existing.bankName      || '',
      bankAccount:   existing.bankAccount   || '',
      bankIBAN:      existing.bankIBAN      || '',
      bankSwift:     existing.bankSwift     || '',
      bankRoutingNo: existing.bankRoutingNo || '',
      bankSortCode:  existing.bankSortCode  || '',
      terms:         existing.terms         || BLANK.terms,
      notes:         existing.notes         || '',
      description:   existing.description   || '',
      items: (existing.items?.length > 0)
        ? existing.items.map((i: any) => ({ ...i, qty:i.qty||1, unitPrice:i.unitPrice||0, total:(i.qty||1)*(i.unitPrice||0),
            fromDate: i.fromDate ? String(i.fromDate).split('T')[0] : '', toDate: i.toDate ? String(i.toDate).split('T')[0] : '' }))
        : BLANK.items,
      // Design
      template:        existing.template        || 'classic',
      primaryColor:    existing.primaryColor    || '#6366f1',
      accentColor:     existing.accentColor     || '#ffffff',
      fontFamily:      existing.fontFamily      || 'helvetica',
      logoText:        existing.logoText        || '',
      logoUrl:         existing.logoUrl         || '',
      logoShape:       existing.logoShape       || 'rounded',
      tableStyle:      existing.tableStyle      || 'striped',
      watermark:       existing.watermark       || '',
      watermarkOpacity:existing.watermarkOpacity ?? 12,
      showHeader:      existing.showHeader      ?? true,
      showFooter:      existing.showFooter      ?? true,
      showSignature:   existing.showSignature   ?? false,
      footerText:      existing.footerText      || '',
    };
  }, [existing, defaultType, defaultClientId, templateMode?.template?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const [form, setForm] = useState<FormState>(init);
  useEffect(() => { setForm(init()); }, [init]);

  // New documents start in the company currency (Settings → General). Only replaces the
  // built-in default, so a currency picked by the user or set by a template is kept.
  const companyCurrency = useCurrency();
  useEffect(() => {
    if (existing || templateMode?.template) return;
    setForm(f => (f.currency === BLANK.currency && companyCurrency !== f.currency ? { ...f, currency: companyCurrency } : f));
  }, [companyCurrency, existing, templateMode?.template]);

  const set = (field: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>) =>
    setForm(f => ({ ...f, [field]: e.target.value }));

  const setVal = (field: keyof FormState, value: any) =>
    setForm(f => ({ ...f, [field]: value }));

  const qc = useQueryClient();
  const { data: templates = [], isLoading: templatesLoading } = useQuery({
    queryKey: ['invoice-templates'],
    queryFn: () => api.get('/invoice-templates').then(r => r.data as any[]),
  });
  const [templateName, setTemplateName] = useState('');
  // New documents start from ?template=<id>, else the default template (once).
  const templateApplied = useRef(false);
  useEffect(() => {
    if (existing || isTemplate || templateApplied.current || !templates.length) return;
    const tpl = templates.find((t: any) => t.id === templateId) || templates.find((t: any) => t.isDefault);
    templateApplied.current = true;
    if (!tpl) return;
    // An explicit ?type= wins over the template's document type.
    setForm(f => applyTemplate(f, tpl.data, { keepDocType: !templateId }));
    setTemplateName(tpl.name);
  }, [existing, templates, templateId]);

  function applySavedTemplate(id: string) {
    const tpl = templates.find((t: any) => t.id === id);
    if (!tpl) return;
    if (existing && !confirm(`Apply "${tpl.name}"? It replaces sender, bank, terms and design on this ${DOC_LABELS[form.docType] || 'document'}${tpl.data.items?.length ? ', and its line items' : ''}.`)) return;
    setForm(f => applyTemplate(f, tpl.data, { keepDocType: !!existing }));
    setTemplateName(tpl.name);
    toast.success(`Template "${tpl.name}" applied`);
  }

  const [tplModal, setTplModal] = useState(false);
  const [tplForm, setTplForm] = useState({ name: '', description: '', includeItems: false, isDefault: false });
  const [tplSaving, setTplSaving] = useState(false);
  async function saveAsTemplate() {
    setTplSaving(true);
    try {
      const data: any = {};
      for (const k of TEMPLATE_KEYS) data[k] = (form as any)[k];
      if (tplForm.includeItems) data.items = form.items.filter(i => i.description.trim());
      await api.post('/invoice-templates', { name: tplForm.name, description: tplForm.description, isDefault: tplForm.isDefault, data });
      qc.invalidateQueries({ queryKey: ['invoice-templates'] });
      toast.success(`Saved as template "${tplForm.name.trim()}"`);
      setTemplateName(tplForm.name.trim());
      setTplModal(false);
      setTplForm({ name: '', description: '', includeItems: false, isDefault: false });
    } catch (e: any) {
      toast.error(e.response?.data?.error || 'Could not save the template');
    } finally {
      setTplSaving(false);
    }
  }

  // The company's default invoice logo, pre-filled on new invoices.
  const { data: logoSettings, refetch: refetchLogo } = useQuery({
    queryKey: ['invoice-logo'],
    queryFn: () => api.get('/invoices/logo').then(r => r.data as { defaultLogoUrl: string | null }),
  });
  useEffect(() => {
    if (!existing && logoSettings?.defaultLogoUrl) {
      setForm(f => (f.logoUrl ? f : { ...f, logoUrl: logoSettings.defaultLogoUrl! }));
    }
  }, [existing, logoSettings?.defaultLogoUrl]);

  const [logoUploading, setLogoUploading] = useState(false);
  async function uploadLogo(file: File, makeDefault: boolean) {
    setLogoUploading(true);
    try {
      const fd = new FormData();
      fd.append('logo', file);
      fd.append('makeDefault', String(makeDefault));
      const { data } = await api.post('/invoices/logo', fd);
      setForm(f => ({ ...f, logoUrl: data.logoUrl }));
      if (makeDefault) refetchLogo();
      toast.success(makeDefault ? 'Logo uploaded and saved as the default for new invoices' : 'Logo uploaded');
    } catch (e: any) {
      toast.error(e.response?.data?.error || 'Logo upload failed');
    } finally {
      setLogoUploading(false);
    }
  }
  const [defaultLogoSaving, setDefaultLogoSaving] = useState(false);
  async function setAsDefault(logoUrl: string | null) {
    setDefaultLogoSaving(true);
    try {
      await api.put('/invoices/logo', { defaultLogoUrl: logoUrl });
      refetchLogo();
      toast.success(logoUrl ? 'Saved as the default logo for new invoices' : 'Default logo removed');
    } catch (e: any) {
      toast.error(e.response?.data?.error || 'Could not update the default logo');
    } finally {
      setDefaultLogoSaving(false);
    }
  }

  const { data: clients = [], isLoading: clientsLoading } = useQuery({
    queryKey: ['clients-list'],
    queryFn: () => api.get('/clients?limit=200').then(r => r.data.data || []),
  });

  useEffect(() => {
    if (!form.clientId) return;
    const c = (clients as any[]).find((cl:any) => cl.id === form.clientId);
    if (!c) return;
    setForm(f => ({
      ...f,
      billingName:    f.billingName    || c.companyName || '',
      billingEmail:   f.billingEmail   || c.email || '',
      billingPhone:   f.billingPhone   || c.phone || '',
      billingHsnSac:  f.billingHsnSac  || c.hsnSac || '',
      billingAddress: f.billingAddress || [c.address, c.city, c.country].filter(Boolean).join(', ') || '',
    }));
  }, [form.clientId, clients]);

  /* ─── items ─── */
  const updateItem = (idx: number, field: keyof Item, val: string|number) => {
    setForm(f => {
      const items = [...f.items];
      const it    = { ...items[idx], [field]: val };
      it.total    = (Number(it.qty)||0) * (Number(it.unitPrice)||0);
      items[idx]  = it;
      return { ...f, items };
    });
  };
  const addItem    = () => setForm(f => ({ ...f, items:[...f.items, { description:'', qty:1, unit:'', unitPrice:0, total:0, fromDate:'', toDate:'' }] }));
  const removeItem = (idx:number) => setForm(f => ({ ...f, items:f.items.filter((_,i)=>i!==idx) }));

  /* ─── totals ─── */
  const { subtotal, discAmt, taxAmt, total } = calcTotals(form.items, Number(form.discount), form.discountType, Number(form.taxRate));
  const fmtN = (n:number) => n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  const fmtC = (n:number) => `${form.currency} ${fmtN(n)}`;

  /* ─── template studio ─── */
  const [tplMeta, setTplMeta] = useState(() => ({
    name: templateMode?.template?.name || '',
    description: templateMode?.template?.description || '',
    isDefault: !!templateMode?.template?.isDefault,
    includeItems: !!templateMode?.template?.data?.items?.length,
  }));
  async function saveTemplateRecord() {
    if (!tplMeta.name.trim()) { toast.error('Give the template a name'); return; }
    setSaving(true);
    try {
      const data: any = {};
      for (const k of TEMPLATE_KEYS) data[k] = (form as any)[k];
      if (tplMeta.includeItems) data.items = form.items.filter(i => i.description.trim());
      const payload = { name: tplMeta.name, description: tplMeta.description, isDefault: tplMeta.isDefault, data };
      const id = templateMode?.template?.id;
      const res = id ? await api.put(`/invoice-templates/${id}`, payload) : await api.post('/invoice-templates', payload);
      qc.invalidateQueries({ queryKey: ['invoice-templates'] });
      toast.success(id ? 'Template saved' : 'Template created');
      if (!id) router.replace(`/admin/crm/invoices/templates/${res.data.id}`);
    } catch (e: any) {
      toast.error(e.response?.data?.error || 'Could not save the template');
    } finally {
      setSaving(false);
    }
  }

  /* ─── save ─── */
  // Saving an existing unpaid document as PAID first asks which bank account received the money.
  const [pendingPaidSave, setPendingPaidSave] = useState<{ andPreview: boolean } | null>(null);

  async function save(andPreview=false, paid?: { accountId?: string }) {
    if (!form.clientId) { toast.error('Please select a client'); return; }
    if (form.items.some(i => !i.description.trim())) { toast.error('All line items need a description'); return; }
    if (existing && !paid && form.status === 'PAID' && !existing.paidDate) {
      setPendingPaidSave({ andPreview });
      return;
    }
    setSaving(true);
    try {
      // The chosen date format travels with the layout options (there is no column for it).
      const body = { ...form, designOptions: { ...normalizeDesign(form.designOptions), dateFormat: form.dateFormat } };
      const res = existing
        ? await api.put(`/invoices/${existing.id}`, paid?.accountId ? { ...body, accountId: paid.accountId } : body)
        : await api.post('/invoices', body);
      setPendingPaidSave(null);
      toast.success(existing ? 'Saved' : 'Created');
      if (andPreview) router.push(`/admin/crm/invoices/${res.data.id}`);
      else if (!existing) router.push(`/admin/crm/invoices/${res.data.id}/edit`);
    } catch (e:any) {
      toast.error(e.response?.data?.error || 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  const TABS = [
    { key:'details' as const,  label:'Document' },
    { key:'from'    as const,  label:'From / Sender' },
    { key:'billing' as const,  label:'Bill To' },
    { key:'payment' as const,  label:'Payment' },
    { key:'design'  as const,  label:'🎨 Design', icon:<Palette size={11}/> },
  ].filter(t => !(isTemplate && t.key === 'billing'));
  const design = normalizeDesign(form.designOptions);
  const showPeriod = form.template === 'letterhead' && design.columns.period;

  const pc = form.primaryColor || '#6366f1';

  // What the preview prints. Templates have no customer or lines yet, so they show sample ones.
  const previewInvoice = useMemo(() => {
    const realItems = form.items.filter(i => i.description.trim());
    const sample = isTemplate && !realItems.length;
    const items = sample
      ? [{ description: 'Sample service — monthly manpower supply', qty: 1, unit: '', unitPrice: 1500, total: 1500 },
         { description: 'Sample service charges', qty: 1, unit: '', unitPrice: 150, total: 150 }]
      : realItems;
    const t = calcTotals(items as Item[], Number(form.discount), form.discountType, Number(form.taxRate));
    const issue = form.issueDate || new Date().toISOString().split('T')[0];
    const invoiceNo = existing?.invoiceNo
      || (design.numberFormat ? formatInvoiceNumber(design.numberFormat, design.numberStart, new Date(issue)) : 'DRAFT');
    return {
      ...form,
      ...(isTemplate && !form.billingName ? {
        billingName: 'Sample Customer LLC', billingAddress: 'Office 1201, Business Bay\nDubai, UAE',
        billingPhone: '+971 4 000 0000', billingTaxNo: '100000000000003',
      } : {}),
      invoiceNo, issueDate: issue, dueDate: form.dueDate || (isTemplate ? issue : ''),
      items, subtotal: t.subtotal, tax: t.taxAmt, totalAmount: t.total,
      discount: Number(form.discount) || 0, taxRate: Number(form.taxRate) || 0,
    };
  }, [form, isTemplate, existing?.invoiceNo, design.numberFormat, design.numberStart]);

  return (
    <div className="min-h-screen bg-gray-50">
      {/* ── Top bar ── */}
      <div className="sticky top-0 z-20 bg-white border-b border-gray-100 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 shadow-sm">
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={() => router.push(isTemplate ? '/admin/crm/invoices/templates' : '/admin/crm/invoices')}
            className="w-8 h-8 flex items-center justify-center rounded-xl border border-gray-200 hover:bg-gray-50 transition-colors">
            <ArrowLeft size={15} className="text-gray-500"/>
          </button>
          {isTemplate ? (
            <div className="min-w-0">
              <input data-tour="template-builder-name" value={tplMeta.name} onChange={e => setTplMeta(m => ({ ...m, name: e.target.value }))} maxLength={100}
                placeholder="Template name" className="text-base font-bold text-gray-900 bg-transparent border-b border-dashed border-gray-300 focus:border-primary-400 outline-none w-64 max-w-full" />
              <input value={tplMeta.description} onChange={e => setTplMeta(m => ({ ...m, description: e.target.value }))} maxLength={500}
                placeholder="Short description (optional)" className="block text-xs text-gray-500 bg-transparent outline-none w-64 max-w-full mt-0.5" />
            </div>
          ) : (
          <div>
            <div className="flex items-center gap-1">
              <select value={form.docType} onChange={set('docType')}
                className="text-base font-bold text-gray-900 bg-transparent border-none outline-none cursor-pointer pr-4 appearance-none">
                <option value="INVOICE">Invoice</option>
                <option value="PROFORMA_INVOICE">Proforma Invoice</option>
                <option value="QUOTATION">Quotation</option>
              </select>
              <ChevronDown size={13} className="text-gray-400 -ml-3 pointer-events-none"/>
            </div>
            <p className="text-xs text-gray-400">{existing ? `Editing ${existing.invoiceNo}` : `New ${DOC_LABELS[form.docType]||'Document'}`}</p>
          </div>
          )}
        </div>
        {isTemplate ? (
          <div className="flex items-center gap-2 flex-wrap justify-end">
            <select value={form.docType} onChange={set('docType')} title="Document type this template creates"
              className="text-sm border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-primary-400/30">
              <option value="INVOICE">Invoice</option>
              <option value="PROFORMA_INVOICE">Proforma Invoice</option>
              <option value="QUOTATION">Quotation</option>
            </select>
            <label className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 border border-gray-200 rounded-xl px-3 py-2 cursor-pointer bg-white">
              <input type="checkbox" checked={tplMeta.includeItems} onChange={e => setTplMeta(m => ({ ...m, includeItems: e.target.checked }))} className="accent-primary-500" />
              Save line items
            </label>
            <label className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 border border-gray-200 rounded-xl px-3 py-2 cursor-pointer bg-white">
              <input type="checkbox" checked={tplMeta.isDefault} onChange={e => setTplMeta(m => ({ ...m, isDefault: e.target.checked }))} className="accent-primary-500" />
              Default for new documents
            </label>
            <button data-tour="template-builder-save" onClick={saveTemplateRecord} disabled={saving}
              className="flex items-center gap-2 bg-primary-400 hover:bg-primary-500 text-white font-bold text-sm px-4 py-2 rounded-xl disabled:opacity-60 shadow-sm">
              {saving ? <Spinner size={14} onDark /> : <Save size={14}/>} {saving ? 'Saving…' : templateMode?.template ? 'Save template' : 'Create template'}
            </button>
          </div>
        ) : (
        <div className="flex flex-wrap items-center gap-2">
          <div data-tour="invoice-builder-use-template" className="relative flex items-center">
            {templatesLoading
              ? <span className="absolute left-3 pointer-events-none flex"><Spinner size={13} /></span>
              : <LayoutTemplate size={13} className="absolute left-3 text-gray-400 pointer-events-none" />}
            <select value="" onChange={e => { if (e.target.value) applySavedTemplate(e.target.value); }} disabled={templatesLoading}
              title={templateName ? `Started from "${templateName}"` : 'Start from a saved template'}
              className="text-sm border border-gray-200 rounded-xl pl-8 pr-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary-400/30 bg-white max-w-[200px]">
              <option value="">{templatesLoading ? 'Loading templates…' : templateName ? `Template: ${templateName}` : templates.length ? 'Use template…' : 'No templates yet'}</option>
              {templates.map((t: any) => <option key={t.id} value={t.id}>{t.name}{t.isDefault ? ' (default)' : ''}</option>)}
            </select>
          </div>
          <button data-tour="invoice-builder-save-as-template" onClick={() => { setTplForm(f => ({ ...f, name: f.name || templateName })); setTplModal(true); }}
            title="Save these settings as a reusable template"
            className="flex items-center gap-1.5 border border-gray-200 bg-white text-gray-700 font-semibold text-sm px-3 py-2 rounded-xl hover:bg-gray-50 transition-colors">
            <BookmarkPlus size={14}/> Save as template
          </button>
          <select data-tour="invoice-builder-status" value={form.status} onChange={set('status')}
            className="text-sm border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary-400/30 bg-white">
            {(form.docType==='QUOTATION'
              ? ['DRAFT','SENT','ACCEPTED','REJECTED','CANCELLED']
              : ['DRAFT','SENT', ...(form.status==='PARTIALLY_PAID'?['PARTIALLY_PAID']:[]), 'PAID','OVERDUE','CANCELLED']
            ).map(s=><option key={s}>{s}</option>)}
          </select>
          <button data-tour="invoice-builder-save" onClick={()=>save(false)} disabled={saving}
            className="flex items-center gap-2 border border-gray-200 bg-white text-gray-700 font-bold text-sm px-4 py-2 rounded-xl hover:bg-gray-50 disabled:opacity-60 transition-colors">
            {saving ? <Spinner size={14}/> : <Save size={14}/>} Save
          </button>
          <button data-tour="invoice-builder-save-preview" onClick={()=>save(true)} disabled={saving}
            className="flex items-center gap-2 bg-primary-400 hover:bg-primary-500 text-white font-bold text-sm px-4 py-2 rounded-xl disabled:opacity-60 transition-colors shadow-sm">
            {saving ? <Spinner size={14} onDark/> : <Eye size={14}/>} {saving?'Saving…':'Save & Preview'}
          </button>
        </div>
        )}
      </div>

      {tplModal && createPortal(
        <div className="fixed inset-0 z-[100] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => !tplSaving && setTplModal(false)}>
          <form onClick={e => e.stopPropagation()} onSubmit={e => { e.preventDefault(); saveAsTemplate(); }}
            className="bg-white rounded-2xl w-full max-w-md p-5 space-y-3">
            <h3 className="text-base font-bold text-gray-900">Save as template</h3>
            <p className="text-xs text-gray-500">Saves sender and bank details, terms, notes, tax, currency and design. The client, dates and invoice number are never saved; every new invoice gets its own number.</p>
            <div>
              <label className="block text-xs font-bold text-gray-500 mb-1">Template name *</label>
              <input required autoFocus value={tplForm.name} maxLength={100} onChange={e => setTplForm(f => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Standard Recruitment Invoice" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30" />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-500 mb-1">Description</label>
              <input value={tplForm.description} maxLength={500} onChange={e => setTplForm(f => ({ ...f, description: e.target.value }))}
                placeholder="Optional" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30" />
            </div>
            <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
              <input type="checkbox" checked={tplForm.includeItems} onChange={e => setTplForm(f => ({ ...f, includeItems: e.target.checked }))} className="accent-primary-500" />
              Include line items ({form.items.filter(i => i.description.trim()).length})
            </label>
            <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
              <input type="checkbox" checked={tplForm.isDefault} onChange={e => setTplForm(f => ({ ...f, isDefault: e.target.checked }))} className="accent-primary-500" />
              Use automatically for new documents
            </label>
            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => setTplModal(false)} disabled={tplSaving}
                className="flex-1 border border-gray-200 text-gray-600 font-semibold text-sm py-2.5 rounded-xl hover:bg-gray-50">Cancel</button>
              <button type="submit" disabled={tplSaving || !tplForm.name.trim()}
                className="flex-1 inline-flex items-center justify-center gap-2 bg-primary-400 hover:bg-primary-500 text-white font-bold text-sm py-2.5 rounded-xl disabled:opacity-60">
                {tplSaving && <Spinner size={14} onDark />}{tplSaving ? 'Saving…' : 'Save template'}
              </button>
            </div>
          </form>
        </div>,
        document.body,
      )}

      <div className="w-full p-6 grid grid-cols-1 xl:grid-cols-5 gap-6">
        {/* ── Left: form ── */}
        <div className="xl:col-span-3 space-y-5">
          {/* Section tabs */}
          <div data-tour="invoice-builder-tabs" className="flex flex-wrap gap-1 bg-white border border-gray-100 rounded-2xl p-1 shadow-sm">
            {TABS.map(t => (
              <button key={t.key} onClick={()=>setActiveTab(t.key)}
                className={`flex-1 py-2 px-2 text-xs font-bold rounded-xl transition-colors whitespace-nowrap flex items-center justify-center gap-1 ${activeTab===t.key?'bg-primary-400 text-white shadow-sm':'text-gray-400 hover:text-gray-600'}`}>
                {t.label}
              </button>
            ))}
          </div>

          {/* ── DOCUMENT TAB ── */}
          {activeTab === 'details' && (
            <div className="space-y-4">
              <div data-tour="invoice-builder-document-info" className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
                <h3 className="text-sm font-bold text-gray-700">Document Info</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {!isTemplate && <div className="sm:col-span-2">
                    <label className="flex items-center gap-1.5 text-xs font-bold text-gray-500 mb-1">Client * {clientsLoading && <Spinner size={11} />}</label>
                    <select value={form.clientId} onChange={set('clientId')}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30">
                      <option value="">{clientsLoading ? 'Loading clients…' : 'Select client…'}</option>
                      {(clients as any[]).map((c:any)=><option key={c.id} value={c.id}>{c.companyName}</option>)}
                    </select>
                  </div>}
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-gray-500 mb-1">Subject / Title</label>
                    <input value={form.subject} onChange={set('subject')} placeholder="e.g. Recruitment Services — Q2 2026"
                      className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30"/>
                  </div>
                  {!isTemplate && <><div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">Issue Date</label>
                    <input type="date" value={form.issueDate} onChange={set('issueDate')}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30"/>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">
                      {form.docType==='QUOTATION'?'Valid Until':'Due Date'}
                    </label>
                    <input type="date"
                      value={form.docType==='QUOTATION'?form.validUntil:form.dueDate}
                      onChange={form.docType==='QUOTATION'?set('validUntil'):set('dueDate')}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30"/>
                  </div></>}
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">Payment Terms</label>
                    <input value={form.paymentTerms} onChange={set('paymentTerms')} list="payment-terms" placeholder="e.g. Immediately"
                      className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30"/>
                    <datalist id="payment-terms">{PAYMENT_TERMS.map(t => <option key={t} value={t} />)}</datalist>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">Currency</label>
                    <select value={form.currency} onChange={set('currency')}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30">
                      {CURRENCIES.map(c=>(
                        <option key={c.code} value={c.code}>{c.code} — {c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">Date Format</label>
                    <select value={form.dateFormat} onChange={set('dateFormat')}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30">
                      {DATE_FORMATS.map(f=><option key={f}>{f}</option>)}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-gray-500 mb-1">Description / Reference</label>
                    <input value={form.description} onChange={set('description')} placeholder="Internal reference or brief description"
                      className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30"/>
                  </div>
                </div>
              </div>

              {/* Line items */}
              <div data-tour="invoice-builder-line-items" className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-sm font-bold text-gray-700">Line Items</h3>
                  <button onClick={addItem}
                    className="flex items-center gap-1.5 text-xs font-bold text-primary-500 bg-primary-50 border border-primary-200 px-3 py-1.5 rounded-xl hover:bg-primary-100 transition-colors">
                    <Plus size={12}/> Add Line
                  </button>
                </div>

                <div className="hidden sm:grid grid-cols-12 gap-2 px-1 mb-1">
                  {[['Description','col-span-4'],['Qty','col-span-2'],['Unit','col-span-1'],['Unit Price','col-span-2'],['Total','col-span-2'],['','col-span-1']].map(([h,c])=>(
                    <div key={h} className={`${c} text-[10px] font-bold text-gray-400 uppercase tracking-wide`}>{h}</div>
                  ))}
                </div>

                <div className="space-y-2">
                  {form.items.map((item,idx)=>(
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-gray-50 rounded-xl px-2 py-2 group">
                      <div className="col-span-12 sm:col-span-4">
                        <input value={item.description} onChange={e=>updateItem(idx,'description',e.target.value)}
                          placeholder="Item or service description…"
                          className="w-full border border-gray-200 rounded-lg px-2.5 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-primary-400/40 bg-white"/>
                        {showPeriod && (
                          <div className="grid grid-cols-2 gap-1 mt-1">
                            <input type="date" value={item.fromDate || ''} onChange={e=>updateItem(idx,'fromDate',e.target.value)} title="From date"
                              className="w-full border border-gray-200 rounded-lg px-1.5 py-1 text-[11px] text-gray-600 bg-white focus:outline-none"/>
                            <input type="date" value={item.toDate || ''} onChange={e=>updateItem(idx,'toDate',e.target.value)} title="To date"
                              className="w-full border border-gray-200 rounded-lg px-1.5 py-1 text-[11px] text-gray-600 bg-white focus:outline-none"/>
                          </div>
                        )}
                      </div>
                      <div className="col-span-3 sm:col-span-2">
                        <input type="number" min="0" step="0.01" value={item.qty===0?'':item.qty} aria-label="Qty"
                          onChange={e=>updateItem(idx,'qty',parseFloat(e.target.value)||0)}
                          className="w-full border border-gray-200 rounded-lg px-2.5 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-primary-400/40 bg-white text-right"/>
                      </div>
                      <div className="col-span-2 sm:col-span-1">
                        <input value={item.unit} aria-label="Unit" onChange={e=>updateItem(idx,'unit',e.target.value)} placeholder="pcs"
                          className="w-full border border-gray-200 rounded-lg px-2 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-primary-400/40 bg-white"/>
                      </div>
                      <div className="col-span-3 sm:col-span-2">
                        <input type="number" min="0" step="0.01" value={item.unitPrice===0?'':item.unitPrice} aria-label="Unit Price"
                          onChange={e=>updateItem(idx,'unitPrice',parseFloat(e.target.value)||0)}
                          className="w-full border border-gray-200 rounded-lg px-2.5 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-primary-400/40 bg-white text-right"/>
                      </div>
                      <div className="col-span-3 sm:col-span-2 text-xs font-bold text-gray-700 text-right pr-1 truncate tabular-nums">
                        {fmtN((item.qty||0)*(item.unitPrice||0))}
                      </div>
                      <div className="col-span-1 flex justify-center">
                        <button onClick={()=>removeItem(idx)} disabled={!isTemplate && form.items.length===1}
                          className="p-1.5 hover:bg-red-50 rounded-lg text-red-300 hover:text-red-500 disabled:opacity-20 transition-colors">
                          <Trash2 size={12}/>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Totals */}
                <div className="mt-5 pt-4 border-t border-gray-100 space-y-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-gray-500 font-medium">Subtotal</span>
                    <span className="font-semibold text-gray-700">{fmtC(subtotal)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-gray-500 font-medium flex-1">Discount</span>
                    <div className="flex items-center gap-1 border border-gray-200 rounded-xl overflow-hidden">
                      <button onClick={()=>setVal('discountType','FIXED')}
                        className={`px-2.5 py-1.5 text-xs font-bold transition-colors ${form.discountType==='FIXED'?'bg-primary-400 text-white':'text-gray-400 hover:bg-gray-50'}`}>
                        {form.currency}
                      </button>
                      <button onClick={()=>setVal('discountType','PERCENT')}
                        className={`px-2.5 py-1.5 text-xs font-bold transition-colors ${form.discountType==='PERCENT'?'bg-primary-400 text-white':'text-gray-400 hover:bg-gray-50'}`}>
                        %
                      </button>
                    </div>
                    <input type="number" min="0" step="0.01" value={form.discount||''}
                      onChange={e=>setVal('discount',parseFloat(e.target.value)||0)}
                      className="w-24 text-sm border border-gray-200 rounded-xl px-3 py-1.5 focus:outline-none text-right"/>
                    <span className="text-sm font-semibold text-red-500 w-32 text-right tabular-nums">
                      {discAmt > 0 ? `- ${fmtC(discAmt)}` : '—'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-gray-500 font-medium flex-1">Tax</span>
                    <select value={form.taxLabel} onChange={set('taxLabel')}
                      className="text-xs border border-gray-200 rounded-xl px-2 py-1.5 focus:outline-none w-28">
                      {TAX_LABELS.map(t=><option key={t}>{t}</option>)}
                    </select>
                    <div className="flex items-center gap-1">
                      <input type="number" min="0" max="100" step="0.01" value={form.taxRate||''}
                        onChange={e=>setVal('taxRate',parseFloat(e.target.value)||0)}
                        className="w-16 text-xs border border-gray-200 rounded-xl px-2 py-1.5 focus:outline-none text-right"/>
                      <span className="text-xs text-gray-400 font-bold">%</span>
                    </div>
                    <span className="text-sm font-semibold text-gray-700 w-32 text-right tabular-nums">
                      {taxAmt > 0 ? fmtC(taxAmt) : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t-2 border-gray-900 pt-3">
                    <span className="font-black text-gray-900 text-base">TOTAL</span>
                    <span className="text-2xl font-black text-primary-600 tabular-nums">{fmtC(total)}</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ── FROM / SENDER TAB ── */}
          {activeTab === 'from' && (
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
              <h3 className="text-sm font-bold text-gray-700">Sender / Your Company Details</h3>
              <p className="text-xs text-gray-400 flex items-center gap-1.5 -mt-2">
                <Info size={12}/> This appears as the "From" section on the document.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-gray-500 mb-1">Company / Your Name</label>
                  <input value={form.fromName} onChange={set('fromName')} placeholder="Your company or personal name"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30"/>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-1">Email</label>
                  <input type="email" value={form.fromEmail} onChange={set('fromEmail')} placeholder="your@company.com"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30"/>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-1">Phone</label>
                  <input value={form.fromPhone} onChange={set('fromPhone')} placeholder="+1 555 000 0000"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30"/>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-1">Website</label>
                  <input value={form.fromWebsite} onChange={set('fromWebsite')} placeholder="www.company.com"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30"/>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-1">Second email</label>
                  <input type="email" value={form.fromEmailAlt} onChange={set('fromEmailAlt')} placeholder="accounts@company.com"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30"/>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-gray-500 mb-1">Address</label>
                  <textarea value={form.fromAddress} onChange={set('fromAddress')} rows={3}
                    placeholder="Street address, City, State/Province, Postal Code, Country"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30 resize-none"/>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-1">Tax / VAT / TRN Number</label>
                  <input value={form.fromTaxNo} onChange={set('fromTaxNo')} placeholder="e.g. TRN 100234567890003"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30"/>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-1">Company Reg. Number</label>
                  <input value={form.fromRegNo} onChange={set('fromRegNo')} placeholder="e.g. 12345678"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30"/>
                </div>
              </div>
            </div>
          )}

          {/* ── BILLING / TO TAB ── */}
          {activeTab === 'billing' && (
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-gray-700">Bill To</h3>
                {form.clientId && (
                  <button onClick={() => {
                    const c = (clients as any[]).find((cl:any)=>cl.id===form.clientId);
                    if (c) setForm(f => ({
                      ...f,
                      billingName:    c.companyName||'',
                      billingEmail:   c.email||'',
                      billingPhone:   c.phone||'',
                      billingHsnSac:  c.hsnSac||'',
                      billingAddress: [c.address,c.city,c.country].filter(Boolean).join(', ')||'',
                    }));
                    toast.success('Re-filled from client');
                  }} className="flex items-center gap-1 text-xs font-bold text-primary-500 hover:underline">
                    <RefreshCw size={11}/> Re-fill from client
                  </button>
                )}
              </div>
              <p className="text-xs text-gray-400 flex items-center gap-1.5 -mt-2">
                <Info size={12}/> Pre-filled from the selected client. Edit freely.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-gray-500 mb-1">Company / Recipient Name</label>
                  <input value={form.billingName} onChange={set('billingName')} placeholder="Company or person name"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30"/>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-1">Email</label>
                  <input type="email" value={form.billingEmail} onChange={set('billingEmail')} placeholder="billing@client.com"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30"/>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-1">Phone</label>
                  <input value={form.billingPhone} onChange={set('billingPhone')} placeholder="+44 20 0000 0000"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30"/>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-1">Customer TRN / VAT No.</label>
                  <input value={form.billingTaxNo} onChange={set('billingTaxNo')} placeholder="e.g. 100123456700003"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30"/>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-1">HSN/SAC Code</label>
                  <input value={form.billingHsnSac} inputMode="numeric" placeholder="e.g. 998519"
                    onChange={e => { const v = e.target.value.replace(/\D/g, '').slice(0, 8); setForm(f => ({ ...f, billingHsnSac: v })); }}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30"/>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-gray-500 mb-1">Billing Address</label>
                  <textarea value={form.billingAddress} onChange={set('billingAddress')} rows={4}
                    placeholder="Street, City, State/Province, Postal Code, Country"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30 resize-none"/>
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1">Notes to Client</label>
                <textarea value={form.notes} onChange={set('notes')} rows={3}
                  placeholder="Any message or note to include on the document…"
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30 resize-none"/>
              </div>
            </div>
          )}

          {/* ── PAYMENT & TERMS TAB ── */}
          {activeTab === 'payment' && (
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
                <h3 className="text-sm font-bold text-gray-700">Payment Method</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {PAYMENT_METHODS.map(m=>(
                    <button key={m.value} onClick={()=>setVal('paymentMethod',m.value)}
                      className={`py-2.5 px-3 text-xs font-bold rounded-xl border transition-colors text-left ${
                        form.paymentMethod===m.value
                          ? 'bg-primary-400 text-white border-primary-400'
                          : 'border-gray-200 text-gray-600 hover:border-primary-300 hover:text-primary-500'
                      }`}>
                      {m.label}
                    </button>
                  ))}
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-1">Payment Reference / Instructions</label>
                  <input value={form.paymentRef} onChange={set('paymentRef')} placeholder="e.g. Include invoice number as reference"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30"/>
                </div>
              </div>

              {(form.paymentMethod === 'BANK_TRANSFER' || form.bankName) && (
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
                  <h3 className="text-sm font-bold text-gray-700">Bank Details</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {[
                      { f:'bankAccountName' as const, label:'Account Holder Name',     placeholder:'e.g. SANTOSH BHAGAT' },
                      { f:'bankBranch'    as const, label:'Branch',                    placeholder:'e.g. Burjman, Dubai, UAE' },
                      { f:'bankName'      as const, label:'Bank Name',                 placeholder:'e.g. HSBC, Chase, Barclays' },
                      { f:'bankAccount'   as const, label:'Account Number',            placeholder:'0000 0000 0000' },
                      { f:'bankIBAN'      as const, label:'IBAN (International)',       placeholder:'GB29 NWBK 6016 1331 9268 19' },
                      { f:'bankSwift'     as const, label:'SWIFT / BIC',               placeholder:'NWBKGB2L' },
                      { f:'bankRoutingNo' as const, label:'Routing / ABA Number (US)', placeholder:'021000021' },
                      { f:'bankSortCode'  as const, label:'Sort Code (UK)',            placeholder:'60-16-13' },
                    ].map(({f,label,placeholder})=>(
                      <div key={f}>
                        <label className="block text-xs font-bold text-gray-500 mb-1">{label}</label>
                        <input value={form[f] as string} onChange={set(f)} placeholder={placeholder}
                          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30 font-mono"/>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                <h3 className="text-sm font-bold text-gray-700 mb-3">Terms & Conditions</h3>
                <textarea value={form.terms} onChange={set('terms')} rows={7}
                  placeholder="Payment terms, late fees, dispute resolution, jurisdiction…"
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30 resize-none"/>
                <div className="flex gap-2 mt-2 flex-wrap">
                  {[
                    ['Net 30','Payment is due within 30 days of invoice date.'],
                    ['Net 15','Payment is due within 15 days of invoice date.'],
                    ['Net 7', 'Payment is due within 7 days of invoice date.'],
                    ['Due on receipt','Payment is due upon receipt of this invoice.'],
                  ].map(([label,text])=>(
                    <button key={label} onClick={()=>setVal('terms', text + '\n\nPlease make payment via bank transfer to the details provided.\nLate payments may incur a 1.5% monthly interest charge.')}
                      className="text-[10px] font-bold text-gray-400 border border-gray-200 rounded-lg px-2.5 py-1 hover:border-primary-300 hover:text-primary-500 transition-colors">
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ── DESIGN TAB ── */}
          {activeTab === 'design' && (
            <div className="space-y-4">
              {/* Template selector */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                <h3 className="text-sm font-bold text-gray-700 mb-4">Template Layout</h3>
                <div className="grid grid-cols-2 gap-3">
                  {TEMPLATES.map(t => (
                    <button key={t.key} onClick={()=>setVal('template',t.key)}
                      className={`relative p-3 rounded-xl border-2 text-left transition-all ${
                        form.template===t.key
                          ? 'border-primary-400 bg-primary-50 shadow-md'
                          : 'border-gray-200 hover:border-gray-300'
                      }`}>
                      {/* Mini template thumbnail */}
                      <TemplateThumbnail template={t.key} color={pc}/>
                      <div className="mt-2">
                        <p className="text-xs font-bold text-gray-800">{t.label}</p>
                        <p className="text-[10px] text-gray-400 mt-0.5">{t.desc}</p>
                      </div>
                      {form.template===t.key && (
                        <div className="absolute top-2 right-2 w-5 h-5 rounded-full flex items-center justify-center" style={{background:pc}}>
                          <svg width="10" height="8" viewBox="0 0 10 8" fill="none"><path d="M1 4l3 3 5-6" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              </div>

              <DesignOptionsPanel value={form.designOptions} onChange={v => setVal('designOptions', v)}
                letterhead={form.template === 'letterhead'} currency={form.currency} taxRate={Number(form.taxRate) || 0} />

              {/* Colors */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-5">
                <h3 className="text-sm font-bold text-gray-700">Colors</h3>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-2">Primary / Brand Color</label>
                  <div className="flex items-center gap-3">
                    <input type="color" value={form.primaryColor} onChange={set('primaryColor')}
                      className="w-10 h-10 rounded-lg border border-gray-200 cursor-pointer p-0.5"/>
                    <div className="flex gap-1.5 flex-wrap">
                      {PRESET_COLORS.map(c=>(
                        <button key={c} onClick={()=>setVal('primaryColor',c)}
                          className={`w-6 h-6 rounded-full border-2 transition-transform hover:scale-110 ${form.primaryColor===c?'border-gray-900 scale-110':'border-white shadow-sm'}`}
                          style={{background:c}}/>
                      ))}
                    </div>
                    <span className="text-xs text-gray-400 font-mono ml-1">{form.primaryColor}</span>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-2">Accent / Background Color</label>
                  <div className="flex items-center gap-3">
                    <input type="color" value={form.accentColor} onChange={set('accentColor')}
                      className="w-10 h-10 rounded-lg border border-gray-200 cursor-pointer p-0.5"/>
                    <div className="flex gap-1.5 flex-wrap">
                      {['#ffffff','#f8f9fa','#f0f4ff','#fff9f0','#f0fff4','#fdf2f8','#f5f3ff','#1e1e2e'].map(c=>(
                        <button key={c} onClick={()=>setVal('accentColor',c)}
                          className={`w-6 h-6 rounded-full border-2 transition-transform hover:scale-110 ${form.accentColor===c?'border-gray-900 scale-110':'border-gray-200 shadow-sm'}`}
                          style={{background:c}}/>
                      ))}
                    </div>
                    <span className="text-xs text-gray-400 font-mono ml-1">{form.accentColor}</span>
                  </div>
                </div>
              </div>

              {/* Typography + Logo */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
                <h3 className="text-sm font-bold text-gray-700">Typography & Logo</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">Font Family</label>
                    <select value={form.fontFamily} onChange={set('fontFamily')}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30">
                      {FONT_FAMILIES.map(f=><option key={f.value} value={f.value}>{f.label}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">Table Style</label>
                    <select value={form.tableStyle} onChange={set('tableStyle')}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30">
                      {TABLE_STYLES.map(s=><option key={s.value} value={s.value}>{s.label}</option>)}
                    </select>
                  </div>
                  <div className="sm:col-span-2 rounded-xl border border-gray-200 p-3">
                    <label className="block text-xs font-bold text-gray-500 mb-2">Logo Image</label>
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="w-28 h-14 rounded-lg border border-dashed border-gray-200 bg-gray-50 flex items-center justify-center overflow-hidden">
                        {form.logoUrl
                          ? <img src={`/${form.logoUrl}`} alt="Logo" className="max-h-12 max-w-[104px] object-contain" />
                          : <span className="text-[10px] text-gray-400">No logo</span>}
                      </div>
                      <label className={`flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-xl cursor-pointer ${logoUploading ? 'opacity-60 pointer-events-none' : ''} bg-primary-400 text-white hover:bg-primary-500`}>
                        {logoUploading ? <Spinner size={13} onDark /> : <ImagePlus size={13} />}
                        {form.logoUrl ? 'Change' : 'Upload logo'}
                        <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
                          onChange={e => { const f = e.target.files?.[0]; if (f) uploadLogo(f, !logoSettings?.defaultLogoUrl); e.target.value = ''; }} />
                      </label>
                      {form.logoUrl && (
                        <button type="button" onClick={() => setVal('logoUrl', '')}
                          className="text-xs font-semibold text-gray-500 hover:text-red-500">Remove from this invoice</button>
                      )}
                      {form.logoUrl && form.logoUrl !== logoSettings?.defaultLogoUrl && (
                        <button type="button" onClick={() => setAsDefault(form.logoUrl)} disabled={defaultLogoSaving}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary-500 hover:underline disabled:opacity-60">{defaultLogoSaving && <Spinner size={11} />}Use for all new invoices</button>
                      )}
                      {form.logoUrl && form.logoUrl === logoSettings?.defaultLogoUrl && (
                        <span className="text-[11px] font-semibold text-emerald-600">Default for new invoices</span>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-400 mt-2">PNG, JPG or WebP. A transparent PNG looks best. With a logo image, the initials below are not shown.</p>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">Logo Initials / Text</label>
                    <input value={form.logoText} onChange={set('logoText')} placeholder="e.g. AK (defaults to first letter)"
                      className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30"/>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">Logo Shape</label>
                    <div className="flex gap-2 mt-1">
                      {LOGO_SHAPES.map(s=>(
                        <button key={s.value} onClick={()=>setVal('logoShape',s.value)}
                          className={`flex-1 py-2 text-xs font-bold rounded-xl border transition-colors ${
                            form.logoShape===s.value
                              ? 'border-primary-400 bg-primary-50 text-primary-600'
                              : 'border-gray-200 text-gray-500 hover:border-gray-300'
                          }`}>
                          {s.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Watermark */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
                <h3 className="text-sm font-bold text-gray-700">Watermark</h3>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-2">Watermark Text</label>
                  <div className="flex gap-2 flex-wrap mb-2">
                    {WATERMARK_PRESETS.map(w=>(
                      <button key={w||'none'} onClick={()=>setVal('watermark',w)}
                        className={`px-3 py-1.5 text-xs font-bold rounded-xl border transition-colors ${
                          form.watermark===w
                            ? 'border-primary-400 bg-primary-50 text-primary-600'
                            : 'border-gray-200 text-gray-500 hover:border-gray-300'
                        }`}>
                        {w||'None'}
                      </button>
                    ))}
                  </div>
                  <input value={form.watermark} onChange={set('watermark')} placeholder="Or type custom watermark text…"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30"/>
                </div>
                {form.watermark && (
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">
                      Opacity: {form.watermarkOpacity}%
                    </label>
                    <input type="range" min={3} max={40} value={form.watermarkOpacity}
                      onChange={e=>setVal('watermarkOpacity',parseInt(e.target.value))}
                      className="w-full accent-primary-400"/>
                    <div className="flex justify-between text-[10px] text-gray-300 mt-1">
                      <span>Subtle (3%)</span><span>Visible (40%)</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Show/Hide sections */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
                <h3 className="text-sm font-bold text-gray-700">Show / Hide Sections</h3>
                <div className="space-y-3">
                  {[
                    { f:'showHeader'    as const, label:'Header (company info + doc number)' },
                    { f:'showFooter'    as const, label:'Footer bar at bottom of document' },
                    { f:'showSignature' as const, label:'Signature blocks (authorised + client)' },
                  ].map(({f,label})=>(
                    <label key={f} className="flex items-center gap-3 cursor-pointer group">
                      <button type="button" onClick={()=>setVal(f,!form[f])}
                        className={`w-11 h-6 rounded-full border-2 transition-colors flex-shrink-0 relative ${
                          form[f] ? 'bg-primary-400 border-primary-400' : 'bg-gray-100 border-gray-200'
                        }`}>
                        <span className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${
                          form[f] ? 'translate-x-5' : 'translate-x-0'
                        }`}/>
                      </button>
                      <span className="text-sm text-gray-700 group-hover:text-gray-900 transition-colors">{label}</span>
                    </label>
                  ))}
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 mb-1">Custom Footer Text</label>
                  <input value={form.footerText} onChange={set('footerText')}
                    placeholder="e.g. Thank you for your business · www.company.com"
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30"/>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ── Right: live preview ── */}
        <div data-tour="invoice-builder-preview" className="xl:col-span-2">
          <div className="sticky top-[73px]">
            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-3 text-center">
              Live Preview{isTemplate && !form.items.some(i => i.description.trim()) ? ' · sample data' : ' · exactly as printed'}
            </p>
            <PrintPreview invoice={previewInvoice as any} />
          </div>
        </div>
      </div>

      <MarkPaidModal
        invoice={pendingPaidSave && existing ? { ...existing, currency: form.currency, totalAmount: total } : null}
        onClose={() => setPendingPaidSave(null)}
        saving={saving}
        onConfirm={accountId => pendingPaidSave && save(pendingPaidSave.andPreview, { accountId })}
      />
    </div>
  );
}

/* ─── Template Thumbnail ─────────────────────────────────────── */
function TemplateThumbnail({ template, color }: { template: string; color: string }) {
  const rgb = parseInt(color.replace('#','').slice(0,2),16) + ',' + parseInt(color.replace('#','').slice(2,4),16) + ',' + parseInt(color.replace('#','').slice(4,6),16);
  if (template === 'letterhead') return (
    <div className="h-16 bg-white rounded-lg border border-gray-100 overflow-hidden px-1.5 pt-1">
      <div className="h-1.5 rounded-sm" style={{background:color}}/>
      <div className="flex items-center gap-1 mt-1">
        <div className="w-3.5 h-3.5 rounded-full" style={{background:color}}/>
        <div className="h-1.5 rounded w-1/3" style={{background:color}}/>
        <div className="ml-auto space-y-0.5"><div className="h-0.5 w-6 bg-gray-300"/><div className="h-0.5 w-5 bg-gray-300"/></div>
      </div>
      <div className="mt-1 border border-gray-400 h-6 grid grid-cols-4">
        {[0,1,2,3].map(i => <div key={i} className="border-r border-gray-300 last:border-0"/>)}
      </div>
      <div className="h-1.5 rounded-sm mt-1" style={{background:color}}/>
    </div>
  );
  if (template === 'classic') return (
    <div className="h-16 bg-white rounded-lg border border-gray-100 overflow-hidden">
      <div className="h-3" style={{borderBottom:`3px solid ${color}`}}/>
      <div className="px-2 pt-1.5 space-y-1">
        <div className="h-1.5 rounded" style={{background:color,width:'40%'}}/>
        <div className="h-1 bg-gray-100 rounded w-1/2"/>
        <div className="h-1 bg-gray-100 rounded w-1/3 mt-1"/>
        <div className="h-2 rounded mt-1" style={{background:`${color}20`,width:'100%'}}/>
      </div>
    </div>
  );
  if (template === 'modern') return (
    <div className="h-16 rounded-lg overflow-hidden">
      <div className="h-8" style={{background:`linear-gradient(135deg,${color},rgba(${rgb},0.7))`}}/>
      <div className="bg-white px-2 pt-1 space-y-1">
        <div className="h-1 bg-gray-100 rounded w-3/4"/>
        <div className="h-1 bg-gray-100 rounded w-1/2"/>
      </div>
    </div>
  );
  if (template === 'minimal') return (
    <div className="h-16 bg-white rounded-lg border border-gray-100 overflow-hidden px-2 pt-2 space-y-1.5">
      <div className="flex justify-between items-center">
        <div className="h-1.5 bg-gray-700 rounded w-1/3"/>
        <div className="h-1.5 rounded w-1/4" style={{background:color}}/>
      </div>
      <div className="h-0.5 w-full" style={{background:color}}/>
      <div className="h-1 bg-gray-100 rounded w-full"/>
      <div className="h-1 bg-gray-100 rounded w-2/3"/>
    </div>
  );
  // corporate
  return (
    <div className="h-16 rounded-lg overflow-hidden">
      <div className="h-5 px-2 flex items-center" style={{background:color}}>
        <div className="h-2 w-1/3 bg-white rounded opacity-80"/>
      </div>
      <div className="bg-gray-50 px-2 pt-1 space-y-1">
        <div className="h-1 bg-gray-200 rounded w-2/3"/>
        <div className="h-1 bg-gray-200 rounded w-1/2"/>
      </div>
      <div className="bg-white px-2 pt-1 space-y-0.5">
        <div className="h-1 rounded w-full" style={{background:`${color}15`}}/>
        <div className="h-1 bg-gray-100 rounded w-full"/>
      </div>
    </div>
  );
}
