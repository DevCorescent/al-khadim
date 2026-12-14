'use client';
import { useEffect, useState } from 'react';
import { FullPageLoader } from '@/components/ui/Loaders';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  CalendarDays, ClipboardList, FileText, Home, LogOut, MoreHorizontal, Receipt, Timer, User, X,
} from 'lucide-react';
import { useEmployeeAuth } from '@/lib/employeeAuth';

const PUBLIC_PATHS = ['/employee/login', '/employee/activate', '/employee/forgot-password'];

const NAV = [
  { href: '/employee/dashboard', icon: Home, label: 'Home' },
  { href: '/employee/attendance', icon: Timer, label: 'Attendance' },
  { href: '/employee/timesheets', icon: ClipboardList, label: 'Work log' },
  { href: '/employee/leave', icon: CalendarDays, label: 'Leave' },
  { href: '/employee/payslips', icon: Receipt, label: 'Payslips' },
  { href: '/employee/documents', icon: FileText, label: 'Documents' },
  { href: '/employee/profile', icon: User, label: 'Profile' },
];
const BOTTOM = NAV.slice(0, 4);
const MORE = NAV.slice(4);

export default function EmployeeLayout({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, _hasHydrated, employee, logout } = useEmployeeAuth();
  const router = useRouter();
  const pathname = usePathname();
  const isPublic = PUBLIC_PATHS.some((p) => pathname.startsWith(p));
  const [more, setMore] = useState(false);

  useEffect(() => {
    if (!_hasHydrated) return;
    if (!isPublic && !isAuthenticated) router.replace('/employee/login');
    else if (pathname === '/employee/login' && isAuthenticated) router.replace('/employee/dashboard');
    else if (pathname === '/employee' && isAuthenticated) router.replace('/employee/dashboard');
  }, [_hasHydrated, isAuthenticated, isPublic, pathname, router]);

  useEffect(() => setMore(false), [pathname]);

  if (!_hasHydrated) return <FullPageLoader />;
  if (isPublic) return <>{children}</>;
  if (!isAuthenticated) return <FullPageLoader label="Redirecting to sign in…" />;

  const signOut = () => logout().then(() => router.replace('/employee/login'));
  const active = (href: string) => pathname === href || pathname.startsWith(href + '/');
  const initials = `${employee?.firstName?.[0] || ''}${employee?.lastName?.[0] || ''}`.toUpperCase();

  return (
    // -mb offsets the root layout's mobile padding reserved for the public bottom nav (hidden here).
    <div className="isolate -mb-[88px] flex min-h-screen flex-col bg-[#F7F5F0] lg:mb-0">
      <header className="fixed inset-x-0 top-0 z-50 flex h-14 items-center gap-3 border-b border-white/10 bg-[#102638] px-4 text-white lg:px-6"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <Link href="/employee/dashboard" className="flex items-center gap-2.5">
          <img src="/brand/logo-96.png" alt="Al Khadim" className="h-8 w-8 rounded-full ring-1 ring-[#C3A16A]/50" />
          <div className="leading-tight">
            <p className="text-sm font-bold">Al Khadim</p>
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#C3A16A]">Employee portal</p>
          </div>
        </Link>
        <div className="flex-1" />
        <Link href="/employee/profile" className="flex items-center gap-2">
          <div className="hidden text-right sm:block">
            <p className="text-sm font-semibold leading-tight">{employee?.firstName} {employee?.lastName}</p>
            <p className="text-[10px] text-white/55">{employee?.employeeId}</p>
          </div>
          <div className="grid h-9 w-9 place-items-center rounded-full bg-[#C3A16A] text-xs font-bold text-[#102638]">{initials || <User size={16} />}</div>
        </Link>
      </header>

      <div className="flex flex-1 pt-14">
        <aside className="fixed bottom-0 left-0 top-14 hidden w-60 flex-col border-r border-[#102638]/[0.07] bg-white px-3 py-6 lg:flex">
          <nav className="flex-1 space-y-1">
            {NAV.map(({ href, icon: Icon, label }) => (
              <Link key={href} href={href}
                className={`flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-[13.5px] font-semibold transition ${active(href) ? 'bg-[#102638] text-white shadow-[0_10px_22px_-14px_rgba(16,38,56,0.9)]' : 'text-[#102638]/65 hover:bg-[#F7F5F0] hover:text-[#102638]'}`}>
                <Icon size={17} className={active(href) ? 'text-[#C3A16A]' : ''} />
                {label}
              </Link>
            ))}
          </nav>
          <button onClick={signOut} className="flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-[13.5px] font-semibold text-[#102638]/65 hover:bg-[#F7F5F0]">
            <LogOut size={17} /> Sign out
          </button>
        </aside>

        <main className="w-full flex-1 pb-28 lg:ml-60 lg:pb-10">
          <div className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-6 lg:py-8">{children}</div>
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-50 flex border-t border-[#102638]/10 bg-white/95 backdrop-blur-xl lg:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        {BOTTOM.map(({ href, icon: Icon, label }) => (
          <Link key={href} href={href} className={`flex flex-1 flex-col items-center gap-1 py-2.5 text-[10.5px] font-semibold ${active(href) ? 'text-[#102638]' : 'text-[#102638]/45'}`}>
            <span className={`grid h-7 w-12 place-items-center rounded-full ${active(href) ? 'bg-[#C3A16A]/25' : ''}`}><Icon size={19} strokeWidth={active(href) ? 2.4 : 1.9} /></span>
            {label}
          </Link>
        ))}
        <button onClick={() => setMore(true)} className={`flex flex-1 flex-col items-center gap-1 py-2.5 text-[10.5px] font-semibold ${MORE.some((m) => active(m.href)) ? 'text-[#102638]' : 'text-[#102638]/45'}`}>
          <span className={`grid h-7 w-12 place-items-center rounded-full ${MORE.some((m) => active(m.href)) ? 'bg-[#C3A16A]/25' : ''}`}><MoreHorizontal size={19} /></span>
          More
        </button>
      </nav>

      {more && (
        <div className="fixed inset-0 z-[60] lg:hidden" onClick={() => setMore(false)}>
          <div className="absolute inset-0 bg-[#102638]/40 backdrop-blur-sm" />
          <div className="absolute inset-x-0 bottom-0 rounded-t-3xl bg-white p-4 pb-8" onClick={(e) => e.stopPropagation()} style={{ paddingBottom: 'calc(2rem + env(safe-area-inset-bottom))' }}>
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-bold text-[#102638]">More</p>
              <button onClick={() => setMore(false)} className="grid h-8 w-8 place-items-center rounded-full bg-[#F7F5F0] text-[#102638]"><X size={16} /></button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {MORE.map(({ href, icon: Icon, label }) => (
                <Link key={href} href={href} className="flex flex-col items-center gap-2 rounded-2xl bg-[#F7F5F0] py-4 text-xs font-semibold text-[#102638]">
                  <Icon size={20} className="text-[#C3A16A]" />{label}
                </Link>
              ))}
            </div>
            <button onClick={signOut} className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border border-[#102638]/10 py-3 text-sm font-semibold text-[#102638]">
              <LogOut size={16} /> Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
