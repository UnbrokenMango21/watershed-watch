'use client';

/** Workbook rows that an import could not take. They stay here until a person says what happened. */
import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { clientDb, collectorAction } from '@/lib/firebase-client';
import { problem } from '../collect/model';
import { eastern, type Lab } from './useLab';

type Row = { id: string; file_name: string; sheet: string; row: number; reason: string; site_id: string | null; day: string | null; cells: Record<string, unknown>; state: string; open: boolean; note: string | null; decided_by: string | null; decided_at: unknown; created_at: unknown };
const OUTCOMES: Record<string, string> = { ENTERED_BY_HAND: 'Entered by hand', SOURCE_CORRECTED: 'Corrected in the file and imported', LEFT_OUT: 'Left out for good', OPEN: 'Still open' };
const show = (value: unknown) => (value && typeof value === 'object' && 'toDate' in value ? eastern(value).slice(0, 10) : String(value));

export function Held({ lab, notify }: { lab: Lab; notify: (message: string) => void }) {
  const [closed, setClosed] = useState(false);
  const [rows, setRows] = useState<Row[]>();
  const [deciding, setDeciding] = useState<{ id: string; outcome: string; note: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    setRows(undefined);
    const source = collection(clientDb(), 'importHolds');
    return onSnapshot(closed ? query(source, orderBy('decided_at', 'desc'), limit(200)) : query(source, where('open', '==', true), limit(500)),
      (snap) => setRows(snap.docs.map((d) => ({ ...(d.data() as Omit<Row, 'id'>), id: d.id })).filter((r) => r.open !== closed).sort((a, b) => a.file_name.localeCompare(b.file_name) || a.row - b.row)),
      () => setError('Held rows could not be loaded. Check your connection.'));
  }, [closed]);
  async function decide() {
    if (!deciding) return;
    setBusy(true); setError('');
    try { await collectorAction({ action: 'lab.held', ...deciding }); notify('Decision saved with your name.'); setDeciding(undefined); } catch (e) { setError(problem(e)); } finally { setBusy(false); }
  }
  return (
    <section>
      <div className="cw-tabs" role="group" aria-label="Held rows to show">
        <button type="button" aria-pressed={!closed} onClick={() => setClosed(false)}>Waiting</button>
        <button type="button" aria-pressed={closed} onClick={() => setClosed(true)}>Decided</button>
      </div>
      <p className="lab-help">These rows are kept exactly as the file had them. None of them is a visit. Negative sediment waits here until the lab decides what it means.</p>
      {error && <p role="alert" className="cw-alert">{error}</p>}
      {!rows ? <p role="status">Opening rows…</p> : !rows.length ? <section className="cw-empty"><h2>{closed ? 'No decisions yet' : 'No held rows'}</h2><p>{closed ? 'Decisions appear here with a name and a reason.' : 'Rows an import cannot take are kept here when you choose to keep them.'}</p></section> : (
        <ul className="lab-held">
          {rows.map((r) => (
            <li key={r.id}>
              <div className="lab-held-head"><strong>{lab.names.siteName(r.site_id) || 'Site not matched'} · {r.day ?? 'date not read'}</strong><span>{r.file_name}, {r.sheet}, row {r.row}</span></div>
              <p>{r.reason}</p>
              <details><summary>Cells in this row</summary><dl className="lab-cells">{Object.entries(r.cells).filter(([, v]) => v != null && v !== '').map(([k, v]) => <div key={k}><dt>{lab.params.find((p) => p.code === k)?.name ?? k.replace(/^(?:export|left-out):/, '').replaceAll('_', ' ')}</dt><dd>{show(v)}</dd></div>)}</dl></details>
              {r.note && <p>{OUTCOMES[r.state]} · {lab.names.personName(r.decided_by)}, {eastern(r.decided_at)}: “{r.note}”</p>}
              {deciding?.id === r.id ? (
                <form className="lab-ask" onSubmit={(e) => { e.preventDefault(); void decide(); }}>
                  <label>What happened<select required value={deciding.outcome} onChange={(e) => setDeciding({ ...deciding, outcome: e.target.value })}><option value="">Choose</option>{Object.entries(OUTCOMES).filter(([k]) => k !== r.state).map(([k, title]) => <option key={k} value={k}>{title}</option>)}</select></label>
                  <label>Note<input required maxLength={1000} value={deciding.note} onChange={(e) => setDeciding({ ...deciding, note: e.target.value })} /></label>
                  <button className="btn btn-primary" disabled={busy}>Save decision</button>
                  <button type="button" className="btn" onClick={() => setDeciding(undefined)}>Cancel</button>
                </form>
              ) : <button type="button" className="btn" onClick={() => setDeciding({ id: r.id, outcome: '', note: '' })}>{r.open ? 'Decide' : 'Change'}</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
