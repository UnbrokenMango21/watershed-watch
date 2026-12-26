'use client';

/** Which columns the sheet shows, and named views that also keep the filters, order and units. */
import { useEffect, useRef, useState } from 'react';
import { BUILT_IN_VIEWS, PINNED_COLUMNS, type ColumnFilter, type SheetColumn } from '@/lib/sheet.mjs';

export type View = { hidden: string[]; filters: Record<string, ColumnFilter>; sort: { key: string; down: boolean }; units: Record<string, string> };
type Named = View & { name: string };
const key = (uid: string) => 'ww-sheet-views-' + uid;
const MAX = 20;

/** Kept in this browser only. A view holds column names and filter limits, and no visit. */
export function readViews(uid: string): { last?: string[]; named: Named[] } {
  try {
    const saved = JSON.parse(localStorage.getItem(key(uid)) ?? '{}');
    return {
      last: Array.isArray(saved.last) ? saved.last.filter((x: unknown) => typeof x === 'string') : undefined,
      named: (Array.isArray(saved.named) ? saved.named : []).filter((v: Named) => v && typeof v.name === 'string' && Array.isArray(v.hidden) && v.filters && v.sort?.key && v.units).slice(0, MAX),
    };
  } catch { return { named: [] }; }
}
export function writeViews(uid: string, part: { last?: string[]; named?: Named[] }) {
  try { localStorage.setItem(key(uid), JSON.stringify({ ...readViews(uid), ...part })); } catch { /* Storage is a convenience. */ }
}

export function Views({ uid, columns, view, setHidden, use, close }: {
  uid: string; columns: SheetColumn[]; view: View; setHidden: (hidden: string[]) => void; use: (view: View) => void; close: () => void;
}) {
  const [named, setNamed] = useState<Named[]>(() => readViews(uid).named);
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  const store = (next: Named[]) => { setNamed(next); writeViews(uid, { named: next }); };
  const hidden = new Set(view.hidden);
  return (
    <dialog className="cw-dialog sheet-dialog sheet-views" aria-labelledby="views-heading" ref={dialog} onClose={close}>
      <h2 id="views-heading">Columns and views</h2>
      <div className="cw-row" role="group" aria-label="Ready-made views">
        {BUILT_IN_VIEWS.map((v) => <button key={v.name} type="button" className="btn" onClick={() => setHidden(v.hidden(columns))}>{v.name}</button>)}
      </div>
      <fieldset>
        <legend>Columns shown</legend>
        <div className="sheet-views-list">
          {columns.filter((c) => !PINNED_COLUMNS.includes(c.key)).map((c) => (
            <label key={c.key}>
              <input type="checkbox" checked={!hidden.has(c.key)} onChange={(e) => setHidden(e.target.checked ? view.hidden.filter((k) => k !== c.key) : [...view.hidden, c.key])} />
              {c.title}
            </label>
          ))}
        </div>
      </fieldset>
      <p>Site and date always show, and so does a column that is filtered or needs attention. Files you export always have every column.</p>
      <h3>Saved views</h3>
      {named.length > 0 && (
        <ul className="sheet-views-saved">
          {named.map((v) => (
            <li key={v.name}>
              <button type="button" className="cw-link" onClick={() => { use(v); close(); }}>{v.name}</button>
              <button type="button" className="cw-link" aria-label={`Remove the view ${v.name}`} onClick={() => store(named.filter((x) => x !== v))}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <form className="cw-row" onSubmit={(e) => {
        e.preventDefault();
        const clean = name.trim().slice(0, 60);
        if (!clean) return setMessage('Name the view first.');
        const next = [...named.filter((v) => v.name.toLowerCase() !== clean.toLowerCase()), { ...view, name: clean }].sort((a, b) => a.name.localeCompare(b.name));
        if (next.length > MAX) return setMessage(`Keep at most ${MAX} views. Remove one first.`);
        store(next);
        setName('');
        setMessage(`Saved “${clean}” in this browser.`);
      }}>
        <label>Save these columns, filters and order as<input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Nitrate check" /></label>
        <button type="submit" className="btn">Save view</button>
      </form>
      <p role="status">{message}</p>
      <div className="cw-row"><button type="button" className="btn btn-primary" onClick={close}>Done</button></div>
    </dialog>
  );
}
