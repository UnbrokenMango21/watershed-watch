'use client';

/** One sample: what it is, its results, the visit it belongs to, and everything that ever changed. */
import { useEffect, useState } from 'react';
import { collection, doc, getDocs, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { clientDb, collectorAction } from '@/lib/firebase-client';
import { HOLD_REASONS, labDays, resultText, SAMPLE_KINDS, SAMPLE_STATUS, type Sample } from '@/lib/lab.mjs';
import { problem } from '../collect/model';
import { Dialog } from './Dialog';
import { eastern, type Lab } from './useLab';

type Change = { field: string; before: unknown; after: unknown };
type Entry = { id: string; at: unknown; by: string; action: string; reason: string | null; version: number; changes: Change[] };
const ACTIONS: Record<string, string> = {
  REGISTERED: 'Added', REGISTERED_AND_RECEIVED: 'Added and received', RECEIVED: 'Received', CHANGED: 'Details changed', RESULTS: 'Results entered',
  RESULT_REMOVED: 'Result removed', SENT_TO_VISIT: 'Added to the visit', CANCELLED: 'Cancelled', REOPENED: 'Reopened',
};
const FIELDS: Record<string, string> = {
  code: 'Label', kind: 'Type', submission_id: 'Visit', site_id: 'Site', collected_at: 'Collected', requested: 'Measurements to run', assigned_to: 'Assigned to', batch: 'Batch', due_on: 'Due',
  notes: 'Notes', condition: 'Condition', received_at: 'Received', cancelled_at: 'Cancelled',
};

function describe(change: Change, lab: Lab) {
  const [, code, replicate] = change.field.split(':');
  const name = code ? `${lab.names.parameterName(code)}${replicate !== '1' ? `, replicate ${replicate}` : ''}` : FIELDS[change.field] ?? change.field;
  const show = (value: unknown): string => {
    if (value == null || value === '') return 'empty';
    if (typeof value === 'object' && !Array.isArray(value)) {
      const r = value as { outcome?: string; entered_value?: number; mark?: string; entered_unit_code?: string; method_name?: string; notes?: string; analyzed_at?: string };
      return [r.outcome === 'NOT_DETECTED' ? r.mark : r.outcome === 'NO_RESULT' ? 'no result' : `${r.entered_value} ${lab.names.unitName(r.entered_unit_code ?? '')}`, r.method_name, r.analyzed_at && eastern(r.analyzed_at), r.notes].filter(Boolean).join(' · ');
    }
    if (Array.isArray(value)) return value.length ? value.map((v) => lab.names.parameterName(String(v))).join(', ') : 'empty';
    if (change.field === 'assigned_to') return lab.names.personName(String(value));
    if (change.field === 'site_id') return lab.names.siteName(String(value));
    if (change.field.endsWith('_at')) return eastern(value);
    if (change.field === 'kind') return SAMPLE_KINDS[String(value)] ?? String(value);
    return String(value);
  };
  return change.before == null ? `${name}: ${show(change.after)}` : `${name}: ${show(change.before)} → ${show(change.after)}`;
}

export function SampleDetail({ id, lab, supervisor, close, notify }: { id: string; lab: Lab; supervisor: boolean; close: () => void; notify: (message: string) => void }) {
  const [sample, setSample] = useState<Sample | null>();
  const [history, setHistory] = useState<Entry[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});
  const [codes, setCodes] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [matches, setMatches] = useState<{ id: string; title: string }[]>();
  const [ask, setAsk] = useState<{ kind: 'remove' | 'cancel' | 'none'; result?: string }>();
  const [missing, setMissing] = useState({ code: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const ref = doc(clientDb(), 'labSamples', id);
    const stops = [
      onSnapshot(ref, (d) => setSample(d.exists() ? ({ ...d.data(), sample_id: d.id } as Sample) : null), () => setError('This sample could not be loaded.')),
      onSnapshot(query(collection(ref, 'history'), orderBy('version', 'desc'), limit(100)), (snap) => setHistory(snap.docs.map((d) => ({ ...(d.data() as Omit<Entry, 'id'>), id: d.id })))),
    ];
    return () => stops.forEach((stop) => stop());
  }, [id]);

  async function act(data: object, message: string, after?: () => void) {
    setBusy(true); setError('');
    try { await collectorAction(data); notify(message); after?.(); } catch (e) { setError(problem(e)); } finally { setBusy(false); }
  }
  if (sample === undefined) return <Dialog title="Sample" close={close}><p role="status">Opening…</p>{error && <p role="alert" className="cw-alert">{error}</p>}</Dialog>;
  if (sample === null) return <Dialog title="Sample" close={close}><p>This sample is no longer available.</p></Dialog>;

  const { names } = lab;
  const base = { id, version: sample.version };
  const state = (r: Sample['results'][number]) => (r.hold ? HOLD_REASONS[r.hold] ?? 'Held' : r.visit ? 'In the visit' : r.sent_before ? 'The visit has the earlier value' : 'Not in the visit yet');
  const sendable = sample.results.filter((r) => !r.hold && !r.visit && r.outcome !== 'NO_RESULT');
  const canSend = Boolean(sample.submission_id) && sample.kind === 'SAMPLE' && sample.status !== 'CANCELLED';

  function edit() {
    const s = sample!;
    setForm({ code: s.code, kind: s.kind, submissionId: s.submission_id ?? '', siteId: s.site_id ?? '', collected: eastern(s.collected_at, s.time_known).replace(' ', 'T'), assignedTo: s.assigned_to ?? '', batch: s.batch ?? '', dueOn: s.due_on ?? '', notes: s.notes ?? '', condition: s.condition ?? '' });
    setCodes(s.requested); setReason(''); setMatches(undefined); setEditing(true);
  }
  async function findVisits() {
    setBusy(true); setError('');
    try {
      const site = form.siteId, day = form.collected.slice(0, 10);
      const snap = await getDocs(query(collection(clientDb(), 'submissions'), ...(site ? [where('site_id', '==', site)] : [where('status', '==', 'DRAFT')]), limit(300)));
      const found = snap.docs.map((d) => ({ id: d.id, siteId: d.get('site_id') as string, day: eastern(d.get('desktop_collected_at') ?? d.get('latest_collected_at')).slice(0, 10) })).filter((v) => v.day);
      // Nearest day first. A person still chooses, because a near date is not proof.
      const distance = (v: { day: string }) => (day ? Math.abs(Date.parse(v.day) - Date.parse(day)) : -Date.parse(v.day));
      setMatches(found.sort((a, b) => distance(a) - distance(b)).slice(0, 40).map((v) => ({ id: v.id, title: `${names.siteName(v.siteId)} · ${v.day}` })));
    } catch { setError('Visits could not be loaded. Check your connection and try again.'); } finally { setBusy(false); }
  }
  function saveEdit() {
    const s = sample!;
    const now: Record<string, string> = { code: s.code, kind: s.kind, submissionId: s.submission_id ?? '', siteId: s.site_id ?? '', collected: eastern(s.collected_at, s.time_known).replace(' ', 'T'), assignedTo: s.assigned_to ?? '', batch: s.batch ?? '', dueOn: s.due_on ?? '', notes: s.notes ?? '', condition: s.condition ?? '' };
    const changes: Record<string, unknown> = Object.fromEntries(Object.entries(form).filter(([k, v]) => v !== now[k]).map(([k, v]) => [k, v || null]));
    if (form.submissionId) { delete changes.siteId; delete changes.collected; }
    if (codes.join() !== s.requested.join()) changes.requested = codes;
    if (!Object.keys(changes).length) { setEditing(false); return; }
    void act({ action: 'lab.update', ...base, changes, reason: reason || undefined }, `Sample ${form.code} updated.`, () => setEditing(false));
  }
  const field = (key: string) => ({ value: form[key] ?? '', onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }) });

  return (
    <Dialog title={sample.code} close={close} wide>
      {error && <p role="alert" className="cw-alert">{error}</p>}
      {!editing ? (
        <dl className="lab-facts">
          <div><dt>Status</dt><dd>{SAMPLE_STATUS[sample.status]}{sample.held ? ' · a result is held' : ''}</dd></div>
          <div><dt>Type</dt><dd>{SAMPLE_KINDS[sample.kind]}</dd></div>
          <div><dt>Site and date</dt><dd>{[names.siteName(sample.site_id), eastern(sample.collected_at, sample.time_known)].filter(Boolean).join(' · ') || 'Not known yet'}</dd></div>
          <div><dt>Visit</dt><dd>{sample.submission_id ? <a href={'/collect#' + sample.submission_id}>Open the visit</a> : 'Not matched yet'}</dd></div>
          <div><dt>Received</dt><dd>{sample.received_at ? `${eastern(sample.received_at)} by ${names.personName(sample.received_by)}` : 'Not yet'}{sample.condition ? ` · ${sample.condition}` : ''}</dd></div>
          <div><dt>Days in the lab</dt><dd>{labDays(sample) ?? 'Not received'}</dd></div>
          <div><dt>Assigned to</dt><dd>{names.personName(sample.assigned_to) || 'Nobody'}</dd></div>
          <div><dt>Batch and due date</dt><dd>{[sample.batch, sample.due_on].filter(Boolean).join(' · ') || 'None'}</dd></div>
          <div><dt>Still to run</dt><dd>{sample.outstanding.map(names.parameterName).join(', ') || (sample.requested.length ? 'Nothing' : 'No measurements listed')}</dd></div>
          {sample.notes && <div><dt>Notes</dt><dd>{sample.notes}</dd></div>}
        </dl>
      ) : (
        <div className="lab-form">
          <label>Label<input {...field('code')} maxLength={60} /></label>
          <label>Type<select {...field('kind')}>{Object.entries(SAMPLE_KINDS).map(([k, title]) => <option key={k} value={k}>{title}</option>)}</select></label>
          <label>Assigned to<select {...field('assignedTo')}><option value="">Nobody</option>{lab.people.map((p) => <option key={p.uid} value={p.uid}>{p.name}</option>)}</select></label>
          <label>Batch<input {...field('batch')} maxLength={60} /></label>
          <label>Due<input type="date" {...field('dueOn')} /></label>
          <label>Condition on arrival<input {...field('condition')} maxLength={500} /></label>
          {form.submissionId ? (
            <p className="lab-span">Site and date come from the matched visit. <button type="button" className="cw-link" onClick={() => setForm({ ...form, submissionId: '' })}>Unlink the visit</button></p>
          ) : (
            <>
              <label>Site<select {...field('siteId')}><option value="">Not known yet</option>{lab.sites.filter((s) => s.active || s.id === form.siteId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
              <label>Collected<input {...field('collected')} placeholder="2026-08-20 or 2026-08-20T10:15" /></label>
              <div className="lab-span">
                <button type="button" className="btn" disabled={busy} onClick={() => void findVisits()}>Find the visit</button>
                {matches && (matches.length ? <label>Visits, nearest date first<select value="" onChange={(e) => setForm({ ...form, submissionId: e.target.value })}><option value="">Choose a visit</option>{matches.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}</select></label> : <p>No visits found. Check the site.</p>)}
              </div>
            </>
          )}
          <label className="lab-span">Notes<textarea rows={2} {...field('notes')} maxLength={2000} /></label>
          <fieldset className="lab-measures lab-span"><legend>Measurements to run</legend>{lab.params.map((p) => <label key={p.code} className="lab-check"><input type="checkbox" checked={codes.includes(p.code)} onChange={(e) => setCodes(lab.params.map((x) => x.code).filter((c) => (c === p.code ? e.target.checked : codes.includes(c))))} /><span>{p.name}</span></label>)}</fieldset>
          <label className="lab-span">Why, if the label, site, date or visit changes<input value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} /></label>
        </div>
      )}
      <div className="cw-row">
        {editing ? (
          <>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={saveEdit}>Save details</button>
            <button type="button" className="btn" onClick={() => setEditing(false)}>Cancel</button>
          </>
        ) : sample.status !== 'CANCELLED' ? (
          <>
            {!sample.received_at && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void act({ action: 'lab.receive', ids: [id] }, `Sample ${sample.code} received.`)}>Receive</button>}
            <button type="button" className="btn" onClick={edit}>{sample.submission_id ? 'Edit details' : 'Edit or match a visit'}</button>
            <button type="button" className="btn" onClick={() => { setAsk({ kind: 'none' }); setReason(''); }}>No result for…</button>
            {supervisor && <button type="button" className="btn" onClick={() => { setAsk({ kind: 'cancel' }); setReason(''); }}>Cancel sample</button>}
          </>
        ) : supervisor ? <button type="button" className="btn" onClick={() => { setAsk({ kind: 'cancel' }); setReason(''); }}>Reopen sample</button> : null}
      </div>
      {ask && (
        <form className="lab-ask" onSubmit={(e) => {
          e.preventDefault();
          const finished = () => { setAsk(undefined); setReason(''); setMissing({ code: '', note: '' }); };
          if (ask.kind === 'remove') void act({ action: 'lab.remove', ...base, resultId: ask.result, reason }, 'Result removed. It stays in the history.', finished);
          else if (ask.kind === 'cancel') void act({ action: 'lab.cancel', ...base, cancelled: sample.status !== 'CANCELLED', reason }, sample.status !== 'CANCELLED' ? `Sample ${sample.code} cancelled.` : `Sample ${sample.code} reopened.`, finished);
          else {
            const unit = lab.params.find((p) => p.code === missing.code)!.units[0];
            setBusy(true); setError('');
            collectorAction<{ samples: { error?: string }[] }>({ action: 'lab.results', entries: [{ id, parameter: missing.code, outcome: 'NO_RESULT', unit, notes: missing.note }] })
              .then(({ samples: [outcome] }) => { if (outcome.error) setError(outcome.error); else { notify('Recorded that there is no result.'); finished(); } })
              .catch((x) => setError(problem(x))).finally(() => setBusy(false));
          }
        }}>
          {ask.kind === 'none' ? (
            <>
              <label>Measurement<select required value={missing.code} onChange={(e) => setMissing({ ...missing, code: e.target.value })}><option value="">Choose</option>{lab.params.filter((p) => !sample.results.some((r) => r.parameter_code === p.code)).map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</select></label>
              <label>What happened<input required value={missing.note} maxLength={1000} onChange={(e) => setMissing({ ...missing, note: e.target.value })} /></label>
            </>
          ) : <label>{ask.kind === 'remove' ? 'Why is this result removed?' : 'Why?'}<input required value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} /></label>}
          <button className="btn btn-primary" disabled={busy}>Save</button>
          <button type="button" className="btn" onClick={() => setAsk(undefined)}>Cancel</button>
        </form>
      )}

      <h3>Results</h3>
      {sample.results.length ? (
        <div className="cw-compare" role="region" aria-label="Results" tabIndex={0}>
          <table>
            <thead><tr>{canSend && <th scope="col">Add</th>}<th scope="col">Measurement</th><th scope="col">Result</th><th scope="col">Method and time</th><th scope="col">Where it stands</th><th scope="col">Change</th></tr></thead>
            <tbody>
              {sample.results.map((r) => (
                <tr key={r.result_id}>
                  {canSend && <td>{sendable.includes(r) ? <input type="checkbox" aria-label={`Add ${names.parameterName(r.parameter_code)} replicate ${r.replicate} to the visit`} checked={chosen.includes(r.result_id)} onChange={(e) => setChosen(e.target.checked ? [...chosen.filter((x) => sample.results.find((y) => y.result_id === x)?.parameter_code !== r.parameter_code), r.result_id] : chosen.filter((x) => x !== r.result_id))} /> : null}</td>}
                  <th scope="row">{names.parameterName(r.parameter_code)}{r.replicate > 1 ? <small>Replicate {r.replicate}</small> : null}</th>
                  <td>{resultText(r)} {r.outcome === 'MEASURED' ? names.unitName(r.entered_unit_code) : ''}{r.detection_limit != null ? <small>Limit {r.detection_limit}</small> : null}</td>
                  <td>{[r.method_name, r.instrument_name, eastern(r.analyzed_at)].filter(Boolean).join(' · ') || 'Not recorded'}<small>{names.personName(r.entered_by)}{r.notes ? ` · ${r.notes}` : ''}</small></td>
                  <td>{state(r)}</td>
                  <td>{!r.visit && !r.sent_before && sample.status !== 'CANCELLED' ? <button type="button" className="cw-link" aria-label={`Remove ${names.parameterName(r.parameter_code)} replicate ${r.replicate}`} onClick={() => { setAsk({ kind: 'remove', result: r.result_id }); setReason(''); }}>Remove</button> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p>No results yet.</p>}
      {canSend && sendable.length > 0 && (
        <div className="cw-row">
          <button type="button" className="btn btn-primary" disabled={busy || !chosen.length} onClick={() => void act({ action: 'lab.send', ...base, results: chosen }, 'Added to the visit draft. A supervisor still reviews the visit.', () => setChosen([]))}>Add to the visit{chosen.length ? ` (${chosen.length})` : ''}</button>
          <span>Goes into the visit as a draft. A field reading is never replaced.</span>
        </div>
      )}
      {!sample.submission_id && sample.results.length > 0 && <p>Match this sample to a visit before adding results to it.</p>}

      <h3>History</h3>
      <ol className="lab-history">
        {history.map((h) => (
          <li key={h.id}>
            <strong>{ACTIONS[h.action] ?? h.action}</strong> {eastern(h.at)} · {names.personName(h.by)}
            {h.reason ? <p>“{h.reason}”</p> : null}
            <ul>{h.changes.filter((c) => c.field !== 'cancelled_at').map((c, i) => <li key={i}>{describe(c, lab)}</li>)}</ul>
          </li>
        ))}
      </ol>
    </Dialog>
  );
}
