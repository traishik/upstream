import { useEffect, useId, useMemo, useRef, useState } from 'react';

/**
 * A dropdown of checkboxes: pick any number of values. Looks like the board's other fields when closed.
 * `searchable` adds a filter box; `allowCustom` lets a typed term be added as its own value (used for
 * location, where a city may not be among the suggestions).
 */
interface Props {
  label: string;
  all: string;
  value: string[];
  onChange: (v: string[]) => void;
  options: [string, string][];
  cls: string;
  searchable?: boolean;
  allowCustom?: boolean;
  placeholder?: string;
}

export default function MultiSelect({ label, all, value, onChange, options, cls, searchable, allowCustom, placeholder }: Props) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    search.current?.focus();
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  const labelOf = useMemo(() => new Map(options), [options]);
  const term = q.trim().toLowerCase();
  // Selected values first so they are easy to untick, then matches for the search box.
  const shown = useMemo(() => {
    const extra = value.filter((v) => !labelOf.has(v)).map((v) => [v, v] as [string, string]);
    const list = [...extra, ...options].filter(([, l]) => !term || l.toLowerCase().includes(term));
    return [...list.filter(([v]) => value.includes(v)), ...list.filter(([v]) => !value.includes(v)).slice(0, 80)];
  }, [options, value, term, labelOf]);

  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  const custom = q.trim().replace(/,/g, ' ').replace(/\s+/g, ' ');
  const canAdd = allowCustom && custom.length >= 2 && !shown.some(([, l]) => l.toLowerCase() === custom.toLowerCase());
  const summary = value.length === 0 ? all : value.length === 1 ? (labelOf.get(value[0]) ?? value[0]) : `${value.length} selected`;

  return (
    <div className="relative block" ref={box}>
      <span className="meta mb-2 block" id={`${id}-l`}>{label}</span>
      <button type="button" aria-haspopup="true" aria-expanded={open} aria-labelledby={`${id}-l ${id}-v`} onClick={() => setOpen((o) => !o)}
        className={`${cls} flex items-center justify-between gap-2 text-left ${value.length ? 'text-ink' : ''}`}>
        <span id={`${id}-v`} className="truncate">{summary}</span>
        <svg aria-hidden="true" viewBox="0 0 24 24" className={`size-4 shrink-0 text-muted transition-transform duration-200 ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="1.5"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="absolute left-0 z-30 mt-2 w-full min-w-[16rem] rounded-[var(--radius)] border border-hairline-strong bg-surface p-2 shadow-lg">
          {searchable && (
            <input ref={search} value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder ?? `Search ${label.toLowerCase()}`}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                const first = shown.find(([v]) => !value.includes(v));
                if (canAdd) onChange([...value, custom]);
                else if (term && first) onChange([...value, first[0]]);
                else return;
                setQ('');
              }}
              className="mb-2 h-10 w-full rounded-[var(--radius)] border border-hairline bg-surface px-3 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none" />
          )}
          <ul role="group" aria-labelledby={`${id}-l`} className="max-h-72 overflow-y-auto">
            {canAdd && (
              <li>
                <button type="button" onClick={() => { onChange([...value, custom]); setQ(''); }} className="w-full rounded px-2 py-2 text-left text-sm text-accent hover:bg-surface-2">
                  Add “{custom}”
                </button>
              </li>
            )}
            {shown.map(([v, l]) => {
              const on = value.includes(v);
              return (
                <li key={v}>
                  <label className="flex cursor-pointer items-center gap-3 rounded px-2 py-2 text-sm hover:bg-surface-2">
                    <input type="checkbox" checked={on} onChange={() => toggle(v)} className="size-4 accent-[var(--color-accent)]" />
                    <span className={on ? 'text-ink' : 'text-muted'}>{l}</span>
                  </label>
                </li>
              );
            })}
            {!shown.length && !canAdd && <li className="px-2 py-2 text-sm text-muted">No matches</li>}
          </ul>
          {value.length > 0 && (
            <div className="mt-2 flex justify-between border-t border-hairline px-2 pt-2">
              <button type="button" onClick={() => onChange([])} className="meta link">Clear</button>
              <button type="button" onClick={() => setOpen(false)} className="meta link">Done</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
