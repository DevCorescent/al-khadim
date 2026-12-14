'use client';
import { useState } from 'react';
import { Download, Eye, File, FileArchive, FileImage, FileSpreadsheet, FileText, FileVideo, Music } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { mailApi } from '@/lib/mail/api';
import { fileSize } from '@/lib/mail/format';
import type { Attachment } from '@/lib/mail/types';
import { isViewableMime, mimeFromResponse, previewUrlFromResponse, saveResponseAsFile } from '@/lib/fileDownload';
import DocumentPreviewModal from '@/components/DocumentPreviewModal';
import { Spinner } from '@/components/ui/Loaders';

export function fileIcon(type: string, name = '') {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  if (type.startsWith('image/')) return { Icon: FileImage, color: '#7C3AED', bg: '#F3EEFF' };
  if (type === 'application/pdf' || ext === 'pdf') return { Icon: FileText, color: '#DC2626', bg: '#FEF0F0' };
  if (/sheet|excel|csv/.test(type) || ['xls', 'xlsx', 'csv'].includes(ext)) return { Icon: FileSpreadsheet, color: '#15803D', bg: '#ECFDF3' };
  if (/word|document/.test(type) || ['doc', 'docx'].includes(ext)) return { Icon: FileText, color: '#1D4ED8', bg: '#EEF4FF' };
  if (/zip|compressed|rar|7z/.test(type)) return { Icon: FileArchive, color: '#A16207', bg: '#FEF7E6' };
  if (type.startsWith('video/')) return { Icon: FileVideo, color: '#DB2777', bg: '#FDF0F6' };
  if (type.startsWith('audio/')) return { Icon: Music, color: '#0D9488', bg: '#ECFDFA' };
  return { Icon: File, color: '#475569', bg: '#F1F5F9' };
}

export default function Attachments({ messageId, items }: { messageId: string; items: Attachment[] }) {
  const list = items.filter((a) => !a.inline);
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ title: string; url: string | null; mime?: string; att: Attachment } | null>(null);
  if (!list.length) return null;

  const fetchIt = (a: Attachment) => api.get(mailApi.attachmentUrl(messageId, a.id), { responseType: 'blob' });

  const download = async (a: Attachment) => {
    setBusy(a.id);
    try { saveResponseAsFile(await fetchIt(a), a.filename); } catch { toast.error('Download failed'); } finally { setBusy(null); }
  };
  const open = async (a: Attachment) => {
    if (!isViewableMime(a.contentType)) return download(a);
    setPreview({ title: a.filename, url: null, mime: a.contentType, att: a });
    try {
      const res = await fetchIt(a);
      setPreview({ title: a.filename, url: previewUrlFromResponse(res), mime: mimeFromResponse(res), att: a });
    } catch { toast.error('Preview failed'); setPreview(null); }
  };
  const total = list.reduce((s, a) => s + (a.size || 0), 0);

  return (
    <div className="mt-5">
      <p className="text-[12px] font-semibold text-slate-500 mb-2">{list.length} attachment{list.length === 1 ? '' : 's'} · {fileSize(total)}</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3 gap-2">
        {list.map((a) => {
          const { Icon, color, bg } = fileIcon(a.contentType, a.filename);
          const viewable = isViewableMime(a.contentType);
          return (
            <div key={a.id} className="group flex items-center gap-3 p-2.5 pr-2 rounded-xl border border-slate-200 bg-white hover:border-slate-300 hover:shadow-[0_4px_14px_-8px_rgba(16,38,56,0.25)] transition">
              <button type="button" onClick={() => open(a)} className="flex items-center gap-3 min-w-0 flex-1 text-left" title={viewable ? 'Preview' : 'Download'}>
                <span className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0" style={{ background: bg, color }}><Icon size={19} /></span>
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold text-slate-800 truncate">{a.filename}</span>
                  <span className="block text-[11.5px] text-slate-400">{fileSize(a.size)}{viewable ? ' · Preview' : ''}</span>
                </span>
              </button>
              {viewable && (
                <button type="button" aria-label={`Preview ${a.filename}`} onClick={() => open(a)} className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-[#102638] hover:bg-slate-100">
                  <Eye size={15} />
                </button>
              )}
              <button type="button" aria-label={`Download ${a.filename}`} onClick={() => download(a)} className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-[#102638] hover:bg-slate-100">
                {busy === a.id ? <Spinner size={14} /> : <Download size={15} />}
              </button>
            </div>
          );
        })}
      </div>
      {preview && (
        <DocumentPreviewModal title={preview.title} url={preview.url} mimeType={preview.mime} loading={!preview.url}
          onDownload={() => download(preview.att)}
          onClose={() => { if (preview.url) URL.revokeObjectURL(preview.url); setPreview(null); }} />
      )}
    </div>
  );
}
