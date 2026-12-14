'use client';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Send } from 'lucide-react';
import { errorText, mailApi } from '@/lib/mail/api';

function UndoBody({ id, seconds, outboxId, onUndone }: { id: string; seconds: number; outboxId: string; onUndone: () => void }) {
  const [left, setLeft] = useState(seconds);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setLeft((l) => {
      if (l <= 1) { clearInterval(t); setTimeout(() => { toast.dismiss(id); toast.success('Message sent', { id: `sent-${outboxId}` }); }, 0); return 0; }
      return l - 1;
    }), 1000);
    return () => clearInterval(t);
  }, [id, outboxId]);
  const undo = async () => {
    setBusy(true);
    try {
      await mailApi.cancelSend(outboxId);
      toast.dismiss(id);
      toast('Sending cancelled. Your draft is open again.', { icon: '↩️' });
      onUndone();
    } catch (e: any) {
      toast.dismiss(id);
      toast.error(e?.response?.status === 409 ? 'Too late: the message was already sent' : errorText(e, 'Could not undo'));
    }
  };
  return (
    <div className="flex items-center gap-3 pl-1 pr-0.5 text-[13.5px]" role="status">
      <Send size={15} className="text-[#C3A16A] shrink-0" />
      <span className="font-medium">Sending… <span className="text-white/50 tabular-nums">{left}s</span></span>
      <button onClick={undo} disabled={busy} className="ml-2 h-8 px-3 rounded-lg font-bold text-[#C3A16A] hover:bg-white/10 disabled:opacity-60">Undo</button>
    </div>
  );
}

/** "Sending… Undo" toast for the undo-send window; Undo calls POST /mail/send/:id/cancel. */
export function showUndoSend(outboxId: string, seconds: number, onUndone: () => void) {
  toast((t) => <UndoBody id={t.id} seconds={seconds} outboxId={outboxId} onUndone={onUndone} />, {
    id: `undo-${outboxId}`,
    duration: seconds * 1000 + 500,
    position: 'bottom-left',
    style: { background: '#102638', color: '#fff', borderRadius: 14, padding: '8px 10px', boxShadow: '0 18px 40px -12px rgba(8,21,32,0.6)' },
  });
}
