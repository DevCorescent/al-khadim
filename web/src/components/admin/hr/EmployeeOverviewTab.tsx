'use client';
import Link from 'next/link';
import { AlertTriangle, Banknote, Briefcase, CalendarClock, HeartPulse, CreditCard, Landmark, Phone, ShieldCheck, User } from 'lucide-react';
import { Card, DocStateChip, Field, expiryState, fmtDate, humanize, money } from './EmployeeUi';

function DateWithState({ d, days = 30 }: { d?: string | null; days?: number }) {
  if (!d) return <span className="text-gray-300">—</span>;
  const st = expiryState(d, days);
  const left = Math.ceil((new Date(d).getTime() - Date.now()) / 86400000);
  return <span className="inline-flex items-center gap-1.5">{fmtDate(d)} {st && st !== 'valid' && <DocStateChip state={st} daysLeft={left} />}</span>;
}

export default function EmployeeOverviewTab({ employee: e }: { employee: any }) {
  const cur = e.currency || 'AED';
  const years = (e.serviceDays / 365).toFixed(1);
  const dates = [
    { label: 'Joined', d: e.joiningDate },
    { label: 'Probation ends', d: e.probationEnd },
    { label: 'Contract ends', d: e.contractEnd },
    { label: 'Passport expiry', d: e.passportExpiry },
    { label: 'Visa expiry', d: e.visaExpiry },
    { label: 'Emirates ID expiry', d: e.emiratesExpiry },
    { label: 'Labour card expiry', d: e.labourCardExpiry },
    { label: 'Insurance expiry', d: e.insuranceExpiry },
    { label: 'Medical expiry', d: e.medicalExpiry },
    { label: 'Licence expiry', d: e.drivingLicenseExpiry },
    { label: 'Last working day', d: e.lastWorkingDay },
  ].filter((x) => x.d).sort((a, b) => new Date(a.d).getTime() - new Date(b.d).getTime());
  const now = Date.now();

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <div className="space-y-5 lg:col-span-2">
        {(e.compliance.expired > 0 || e.compliance.missing > 0 || (e.flags.contractEndsInDays !== null && e.flags.contractEndsInDays <= 30 && e.flags.contractEndsInDays >= 0)) && (
          <div className="flex items-start gap-3 rounded-2xl border border-red-100 bg-red-50/60 px-4 py-3">
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-red-500" />
            <div className="text-xs text-red-800">
              {e.compliance.expired > 0 && <p><b>{e.compliance.expired}</b> document{e.compliance.expired === 1 ? '' : 's'} expired.</p>}
              {e.compliance.missing > 0 && <p><b>{e.compliance.missing}</b> mandatory document{e.compliance.missing === 1 ? '' : 's'} missing or unverified.</p>}
              {e.flags.contractEndsInDays !== null && e.flags.contractEndsInDays <= 30 && e.flags.contractEndsInDays >= 0 && <p>Contract ends in <b>{e.flags.contractEndsInDays}</b> days.</p>}
            </div>
          </div>
        )}
        <Card title="Personal" icon={User}>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
            <Field label="Full name" value={`${e.firstName} ${e.lastName}`} />
            <Field label="Gender" value={humanize(e.gender)} />
            <Field label="Date of birth" value={e.dateOfBirth && `${fmtDate(e.dateOfBirth)} (${Math.floor((now - new Date(e.dateOfBirth).getTime()) / (365.25 * 86400000))} yrs)`} />
            <Field label="Nationality" value={e.nationality} />
            <Field label="Marital status" value={humanize(e.maritalStatus)} />
            <Field label="Work email" value={e.email && <a className="text-primary-500 hover:underline" href={`mailto:${e.email}`}>{e.email}</a>} />
            <Field label="Personal email" value={e.personalEmail} />
            <Field label="Phone" value={e.phone} />
            <Field label="Accommodation" value={e.accommodation} />
            <div className="col-span-2 sm:col-span-3"><Field label="Address" value={e.address} /></div>
          </dl>
        </Card>
        <Card title="Employment & contract" icon={Briefcase}>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
            <Field label="Designation" value={e.designation} />
            <Field label="Department" value={e.department} />
            <Field label="Employment type" value={humanize(e.employmentType)} />
            <Field label="Contract type" value={humanize(e.contractType)} />
            <Field label="Contract" value={e.contractStart ? `${fmtDate(e.contractStart)} → ${e.contractEnd ? fmtDate(e.contractEnd) : 'open-ended'}` : null} />
            <Field label="Probation ends" value={e.probationEnd && <DateWithState d={e.probationEnd} days={14} />} />
            <Field label="Notice period" value={`${e.noticeDays ?? 30} days`} />
            <Field label="Service" value={`${years} years`} />
            <Field label="Work location" value={e.workLocation} />
            <Field label="Manager" value={e.manager && <Link href={`/admin/employees/${e.manager.id}`} className="text-primary-500 hover:underline">{e.manager.firstName} {e.manager.lastName}</Link>} />
            <Field label="Shift" value={e.shift && `${e.shift.name} (${e.shift.startTime}–${e.shift.endTime})`} />
            <Field label="Direct reports" value={e.reports?.length ? `${e.reports.length}` : null} />
            {e.exitReason && <Field label="Exit reason" value={humanize(e.exitReason)} />}
          </dl>
          {e.reports?.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-1.5">
              {e.reports.map((r: any) => (
                <Link key={r.id} href={`/admin/employees/${r.id}`} className="rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-semibold text-gray-600 hover:bg-primary-50 hover:text-primary-600">{r.firstName} {r.lastName}</Link>
              ))}
            </div>
          )}
        </Card>
        <Card title="UAE compliance details" icon={CreditCard}>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
            <Field label="Passport no." value={e.passportNo} mono />
            <Field label="Passport expiry" value={<DateWithState d={e.passportExpiry} />} />
            <Field label="Visa no." value={e.visaNo} mono />
            <Field label="Visa expiry" value={<DateWithState d={e.visaExpiry} />} />
            <Field label="Emirates ID" value={e.emiratesId} mono />
            <Field label="Emirates ID expiry" value={<DateWithState d={e.emiratesExpiry} />} />
            <Field label="Labour card no." value={e.labourCardNo} mono />
            <Field label="Labour card expiry" value={<DateWithState d={e.labourCardExpiry} />} />
            <Field label="MOHRE person code" value={e.molPersonCode} mono />
            <Field label="Insurance" value={[e.insuranceProvider, e.insurancePolicyNo].filter(Boolean).join(' · ')} />
            <Field label="Insurance expiry" value={<DateWithState d={e.insuranceExpiry} />} />
            <Field label="Medical fitness expiry" value={<DateWithState d={e.medicalExpiry} />} />
            <Field label="Driving licence" value={e.drivingLicenseNo} mono />
            <Field label="Licence expiry" value={<DateWithState d={e.drivingLicenseExpiry} />} />
          </dl>
        </Card>
      </div>

      <div className="space-y-5">
        <Card title="Pay & allowances" icon={Banknote}>
          <div className="space-y-2 text-sm">
            {[['Basic salary', e.basicSalary], ['Housing', e.housingAllowance], ['Transport', e.transportAllowance], ['Other', e.otherAllowance]].map(([l, v]) => (
              <div key={l as string} className="flex justify-between"><span className="text-gray-500">{l}</span><span className="font-semibold text-gray-800">{money(v as number, cur)}</span></div>
            ))}
            <div className="mt-2 flex justify-between border-t border-dashed border-gray-200 pt-2">
              <span className="font-semibold text-gray-700">Total package / month</span><span className="font-bold text-primary-500">{money(e.pay.totalPackage, cur)}</span>
            </div>
            <div className="flex justify-between text-xs text-gray-400"><span>Annual</span><span>{money(e.pay.annual, cur)}</span></div>
            {e.hourlyRate ? <div className="flex justify-between text-xs text-gray-400"><span>Hourly / OT base</span><span>{money(e.hourlyRate, cur, 2)}</span></div> : null}
          </div>
        </Card>
        <Card title="Bank" icon={Landmark}>
          <dl className="space-y-3">
            <Field label="Bank" value={e.bankName} />
            <Field label="Account" value={e.bankAccount} mono />
            <Field label="IBAN" value={e.iban} mono />
          </dl>
        </Card>
        <Card title="Emergency contact" icon={Phone}>
          <dl className="space-y-3">
            <Field label="Name" value={e.emergencyName} />
            <Field label="Phone" value={e.emergencyPhone} />
          </dl>
        </Card>
        <Card title="Key dates" icon={CalendarClock} bodyClass="p-0">
          <ul className="divide-y divide-gray-50">
            {dates.map((x) => {
              const past = new Date(x.d).getTime() < now;
              return (
                <li key={x.label} className="flex items-center justify-between px-5 py-2.5 text-sm">
                  <span className={past ? 'text-gray-400' : 'text-gray-600'}>{x.label}</span>
                  <span className={`font-semibold ${past ? 'text-gray-400' : 'text-gray-800'}`}>{fmtDate(x.d)}</span>
                </li>
              );
            })}
          </ul>
        </Card>
        {e.notes && <Card title="Notes" icon={HeartPulse}><p className="whitespace-pre-line text-sm text-gray-600">{e.notes}</p></Card>}
        {e.account && (
          <Card title="Employee portal" icon={ShieldCheck}>
            <p className="text-xs text-gray-500">
              {e.account.isActive ? 'Active' : 'Disabled'} · invited {fmtDate(e.account.invitedAt)} · last login {fmtDate(e.account.lastLogin, 'never')}
            </p>
          </Card>
        )}
      </div>
    </div>
  );
}
