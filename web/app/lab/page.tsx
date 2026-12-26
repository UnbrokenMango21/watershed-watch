'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AuthGate, { useSession } from '@/components/AuthGate';
import { IdentityReveal } from '@/components/IdentityReveal';
import { Icon } from '@/components/icons';
import { collectorAction } from '@/lib/firebase-client';
import { labDays, overdue, sampleRows, SAMPLE_STATUS, type Sample } from '@/lib/lab.mjs';
import { canOpen } from '@/lib/roles.mjs';
import { saveTable } from '@/lib/saveFile';
import { problem } from '../collect/model';
import { Held } from './Held';
import { Register } from './Register';
import { forgetResults, Results } from './Results';
import { SampleDetail } from './SampleDetail';
import { eastern, OPEN_LIMIT, useLab } from './useLab';
import '../collect/collector.css';
import '../collect/sheet.css';
import './lab.css';

const TABS: Record<string, (s: Sample) => boolean> = {
  'All open': (s) => s.open,
  'To receive': (s) => s.status === 'EXPECTED',
  'In the lab': (s) => ['RECEIVED', 'IN_ANALYSIS'].includes(s.status),
  'No visit yet': (s) => s.open && !s.submission_id,
  Finished: (s) => !s.open,
};

function LabWorkspace() {
  const { user, level } = useSession();
  const lab = useLab();
  const { names, loadFinished } = lab;
  const [view, setView] = useState<'samples' | 'results' | 'held'>('samples');
  const [tab, setTab] = useState('All open');
  const [search, setSearch] = useState('');
  const [site, setSite] = useState('');
  const [batch, setBatch] = useState('');
  const [mine, setMine] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [run, setRun] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [shown, setShown] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const unsaved = useRef(false);
  const dirty = useCallback((value: boolean) => { unsaved.current = value; }, []);
  const today = eastern(new Date()).slice(0, 10);

  // The address keeps the open sample and the tab, so a link from a message or a visit lands in the right place.
  useEffect(() => {
    const read = () => {
      const [kind, id = ''] = location.hash.slice(1).split('/');
      if (kind === 'held' || kind === 'results') setView(kind); else setView('samples');
      if (kind === 'mine') setMine(true);
      setShown(kind === 'sample' && /^[\w-]{1,80}$/.test(id) ? id : '');
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const go = (hash: string) => { history.pushState({}, '', location.pathname + (hash ? '#' + hash : '')); };
  useEffect(() => {
    const leaving = (e: BeforeUnloadEvent) => { if (unsaved.current) e.preventDefault(); };
    const out = (e: Event) => { if (unsaved.current && !confirm('Sign out and discard unsaved results?')) e.preventDefault(); else forgetResults(user.uid); };
    window.addEventListener('beforeunload', leaving);
    window.addEventListener('workspace:signout', out);
    return () => { window.removeEventListener('beforeunload', leaving); window.removeEventListener('workspace:signout', out); };
  }, [user.uid]);
  useEffect(() => { if (tab === 'Finished') void loadFinished(); }, [tab, loadFinished]);
  useEffect(() => { setPicked([]); }, [tab, search, site, batch, mine]);

  const all = tab === 'Finished' ? lab.finished : lab.open;
  const batches = useMemo(() => [...new Set(all.map((s) => s.batch).filter((b): b is string => Boolean(b)))].sort(), [all]);
  const matching = (s: Sample) => (!site || s.site_id === site) && (!batch || s.batch === batch) && (!mine || s.assigned_to === user.uid)
    && [s.code, names.siteName(s.site_id), s.batch, eastern(s.collected_at), names.personName(s.assigned_to)].join(' ').toLowerCase().includes(search.trim().toLowerCase());
  const rows = all.filter(TABS[tab]).filter(matching).sort((a, b) => tab === 'Finished' ? 0 : (a.due_on ?? '9999').localeCompare(b.due_on ?? '9999') || a.code.localeCompare(b.code, undefined, { numeric: true }));
  const chosen = rows.filter((s) => picked.includes(s.sample_id));
  const toEnter = chosen.length ? chosen : rows.filter((s) => s.open);
  const late = lab.open.filter((s) => overdue(s, today)).length;

  async function receive() {
    setBusy(true); setError('');
    try {
      const ids = chosen.filter((s) => !s.received_at).map((s) => s.sample_id);
      let changed = 0;
      for (let i = 0; i < ids.length; i += 50) changed += (await collectorAction<{ changed: number }>({ action: 'lab.receive', ids: ids.slice(i, i + 50) })).changed;
      setNotice(`${changed} ${changed === 1 ? 'sample' : 'samples'} received.`); setPicked([]);
    } catch (e) { setError(problem(e)); } finally { setBusy(false); }
  }
  function enter() {
    setRun(toEnter.slice(0, 200).map((s) => s.sample_id)); setView('results'); go('results'); setNotice('');
  }
  function leave(next: 'samples' | 'results' | 'held') {
    if (view === 'results' && next !== 'results' && unsaved.current && !confirm('Leave without saving these results? They stay in this tab until you sign out.')) return;
    unsaved.current = false;
    if (next === 'results' && !run.length) setRun(toEnter.slice(0, 200).map((s) => s.sample_id));
    setView(next); go(next === 'samples' ? '' : next);
  }
  function download(format: 'xlsx' | 'csv') {
    const source = chosen.length ? chosen : rows;
    saveTable({
      rows: sampleRows(source, names), name: `watershed-watch-lab-samples-${today}`, format, sheet: 'Lab samples',
      about: ['Watershed Watch private lab samples', `Created ${new Date().toISOString()} (UTC)`, `${source.length} samples. One line for each result, and one for a sample without results.`, 'Times are US Eastern. Results are exactly as entered, in the unit beside them.', 'An empty result is not zero. The column “reported as” holds marks such as ND.', 'Held results wait for a lab decision. Includes work that nobody has reviewed. Do not publish it.'],
    });
  }

  if (!lab.ready) return <div className="cw"><div className="cw-loading" role="status"><IdentityReveal />{lab.error || 'Opening the lab…'}</div></div>;
  return (
    <div className="cw">
      <main className="cw-main lab" id="cw-main" tabIndex={-1}>
        {(error || lab.error) && <p role="alert" className="cw-alert">{error || lab.error}</p>}
        {notice && <p role="status" className="cw-notice">{notice}</p>}
        <div className="cw-heading">
          <h1>Lab</h1>
          <div className="cw-views" role="group" aria-label="View">
            <button type="button" aria-pressed={view === 'samples'} onClick={() => leave('samples')}>Samples</button>
            <button type="button" aria-pressed={view === 'results'} onClick={() => leave('results')}>Enter results</button>
            <button type="button" aria-pressed={view === 'held'} onClick={() => leave('held')}>Held rows</button>
          </div>
          {view === 'samples' && <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>Add samples</button>}
        </div>
        {view === 'held' ? <Held lab={lab} notify={setNotice} /> : view === 'results' ? (
          <Results uid={user.uid} lab={lab} samples={run.flatMap((id) => lab.open.find((s) => s.sample_id === id) ?? lab.finished.find((s) => s.sample_id === id) ?? [])} dirty={dirty} done={(message) => { unsaved.current = false; setNotice(message); setView('samples'); setRun([]); setPicked([]); go(''); }} />
        ) : (
          <>
            <div className="cw-filters">
              <label className="cw-search"><Icon name="search" size={17} /><input type="search" aria-label="Search samples" placeholder="Search labels, sites or batches" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
              <select aria-label="Site" value={site} onChange={(e) => setSite(e.target.value)}><option value="">All sites</option>{lab.sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
              <select aria-label="Batch" value={batch} onChange={(e) => setBatch(e.target.value)}><option value="">All batches</option>{batches.map((b) => <option key={b}>{b}</option>)}</select>
              <label className="cw-mine"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />Assigned to me</label>
            </div>
            <div className="cw-tabs lab-tabs" role="group" aria-label="Filter by status">
              {Object.entries(TABS).map(([name, test]) => <button type="button" key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>{name}{name === 'Finished' ? null : <span>{lab.open.filter(test).filter(matching).length}</span>}</button>)}
            </div>
            <div className="cw-row lab-actions">
              <button type="button" className="btn" disabled={busy || !chosen.some((s) => !s.received_at)} onClick={() => void receive()}>Receive</button>
              <button type="button" className="btn" disabled={!toEnter.length} onClick={enter}>{chosen.length ? `Enter results for ${chosen.length}` : 'Enter results'}</button>
              <button type="button" className="btn" disabled={!rows.length} onClick={() => download('xlsx')}>Excel</button>
              <button type="button" className="btn" disabled={!rows.length} onClick={() => download('csv')}>CSV</button>
              <span role="status">{chosen.length ? `${chosen.length} selected` : `${rows.length} ${rows.length === 1 ? 'sample' : 'samples'}`}{late && tab !== 'Finished' ? ` · ${late} past the due date` : ''}</span>
            </div>
            {lab.open.length >= OPEN_LIMIT && <p role="status" className="cw-alert">Only the first {OPEN_LIMIT} open samples are shown. Finish or cancel some to see the rest.</p>}
            {rows.length ? (
              <div className="cw-table" role="region" aria-label="Samples" tabIndex={0}>
                <table className="lab-table">
                  <thead><tr>
                    <th scope="col"><input type="checkbox" aria-label="Select all samples shown" checked={chosen.length === rows.length} onChange={(e) => setPicked(e.target.checked ? rows.map((s) => s.sample_id) : [])} /></th>
                    <th scope="col">Sample</th><th scope="col">Site</th><th scope="col">Collected</th><th scope="col">Status</th><th scope="col">Still to run</th><th scope="col">Batch</th><th scope="col">Assigned to</th><th scope="col">Due</th><th scope="col">Days in lab</th>
                  </tr></thead>
                  <tbody>
                    {rows.map((s) => (
                      <tr key={s.sample_id} className={picked.includes(s.sample_id) ? 'cw-picked' : ''}>
                        <td><input type="checkbox" aria-label={`Select ${s.code}`} checked={picked.includes(s.sample_id)} onChange={(e) => setPicked(e.target.checked ? [...picked, s.sample_id] : picked.filter((x) => x !== s.sample_id))} /></td>
                        <td><button type="button" className="lab-open" onClick={() => { setShown(s.sample_id); go('sample/' + s.sample_id); }}>{s.code}</button></td>
                        <td>{names.siteName(s.site_id) || 'Not known yet'}</td>
                        <td>{eastern(s.collected_at, false) || 'Not known yet'}</td>
                        <td>{SAMPLE_STATUS[s.status]}{s.held ? <small>A result is held</small> : null}{!s.submission_id ? <small>No visit yet</small> : null}</td>
                        <td>{s.outstanding.map(names.parameterName).join(', ')}</td>
                        <td>{s.batch}</td>
                        <td>{names.personName(s.assigned_to)}</td>
                        <td data-late={overdue(s, today) || undefined}>{s.due_on}{overdue(s, today) ? <small>Late</small> : null}</td>
                        <td>{labDays(s)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <section className="cw-empty"><h2>{all.length ? 'No matching samples' : tab === 'Finished' ? 'No finished samples yet' : 'No samples yet'}</h2><p>{all.length ? 'Change the filters to see more.' : 'Add samples from field visits, or by the labels on the bottles.'}</p></section>
            )}
            {tab === 'Finished' && lab.more && <button type="button" className="btn" onClick={() => void loadFinished(lab.more)}>Show older samples</button>}
          </>
        )}
      </main>
      {adding && <Register lab={lab} close={() => setAdding(false)} done={(message) => { setAdding(false); setNotice(message); }} />}
      {shown && <SampleDetail key={shown} id={shown} lab={lab} supervisor={canOpen(level, 'review')} close={() => { setShown(''); go(''); }} notify={setNotice} />}
    </div>
  );
}
export default function LabPage() {
  return <AuthGate area="collector" bare><LabWorkspace /></AuthGate>;
}
