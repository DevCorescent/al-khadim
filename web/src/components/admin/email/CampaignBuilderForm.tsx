'use client';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { AtSign, Braces, ChevronDown, ChevronUp, ShieldCheck } from 'lucide-react';
import { tagsForAudiences } from '@/lib/email/mergeTags';
import EmailEditor, { EmailEditorHandle, MergeTagDef } from './EmailEditor';
import AudiencePicker, { AudienceValue } from './AudiencePicker';
import ScheduleControl from './ScheduleControl';

export interface CampaignFormValue extends AudienceValue {
  name: string;
  subject: string;
  module: string;
  scheduleMode: 'now' | 'schedule';
  sendAt: string;
}

/** Audience types a campaign's merge tags come from. */
function audienceTypesOf(value: CampaignFormValue): string[] {
  if (value.targetMode === 'FILTER') {
    return value.audiences?.length ? value.audiences.map(a => a.type) : [value.recipientType || 'CANDIDATES'];
  }
  if (value.targetMode === 'CUSTOM') return [...new Set((value.customRecipients || []).map((r: any) => r.recipientType).filter(Boolean))];
  return [];
}

interface CampaignBuilderFormProps {
  value: CampaignFormValue;
  onChange: (patch: Partial<CampaignFormValue>) => void;
  editorRef: React.RefObject<EmailEditorHandle>;
  initialDesign?: object | null;
  initialHtml?: string;
  /** Change this to force the editor to remount and reload initialDesign (e.g. when a starting template is picked). */
  editorKey?: string | number;
}

export default function CampaignBuilderForm({ value, onChange, editorRef, initialDesign, initialHtml, editorKey }: CampaignBuilderFormProps) {
  const { data: identities = [], isLoading: identitiesLoading } = useQuery<any[]>({
    queryKey: ['email-identities'],
    queryFn: () => api.get('/emails/identities').then(r => r.data),
  });

  const activeIdentity = identities.find(i => i.module === value.module);
  const [tagsOpen, setTagsOpen] = useState(false);
  const tagList = tagsForAudiences(audienceTypesOf(value));
  const mergeTags: Record<string, MergeTagDef> = Object.fromEntries(
    tagList.map(t => [t.key, { name: t.label, value: `{{${t.key}}}`, sample: t.sample }]),
  );

  function copyTag(key: string) {
    const text = `{{${key}}}`;
    navigator.clipboard?.writeText(text).then(() => toast.success(`Copied ${text}`)).catch(() => {});
  }

  return (
    <div className="space-y-5">
      <div data-tour="campaign-form-basics" className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="label">Campaign Name *</label>
            <input className="input" value={value.name} onChange={e => onChange({ name: e.target.value })}
              placeholder="e.g. September Promo" />
          </div>
          <div>
            <label className="label">From (module identity)</label>
            <select className="input disabled:opacity-60" value={value.module} onChange={e => onChange({ module: e.target.value })} disabled={identitiesLoading}>
              {identitiesLoading && <option value={value.module}>Loading identities…</option>}
              {identities.map(i => (
                <option key={i.module} value={i.module}>{i.name} — {i.module}</option>
              ))}
            </select>
            {activeIdentity && (
              <p className="text-[11px] text-gray-400 mt-1 flex items-center gap-1">
                <AtSign size={10} /> Sends as <span className="font-mono font-semibold text-gray-600">{activeIdentity.address}</span>
              </p>
            )}
          </div>
        </div>
        <div>
          <label className="label">Subject *</label>
          <input className="input" value={value.subject} onChange={e => onChange({ subject: e.target.value })} />
        </div>
      </div>

      <div data-tour="campaign-form-body">
        <label className="label mb-2 block">Body</label>
        <EmailEditor key={editorKey} ref={editorRef} initialDesign={initialDesign} initialHtml={initialHtml} mergeTags={mergeTags} subject={value.subject} />
      </div>

      <div className="bg-white rounded-2xl border border-gray-200">
        <button type="button" onClick={() => setTagsOpen(o => !o)} data-tour="campaign-form-merge-tags" className="w-full flex items-center justify-between px-5 py-3">
          <span className="flex items-center gap-2 text-sm font-bold text-gray-900">
            <Braces size={14} className="text-amber-600" /> Personalise with merge tags
            <span className="text-[11px] font-normal text-gray-400">filled in for each recipient</span>
          </span>
          {tagsOpen ? <ChevronUp size={15} className="text-gray-400" /> : <ChevronDown size={15} className="text-gray-400" />}
        </button>
        {tagsOpen && (
          <div className="px-5 pb-4 border-t border-gray-100 pt-3 space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {tagList.map(t => (
                <button key={t.key} type="button" onClick={() => copyTag(t.key)} title={`${t.label} — e.g. ${t.sample}. Click to copy.`}
                  className="text-[11px] font-mono font-semibold px-2 py-1 rounded-lg bg-gray-50 border border-gray-200 text-gray-700 hover:border-amber-300 hover:bg-amber-50">
                  {`{{${t.key}}}`}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-gray-500 leading-relaxed">
              Use tags in the subject or body, e.g. <span className="font-mono">Hello {'{{firstName}}'},</span>. Tags that don&apos;t apply to a
              recipient (for example <span className="font-mono">{'{{companyName}}'}</span> for a candidate) are left blank.
            </p>
            <p className="text-[11px] text-gray-500 flex items-start gap-1.5">
              <ShieldCheck size={12} className="text-emerald-600 mt-0.5 shrink-0" />
              Campaigns automatically get an unsubscribe footer, one-click unsubscribe headers, and open/click tracking.
              Unsubscribed addresses are always skipped.
            </p>
          </div>
        )}
      </div>

      <div data-tour="campaign-form-audience" className="bg-white rounded-2xl border border-gray-200 p-5">
        <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">Audience</h3>
        <AudiencePicker value={value} onChange={onChange} />
      </div>

      <div data-tour="campaign-form-timing" className="bg-white rounded-2xl border border-gray-200 p-5">
        <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">Send Timing</h3>
        <ScheduleControl
          mode={value.scheduleMode}
          onModeChange={(m) => onChange({ scheduleMode: m })}
          sendAt={value.sendAt}
          onSendAtChange={(v) => onChange({ sendAt: v })}
        />
      </div>
    </div>
  );
}
