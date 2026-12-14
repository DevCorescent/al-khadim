'use client';
import { useEffect, useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import api from '@/lib/api';
import toast from 'react-hot-toast';
import { Users, Search, UserPlus, ArrowRight, Check, SlidersHorizontal } from 'lucide-react';
import DynamicFilterFields from './DynamicFilterFields';
import RecipientDirectory, { DirectorySelection } from './RecipientDirectory';
import { RECIPIENT_TYPES } from './recipientTypes';
import { AUDIENCE_TYPES } from '@/lib/email/mergeTags';
import { Spinner } from '@/components/ui/Loaders';

// Re-exported for backward compatibility — several read-only screens
// (campaign list/detail, templates, groups) already import RECIPIENT_TYPES
// from this module to label a RecipientType value.
export { RECIPIENT_TYPES };

export interface AudienceValue {
  targetMode: 'FILTER' | 'GROUP' | 'CUSTOM';
  recipientType?: string;       // FILTER mode (legacy single audience)
  filters?: Record<string, any>; // FILTER mode (legacy single audience)
  audiences?: { type: string; filters: Record<string, any> }[]; // FILTER mode, one or more audiences
  groupId?: string;              // GROUP mode
  customRecipients?: DirectorySelection[]; // CUSTOM mode
}

interface AudiencePickerProps {
  value: AudienceValue;
  onChange: (value: AudienceValue) => void;
  onCountChange?: (total: number) => void;
}

const MODES: { value: AudienceValue['targetMode']; label: string }[] = [
  { value: 'FILTER', label: 'Filter by criteria' },
  { value: 'GROUP', label: 'Saved group' },
  { value: 'CUSTOM', label: 'Pick people' },
];

export default function AudiencePicker({ value, onChange, onCountChange }: AudiencePickerProps) {
  const mode = value.targetMode || 'FILTER';

  return (
    <div data-tour="email-audience-picker" className="space-y-4">
      {/* Mode switcher — same pill-toggle styling as ScheduleControl's Send now / Schedule toggle. */}
      <div data-tour="email-audience-mode" className="flex gap-1 bg-gray-100 rounded-xl p-1 w-fit">
        {MODES.map(m => (
          <button key={m.value} type="button" onClick={() => onChange({ ...value, targetMode: m.value })}
            className={`text-xs font-semibold px-4 py-1.5 rounded-lg transition-all ${mode === m.value ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}>
            {m.label}
          </button>
        ))}
      </div>

      {mode === 'FILTER' && <FilterMode value={value} onChange={onChange} onCountChange={onCountChange} />}
      {mode === 'GROUP' && <GroupMode value={value} onChange={onChange} onCountChange={onCountChange} />}
      {mode === 'CUSTOM' && <CustomMode value={value} onChange={onChange} onCountChange={onCountChange} />}
    </div>
  );
}

/* ── Filter by criteria — one or more audiences, each with optional filters ── */
export interface AudienceSpecValue { type: string; filters: Record<string, any> }

function FilterMode({ value, onChange, onCountChange }: {
  value: AudienceValue; onChange: (v: AudienceValue) => void; onCountChange?: (n: number) => void;
}) {
  const audiences: AudienceSpecValue[] = value.audiences?.length
    ? value.audiences
    : [{ type: value.recipientType || 'CANDIDATES', filters: value.filters || {} }];
  const [open, setOpen] = useState<string | null>(null);

  function setAudiences(next: AudienceSpecValue[]) {
    onChange({ ...value, targetMode: 'FILTER', audiences: next, recipientType: next[0]?.type, filters: next[0]?.filters || {} });
  }
  const toggleType = (type: string) => {
    if (audiences.some(a => a.type === type)) {
      if (audiences.length === 1) return toast.error('Keep at least one audience');
      setAudiences(audiences.filter(a => a.type !== type));
      if (open === type) setOpen(null);
    } else {
      setAudiences([...audiences, { type, filters: {} }]);
    }
  };
  const setFilters = (type: string, f: Record<string, any>) =>
    setAudiences(audiences.map(a => (a.type === type ? { ...a, filters: f } : a)));

  // Debounce audience changes into the audience-preview call.
  const key = JSON.stringify(audiences);
  const [debounced, setDebounced] = useState(key);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(key), 400);
    return () => clearTimeout(t);
  }, [key]);

  const { data: preview, isFetching: previewLoading, error } = useQuery({
    queryKey: ['audience-preview', 'FILTER-MULTI', debounced],
    queryFn: () => api.post('/emails/campaigns/audience-preview', {
      targetMode: 'FILTER', audiences: JSON.parse(debounced),
    }).then(r => r.data),
  });

  useEffect(() => {
    if (preview && typeof preview.total === 'number') onCountChange?.(preview.total);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview?.total]);

  const activeFilterCount = (f: Record<string, any>) =>
    Object.values(f || {}).filter(v => v !== undefined && v !== '' && v !== false && !(Array.isArray(v) && v.length === 0)).length;

  return (
    <div className="space-y-4">
      <div>
        <label className="label">Who should receive it? <span className="font-normal text-gray-400">(pick one or more)</span></label>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {AUDIENCE_TYPES.map(rt => {
            const on = audiences.some(a => a.type === rt.value);
            return (
              <button key={rt.value} type="button" onClick={() => toggleType(rt.value)}
                className={`text-left flex items-start gap-2.5 px-3 py-2.5 rounded-xl border transition-colors ${
                  on ? 'bg-primary-50 border-primary-300' : 'border-gray-200 hover:border-gray-300'
                }`}>
                <span className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 ${on ? 'bg-primary-400 border-primary-400 text-white' : 'border-gray-300 bg-white'}`}>
                  {on && <Check size={11} />}
                </span>
                <span>
                  <span className={`block text-xs font-bold ${on ? 'text-primary-700' : 'text-gray-700'}`}>{rt.label}</span>
                  <span className="block text-[11px] text-gray-400 leading-snug">{rt.hint}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-2">
        {audiences.map(a => {
          const meta = AUDIENCE_TYPES.find(t => t.value === a.type);
          const count = preview?.perAudience?.find((p: any) => p.type === a.type)?.count;
          const n = activeFilterCount(a.filters);
          return (
            <div key={a.type} className="bg-white rounded-2xl border border-gray-200">
              <button type="button" onClick={() => setOpen(open === a.type ? null : a.type)}
                className="w-full flex items-center justify-between gap-3 px-4 py-3">
                <span className="flex items-center gap-2 text-sm font-semibold text-gray-800">
                  <Users size={14} className="text-primary-500" /> {meta?.label || a.type}
                  {n > 0 && <span className="text-[10px] font-bold bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full">{n} filter{n === 1 ? '' : 's'}</span>}
                </span>
                <span className="flex items-center gap-2 text-xs text-gray-400">
                  {typeof count === 'number' && <span className="font-semibold text-gray-600">{count.toLocaleString()} match</span>}
                  <SlidersHorizontal size={13} /> {open === a.type ? 'Hide filters' : 'Filters'}
                </span>
              </button>
              {open === a.type && (
                <div className="px-4 pb-4 border-t border-gray-100 pt-3">
                  <DynamicFilterFields recipientType={a.type} filters={a.filters} onFiltersChange={f => setFilters(a.type, f)} />
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div data-tour="email-audience-count" className="bg-primary-50 border border-primary-100 rounded-2xl p-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mb-2">
          <span className="flex items-center gap-2 text-sm font-bold text-gray-900">
            {previewLoading ? <Spinner size={14} /> : <Search size={14} className="text-primary-500" />}
            {previewLoading ? 'Counting…' : `${(preview?.total ?? 0).toLocaleString()} unique recipient${preview?.total === 1 ? '' : 's'}`}
          </span>
          {!previewLoading && preview && (
            <span className="text-[11px] text-gray-500">
              {preview.duplicates ? `${preview.duplicates} duplicate email${preview.duplicates === 1 ? '' : 's'} merged · ` : ''}
              {preview.suppressed ? `${preview.suppressed} unsubscribed skipped` : 'no unsubscribed addresses'}
            </span>
          )}
        </div>
        {(error as any) && <p className="text-xs text-red-600">{(error as any)?.response?.data?.error || 'Could not count recipients'}</p>}
        {preview?.tooLarge && <p className="text-xs text-red-600 mb-1">An audience is larger than the {preview.max?.toLocaleString()}-recipient limit — narrow its filters.</p>}
        {!previewLoading && (preview?.sample?.length ?? 0) > 0 && (
          <div className="space-y-1 max-h-32 overflow-y-auto">
            {preview.sample.map((s: any) => (
              <p key={`${s.type}-${s.id}`} className="text-[11px] text-gray-500 truncate">
                {s.name} <span className="text-gray-400">— {s.email}</span>
                {s.vars?.companyName ? <span className="text-gray-400"> · {s.vars.companyName}</span> : null}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Saved group — select from GET /emails/groups, live count via audience-preview ── */
function GroupMode({ value, onChange, onCountChange }: {
  value: AudienceValue; onChange: (v: AudienceValue) => void; onCountChange?: (n: number) => void;
}) {
  const groupId = value.groupId || '';

  const { data: groups = [], isLoading: groupsLoading } = useQuery<any[]>({
    queryKey: ['email-groups'],
    queryFn: () => api.get('/emails/groups').then(r => r.data),
  });

  const { data: preview, isFetching: previewLoading } = useQuery({
    queryKey: ['audience-preview', 'GROUP', groupId],
    queryFn: () => api.post('/emails/campaigns/audience-preview', { targetMode: 'GROUP', groupId }).then(r => r.data),
    enabled: !!groupId,
  });

  useEffect(() => {
    if (!groupId) { onCountChange?.(0); return; }
    if (preview && typeof preview.total === 'number') onCountChange?.(preview.total);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview?.total, groupId]);

  return (
    <div className="space-y-4">
      <div>
        <label className="label">Saved Group</label>
        <select className="input" value={groupId}
          onChange={e => onChange({ ...value, targetMode: 'GROUP', groupId: e.target.value || undefined })}>
          <option value="">{groupsLoading ? 'Loading groups…' : 'Select a group…'}</option>
          {groups.map((g: any) => (
            <option key={g.id} value={g.id}>{g.name} ({g.memberCount} {g.isDynamic ? 'matching now · dynamic' : 'members'})</option>
          ))}
        </select>
        <Link href="/admin/emails/groups" className="inline-flex items-center gap-1 text-xs text-primary-600 hover:text-primary-700 font-semibold mt-1.5">
          Manage groups <ArrowRight size={11} />
        </Link>
      </div>

      {groupId && (
        <div className="bg-primary-50 border border-primary-100 rounded-2xl p-4">
          <div className="flex items-center gap-2 mb-2">
            {previewLoading ? <Spinner size={14} /> : <Search size={14} className="text-primary-500" />}
            <span className="text-sm font-bold text-gray-900">
              {previewLoading ? 'Counting…' : `${preview?.total ?? 0} recipient${preview?.total === 1 ? '' : 's'} in this group`}
            </span>
          </div>
          {!previewLoading && (preview?.sample?.length ?? 0) > 0 && (
            <div className="space-y-1 max-h-32 overflow-y-auto">
              {preview.sample.map((s: any) => (
                <p key={s.id} className="text-[11px] text-gray-500 truncate">
                  {s.name} <span className="text-gray-400">— {s.email}</span>
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ── Pick people — hand-pick via RecipientDirectory, optionally save as a reusable group ── */
function CustomMode({ value, onChange, onCountChange }: {
  value: AudienceValue; onChange: (v: AudienceValue) => void; onCountChange?: (n: number) => void;
}) {
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [savingGroupName, setSavingGroupName] = useState(false);
  const [groupNameInput, setGroupNameInput] = useState('');
  const [pendingSelection, setPendingSelection] = useState<DirectorySelection[] | null>(null);

  const recipients = value.customRecipients || [];

  useEffect(() => {
    onCountChange?.(recipients.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipients.length]);

  function applySelection(selection: DirectorySelection[]) {
    onChange({ ...value, targetMode: 'CUSTOM', customRecipients: selection });
    setDirectoryOpen(false);
  }

  const createGroup = useMutation({
    mutationFn: async ({ name, selection }: { name: string; selection: DirectorySelection[] }) => {
      const { data: group } = await api.post('/emails/groups', { name });
      await api.post(`/emails/groups/${group.id}/members`, {
        members: selection.map(s => ({ recipientType: s.recipientType, recipientId: s.recipientId, name: s.name, email: s.email })),
      });
      return group;
    },
    onSuccess: (group: any) => toast.success(`Saved "${group.name}" as a new group`),
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to save group'),
  });

  function handleSaveAsGroupClick(selection: DirectorySelection[]) {
    setPendingSelection(selection);
    setSavingGroupName(true);
  }

  function confirmSaveAsGroup() {
    if (!pendingSelection || !groupNameInput.trim()) return;
    createGroup.mutate({ name: groupNameInput.trim(), selection: pendingSelection });
    applySelection(pendingSelection);
    setSavingGroupName(false);
    setGroupNameInput('');
    setPendingSelection(null);
  }

  function cancelSaveAsGroup() {
    setSavingGroupName(false);
    setGroupNameInput('');
    setPendingSelection(null);
  }

  const typesInvolved = new Set(recipients.map(r => r.recipientType)).size;

  return (
    <div className="space-y-3">
      {savingGroupName ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-3 flex items-center gap-2">
          <input autoFocus className="input text-sm flex-1" placeholder="Group name…" value={groupNameInput}
            onChange={e => setGroupNameInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') confirmSaveAsGroup(); if (e.key === 'Escape') cancelSaveAsGroup(); }} />
          <button type="button" onClick={confirmSaveAsGroup} disabled={!groupNameInput.trim() || createGroup.isPending}
            className="btn-primary text-sm py-2 px-3 disabled:opacity-50 inline-flex items-center gap-1.5">
            {createGroup.isPending && <Spinner size={13} onDark />}
            {createGroup.isPending ? 'Saving…' : 'Save'}
          </button>
          <button type="button" onClick={cancelSaveAsGroup} className="text-xs text-gray-400 hover:text-gray-600 px-2">
            Cancel
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setDirectoryOpen(true)}
          className="btn-primary text-sm py-2.5 px-4 inline-flex items-center gap-2">
          <UserPlus size={14} /> Browse all users
        </button>
      )}

      {recipients.length > 0 && (
        <div className="bg-primary-50 border border-primary-100 rounded-2xl p-4 flex items-center justify-between gap-3">
          <span className="text-sm font-bold text-gray-900">
            {recipients.length} people selected across {typesInvolved} type{typesInvolved === 1 ? '' : 's'}
          </span>
          <button type="button" onClick={() => setDirectoryOpen(true)}
            className="text-xs font-semibold text-primary-700 hover:text-primary-800">
            Change selection
          </button>
        </div>
      )}

      <RecipientDirectory
        open={directoryOpen}
        onClose={() => setDirectoryOpen(false)}
        onConfirm={applySelection}
        secondaryAction={{ label: 'Save as New Group', onClick: handleSaveAsGroupClick }}
      />
    </div>
  );
}
