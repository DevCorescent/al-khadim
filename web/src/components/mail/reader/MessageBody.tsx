'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { escapeHtml } from '@/lib/mail/format';

/** Base styles injected into every message so plain mails read well and wide ones don't overflow. */
const BASE_CSS = `
  html,body{margin:0;padding:0;background:transparent}
  body{font:14px/1.6 'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#1f2937;word-wrap:break-word;overflow-wrap:anywhere;overflow-x:auto}
  img{max-width:100%;height:auto}
  img[data-src]{display:inline-block;min-width:24px;min-height:24px;background:#F1F4F7;border-radius:6px}
  table{max-width:100%}
  a{color:#1d4ed8}
  blockquote{margin:8px 0;padding:0 0 0 12px;border-left:3px solid #E2E8EE;color:#475569}
  pre{white-space:pre-wrap;font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace}
  p{margin:0 0 10px}
  .ak-plain{white-space:pre-wrap}
`;

/**
 * Renders the (server-sanitised) HTML body in a sandboxed iframe: no scripts, links open
 * in a new tab, height follows the content.
 */
export default function MessageBody({ html, text, className }: { html?: string | null; text?: string | null; className?: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(80);

  const doc = useMemo(() => {
    const body = html && html.trim() ? html : `<div class="ak-plain">${escapeHtml(text || '')}</div>`;
    return `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><meta name="referrer" content="no-referrer"><style>${BASE_CSS}</style></head><body>${body}</body></html>`;
  }, [html, text]);

  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    let ro: ResizeObserver | null = null;
    const measure = () => {
      const d = frame.contentDocument;
      if (!d?.body) return;
      setHeight(Math.max(40, Math.ceil(Math.max(d.body.scrollHeight, d.documentElement.scrollHeight))));
    };
    const onLoad = () => {
      const d = frame.contentDocument;
      if (!d) return;
      // Force every link to a new tab with no opener (base target covers most; forms and areas too).
      d.querySelectorAll('a[href], area[href]').forEach((a) => { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener noreferrer'); });
      measure();
      ro = new ResizeObserver(measure);
      ro.observe(d.body);
      d.querySelectorAll('img').forEach((img) => img.addEventListener('load', measure));
    };
    frame.addEventListener('load', onLoad);
    if (frame.contentDocument?.readyState === 'complete') onLoad();
    return () => { frame.removeEventListener('load', onLoad); ro?.disconnect(); };
  }, [doc]);

  return (
    <iframe ref={ref} title="Message body" srcDoc={doc}
      // No allow-scripts: the message can't run code. allow-same-origin only lets us measure its height.
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      className={className} style={{ width: '100%', height, border: 0, display: 'block' }} />
  );
}
