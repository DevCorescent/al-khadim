'use client';
import { useState } from 'react';
import { Search, ChevronLeft, ChevronRight, Plus, Upload, Download } from 'lucide-react';
import { clsx } from 'clsx';
import ExportMenu from './ExportMenu';
import ImportCSVModal, { ImportField } from './ImportCSVModal';
import { Skeleton, Spinner } from '@/components/ui/Loaders';

type Breakpoint = 'sm' | 'md' | 'lg' | 'xl' | '2xl';

interface Column {
  key: string;
  label: string;
  render?: (value: any, row: any) => React.ReactNode;
  className?: string;
  /** Plain-value accessor used for export when render() returns JSX (badges, etc). Defaults to row[key]. */
  exportValue?: (row: any) => string | number | boolean | null | undefined;
  /**
   * Hide this column below a viewport breakpoint (desktop table only). While hidden, its value is
   * folded into the primary cell as a muted "Label: value" line, so nothing is lost (see `fold`).
   */
  hideBelow?: Breakpoint | (string & {}); // string accepted so untyped column arrays still type-check
  /** Fold the value into the primary cell while the column is hidden. Default true. */
  fold?: boolean;
  /** The cell that receives folded values and is the title of the mobile card. Defaults to the first column. */
  primary?: boolean;
  /** Single-line ellipsis with a hover tooltip (plain string values get a `title`). */
  truncate?: boolean;
  /** Keep on one line — for short values only (amounts, dates, status pills). */
  nowrap?: boolean;
  align?: 'left' | 'right' | 'center' | (string & {});
  /** Width utility for the header cell, e.g. 'w-28'. */
  width?: string;
  /** Leave this column out of the mobile card layout. */
  hideOnMobile?: boolean;
}

const HIDE_BELOW: Record<Breakpoint, string> = {
  sm: 'hidden sm:table-cell', md: 'hidden md:table-cell', lg: 'hidden lg:table-cell', xl: 'hidden xl:table-cell', '2xl': 'hidden 2xl:table-cell',
};
const SHOW_BELOW: Record<Breakpoint, string> = {
  sm: 'sm:hidden', md: 'md:hidden', lg: 'lg:hidden', xl: 'xl:hidden', '2xl': '2xl:hidden',
};
const ALIGN = { left: 'text-left', right: 'text-right', center: 'text-center' } as const;

interface ImportConfig {
  endpoint: string;
  fields: ImportField[];
  transformRow?: (row: Record<string, any>) => Record<string, any>;
}

interface DataTableProps {
  title: string;
  columns: Column[];
  data: any[];
  total?: number;
  page?: number;
  limit?: number;
  /** First load: renders skeleton rows shaped like the columns (never the empty state). */
  isLoading?: boolean;
  /** Alias of `isLoading`. */
  loading?: boolean;
  /** Background refetch (search / filter / page change with data already shown): dims the rows and shows a small spinner. */
  isFetching?: boolean;
  onSearch?: (q: string) => void;
  onPageChange?: (page: number) => void;
  onAdd?: () => void;
  /** Override the built-in export dropdown entirely with a custom handler. Usually leave unset — export works automatically off columns+data. */
  onExport?: () => void;
  /** Filename (without extension/date) for the built-in CSV/XLSX/PDF export. Defaults to a slug of the title. */
  exportFilename?: string;
  /** Enables the "Import" button (CSV/XLSX upload -> bulk POST) when provided. */
  importConfig?: ImportConfig;
  onImportDone?: () => void;
  addLabel?: string;
  actions?: (row: any) => React.ReactNode;
  extraActions?: React.ReactNode;
  /** Below `md`, render rows as stacked cards instead of a table. Default true. */
  mobileCards?: boolean;
}

export default function DataTable({
  title, columns, data, total = 0, page = 1, limit = 20,
  isLoading: isLoadingProp, loading, isFetching, onSearch, onPageChange, onAdd, onExport, exportFilename, importConfig, onImportDone,
  addLabel = 'Add New', actions, extraActions, mobileCards = true,
}: DataTableProps) {
  const primaryIdx = Math.max(0, columns.findIndex(c => c.primary));
  const primaryCol = columns[primaryIdx];
  const folded = columns.filter((c, i) => i !== primaryIdx && c.hideBelow && c.fold !== false && c.hideBelow !== 'sm' && c.hideBelow !== 'md');
  const cardCols = columns.filter((c, i) => i !== primaryIdx && !c.hideOnMobile);
  const valueOf = (col: Column, row: any) => (col.render ? col.render(row[col.key], row) : row[col.key]);
  const cellContent = (col: Column, row: any) => {
    const v = valueOf(col, row);
    if (!col.truncate) return v;
    const raw = row[col.key];
    return <div className="truncate" title={typeof raw === 'string' || typeof raw === 'number' ? String(raw) : undefined}>{v}</div>;
  };
  const cellCls = (col: Column, i: number) => clsx(
    'px-3 first:pl-5 last:pr-5',
    ALIGN[(col.align || 'left') as keyof typeof ALIGN],
    col.hideBelow && HIDE_BELOW[col.hideBelow as Breakpoint],
    i === primaryIdx ? 'w-full [overflow-wrap:anywhere]' : col.truncate ? 'max-w-[16rem]' : 'break-words',
    col.nowrap && 'whitespace-nowrap tabular-nums',
    col.className,
  );
  const isEmpty = (v: any) => v === null || v === undefined || v === '' || v === false;
  const isLoading = !!(isLoadingProp || loading);
  const refreshing = !isLoading && !!isFetching;
  const [search, setSearch] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const totalPages = Math.ceil(total / limit);
  const cleanTitle = title.replace(/\s*\(\d+\)\s*$/, '');

  const handleSearch = (q: string) => {
    setSearch(q);
    onSearch?.(q);
    // A new search starts from the first page; otherwise page 3 of the old results can show "No records".
    if (page !== 1) onPageChange?.(1);
  };

  return (
    <div data-tour="datatable" className="bg-white rounded-xl border border-gray-100 overflow-hidden">
      {/* Header */}
      <div className="px-4 sm:px-5 py-4 border-b border-gray-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <h3 className="font-semibold text-gray-900 flex items-center gap-2 shrink-0 whitespace-nowrap">
          {title}
          {refreshing && <Spinner size={13} label="Updating" />}
        </h3>
        <div className="flex flex-wrap items-center sm:justify-end gap-2 w-full sm:w-auto min-w-0">
          {onSearch && (
            <div className="relative flex-1 sm:flex-none">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                value={search}
                onChange={(e) => handleSearch(e.target.value)}
                data-tour="datatable-search"
                aria-label={`Search ${cleanTitle}`}
                placeholder="Search..."
                className="pl-8 pr-3 py-2 border border-gray-200 rounded-lg text-sm w-full sm:w-52 focus:outline-none focus:ring-2 focus:ring-primary-400"
              />
            </div>
          )}
          {onExport ? (
            <button onClick={onExport} title="Export" className="p-2 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors">
              <Download size={14} className="text-gray-600" />
            </button>
          ) : (
            <ExportMenu columns={columns} data={data} filename={exportFilename || cleanTitle} title={cleanTitle} disabled={isLoading} />
          )}
          {importConfig && (
            <button data-tour="datatable-import" onClick={() => setImportOpen(true)} title="Import" className="p-2 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors">
              <Upload size={14} className="text-gray-600" />
            </button>
          )}
          {extraActions}
          {onAdd && (
            <button data-tour="datatable-add" onClick={onAdd} className="btn-primary text-sm py-2 px-4">
              <Plus size={14} /> {addLabel}
            </button>
          )}
        </div>
      </div>

      {/* Table (md+) and stacked cards (< md). Columns fit the container — no horizontal scroll. */}
      <div data-tour="datatable-table" aria-busy={isLoading || refreshing || undefined}
        className={clsx('transition-opacity duration-200', refreshing && 'opacity-60 pointer-events-none')}>
        <table className={clsx('w-full text-sm', mobileCards && 'hidden md:table')}>
          <thead className="bg-gray-50">
            <tr>
              {columns.map((col, ci) => (
                <th key={col.key} className={clsx(cellCls(col, ci), 'py-3 text-xs font-medium text-gray-500 whitespace-nowrap', col.width)}>
                  {col.label}
                </th>
              ))}
              {actions && <th className="w-px pl-3 pr-5 py-3 text-right text-xs font-medium text-gray-500 whitespace-nowrap">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              Array.from({ length: 6 }).map((_, i) => (
                <tr key={i} className="border-t border-gray-50">
                  {columns.map((col, c) => (
                    <td key={col.key} className={clsx(cellCls(col, c), 'py-3.5')}>
                      <Skeleton className="h-3.5" style={{ width: `${c === 0 ? 60 + ((i * 13) % 30) : 45 + ((i + c) * 17) % 40}%`, minWidth: 40 }} />
                    </td>
                  ))}
                  {actions && <td className="pl-3 pr-5 py-3.5"><Skeleton className="h-6 w-16 rounded-lg ml-auto" /></td>}
                </tr>
              ))
            ) : data.length === 0 ? (
              <tr>
                <td colSpan={columns.length + (actions ? 1 : 0)} className="px-6 py-12 text-center text-gray-400">
                  No records found
                </td>
              </tr>
            ) : (
              data.map((row, i) => (
                <tr key={row.id || i} className="border-t border-gray-50 hover:bg-gray-50 transition-colors">
                  {columns.map((col, ci) => (
                    <td key={col.key} className={clsx(cellCls(col, ci), 'py-3 text-gray-700 align-middle')}>
                      {ci !== primaryIdx ? cellContent(col, row) : (
                        // Primary cell: content has zero intrinsic width (w-0 min-w-full) so long names never widen
                        // the table; the h-0 spacer guarantees it a readable minimum. It absorbs the leftover width.
                        <>
                          <div className="w-0 min-w-full">
                            {cellContent(col, row)}
                            {folded.length > 0 && (
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-gray-500 empty:hidden [&:not(:empty)]:mt-1">
                                {folded.map((f) => {
                                  const v = valueOf(f, row);
                                  if (isEmpty(v) || v === '—') return null;
                                  return (
                                    <span key={f.key} className={clsx(SHOW_BELOW[f.hideBelow as Breakpoint], 'inline-flex items-center gap-1 min-w-0 max-w-full')}>
                                      <span className="shrink-0 text-gray-400">{f.label}:</span>
                                      <span className="min-w-0 truncate">{v}</span>
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                          <div aria-hidden className="w-36 h-0" />
                        </>
                      )}
                    </td>
                  ))}
                  {actions && <td className="w-px pl-3 pr-5 py-3 whitespace-nowrap text-right"><div className="inline-flex items-center justify-end gap-1">{actions(row)}</div></td>}
                </tr>
              ))
            )}
          </tbody>
        </table>

        {mobileCards && (
          <ul className="md:hidden divide-y divide-gray-100">
            {isLoading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <li key={i} className="px-4 py-3.5 space-y-2">
                  <Skeleton className="h-4" style={{ width: `${55 + ((i * 13) % 30)}%` }} />
                  <div className="grid grid-cols-2 gap-2">
                    <Skeleton className="h-3" /><Skeleton className="h-3" />
                  </div>
                </li>
              ))
            ) : data.length === 0 ? (
              <li className="px-4 py-10 text-center text-sm text-gray-400">No records found</li>
            ) : (
              data.map((row, i) => (
                <li key={row.id || i} className="px-4 py-3.5 text-sm">
                  <div className="min-w-0 text-gray-800 [overflow-wrap:anywhere]">{primaryCol ? valueOf(primaryCol, row) : null}</div>
                  {cardCols.length > 0 && (
                    <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                      {cardCols.map((col) => {
                        const v = valueOf(col, row);
                        if (isEmpty(v)) return null;
                        return (
                          <div key={col.key} className="min-w-0">
                            {col.label && <dt className="text-[11px] uppercase tracking-wide text-gray-400">{col.label}</dt>}
                            <dd className="mt-0.5 text-gray-700 [overflow-wrap:anywhere]">{v}</dd>
                          </div>
                        );
                      })}
                    </dl>
                  )}
                  {actions && <div className="mt-3 flex flex-wrap items-center justify-end gap-1.5">{actions(row)}</div>}
                </li>
              ))
            )}
          </ul>
        )}
      </div>

      {/* Pagination */}
      {total > limit && (
        <div className="px-4 sm:px-5 py-3.5 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 text-sm text-gray-500">
          <span>Showing {Math.min((page - 1) * limit + 1, total)}–{Math.min(page * limit, total)} of {total}</span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => onPageChange?.(page - 1)}
              disabled={page <= 1}
              aria-label="Previous page"
              className="p-1.5 rounded border border-gray-200 disabled:opacity-40 hover:bg-gray-50"
            >
              <ChevronLeft size={14} />
            </button>
            <span className="text-xs">Page {page} of {totalPages}</span>
            <button
              onClick={() => onPageChange?.(page + 1)}
              disabled={page >= totalPages}
              aria-label="Next page"
              className="p-1.5 rounded border border-gray-200 disabled:opacity-40 hover:bg-gray-50"
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}

      {importConfig && (
        <ImportCSVModal
          isOpen={importOpen}
          onClose={() => setImportOpen(false)}
          title={cleanTitle}
          endpoint={importConfig.endpoint}
          fields={importConfig.fields}
          transformRow={importConfig.transformRow}
          onDone={onImportDone}
        />
      )}
    </div>
  );
}
