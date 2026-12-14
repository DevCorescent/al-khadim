'use client';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer, Tooltip } from 'recharts';
import { Award, Check, Flag, Pencil, Plus, ShieldAlert, Star, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import Modal from '@/components/admin/Modal';
import { Spinner } from '@/components/ui/Loaders';
import { CASE_TYPES, Card, Empty, btn, dateInput, errMsg, fmtDate, humanize, inputSm } from './EmployeeUi';

const CRITERIA = ['punctuality', 'quality', 'productivity', 'teamwork', 'safety', 'attendance', 'communication'];
const CASE_STYLE: Record<string, { dot: string; chip: string; icon: any }> = {
  WARNING: { dot: 'bg-red-500', chip: 'bg-red-50 text-red-700', icon: ShieldAlert },
  INCIDENT: { dot: 'bg-orange-500', chip: 'bg-orange-50 text-orange-700', icon: Flag },
  GRIEVANCE: { dot: 'bg-slate-500', chip: 'bg-slate-100 text-slate-700', icon: Flag },
  COMMENDATION: { dot: 'bg-emerald-500', chip: 'bg-emerald-50 text-emerald-700', icon: Award },
  TRAINING: { dot: 'bg-amber-500', chip: 'bg-amber-50 text-amber-700', icon: Star },
};

function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => <Star key={i} size={13} className={i <= Math.round(value) ? 'fill-amber-400 text-amber-400' : 'text-gray-200'} />)}
      <span className="ml-1 text-xs font-bold text-gray-700">{value}</span>
    </span>
  );
}

export function EmployeeCaseModal({ employeeId, record, open, onClose }: { employeeId: string; record?: any; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: (fd: FormData) => record
      ? api.put(`/hr/cases/${record.id}`, fd, { headers: { 'Content-Type': 'multipart/form-data' } })
      : api.post(`/employees/${employeeId}/cases`, fd, { headers: { 'Content-Type': 'multipart/form-data' } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['employee', employeeId] }); qc.invalidateQueries({ queryKey: ['employee-logs', employeeId] }); toast.success('Saved'); onClose(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  if (!open) return null;
  const r = record || {};
  return (
    <Modal isOpen onClose={onClose} title={record ? 'Edit case' : 'Record case'} size="lg">
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(new FormData(e.currentTarget)); }} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <div><label className="label">Type *</label><select name="type" defaultValue={r.type || 'WARNING'} className={inputSm}>{CASE_TYPES.map((t) => <option key={t} value={t}>{humanize(t)}</option>)}</select></div>
          <div><label className="label">Severity</label><select name="severity" defaultValue={r.severity || 'LOW'} className={inputSm}>{['LOW', 'MEDIUM', 'HIGH'].map((t) => <option key={t} value={t}>{humanize(t)}</option>)}</select></div>
          <div><label className="label">Date</label><input name="date" type="date" defaultValue={dateInput(r.date || new Date())} className={inputSm} /></div>
          <div className="sm:col-span-3"><label className="label">Title *</label><input name="title" required defaultValue={r.title || ''} className={inputSm} /></div>
          <div className="sm:col-span-3"><label className="label">Description</label><textarea name="description" rows={3} defaultValue={r.description || ''} className={`${inputSm} resize-none`} /></div>
          <div><label className="label">Status</label><select name="status" defaultValue={r.status || 'OPEN'} className={inputSm}>{['OPEN', 'RESOLVED', 'CLOSED'].map((t) => <option key={t} value={t}>{humanize(t)}</option>)}</select></div>
          <div className="sm:col-span-2"><label className="label">Attachment</label><input name="attachment" type="file" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx" className={inputSm} /></div>
          <div className="sm:col-span-3"><label className="label">Resolution</label><textarea name="resolution" rows={2} defaultValue={r.resolution || ''} className={`${inputSm} resize-none`} /></div>
        </div>
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className={btn.ghost}>Cancel</button><button disabled={save.isPending} className={btn.primary}>{save.isPending && <Spinner size={14} onDark />}Save</button></div>
      </form>
    </Modal>
  );
}

export function EmployeeReviewModal({ employeeId, record, open, onClose }: { employeeId: string; record?: any; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [scores, setScores] = useState<Record<string, number>>(record?.scores || Object.fromEntries(CRITERIA.map((c) => [c, 3])));
  const avg = Object.values(scores).length ? Math.round((Object.values(scores).reduce((s, v) => s + v, 0) / Object.values(scores).length) * 10) / 10 : 3;
  const save = useMutation({
    mutationFn: (p: any) => record ? api.put(`/hr/reviews/${record.id}`, p) : api.post(`/employees/${employeeId}/reviews`, p),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['employee', employeeId] }); qc.invalidateQueries({ queryKey: ['employee-logs', employeeId] }); toast.success('Review saved'); onClose(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  if (!open) return null;
  const r = record || {};
  const y = new Date().getFullYear();
  return (
    <Modal isOpen onClose={onClose} title={record ? 'Edit performance review' : 'New performance review'} size="xl">
      <form onSubmit={(e) => {
        e.preventDefault();
        const p: any = Object.fromEntries(new FormData(e.currentTarget).entries());
        p.scores = scores;
        if (!p.rating) p.rating = avg;
        save.mutate(p);
      }} className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-4">
          <div><label className="label">Period *</label><input name="periodLabel" required defaultValue={r.periodLabel || `${y} ${new Date().getMonth() < 6 ? 'H1' : 'H2'}`} className={inputSm} /></div>
          <div><label className="label">Review date</label><input name="reviewDate" type="date" defaultValue={dateInput(r.reviewDate || new Date())} className={inputSm} /></div>
          <div><label className="label">Reviewer</label><input name="reviewerName" defaultValue={r.reviewerName || ''} placeholder="You" className={inputSm} /></div>
          <div><label className="label">Status</label><select name="status" defaultValue={r.status || 'DRAFT'} className={inputSm}>{['DRAFT', 'SHARED', 'ACKNOWLEDGED'].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</select></div>
        </div>
        <div>
          <p className="label">Scores (1–5)</p>
          <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {CRITERIA.map((c) => (
              <div key={c} className="flex items-center gap-3">
                <span className="w-28 text-sm capitalize text-gray-600">{c}</span>
                <input type="range" min={1} max={5} step={0.5} value={scores[c] ?? 3} onChange={(e) => setScores({ ...scores, [c]: Number(e.target.value) })} className="flex-1 accent-amber-500" />
                <span className="w-8 text-right text-sm font-bold text-gray-800">{scores[c] ?? 3}</span>
              </div>
            ))}
          </div>
          <div className="mt-3 flex items-center gap-3">
            <label className="text-sm font-semibold text-gray-700">Overall rating</label>
            <input name="rating" type="number" min={1} max={5} step={0.1} defaultValue={r.rating ?? ''} placeholder={`${avg} (average)`} className={`${inputSm} max-w-[160px]`} />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label className="label">Strengths</label><textarea name="strengths" rows={3} defaultValue={r.strengths || ''} className={`${inputSm} resize-none`} /></div>
          <div><label className="label">Areas to improve</label><textarea name="improvements" rows={3} defaultValue={r.improvements || ''} className={`${inputSm} resize-none`} /></div>
          <div><label className="label">Goals for next period</label><textarea name="goals" rows={3} defaultValue={r.goals || ''} className={`${inputSm} resize-none`} /></div>
          <div><label className="label">Client feedback</label><textarea name="clientFeedback" rows={3} defaultValue={r.clientFeedback || ''} className={`${inputSm} resize-none`} /></div>
        </div>
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className={btn.ghost}>Cancel</button><button disabled={save.isPending} className={btn.primary}>{save.isPending && <Spinner size={14} onDark />}Save review</button></div>
      </form>
    </Modal>
  );
}

export default function EmployeePerformanceTab({ employee, onAddCase, onAddReview }: { employee: any; onAddCase: () => void; onAddReview: () => void }) {
  const qc = useQueryClient();
  const can = useCan();
  const canEdit = can('employees', 'edit');
  const [editCase, setEditCase] = useState<any>(null);
  const [editReview, setEditReview] = useState<any>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['employee', employee.id] }); qc.invalidateQueries({ queryKey: ['employee-logs', employee.id] }); };
  const delReview = useMutation({ mutationFn: (id: string) => api.delete(`/hr/reviews/${id}`), onSuccess: refresh, onError: (e) => toast.error(errMsg(e)) });
  const delCase = useMutation({ mutationFn: (id: string) => api.delete(`/hr/cases/${id}`), onSuccess: refresh, onError: (e) => toast.error(errMsg(e)) });
  const resolve = useMutation({
    mutationFn: ({ id, resolution }: { id: string; resolution: string }) => api.put(`/hr/cases/${id}`, { status: 'RESOLVED', resolution }),
    onSuccess: () => { refresh(); toast.success('Case resolved'); }, onError: (e) => toast.error(errMsg(e)),
  });
  const reviews: any[] = employee.reviews || [];
  const cases: any[] = employee.cases || [];
  const latest = reviews[0];
  const radar = latest?.scores ? Object.entries(latest.scores).map(([k, v]) => ({ criterion: k[0].toUpperCase() + k.slice(1), score: v as number })) : [];
  const avgRating = reviews.length ? Math.round((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length) * 10) / 10 : null;
  const tally = (t: string) => cases.filter((c) => c.type === t).length;

  return (
    <div className="grid gap-5 lg:grid-cols-5">
      <div className="space-y-5 lg:col-span-3">
        <Card title="Performance reviews" icon={Star} action={canEdit && <button onClick={onAddReview} className={btn.ghost}><Plus size={14} /> Review</button>}>
          {reviews.length === 0 ? <Empty title="No reviews yet" hint="Record probation and periodic reviews, including client feedback." /> : (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="h-60">
                  {radar.length >= 3 ? (
                    <ResponsiveContainer>
                      <RadarChart data={radar} outerRadius="72%">
                        <PolarGrid stroke="#E5E7EB" />
                        <PolarAngleAxis dataKey="criterion" tick={{ fontSize: 11, fill: '#6B7280' }} />
                        <PolarRadiusAxis domain={[0, 5]} tick={false} axisLine={false} />
                        <Radar dataKey="score" stroke="#102638" fill="#C3A16A" fillOpacity={0.45} />
                        <Tooltip />
                      </RadarChart>
                    </ResponsiveContainer>
                  ) : <div className="flex h-full items-center justify-center text-xs text-gray-400">Add criterion scores to see the profile</div>}
                </div>
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">Latest — {latest.periodLabel}</p>
                  <Stars value={latest.rating} />
                  {latest.scores && Object.entries(latest.scores).map(([k, v]) => (
                    <div key={k} className="flex items-center gap-2 text-xs">
                      <span className="w-24 capitalize text-gray-500">{k}</span>
                      <div className="h-1.5 flex-1 rounded-full bg-gray-100"><div className="h-1.5 rounded-full bg-amber-500" style={{ width: `${((v as number) / 5) * 100}%` }} /></div>
                      <span className="w-6 text-right font-semibold text-gray-700">{v as number}</span>
                    </div>
                  ))}
                  {avgRating !== null && <p className="pt-1 text-xs text-gray-400">Average across {reviews.length} review{reviews.length === 1 ? '' : 's'}: <b className="text-gray-700">{avgRating}</b></p>}
                </div>
              </div>
              <ul className="mt-4 divide-y divide-gray-50 border-t border-gray-50">
                {reviews.map((r) => (
                  <li key={r.id} className="py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2"><span className="text-sm font-semibold text-gray-800">{r.periodLabel}</span><Stars value={r.rating} /><span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold text-gray-500">{humanize(r.status)}</span></div>
                      <div className="flex items-center gap-1 text-xs text-gray-400">{fmtDate(r.reviewDate)} · {r.reviewerName || '—'}
                        {canEdit && <><button onClick={() => setEditReview(r)} className={btn.icon}><Pencil size={13} /></button><button disabled={delReview.isPending && delReview.variables === r.id} onClick={() => { if (confirm('Delete this review?')) delReview.mutate(r.id); }} className={`${btn.icon} hover:!text-red-600`}>{delReview.isPending && delReview.variables === r.id ? <Spinner size={13} /> : <Trash2 size={13} />}</button></>}
                      </div>
                    </div>
                    <div className="mt-1 grid gap-2 text-xs text-gray-600 sm:grid-cols-2">
                      {r.strengths && <p><b className="text-gray-700">Strengths:</b> {r.strengths}</p>}
                      {r.improvements && <p><b className="text-gray-700">Improve:</b> {r.improvements}</p>}
                      {r.goals && <p><b className="text-gray-700">Goals:</b> {r.goals}</p>}
                      {r.clientFeedback && <p><b className="text-gray-700">Client:</b> {r.clientFeedback}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>
      <div className="space-y-5 lg:col-span-2">
        <div className="grid grid-cols-3 gap-2">
          {[['Warnings', tally('WARNING'), 'text-red-600'], ['Incidents', tally('INCIDENT'), 'text-orange-600'], ['Commendations', tally('COMMENDATION'), 'text-emerald-600']].map(([l, v, c]) => (
            <div key={l as string} className="rounded-2xl border border-gray-100 bg-white p-3 text-center shadow-sm"><p className={`text-xl font-bold ${c}`}>{v}</p><p className="text-[10px] font-semibold uppercase text-gray-400">{l}</p></div>
          ))}
        </div>
        <Card title="Cases & records" icon={ShieldAlert} action={canEdit && <button onClick={onAddCase} className={btn.ghost}><Plus size={14} /> Case</button>}>
          {cases.length === 0 ? <Empty title="No cases recorded" hint="Warnings, commendations, incidents, grievances and training." /> : (
            <ol className="relative space-y-4 border-l border-gray-200 pl-5">
              {cases.map((c) => {
                const st = CASE_STYLE[c.type] || CASE_STYLE.GRIEVANCE;
                return (
                  <li key={c.id} className="relative">
                    <span className={`absolute -left-[26px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white ${st.dot}`} />
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${st.chip}`}>{humanize(c.type)}</span>
                      {['WARNING', 'INCIDENT', 'GRIEVANCE'].includes(c.type) && <span className="text-[10px] font-semibold text-gray-400">{humanize(c.severity)}</span>}
                      <span className={`text-[10px] font-bold ${c.status === 'OPEN' ? 'text-amber-600' : 'text-gray-400'}`}>{humanize(c.status)}</span>
                    </div>
                    <p className="mt-0.5 text-sm font-semibold text-gray-800">{c.title}</p>
                    {c.description && <p className="text-xs text-gray-500">{c.description}</p>}
                    {c.resolution && <p className="mt-0.5 text-xs text-emerald-700">Resolution: {c.resolution}</p>}
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-gray-400">
                      {fmtDate(c.date)}{c.createdBy && ` · ${c.createdBy}`}
                      {c.attachment && <a href={`/${c.attachment}`} target="_blank" rel="noreferrer" className="font-semibold text-primary-500 hover:underline">Attachment</a>}
                      {canEdit && c.status === 'OPEN' && <button disabled={resolve.isPending && resolve.variables?.id === c.id} className="inline-flex items-center gap-1 font-semibold text-emerald-600 hover:underline disabled:opacity-60" onClick={() => { const r = prompt('Resolution'); if (r !== null) resolve.mutate({ id: c.id, resolution: r }); }}>{resolve.isPending && resolve.variables?.id === c.id ? <Spinner size={11} /> : <Check size={11} className="inline" />} Resolve</button>}
                      {canEdit && <button className="font-semibold text-primary-500 hover:underline" onClick={() => setEditCase(c)}>Edit</button>}
                      {canEdit && <button disabled={delCase.isPending && delCase.variables === c.id} className="inline-flex items-center gap-1 font-semibold text-red-500 hover:underline disabled:opacity-60" onClick={() => { if (confirm('Delete this case?')) delCase.mutate(c.id); }}>{delCase.isPending && delCase.variables === c.id && <Spinner size={11} />}Delete</button>}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </Card>
      </div>
      {editCase && <EmployeeCaseModal employeeId={employee.id} record={editCase} open onClose={() => setEditCase(null)} />}
      {editReview && <EmployeeReviewModal employeeId={employee.id} record={editReview} open onClose={() => setEditReview(null)} />}
    </div>
  );
}
