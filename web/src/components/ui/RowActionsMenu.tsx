'use client';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { MoreHorizontal } from 'lucide-react';
import { clsx } from 'clsx';

export interface RowAction {
  label: string;
  icon?: React.ReactNode;
  onClick?: () => void;
  /** Renders the item as a link instead of a button. */
  href?: string;
  /** Opens href in a new tab. */
  external?: boolean;
  danger?: boolean;
  disabled?: boolean;
  /** Skip the item entirely (handy for permission-gated actions). */
  hidden?: boolean;
  title?: string;
}

interface Props {
  actions: RowAction[];
  /** Accessible label / tooltip of the trigger. */
  label?: string;
  className?: string;
  /** Forwarded to the trigger button (guided tours). */
  'data-tour'?: string;
}

/**
 * Compact "⋯" row menu. The menu is rendered in a portal with fixed positioning,
 * so it is never clipped by `overflow-hidden` table/card wrappers.
 */
export default function RowActionsMenu({ actions, label = 'More actions', className, ...rest }: Props) {
  const items = actions.filter(a => !a.hidden);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; up: boolean } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  const place = useCallback(() => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const mh = menu.current?.offsetHeight || items.length * 36 + 8;
    const mw = menu.current?.offsetWidth || 192;
    const up = r.bottom + mh + 8 > window.innerHeight && r.top - mh - 8 > 0;
    const left = Math.max(8, Math.min(r.right - mw, window.innerWidth - mw - 8));
    setPos({ top: up ? r.top - mh - 4 : r.bottom + 4, left, up });
  }, [items.length]);

  useLayoutEffect(() => { if (open) place(); }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      const t = e.target as Node;
      if (menu.current?.contains(t) || btn.current?.contains(t)) return;
      setOpen(false);
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const reflow = () => setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('touchstart', close);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', reflow, true);
    window.addEventListener('resize', reflow);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('touchstart', close);
      document.removeEventListener('keydown', key);
      window.removeEventListener('scroll', reflow, true);
      window.removeEventListener('resize', reflow);
    };
  }, [open]);

  if (!items.length) return null;

  const itemCls = (a: RowAction) => clsx(
    'w-full flex items-center gap-2.5 px-3 py-2 text-sm text-left transition-colors',
    a.disabled ? 'opacity-40 cursor-not-allowed' : a.danger ? 'text-red-600 hover:bg-red-50' : 'text-gray-700 hover:bg-gray-50',
  );

  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => { e.stopPropagation(); setOpen(o => !o); }}
        className={clsx('inline-flex items-center justify-center w-8 h-8 rounded-lg text-gray-500 hover:text-gray-800 hover:bg-gray-100 transition-colors', open && 'bg-gray-100 text-gray-800', className)}
        {...rest}
      >
        <MoreHorizontal size={16} />
      </button>
      {open && typeof document !== 'undefined' && createPortal(
        <div
          ref={menu}
          role="menu"
          onClick={(e) => e.stopPropagation()}
          style={{ position: 'fixed', top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
          className="z-[200] min-w-[11rem] max-w-[16rem] py-1 bg-white rounded-xl border border-gray-100 shadow-lg shadow-gray-900/10"
        >
          {items.map((a, i) => {
            const body = (<>{a.icon && <span className="shrink-0 text-current opacity-80">{a.icon}</span>}<span className="truncate">{a.label}</span></>);
            if (a.href && !a.disabled) {
              return a.external
                ? <a key={i} role="menuitem" href={a.href} target="_blank" rel="noreferrer" title={a.title} className={itemCls(a)} onClick={() => setOpen(false)}>{body}</a>
                : <Link key={i} role="menuitem" href={a.href} title={a.title} className={itemCls(a)} onClick={() => setOpen(false)}>{body}</Link>;
            }
            return (
              <button key={i} type="button" role="menuitem" disabled={a.disabled} title={a.title} className={itemCls(a)}
                onClick={() => { setOpen(false); a.onClick?.(); }}>
                {body}
              </button>
            );
          })}
        </div>,
        document.body,
      )}
    </>
  );
}
