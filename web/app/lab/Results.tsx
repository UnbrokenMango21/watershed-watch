'use client';

/** Result entry for many samples at once: one row for each bottle, one column for each measurement. */
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { collectorAction } from '@/lib/firebase-client';
import { placePaste, readResult, resultText, type Sample } from '@/lib/lab.mjs';
import { problem, units } from '../collect/model';
import type { Lab } from './useLab';

type Setup = { unit: string; method: string; instrument: string; limit: string };
type Cells = Record<string, string>;
const at = (sample: string, code: string) => sample + '|' + code;
const store = (uid: string) => 'ww-lab-' + uid;

export function Results({ uid, lab, samples, dirty, done }: { uid: string; lab: Lab; samples: Sample[]; dirty: (value: boolean) => void; done: (message: string) => void }) {
  const [codes, setCodes] = useState<string[]>([]);
  const [replicate, setReplicate] = useState(1);
  const [analyzed, setAnalyzed] = useState('');
  const [setup, setSetup] = useState<Record<string, Setup>>({});
  const [cells, setCells] = useState<Cells>({});
  const [past, setPast] = useState<Cells[]>([]);
  const [reason, setReason] = useState('');
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const table = useRef<HTMLTableElement>(null);
  const started = useRef(false);

  // Unsaved numbers survive a refresh in this tab. They are cleared on save and on sign-out.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    let old: { codes: string[]; replicate: number; analyzed: string; setup: Record<string, Setup>; cells: Cells } | null = null;
    try { old = JSON.parse(sessionStorage.getItem(store(uid)) ?? 'null'); } catch { /* Ignore an unreadable copy. */ }
    const asked = [...new Set(samples.flatMap((s) => s.requested))];
    if (old) { setCodes(old.codes); setReplicate(old.replicate); setAnalyzed(old.analyzed); setSetup(old.setup); setCells(old.cells); }
    else setCodes(lab.params.filter((p) => asked.includes(p.code)).map((p) => p.code));
  }, [uid, samples, lab.params]);

  const params = lab.params.filter((p) => codes.includes(p.code));
  const setupOf = (code: string): Setup => setup[code] ?? { unit: lab.params.find((p) => p.code === code)!.units[0], method: '', instrument: '', limit: '' };
  const savedOf = (s: Sample, code: string) => s.results.find((r) => r.parameter_code === code && r.replicate === replicate);
  const textOf = (s: Sample, code: string) => cells[at(s.sample_id, code)] ?? resultText(savedOf(s, code));
  const changed = useMemo(() => samples.flatMap((s) => params.flatMap((p) => {
    const text = cells[at(s.sample_id, p.code)], saved = savedOf(s, p.code);
    return text === undefined || text === resultText(saved) ? [] : [{ s, p, text, saved, read: readResult(text) }];
  })), [samples, params, cells, replicate]); // eslint-disable-line react-hooks/exhaustive-deps
  const problems = changed.filter((c) => c.read.state === 'problem' || (c.read.state === 'empty' && c.saved));
  const ready = changed.filter((c) => c.read.state === 'measured' || c.read.state === 'not-detected');
  const replacing = ready.some((c) => c.saved);
  const badLimit = params.find((p) => setupOf(p.code).limit.trim() && !(Number(setupOf(p.code).limit) > 0));

  useEffect(() => {
    dirty(changed.length > 0);
    if (!started.current) return;
    try {
      if (changed.length) sessionStorage.setItem(store(uid), JSON.stringify({ codes, replicate, analyzed, setup, cells }));
      else sessionStorage.removeItem(store(uid));
    } catch { /* Storage is a convenience. */ }
  }, [changed.length, codes, replicate, analyzed, setup, cells, uid, dirty]);

  const put = (next: Cells) => { setPast((old) => [...old.slice(-49), cells]); setCells({ ...cells, ...next }); };
  const undo = () => { const last = past.at(-1); if (last) { setCells(last); setPast(past.slice(0, -1)); } };
  const focus = (r: number, c: number) => {
    const input = table.current?.querySelector<HTMLInputElement>(`[data-cell="${r}-${c}"]`);
    if (!input) return false;
    input.focus(); input.select();
    return true;
  };
  function keys(event: KeyboardEvent<HTMLInputElement>, r: number, c: number) {
    const input = event.currentTarget, whole = input.selectionStart === 0 && input.selectionEnd === input.value.length;
    const move = (dr: number, dc: number) => { if (focus(r + dr, c + dc)) event.preventDefault(); };
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'd') {
      event.preventDefault();
      if (r) put({ [at(samples[r].sample_id, params[c].code)]: textOf(samples[r - 1], params[c].code) });
    } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); undo(); }
    else if (event.key === 'Enter') { event.preventDefault(); focus(r + (event.shiftKey ? -1 : 1), c); }
    else if (event.key === 'ArrowDown') move(1, 0);
    else if (event.key === 'ArrowUp') move(-1, 0);
    else if (event.key === 'ArrowRight' && (whole || input.selectionStart === input.value.length)) move(0, 1);
    else if (event.key === 'ArrowLeft' && (whole || input.selectionEnd === 0)) move(0, -1);
  }
  function paste(event: ClipboardEvent, r: number, c: number) {
    const text = event.clipboardData.getData('text/plain');
    if (!/[\t\n]/.test(text.trim())) return; // One value pastes as usual.
    event.preventDefault();
    const placed = placePaste(text, samples.map((s) => s.code), { r, c }, params.length);
    put(Object.fromEntries(placed.cells.filter((x) => x.text).map((x) => [at(samples[x.r].sample_id, params[x.c].code), x.text])));
    setMessage([
      placed.byLabel ? `${placed.cells.length} cells matched by sample label.` : `${placed.cells.length} cells pasted.`,
      placed.unmatched.length ? `Not in this list, so left out: ${placed.unmatched.slice(0, 8).join(', ')}.` : '',
      placed.repeated.length ? `Label more than once, only the first used: ${placed.repeated.slice(0, 8).join(', ')}.` : '',
    ].filter(Boolean).join(' '));
  }

  async function save() {
    setBusy(true); setMessage(''); setFailed({});
    const entries = ready.map(({ s, p, read, saved }) => {
      const detail = setupOf(p.code);
      return {
        id: s.sample_id, parameter: p.code, replicate, unit: detail.unit, method: detail.method || undefined, instrument: detail.instrument || undefined,
        limit: detail.limit.trim() ? Number(detail.limit) : undefined, analyzed: analyzed || undefined, revision: saved?.revision,
        ...(read.state === 'measured' ? { outcome: 'MEASURED', value: read.value } : { outcome: 'NOT_DETECTED', mark: read.state === 'not-detected' ? read.mark : '' }),
      };
    });
    const errors: Record<string, string> = {}, saved = new Set<string>();
    const groups = [...new Set(entries.map((e) => e.id))];
    try {
      for (let i = 0; i < groups.length; i += 25) {
        const part = groups.slice(i, i + 25);
        const { samples: outcome } = await collectorAction<{ samples: { id: string; error?: string }[] }>({ action: 'lab.results', reason: reason || undefined, entries: entries.filter((e) => part.includes(e.id)) });
        for (const o of outcome) if (o.error) errors[o.id] = o.error; else saved.add(o.id);
      }
    } catch (e) { setMessage(`${saved.size} of ${groups.length} samples were saved. ${problem(e)}`); }
    const sent = new Set(entries.filter((e) => saved.has(e.id)).map((e) => at(e.id, e.parameter)));
    setCells((old) => Object.fromEntries(Object.entries(old).filter(([key]) => !sent.has(key))));
    setPast([]);
    setFailed(errors);
    setBusy(false);
    if (saved.size === groups.length) { setReason(''); done(`Results saved for ${saved.size} ${saved.size === 1 ? 'sample' : 'samples'}.`); }
  }

  if (!samples.length) return <section className="cw-empty"><h2>No samples chosen</h2><p>Choose samples in the list, then press Enter results.</p></section>;
  return (
    <div className="lab-results">
      <fieldset className="lab-measures">
        <legend>Measurements in this run</legend>
        {[...lab.params].sort((a, b) => Number(b.lab) - Number(a.lab)).map((p) => (
          <label key={p.code} className="lab-check"><input type="checkbox" checked={codes.includes(p.code)} onChange={(e) => setCodes(e.target.checked ? [...codes, p.code] : codes.filter((x) => x !== p.code))} /><span>{p.name}</span></label>
        ))}
      </fieldset>
      <div className="lab-form">
        <label>Analyzed (Eastern)<input type="datetime-local" value={analyzed} onChange={(e) => setAnalyzed(e.target.value)} /></label>
        <label>Replicate<select value={replicate} onChange={(e) => setReplicate(Number(e.target.value))}>{[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
      </div>
      {params.length > 0 && (
        <>
          <p className="lab-help">Paste from Excel with the sample label in the first column, and each line finds its own bottle. Write ND, BDL or &lt;0.05 when nothing was detected. It is kept as written.</p>
          <div className="lab-grid" role="region" aria-label="Results to enter" tabIndex={0}>
            <table ref={table}>
              <thead>
                <tr><th scope="col">Sample</th>{params.map((p) => <th scope="col" key={p.code}>{p.name}</th>)}</tr>
                {([['Unit', 'unit'], ['Method', 'method'], ['Instrument', 'instrument'], ['Detection limit', 'limit']] as const).map(([title, field]) => (
                  <tr key={field} className="lab-setup">
                    <th scope="row">{title}</th>
                    {params.map((p) => (
                      <td key={p.code}>
                        {field === 'unit' ? (
                          <select aria-label={`Unit for ${p.name}`} value={setupOf(p.code).unit} onChange={(e) => setSetup({ ...setup, [p.code]: { ...setupOf(p.code), unit: e.target.value } })}>{p.units.map((u) => <option key={u} value={u}>{units[u] ?? u}</option>)}</select>
                        ) : (
                          <input aria-label={`${title} for ${p.name}`} inputMode={field === 'limit' ? 'decimal' : undefined} value={setupOf(p.code)[field]} onChange={(e) => setSetup({ ...setup, [p.code]: { ...setupOf(p.code), [field]: e.target.value } })} />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody>
                {samples.map((s, r) => (
                  <tr key={s.sample_id} data-failed={failed[s.sample_id] ? 'true' : undefined}>
                    <th scope="row">{s.code}<small>{failed[s.sample_id] ?? ([lab.names.siteName(s.site_id), lab.names.eastern(s.collected_at, false)].filter(Boolean).join(' · ') || 'No visit yet')}</small></th>
                    {params.map((p, c) => {
                      const text = textOf(s, p.code), touched = changed.find((x) => x.s === s && x.p === p);
                      const bad = touched && (touched.read.state === 'problem' ? touched.read.message : touched.read.state === 'empty' ? 'Open the sample to remove a saved result.' : '');
                      const negative = readResult(text);
                      return (
                        <td key={p.code} data-tone={bad ? 'error' : touched ? 'changed' : undefined}>
                          <input data-cell={`${r}-${c}`} autoComplete="off" value={text} aria-invalid={bad ? true : undefined} aria-label={`${p.name}, ${s.code}`} title={bad || (touched?.saved ? `Was ${resultText(touched.saved)}` : undefined)}
                            onChange={(e) => put({ [at(s.sample_id, p.code)]: e.target.value })} onKeyDown={(e) => keys(e, r, c)} onPaste={(e) => paste(e, r, c)} onFocus={(e) => e.currentTarget.select()} />
                          {bad ? <small>{bad}</small> : negative.state === 'measured' && negative.value < 0 ? <small>Negative. Kept, but held from the visit.</small> : null}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {replacing && <label className="lab-reason">Why do saved results change?<input value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} /></label>}
      {badLimit && <p role="alert" className="cw-alert">Check the detection limit for {badLimit.name}. Enter a number above zero, or leave it empty.</p>}
      <div className="cw-row lab-foot">
        <button type="button" className="btn btn-primary" disabled={busy || !ready.length || Boolean(badLimit) || (replacing && !reason.trim())} onClick={() => void save()}>{busy ? 'Saving…' : ready.length ? `Save ${ready.length} ${ready.length === 1 ? 'result' : 'results'}` : 'Save results'}</button>
        <button type="button" className="btn" disabled={!past.length} onClick={undo}>Undo</button>
        <span role="status">{message || (problems.length ? `${problems.length} ${problems.length === 1 ? 'cell needs' : 'cells need'} a look. The rest can be saved.` : '')}</span>
      </div>
      {Object.keys(failed).length > 0 && <p role="alert" className="cw-alert">{Object.keys(failed).length} {Object.keys(failed).length === 1 ? 'sample was' : 'samples were'} not saved. The reason is beside each label.</p>}
    </div>
  );
}
export const forgetResults = (uid: string) => { try { sessionStorage.removeItem(store(uid)); } catch { /* Nothing stored. */ } };
