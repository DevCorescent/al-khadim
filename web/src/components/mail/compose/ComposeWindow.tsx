'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ChevronDown, FileSignature, Languages, Maximize2, Minimize2, Minus, Paperclip, Send, Sparkles, Trash2, Wand2, X, Check,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { format } from 'date-fns';
import { errorText, mailAi, mailApi, mailKeys, useAiAvailability, useMailAccounts } from '@/lib/mail/api';
import { useMail, type ComposeDraft } from '@/lib/mail/store';
import { fileSize, htmlToText, isEmail } from '@/lib/mail/format';
import { Spinner } from '@/components/ui/Loaders';
import { Button, IconButton, MenuItem, MenuLabel, MenuSep, Popover, cx, inputCls } from '../ui';
import { TimePicker } from '../menus';
import { fileIcon } from '../reader/Attachments';
import MailEditor, { type MailEditorHandle } from './MailEditor';
import RecipientField from './RecipientField';
import { showUndoSend } from './undoToast';

const MAX_FILE = 25 * 1024 * 1024;
const MAX_TOTAL = 35 * 1024 * 1024;
const LANGS = ['Arabic', 'English', 'Hindi', 'Urdu', 'French', 'Spanish', 'Tagalog', 'Malayalam'];
const REWRITES: [string, string][] = [['formal', 'More formal'], ['friendly', 'More friendly'], ['shorter', 'Shorter'], ['longer', 'Longer'], ['grammar', 'Fix spelling & grammar']];

type Upload = { key: string; id?: string; filename: string; size: number; contentType: string; progress: number; error?: string };

/** Splits the editable part from the quoted original / signature so AI only touches what the user wrote. */
function splitBody(html: string): [string, string] {
  const i = html.search(/<div class="ak-(quote|signature)"/);
  return i < 0 ? [html, ''] : [html.slice(0, i), html.slice(i)];
}
const sigBlock = (sig: string) => `<div class="ak-signature"><p>--</p>${sig}</div>`;

export default function ComposeWindow({ draft, layout, stackIndex }: { draft: ComposeDraft; layout: 'mobile' | 'tablet' | 'desktop'; stackIndex: number }) {
  const { updateCompose, closeCompose } = useMail();
  const { data: accounts = [] } = useMailAccounts();
  const aiOn = useAiAvailability((s) => s.available);
  const qc = useQueryClient();
  const editor = useRef<MailEditorHandle>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const account = accounts.find((a) => a.id === draft.accountId) || accounts.find((a) => a.isDefault) || accounts[0];
  const [showCc, setShowCc] = useState(draft.cc.length > 0);
  const [showBcc, setShowBcc] = useState(draft.bcc.length > 0);
  const [uploads, setUploads] = useState<Upload[]>(() => (draft.attachments || []).map((a) => ({ key: a.id, ...a, progress: 100 })));
  const [dragging, setDragging] = useState(false);
  const [sending, setSending] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [aiPrompt, setAiPrompt] = useState<null | { text: string; tone: string; language: string }>(null);
  const [editorKey, setEditorKey] = useState(0);
  const dirty = useRef(false);

  const full = layout === 'mobile' || !!draft.maximized;
  const minimized = !full && !!draft.minimized;
  const patch = useCallback((p: Partial<ComposeDraft>) => { dirty.current = true; updateCompose(draft.key, p); }, [draft.key, updateCompose]);

  // Insert the From account's signature once, and swap it when the account changes.
  const sigFor = useRef<string | null>(null);
  useEffect(() => {
    if (!account) return;
    const html = editor.current?.getHtml() ?? draft.html;
    // (Re-checked against the DOM: dev strict mode re-runs effects and re-initialises the editor.)
    if (sigFor.current === account.id && (!account.signatureHtml?.trim() || html.includes('ak-signature'))) return;
    const withoutSig = html.replace(/<div class="ak-signature">[\s\S]*?<\/div>(?=<div class="ak-quote"|$)/, '');
    const sig = account.signatureHtml?.trim();
    let next = withoutSig;
    if (sig) {
      const qi = withoutSig.search(/<div class="ak-quote"/);
      next = qi < 0 ? `${withoutSig || '<p><br></p>'}${sigBlock(sig)}` : `${withoutSig.slice(0, qi)}${sigBlock(sig)}${withoutSig.slice(qi)}`;
    }
    sigFor.current = account.id;
    if (next !== html) {
      updateCompose(draft.key, { html: next, accountId: draft.accountId || account.id });
      if (editor.current) editor.current.setHtml(next); else setEditorKey((k) => k + 1);
    } else if (!draft.accountId) updateCompose(draft.key, { accountId: account.id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account?.id]);

  useEffect(() => { if (draft.to.length && !minimized) setTimeout(() => editor.current?.focus(), 60); /* replies start in the body */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Forwarded attachments are copied into fresh uploads (the send API takes upload ids only).
  useEffect(() => {
    uploads.filter((u) => u.id?.startsWith('fwd:')).forEach((u) => {
      const [, messageId, attId] = u.id!.split(':');
      setUploads((x) => x.map((y) => (y.key === u.key ? { ...y, id: undefined, progress: 10 } : y)));
      mailApi.reupload(messageId, attId, u.filename)
        .then((r) => setUploads((x) => x.map((y) => (y.key === u.key ? { ...y, id: r.id, progress: 100 } : y))))
        .catch((e) => setUploads((x) => x.map((y) => (y.key === u.key ? { ...y, error: errorText(e, 'Could not attach') } : y))));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ───── Draft autosave ───── */
  const payload = useCallback(() => ({
    accountId: account?.id, to: draft.to, cc: draft.cc, bcc: draft.bcc, subject: draft.subject, html: editor.current?.getHtml() ?? draft.html,
    text: htmlToText(editor.current?.getHtml() ?? draft.html), inReplyTo: draft.inReplyTo, references: draft.references,
    attachments: uploads.filter((u) => u.id && !u.id.startsWith('fwd:')).map((u) => u.id!.replace(/^upload:/, '')),
  }), [account?.id, draft, uploads]);

  const saving = useRef(false);
  const saveDraft = useCallback(async () => {
    if (!dirty.current || saving.current || !account) return;
    const p = payload();
    if (!p.to.length && !p.subject.trim() && !htmlToText(splitBody(p.html)[0]).trim()) return;
    saving.current = true; dirty.current = false; setSaveState('saving');
    try {
      const res = await mailApi.saveDraft(useMail.getState().composes.find((c) => c.key === draft.key)?.draftId, p);
      if (res?.id) updateCompose(draft.key, { draftId: res.id });
      setSaveState('saved');
      qc.invalidateQueries({ queryKey: mailKeys.counts });
    } catch { setSaveState('error'); dirty.current = true; } finally { saving.current = false; }
  }, [account, payload, draft.key, updateCompose, qc]);

  useEffect(() => {
    if (!dirty.current) return;
    const t = setTimeout(saveDraft, 2500);
    return () => clearTimeout(t);
  }, [draft.to, draft.cc, draft.bcc, draft.subject, draft.html, uploads, saveDraft]);

  /* ───── Attachments ───── */
  const addFiles = useCallback((files: File[]) => {
    let total = uploads.reduce((s, u) => s + u.size, 0);
    for (const f of files) {
      if (f.size > MAX_FILE) { toast.error(`${f.name} is larger than 25 MB`); continue; }
      if (total + f.size > MAX_TOTAL) { toast.error('Attachments can total at most 35 MB'); break; }
      total += f.size;
      const key = Math.random().toString(36).slice(2);
      setUploads((u) => [...u, { key, filename: f.name, size: f.size, contentType: f.type || 'application/octet-stream', progress: 0 }]);
      mailApi.upload(f, (pct) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, progress: pct } : x))))
        .then((r) => { dirty.current = true; setUploads((u) => u.map((x) => (x.key === key ? { ...x, id: r.id, progress: 100 } : x))); })
        .catch((e) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, error: errorText(e, 'Upload failed') } : x))));
    }
  }, [uploads]);

  /* ───── Send ───── */
  const send = async (sendAt?: string) => {
    if (!account) return toast.error('Connect an account first');
    const all = [...draft.to, ...draft.cc, ...draft.bcc];
    if (!all.length) return toast.error('Add at least one recipient');
    const bad = all.find((a) => !isEmail(a.email));
    if (bad) return toast.error(`“${bad.email}” isn’t a valid address`);
    if (uploads.some((u) => !u.id && !u.error)) return toast.error('Wait for attachments to finish uploading');
    const p = payload();
    if (!p.subject.trim() && !window.confirm('Send this message without a subject?')) return;
    setSending(true);
    try {
      const draftId = useMail.getState().composes.find((c) => c.key === draft.key)?.draftId;
      const res = await mailApi.send({ ...p, sendAt, undoSeconds: sendAt ? 0 : 10, draftId });
      closeCompose(draft.key);
      qc.invalidateQueries({ queryKey: mailKeys.outbox });
      qc.invalidateQueries({ queryKey: mailKeys.counts });
      if (sendAt) toast.success(`Scheduled for ${format(new Date(sendAt), 'EEE d MMM, HH:mm')}`);
      else showUndoSend(res.outboxId, 10, () => {
        // Undo: reopen the message as it was.
        const { key: _old, ...rest } = draft;
        useMail.getState().compose({ ...rest, html: p.html, draftId, minimized: false, attachments: uploads.filter((u) => u.id).map((u) => ({ id: u.id!, filename: u.filename, size: u.size, contentType: u.contentType })) });
      });
      setTimeout(() => qc.invalidateQueries({ queryKey: ['mail', 'messages'] }), 12_000);
    } catch (e) {
      toast.error(errorText(e, 'Could not send'));
      setSending(false);
    }
  };

  const discard = async () => {
    const id = useMail.getState().composes.find((c) => c.key === draft.key)?.draftId;
    closeCompose(draft.key);
    if (id) { try { await mailApi.deleteDraft(id); toast.success('Draft discarded'); } catch { /* ignore */ } qc.invalidateQueries({ queryKey: mailKeys.counts }); }
  };

  const close = async () => { await saveDraft(); closeCompose(draft.key); if (dirty.current || draft.draftId) toast('Draft saved', { icon: '📝', id: 'draft-saved' }); };

  /* ───── AI ───── */
  const applyMain = (main: string) => {
    const [, tail] = splitBody(editor.current?.getHtml() || '');
    editor.current?.setHtml(main + tail);
  };
  const rewrite = async (mode: string, language?: string) => {
    const [main] = splitBody(editor.current?.getHtml() || '');
    if (!htmlToText(main).trim()) return toast.error('Write something first');
    setAiBusy(mode);
    try { const r = await mailAi.rewrite({ html: main, mode, language }); applyMain(r.html); }
    catch (e: any) { if (e?.response?.status !== 503) toast.error(errorText(e, 'AI could not rewrite this')); else toast.error('AI is not configured'); }
    finally { setAiBusy(null); }
  };
  const write = async () => {
    if (!aiPrompt?.text.trim()) return;
    setAiBusy('write');
    try {
      const r = await mailAi.compose({ prompt: aiPrompt.text, tone: aiPrompt.tone, language: aiPrompt.language, replyToMessageId: draft.replyToMessageId });
      applyMain(r.html);
      if (r.subject && !draft.subject.trim()) patch({ subject: r.subject });
      setAiPrompt(null);
    } catch (e: any) { toast.error(e?.response?.status === 503 ? 'AI is not configured' : errorText(e, 'AI could not write this')); }
    finally { setAiBusy(null); }
  };

  const title = draft.subject.trim() || (draft.mode === 'reply' || draft.mode === 'replyAll' ? 'Reply' : draft.mode === 'forward' ? 'Forward' : 'New message');

  // Keyboard: ⌘/Ctrl+Enter sends, Esc minimises (desktop) or closes (mobile).
  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); send(); }
    if (e.key === 'Escape' && !e.defaultPrevented) { e.stopPropagation(); if (full && layout !== 'mobile') patch({ maximized: false }); else if (layout === 'mobile') close(); else patch({ minimized: true }); }
  };

  /* ───── Minimised bar ───── */
  if (minimized) {
    return (
      <motion.div layout initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="w-[260px] pointer-events-auto">
        <div className="h-11 flex items-center gap-2 pl-4 pr-1.5 rounded-t-xl bg-[#102638] text-white shadow-[0_-8px_30px_-10px_rgba(16,38,56,0.6)] cursor-pointer"
          onClick={() => patch({ minimized: false })} role="button" aria-label={`Open draft ${title}`} tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter') patch({ minimized: false }); }}>
          {account && <span className="w-2 h-2 rounded-full shrink-0" style={{ background: account.color === '#102638' ? '#C3A16A' : account.color }} />}
          <span className="flex-1 min-w-0 truncate text-[13px] font-semibold">{title}</span>
          <IconButton tone="onDark" size="sm" label="Expand" onClick={(e) => { e.stopPropagation(); patch({ minimized: false, maximized: true }); }}><Maximize2 size={13} /></IconButton>
          <IconButton tone="onDark" size="sm" label="Close" onClick={(e) => { e.stopPropagation(); close(); }}><X size={15} /></IconButton>
        </div>
      </motion.div>
    );
  }

  const windowCls = full
    ? layout === 'mobile' ? 'fixed inset-0 z-[90] rounded-none' : 'fixed z-[90] inset-x-[4vw] inset-y-[4vh] lg:inset-x-[10vw] rounded-2xl'
    : 'relative w-[min(560px,calc(100vw-32px))] h-[min(620px,calc(100vh-88px))] rounded-t-2xl';

  return (
    <>
      {full && layout !== 'mobile' && <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="fixed inset-0 z-[89] bg-[#081520]/35 pointer-events-auto" onClick={() => patch({ maximized: false })} />}
      <motion.section layout={!full} role="dialog" aria-label={title} aria-modal={full || undefined}
        initial={{ y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
        onKeyDown={onKeyDown}
        onDragEnter={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true); } }}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }}
        onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(Array.from(e.dataTransfer.files)); }}
        className={cx('pointer-events-auto flex flex-col bg-white overflow-hidden ring-1 ring-slate-900/10 shadow-[0_24px_70px_-20px_rgba(8,21,32,0.55)]', windowCls)}
        style={!full ? { zIndex: 80 + stackIndex } : undefined}>
        {/* Title bar */}
        <header className={cx('h-11 shrink-0 flex items-center gap-1 pl-4 pr-1.5 bg-[#102638] text-white', layout === 'mobile' && 'h-14 pt-[env(safe-area-inset-top)]')}
          onDoubleClick={() => layout !== 'mobile' && patch({ maximized: !draft.maximized })}>
          <span className="flex-1 min-w-0 truncate text-[13.5px] font-semibold">{title}</span>
          <span className="text-[11px] text-white/50 mr-2 hidden sm:inline" aria-live="polite">
            {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Draft saved' : saveState === 'error' ? 'Not saved' : ''}
          </span>
          {layout !== 'mobile' && (
            <>
              <IconButton tone="onDark" size="sm" label="Minimise" onClick={() => patch({ minimized: true, maximized: false })}><Minus size={15} /></IconButton>
              <IconButton tone="onDark" size="sm" label={draft.maximized ? 'Exit full screen' : 'Full screen'} onClick={() => patch({ maximized: !draft.maximized })}>
                {draft.maximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
              </IconButton>
            </>
          )}
          <IconButton tone="onDark" size="sm" label="Save & close" onClick={close}><X size={16} /></IconButton>
        </header>

        {/* From */}
        <div className="flex items-center gap-2 px-4 h-11 border-b border-slate-100 shrink-0">
          <span className="text-[13px] text-slate-400 w-9 shrink-0">From</span>
          <Popover width={320} trigger={({ toggle, ref }) => (
            <button ref={ref} type="button" onClick={toggle} disabled={accounts.length < 2} aria-label="From account"
              className="flex items-center gap-2 min-w-0 h-8 px-2 -ml-2 rounded-lg hover:bg-slate-50 disabled:hover:bg-transparent">
              {account && <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: account.color }} />}
              <span className="text-[13.5px] text-slate-800 truncate">{account ? `${account.displayName} <${account.email}>` : 'No account'}</span>
              {accounts.length > 1 && <ChevronDown size={14} className="text-slate-400 shrink-0" />}
            </button>
          )}>
            {(closeMenu) => accounts.map((a) => (
              <MenuItem key={a.id} active={a.id === account?.id} icon={<span className="w-2.5 h-2.5 rounded-full block" style={{ background: a.color }} />}
                hint={a.id === account?.id ? <Check size={14} className="text-[#102638]" /> : a.isDefault ? 'Default' : undefined}
                onClick={() => { patch({ accountId: a.id }); closeMenu(); }}>
                <span className="block truncate">{a.displayName}</span>
                <span className="block text-[11px] text-slate-400 truncate -mt-0.5">{a.email}</span>
              </MenuItem>
            ))}
          </Popover>
        </div>

        <RecipientField label="To" value={draft.to} onChange={(to) => patch({ to })} autoFocus={!draft.to.length}
          trailing={
            <span className="flex gap-1 text-[12.5px] font-semibold">
              {!showCc && <button type="button" onClick={() => setShowCc(true)} className="px-1.5 h-6 rounded text-slate-400 hover:text-[#102638] hover:bg-slate-100">Cc</button>}
              {!showBcc && <button type="button" onClick={() => setShowBcc(true)} className="px-1.5 h-6 rounded text-slate-400 hover:text-[#102638] hover:bg-slate-100">Bcc</button>}
            </span>
          } />
        {showCc && <RecipientField label="Cc" value={draft.cc} onChange={(cc) => patch({ cc })} />}
        {showBcc && <RecipientField label="Bcc" value={draft.bcc} onChange={(bcc) => patch({ bcc })} />}
        <div className="px-4 border-b border-slate-100 shrink-0">
          <input value={draft.subject} onChange={(e) => patch({ subject: e.target.value })} placeholder="Subject" aria-label="Subject"
            className="w-full h-11 bg-transparent outline-none text-[14px] font-medium text-slate-800 placeholder:text-slate-400 placeholder:font-normal" />
        </div>

        {/* AI write prompt */}
        {aiPrompt && (
          <div className="mx-3 mt-3 rounded-xl bg-gradient-to-br from-[#FBF6EC] to-white ring-1 ring-[#C3A16A]/35 p-3 shrink-0">
            <div className="flex items-center gap-2 mb-2 text-[12.5px] font-bold text-[#102638]"><Sparkles size={14} className="text-[#C3A16A]" /> Write with AI
              <IconButton size="sm" label="Close AI writer" className="ml-auto" onClick={() => setAiPrompt(null)}><X size={14} /></IconButton>
            </div>
            <textarea autoFocus value={aiPrompt.text} onChange={(e) => setAiPrompt({ ...aiPrompt, text: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.stopPropagation(); write(); } }}
              placeholder={draft.replyToMessageId ? 'e.g. Accept the proposal and suggest a call on Thursday' : 'e.g. Introduce our recruitment services to a hotel group in Dubai'}
              className={inputCls + ' h-20 py-2 resize-none text-[13px]'} aria-label="What should the email say?" />
            <div className="flex flex-wrap items-center gap-2 mt-2">
              <select value={aiPrompt.tone} onChange={(e) => setAiPrompt({ ...aiPrompt, tone: e.target.value })} aria-label="Tone" className={inputCls + ' h-8 w-auto text-[12.5px] py-0'}>
                {['professional', 'friendly', 'formal', 'concise', 'persuasive'].map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}
              </select>
              <select value={aiPrompt.language} onChange={(e) => setAiPrompt({ ...aiPrompt, language: e.target.value })} aria-label="Language" className={inputCls + ' h-8 w-auto text-[12.5px] py-0'}>
                {LANGS.slice().sort((a, b) => (a === 'English' ? -1 : b === 'English' ? 1 : 0)).map((l) => <option key={l}>{l}</option>)}
              </select>
              <Button variant="primary" size="sm" className="ml-auto" loading={aiBusy === 'write'} disabled={!aiPrompt.text.trim()} onClick={write}><Wand2 size={14} /> Generate</Button>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="relative flex-1 min-h-0 flex flex-col">
          <MailEditor key={editorKey} ref={editor} initialHtml={draft.html} onChange={(html) => patch({ html })} onFiles={addFiles} className="flex-1" />
          {aiBusy && aiBusy !== 'write' && (
            <div className="absolute inset-0 bg-white/70 backdrop-blur-[1px] flex items-center justify-center gap-2 text-[13px] font-semibold text-[#102638]">
              <Spinner size={16} /> Rewriting…
            </div>
          )}
          {dragging && (
            <div className="absolute inset-2 rounded-xl border-2 border-dashed border-[#C3A16A] bg-[#FBF6EC]/90 flex flex-col items-center justify-center gap-2 text-[#102638] pointer-events-none">
              <Paperclip size={22} /><span className="text-[13.5px] font-semibold">Drop files to attach</span><span className="text-[11.5px] text-slate-500">Up to 25 MB each</span>
            </div>
          )}
        </div>

        {/* Attachments */}
        {uploads.length > 0 && (
          <div className="px-3 py-2 border-t border-slate-100 flex flex-wrap gap-1.5 max-h-28 overflow-y-auto shrink-0">
            {uploads.map((u) => {
              const { Icon, color, bg } = fileIcon(u.contentType, u.filename);
              return (
                <div key={u.key} className={cx('relative flex items-center gap-2 h-9 pl-1.5 pr-1 rounded-lg ring-1 max-w-[240px] overflow-hidden', u.error ? 'ring-red-200 bg-red-50' : 'ring-slate-200 bg-white')}>
                  <span className="w-6 h-6 rounded flex items-center justify-center shrink-0" style={{ background: bg, color }}><Icon size={13} /></span>
                  <span className="min-w-0">
                    <span className="block text-[12px] font-semibold text-slate-700 truncate leading-tight">{u.filename}</span>
                    <span className={cx('block text-[10.5px] leading-tight', u.error ? 'text-red-600' : 'text-slate-400')}>{u.error || (u.progress < 100 ? `${u.progress}%` : fileSize(u.size))}</span>
                  </span>
                  <IconButton size="sm" label={`Remove ${u.filename}`} onClick={() => { dirty.current = true; setUploads((x) => x.filter((y) => y.key !== u.key)); }}><X size={13} /></IconButton>
                  {u.progress < 100 && !u.error && <span className="absolute left-0 bottom-0 h-[2px] bg-[#C3A16A] transition-[width]" style={{ width: `${u.progress}%` }} />}
                </div>
              );
            })}
          </div>
        )}

        {/* Footer */}
        <footer className="shrink-0 flex items-center gap-1 px-3 py-2.5 border-t border-slate-100 bg-white" style={layout === 'mobile' ? { paddingBottom: 'calc(10px + env(safe-area-inset-bottom))' } : undefined}>
          <div className="flex items-stretch rounded-xl overflow-hidden shadow-[0_6px_16px_-8px_rgba(16,38,56,0.7)]">
            <button type="button" onClick={() => send()} disabled={sending} title="Send (⌘↵)"
              className="flex items-center gap-2 h-10 pl-4 pr-3.5 bg-[#102638] text-white text-[13.5px] font-semibold hover:bg-[#0B1B29] disabled:opacity-60">
              {sending ? <Spinner size={14} onDark /> : <Send size={15} />} Send
            </button>
            <Popover side="top" width={280} trigger={({ toggle, ref }) => (
              <button ref={ref} type="button" onClick={toggle} aria-label="Schedule send" title="Schedule send" disabled={sending}
                className="h-10 w-9 flex items-center justify-center bg-[#102638] text-white/80 hover:text-white hover:bg-[#0B1B29] border-l border-white/15">
                <ChevronDown size={15} />
              </button>
            )}>
              {(closeMenu) => <TimePicker kind="send" onPick={(iso) => send(iso)} onClose={closeMenu} />}
            </Popover>
          </div>

          <input ref={fileInput} type="file" multiple hidden onChange={(e) => { addFiles(Array.from(e.target.files || [])); e.target.value = ''; }} />
          <IconButton label="Attach files" onClick={() => fileInput.current?.click()} className="ml-1"><Paperclip size={17} /></IconButton>
          {account?.signatureHtml && (
            <IconButton label="Insert signature" onClick={() => editor.current?.insertHtml(sigBlock(account.signatureHtml!))}><FileSignature size={17} /></IconButton>
          )}

          {aiOn && (
            <Popover side="top" width={250} trigger={({ toggle, ref }) => (
              <button ref={ref} type="button" onClick={toggle} disabled={!!aiBusy}
                className="ml-0.5 inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[12.5px] font-semibold text-[#8A6A3B] bg-[#C3A16A]/12 hover:bg-[#C3A16A]/20 disabled:opacity-50">
                {aiBusy ? <Spinner size={13} /> : <Sparkles size={14} />} <span className="hidden sm:inline">AI</span>
              </button>
            )}>
              {(closeMenu) => (
                <>
                  <MenuItem icon={<Wand2 size={15} />} onClick={() => { setAiPrompt({ text: '', tone: 'professional', language: 'English' }); closeMenu(); }}>Write with AI…</MenuItem>
                  <MenuSep />
                  <MenuLabel>Rewrite</MenuLabel>
                  {REWRITES.map(([mode, label]) => <MenuItem key={mode} icon={<Sparkles size={14} />} onClick={() => { rewrite(mode); closeMenu(); }}>{label}</MenuItem>)}
                  <MenuSep />
                  <MenuLabel>Translate to</MenuLabel>
                  {LANGS.map((l) => <MenuItem key={l} icon={<Languages size={14} />} hint={l === 'Arabic' ? 'العربية' : undefined} onClick={() => { rewrite('translate', l); closeMenu(); }}>{l}</MenuItem>)}
                </>
              )}
            </Popover>
          )}

          <span className="flex-1" />
          <IconButton label="Discard draft" onClick={discard}><Trash2 size={17} /></IconButton>
        </footer>
      </motion.section>
    </>
  );
}


