import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';

export interface ComboboxOption {
  value: string;
  label: string;
  meta?: string;
}

interface ComboboxProps {
  label: string;
  ariaLabel: string;
  value: string;
  options: ComboboxOption[];
  placeholder?: string;
  onChange: (value: string) => void;
}

export function Combobox({
  label,
  ariaLabel,
  value,
  options,
  placeholder = 'Search…',
  onChange,
}: ComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();

  const selected = options.find((o) => o.value === value) ?? options[0];
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = normalizedQuery
    ? options.filter(
        (o) =>
          o.label.toLowerCase().includes(normalizedQuery) ||
          (o.meta?.toLowerCase().includes(normalizedQuery) ?? false),
      )
    : options;

  useEffect(() => {
    if (!open) return;
    searchInputRef.current?.focus();

    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  function selectOption(opt: ComboboxOption) {
    onChange(opt.value);
    setOpen(false);
    setQuery('');
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
        setHighlightIdx(0);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      setQuery('');
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((i) => Math.min(filtered.length - 1, i + 1));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((i) => Math.max(0, i - 1));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const target = filtered[highlightIdx];
      if (target) selectOption(target);
    }
  }

  return (
    <div ref={containerRef} className="relative flex items-center gap-1.5 text-xs font-medium">
      <span className="text-[#57534E]">{label}</span>
      <button
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listboxId}
        onClick={() => {
          setOpen((v) => !v);
          setHighlightIdx(0);
        }}
        onKeyDown={handleKeyDown}
        className="inline-flex min-w-[165px] max-w-[240px] items-center justify-between gap-2 rounded-lg border border-[#D4CBBC] bg-[#FBFBF9] px-2.5 py-1.5 text-left text-xs font-medium text-[#1C1917] transition-colors hover:border-[#7B2CBF]"
      >
        <span className="truncate">{selected?.label ?? 'Select…'}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#8C5A2B] transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          className="absolute right-0 top-full z-40 mt-1.5 w-64 rounded-xl border border-[#D4CBBC] bg-white p-1.5 shadow-lg"
          onKeyDown={handleKeyDown}
        >
          <div className="relative mb-1.5">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8C5A2B]"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setHighlightIdx(0);
              }}
              placeholder={placeholder}
              aria-label={`Search ${label}`}
              className="w-full rounded-lg border border-[#E5DFD3] bg-[#FBFBF9] py-1.5 pl-8 pr-2.5 text-xs text-[#1C1917] placeholder:text-stone-400 focus:border-[#7B2CBF] focus:outline-none"
            />
          </div>

          <ul
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            className="max-h-56 space-y-0.5 overflow-y-auto"
          >
            {filtered.length === 0 ? (
              <li className="px-2.5 py-2 text-center text-xs text-[#57534E]">No matches</li>
            ) : (
              filtered.map((opt, idx) => {
                const isSelected = opt.value === selected?.value;
                const isHighlighted = idx === highlightIdx;
                return (
                  <li
                    key={opt.value}
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlightIdx(idx)}
                    onClick={() => selectOption(opt)}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                      isHighlighted
                        ? 'bg-[#F5EEFC] text-[#7B2CBF]'
                        : isSelected
                          ? 'bg-[#F4F1EA] font-semibold text-[#1C1917]'
                          : 'text-[#1C1917] hover:bg-[#F4F1EA]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">{opt.label}</div>
                      {opt.meta && (
                        <div className="truncate font-mono-code text-[10px] text-[#8C5A2B]">
                          {opt.meta}
                        </div>
                      )}
                    </div>
                    {isSelected && (
                      <Check className="h-3.5 w-3.5 shrink-0 text-[#7B2CBF]" aria-hidden="true" />
                    )}
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
