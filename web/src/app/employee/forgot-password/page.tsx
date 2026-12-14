'use client';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import axios from 'axios';
import toast from 'react-hot-toast';
import { ArrowRight, MailCheck } from 'lucide-react';
import { API_BASE } from '@/lib/portalApi';
import { apiError } from '@/lib/employeeAuth';
import AuthShell from '../_components/AuthShell';
import { FullPageLoader, Spinner } from '@/components/ui/Loaders';
import { btnGhost, btnPrimary, input, label } from '../_components/ui';

function ForgotForm() {
  const params = useSearchParams();
  const router = useRouter();
  const [step, setStep] = useState<'email' | 'reset'>('email');
  const [email, setEmail] = useState(params.get('email') || '');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const requestCode = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setLoading(true);
    try {
      const { data } = await axios.post(`${API_BASE}/api/employee-portal/auth/forgot-password`, { email: email.trim() });
      toast.success(data.devCode ? `Dev mode — your code is ${data.devCode}` : 'Check your email for a reset code', { duration: data.devCode ? 15000 : 4000 });
      setStep('reset');
    } catch (err) {
      toast.error(apiError(err));
    } finally {
      setLoading(false);
    }
  };

  const reset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) return toast.error('Password must be at least 8 characters');
    setLoading(true);
    try {
      await axios.post(`${API_BASE}/api/employee-portal/auth/reset-password`, { email: email.trim(), otp: otp.trim(), password });
      toast.success('Password updated — please sign in');
      router.replace('/employee/login');
    } catch (err) {
      toast.error(apiError(err, 'Reset failed'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell eyebrow="Reset password" title={step === 'email' ? 'Forgot your password?' : 'Choose a new password'}
      subtitle={step === 'email' ? 'We will email you a 6-digit code to reset it.' : <>If <b className="text-[#102638]">{email}</b> has an active portal account, a code is on its way.</>}
      footer={<Link href="/employee/login" className="font-semibold text-[#102638] underline decoration-[#C3A16A] underline-offset-4">Back to sign in</Link>}>
      {step === 'email' ? (
        <form onSubmit={requestCode} className="space-y-4">
          <div>
            <label className={label}>Email</label>
            <input type="email" inputMode="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={input} />
          </div>
          <button type="submit" disabled={loading} className={`${btnPrimary} w-full py-3.5`}>{loading ? <><Spinner size={15} onDark /> Sending…</> : <>Send code <ArrowRight size={16} /></>}</button>
        </form>
      ) : (
        <form onSubmit={reset} className="space-y-4">
          <div className="flex items-center gap-3 rounded-2xl bg-[#F7F5F0] px-4 py-3 text-xs text-[#102638]/70"><MailCheck size={18} className="shrink-0 text-[#C3A16A]" />The code is valid for 10 minutes.</div>
          <div>
            <label className={label}>Reset code</label>
            <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} placeholder="000000" className={`${input} font-mono text-lg tracking-[0.4em]`} />
          </div>
          <div>
            <label className={label}>New password</label>
            <input type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" className={input} />
          </div>
          <button type="submit" disabled={loading || otp.length !== 6} className={`${btnPrimary} w-full py-3.5`}>{loading ? <><Spinner size={15} onDark /> Saving…</> : 'Update password'}</button>
          <button type="button" disabled={loading} onClick={() => requestCode()} className={`${btnGhost} w-full`}>Send a new code</button>
        </form>
      )}
    </AuthShell>
  );
}

export default function ForgotPasswordPage() {
  return <Suspense fallback={<FullPageLoader />}><ForgotForm /></Suspense>;
}
