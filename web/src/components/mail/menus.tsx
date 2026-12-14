'use client';
import { useMemo, useState } from 'react';
import { addDays, format, nextMonday, nextSaturday, setHours, setMinutes, startOfHour } from 'date-fns';
import { CalendarClock, Check, Folder, FolderInput, Plus, Sun, Sunrise, CalendarDays, Moon, Tag, Inbox, Archive, Trash2, AlertOctagon } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import { useAccountFolders, useMailAccounts, useMessageAction } from '@/lib/mail/api';
import type { MailCategory, MailFolder } from '@/lib/mail/types';
import { CATEGORY_LABELS } from '@/lib/mail/format';
import { Button, MenuItem, MenuLabel, MenuSep, inputCls } from './ui';
import { useLabels } from './MailRail';

const at = (d: Date, h: number, m = 0) => setMinutes(setHours(startOfHour(d), h), m);

/** Snooze / schedule presets relative to now. */
export function timePresets(kind: 'snooze' | 'send') {
  const now = new Date();
  const later = now.getHours() < 17 ? at(now, 18) : new Date(+startOfHour(now) + 3 * 3600_000);
  const list = [
    { key: 'later', label: kind === 'send' ? 'This evening' : 'Later today', icon: <Sun size={15} />, date: later, hide: kind === 'send' && now.getHours() >= 17 },
    { key: 'tomorrow', label: 'Tomorrow morning', icon: <Sunrise size={15} />, date: at(addDays(now, 1), 8) },
    { key: 'afternoon', label: 'Tomorrow afternoon', icon: <Moon size={15} />, date: at(addDays(now, 1), 13), hide: kind === 'snooze' },
    { key: 'weekend', label: 'This weekend', icon: <CalendarDays size={15} />, date: at(nextSaturday(now), 9), hide: kind === 'send' },
    { key: 'week', label: 'Next week', icon: <CalendarClock size={15} />, date: at(nextMonday(now), 8) },
  ];
  return list.filter((x) => !x.hide);
}

/** Preset list + custom date/time. Calls onPick with an ISO date. */
export function TimePicker({ kind, onPick, onClose }: { kind: 'snooze' | 'send'; onPick: (iso: string) => void; onClose: () => void }) {
  const [custom, setCustom] = useState(false);
  const [value, setValue] = useState(() => format(at(addDays(new Date(), 1), 9), "yyyy-MM-dd'T'HH:mm"));
  const presets = useMemo(() => timePresets(kind), [kind]);
  const valid = !!value && +new Date(value) > Date.now();
  return (
    <div>
      <MenuLabel>{kind === 'snooze' ? 'Snooze until' : 'Schedule send'}</MenuLabel>
      {presets.map((p) => (
        <MenuItem key={p.key} icon={p.icon} hint={format(p.date, p.date.toDateString() === new Date().toDateString() ? 'HH:mm' : 'EEE HH:mm')}
          onClick={() => { onPick(p.date.toISOString()); onClose(); }}>{p.label}</MenuItem>
      ))}
      <MenuSep />
      {!custom ? (
        <MenuItem icon={<CalendarClock size={15} />} onClick={() => setCustom(true)}>Pick date &amp; time</MenuItem>
      ) : (
        <div className="px-3 pb-2 pt-1 space-y-2">
          <input type="datetime-local" value={value} min={format(new Date(), "yyyy-MM-dd'T'HH:mm")} onChange={(e) => setValue(e.target.value)} className={inputCls + ' h-9 text-[13px]'} aria-label="Date and time" />
          <Button variant="primary" size="sm" className="w-full" disabled={!valid} onClick={() => { onPick(new Date(value).toISOString()); onClose(); }}>
            {kind === 'snooze' ? 'Snooze' : 'Schedule'}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Move to a system place or one of the account's folders. */
export function MoveMenu({ ids, accountId, onClose, onDone }: { ids: string[]; accountId?: string; onClose: () => void; onDone?: () => void }) {
  const act = useMessageAction();
  const { data: accounts = [] } = useMailAccounts();
  const scoped = accountId ? accounts.filter((a) => a.id === accountId) : accounts;
  const fq = useAccountFolders(scoped);
  const all: MailFolder[] = fq.flatMap((q) => q.data || []);
  const folders = all.filter((f) => !f.specialUse);
  const inbox = scoped.length === 1 ? all.find((f) => f.specialUse === 'inbox') : undefined;
  const run = (action: any, value?: string) => { act.mutate({ ids, action, value }); onClose(); onDone?.(); };
  return (
    <div>
      <MenuLabel>Move to</MenuLabel>
      <MenuItem icon={<Inbox size={15} />} onClick={() => (inbox ? run('move', inbox.id) : run('notspam'))}>Inbox</MenuItem>
      <MenuItem icon={<Archive size={15} />} onClick={() => run('archive')}>Archive</MenuItem>
      <MenuItem icon={<AlertOctagon size={15} />} onClick={() => run('spam')}>Spam</MenuItem>
      <MenuItem icon={<Trash2 size={15} />} onClick={() => run('trash')}>Trash</MenuItem>
      {folders.length > 0 && <MenuSep />}
      {folders.map((f) => <MenuItem key={f.id} icon={<Folder size={15} />} hint={scoped.length > 1 ? accounts.find((a) => a.id === f.accountId)?.email.split('@')[0] : undefined} onClick={() => run('move', f.id)}>{f.path}</MenuItem>)}
      <MenuSep />
      <MenuLabel>Move to tab</MenuLabel>
      {(Object.keys(CATEGORY_LABELS) as MailCategory[]).map((c) => (
        <MenuItem key={c} icon={<FolderInput size={15} />} onClick={() => run('category', c)}>{CATEGORY_LABELS[c]}</MenuItem>
      ))}
    </div>
  );
}

/** Toggle labels; can create a new one. */
export function LabelMenu({ ids, current = [], onClose }: { ids: string[]; current?: string[]; onClose: () => void }) {
  const act = useMessageAction();
  const qc = useQueryClient();
  const { data: labels = [] } = useLabels();
  const [q, setQ] = useState('');
  const names = Array.from(new Set([...labels.map((l) => l.name), ...current]));
  const shown = names.filter((n) => n.toLowerCase().includes(q.trim().toLowerCase()));
  const exact = names.some((n) => n.toLowerCase() === q.trim().toLowerCase());
  const create = async () => {
    const name = q.trim();
    if (!name) return;
    try { await api.post('/mail/labels', { name }, { forbiddenToast: false }); } catch { /* labels endpoint optional; the label still applies */ }
    qc.invalidateQueries({ queryKey: ['mail', 'labels'] });
    act.mutate({ ids, action: 'label', value: name });
    onClose();
  };
  return (
    <div>
      <div className="px-2 pb-1.5">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find or create label" aria-label="Find or create label"
          onKeyDown={(e) => { if (e.key === 'Enter' && q.trim() && !exact) create(); }}
          className={inputCls + ' h-9 text-[13px]'} />
      </div>
      {shown.map((n) => {
        const on = current.includes(n);
        return (
          <MenuItem key={n} icon={on ? <Check size={15} className="text-[#102638]" /> : <Tag size={15} />}
            onClick={() => { act.mutate({ ids, action: on ? 'unlabel' : 'label', value: n }); onClose(); }}>{n}</MenuItem>
        );
      })}
      {q.trim() && !exact && <MenuItem icon={<Plus size={15} />} onClick={create}>Create “{q.trim()}”</MenuItem>}
      {!shown.length && !q.trim() && <p className="px-3 py-2 text-[12.5px] text-slate-400">No labels yet. Type a name to create one.</p>}
    </div>
  );
}
