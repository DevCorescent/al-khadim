'use client';
import { useState } from 'react';
// xlsx is loaded on demand (when a file is parsed) to keep it out of every table page's bundle.
import toast from 'react-hot-toast';
import { Upload, Download, X, CheckCircle2, AlertCircle } from 'lucide-react';
import { Spinner, LoadingButton } from '@/components/ui/Loaders';
import api from '@/lib/api';
import Modal from './Modal';

export interface ImportField {
  key: string;         // backend field name expected in the POST body
  label: string;        // shown in the template + preview header
  required?: boolean;
}

interface ImportCSVModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  endpoint: string;                       // POST endpoint, e.g. '/candidates'
  fields: ImportField[];
  /** Adapt a raw parsed CSV row (keyed by column label) into the POST body. Defaults to a direct label->key mapping. */
  transformRow?: (row: Record<string, any>) => Record<string, any>;
  onDone?: () => void;
}

type RowResult = { row: number; ok: boolean; error?: string };

async function parseFile(file: File): Promise<Record<string, any>[]> {
  const XLSX = await import('xlsx');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.onload = () => {
      try {
        const isCsv = file.name.toLowerCase().endsWith('.csv');
        const wb = isCsv
          ? XLSX.read(reader.result as string, { type: 'string' })
          : XLSX.read(reader.result as ArrayBuffer, { type: 'array' });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const json = XLSX.utils.sheet_to_json(sheet, { defval: '' }) as Record<string, any>[];
        resolve(json);
      } catch (err: any) {
        reject(new Error('Could not parse file — is it a valid CSV/XLSX export?'));
      }
    };
    if (file.name.toLowerCase().endsWith('.csv')) reader.readAsText(file);
    else reader.readAsArrayBuffer(file);
  });
}

export default function ImportCSVModal({ isOpen, onClose, title, endpoint, fields, transformRow, onDone }: ImportCSVModalProps) {
  const [rows, setRows] = useState<Record<string, any>[]>([]);
  const [fileName, setFileName] = useState('');
  const [importing, setImporting] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [results, setResults] = useState<RowResult[] | null>(null);

  function reset() {
    setRows([]); setFileName(''); setResults(null); setImporting(false); setParsing(false);
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setResults(null);
    setParsing(true);
    try {
      const parsed = await parseFile(file);
      if (!parsed.length) return toast.error('The file has no data rows');
      setRows(parsed);
      setFileName(file.name);
    } catch (err: any) {
      toast.error(err.message || 'Failed to parse file');
    } finally {
      setParsing(false);
    }
  }

  function downloadTemplate() {
    const header = fields.map((f) => f.label).join(',') + '\r\n';
    const blob = new Blob(['﻿' + header], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `${title.toLowerCase().replace(/\s+/g, '-')}-template.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  }

  function buildPayload(row: Record<string, any>) {
    if (transformRow) return transformRow(row);
    const payload: Record<string, any> = {};
    for (const f of fields) {
      // Match by exact label first, then case-insensitively, then by key.
      const val = row[f.label] ?? row[Object.keys(row).find((k) => k.toLowerCase() === f.label.toLowerCase()) || ''] ?? row[f.key];
      if (val !== undefined && val !== '') payload[f.key] = val;
    }
    return payload;
  }

  async function runImport() {
    const missing = fields.filter((f) => f.required).filter((f) =>
      !rows.some((r) => (r[f.label] ?? r[f.key] ?? '') !== '')
    );
    if (missing.length) {
      return toast.error(`Missing required column${missing.length > 1 ? 's' : ''}: ${missing.map((f) => f.label).join(', ')}`);
    }
    setImporting(true);
    const out: RowResult[] = [];
    for (let i = 0; i < rows.length; i++) {
      try {
        await api.post(endpoint, buildPayload(rows[i]));
        out.push({ row: i + 1, ok: true });
      } catch (err: any) {
        out.push({ row: i + 1, ok: false, error: err.response?.data?.error || err.message || 'Failed' });
      }
      setResults([...out]);
    }
    setImporting(false);
    const okCount = out.filter((r) => r.ok).length;
    if (okCount > 0) {
      toast.success(`Imported ${okCount} of ${rows.length} row${rows.length !== 1 ? 's' : ''}`);
      onDone?.();
    }
    if (okCount < rows.length) toast.error(`${rows.length - okCount} row(s) failed — see details below`);
  }

  return (
    <Modal isOpen={isOpen} onClose={() => { onClose(); reset(); }} title={`Import ${title}`} size="lg" busy={importing}>
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3 bg-blue-50 border border-blue-100 rounded-xl p-3">
          <p className="text-xs text-blue-700">
            Upload a CSV or Excel file. Columns are matched by header name — download the template below to get the exact expected columns.
          </p>
          <button onClick={downloadTemplate} type="button" className="flex items-center gap-1.5 text-xs font-bold text-blue-700 shrink-0 hover:underline">
            <Download size={12} /> Template
          </button>
        </div>

        {!rows.length && parsing ? (
          <div className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-primary-200 bg-primary-50/30 rounded-xl py-10" role="status">
            <Spinner size={22} />
            <span className="text-sm font-semibold text-gray-600">Reading file…</span>
          </div>
        ) : !rows.length ? (
          <label className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-gray-200 rounded-xl py-10 cursor-pointer hover:border-primary-300 hover:bg-primary-50/30 transition-colors">
            <Upload size={22} className="text-gray-400" />
            <span className="text-sm font-semibold text-gray-600">Click to choose a CSV or XLSX file</span>
            <input type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={handleFile} />
          </label>
        ) : (
          <>
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-gray-700">{fileName} — {rows.length} row{rows.length !== 1 ? 's' : ''} detected</span>
              <button onClick={reset} type="button" disabled={importing} className="flex items-center gap-1 text-gray-400 hover:text-red-500 disabled:opacity-40 disabled:cursor-not-allowed">
                <X size={12} /> Clear
              </button>
            </div>

            <div className="border border-gray-100 rounded-xl overflow-y-auto overflow-x-hidden max-h-56">
              {(() => {
                // Fit any number of CSV columns without horizontal scroll: show the first few
                // columns, fold the rest into a truncated "More" cell (full text on hover).
                const cols = Object.keys(rows[0]);
                const shown = cols.slice(0, 5);
                const extra = cols.slice(5);
                const pairs = (r: any, keys: string[]) => keys.map(k => `${k}: ${String(r[k] ?? '')}`).join(' · ');
                const hasMore = cols.length > 2;
                return (
              <table className="w-full table-fixed text-xs">
                <thead className="bg-gray-50 sticky top-0">
                  <tr>
                    <th className="w-8 px-2 py-1.5 text-left text-gray-400 font-bold">#</th>
                    {shown.map((h, ci) => (
                      <th key={h} title={h} className={`px-2 py-1.5 text-left text-gray-500 font-bold truncate ${ci >= 2 ? 'hidden sm:table-cell' : ''}`}>{h}</th>
                    ))}
                    {hasMore && (
                      <th className={`px-2 py-1.5 text-left text-gray-400 font-bold truncate ${extra.length ? '' : 'sm:hidden'}`}
                        title={extra.join(', ')}>More{extra.length ? ` (${extra.length})` : ''}</th>
                    )}
                    {results && <th className="w-24 px-2 py-1.5 text-left text-gray-400 font-bold">Status</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 50).map((r, i) => {
                    const res = results?.[i];
                    const more = pairs(r, extra);
                    const mobileMore = pairs(r, shown.slice(2));
                    return (
                      <tr key={i} className="border-t border-gray-50">
                        <td className="px-2 py-1.5 text-gray-400">{i + 1}</td>
                        {shown.map((h, ci) => (
                          <td key={h} title={String(r[h])} className={`px-2 py-1.5 text-gray-600 truncate ${ci >= 2 ? 'hidden sm:table-cell' : ''}`}>{String(r[h])}</td>
                        ))}
                        {hasMore && (
                          <td className={`px-2 py-1.5 text-gray-400 truncate ${extra.length ? '' : 'sm:hidden'}`} title={[mobileMore, more].filter(Boolean).join(' · ')}>
                            {mobileMore && <span className="sm:hidden">{mobileMore}{more ? ' · ' : ''}</span>}{more}
                          </td>
                        )}
                        {results && (
                          <td className="px-2 py-1.5 truncate">
                            {!res ? (importing ? <Spinner size={12} /> : <span className="text-gray-300">—</span>)
                              : res.ok ? <CheckCircle2 size={12} className="text-emerald-500" />
                              : <span className="flex items-center gap-1 text-red-500 min-w-0" title={res.error}><AlertCircle size={12} className="shrink-0" /><span className="truncate">{res.error?.slice(0, 40)}</span></span>}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
                );
              })()}
              {rows.length > 50 && <p className="text-[11px] text-gray-400 px-2 py-1.5">…and {rows.length - 50} more</p>}
            </div>

            {importing && (
              <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={rows.length} aria-valuenow={results?.length || 0}>
                <div className="h-full bg-primary-400 transition-[width] duration-300" style={{ width: `${Math.round(((results?.length || 0) / rows.length) * 100)}%` }} />
              </div>
            )}
            {results && (
              <p className="text-xs font-semibold text-gray-600 flex items-center gap-2">
                {importing && <Spinner size={12} />}
                {results.filter((r) => r.ok).length} succeeded, {results.filter((r) => !r.ok).length} failed
                {importing && ` — importing (${results.length}/${rows.length})…`}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button onClick={() => { onClose(); reset(); }} type="button" disabled={importing} className="btn-outline text-sm py-2 px-4 disabled:opacity-50 disabled:cursor-not-allowed">
                {results && !importing ? 'Done' : 'Cancel'}
              </button>
              {!results && (
                <LoadingButton onClick={runImport} loading={importing} loadingText="Importing…" type="button" className="btn-primary text-sm py-2 px-4 disabled:opacity-60">
                  {`Import ${rows.length} row${rows.length !== 1 ? 's' : ''}`}
                </LoadingButton>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
