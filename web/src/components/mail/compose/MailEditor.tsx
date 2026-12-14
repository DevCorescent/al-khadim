'use client';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { Bold, Italic, Link2, List, ListOrdered, Quote, RemoveFormatting, Strikethrough, Underline } from 'lucide-react';
import { cx } from '../ui';

export interface MailEditorHandle {
  focus: () => void;
  getHtml: () => string;
  setHtml: (html: string) => void;
  insertHtml: (html: string) => void;
}

const exec = (cmd: string, arg?: string) => document.execCommand(cmd, false, arg);

/**
 * Lightweight rich-text editor for mail (contentEditable + execCommand), modelled on the
 * page builder's RichText but with a compact mail toolbar. The API sanitises on send.
 */
const MailEditor = forwardRef<MailEditorHandle, {
  initialHtml: string; onChange: (html: string) => void; placeholder?: string; className?: string; toolbar?: boolean; onFiles?: (files: File[]) => void;
}>(function MailEditor({ initialHtml, onChange, placeholder = 'Write your message…', className, toolbar = true, onFiles }, ref) {
  const el = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (el.current) el.current.innerHTML = initialHtml || '';
    // Initial content only; later changes flow out through onChange.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const emit = () => onChange(el.current?.innerHTML === '<br>' ? '' : el.current?.innerHTML || '');

  useImperativeHandle(ref, () => ({
    focus: () => {
      const node = el.current;
      if (!node) return;
      node.focus();
      // Caret at the very start (above any quote / signature).
      const range = document.createRange();
      range.setStart(node, 0);
      range.collapse(true);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    },
    getHtml: () => el.current?.innerHTML || '',
    setHtml: (html: string) => { if (el.current) { el.current.innerHTML = html; emit(); } },
    insertHtml: (html: string) => {
      const node = el.current;
      if (!node) return;
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || !node.contains(sel.anchorNode)) {
        node.focus();
        const r = document.createRange();
        r.selectNodeContents(node);
        r.collapse(false);
        sel?.removeAllRanges();
        sel?.addRange(r);
      }
      exec('insertHTML', html);
      emit();
    },
  }));

  const run = (cmd: string, arg?: string) => { el.current?.focus(); exec('styleWithCSS', 'false'); exec(cmd, arg); emit(); };
  const tools: [string, React.ReactNode, () => void][] = [
    ['Bold (⌘B)', <Bold key="b" size={15} />, () => run('bold')],
    ['Italic (⌘I)', <Italic key="i" size={15} />, () => run('italic')],
    ['Underline (⌘U)', <Underline key="u" size={15} />, () => run('underline')],
    ['Strikethrough', <Strikethrough key="s" size={15} />, () => run('strikeThrough')],
    ['Bulleted list', <List key="ul" size={15} />, () => run('insertUnorderedList')],
    ['Numbered list', <ListOrdered key="ol" size={15} />, () => run('insertOrderedList')],
    ['Quote', <Quote key="q" size={15} />, () => run('formatBlock', 'blockquote')],
    ['Link (⌘K)', <Link2 key="l" size={15} />, () => { const url = window.prompt('Link address (https://…)'); if (url) run('createLink', /^(https?:|mailto:|tel:)/i.test(url) ? url : `https://${url}`); }],
    ['Clear formatting', <RemoveFormatting key="c" size={15} />, () => run('removeFormat')],
  ];

  return (
    <div className={cx('flex flex-col min-h-0', className)}>
      <div ref={el} contentEditable suppressContentEditableWarning role="textbox" aria-multiline aria-label="Message body" data-placeholder={placeholder}
        onInput={emit} onBlur={emit}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); tools[7][2](); }
        }}
        onPaste={(e) => {
          const files = Array.from(e.clipboardData.files || []);
          if (files.length && onFiles) { e.preventDefault(); onFiles(files); }
        }}
        className="mail-editor flex-1 min-h-[160px] overflow-y-auto px-4 py-3 text-[14px] leading-relaxed text-slate-800 outline-none" />
      {toolbar && (
        <div className="flex items-center gap-0.5 px-2 py-1 border-t border-slate-100 overflow-x-auto scrollbar-hide" role="toolbar" aria-label="Formatting">
          {tools.map(([title, icon, fn]) => (
            <button key={title} type="button" title={title} aria-label={title} onMouseDown={(e) => e.preventDefault()} onClick={fn}
              className="w-8 h-8 shrink-0 rounded-md flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-[#102638]">{icon}</button>
          ))}
        </div>
      )}
      <style>{`
        .mail-editor:empty:before{content:attr(data-placeholder);color:#94a3b8;pointer-events:none}
        .mail-editor blockquote{margin:6px 0 6px 4px;padding-left:12px;border-left:2px solid #cbd5e1;color:#475569}
        .mail-editor ul{list-style:disc;padding-left:22px} .mail-editor ol{list-style:decimal;padding-left:22px}
        .mail-editor a{color:#1d4ed8;text-decoration:underline} .mail-editor p{margin:0 0 4px}
        .mail-editor .ak-quote{color:#475569} .mail-editor .ak-signature{color:#475569}
        .mail-editor img{max-width:100%}
      `}</style>
    </div>
  );
});

export default MailEditor;
