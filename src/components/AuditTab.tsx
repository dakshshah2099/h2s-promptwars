import type { AuditLogEntry } from '../engine/types.js';

interface AuditTabProps {
  auditLog: AuditLogEntry[];
}

export function AuditTab({ auditLog }: AuditTabProps) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="text-sm font-semibold text-slate-900">
        Operational Audit Trail ({auditLog.length} events)
      </h2>

      {auditLog.length === 0 ? (
        <p className="mt-3 text-xs text-slate-600">
          No operational decisions recorded yet. Approve, modify, or reject a proposal to log an entry.
        </p>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-label="Chronological audit trail"
          className="table-wrapper mt-4 rounded-lg border border-slate-200"
        >
          <table className="data-table text-left text-xs">
            <thead className="bg-slate-50 text-slate-700">
              <tr>
                <th className="border-b border-slate-200 px-3.5 py-2.5 font-semibold">Sim Day</th>
                <th className="border-b border-slate-200 px-3.5 py-2.5 font-semibold">Operator</th>
                <th className="border-b border-slate-200 px-3.5 py-2.5 font-semibold">Action</th>
                <th className="border-b border-slate-200 px-3.5 py-2.5 font-semibold">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {auditLog.map((entry) => (
                <tr key={entry.id}>
                  <td className="px-3.5 py-2.5 tabular-nums font-medium text-slate-900">
                    Day {entry.simDay}
                  </td>
                  <td className="px-3.5 py-2.5 text-slate-800">
                    {entry.actorName}{' '}
                    <span className="ml-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold">
                      {entry.actorRole}
                    </span>
                  </td>
                  <td className="px-3.5 py-2.5 font-semibold text-slate-700">{entry.action}</td>
                  <td className="px-3.5 py-2.5 text-slate-700">{entry.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
