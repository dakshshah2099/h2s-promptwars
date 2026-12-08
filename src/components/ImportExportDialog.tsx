import { useState, type RefObject } from 'react';
import { Database, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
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
  onImportDb?: (payload: {
    source: 'sqlite' | 'postgres';
    mode: 'replace' | 'upsert';
    file?: File;
    connectionUrl?: string;
    tables?: Record<string, string>;
  }) => Promise<{ ok: boolean; errors?: string[] }>;
}

export function ImportExportDialog({
  dialogRef,
  userRole,
  onImport,
  onImportDb,
}: ImportExportDialogProps) {
  const canImport = userRole === 'DIRECTOR';
  const [ingestTab, setIngestTab] = useState<'db' | 'legacy'>('db');
  const [dbSource, setDbSource] = useState<'sqlite' | 'postgres'>('sqlite');
  const [dbFile, setDbFile] = useState<File | null>(null);
  const [pgUrl, setPgUrl] = useState('');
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

  async function handleDbSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!onImportDb) return;
    setErrors([]);
    setBusy(true);
    try {
      const res = await onImportDb(
        dbSource === 'sqlite'
          ? { source: 'sqlite', mode, file: dbFile ?? undefined }
          : { source: 'postgres', mode, connectionUrl: pgUrl },
      );
      if (!res.ok) {
        setErrors(res.errors ?? ['Database ingestion failed']);
        return;
      }
      setDbFile(null);
      setPgUrl('');
      dialogRef.current?.close();
    } finally {
      setBusy(false);
    }
  }

  async function handleLegacySubmit(e: React.FormEvent) {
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
          <a
            href="/api/import/facility-schema.sql"
            download="medpulse-facility-schema.sql"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CBBC] bg-white px-3 py-1.5 font-semibold text-[#7B2CBF] hover:bg-[#F5EEFC]"
          >
            <Database className="h-3.5 w-3.5" aria-hidden="true" />
            Facility Schema (.sql)
          </a>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2 border-b border-[#E5DFD3] pb-2 text-xs">
        <div className="flex gap-1.5" role="tablist" aria-label="Ingestion method">
          <button
            type="button"
            role="tab"
            aria-selected={ingestTab === 'db'}
            onClick={() => {
              setIngestTab('db');
              setErrors([]);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold transition-colors ${
              ingestTab === 'db'
                ? 'border-[#7B2CBF]/30 bg-[#F5EEFC] text-[#7B2CBF]'
                : 'border-transparent text-[#57534E] hover:bg-[#F4F1EA]'
            }`}
          >
            <Database className="h-3.5 w-3.5" aria-hidden="true" />
            Relational DB
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={ingestTab === 'legacy'}
            onClick={() => {
              setIngestTab('legacy');
              setErrors([]);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold transition-colors ${
              ingestTab === 'legacy'
                ? 'border-[#7B2CBF]/30 bg-[#F5EEFC] text-[#7B2CBF]'
                : 'border-transparent text-[#57534E] hover:bg-[#F4F1EA]'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            CSV / JSON
          </button>
        </div>

        <select
          aria-label="Import mode"
          value={mode}
          onChange={(e) => setMode(e.target.value as 'replace' | 'upsert')}
          disabled={!canImport}
          className="rounded-lg border border-[#D4CBBC] bg-white px-2.5 py-1 text-xs"
        >
          <option value="replace">Replace Active Network</option>
          <option value="upsert">Upsert Batches</option>
        </select>
      </div>

      {ingestTab === 'db' ? (
        <form onSubmit={handleDbSubmit} className="mt-4 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold text-[#1C1917]">Ingest Relational Database (Director Only)</p>
            <select
              aria-label="Database engine"
              value={dbSource}
              onChange={(e) => setDbSource(e.target.value as 'sqlite' | 'postgres')}
              disabled={!canImport}
              className="rounded-lg border border-[#D4CBBC] bg-white px-2.5 py-1 text-xs"
            >
              <option value="sqlite">SQLite (.db / .sqlite)</option>
              <option value="postgres">PostgreSQL URL</option>
            </select>
          </div>

          {dbSource === 'sqlite' ? (
            <div className="space-y-2">
              <p className="text-[#57534E]">
                Upload a SQLite database containing <code className="font-mono-code">facilities</code>,{' '}
                <code className="font-mono-code">medicines</code>, <code className="font-mono-code">batches</code>, and
                optional <code className="font-mono-code">consumption_history</code> /{' '}
                <code className="font-mono-code">transport_routes</code> tables.
              </p>
              <input
                type="file"
                accept=".db,.sqlite,.sqlite3"
                disabled={!canImport}
                onChange={(e) => setDbFile(e.target.files?.[0] ?? null)}
                aria-label="Upload SQLite database"
                className="block w-full text-xs text-[#57534E] file:mr-3 file:rounded-lg file:border file:border-[#D4CBBC] file:bg-[#F4F1EA] file:px-3 file:py-1.5 file:text-xs file:font-medium"
              />
            </div>
          ) : (
            <div className="space-y-1.5">
              <label htmlFor="pg-conn-url" className="block font-medium text-[#57534E]">
                PostgreSQL Connection URL (read-only query)
              </label>
              <input
                id="pg-conn-url"
                type="url"
                required
                disabled={!canImport}
                value={pgUrl}
                onChange={(e) => setPgUrl(e.target.value)}
                placeholder="postgresql://readonly:pass@db.example.com:5432/medpulse?sslmode=require"
                className="w-full rounded-lg border border-[#D4CBBC] bg-white px-3 py-2 font-mono-code text-[11px] text-[#1C1917]"
              />
            </div>
          )}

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
              className="rounded-lg border border-[#D4CBBC] bg-white px-3 py-1.5 font-medium text-[#57534E] hover:bg-[#F4F1EA]"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={
                !canImport ||
                busy ||
                !onImportDb ||
                (dbSource === 'sqlite' ? !dbFile : !pgUrl.trim())
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#7B2CBF] px-3.5 py-1.5 font-semibold text-white hover:bg-[#6B21A8] disabled:opacity-45"
            >
              <Database className="h-3.5 w-3.5" aria-hidden="true" />
              Ingest Database
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleLegacySubmit} className="mt-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-[#1C1917]">Legacy CSV / JSON Import (Director Only)</p>
            <select
              aria-label="Import format"
              value={format}
              onChange={(e) => setFormat(e.target.value as 'csv' | 'json')}
              disabled={!canImport}
              className="rounded-lg border border-[#D4CBBC] bg-white px-2.5 py-1 text-xs"
            >
              <option value="csv">CSV</option>
              <option value="json">JSON</option>
            </select>
          </div>

          <input
            type="file"
            accept=".csv,.json,text/csv,application/json"
            disabled={!canImport}
            onChange={(e) => void handleFileSelect(e)}
            aria-label="Upload CSV or JSON file"
            className="block w-full text-xs text-[#57534E] file:mr-3 file:rounded-lg file:border file:border-[#D4CBBC] file:bg-[#F4F1EA] file:px-3 file:py-1.5 file:text-xs file:font-medium"
          />

          <label htmlFor="import-textarea" className="block font-medium text-[#57534E]">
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
            className="w-full rounded-lg border border-[#D4CBBC] p-2.5 font-mono-code text-[11px]"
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
              className="rounded-lg border border-[#D4CBBC] bg-white px-3 py-1.5 font-medium text-[#57534E] hover:bg-[#F4F1EA]"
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
      )}
    </dialog>
  );
}
