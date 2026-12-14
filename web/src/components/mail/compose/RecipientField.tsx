'use client';
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { mailApi } from '@/lib/mail/api';
import type { Address, Contact } from '@/lib/mail/types';
import { displayName, isEmail, parseAddress } from '@/lib/mail/format';
import { Avatar, cx } from '../ui';

const SOURCE_LABEL: Record<string, string> = { crm: 'CRM', client: 'Client', contact: 'Contact', candidate: 'Candidate', mail: 'Recent' };

/** To / Cc / Bcc field: chips with contact autocomplete (GET /mail/contacts). */
export default function RecipientField({ label, value, onChange, autoFocus, trailing }: {
  label: string; value: Address[]; onChange: (v: Address[]) => void; autoFocus?: boolean; trailing?: React.ReactNode;
}) {
  const [text, setText] = useState('');
  const [results, setResults] = useState<Contact[]>([]);
  const [hi, setHi] = useState(0);
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const listId = `rcpt-${label.toLowerCase()}`;

  useEffect(() => {
    const q = text.trim();
    if (q.length < 1) { setResults([]); return; }
    let live = true;
    const t = setTimeout(() => {
      mailApi.contacts(q).then((r) => {
        if (!live) return;
        const taken = new Set(value.map((v) => v.email.toLowerCase()));
        setResults(r.filter((c) => !taken.has(c.email.toLowerCase())).slice(0, 8));
        setHi(0);
      }).catch(() => live && setResults([]));
    }, 160);
    return () => { live = false; clearTimeout(t); };
  }, [text, value]);

  const add = (list: Address[]) => {
    const taken = new Set(value.map((v) => v.email.toLowerCase()));
    const fresh = list.filter((a) => !taken.has(a.email.toLowerCase()) && (taken.add(a.email.toLowerCase()), true));
    if (fresh.length) onChange([...value, ...fresh]);
    setText(''); setResults([]);
  };

  const commit = () => {
    const parts = (text.includes('<') ? text.split(/[,;]+/) : text.split(/[,;\s]+/)).map((s) => s.trim()).filter(Boolean);
    const parsed = parts.map(parseAddress).filter(Boolean) as Address[];
    if (parsed.length) add(parsed);
    return parsed.length > 0;
  };

  const showList = focused && results.length > 0;

  return (
    <div className="relative flex items-start gap-2 px-4 min-h-[44px] border-b border-slate-100">
      <label htmlFor={`${listId}-in`} className="pt-[13px] text-[13px] text-slate-400 w-9 shrink-0">{label}</label>
      <div className="flex-1 min-w-0 flex flex-wrap items-center gap-1.5 py-[7px]" onClick={() => input.current?.focus()}>
        {value.map((a) => {
          const bad = !isEmail(a.email);
          return (
            <span key={a.email} title={a.email}
              className={cx('inline-flex items-center gap-1.5 h-7 pl-1 pr-1 rounded-full text-[12.5px] max-w-full',
                bad ? 'bg-red-50 text-red-700 ring-1 ring-red-200' : 'bg-[#F1F4F7] text-slate-700 ring-1 ring-slate-200/70')}>
              <Avatar name={a.name} email={a.email} size={20} />
              <span className="truncate max-w-[200px]">{a.name || a.email}</span>
              <button type="button" aria-label={`Remove ${a.email}`} onClick={(e) => { e.stopPropagation(); onChange(value.filter((x) => x.email !== a.email)); }}
                className="w-5 h-5 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-white">
                <X size={12} />
              </button>
            </span>
          );
        })}
        <input id={`${listId}-in`} ref={input} value={text} autoFocus={autoFocus} autoComplete="off"
          role="combobox" aria-expanded={showList} aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={showList ? `${listId}-${hi}` : undefined}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => { setTimeout(() => setFocused(false), 120); commit(); }}
          onPaste={(e) => {
            const t = e.clipboardData.getData('text');
            if (/[,;\n]/.test(t)) {
              e.preventDefault();
              const parsed = t.split(/[,;\n]+/).map(parseAddress).filter(Boolean) as Address[];
              add(parsed);
            }
          }}
          onKeyDown={(e) => {
            if (showList && e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => (h + 1) % results.length); return; }
            if (showList && e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => (h - 1 + results.length) % results.length); return; }
            if (e.key === 'Enter' || e.key === 'Tab' || e.key === ',' || e.key === ';') {
              if (showList && (e.key === 'Enter' || e.key === 'Tab')) { e.preventDefault(); const c = results[hi]; add([{ name: c.name, email: c.email }]); return; }
              if (text.trim()) { if (commit() || e.key !== 'Tab') e.preventDefault(); }
            }
            if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1));
            if (e.key === 'Escape' && showList) { e.stopPropagation(); setResults([]); }
          }}
          className="flex-1 min-w-[120px] h-7 bg-transparent outline-none text-[13.5px] text-slate-800" />
      </div>
      {trailing && <div className="pt-[9px] shrink-0">{trailing}</div>}

      {showList && (
        <ul id={listId} role="listbox" className="absolute left-12 right-4 top-full mt-1 z-20 rounded-xl bg-white ring-1 ring-slate-200 shadow-[0_16px_40px_-12px_rgba(16,38,56,0.3)] py-1 max-h-64 overflow-y-auto">
          {results.map((c, i) => (
            <li key={c.email} id={`${listId}-${i}`} role="option" aria-selected={i === hi}
              onMouseDown={(e) => { e.preventDefault(); add([{ name: c.name, email: c.email }]); }}
              onMouseEnter={() => setHi(i)}
              className={cx('flex items-center gap-3 px-3 py-2 cursor-pointer', i === hi && 'bg-[#F7F5F0]')}>
              <Avatar name={c.name} email={c.email} size={28} />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold text-slate-800 truncate">{displayName(c)}</span>
                <span className="block text-[11.5px] text-slate-400 truncate">{c.email}</span>
              </span>
              {c.source && <span className="text-[10.5px] font-semibold text-slate-400 uppercase tracking-wide">{SOURCE_LABEL[c.source] || c.source}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
