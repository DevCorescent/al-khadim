'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { BadgeCheck, CalendarDays, Clock, Receipt } from 'lucide-react';

/** Split-screen frame shared by the portal's sign-in, activation and reset pages. */
export default function AuthShell({ eyebrow, title, subtitle, children, footer }: {
  eyebrow: string; title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-[#F7F5F0] lg:flex-row">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-[#102638] p-14 lg:flex lg:w-5/12">
        <div className="pointer-events-none absolute -right-40 -top-40 h-[520px] w-[520px] rounded-full bg-[#C3A16A]/15 blur-[110px]" />
        <Link href="/" className="relative z-10 flex items-center gap-2.5">
          <img src="/brand/logo-96.png" alt="Al Khadim" className="h-10 w-10 rounded-full ring-1 ring-[#C3A16A]/50" />
          <span className="text-lg font-bold text-white">Al Khadim</span>
        </Link>
        <div className="relative z-10">
          <p className="mb-4 text-xs font-bold uppercase tracking-[0.2em] text-[#C3A16A]">Employee self-service</p>
          <h2 className="mb-6 text-4xl font-bold leading-tight text-white">Your work day,<br /><span className="text-[#C3A16A]">in your pocket.</span></h2>
          <ul className="space-y-3 text-sm text-white/70">
            {[[Clock, 'Clock in and out from site'], [CalendarDays, 'Request leave and see your balance'], [Receipt, 'Download your payslips'], [BadgeCheck, 'Keep your visa & ID documents current']].map(([Icon, t]: any) => (
              <li key={t} className="flex items-center gap-3"><span className="grid h-8 w-8 place-items-center rounded-full bg-white/10 text-[#C3A16A]"><Icon size={15} /></span>{t}</li>
            ))}
          </ul>
        </div>
        <p className="relative z-10 text-xs text-white/35">© {new Date().getFullYear()} Al Khadim LLC · UAE</p>
      </div>

      <div className="flex flex-1 items-center justify-center px-5 py-10">
        <div className="w-full max-w-md">
          <Link href="/" className="mb-8 flex items-center gap-2.5 lg:hidden">
            <img src="/brand/logo-96.png" alt="Al Khadim" className="h-10 w-10 rounded-full ring-1 ring-[#C3A16A]/50" />
            <div className="leading-tight">
              <p className="font-bold text-[#102638]">Al Khadim</p>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#C3A16A]">Employee portal</p>
            </div>
          </Link>
          <div className="rounded-3xl border border-[#102638]/[0.07] bg-white p-6 shadow-[0_30px_60px_-40px_rgba(16,38,56,0.6)] sm:p-8">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[#C3A16A]">{eyebrow}</p>
            <h1 className="mb-1.5 text-2xl font-bold tracking-tight text-[#102638]">{title}</h1>
            {subtitle && <p className="mb-6 text-sm text-[#102638]/55">{subtitle}</p>}
            {children}
          </div>
          {footer && <div className="mt-6 text-center text-sm text-[#102638]/55">{footer}</div>}
        </div>
      </div>
    </div>
  );
}
