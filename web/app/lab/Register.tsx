'use client';

/** New samples: from field visits that wait for the lab, or bottles nobody has matched yet. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { clientDb, collectorAction } from '@/lib/firebase-client';
import { SAMPLE_KINDS } from '@/lib/lab.mjs';
import { toDate } from '@/lib/format';
import { problem } from '../collect/model';
import { Dialog } from './Dialog';
import { eastern, type Lab } from './useLab';

type Waiting = { id: string; siteId: string; collected: unknown; at: number };
export function Register({ lab, close, done }: { lab: Lab; close: () => void; done: (message: string) => void }) {
  const [source, setSource] = useState<'visits' | 'labels'>('visits');
  const [visits, setVisits] = useState<Waiting[]>();
  const [picked, setPicked] = useState<string[]>([]);
  const [labels, setLabels] = useState('');
  const [site, setSite] = useState('');
  const [collected, setCollected] = useState('');
  const [kind, setKind] = useState('SAMPLE');
  const [codes, setCodes] = useState<string[]>([]);
  const [batch, setBatch] = useState('');
  const [due, setDue] = useState('');
  const [received, setReceived] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // The same attempt keeps its number, so a retry after a lost connection cannot make the samples twice.
  const request = useRef({ key: '', id: '' });

  useEffect(() => {
    let live = true;
    // Drafts are the visits still open for results. Finished visits take corrections, not new bottles.
    getDocs(query(collection(clientDb(), 'submissions'), where('status', '==', 'DRAFT'), limit(300)))
      .then((snap) => live && setVisits(snap.docs.map((d) => {
        const at = d.get('desktop_collected_at') ?? d.get('latest_collected_at');
        return { id: d.id, siteId: d.get('site_id'), collected: at, at: toDate(at)?.valueOf() ?? 0 };
      }).sort((a, b) => b.at - a.at)))
      .catch(() => live && setError('Open visits could not be loaded. Check your connection.'));
    return () => { live = false; };
  }, []);
  const taken = useMemo(() => new Set(lab.open.map((s) => s.submission_id)), [lab.open]);
  const choices = (visits ?? []).filter((v) => lab.sites.some((s) => s.id === v.siteId));
  const lines = labels.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const samples = source === 'visits' ? picked.map((submissionId) => ({ submissionId })) : lines.map((code) => ({ code, siteId: site || undefined, collected: collected || undefined }));

  async function save() {
    setBusy(true); setError('');
    const body = samples.map((s) => ({ ...s, kind, requested: codes, batch: batch || undefined, dueOn: due || undefined, received }));
    const key = JSON.stringify(body);
    if (request.current.key !== key) request.current = { key, id: crypto.randomUUID() };
    try {
      const { codes: made } = await collectorAction<{ codes: string[] }>({ action: 'lab.register', requestId: request.current.id, samples: body });
      done(`${made.length} ${made.length === 1 ? 'sample' : 'samples'} added: ${made.slice(0, 6).join(', ')}${made.length > 6 ? ' and more' : ''}.`);
    } catch (e) { setError(problem(e)); setBusy(false); }
  }
  return (
    <Dialog title="Add samples" close={close} wide>
      <div className="cw-tabs" role="group" aria-label="Where the samples come from">
        <button type="button" aria-pressed={source === 'visits'} onClick={() => setSource('visits')}>From field visits</button>
        <button type="button" aria-pressed={source === 'labels'} onClick={() => setSource('labels')}>Bottles without a visit</button>
      </div>
      {source === 'visits' ? (
        <div className="lab-pick" role="region" aria-label="Open field visits" tabIndex={0}>
          {!visits && !error ? <p role="status">Opening visits…</p> : null}
          {visits && !choices.length ? <p>No open field visits. Add the bottles by label instead. You can match them to a visit later.</p> : null}
          {choices.map((v) => (
            <label key={v.id} className="lab-check">
              <input type="checkbox" checked={picked.includes(v.id)} disabled={!picked.includes(v.id) && picked.length >= 50} onChange={(e) => setPicked(e.target.checked ? [...picked, v.id] : picked.filter((x) => x !== v.id))} />
              <span>{lab.names.siteName(v.siteId)} · {eastern(v.collected).slice(0, 10)}{taken.has(v.id) ? <em> already has a sample in the lab</em> : null}</span>
            </label>
          ))}
        </div>
      ) : (
        <div className="lab-form">
          <label className="lab-span">Labels, one on each line
            <textarea rows={5} value={labels} onChange={(e) => setLabels(e.target.value)} />
          </label>
          <label>Site, if known
            <select value={site} onChange={(e) => setSite(e.target.value)}><option value="">Not known yet</option>{lab.sites.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </label>
          <label>Collection date, if known<input type="date" value={collected} onChange={(e) => setCollected(e.target.value)} /></label>
        </div>
      )}
      <fieldset className="lab-measures">
        <legend>Measurements to run</legend>
        {[...lab.params].sort((a, b) => Number(b.lab) - Number(a.lab)).map((p) => (
          <label key={p.code} className="lab-check"><input type="checkbox" checked={codes.includes(p.code)} onChange={(e) => setCodes(e.target.checked ? [...codes, p.code] : codes.filter((c) => c !== p.code))} /><span>{p.name}</span></label>
        ))}
      </fieldset>
      <div className="lab-form">
        <label>Type<select value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(SAMPLE_KINDS).map(([k, title]) => <option key={k} value={k}>{title}</option>)}</select></label>
        <label>Batch (optional)<input value={batch} maxLength={60} onChange={(e) => setBatch(e.target.value)} /></label>
        <label>Due (optional)<input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
        <label className="lab-check"><input type="checkbox" checked={received} onChange={(e) => setReceived(e.target.checked)} /><span>Already in the lab</span></label>
      </div>
      {error && <p role="alert" className="cw-alert">{error}</p>}
      <div className="cw-row">
        <button type="button" className="btn btn-primary" disabled={busy || !samples.length || samples.length > 50} onClick={() => void save()}>{busy ? 'Saving…' : samples.length ? `Add ${samples.length} ${samples.length === 1 ? 'sample' : 'samples'}` : 'Add samples'}</button>
        {samples.length > 50 && <span role="status">Add up to 50 at a time.</span>}
      </div>
    </Dialog>
  );
}
