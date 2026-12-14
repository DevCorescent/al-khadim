'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { ArrowRight, Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { apiError, useEmployeeAuth } from '@/lib/employeeAuth';
import AuthShell from '../_components/AuthShell';
import { Spinner } from '@/components/ui/Loaders';
import { btnPrimary, input, label } from '../_components/ui';

export default function EmployeeLoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const { login } = useEmployeeAuth();
  const router = useRouter();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await login(email.trim(), password);
      toast.success('Welcome back!');
      router.replace('/employee/dashboard');
    } catch (err) {
      toast.error(apiError(err, 'Sign in failed'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell eyebrow="Employee portal" title="Sign in" subtitle="Use the email address HR invited you with."
      footer={<>First time here? <Link href="/employee/activate" className="font-semibold text-[#102638] underline decoration-[#C3A16A] underline-offset-4">Activate your account</Link><br /><Link href="/" className="mt-3 inline-block text-xs text-[#102638]/45">← Back to website</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className={label}>Email</label>
          <div className="relative">
            <Mail size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#102638]/35" />
            <input type="email" inputMode="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className={`${input} pl-11`} />
          </div>
        </div>
        <div>
          <label className={label}>Password</label>
          <div className="relative">
            <Lock size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#102638]/35" />
            <input type={show ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" className={`${input} px-11`} />
            <button type="button" tabIndex={-1} onClick={() => setShow(!show)} className="absolute right-4 top-1/2 -translate-y-1/2 text-[#102638]/40">{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
          </div>
          <div className="mt-2 text-right">
            <Link href={`/employee/forgot-password${email ? `?email=${encodeURIComponent(email.trim())}` : ''}`} className="text-xs font-semibold text-[#102638]/60 hover:text-[#102638]">Forgot password?</Link>
          </div>
        </div>
        <button type="submit" disabled={loading} className={`${btnPrimary} w-full py-3.5`}>
          {loading ? <><Spinner size={15} onDark /> Signing in…</> : <>Sign in <ArrowRight size={16} /></>}
        </button>
      </form>
    </AuthShell>
  );
}
