import { useState, type RefObject } from 'react';
import { Download, Upload, X } from 'lucide-react';
import { SAMPLE_CSV_TEMPLATE } from '../engine/importExport.js';
import type { OperatorRole } from '../engine/types.js';

interface ImportExportDialogProps {
  dialogRef: RefObject<HTMLDialogElement | null>;
  userRole: OperatorRole;
  onImport: (payload: {
    format: 'csv' | 'json';
    mode: 'replace' | 'upsert';
    content: string;
  }) => Promise<{ ok: boolean; errors?: string[] }>;
}

export function ImportExportDialog({ dialogRef, userRole, onImport }: ImportExportDialogProps) {
  const canImport = userRole === 'DIRECTOR';
  const [format, setFormat] = useState<'csv' | 'json'>('csv');
  const [mode, setMode] = useState<'replace' | 'upsert'>('replace');
  const [content, setContent] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  function downloadTemplate() {
    const blob = new Blob([SAMPLE_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'medpulse-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setContent(await file.text());
    if (file.name.endsWith('.json')) setFormat('json');
    else setFormat('csv');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrors([]);
    setBusy(true);
    try {
      const res = await onImport({ format, mode, content });
      if (!res.ok) {
        setErrors(res.errors ?? ['Import failed']);
        return;
      }
      setContent('');
      dialogRef.current?.close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="import-export-title"
      className="m-auto w-full max-w-xl rounded-2xl border border-[#D4CBBC] bg-white p-6 text-[#1C1917]"
    >
      <div className="flex items-start justify-between gap-4">
        <h1 id="import-export-title" className="text-base font-bold">
          Import &amp; Export Network Data
        </h1>
        <form method="dialog">
          <button
            type="submit"
            aria-label="Close import export dialog"
            className="rounded-lg border border-[#D4CBBC] p-1.5 text-[#57534E] hover:bg-[#F4F1EA]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </form>
      </div>

      <div className="mt-4 rounded-xl border border-[#E5DFD3] bg-[#F4F1EA] p-4 text-xs">
        <p className="font-semibold text-[#1C1917]">Export Current Snapshot</p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          <a
            href="/api/export?format=csv"
            download="medpulse-inventory.csv"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CBBC] bg-white px-3 py-1.5 font-semibold text-[#1C1917] hover:border-[#7B2CBF] hover:text-[#7B2CBF]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export CSV
          </a>
          <a
            href="/api/export?format=json"
            download="medpulse-report.json"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CBBC] bg-white px-3 py-1.5 font-semibold text-[#1C1917] hover:border-[#7B2CBF] hover:text-[#7B2CBF]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export Full JSON Report
          </a>
          <button
            type="button"
            onClick={downloadTemplate}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CBBC] bg-white px-3 py-1.5 font-semibold text-[#7B2CBF] hover:bg-[#F5EEFC]"
          >
            Sample CSV Template
          </button>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="mt-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold text-slate-900">Import Dataset (Director Only)</p>
          <div className="flex gap-2">
            <select
              aria-label="Import format"
              value={format}
              onChange={(e) => setFormat(e.target.value as 'csv' | 'json')}
              disabled={!canImport}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
            >
              <option value="csv">CSV</option>
              <option value="json">JSON</option>
            </select>
            <select
              aria-label="Import mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as 'replace' | 'upsert')}
              disabled={!canImport}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
            >
              <option value="replace">Replace Active Network</option>
              <option value="upsert">Upsert Batches</option>
            </select>
          </div>
        </div>

        <input
          type="file"
          accept=".csv,.json,text/csv,application/json"
          disabled={!canImport}
          onChange={(e) => void handleFileSelect(e)}
          aria-label="Upload CSV or JSON file"
          className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border file:border-slate-300 file:bg-slate-50 file:px-3 file:py-1.5 file:text-xs file:font-medium"
        />

        <label htmlFor="import-textarea" className="block font-medium text-slate-700">
          Or paste CSV / JSON content
        </label>
        <textarea
          id="import-textarea"
          rows={5}
          required
          disabled={!canImport}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Paste CSV rows or JSON network snapshot..."
          className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-[11px]"
        />

        {errors.length > 0 && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-800">
            <ul className="list-disc pl-4">
              {errors.map((err, idx) => (
                <li key={idx}>{err}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
          >
            Close
          </button>
          <button
            type="submit"
            disabled={!canImport || busy || !content.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#7B2CBF] px-3.5 py-1.5 font-semibold text-white hover:bg-[#6B21A8] disabled:opacity-45"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            Import Data
          </button>
        </div>
      </form>
    </dialog>
  );
}
