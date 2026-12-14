'use client';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import toast from 'react-hot-toast';
import { ArrowRight, Eye, EyeOff, KeyRound } from 'lucide-react';
import { apiError, useEmployeeAuth } from '@/lib/employeeAuth';
import AuthShell from '../_components/AuthShell';
import { FullPageLoader, Spinner } from '@/components/ui/Loaders';
import { btnPrimary, input, label } from '../_components/ui';

function ActivateForm() {
  const params = useSearchParams();
  const router = useRouter();
  const { activate } = useEmployeeAuth();
  const [email, setEmail] = useState(params.get('email') || '');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) return toast.error('Password must be at least 8 characters');
    if (password !== confirm) return toast.error('Passwords do not match');
    setLoading(true);
    try {
      await activate(email.trim(), otp.trim(), password);
      toast.success('Your account is ready');
      router.replace('/employee/dashboard');
    } catch (err) {
      toast.error(apiError(err, 'Activation failed'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell eyebrow="Activate account" title="Set up your portal access"
      subtitle="Enter the 6-digit code from your invitation email and choose a password."
      footer={<>Already activated? <Link href="/employee/login" className="font-semibold text-[#102638] underline decoration-[#C3A16A] underline-offset-4">Sign in</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className={label}>Email</label>
          <input type="email" inputMode="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={input} />
        </div>
        <div>
          <label className={label}>Activation code</label>
          <div className="relative">
            <KeyRound size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#102638]/35" />
            <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
              placeholder="000000" className={`${input} pl-11 font-mono text-lg tracking-[0.4em]`} />
          </div>
        </div>
        <div>
          <label className={label}>New password</label>
          <div className="relative">
            <input type={show ? 'text' : 'password'} autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" className={`${input} pr-11`} />
            <button type="button" tabIndex={-1} onClick={() => setShow(!show)} className="absolute right-4 top-1/2 -translate-y-1/2 text-[#102638]/40">{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
          </div>
        </div>
        <div>
          <label className={label}>Confirm password</label>
          <input type={show ? 'text' : 'password'} autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} className={input} />
        </div>
        <button type="submit" disabled={loading || otp.length !== 6} className={`${btnPrimary} w-full py-3.5`}>
          {loading ? <><Spinner size={15} onDark /> Activating…</> : <>Activate &amp; sign in <ArrowRight size={16} /></>}
        </button>
        <p className="text-center text-xs text-[#102638]/45">Code expired? Ask HR to resend your invitation.</p>
      </form>
    </AuthShell>
  );
}

export default function ActivatePage() {
  return <Suspense fallback={<FullPageLoader />}><ActivateForm /></Suspense>;
}
