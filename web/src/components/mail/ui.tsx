'use client';
/** Small building blocks shared by the mail app. */
import { forwardRef, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { clsx } from 'clsx';
import { avatarColor, initials } from '@/lib/mail/format';

export const cx = clsx;

/* ───────────── Icon button ───────────── */

type IconBtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean; size?: 'sm' | 'md'; tone?: 'default' | 'onDark' };

export const IconButton = forwardRef<HTMLButtonElement, IconBtnProps>(function IconButton(
  { label, active, size = 'md', tone = 'default', className, children, ...rest }, ref,
) {
  return (
    <button ref={ref} type="button" aria-label={label} title={label} {...rest}
      className={cx(
        'inline-flex items-center justify-center shrink-0 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C3A16A]/60 disabled:opacity-40 disabled:pointer-events-none',
        size === 'sm' ? 'w-7 h-7' : 'w-8 h-8',
        tone === 'onDark'
          ? 'text-white/80 hover:text-white hover:bg-white/10'
          : active ? 'bg-[#102638]/[0.08] text-[#102638]' : 'text-slate-500 hover:text-[#102638] hover:bg-[#102638]/[0.06]',
        className,
      )}>
      {children}
    </button>
  );
});

/* ───────────── Avatar ───────────── */

export function Avatar({ name, email, size = 36, className }: { name?: string | null; email?: string; size?: number; className?: string }) {
  return (
    <span aria-hidden className={cx('inline-flex items-center justify-center rounded-full text-white font-semibold shrink-0 select-none', className)}
      style={{ width: size, height: size, background: avatarColor(email || name || '?'), fontSize: Math.max(10, Math.round(size * 0.36)) }}>
      {initials(name || email)}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-md border border-slate-200 bg-white text-[11px] font-semibold text-slate-500 shadow-[0_1px_0_rgba(16,38,56,0.08)]">{children}</kbd>;
}

/* ───────────── Popover / menu ───────────── */

export interface PopoverProps {
  trigger: (p: { open: boolean; toggle: () => void; ref: React.Ref<any> }) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: 'start' | 'end';
  side?: 'bottom' | 'top';
  width?: number;
  className?: string;
}

/** Click-to-open floating panel rendered in a portal, kept inside the viewport. */
export function Popover({ trigger, children, align = 'start', side = 'bottom', width = 240, className }: PopoverProps) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const close = useCallback(() => setOpen(false), []);

  useLayoutEffect(() => {
    if (!open || !anchor.current) return;
    const place = () => {
      const r = anchor.current!.getBoundingClientRect();
      const h = panel.current?.offsetHeight || 0;
      const w = Math.min(width, window.innerWidth - 16);
      let left = align === 'end' ? r.right - w : r.left;
      left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
      let top = side === 'top' ? r.top - h - 6 : r.bottom + 6;
      if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
      if (top < 8) top = 8;
      setPos({ top, left });
    };
    place();
    const raf = requestAnimationFrame(place);
    window.addEventListener('resize', place);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', place); };
  }, [open, align, side, width]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (panel.current?.contains(t) || anchor.current?.contains(t)) return;
      // A nested popover (e.g. "Move to…" inside "More") lives in its own portal: keep the parent open.
      if ((t as Element).closest?.('[data-mail-popover]')) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); anchor.current?.focus(); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey, true); };
  }, [open]);

  useEffect(() => { if (open) requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>('[role=menuitem],input,button')?.focus()); }, [open]);

  return (
    <>
      {trigger({ open, toggle: () => setOpen((o) => !o), ref: anchor })}
      {open && typeof document !== 'undefined' && createPortal(
        <motion.div ref={panel} data-mail-popover="" initial={{ opacity: 0, y: -4, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.12 }}
          className={cx('fixed z-[120] rounded-xl border border-slate-200/80 bg-white shadow-[0_16px_40px_-12px_rgba(16,38,56,0.28)] py-1.5 max-h-[70vh] overflow-y-auto', className)}
          style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: Math.min(width, typeof window !== 'undefined' ? window.innerWidth - 16 : width) }}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
            const items = Array.from(panel.current?.querySelectorAll<HTMLElement>('[role=menuitem]') || []);
            if (!items.length) return;
            e.preventDefault();
            const i = items.indexOf(document.activeElement as HTMLElement);
            items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
          }}>
          {children(close)}
        </motion.div>,
        document.body,
      )}
    </>
  );
}

export function MenuItem({ icon, children, onClick, danger, hint, active }: { icon?: ReactNode; children: ReactNode; onClick?: () => void; danger?: boolean; hint?: ReactNode; active?: boolean }) {
  return (
    <button type="button" role="menuitem" onClick={onClick}
      className={cx('w-full flex items-center gap-2.5 h-9 px-3 text-[13px] text-left outline-none transition-colors',
        danger ? 'text-red-600 hover:bg-red-50 focus:bg-red-50' : 'text-slate-700 hover:bg-[#F7F5F0] focus:bg-[#F7F5F0]',
        active && 'font-semibold text-[#102638]')}>
      {icon && <span className={cx('shrink-0', danger ? 'text-red-500' : 'text-slate-400')}>{icon}</span>}
      <span className="flex-1 min-w-0 truncate">{children}</span>
      {hint && <span className="text-[11px] text-slate-400 shrink-0">{hint}</span>}
    </button>
  );
}

export const MenuLabel = ({ children }: { children: ReactNode }) => (
  <div className="px-3 pt-2 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-slate-400">{children}</div>
);
export const MenuSep = () => <div className="my-1.5 h-px bg-slate-100" />;

/* ───────────── Dialog with focus trap ───────────── */

export function useFocusTrap(active: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active) return;
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const sel = 'a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"]),[contenteditable="true"]';
    requestAnimationFrame(() => {
      if (el && !el.contains(document.activeElement)) (el.querySelector<HTMLElement>('[autofocus],[data-autofocus]') || el.querySelector<HTMLElement>(sel))?.focus();
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !el) return;
      const items = Array.from(el.querySelectorAll<HTMLElement>(sel)).filter((n) => n.offsetParent !== null);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [active]);
  return ref;
}

export function Dialog({ open, onClose, title, description, children, width = 520, footer, busy, hideClose, labelledBy }: {
  open: boolean; onClose: () => void; title?: ReactNode; description?: ReactNode; children: ReactNode; width?: number; footer?: ReactNode; busy?: boolean; hideClose?: boolean; labelledBy?: string;
}) {
  const trap = useFocusTrap(open);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center sm:p-4">
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
            className="absolute inset-0 bg-[#081520]/40 backdrop-blur-[2px]" onClick={() => !busy && onClose()} />
          <motion.div ref={trap} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} aria-labelledby={labelledBy}
            initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
            className="relative w-full bg-white rounded-t-2xl sm:rounded-2xl shadow-[0_30px_80px_-20px_rgba(8,21,32,0.45)] max-h-[92vh] flex flex-col"
            style={{ maxWidth: width }}>
            {(title || !hideClose) && (
              <div className="flex items-start gap-3 px-6 pt-5 pb-3">
                <div className="flex-1 min-w-0">
                  {title && <h2 className="text-[16px] font-bold text-[#102638] leading-snug">{title}</h2>}
                  {description && <p className="text-[13px] text-slate-500 mt-1 leading-relaxed">{description}</p>}
                </div>
                {!hideClose && <IconButton label="Close" onClick={onClose} disabled={busy} className="-mr-2 -mt-1"><X size={17} /></IconButton>}
              </div>
            )}
            <div className={cx('px-6 pb-5 overflow-y-auto flex-1 min-h-0', !title && hideClose && 'pt-6')}>{children}</div>
            {footer && <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-end gap-2 bg-slate-50/60 rounded-b-2xl">{footer}</div>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/* ───────────── Buttons ───────────── */

export function Button({ variant = 'secondary', size = 'md', className, children, loading, ...rest }:
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'gold'; size?: 'sm' | 'md'; loading?: boolean }) {
  return (
    <button type="button" {...rest} disabled={rest.disabled || loading} aria-busy={loading || undefined}
      className={cx('inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C3A16A]/60 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap',
        size === 'sm' ? 'h-8 px-3 text-[12.5px]' : 'h-10 px-4 text-[13.5px]',
        variant === 'primary' && 'bg-[#102638] text-white hover:bg-[#0B1B29] shadow-[0_6px_16px_-8px_rgba(16,38,56,0.7)]',
        variant === 'gold' && 'bg-[#C3A16A] text-[#102638] hover:bg-[#B8945B]',
        variant === 'secondary' && 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 hover:border-slate-300',
        variant === 'ghost' && 'text-slate-600 hover:bg-slate-100',
        variant === 'danger' && 'bg-red-600 text-white hover:bg-red-700',
        className)}>
      {loading && <span className={cx('loader-ring inline-block', (variant === 'primary' || variant === 'danger') && 'on-dark')} style={{ width: 14, height: 14 }} />}
      {children}
    </button>
  );
}

export function Field({ label, hint, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="block text-[12px] font-semibold text-slate-600 mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-[11.5px] text-slate-400 mt-1">{hint}</span>}
    </label>
  );
}

export const inputCls = 'w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-[13.5px] text-slate-800 placeholder:text-slate-400 outline-none focus:border-[#C3A16A] focus:ring-2 focus:ring-[#C3A16A]/20 transition';
