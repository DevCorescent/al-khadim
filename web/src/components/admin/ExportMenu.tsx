'use client';
import { useEffect, useRef, useState } from 'react';
import { Download, FileSpreadsheet, FileText, FileType } from 'lucide-react';
import toast from 'react-hot-toast';
import { runExport, ExportColumn, ExportFormat } from '@/lib/tableExport';
import { Spinner } from '@/components/ui/Loaders';

interface ExportMenuProps {
  columns: ExportColumn[];
  data: any[];
  filename: string;
  title?: string;
  /** Disable when there's nothing loaded yet, e.g. still fetching. */
  disabled?: boolean;
  /** Loads every row matching the current filters (all pages). Without it, only `data` (the loaded page) is exported. */
  fetchAll?: () => Promise<any[]>;
}

const OPTIONS: { format: ExportFormat; label: string; icon: any }[] = [
  { format: 'csv', label: 'CSV', icon: FileText },
  { format: 'xlsx', label: 'Excel (XLSX)', icon: FileSpreadsheet },
  { format: 'pdf', label: 'PDF', icon: FileType },
];

export default function ExportMenu({ columns, data, filename, title, disabled, fetchAll }: ExportMenuProps) {
  const [open, setOpen] = useState(false);
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  async function handle(format: ExportFormat) {
    if (exporting) return;
    if (!data.length) { setOpen(false); return toast.error('Nothing to export yet'); }
    setExporting(format);
    // Let the spinner paint before the (synchronous, sometimes heavy) file generation runs.
    await new Promise((r) => setTimeout(r, 30));
    try {
      const rows = fetchAll ? await fetchAll() : data;
      const ok = await runExport(format, columns, rows, filename, title);
      if (ok) toast.success(`Exported ${rows.length} row${rows.length !== 1 ? 's' : ''} as ${format.toUpperCase()}`);
    } catch {
      toast.error('Export failed — please try again');
    } finally {
      setExporting(null);
      setOpen(false);
    }
  }

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={disabled || !!exporting}
        title={exporting ? 'Exporting…' : 'Export'}
        aria-busy={!!exporting || undefined}
        className="p-2 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {exporting ? <Spinner size={14} label="Exporting" /> : <Download size={14} className="text-gray-600" />}
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 w-44 bg-white border border-gray-200 rounded-xl shadow-lg py-1.5 z-30">
          {OPTIONS.map(({ format, label, icon: Icon }) => (
            <button
              key={format}
              type="button"
              onClick={() => handle(format)}
              disabled={!!exporting}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors disabled:cursor-not-allowed disabled:opacity-60"
            >
              {exporting === format ? <Spinner size={13} /> : <Icon size={13} className="text-gray-400" />} {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
