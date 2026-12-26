'use client';

/** The lab spreadsheet. Arrow keys, typing, copy and paste follow Excel and Google Sheets. */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { collectorAction } from '@/lib/firebase-client';
import { canSaveEdit, cellKey, cellText, markOf, checkRows, compareKeys, convertTemperature, exportDateTime, locked, parseClipboard, passes, sheetColumns, toClipboard, visibleColumns, SHEET_UNITS, type ColumnFilter, type Finding, type SheetColumn, type SheetScience } from '@/lib/sheet.mjs';
import { toCsv } from '@/lib/csvExport.mjs';
import { label, problem, type Settings, type Site, type Visit } from './model';
import { Batch } from './Batch';
import { Views, readViews, writeViews } from './Views';
import { HeaderMenu } from './HeaderMenu';
import { SedimentCalculator } from './SedimentCalculator';
import { useSheet, type Edit, type Row, type Seed } from './useSheet';
import './sheet.css';

const ROW = 34, HEAD = 46, GUTTER = 128, OVERSCAN = 8;
const PINNED = 2; // Site and date stay visible while scrolling sideways.
type Point = { r: number; c: number };
type Range = { a: Point; b: Point };
const bounds = ({ a, b }: Range) => ({ top: Math.min(a.r, b.r), bottom: Math.max(a.r, b.r), left: Math.min(a.c, b.c), right: Math.max(a.c, b.c) });
const keysOf = (c: SheetColumn) => (c.kind === 'reading' ? ['reading:' + c.key, 'mark:' + c.key] : c.kind === 'temperature' ? [c.key, c.key.replace('value', 'unit')] : [c.key]);
const touches = (c: SheetColumn, keys: string[] | Set<string> | undefined) => Boolean(keys && keysOf(c).some((k) => (keys instanceof Set ? keys.has(k) : keys.includes(k))));
const compact = (n: number) => String(Number(n.toPrecision(5)));
function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

type RowViewProps = {
  row: Row; index: number; columns: SheetColumn[]; every: SheetColumn[]; offsets: number[]; edit?: Edit; siteName: string; marks?: Map<string, string>;
  flash?: Set<string>; message?: string; left: number; right: number; active: number; open: (id: string) => void; style: CSSProperties;
};
const RowView = memo(function RowView({ row, index, columns, every, offsets, edit, siteName, marks, flash, message, left, right, active, open, style }: RowViewProps) {
  const science = edit?.science ?? row.science;
  const state = row.isNew ? 'New' : row.error ? 'Unavailable' : label(row.status, String(science.fields.collection_stage ?? ''), row.locked);
  return (
    <div className="sheet-row" role="row" aria-rowindex={index + 2} style={style} data-failed={message ? 'true' : undefined}>
      <div className="sheet-gutter" role="rowheader" title={message || row.error || row.feedback || undefined}>
        <button type="button" tabIndex={-1} disabled={row.isNew} onClick={() => open(row.id)} data-state={row.status}>
          {message ? 'Not saved' : state}
        </button>
      </div>
      {columns.map((column, c) => {
        const error = edit?.errors[column.key];
        const text = error?.text ?? cellText(science, column, every, siteName);
        const before = edit && !row.isNew ? cellText(row.science, column, every, siteName) : text;
        const conflict = edit && touches(column, edit.conflicts);
        const changed = edit && !error && (before !== text || conflict);
        const note = error?.message ?? (conflict ? `Also changed elsewhere to “${before || 'empty'}”. Resolve the conflict before saving.` : marks?.get(column.key)) ?? (changed ? `Was ${before || 'empty'}` : undefined);
        return (
          <div
            key={column.key}
            id={`cell-${index}-${c}`}
            role="gridcell"
            aria-colindex={c + 2}
            aria-selected={c >= left && c <= right}
            aria-readonly={locked(row, column) || undefined}
            aria-invalid={error ? true : undefined}
            className="sheet-cell"
            data-c={c}
            data-kind={column.kind}
            data-locked={locked(row, column) || undefined}
            data-selected={(c >= left && c <= right) || undefined}
            data-active={c === active || undefined}
            data-tone={error ? 'error' : conflict ? 'conflict' : changed ? 'changed' : marks?.has(column.key) ? 'check' : touches(column, flash) ? 'flash' : undefined}
            title={note}
            style={{ width: column.width, ...(c < PINNED ? { position: 'sticky', left: GUTTER + offsets[c], zIndex: 2 } : {}) }}
          >
            {text}
            {note && <span className="sr-only">. {note}</span>}
          </div>
        );
      })}
    </div>
  );
});

export function Sheet({ uid, visits, nudges, sites, config, offline, dirty, seeds, go, setNotice }: {
  uid: string; visits: Visit[]; nudges: Record<string, number>; sites: Site[]; config: Settings; offline: boolean;
  dirty: RefObject<boolean>; seeds?: Seed[]; go: (dest: string) => void; setNotice: (text: string) => void;
}) {
  const [units, setUnits] = useState<Record<string, string>>({});
  const [orp, setOrp] = useState(false);
  const every = useMemo(() => sheetColumns(config, { orp, units }), [config, orp, units]);
  const [hidden, setHiddenState] = useState<string[]>(() => readViews(uid).last ?? []);
  const setHidden = (next: string[]) => { setHiddenState(next); writeViews(uid, { last: next }); };
  const sheet = useSheet({ uid, visits, nudges, offline, columns: every, sites, seeds });
  const { base, edits, apply, replace, addRows, discard, save, undo, redo } = sheet;
  const [filters, setFilters] = useState<Record<string, ColumnFilter>>({});
  // A string, so that typing in a cell does not rebuild the columns.
  const needed = every.filter((c) => filters[c.key] || [...edits.values()].some((e) => e.errors[c.key] || touches(c, e.conflicts))).map((c) => c.key).join('|');
  const columns = useMemo(() => visibleColumns(every, hidden, needed.split('|')), [every, hidden, needed]);
  const offsets = useMemo(() => columns.reduce<number[]>((all, c, i) => [...all, i ? all[i - 1] + columns[i - 1].width : 0], []), [columns]);
  const total = GUTTER + columns.reduce((sum, c) => sum + c.width, 0);
  const siteNames = useMemo(() => new Map(sites.map((s) => [s.id, s.name])), [sites]);

  const [sort, setSort] = useState<{ key: string; down: boolean }>({ key: 'collected', down: true });
  const [menu, setMenu] = useState<{ column: SheetColumn; box: DOMRect }>();
  const [range, setRange] = useState<Range>({ a: { r: 0, c: 0 }, b: { r: 0, c: 0 } });
  const [editing, setEditing] = useState<{ text: string; selectAll: boolean }>();
  const [findings, setFindings] = useState<Finding[]>();
  const [scroll, setScroll] = useState({ top: 0, height: 600 });
  const [dialog, setDialog] = useState<'corrections' | 'sediment' | 'batch' | 'views'>();
  const [busy, setBusy] = useState('');
  const [status, setStatus] = useState('');
  const grid = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const dragging = useRef(false);
  const editingRef = useRef(false);

  useEffect(() => { dirty.current = edits.size > 0; }, [edits, dirty]);
  // ORP is retired for new visits. Show its column only when a visit in view still has a value.
  useEffect(() => { if (!orp && [...base.values()].some((r) => r.science.readings.ORP_MV)) setOrp(true); }, [base, orp]);

  // Order follows saved values so a row never jumps away while someone is typing in it.
  const rows = useMemo(() => {
    const visible = visits.flatMap((v) => base.get(v.submission_id) ?? []);
    const column = every.find((c) => c.key === sort.key) ?? every[1];
    const name = (r: Row) => siteNames.get(r.siteId) ?? '';
    const active = Object.entries(filters).flatMap(([key, f]) => { const c = every.find((x) => x.key === key); return c ? [[c, f] as const] : []; });
    const shown = visible.filter((r) => active.every(([c, f]) => passes(cellKey(r.science, c, every, name(r)) ?? (f.empty ? markOf(r.science, c) : null), f)));
    const keys = new Map(shown.map((r) => [r.id, cellKey(r.science, column, every, name(r))]));
    shown.sort((x, y) => {
      const a = keys.get(x.id)!, b = keys.get(y.id)!;
      const order = compareKeys(a, b);
      return (sort.down && a !== null && b !== null ? -order : order) || String(y.science.fields.collected).localeCompare(String(x.science.fields.collected));
    });
    return [...[...base.values()].filter((r) => r.isNew), ...shown];
  }, [visits, base, every, sort, filters, siteNames]);

  const marks = useMemo(() => {
    const map = new Map<string, Map<string, string>>();
    for (const f of findings ?? []) {
      const row = map.get(f.id) ?? new Map<string, string>();
      row.set(f.key, [row.get(f.key), f.message].filter(Boolean).join(' '));
      map.set(f.id, row);
    }
    return map;
  }, [findings]);

  const last = { r: Math.max(0, rows.length - 1), c: columns.length - 1 };
  const clamp = useCallback((p: Point) => ({ r: Math.max(0, Math.min(rows.length - 1, p.r)), c: Math.max(0, Math.min(columns.length - 1, p.c)) }), [rows.length, columns.length]);
  useEffect(() => setRange((old) => ({ a: clamp(old.a), b: clamp(old.b) })), [clamp]);
  const box = bounds(range);
  const cursor = range.a;
  const current = rows[cursor.r];
  const selectedRows = rows.slice(box.top, box.bottom + 1);

  useLayoutEffect(() => {
    const element = grid.current;
    if (!element) return;
    const measure = () => setScroll((s) => ({ ...s, height: element.clientHeight }));
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const reveal = useCallback((p: Point) => {
    const element = grid.current;
    if (!element) return;
    const top = p.r * ROW, view = element.clientHeight - HEAD;
    if (top < element.scrollTop) element.scrollTop = top;
    else if (top + ROW > element.scrollTop + view) element.scrollTop = top + ROW - view;
    if (p.c < PINNED) return;
    const pinned = GUTTER + offsets[PINNED], x = GUTTER + offsets[p.c];
    if (x < element.scrollLeft + pinned) element.scrollLeft = x - pinned;
    else if (x + columns[p.c].width > element.scrollLeft + element.clientWidth) element.scrollLeft = x + columns[p.c].width - element.clientWidth;
  }, [offsets, columns]);
  const move = useCallback((p: Point, extend = false) => {
    const next = clamp(p);
    setRange((old) => (extend ? { a: old.a, b: next } : { a: next, b: next }));
    reveal(next);
  }, [clamp, reveal]);

  const textAt = useCallback((row: Row, column: SheetColumn) => {
    const edit = edits.get(row.id);
    return edit?.errors[column.key]?.text ?? cellText(edit?.science ?? row.science, column, every, siteNames.get(edit?.siteId ?? row.siteId) ?? '');
  }, [edits, every, siteNames]);
  const say = (refused: number) => setStatus(refused ? `${refused} ${refused === 1 ? 'cell is' : 'cells are'} locked and did not change.` : '');

  function begin(text?: string) {
    if (!current || locked(current, columns[cursor.c])) {
      setStatus(current?.error ?? (current && !current.canEdit ? 'This visit is in review or closed, so it cannot change here.' : 'This cell cannot be edited.'));
      return;
    }
    setStatus('');
    reveal(cursor);
    editingRef.current = true;
    setEditing({ text: text ?? textAt(current, columns[cursor.c]), selectAll: text === undefined });
  }
  function finish(keep: boolean, dr = 0, dc = 0) {
    if (!editingRef.current) return; // Removing the input can fire blur after Enter already finished.
    editingRef.current = false;
    if (editing && keep && current) {
      const text = input.current?.value ?? '';
      if (text !== textAt(current, columns[cursor.c])) say(apply([{ id: current.id, column: columns[cursor.c], text }]));
    }
    setEditing(undefined);
    grid.current?.focus({ preventScroll: true });
    if (dr || dc) move({ r: cursor.r + dr, c: cursor.c + dc });
  }
  useEffect(() => {
    if (!editing) return;
    input.current?.focus({ preventScroll: true });
    if (editing.selectAll) input.current?.select();
  }, [editing]);

  const fill = useCallback((text: (r: number, c: number) => string) => {
    const cells = [];
    for (let r = box.top; r <= box.bottom; r += 1) for (let c = box.left; c <= box.right; c += 1) cells.push({ id: rows[r].id, column: columns[c], text: text(r, c) });
    say(apply(cells));
  }, [box.top, box.bottom, box.left, box.right, rows, columns, apply]);
  const fillDown = () => {
    if (!rows.length) return;
    const from = box.top === box.bottom ? box.top - 1 : box.top;
    if (from >= 0) fill((_, c) => textAt(rows[from], columns[c]));
  };
  function paste(text: string) {
    const block = parseClipboard(text);
    if (!rows.length || !block.length) return;
    if (block.length === 1 && block[0].length === 1) return fill(() => block[0][0]);
    const overflow = Math.min(200, Math.max(0, cursor.r + block.length - rows.length));
    // Rows past the end are new visits only when the paste carries a site.
    const extra = overflow && box.left === 0 ? addRows(overflow) : [];
    const cells = block.flatMap((line, i) => {
      const id = rows[box.top + i]?.id ?? extra[box.top + i - rows.length];
      return id ? line.flatMap((value, j) => (columns[box.left + j] ? [{ id, column: columns[box.left + j], text: value }] : [])) : [];
    });
    say(apply(cells));
    setRange({ a: { r: box.top, c: box.left }, b: clamp({ r: box.top + block.length - 1, c: box.left + Math.max(...block.map((l) => l.length)) - 1 }) });
  }
  function copy(event: ClipboardEvent, cut = false) {
    if (editing || !rows.length) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', toClipboard(selectedRows.map((row) => columns.slice(box.left, box.right + 1).map((c) => textAt(row, c)))));
    if (cut) fill(() => '');
  }

  const waiting = [...edits.values()].filter(canSaveEdit).length;
  const broken = edits.size - waiting;
  const conflicted = [...edits.values()].filter((e) => e.conflicts.length).length;
  const selectedConflict = current && edits.get(current.id)?.conflicts.length ? current : undefined;
  const corrections = [...edits.keys()].filter((id) => { const r = base.get(id); return r && !r.isNew && !r.draft && canSaveEdit(edits.get(id)!); });
  async function store() {
    setDialog(undefined);
    const result = await save();
    setStatus(result.failed ? `${result.failed} ${result.failed === 1 ? 'visit was' : 'visits were'} not saved. Point at “Not saved” to see why.` : '');
    if (result.saved) setNotice(`${result.saved} ${result.saved === 1 ? 'visit' : 'visits'} saved as drafts. Nothing is public until a supervisor approves it.`);
  }
  const trySave = () => {
    if (!waiting || sheet.saving || offline) return;
    if (corrections.length) setDialog('corrections');
    else void store();
  };

  function onKeyDown(event: KeyboardEvent) {
    const command = event.metaKey || event.ctrlKey;
    if (command && event.key.toLowerCase() === 's') {
      event.preventDefault();
      if (editing) finish(true);
      window.setTimeout(() => saveButton.current?.click());
      return;
    }
    if (editing) {
      if (event.key === 'Enter') { event.preventDefault(); finish(true, event.shiftKey ? -1 : 1); }
      else if (event.key === 'Tab') { event.preventDefault(); finish(true, 0, event.shiftKey ? -1 : 1); }
      else if (event.key === 'Escape') { event.preventDefault(); finish(false); }
      return;
    }
    if (event.target !== grid.current) return;
    const page = Math.max(1, Math.floor((scroll.height - HEAD) / ROW) - 1);
    const end = event.shiftKey ? range.b : cursor;
    const go = (r: number, c: number) => { event.preventDefault(); move({ r, c }, event.shiftKey); };
    if (command) {
      const key = event.key.toLowerCase();
      if (key === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo(); }
      else if (key === 'y') { event.preventDefault(); redo(); }
      else if (key === 'd') { event.preventDefault(); fillDown(); }
      else if (key === 'a') { event.preventDefault(); setRange({ a: { r: 0, c: 0 }, b: last }); }
      else if (event.key === 'ArrowUp') go(0, end.c);
      else if (event.key === 'ArrowDown') go(last.r, end.c);
      else if (event.key === 'ArrowLeft') go(end.r, 0);
      else if (event.key === 'ArrowRight') go(end.r, last.c);
      else if (event.key === 'Home') go(0, 0);
      else if (event.key === 'End') go(last.r, last.c);
      return;
    }
    switch (event.key) {
      case 'ArrowUp': return go(end.r - 1, end.c);
      case 'ArrowDown': return go(end.r + 1, end.c);
      case 'ArrowLeft': return go(end.r, end.c - 1);
      case 'ArrowRight': return go(end.r, end.c + 1);
      case 'PageUp': return go(end.r - page, end.c);
      case 'PageDown': return go(end.r + page, end.c);
      case 'Home': return go(end.r, 0);
      case 'End': return go(end.r, last.c);
      case 'Enter':
      case 'F2': event.preventDefault(); return begin();
      case 'Delete':
      case 'Backspace': event.preventDefault(); return fill(() => '');
      case 'Tab': {
        // Leave the grid at its edges so keyboard users are never trapped.
        const c = cursor.c + (event.shiftKey ? -1 : 1);
        if (c < 0 || c > last.c) return;
        event.preventDefault();
        return move({ r: cursor.r, c });
      }
      case 'Escape': return setRange({ a: cursor, b: cursor });
      default:
        if (event.key.length === 1 && !event.altKey) { event.preventDefault(); begin(event.key); }
    }
  }
  const saveButton = useRef<HTMLButtonElement>(null);
  const hit = (target: EventTarget | null): Point | null => {
    const cell = (target as HTMLElement | null)?.closest?.<HTMLElement>('.sheet-cell');
    if (!cell?.id) return null;
    const [, r, c] = cell.id.split('-').map(Number);
    return { r, c };
  };
  function pointerDown(event: ReactPointerEvent) {
    const p = hit(event.target);
    if (!p || event.button !== 0) return;
    if (editing) finish(true);
    if (event.pointerType !== 'touch') dragging.current = true;
    grid.current?.focus({ preventScroll: true });
    setRange((old) => (event.shiftKey ? { a: old.a, b: p } : { a: p, b: p }));
  }
  useEffect(() => {
    const stop = () => { dragging.current = false; };
    window.addEventListener('pointerup', stop);
    return () => window.removeEventListener('pointerup', stop);
  }, []);

  function check() {
    const found = checkRows(rows.map((r) => ({ id: r.id, siteId: edits.get(r.id)?.siteId ?? r.siteId, science: edits.get(r.id)?.science ?? r.science })), every);
    setFindings(found);
  }
  const goTo = (f: Finding) => {
    // A finding can point at a hidden column. Show it first, then go there.
    if (hidden.includes(f.key)) { setHidden(hidden.filter((k) => k !== f.key)); window.setTimeout(() => goToRef.current(f)); return; }
    const r = rows.findIndex((x) => x.id === f.id), c = columns.findIndex((x) => x.key === f.key);
    if (r >= 0 && c >= 0) { move({ r, c }); grid.current?.focus({ preventScroll: true }); }
  };
  const goToRef = useRef(goTo);
  goToRef.current = goTo;

  async function exportSheet(kind: 'xlsx' | 'csv') {
    setBusy('export');
    setStatus('');
    try {
      const saved = rows.filter((r) => !r.isNew && !r.error);
      const heading = (c: SheetColumn) => EXCEL[c.key] ?? (c.unit && SHEET_UNITS[c.unit] ? `${c.title} (${SHEET_UNITS[c.unit]})` : c.title);
      const site = (r: Row) => sites.find((s) => s.id === r.siteId);
      const value = (r: Row, c: SheetColumn) => {
        if (c.kind === 'site') return site(r)?.name ?? '';
        if (c.kind === 'lab') return cellText(r.science, c, every).replace(' ', c.part === 'analyzed' ? 'T' : ' ');
        if (!['reading', 'temperature', 'number'].includes(c.kind)) return cellText(r.science, c, every);
        const key = cellKey(r.science, c, every, '');
        if (key === null) return markOf(r.science, c);
        const raw = c.kind === 'reading' ? r.science.readings[c.key] : null;
        if (raw && raw.unit === EXCEL_UNIT(c)) return Number(raw.value);
        // Water temperature exports in °C and air in °F, rounded to the places entered plus one.
        if (c.kind === 'temperature') {
          const unit = r.science.fields[c.key.replace('value', 'unit')];
          return convertTemperature(r.science.fields[c.key] as number, typeof unit === 'string' ? unit : c.key === 'air_temp_entered_value' ? 'F' : 'C', c.key === 'air_temp_entered_value' ? 'F' : 'C');
        }
        return c.kind === 'reading' ? Number((Number(key) / (c.scale?.[EXCEL_UNIT(c)] ?? 1)).toPrecision(12)) : Number(key);
      };
      // The visit's date and its time of day are separate columns, so a day-only visit never reads as 00:00.
      const titles = (c: SheetColumn) => c.kind === 'date'
        ? [{ title: heading(c), kind: 'date' }, { title: 'Time', kind: 'text' }]
        : [{ title: heading(c), kind: c.part === 'analyzed' ? 'date' : 'text' }];
      const cells = (r: Row, c: SheetColumn) => (c.kind === 'date' ? exportDateTime(r.science.fields.collected) : [value(r, c)]);
      const head = [{ title: 'SiteID', kind: 'text' }, ...every.flatMap(titles), { title: 'Visit status', kind: 'text' }, { title: 'Visit ID', kind: 'text' }];
      const body = saved.map((r) => [site(r)?.code ?? '', ...every.flatMap((c) => cells(r, c)), label(r.status, String(r.science.fields.collection_stage ?? ''), r.locked), r.id]);
      if (!body.length) throw Error('There are no saved visits to export.');
      const name = 'watershed-watch-lab-' + new Date().toLocaleDateString('sv-SE');
      if (kind === 'csv') {
        const titles = head.map((h) => h.title);
        download(new Blob([toCsv(body.map((r) => Object.fromEntries(r.map((v, i) => [titles[i], v]))), titles, { bom: true })], { type: 'text/csv;charset=utf-8' }), name + '.csv');
      } else {
        const { fileBase64 } = await collectorAction<{ fileBase64: string }>({ action: 'workbook', columns: head, rows: body });
        download(new Blob([Uint8Array.from(atob(fileBase64), (c) => c.charCodeAt(0))], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name + '.xlsx');
      }
      if (edits.size) setStatus('The file has saved values only. Your unsaved cells are not in it.');
    } catch (error) {
      setStatus(problem(error));
    } finally {
      setBusy('');
    }
  }

  const stats = useMemo(() => {
    const numbers: number[] = [];
    const column = box.left === box.right ? columns[box.left] : undefined;
    if (column && ['reading', 'temperature'].includes(column.kind) && box.bottom > box.top)
      for (let r = box.top; r <= box.bottom && r < rows.length; r += 1) {
        const v = cellKey(edits.get(rows[r].id)?.science ?? rows[r].science, column, columns, '');
        if (typeof v === 'number') numbers.push(column.kind === 'reading' ? v / (column.scale?.[column.unit!] ?? 1) : column.unit === 'F' ? (v * 9) / 5 + 32 : v);
      }
    if (numbers.length < 2) return '';
    const sum = numbers.reduce((a, b) => a + b, 0);
    return `${numbers.length} values · mean ${compact(sum / numbers.length)} · ${compact(Math.min(...numbers))} to ${compact(Math.max(...numbers))} ${SHEET_UNITS[column!.unit!] ?? ''}`;
  }, [box.left, box.right, box.top, box.bottom, rows, edits, columns]);

  const first = Math.max(0, Math.floor(scroll.top / ROW) - OVERSCAN);
  const visible = rows.slice(first, Math.ceil((scroll.top + scroll.height) / ROW) + OVERSCAN);
  const column = columns[cursor.c];
  const pickedIds = selectedRows.filter((r) => !r.isNew && !r.error).map((r) => r.id).slice(0, 100);
  const cellNote = current && (edits.get(current.id)?.errors[column?.key]?.message ?? sheet.messages[current.id] ?? marks.get(current.id)?.get(column?.key) ?? current.error);

  return (
    <section className="sheet" aria-label="Observations spreadsheet" onKeyDown={onKeyDown}>
      <div className="sheet-bar" role="toolbar" aria-label="Spreadsheet tools">
        <button type="button" className="btn" onClick={() => { addRows(1); window.setTimeout(() => move({ r: 0, c: 0 })); grid.current?.focus(); }}>Add visit</button>
        <button type="button" className="btn" disabled={!sheet.canUndo} onClick={undo} title="Undo (Ctrl or ⌘ Z)">Undo</button>
        <button type="button" className="btn" disabled={!sheet.canRedo} onClick={redo} title="Redo (Ctrl or ⌘ Y)">Redo</button>
        <button type="button" className="btn" disabled={!rows.length} onClick={fillDown} title="Copy the top selected cell down (Ctrl or ⌘ D)">Fill down</button>
        <button type="button" className="btn" disabled={!selectedRows.some((r) => r.canEdit)} onClick={() => setDialog('sediment')}>Sediment…</button>
        <button type="button" className="btn" aria-pressed={Boolean(findings)} onClick={() => (findings ? setFindings(undefined) : check())}>{findings ? 'Hide checks' : 'Check data'}</button>
        <button type="button" className="btn" disabled={!pickedIds.length || edits.size > 0} title={edits.size ? 'Save first' : undefined} onClick={() => setDialog('batch')}>Selected visits…</button>
        <button type="button" className="btn" onClick={() => setDialog('views')}>{columns.length < every.length ? `Columns (${every.length - columns.length} hidden)` : 'Columns'}</button>
        <span className="sheet-gap" />
        <button type="button" className="btn" onClick={() => go('import')}>Import</button>
        <button type="button" className="btn" disabled={busy === 'export' || !rows.length} onClick={() => void exportSheet('xlsx')}>{busy === 'export' ? 'Preparing…' : 'Excel'}</button>
        <button type="button" className="btn" disabled={busy === 'export' || !rows.length} onClick={() => void exportSheet('csv')}>CSV</button>
        {edits.size > 0 && <button type="button" className="btn" disabled={sheet.saving} onClick={() => { if (confirm(`Discard unsaved changes in ${edits.size} ${edits.size === 1 ? 'visit' : 'visits'}?`)) discard([...edits.keys()]); }}>Discard</button>}
        <button type="button" ref={saveButton} className="btn btn-primary" disabled={!waiting || sheet.saving || offline} onClick={trySave}>
          {sheet.saving ? 'Saving…' : waiting ? `Save ${waiting} ${waiting === 1 ? 'visit' : 'visits'}` : edits.size ? 'Not saved' : 'Saved'}
        </button>
      </div>
      {conflicted > 0 && <div role="alert" className="sheet-alert">
        <p>{conflicted} {conflicted === 1 ? 'visit has' : 'visits have'} conflicting changes. Select a flagged visit to compare the cells and resolve it before saving.</p>
        {selectedConflict && <div className="cw-row">
          <button type="button" className="btn" disabled={sheet.saving || !selectedConflict.canEdit} onClick={() => sheet.resolve(selectedConflict.id, false)}>Use saved values for conflicts</button>
          <button type="button" className="btn" disabled={sheet.saving || !selectedConflict.canEdit} onClick={() => {
            if (confirm('Keep your local values for every conflict in this selected visit? This will replace the other researcher’s saved values when you save.')) sheet.resolve(selectedConflict.id, true);
          }}>Keep my conflicting values</button>
        </div>}
      </div>}
      {sheet.loadError && <p role="alert" className="sheet-alert">{sheet.loadError} <button type="button" className="cw-link" onClick={sheet.retry}>Try again</button></p>}
      <div className="sheet-body" data-checks={findings ? 'true' : undefined}>
        <div
          ref={grid}
          className="sheet-grid"
          role="grid"
          tabIndex={0}
          aria-label="Visits by measurement"
          aria-rowcount={rows.length + 1}
          aria-colcount={columns.length + 1}
          aria-multiselectable="true"
          aria-activedescendant={rows.length ? `cell-${cursor.r}-${cursor.c}` : undefined}
          onScroll={(e) => { const top = e.currentTarget.scrollTop; setScroll((s) => (s.top === top ? s : { ...s, top })); if (menu) setMenu(undefined); }}
          onPointerDown={pointerDown}
          onPointerOver={(e) => { if (!dragging.current) return; const p = hit(e.target); if (p) setRange((old) => ({ a: old.a, b: p })); }}
          onDoubleClick={(e) => { if (hit(e.target)) begin(); }}
          onCopy={copy}
          onCut={(e) => copy(e, true)}
          onPaste={(e) => { if (editing) return; e.preventDefault(); paste(e.clipboardData.getData('text/plain')); }}
        >
          <div className="sheet-head" role="row" aria-rowindex={1} style={{ width: total, height: HEAD }}>
            <div className="sheet-gutter" role="columnheader">Status</div>
            {columns.map((c, i) => (
              <div key={c.key} role="columnheader" aria-sort={sort.key === c.key ? (sort.down ? 'descending' : 'ascending') : undefined} className="sheet-title"
                style={{ width: c.width, ...(i < PINNED ? { position: 'sticky', left: GUTTER + offsets[i], zIndex: 4 } : {}) }}>
                <button type="button" tabIndex={-1} data-filtered={filters[c.key] ? 'true' : undefined} aria-haspopup="dialog"
                  onClick={(e) => setMenu(menu?.column.key === c.key ? undefined : { column: c, box: e.currentTarget.getBoundingClientRect() })}>
                  <span>{c.title}{sort.key === c.key ? (sort.down ? ' ↓' : ' ↑') : ''}</span>
                  <small>{filters[c.key] ? 'Filtered' : c.unit ? SHEET_UNITS[c.unit] : c.kind === 'date' || c.part === 'analyzed' ? 'Eastern' : ''}</small>
                </button>
              </div>
            ))}
          </div>
          <div style={{ height: rows.length * ROW, width: total, position: 'relative' }}>
            {visible.map((row, i) => {
              const r = first + i, inside = r >= box.top && r <= box.bottom;
              return <RowView key={row.id} row={row} index={r} columns={columns} every={every} offsets={offsets} edit={edits.get(row.id)} siteName={siteNames.get(edits.get(row.id)?.siteId ?? row.siteId) ?? ''}
                marks={marks.get(row.id)} flash={sheet.flash.get(row.id)} message={sheet.messages[row.id]} left={inside ? box.left : -1} right={inside ? box.right : -2}
                active={r === cursor.r ? cursor.c : -1} open={go} style={{ top: r * ROW, height: ROW, width: total }} />;
            })}
            {editing && column && (
              <>
                <input
                  key={`${current.id}-${column.key}`}
                  ref={input}
                  className="sheet-input"
                  aria-label={`${column.title}, ${siteNames.get(current.siteId) ?? 'new visit'}`}
                  defaultValue={editing.text}
                  list={column.kind === 'choice' || column.kind === 'site' ? 'sheet-choices' : undefined}
                  inputMode={['reading', 'temperature', 'number'].includes(column.kind) ? 'decimal' : undefined}
                  autoComplete="off"
                  spellCheck={column.kind === 'text'}
                  onBlur={() => finish(true)}
                  style={{ top: cursor.r * ROW, height: ROW, minWidth: column.width, width: column.kind === 'text' ? Math.max(column.width, 320) : column.width,
                    left: GUTTER + offsets[cursor.c] + (cursor.c < PINNED ? (grid.current?.scrollLeft ?? 0) : 0) }}
                />
                <datalist id="sheet-choices">
                  {(column.kind === 'site' ? sites.map((s) => s.name) : (column.choices ?? []).map((c) => column.labels?.[c] ?? c)).map((c) => <option key={c} value={c} />)}
                </datalist>
              </>
            )}
          </div>
          {!rows.length && <p className="sheet-empty">{sheet.loading ? 'Opening visits…' : visits.length ? 'No visits match these filters.' : 'No visits yet.'}</p>}
        </div>
        {findings && (
          <aside className="sheet-checks" aria-label="Data checks">
            <h2>{findings.length ? `${findings.length} cells to compare with the notebook` : 'Nothing unusual found'}</h2>
            <p>Simple statistics for the visits shown. An unusual value can be real, and these checks never change data.</p>
            <ul>{findings.map((f, i) => {
              const row = base.get(f.id);
              return <li key={i}><button type="button" onClick={() => goTo(f)}>
                <strong>{siteNames.get(edits.get(f.id)?.siteId ?? row?.siteId ?? '') ?? 'New visit'} · {String((edits.get(f.id)?.science ?? row?.science)?.fields.collected ?? '').slice(0, 10)}</strong>
                <span>{every.find((c) => c.key === f.key)?.title}: {f.message}</span>
              </button></li>;
            })}</ul>
            <button type="button" className="btn" onClick={check}>Check again</button>
          </aside>
        )}
      </div>
      <div className="sheet-foot">
        <span role="status">{cellNote || status || (offline ? 'Offline. Keep working and save when you reconnect.' : broken ? `${broken} ${broken === 1 ? 'visit has' : 'visits have'} a cell to fix before saving.` : sheet.loading ? 'Opening visits…' : `${rows.length} ${rows.length === 1 ? 'visit' : 'visits'}`)}</span>
        {edits.size > 0 && !stats ? (
          <span className="sheet-legend">
            <span data-tone="changed">Changed</span>
            {conflicted > 0 && <span data-tone="conflict">Conflict</span>}
            {[...edits.values()].some((e) => Object.keys(e.errors).length) && <span data-tone="error">To fix</span>}
          </span>
        ) : <span>{stats}</span>}
      </div>

      {menu && <HeaderMenu key={menu.column.key} column={menu.column} box={menu.box} sort={sort} filter={filters[menu.column.key]}
        choices={menu.column.kind === 'site' ? sites.map((s) => s.name) : undefined}
        close={() => { setMenu(undefined); grid.current?.focus({ preventScroll: true }); }}
        onSort={(down) => setSort({ key: menu.column.key, down })}
        onUnit={(unit) => setUnits((u) => ({ ...u, [menu.column.key]: unit }))}
        onFilter={(f) => setFilters((old) => { const next = { ...old }; if (f) next[menu.column.key] = f; else delete next[menu.column.key]; return next; })} />}
      {dialog === 'corrections' && (
        <dialog className="cw-dialog sheet-dialog" aria-labelledby="corrections-heading" ref={(d) => { if (d && !d.open) d.showModal(); }} onClose={() => setDialog(undefined)}>
          <h2 id="corrections-heading">Start {corrections.length} {corrections.length === 1 ? 'correction' : 'corrections'}?</h2>
          <p>{corrections.length === 1 ? 'This visit has' : 'These visits have'} already been reviewed. Saving makes a new draft beside the earlier version. Published values stay as they are until a supervisor approves the new one.</p>
          <ul>{corrections.slice(0, 8).map((id) => { const r = base.get(id)!; return <li key={id}>{siteNames.get(r.siteId)} · {String(r.science.fields.collected).slice(0, 10)}</li>; })}{corrections.length > 8 && <li>and {corrections.length - 8} more</li>}</ul>
          <div className="cw-row"><button type="button" className="btn" onClick={() => setDialog(undefined)}>Cancel</button><button type="button" className="btn btn-primary" onClick={() => void store()}>Save drafts</button></div>
        </dialog>
      )}
      {dialog === 'sediment' && <SedimentCalculator
        rows={selectedRows.filter((r) => r.canEdit).slice(0, 40).map((r) => ({ id: r.id, name: `${siteNames.get(edits.get(r.id)?.siteId ?? r.siteId) ?? 'New visit'} · ${String((edits.get(r.id)?.science ?? r.science).fields.collected ?? '').slice(0, 10)}`, science: edits.get(r.id)?.science ?? r.science }))}
        close={() => setDialog(undefined)}
        use={(changes: [string, SheetScience][]) => { replace(changes); setDialog(undefined); }} />}
      {dialog === 'views' && <Views uid={uid} columns={every} view={{ hidden, filters, sort, units }} setHidden={setHidden} close={() => setDialog(undefined)}
        use={(v) => { setHidden(v.hidden); setFilters(v.filters); setSort(v.sort); setUnits(v.units); }} />}
      {dialog === 'batch' && <Batch ids={pickedIds} sites={new Map(sites.map((s) => [s.id, s]))} config={config} close={() => setDialog(undefined)} />}
    </section>
  );
}
// Headings the importer already understands, so an edited export can come straight back.
const EXCEL: Record<string, string> = {
  site: 'SiteName', collected: 'Date', temp_entered_value: 'Temp_C', air_temp_entered_value: 'Temp (F)', PH: 'PH', DO_MG_L: 'DO (ppm)', DO_PERCENT: 'DO (%)',
  CONDUCTIVITY_US_CM: 'Conductivity (uS/cm)', TDS_MG_L: 'TDS (ppm)', ORP_MV: 'ORP (mV)', CHLORIDE_MG_L: 'Chloride (mg/L)', SULFATE_MG_L: 'Sulphate (mg/L)',
  NITRATE_MG_L: 'Nitrate (mg/L as N)', PHOSPHATE_MG_L: 'Phosphate (mg/L as P)', DISCHARGE_M3_S: 'Q (m3/s)', SEDIMENT_MG_L: 'Sediment (mg/L)', weather_condition: 'Weather Condition',
  WATER_DEPTH_M: 'Depth (m)', test_type: 'Test Type', data_collected_by: 'Data Collected By', latitude: 'Latitude', longitude: 'Longitude',
};
const EXCEL_UNIT = (c: SheetColumn) => c.units?.[0] ?? '';
