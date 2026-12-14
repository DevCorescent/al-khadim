'use client';
import { useRef, useState } from 'react';
import { BarChart3, ChevronDown, Download, FileText, Printer, Table2 } from 'lucide-react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { useAuth } from '@/lib/auth';
import ExportMenu from '../ExportMenu';
import ChartView from './ChartView';
import { downloadCsv, printReport } from './reportExport';
import { ToolResultEvent } from './types';

interface ToolResultTableProps {
  result: ToolResultEvent;
  conversationTitle?: string | null;
}

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 60) || 'ai-report'
  );
}

export default function ToolResultTable({ result, conversationTitle }: ToolResultTableProps) {
  const { user } = useAuth();
  const { summary, table, chart } = result;
  const filename = slugify(conversationTitle || summary || 'ai-report');
  const hasRows = !!table && table.rows?.length > 0;
  const hasChart = !!chart && (chart.data?.length || hasRows);
  const [view, setView] = useState<'chart' | 'table'>(hasChart ? 'chart' : 'table');
  const [menu, setMenu] = useState(false);
  const chartRef = useRef<HTMLDivElement>(null);

  function handlePrint() {
    setMenu(false);
    const svg = chartRef.current?.querySelector('svg.recharts-surface');
    let chartSvg: string | null = null;
    if (svg) {
      const clone = svg.cloneNode(true) as SVGElement;
      const { width, height } = svg.getBoundingClientRect();
      clone.setAttribute('viewBox', `0 0 ${Math.round(width)} ${Math.round(height)}`);
      clone.setAttribute('width', String(Math.round(width * 1.4)));
      clone.setAttribute('height', String(Math.round(height * 1.4)));
      chartSvg = clone.outerHTML;
    }
    const ok = printReport({ title: conversationTitle || 'AI report', summary, table, chartSvg, author: user?.name });
    if (!ok) toast.error('Allow pop-ups to download the report');
  }

  return (
    <div className="max-w-[95%] rounded-2xl border border-gray-100 bg-white overflow-hidden shadow-[0_1px_2px_rgba(16,38,56,0.04),0_6px_18px_-10px_rgba(16,38,56,0.18)]">
      <div className="flex items-start justify-between gap-2 px-3.5 py-2.5 border-b border-gray-100 bg-gradient-to-r from-[#F7F5F0] to-white">
        <p className="text-xs text-gray-600 leading-snug">{summary}</p>
        {hasRows && (
          <div className="flex items-center gap-1 shrink-0">
            {hasChart && (
              <div className="flex rounded-lg border border-gray-200 bg-white p-0.5">
                <button
                  onClick={() => setView('chart')}
                  className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors ${view === 'chart' ? 'bg-primary-400 text-white' : 'text-gray-400 hover:text-primary-400'}`}
                  title="Chart" aria-label="Show chart"
                ><BarChart3 size={12} /></button>
                <button
                  onClick={() => setView('table')}
                  className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors ${view === 'table' ? 'bg-primary-400 text-white' : 'text-gray-400 hover:text-primary-400'}`}
                  title="Table" aria-label="Show table"
                ><Table2 size={12} /></button>
              </div>
            )}
            <div className="relative">
              <button
                onClick={() => setMenu((m) => !m)}
                className="h-7 px-2 rounded-lg border border-gray-200 bg-white text-[11px] font-semibold text-primary-400 hover:border-[#C3A16A] flex items-center gap-1"
                title="Download report"
              >
                <Download size={12} /> Report <ChevronDown size={11} />
              </button>
              {menu && (
                <div className="absolute right-0 top-8 z-20 w-44 rounded-xl border border-gray-100 bg-white shadow-lg py-1 text-xs">
                  <button onClick={() => { setMenu(false); downloadCsv(table!, filename); }} className="w-full flex items-center gap-2 px-3 py-2 hover:bg-[#F7F5F0] text-gray-700">
                    <FileText size={13} className="text-[#C3A16A]" /> CSV (spreadsheet)
                  </button>
                  <button onClick={handlePrint} className="w-full flex items-center gap-2 px-3 py-2 hover:bg-[#F7F5F0] text-gray-700">
                    <Printer size={13} className="text-[#C3A16A]" /> Print / save as PDF
                  </button>
                </div>
              )}
            </div>
            <ExportMenu columns={table!.columns} data={table!.rows} filename={filename} title={summary} />
          </div>
        )}
      </div>

      {hasChart && (
        <div ref={chartRef} className={view === 'chart' ? 'px-2 pt-3 pb-1' : 'hidden'}>
          <ChartView chart={chart!} rows={table?.rows} />
        </div>
      )}

      {hasRows && view === 'table' && (
        <div className="overflow-x-auto max-h-64">
          <table className="min-w-full text-xs">
            <thead className="bg-gray-50 sticky top-0">
              <tr>
                {table!.columns.map((col) => (
                  <th key={col.key} className="text-left font-semibold text-gray-500 px-3 py-2 whitespace-nowrap">
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {table!.rows.map((row, i) => (
                <tr key={i} className="hover:bg-[#F7F5F0]/60">
                  {table!.columns.map((col) => (
                    <td key={col.key} className="px-3 py-2 text-gray-700 whitespace-nowrap">
                      {typeof row[col.key] === 'string' && /^\/admin(\/|$)/.test(row[col.key]) ? (
                        <Link href={row[col.key]} className="font-semibold text-primary-400 hover:text-[#A88450] underline-offset-2 hover:underline">Open</Link>
                      ) : formatCell(row[col.key])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function formatCell(value: any): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'number') return value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (typeof value === 'object') return value.name || value.label || value.title || JSON.stringify(value);
  return String(value);
}
