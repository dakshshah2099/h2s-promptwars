import type { AuditLogEntry } from '../engine/types.js';
import { Pagination, usePagination } from './Pagination.js';

interface AuditTabProps {
  auditLog: AuditLogEntry[];
}

export function AuditTab({ auditLog }: AuditTabProps) {
  const pagination = usePagination(auditLog, 10);

  return (
    <section className="rounded-xl border border-[#D4CBBC] bg-white p-5">
      <h2 className="font-display text-lg font-bold tracking-tight text-[#1C1917]">
        Operational Audit Trail ({auditLog.length} events)
      </h2>

      {auditLog.length === 0 ? (
        <p className="mt-3 text-xs text-[#57534E]">
          No operational decisions recorded yet. Approve, modify, or reject a proposal to log an entry.
        </p>
      ) : (
        <>
          <div
            tabIndex={0}
          role="region"
          aria-label="Chronological audit trail"
          className="table-wrapper mt-4 rounded-lg border border-[#E5DFD3]"
        >
          <table className="data-table text-left text-xs">
            <thead className="bg-[#F4F1EA] text-[#1C1917]">
              <tr>
                <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold">Sim Day</th>
                <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold">Operator</th>
                <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold">Action</th>
                <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5DFD3] bg-white">
              {pagination.pageItems.map((entry) => (
                <tr key={entry.id} className="hover:bg-[#FBFBF9]">
                  <td className="px-3.5 py-2.5 tabular-nums font-semibold text-[#1C1917]">
                    Day {entry.simDay}
                  </td>
                  <td className="px-3.5 py-2.5 text-[#1C1917]">
                    {entry.actorName}{' '}
                    <span className="ml-1 rounded border border-[#D4CBBC] bg-[#F4F1EA] px-1.5 py-0.5 font-mono-code text-[10px] font-semibold text-[#7B2CBF]">
                      {entry.actorRole}
                    </span>
                  </td>
                  <td className="px-3.5 py-2.5 font-mono-code font-semibold text-[#57534E]">
                    {entry.action}
                  </td>
                  <td className="px-3.5 py-2.5 text-[#57534E]">{entry.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          <Pagination
            label="Audit log pagination"
            page={pagination.page}
            pageSize={pagination.pageSize}
            totalItems={pagination.totalItems}
            totalPages={pagination.totalPages}
            startIndex={pagination.startIndex}
            endIndex={pagination.endIndex}
            onPageChange={pagination.setPage}
            onPageSizeChange={pagination.setPageSize}
          />
        </>
      )}
    </section>
  );
}
