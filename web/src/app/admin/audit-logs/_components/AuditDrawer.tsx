'use client';
/** Detail drawer for one audit entry: who/what/when, request info and a readable field diff. */
import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Copy, History, User, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { InlineLoader } from '@/components/ui/Loaders';
import {
  ActorIcon, ModuleBadge, SeverityBadge, StatusPill, actionLabel, actorLabel, fieldLabel, fmtValue, fullTime, modelLabel, timeAgo,
  type AuditChange, type AuditDetail,
} from './shared';

const OP_LABEL: Record<string, string> = {
  create: 'Created', update: 'Updated', delete: 'Deleted', deleteMany: 'Deleted (bulk)', updateMany: 'Updated (bulk)', createMany: 'Created (bulk)', more: 'More changes',
};

function ChangeBlock({ c }: { c: AuditChange }) {
  const isUpdate = c.op === 'update' || c.op === 'updateMany';
  return (
    <div className="rounded-xl border border-gray-200 overflow-hidden">
      <div className="px-3 py-2 bg-[#F7F5F0] flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <span className={`font-bold ${c.op.startsWith('delete') ? 'text-red-700' : c.op.startsWith('create') ? 'text-emerald-700' : 'text-primary-400'}`}>{OP_LABEL[c.op] || c.op}</span>
        <span className="font-semibold text-gray-800">{modelLabel(c.model)}</span>
        {c.label && <span className="text-gray-600 break-all">“{c.label}”</span>}
        {c.count ? <span className="text-gray-500">{c.count} row{c.count === 1 ? '' : 's'}</span> : null}
        {c.id && <span className="ml-auto font-mono text-[10px] text-gray-400 break-all">{c.id}</span>}
      </div>
      {c.fields?.length ? (
        <ul className="divide-y divide-gray-100">
          {c.fields.map((f, i) => (
            <li key={i} className="px-3 py-2 text-xs grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-1">
              <span className="font-semibold text-gray-500">{c.op === 'deleteMany' ? 'Record' : fieldLabel(f.field)}</span>
              {isUpdate && 'from' in f ? (
                <span className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span className="px-1.5 py-0.5 rounded bg-red-50 text-red-700 line-through decoration-red-300 break-all">{fmtValue(f.from)}</span>
                  <ArrowRight size={12} className="text-gray-400 shrink-0" />
                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 break-all">{fmtValue(f.to)}</span>
                </span>
              ) : (
                <span className="text-gray-800 break-all">{fmtValue(c.op === 'deleteMany' ? f.from : f.to ?? f.from)}</span>
              )}
            </li>
          ))}
        </ul>
      ) : c.where ? (
        <pre className="px-3 py-2 text-[11px] text-gray-600 whitespace-pre-wrap break-all">where {JSON.stringify(c.where)}</pre>
      ) : null}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_1fr] gap-2 py-1.5 text-xs">
      <dt className="text-gray-500 font-medium">{label}</dt>
      <dd className="text-gray-800 min-w-0 break-all">{children}</dd>
    </div>
  );
}

export default function AuditDrawer({
  id, onClose, onFilterRecord, onFilterUser, onOpen,
}: {
  id: string;
  onClose: () => void;
  onFilterRecord: (entity: string, entityId: string) => void;
  onFilterUser: (actorId: string, name: string) => void;
  onOpen: (id: string) => void;
}) {
  const { data, isLoading, error } = useQuery<AuditDetail>({
    queryKey: ['audit-log', id],
    queryFn: () => api.get(`/audit-logs/${id}`).then((r) => r.data),
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const copy = (text: string) => navigator.clipboard?.writeText(text).then(() => toast.success('Copied'));
  const body = data?.newData?.body;

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Audit entry details">
      <button className="absolute inset-0 bg-black/30" onClick={onClose} aria-label="Close" />
      <aside data-tour="audit-drawer" className="relative w-full sm:max-w-xl h-full bg-white shadow-2xl flex flex-col">
        <header className="px-4 sm:px-5 py-4 border-b border-gray-100 flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8A6D42]">Audit entry</p>
            <h2 className="text-base font-bold text-gray-900 break-words">{data?.summary || (data ? actionLabel(data.action) : 'Loading…')}</h2>
            {data && <p className="text-xs text-gray-500 mt-0.5">{fullTime(data.createdAt)} · {timeAgo(data.createdAt)}</p>}
          </div>
          <button onClick={onClose} className="p-2 rounded-lg text-gray-400 hover:bg-gray-100" aria-label="Close"><X size={18} /></button>
        </header>

        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-5">
          {isLoading && <InlineLoader label="Loading entry…" />}
          {error && <p className="text-sm text-red-600">Could not load this entry.</p>}
          {data && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <ModuleBadge module={data.module} />
                <SeverityBadge severity={data.severity} />
                <StatusPill success={data.success} status={data.statusCode} />
                <span className="text-[11px] font-mono text-gray-500 bg-gray-50 px-1.5 py-0.5 rounded">{data.action}</span>
              </div>

              <section>
                <h3 className="text-xs font-bold text-gray-900 mb-1">Who</h3>
                <div className="rounded-xl border border-gray-200 p-3 flex items-center gap-3">
                  <span className="w-9 h-9 rounded-full bg-[#F7F5F0] text-primary-400 flex items-center justify-center shrink-0"><ActorIcon type={data.actorType} source={data.source} size={16} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-gray-900 truncate">{actorLabel(data)}</p>
                    <p className="text-xs text-gray-500 truncate">{data.actorType}{data.newData?.actorRole ? ` · ${data.newData.actorRole}` : ''}{data.actorEmail && data.actorName ? ` · ${data.actorEmail}` : ''}{data.source === 'ai' ? ' · via AI assistant' : ''}</p>
                  </div>
                  {data.actorId && data.actorType !== 'anonymous' && (
                    <button onClick={() => onFilterUser(data.actorId!, actorLabel(data))} className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-primary-400 hover:underline">
                      <User size={12} /> Timeline
                    </button>
                  )}
                </div>
              </section>

              {data.entity && data.entityId && (
                <button onClick={() => onFilterRecord(data.entity!, data.entityId!)} data-tour="audit-record-history"
                  className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl border border-gray-200 text-left text-xs hover:border-[#C3A16A]">
                  <History size={14} className="text-[#8A6D42]" />
                  <span className="flex-1 min-w-0"><span className="font-semibold text-gray-900">History of this record</span> <span className="text-gray-500 break-all">{modelLabel(data.entity)} · {data.entityId}</span></span>
                  <ArrowRight size={14} className="text-gray-400" />
                </button>
              )}

              <section>
                <h3 className="text-xs font-bold text-gray-900 mb-2">What changed</h3>
                {data.changes?.length ? (
                  <div className="space-y-2">{data.changes.map((c, i) => <ChangeBlock key={i} c={c} />)}</div>
                ) : (
                  <p className="text-xs text-gray-500">No database records changed{data.success ? '' : ' (the action failed)'}.</p>
                )}
                {data.newData?.error && <p className="mt-2 text-xs text-red-700 bg-red-50 rounded-lg px-3 py-2 break-words">Error: {String(data.newData.error)}</p>}
              </section>

              <section>
                <h3 className="text-xs font-bold text-gray-900 mb-1">Request</h3>
                <dl className="rounded-xl border border-gray-200 px-3 py-1 divide-y divide-gray-50">
                  {data.method && <Row label="Endpoint"><span className="font-mono">{data.method} {data.path}</span></Row>}
                  {data.statusCode !== null && <Row label="Status">{data.statusCode}{data.durationMs !== null ? ` · ${data.durationMs} ms` : ''}</Row>}
                  {data.ipAddress && <Row label="IP address">{data.ipAddress}</Row>}
                  {data.userAgent && <Row label="Device">{data.userAgent}</Row>}
                  {data.source && <Row label="Source">{data.source === 'ai' ? 'AI assistant (in-process)' : data.source}</Row>}
                  {data.requestId && (
                    <Row label="Request ID">
                      <button onClick={() => copy(data.requestId!)} className="inline-flex items-center gap-1 font-mono hover:text-primary-400">{data.requestId} <Copy size={11} /></button>
                    </Row>
                  )}
                </dl>
              </section>

              {body && (
                <section>
                  <h3 className="text-xs font-bold text-gray-900 mb-1">Submitted data <span className="font-normal text-gray-400">(secrets redacted)</span></h3>
                  <pre className="rounded-xl bg-gray-50 border border-gray-100 p-3 text-[11px] text-gray-700 whitespace-pre-wrap break-all max-h-72 overflow-auto">{JSON.stringify(body, null, 2)}</pre>
                </section>
              )}
              {data.newData && !body && !data.newData.error && Object.keys(data.newData).some((k) => !['actorRole', 'query'].includes(k)) && (
                <section>
                  <h3 className="text-xs font-bold text-gray-900 mb-1">Details</h3>
                  <pre className="rounded-xl bg-gray-50 border border-gray-100 p-3 text-[11px] text-gray-700 whitespace-pre-wrap break-all max-h-72 overflow-auto">{JSON.stringify(data.newData, null, 2)}</pre>
                </section>
              )}

              {data.related?.length > 0 && (
                <section>
                  <h3 className="text-xs font-bold text-gray-900 mb-1">Same request</h3>
                  <ul className="rounded-xl border border-gray-200 divide-y divide-gray-100">
                    {data.related.map((r) => (
                      <li key={r.id}>
                        <button onClick={() => onOpen(r.id)} className="w-full text-left px-3 py-2 text-xs hover:bg-gray-50">
                          <span className="font-semibold text-gray-800">{r.summary || actionLabel(r.action)}</span>
                          <span className="text-gray-400"> · {timeAgo(r.createdAt)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
