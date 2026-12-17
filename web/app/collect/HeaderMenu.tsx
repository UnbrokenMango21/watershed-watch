'use client';

import { useEffect, useRef, useState } from 'react';
import { SHEET_UNITS, type ColumnFilter, type SheetColumn } from '@/lib/sheet.mjs';

/** Sort, filter and unit for one column, opened from its heading. */
export function HeaderMenu({ column, box, sort, filter, choices, close, onSort, onUnit, onFilter }: {
  column: SheetColumn; box: DOMRect; sort: { key: string; down: boolean }; filter?: ColumnFilter; choices?: string[];
  close: () => void; onSort: (down: boolean) => void; onUnit: (unit: string) => void; onFilter: (filter?: ColumnFilter) => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<ColumnFilter>(filter ?? {});
  const numeric = ['reading', 'temperature', 'number'].includes(column.kind);
  const options = choices ?? column.choices?.map((c) => column.labels?.[c] ?? c);
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('button')?.focus();
    const away = (e: PointerEvent) => { if (e.target instanceof Node && !panel.current?.contains(e.target)) close(); };
    // Wait for the opening click to finish.
    const timer = window.setTimeout(() => document.addEventListener('pointerdown', away));
    return () => { window.clearTimeout(timer); document.removeEventListener('pointerdown', away); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- one menu instance per column
  const scale = column.kind === 'reading' ? (column.scale?.[column.unit!] ?? 1) : 1;
  const shown = (n?: number | null) => (n == null ? '' : String(Number((column.unit === 'F' ? (n * 9) / 5 + 32 : n / scale).toPrecision(10))));
  const stored = (raw: string) => { if (!raw.trim() || !Number.isFinite(Number(raw))) return null; return column.unit === 'F' ? ((Number(raw) - 32) * 5) / 9 : Number(raw) * scale; };
  const update = (part: ColumnFilter) => {
    const next = { ...draft, ...part };
    setDraft(next);
    onFilter(next.text || next.min != null || next.max != null || next.empty ? next : undefined);
  };
  return (
    <div ref={panel} className="sheet-menu" role="dialog" aria-label={`${column.title} column`} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') close(); }}
      style={{ top: box.bottom + 2, left: Math.max(8, Math.min(box.left, window.innerWidth - 268)) }}>
      <div className="sheet-menu-sort">
        <button type="button" aria-pressed={sort.key === column.key && !sort.down} onClick={() => { onSort(false); close(); }}>{numeric || column.kind === 'date' ? 'Lowest first' : 'A to Z'}</button>
        <button type="button" aria-pressed={sort.key === column.key && sort.down} onClick={() => { onSort(true); close(); }}>{numeric || column.kind === 'date' ? 'Highest first' : 'Z to A'}</button>
      </div>
      {numeric ? (
        <div className="sheet-menu-pair">
          <label>At least<input inputMode="decimal" defaultValue={shown(filter?.min)} onChange={(e) => update({ min: stored(e.target.value) })} /></label>
          <label>At most<input inputMode="decimal" defaultValue={shown(filter?.max)} onChange={(e) => update({ max: stored(e.target.value) })} /></label>
        </div>
      ) : options ? (
        <label>Show<select value={draft.text ?? ''} onChange={(e) => update({ text: e.target.value })}><option value="">Any</option>{options.map((o) => <option key={o} value={o.toLowerCase()}>{o}</option>)}</select></label>
      ) : (
        <label>Contains<input defaultValue={draft.text ?? ''} onChange={(e) => update({ text: e.target.value.trim().toLowerCase() })} placeholder={column.kind === 'date' ? '2026-08' : ''} /></label>
      )}
      <label>Empty cells<select value={draft.empty ?? ''} onChange={(e) => update({ empty: e.target.value as ColumnFilter['empty'] })}>
        <option value="">Included</option><option value="filled">Hidden</option><option value="empty">Only these</option></select></label>
      {column.units && column.units.length > 1 && (
        <label>Unit for new results<select value={column.unit} onChange={(e) => onUnit(e.target.value)}>{column.units.map((u) => <option key={u} value={u}>{SHEET_UNITS[u] || u}</option>)}</select></label>
      )}
      {filter && <button type="button" className="cw-link" onClick={() => { onFilter(undefined); close(); }}>Clear filter</button>}
    </div>
  );
}
