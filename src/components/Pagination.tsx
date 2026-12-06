import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';

export interface PaginationState<T> {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
  pageItems: T[];
  setPage: (next: number) => void;
  setPageSize: (nextSize: number) => void;
}

export function usePagination<T>(items: T[], defaultPageSize = 10): PaginationState<T> {
  const [page, setPageRaw] = useState(1);
  const [pageSize, setPageSizeRaw] = useState(defaultPageSize);

  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIndex = totalItems === 0 ? 0 : (safePage - 1) * pageSize;
  const endIndex = Math.min(totalItems, startIndex + pageSize);

  const pageItems = useMemo(
    () => items.slice(startIndex, endIndex),
    [items, startIndex, endIndex],
  );

  function setPage(next: number) {
    setPageRaw(Math.min(Math.max(1, next), totalPages));
  }

  function setPageSize(nextSize: number) {
    setPageSizeRaw(nextSize);
    setPageRaw(1);
  }

  return {
    page: safePage,
    pageSize,
    totalItems,
    totalPages,
    startIndex,
    endIndex,
    pageItems,
    setPage,
    setPageSize,
  };
}

function buildPageNumbers(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);

  if (left > 2) pages.push('ellipsis');
  for (let p = left; p <= right; p += 1) {
    pages.push(p);
  }
  if (right < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

interface PaginationProps {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  pageSizeOptions?: number[];
  label?: string;
}

export function Pagination({
  page,
  pageSize,
  totalItems,
  totalPages,
  startIndex,
  endIndex,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 25, 50, 100],
  label = 'Table pagination',
}: PaginationProps) {
  if (totalItems === 0) return null;

  const pageNumbers = buildPageNumbers(page, totalPages);

  return (
    <nav
      aria-label={label}
      className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#E5DFD3] pt-3 text-xs text-[#57534E]"
    >
      <div className="flex items-center gap-3">
        <span className="tabular-nums">
          Showing <strong className="text-[#1C1917]">{startIndex + 1}</strong>–
          <strong className="text-[#1C1917]">{endIndex}</strong> of{' '}
          <strong className="text-[#1C1917]">{totalItems}</strong>
        </span>
        <label className="inline-flex items-center gap-1.5">
          <span>Rows:</span>
          <select
            aria-label={`${label} rows per page`}
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="rounded-md border border-[#D4CBBC] bg-[#FBFBF9] px-2 py-1 font-mono-code text-xs text-[#1C1917]"
          >
            {pageSizeOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label="First page"
          disabled={page <= 1}
          onClick={() => onPageChange(1)}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#D4CBBC] bg-white text-[#1C1917] hover:border-[#7B2CBF] disabled:opacity-40"
        >
          <ChevronsLeft className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Previous page"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#D4CBBC] bg-white text-[#1C1917] hover:border-[#7B2CBF] disabled:opacity-40"
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
        </button>

        {pageNumbers.map((item, idx) =>
          item === 'ellipsis' ? (
            <span key={`e-${idx}`} className="px-1.5 font-mono-code text-[#57534E]">
              …
            </span>
          ) : (
            <button
              key={item}
              type="button"
              aria-label={`Page ${item}`}
              aria-current={item === page ? 'page' : undefined}
              onClick={() => onPageChange(item)}
              className={`inline-flex h-7 min-w-7 items-center justify-center rounded-md border px-2 font-mono-code text-xs font-semibold tabular-nums transition-colors ${
                item === page
                  ? 'border-[#7B2CBF] bg-[#F5EEFC] text-[#7B2CBF]'
                  : 'border-[#D4CBBC] bg-white text-[#1C1917] hover:border-[#7B2CBF]'
              }`}
            >
              {item}
            </button>
          ),
        )}

        <button
          type="button"
          aria-label="Next page"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#D4CBBC] bg-white text-[#1C1917] hover:border-[#7B2CBF] disabled:opacity-40"
        >
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Last page"
          disabled={page >= totalPages}
          onClick={() => onPageChange(totalPages)}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#D4CBBC] bg-white text-[#1C1917] hover:border-[#7B2CBF] disabled:opacity-40"
        >
          <ChevronsRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
