'use client';

import { useState, type ClipboardEvent } from 'react';
import { copyScience, parseClipboard, sedimentConcentration, type SheetScience } from '@/lib/sheet.mjs';

type Entry = { before: string; after: string; volume: string };
const parts = ['before', 'after', 'volume'] as const;
const titles = { before: 'Clean filter (g)', after: 'Dry filter and sediment (g)', volume: 'Volume filtered (mL)' };

/** Suspended sediment for several visits at once. The masses stay in the result's notes. */
export function SedimentCalculator({ rows, close, use }: {
  rows: { id: string; name: string; science: SheetScience }[]; close: () => void; use: (changes: [string, SheetScience][]) => void;
}) {
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const get = (id: string): Entry => entries[id] ?? { before: '', after: '', volume: '' };
  const result = (id: string) => {
    const e = get(id);
    if (parts.some((p) => !e[p].trim())) return null;
    return sedimentConcentration({ before: Number(e.before), after: Number(e.after), volume: Number(e.volume) });
  };
  const ready = rows.filter((r) => result(r.id) !== null);
  const replaced = ready.filter((r) => r.science.readings.SEDIMENT_MG_L).length;
  function paste(event: ClipboardEvent, r: number, c: number) {
    const block = parseClipboard(event.clipboardData.getData('text/plain'));
    if (block.length === 1 && block[0].length === 1) return;
    event.preventDefault();
    const next = { ...entries };
    block.forEach((line, i) => line.forEach((value, j) => {
      const row = rows[r + i], part = parts[c + j];
      if (row && part) next[row.id] = { ...(next[row.id] ?? get(row.id)), [part]: value.trim() };
    }));
    setEntries(next);
  }
  return (
    <dialog className="cw-dialog sheet-dialog sheet-calc" aria-labelledby="sediment-heading" ref={(d) => { if (d && !d.open) d.showModal(); }} onClose={close} onKeyDown={(e) => e.stopPropagation()}>
      <h2 id="sediment-heading">Suspended sediment</h2>
      <p>Mass gained on the filter divided by the volume filtered. You can paste three columns from Excel.</p>
      <div className="sheet-calc-scroll"><table>
        <thead><tr><th scope="col">Visit</th>{parts.map((p) => <th scope="col" key={p}>{titles[p]}</th>)}<th scope="col">mg/L</th></tr></thead>
        <tbody>{rows.map((row, r) => {
          const e = get(row.id), value = result(row.id), filled = parts.every((p) => e[p].trim());
          return <tr key={row.id}><th scope="row">{row.name}</th>
            {parts.map((p, c) => <td key={p}><input inputMode="decimal" autoComplete="off" aria-label={`${titles[p]}, ${row.name}`} value={e[p]} onPaste={(event) => paste(event, r, c)}
              onChange={(event) => setEntries({ ...entries, [row.id]: { ...e, [p]: event.target.value } })} /></td>)}
            <td><output>{value !== null ? Number(value.toPrecision(5)) : filled ? 'Check masses' : ''}</output></td></tr>;
        })}</tbody>
      </table></div>
      {replaced > 0 && <p role="status">{replaced} saved {replaced === 1 ? 'result' : 'results'} will be replaced in this sheet. You can undo it.</p>}
      <div className="cw-row"><button type="button" className="btn" onClick={close}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={!ready.length} onClick={() => use(ready.map((row) => {
          const science = copyScience(row.science), e = get(row.id), old = science.readings.SEDIMENT_MG_L;
          science.readings.SEDIMENT_MG_L = { instrument: '', exception: '', analyzed: '', ...old, stage: 'LAB', value: result(row.id)!, unit: 'mg-l', method: old?.method || 'Gravimetric filtration',
            notes: `Filter ${e.before.trim()} g, with sediment ${e.after.trim()} g, ${e.volume.trim()} mL filtered.` };
          return [row.id, science];
        }))}>Use {ready.length || ''} {ready.length === 1 ? 'result' : 'results'}</button></div>
    </dialog>
  );
}
