/**
 * "Download report" helpers for assistant tool results: a CSV download and a
 * branded, printable HTML report (summary + chart snapshot + table) opened in a
 * new window and sent to the browser's print dialog (→ Save as PDF).
 */
import type { ToolTable } from './types';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as any)[c]);
const cellText = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

export function downloadCsv(table: ToolTable, filename: string) {
  const q = (v: unknown) => { const s = cellText(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = [table.columns.map((c) => q(c.label)).join(','), ...table.rows.map((r) => table.columns.map((c) => q(r[c.key])).join(','))].join('\r\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Opens a print-ready report. `chartSvg` is the rendered chart's <svg> markup, if any. */
export function printReport(opts: { title: string; summary: string; table?: ToolTable; chartSvg?: string | null; author?: string | null }) {
  const w = window.open('', '_blank', 'width=960,height=1100');
  if (!w) return false;
  const { title, summary, table, chartSvg, author } = opts;
  const generated = new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const tableHtml = table && table.rows.length
    ? `<table><thead><tr>${table.columns.map((c) => `<th>${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${table.rows
      .map((r) => `<tr>${table.columns.map((c) => `<td>${esc(cellText(r[c.key]) || '—')}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    : '';
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  @page { size: A4; margin: 16mm 14mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Plus Jakarta Sans', -apple-system, Segoe UI, Roboto, sans-serif; color: #102638; margin: 0; background: #fff; }
  header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 3px solid #C3A16A; padding-bottom: 12px; margin-bottom: 18px; }
  .brand { font-size: 11px; letter-spacing: .18em; text-transform: uppercase; color: #C3A16A; font-weight: 700; }
  h1 { font-size: 20px; margin: 4px 0 0; }
  .meta { font-size: 11px; color: #6B7280; text-align: right; }
  .summary { background: #F7F5F0; border-left: 3px solid #C3A16A; padding: 12px 14px; font-size: 12.5px; line-height: 1.55; border-radius: 6px; margin-bottom: 18px; }
  .chart { margin: 0 0 18px; text-align: center; }
  .chart svg { max-width: 100%; height: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th { background: #102638; color: #fff; text-align: left; padding: 7px 8px; font-weight: 600; }
  td { padding: 6px 8px; border-bottom: 1px solid #E5E7EB; }
  tr:nth-child(even) td { background: #FAFAF8; }
  footer { margin-top: 20px; font-size: 10px; color: #9CA3AF; text-align: center; }
  @media print { .noprint { display: none; } th { -webkit-print-color-adjust: exact; print-color-adjust: exact; } .summary { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
</style></head><body>
<header><div><div class="brand">Al Khadim · AI report</div><h1>${esc(title)}</h1></div>
<div class="meta">Generated ${esc(generated)}${author ? `<br>by ${esc(author)}` : ''}</div></header>
<div class="summary">${esc(summary)}</div>
${chartSvg ? `<div class="chart">${chartSvg}</div>` : ''}
${tableHtml}
<footer>Generated from live data by the Al Khadim AI assistant. Figures reflect the data visible to the requesting user at the time of generation.</footer>
<script>window.onload = function () { setTimeout(function () { window.focus(); window.print(); }, 250); };</script>
</body></html>`);
  w.document.close();
  return true;
}
