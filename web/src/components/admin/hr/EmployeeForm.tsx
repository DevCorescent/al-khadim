'use client';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Banknote, Briefcase, Camera, FileBadge, HeartPulse, Landmark, Sparkles, User } from 'lucide-react';
import api from '@/lib/api';
import { COUNTRIES } from '@/lib/formOptions';
import { mediaUrl } from '@/lib/mediaUrl';
import { Spinner } from '@/components/ui/Loaders';
import { EMPLOYEE_STATUSES, btn, dateInput, errMsg, humanize, money } from './EmployeeUi';

const DATE_KEYS = [
  'dateOfBirth', 'joiningDate', 'contractStart', 'contractEnd', 'probationEnd', 'passportExpiry', 'visaExpiry', 'emiratesExpiry',
  'labourCardExpiry', 'insuranceExpiry', 'medicalExpiry', 'drivingLicenseExpiry',
];
const KEYS = [
  'employeeId', 'firstName', 'lastName', 'email', 'personalEmail', 'phone', 'gender', 'dateOfBirth', 'maritalStatus', 'nationality', 'address',
  'employmentType', 'designation', 'department', 'status', 'joiningDate', 'contractType', 'contractStart', 'contractEnd', 'probationEnd',
  'noticeDays', 'workLocation', 'managerId', 'shiftId', 'clientId',
  'basicSalary', 'housingAllowance', 'transportAllowance', 'otherAllowance', 'hourlyRate', 'currency',
  'bankName', 'bankAccount', 'iban',
  'passportNo', 'passportExpiry', 'visaNo', 'visaExpiry', 'emiratesId', 'emiratesExpiry', 'labourCardNo', 'labourCardExpiry', 'molPersonCode',
  'insuranceProvider', 'insurancePolicyNo', 'insuranceExpiry', 'medicalExpiry', 'drivingLicenseNo', 'drivingLicenseExpiry', 'accommodation',
  'emergencyName', 'emergencyPhone', 'notes',
];
const REQUIRED: Record<string, string> = {
  employeeId: 'Employee code', firstName: 'First name', lastName: 'Last name', email: 'Work email', phone: 'Phone',
  designation: 'Designation', joiningDate: 'Joining date', basicSalary: 'Basic salary',
};
const SECTIONS = [
  { id: 'identity', label: 'Identity & personal', icon: User },
  { id: 'employment', label: 'Employment & contract', icon: Briefcase },
  { id: 'pay', label: 'Pay & allowances', icon: Banknote },
  { id: 'bank', label: 'Bank', icon: Landmark },
  { id: 'compliance', label: 'UAE compliance', icon: FileBadge },
  { id: 'emergency', label: 'Emergency & notes', icon: HeartPulse },
];

const inp = 'w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm focus:border-primary-400 focus:outline-none focus:ring-2 focus:ring-primary-400/30';

function initial(e?: any): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of KEYS) {
    const v = e?.[k];
    out[k] = v === null || v === undefined ? '' : DATE_KEYS.includes(k) ? dateInput(v) : String(v);
  }
  if (!e) {
    out.employmentType = 'OUTSOURCED';
    out.status = 'ACTIVE';
    out.currency = 'AED';
    out.noticeDays = '30';
    out.housingAllowance = '0'; out.transportAllowance = '0'; out.otherAllowance = '0';
  }
  return out;
}

function Section({ id, title, icon: Icon, hint, children }: { id: string; title: string; icon: any; hint?: string; children: ReactNode }) {
  return (
    <section id={`sec-${id}`} data-tour={`employee-form-${id}`} className="scroll-mt-24 rounded-2xl border border-gray-100 bg-white shadow-sm">
      <div className="flex items-center gap-2.5 border-b border-gray-50 px-5 py-3.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-50 text-amber-600"><Icon size={15} /></span>
        <div>
          <h3 className="text-sm font-bold text-gray-900">{title}</h3>
          {hint && <p className="text-[11px] text-gray-400">{hint}</p>}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </section>
  );
}

export default function EmployeeForm({ employee, onSaved, onCancel }: { employee?: any; onSaved: (emp: any) => void; onCancel: () => void }) {
  const isEdit = !!employee?.id;
  const [v, setV] = useState<Record<string, string>>(() => initial(employee));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string>(mediaUrl(employee?.photo));
  const [changeNote, setChangeNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [activeSec, setActiveSec] = useState('identity');

  useEffect(() => { if (employee) setV(initial(employee)); }, [employee]);

  const { data: options } = useQuery({
    queryKey: ['employee-options'],
    queryFn: () => api.get('/employees/options').then((r) => r.data),
    staleTime: 60_000,
  });

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const val = e.target.value;
    setV((p) => ({ ...p, [k]: val }));
    if (errors[k]) setErrors((p) => { const n = { ...p }; delete n[k]; return n; });
  };

  async function suggestCode() {
    setSuggesting(true);
    try {
      const { data } = await api.get('/employees/next-code');
      setV((p) => ({ ...p, employeeId: data.code }));
    } catch (e) { toast.error(errMsg(e, 'Could not suggest a code')); }
    finally { setSuggesting(false); }
  }
  useEffect(() => { if (!isEdit) void suggestCode(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const nationalities = useMemo(() => {
    const s = new Set<string>([...(options?.nationalities || []), ...COUNTRIES.map((c) => c.demonym)]);
    return [...s];
  }, [options]);

  const num = (k: string) => Number(v[k]) || 0;
  const monthly = num('basicSalary') + num('housingAllowance') + num('transportAllowance') + num('otherAllowance');
  const cur = v.currency || 'AED';

  function onPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) { toast.error('Photo must be JPG, PNG or WebP'); return; }
    setPhoto(f);
    setPhotoPreview(URL.createObjectURL(f));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    for (const [k, label] of Object.entries(REQUIRED)) if (!String(v[k] || '').trim()) errs[k] = `${label} is required`;
    if (v.email && !/^\S+@\S+\.\S+$/.test(v.email)) errs.email = 'Enter a valid email';
    if (v.contractStart && v.contractEnd && v.contractEnd < v.contractStart) errs.contractEnd = 'Must be after contract start';
    setErrors(errs);
    if (Object.keys(errs).length) {
      toast.error('Please fill in the required fields');
      const first = Object.keys(errs)[0];
      document.querySelector(`[name="${first}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const fd = new FormData();
    for (const k of KEYS) fd.append(k, v[k] ?? '');
    if (photo) fd.append('photo', photo);
    if (isEdit && changeNote.trim()) fd.append('changeNote', changeNote.trim());
    setSaving(true);
    try {
      const res = isEdit
        ? await api.put(`/employees/${employee.id}`, fd, { headers: { 'Content-Type': 'multipart/form-data' } })
        : await api.post('/employees', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      toast.success(isEdit ? 'Employee updated' : 'Employee created');
      onSaved(res.data);
    } catch (err) {
      toast.error(errMsg(err, 'Could not save employee'));
    } finally {
      setSaving(false);
    }
  }

  const F = ({ k, label, type = 'text', span, list, placeholder, step }: { k: string; label: string; type?: string; span?: boolean; list?: string; placeholder?: string; step?: string }) => (
    <div className={span ? 'sm:col-span-2 lg:col-span-3' : ''}>
      <label className="mb-1 block text-xs font-semibold text-gray-600">{label}{REQUIRED[k] && <span className="text-red-500"> *</span>}</label>
      <input name={k} type={type} value={v[k] ?? ''} onChange={set(k)} list={list} placeholder={placeholder} step={step} min={type === 'number' ? 0 : undefined}
        className={`${inp} ${errors[k] ? 'border-red-300 ring-2 ring-red-100' : ''}`} />
      {errors[k] && <p className="mt-1 text-[11px] text-red-600">{errors[k]}</p>}
    </div>
  );
  const S = ({ k, label, opts, empty = '—' }: { k: string; label: string; opts: { value: string; label: string }[]; empty?: string | null }) => (
    <div>
      <label className="mb-1 block text-xs font-semibold text-gray-600">{label}</label>
      <select name={k} value={v[k] ?? ''} onChange={set(k)} className={inp}>
        {empty !== null && <option value="">{empty}</option>}
        {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
  const o = (list: string[]) => list.map((x) => ({ value: x, label: humanize(x) }));

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_1fr]">
      <nav data-tour="employee-form-nav" className="hidden lg:block">
        <div className="sticky top-20 space-y-1 rounded-2xl border border-gray-100 bg-white p-2 shadow-sm">
          {SECTIONS.map((s) => (
            <a key={s.id} href={`#sec-${s.id}`} onClick={() => setActiveSec(s.id)}
              className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold transition ${activeSec === s.id ? 'bg-primary-400 text-white' : 'text-gray-500 hover:bg-gray-50 hover:text-gray-900'}`}>
              <s.icon size={14} /> {s.label}
            </a>
          ))}
          <div className="mt-2 rounded-xl bg-amber-50 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-700">Total package</p>
            <p className="text-base font-bold text-gray-900">{money(monthly, cur)}</p>
            <p className="text-[11px] text-gray-500">{money(monthly * 12, cur)} / year</p>
          </div>
        </div>
      </nav>

      <div className="min-w-0 space-y-5">
        <Section id="identity" title="Identity & personal" icon={User}>
          <div className="flex items-center gap-4 sm:col-span-2 lg:col-span-3">
            <label className="group relative flex h-20 w-20 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-2xl border border-dashed border-gray-300 bg-gray-50 hover:border-primary-300">
              {photoPreview
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={photoPreview} alt="" className="h-full w-full object-cover" />
                : <Camera size={20} className="text-gray-400" />}
              <span className="absolute inset-x-0 bottom-0 bg-black/50 py-0.5 text-center text-[10px] font-semibold text-white opacity-0 transition group-hover:opacity-100">Change</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={onPhoto} className="hidden" />
            </label>
            <div className="text-xs text-gray-400">Photo (JPG, PNG or WebP, max 10 MB)</div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-gray-600">Employee code <span className="text-red-500">*</span></label>
            <div className="flex gap-2">
              <input name="employeeId" value={v.employeeId} onChange={set('employeeId')} className={`${inp} ${errors.employeeId ? 'border-red-300 ring-2 ring-red-100' : ''}`} placeholder="EMP-0001" />
              <button type="button" onClick={suggestCode} disabled={suggesting} title="Suggest next code" className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 text-xs font-semibold text-amber-700 hover:bg-amber-100 disabled:opacity-60">
                {suggesting ? <Spinner size={12} /> : <Sparkles size={12} />} Suggest
              </button>
            </div>
            {errors.employeeId && <p className="mt-1 text-[11px] text-red-600">{errors.employeeId}</p>}
          </div>
          {F({ k: 'firstName', label: 'First name' })}
          {F({ k: 'lastName', label: 'Last name' })}
          {F({ k: 'email', label: 'Work email', type: 'email' })}
          {F({ k: 'personalEmail', label: 'Personal email', type: 'email' })}
          {F({ k: 'phone', label: 'Phone', placeholder: '+971 50 000 0000' })}
          {S({ k: 'gender', label: 'Gender', opts: o(['MALE', 'FEMALE']) })}
          {F({ k: 'dateOfBirth', label: 'Date of birth', type: 'date' })}
          {S({ k: 'maritalStatus', label: 'Marital status', opts: o(['SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED']) })}
          {F({ k: 'nationality', label: 'Nationality', list: 'emp-nationalities' })}
          {F({ k: 'address', label: 'Address', span: true })}
          <datalist id="emp-nationalities">{nationalities.map((n) => <option key={n} value={n} />)}</datalist>
        </Section>

        <Section id="employment" title="Employment & contract" icon={Briefcase} hint="Contract and notice terms drive reminders and end-of-service calculations">
          {S({ k: 'employmentType', label: 'Employment type', opts: [{ value: 'OUTSOURCED', label: 'Outsourced (client site)' }, { value: 'INTERNAL', label: 'Internal (Al Khadim)' }], empty: null })}
          {F({ k: 'designation', label: 'Designation' })}
          {F({ k: 'department', label: 'Department', list: 'emp-departments' })}
          <datalist id="emp-departments">{(options?.departments || []).map((d: string) => <option key={d} value={d} />)}</datalist>
          {S({ k: 'status', label: 'Status', opts: o(EMPLOYEE_STATUSES), empty: null })}
          {F({ k: 'joiningDate', label: 'Joining date', type: 'date' })}
          {S({ k: 'contractType', label: 'Contract type', opts: o(['LIMITED', 'UNLIMITED', 'PART_TIME', 'TEMPORARY', 'PROBATION']) })}
          {F({ k: 'contractStart', label: 'Contract start', type: 'date' })}
          {F({ k: 'contractEnd', label: 'Contract end', type: 'date' })}
          {F({ k: 'probationEnd', label: 'Probation end', type: 'date' })}
          {F({ k: 'noticeDays', label: 'Notice period (days)', type: 'number' })}
          {F({ k: 'workLocation', label: 'Work location' })}
          {S({ k: 'clientId', label: 'Client', opts: (options?.clients || []).map((c: any) => ({ value: c.id, label: c.companyName })), empty: 'None / internal' })}
          {S({
            k: 'managerId', label: 'Reports to (manager)',
            opts: (options?.managers || []).filter((m: any) => m.id !== employee?.id).map((m: any) => ({ value: m.id, label: `${m.name} · ${m.code}` })),
            empty: 'No manager',
          })}
          {S({ k: 'shiftId', label: 'Shift', opts: (options?.shifts || []).map((s: any) => ({ value: s.id, label: `${s.name} (${s.startTime}–${s.endTime})` })), empty: 'Default shift' })}
        </Section>

        <Section id="pay" title="Pay & allowances" icon={Banknote} hint="Gratuity and leave encashment are based on basic salary">
          {F({ k: 'basicSalary', label: 'Basic salary (monthly)', type: 'number', step: '0.01' })}
          {F({ k: 'housingAllowance', label: 'Housing allowance', type: 'number', step: '0.01' })}
          {F({ k: 'transportAllowance', label: 'Transport allowance', type: 'number', step: '0.01' })}
          {F({ k: 'otherAllowance', label: 'Other allowance', type: 'number', step: '0.01' })}
          {F({ k: 'hourlyRate', label: 'Hourly rate (overtime base)', type: 'number', step: '0.01', placeholder: 'Defaults from basic' })}
          {S({ k: 'currency', label: 'Currency', opts: ['AED', 'USD', 'EUR', 'INR', 'SAR'].map((c) => ({ value: c, label: c })), empty: null })}
          <div className="flex flex-wrap items-center gap-6 rounded-xl bg-primary-50/60 px-4 py-3 sm:col-span-2 lg:col-span-3">
            <div><p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">Monthly package</p><p className="text-lg font-bold text-gray-900">{money(monthly, cur)}</p></div>
            <div><p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">Annual</p><p className="text-lg font-bold text-gray-900">{money(monthly * 12, cur)}</p></div>
            <div><p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">Basic share</p><p className="text-lg font-bold text-amber-700">{monthly ? Math.round((num('basicSalary') / monthly) * 100) : 0}%</p></div>
          </div>
        </Section>

        <Section id="bank" title="Bank" icon={Landmark} hint="Used for WPS salary transfers">
          {F({ k: 'bankName', label: 'Bank name' })}
          {F({ k: 'bankAccount', label: 'Account number' })}
          {F({ k: 'iban', label: 'IBAN', placeholder: 'AE07 0331 2345 6789 0123 456' })}
        </Section>

        <Section id="compliance" title="UAE compliance" icon={FileBadge} hint="Expiry dates feed the compliance centre and expiry reminders">
          {F({ k: 'passportNo', label: 'Passport no.' })}
          {F({ k: 'passportExpiry', label: 'Passport expiry', type: 'date' })}
          <div className="hidden lg:block" />
          {F({ k: 'visaNo', label: 'Visa / UID no.' })}
          {F({ k: 'visaExpiry', label: 'Visa expiry', type: 'date' })}
          <div className="hidden lg:block" />
          {F({ k: 'emiratesId', label: 'Emirates ID', placeholder: '784-XXXX-XXXXXXX-X' })}
          {F({ k: 'emiratesExpiry', label: 'Emirates ID expiry', type: 'date' })}
          <div className="hidden lg:block" />
          {F({ k: 'labourCardNo', label: 'Labour card no.' })}
          {F({ k: 'labourCardExpiry', label: 'Labour card expiry', type: 'date' })}
          {F({ k: 'molPersonCode', label: 'MOHRE person code' })}
          {F({ k: 'insuranceProvider', label: 'Insurance provider' })}
          {F({ k: 'insurancePolicyNo', label: 'Insurance policy no.' })}
          {F({ k: 'insuranceExpiry', label: 'Insurance expiry', type: 'date' })}
          {F({ k: 'medicalExpiry', label: 'Medical fitness expiry', type: 'date' })}
          {F({ k: 'drivingLicenseNo', label: 'Driving licence no.' })}
          {F({ k: 'drivingLicenseExpiry', label: 'Driving licence expiry', type: 'date' })}
          {F({ k: 'accommodation', label: 'Accommodation', span: true, placeholder: 'e.g. Company camp, Al Quoz — Room 12' })}
        </Section>

        <Section id="emergency" title="Emergency & notes" icon={HeartPulse}>
          {F({ k: 'emergencyName', label: 'Emergency contact name' })}
          {F({ k: 'emergencyPhone', label: 'Emergency contact phone' })}
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="mb-1 block text-xs font-semibold text-gray-600">Notes</label>
            <textarea name="notes" rows={3} value={v.notes} onChange={set('notes')} className={`${inp} resize-none`} />
          </div>
        </Section>

        <div className="sticky bottom-0 z-10 -mx-1 rounded-2xl border border-gray-100 bg-white/95 p-4 shadow-lg backdrop-blur">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            {isEdit && (
              <input value={changeNote} onChange={(e) => setChangeNote(e.target.value)} placeholder="Reason for change (optional, saved to the activity log)"
                className={`${inp} sm:flex-1`} />
            )}
            <div className={`flex items-center justify-end gap-2 ${isEdit ? '' : 'sm:ml-auto'}`}>
              <button type="button" onClick={onCancel} className={btn.ghost}>Cancel</button>
              <button data-tour="employee-form-save" type="submit" disabled={saving} className={btn.primary}>{saving && <Spinner size={14} onDark />}{saving ? 'Saving…' : isEdit ? 'Save changes' : 'Create employee'}</button>
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}
