'use client';

/**
 * /export: private Excel or CSV download for the lab. Every record is a client read that
 * firebase/firestore.rules allow for lab members, supervisors and administrators. The file is built in
 * the browser; no server route, credential or public surface is involved.
 */
import { collection, getDocs } from 'firebase/firestore';
import { useEffect, useState, type FormEvent } from 'react';
import AuthGate from '@/components/AuthGate';
import { Notice } from '@/components/ui';
import { buildExportRows, EXPORT_COLUMNS } from '@/lib/csvExport.mjs';
import { fetchExportRecords, type ExportProgress } from '@/lib/data';
import { aboutLines, cleanFilter, EMPTY_FILTER, narrowRows, PRESETS, wideRows, type ExportFilter } from '@/lib/exportView.mjs';
import { clientDb } from '@/lib/firebase-client';
import { saveTable } from '@/lib/saveFile';
import './export.css';

const PARAMETERS: [string, string][] = [
  ['WATER_TEMP_C', 'Water temperature'], ['PH', 'pH'], ['DO_MG_L', 'Dissolved oxygen'], ['DO_PERCENT', 'Oxygen saturation'], ['CONDUCTIVITY_US_CM', 'Conductivity'], ['TDS_MG_L', 'Dissolved solids'],
  ['ORP_MV', 'ORP'], ['WATER_DEPTH_M', 'Water depth'], ['DISCHARGE_M3_S', 'Discharge'], ['CHLORIDE_MG_L', 'Chloride'], ['SULFATE_MG_L', 'Sulfate'], ['NITRATE_MG_L', 'Nitrate'], ['PHOSPHATE_MG_L', 'Phosphate'], ['SEDIMENT_MG_L', 'Sediment'],
];
const SAVED = 'ww-export-choices';
type Saved = { name: string; filter: ExportFilter };

function progressText(progress: ExportProgress | null): string {
  if (!progress) return 'Preparing…';
  if (progress.phase === 'submissions') return `Found ${progress.loaded} visits so far…`;
  return `Reading ${progress.loaded} of ${progress.total ?? progress.loaded} visits…`;
}

function ExportWorkspace() {
  const [filter, setFilter] = useState<ExportFilter>(EMPTY_FILTER);
  const [sites, setSites] = useState<{ id: string; name: string }[]>([]);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const change = (next: Partial<ExportFilter>) => { setFilter({ ...filter, ...next }); setMessage(''); };
  const toggle = (list: string[], value: string, on: boolean) => (on ? [...list, value] : list.filter((v) => v !== value));

  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(SAVED) ?? '[]');
      if (Array.isArray(stored)) setSaved(stored.filter((s) => typeof s?.name === 'string').slice(0, 20).map((s) => ({ name: s.name, filter: cleanFilter(s.filter) })));
    } catch { /* Saved choices are a convenience. */ }
    let live = true;
    getDocs(collection(clientDb(), 'siteCatalog'))
      .then((snap) => live && setSites(snap.docs.filter((d) => !/^(TEST|SYN)(?:[-_]|$)/i.test(d.get('site_code') ?? '')).map((d) => ({ id: d.id, name: d.get('site_name_display') || d.get('site_code') || d.id })).sort((a, b) => a.name.localeCompare(b.name))))
      .catch(() => live && setError('The site list could not be loaded. Check your connection and refresh.'));
    return () => { live = false; };
  }, []);
  function remember(next: Saved[]) {
    setSaved(next);
    try { localStorage.setItem(SAVED, JSON.stringify(next)); } catch { setError('This browser does not allow saved choices. The export itself still works.'); }
  }

  async function prepare(event: FormEvent) {
    event.preventDefault();
    if (filter.from && filter.to && filter.from > filter.to) { setError('The first date is after the last date.'); return; }
    setBusy(true); setError(''); setMessage(''); setProgress(null);
    try {
      const records = await fetchExportRecords({ filter, onProgress: setProgress });
      const readings = narrowRows(buildExportRows(records, { scope: filter.scope }), filter);
      if (!readings.length) { setMessage('No records match these choices. Nothing was downloaded.'); return; }
      const rows = filter.layout === 'visits' ? wideRows(readings) : readings;
      const visits = new Set(readings.map((r) => r.submission_id)).size, now = new Date();
      const only = filter.sites.length === 1 ? '-' + (sites.find((s) => s.id === filter.sites[0])?.name ?? 'site').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) : '';
      const file = `watershed-watch-${filter.scope === 'all' ? 'all-records' : 'approved'}${only}-${now.toISOString().slice(0, 10)}`;
      saveTable({
        rows, name: file, format: filter.format, sheet: filter.layout === 'visits' ? 'Visits' : 'Readings',
        columns: filter.layout === 'visits' ? undefined : EXPORT_COLUMNS,
        about: aboutLines({ filter, rows: rows.length, visits, now, siteNames: filter.sites.map((id) => sites.find((s) => s.id === id)?.name ?? id), parameterNames: filter.parameters.map((code) => PARAMETERS.find(([c]) => c === code)?.[1] ?? code) }),
      });
      setMessage(`Downloaded ${rows.length} ${rows.length === 1 ? 'line' : 'lines'} from ${visits} ${visits === 1 ? 'visit' : 'visits'}.`);
    } catch {
      setError('The export did not finish and no partial file was downloaded. Check your connection and try again. If it fails again, ask an admin to check your access.');
    } finally { setBusy(false); setProgress(null); }
  }

  return (
    <main className="export">
      <h1>Export data</h1>
      <p className="muted">Private research data for the project team. Do not share the file outside it.</p>
      <section aria-labelledby="export-start">
        <h2 id="export-start">Start from</h2>
        <ul className="export-presets">
          {PRESETS.map((p) => <li key={p.id}><button type="button" onClick={() => { setFilter(p.filter); setMessage(''); }}>{p.name}</button><span>{p.note}</span></li>)}
          {saved.map((s) => <li key={'mine-' + s.name}><button type="button" onClick={() => { setFilter(s.filter); setMessage(''); }}>{s.name}</button><span>Saved in this browser. <button type="button" onClick={() => remember(saved.filter((x) => x !== s))} aria-label={`Delete ${s.name}`}>Delete</button></span></li>)}
        </ul>
      </section>
      <form onSubmit={prepare} aria-busy={busy}>
        <fieldset disabled={busy}>
          <legend>Records</legend>
          <label className="export-check"><input type="radio" name="scope" checked={filter.scope === 'approved'} onChange={() => change({ scope: 'approved' })} /><span>Approved only</span></label>
          <label className="export-check"><input type="radio" name="scope" checked={filter.scope === 'all'} onChange={() => change({ scope: 'all' })} /><span>Everything, with status. Includes drafts and earlier revisions</span></label>
        </fieldset>
        <fieldset disabled={busy} className="export-dates">
          <legend>Collection dates</legend>
          <label>From<input type="date" value={filter.from} onChange={(e) => change({ from: e.target.value })} /></label>
          <label>To<input type="date" value={filter.to} onChange={(e) => change({ to: e.target.value })} /></label>
        </fieldset>
        <fieldset disabled={busy} className="export-grid">
          <legend>Sites <small>{filter.sites.length ? `${filter.sites.length} chosen` : 'all'}</small></legend>
          {sites.map((s) => <label key={s.id} className="export-check"><input type="checkbox" checked={filter.sites.includes(s.id)} onChange={(e) => change({ sites: toggle(filter.sites, s.id, e.target.checked) })} /><span>{s.name}</span></label>)}
        </fieldset>
        <fieldset disabled={busy} className="export-grid">
          <legend>Measurements <small>{filter.parameters.length ? `${filter.parameters.length} chosen` : 'all'}</small></legend>
          {PARAMETERS.map(([code, title]) => <label key={code} className="export-check"><input type="checkbox" checked={filter.parameters.includes(code)} onChange={(e) => change({ parameters: toggle(filter.parameters, code, e.target.checked) })} /><span>{title}</span></label>)}
        </fieldset>
        <fieldset disabled={busy} className="export-dates">
          <legend>File</legend>
          <label>Layout<select value={filter.layout} onChange={(e) => change({ layout: e.target.value === 'readings' ? 'readings' : 'visits' })}><option value="visits">One line for each visit</option><option value="readings">One line for each reading</option></select></label>
          <label>Format<select value={filter.format} onChange={(e) => change({ format: e.target.value === 'csv' ? 'csv' : 'xlsx' })}><option value="xlsx">Excel, with an explanation sheet</option><option value="csv">CSV</option></select></label>
        </fieldset>
        {error ? <Notice kind="error" role="alert">{error}</Notice> : null}
        {message ? <Notice kind="ok">{message}</Notice> : null}
        <div className="export-actions">
          <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>{busy ? 'Preparing…' : 'Download'}</button>
          {busy ? <span role="status">{progressText(progress)}</span> : (
            <span className="export-save">
              <label>Name for these choices<input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label>
              <button type="button" className="btn" disabled={!name.trim()} onClick={() => { remember([...saved.filter((s) => s.name !== name.trim()), { name: name.trim(), filter }]); setName(''); }}>Save choices</button>
            </span>
          )}
        </div>
      </form>
    </main>
  );
}
export default function ExportPage() {
  return <AuthGate area="collector"><ExportWorkspace /></AuthGate>;
}
