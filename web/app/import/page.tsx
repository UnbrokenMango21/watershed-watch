'use client';

/**
 * /import: upload a lab spreadsheet (.xlsx or .csv) and turn its rows into ordinary submissions.
 * Reviewer-only. Every step runs on the server (functions importWorkbook -> profile/workbook_import.mjs)
 * with the same engine as scripts/import_workbook.mjs:
 *   1. Read the file: columns and the distinct workbook sites. Nothing is written.
 *   2. A person confirms which catalog site each workbook site is. Nothing is guessed.
 *   3. Check every row. Nothing is written.
 *   4. Import, only when every row passes. The server checks again before writing.
 */
import { useMemo, useState, type ChangeEvent } from 'react';
import AuthGate, { useSession } from '@/components/AuthGate';
import { Notice } from '@/components/ui';
import { explainError } from '@/lib/errors';
import { importAction } from '@/lib/firebase-client';
import { canOpen } from '@/lib/roles.mjs';
import '@/components/site-history.css';
import './import.css';

interface WorkbookSite { key: string; workbookId: string; workbookName: string; rows: number; suggestion: string | null }
interface CatalogSite { siteId: string; name: string; publicName: string | null; code: string | null }
interface ImportResult {
  fileName: string; fileSha256: string; batchId: string; sheet: string; sheets: string[];
  columns: Array<{ header: string; field: string | null }>; columnErrors: string[];
  workbookSites: WorkbookSite[]; catalog: CatalogSite[];
  summary?: { rows: number; ready: number; measurements: number; perSite: Array<{ siteId: string; name: string; count: number }> } | null;
  errors?: string[]; errorCount?: number; warnings?: string[]; warningCount?: number; belowDetectionCount?: number;
  preview?: Array<{ site: string; day: string; readings: string[] }>; existing?: number;
  applied?: { batchId: string; created: number; skipped: number; statuses: Record<string, number> };
}
type Basis = { nitrate: string; phosphate: string };

async function toBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
const messageOf = (error: unknown) => explainError(error, 'The workbook could not be read. Check that the file is the lab workbook (.xlsx or .csv), then try again.');
const FIELD_LABELS: Record<string, string> = {
  site_id: 'Site ID', site_name: 'Site name', date: 'Date', latitude: 'Latitude', longitude: 'Longitude', water_temp_c: 'Water temperature (°C)',
  air_temp_f: 'Air temperature (°F, kept as a note)', weather: 'Weather', test_type: 'Test type', collected_by: 'Collected by',
  review_status: 'Review status', review_comment: 'Review comment',
};

function ImportWorkspace() {
  const { level } = useSession();
  const reviewer = canOpen(level, 'review');
  const [file, setFile] = useState<File | null>(null);
  const [bdlFile, setBdlFile] = useState<File | null>(null);
  const [sheet, setSheet] = useState('');
  const [basis, setBasis] = useState<Basis>({ nitrate: '', phosphate: '' });
  const [siteMap, setSiteMap] = useState<Record<string, string>>({});
  const [inspected, setInspected] = useState<ImportResult | null>(null);
  const [checked, setChecked] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState<'' | 'inspect' | 'check' | 'apply'>('');
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);

  const allMapped = useMemo(() => Boolean(inspected && inspected.workbookSites.length > 0 && inspected.workbookSites.every((s) => siteMap[s.key])), [inspected, siteMap]);
  const basisSet = Boolean(basis.nitrate && basis.phosphate);

  if (!reviewer) return <main className="record-inner"><h1>Supervisor access needed</h1><p>Only a supervisor or admin can import spreadsheets. Ask an admin to change your role on the People page.</p><a href="/">Back to the workspace</a></main>;

  async function payload(mode: 'inspect' | 'check' | 'apply') {
    if (!file) throw new Error('Choose a spreadsheet first.');
    return {
      mode, fileName: file.name, fileBase64: await toBase64(file), sheet: sheet || undefined,
      ...(mode === 'inspect' ? {} : { basis, siteMap, bdlBase64: bdlFile ? await toBase64(bdlFile) : undefined }),
    };
  }
  async function run(mode: 'inspect' | 'check' | 'apply') {
    setBusy(mode); setError(''); setConfirming(false);
    try {
      const result = await importAction<ImportResult>(await payload(mode));
      if (mode === 'inspect') {
        setInspected(result); setChecked(null);
        setSiteMap(Object.fromEntries(result.workbookSites.filter((s) => s.suggestion).map((s) => [s.key, s.suggestion as string])));
        if (!sheet) setSheet(result.sheet);
      } else setChecked(result);
    } catch (e) {
      setError(messageOf(e));
    } finally { setBusy(''); }
  }
  const pick = (setter: (f: File | null) => void, reset = false) => (event: ChangeEvent<HTMLInputElement>) => {
    setter(event.target.files?.[0] ?? null);
    if (reset) { setInspected(null); setChecked(null); setSiteMap({}); setSheet(''); }
    else setChecked(null);
  };
  const ready = checked && checked.errorCount === 0 && (checked.summary?.ready ?? 0) > 0 && !checked.applied;

  return (
    <main className="record-inner import-page">
      <p><a href="/review">Back to the review workspace</a></p>
      <h1>Import a spreadsheet</h1>
      <p className="muted import-lead">
        Use this route for complete historical records. For delayed results, missing analysis times or corrections, use <a href="/collect#import">collector import</a> with shared lab access. Spreadsheet approval labels never replace independent review.
      </p>
      {error ? <Notice kind="error" role="alert">{error}</Notice> : null}

      <ol className="import-steps">
        <li className="import-step" data-done={inspected ? 'true' : undefined}>
          <h2><span className="import-num">1</span>Choose the file</h2>
          <div className="import-row">
            <label className="field"><span className="field-label">Spreadsheet (.xlsx or .csv)</span>
              <input type="file" accept=".xlsx,.csv" onChange={pick(setFile, true)} disabled={Boolean(busy)} />
            </label>
            {inspected && inspected.sheets.length > 1 ? (
              <label className="field"><span className="field-label">Sheet</span>
                <select value={sheet} onChange={(e) => { setSheet(e.target.value); setInspected(null); setChecked(null); }} disabled={Boolean(busy)}>
                  {inspected.sheets.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </label>
            ) : null}
            <button type="button" className="btn btn-primary" disabled={!file || Boolean(busy)} onClick={() => void run('inspect')}>{busy === 'inspect' ? 'Reading…' : inspected ? 'Read again' : 'Read the file'}</button>
          </div>
          {inspected ? (
            <div className="import-columns">
              <p className="field-help">{inspected.fileName} · sheet “{inspected.sheet}” · {inspected.columns.length} columns</p>
              <ul>
                {inspected.columns.map((c, i) => (
                  <li key={`${c.header}-${i}`} data-ok={c.field ? 'true' : 'false'}>
                    <span className="import-col-head">{c.header || '(blank)'}</span>
                    <span className="import-col-field">{c.field ? (FIELD_LABELS[c.field] ?? c.field.replaceAll('_', ' ')) : 'Not recognized'}</span>
                  </li>
                ))}
              </ul>
              {inspected.columnErrors.map((m) => <Notice key={m} kind="error">{m}</Notice>)}
            </div>
          ) : null}
        </li>

        {inspected && inspected.columnErrors.length === 0 ? (
          <li className="import-step" data-done={allMapped ? 'true' : undefined}>
            <h2><span className="import-num">2</span>Confirm the sites</h2>
            <p className="field-help">Names in spreadsheets drift. Tell us which monitoring site each one is. Suggestions are only filled in when the name matches exactly.</p>
            <table className="import-table">
              <thead><tr><th scope="col">In the spreadsheet</th><th scope="col">Rows</th><th scope="col">Monitoring site</th></tr></thead>
              <tbody>
                {inspected.workbookSites.map((s) => (
                  <tr key={s.key}>
                    <th scope="row">{s.workbookName || '(no name)'}<span className="import-sub">ID {s.workbookId || '(none)'}</span></th>
                    <td>{s.rows}</td>
                    <td>
                      <select value={siteMap[s.key] ?? ''} onChange={(e) => { setSiteMap((m) => ({ ...m, [s.key]: e.target.value })); setChecked(null); }} aria-label={`Monitoring site for ${s.workbookName}`}>
                        <option value="">Choose a site…</option>
                        {inspected.catalog.map((c) => <option key={c.siteId} value={c.siteId}>{c.name}{c.publicName ? ` (public: ${c.publicName})` : ''}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <fieldset className="import-basis">
              <legend>How were nutrients reported?</legend>
              <label className="field"><span className="field-label">Nitrate</span>
                <select value={basis.nitrate} onChange={(e) => { setBasis((b) => ({ ...b, nitrate: e.target.value })); setChecked(null); }}>
                  <option value="">Choose…</option><option value="mg-no3-l">mg/L as NO₃ (converted to mg/L as N)</option><option value="mg-n-l">mg/L as N</option>
                </select>
              </label>
              <label className="field"><span className="field-label">Phosphate</span>
                <select value={basis.phosphate} onChange={(e) => { setBasis((b) => ({ ...b, phosphate: e.target.value })); setChecked(null); }}>
                  <option value="">Choose…</option><option value="mg-po4-l">mg/L as PO₄ (converted to mg/L as P)</option><option value="mg-p-l">mg/L as P</option>
                </select>
              </label>
              <label className="field"><span className="field-label">Below-detection sheets (optional)</span>
                <input type="file" accept=".xlsx" onChange={pick(setBdlFile)} />
                <span className="field-help">A workbook with one sheet per site ID, where “BDL” marks results below detection.</span>
              </label>
            </fieldset>
            <button type="button" className="btn btn-primary" disabled={!allMapped || !basisSet || Boolean(busy)} onClick={() => void run('check')}>{busy === 'check' ? 'Checking every row…' : 'Check every row'}</button>
          </li>
        ) : null}

        {checked ? (
          <li className="import-step" data-done={checked.applied ? 'true' : undefined}>
            <h2><span className="import-num">3</span>{checked.errorCount ? 'Fix these first' : checked.applied ? 'Imported' : 'Ready to import'}</h2>
            {checked.summary ? (
              <dl className="import-stats">
                <div><dt>Rows read</dt><dd>{checked.summary.rows}</dd></div>
                <div><dt>Visits ready</dt><dd>{checked.summary.ready}</dd></div>
                <div><dt>Readings</dt><dd>{checked.summary.measurements}</dd></div>
                <div><dt>Below detection</dt><dd>{checked.belowDetectionCount ?? 0}</dd></div>
                <div><dt>Existing visits</dt><dd>{checked.existing ?? 0}</dd></div>
              </dl>
            ) : null}
            {checked.errorCount ? (
              <div className="import-list import-errors" role="alert">
                <p><strong>{checked.errorCount} problem{checked.errorCount === 1 ? '' : 's'}.</strong> Nothing will be saved until all are fixed in the spreadsheet or the site choices above.</p>
                <ul>{checked.errors?.map((m, i) => <li key={i}>{m}</li>)}</ul>
              </div>
            ) : null}
            {checked.summary?.perSite.length ? (
              <ul className="import-persite">{checked.summary.perSite.map((p) => <li key={p.siteId}><strong>{p.name}</strong> {p.count} visit{p.count === 1 ? '' : 's'}</li>)}</ul>
            ) : null}
            {checked.preview?.length ? (
              <details className="import-list"><summary>Preview the first {checked.preview.length} visits</summary>
                <ul>{checked.preview.map((p, i) => <li key={i}><strong>{p.site}</strong>, {p.day}: {p.readings.join(' · ') || 'no readings'}</li>)}</ul>
              </details>
            ) : null}
            {checked.warningCount ? (
              <details className="import-list"><summary>{checked.warningCount} note{checked.warningCount === 1 ? '' : 's'} (rows skipped or kept as notes)</summary>
                <ul>{checked.warnings?.map((m, i) => <li key={i}>{m}</li>)}</ul>
              </details>
            ) : null}
            {checked.applied ? (
              <Notice kind="ok">
                Imported {checked.applied.created} visit{checked.applied.created === 1 ? '' : 's'}{checked.applied.skipped ? ` (${checked.applied.skipped} were already there and were left unchanged)` : ''}.
                Check validation outcomes before reviewing. {Object.entries(checked.applied.statuses).map(([state,count])=>count+' '+state.toLowerCase().replaceAll('_',' ')).join(' · ')}. <a href="/review">Open the review queue</a>
              </Notice>
            ) : ready ? (
              confirming ? (
                <div className="import-confirm" role="group" aria-label="Confirm import">
                  <p>Import <strong>{checked.summary?.ready} visits</strong> with <strong>{checked.summary?.measurements} readings</strong> into the review queue? The server checks every row again and skips existing visits. Incomplete lab results need correction before review.</p>
                  <div className="import-row">
                    <button type="button" className="btn btn-primary" disabled={Boolean(busy)} onClick={() => void run('apply')}>{busy === 'apply' ? 'Importing… this can take a few minutes' : 'Yes, import'}</button>
                    <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => setConfirming(false)}>Cancel</button>
                  </div>
                </div>
              ) : (
                <button type="button" className="btn btn-primary" onClick={() => setConfirming(true)}>Import {checked.summary?.ready} visits</button>
              )
            ) : null}
          </li>
        ) : null}
      </ol>
    </main>
  );
}

export default function ImportPage() {
  return <AuthGate area="review"><ImportWorkspace /></AuthGate>;
}
