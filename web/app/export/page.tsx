'use client';

/**
 * /export: private CSV download for supervisors. Reviewer-only: AuthGate admits only an active
 * QC_REVIEWER or ADMIN here, and every record is a client read that firebase/firestore.rules allow
 * only for that same server-owned role and active profile. The file is built in the browser; no
 * server route, credential or public surface is involved.
 */
import { collection, getDocs } from 'firebase/firestore';
import { useEffect, useState, type FormEvent } from 'react';

import AuthGate, { useSession } from '@/components/AuthGate';
import { Notice } from '@/components/ui';
import { EXPORT_COLUMNS, buildExportRows, exportFileName, toCsv, type ExportScope } from '@/lib/csvExport.mjs';
import { fetchExportRecords, type ExportProgress } from '@/lib/data';
import { downloadText } from '@/lib/download';
import { clientDb } from '@/lib/firebase-client';
import '@/components/site-history.css';

interface SiteOption { id: string; name: string }

function progressText(progress: ExportProgress | null): string {
  if (!progress) return 'Preparing…';
  if (progress.phase === 'submissions') return `Found ${progress.loaded} submissions so far…`;
  return `Reading records: ${progress.loaded} of ${progress.total ?? progress.loaded} submissions…`;
}

function ExportWorkspace() {
  const { role } = useSession();
  const reviewer = role === 'QC_REVIEWER' || role === 'ADMIN';
  const [scope, setScope] = useState<ExportScope>('approved');
  const [siteId, setSiteId] = useState('');
  const [sites, setSites] = useState<SiteOption[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!reviewer) return;
    let active = true;
    getDocs(collection(clientDb(), 'siteCatalog'))
      .then(snapshot => {
        if (!active) return;
        setSites(snapshot.docs
          .map(document => {
            const data = document.data() as { site_name_display?: string; site_code?: string };
            return { id: document.id, name: data.site_name_display || data.site_code || document.id };
          })
          .sort((a, b) => a.name.localeCompare(b.name)));
      })
      .catch(() => { if (active) setSites([]); });
    return () => { active = false; };
  }, [reviewer]);

  if (!reviewer) {
    return <main className="record-inner"><h1>Supervisor access needed</h1><p>Only a supervisor or admin can download research records. Ask an admin to change your role on the People page.</p><a href="/">Back to the workspace</a></main>;
  }

  async function prepare(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError(''); setMessage(''); setProgress(null);
    try {
      const records = await fetchExportRecords({ scope, siteId, onProgress: setProgress });
      const rows = buildExportRows(records, { scope });
      if (rows.length === 0) {
        setMessage(scope === 'approved' ? 'No approved records match this selection yet. Nothing was downloaded.' : 'No records match this selection. Nothing was downloaded.');
        return;
      }
      const fileName = exportFileName({ scope, siteId });
      downloadText(fileName, toCsv(rows));
      const submissions = new Set(rows.map(row => row.submission_id)).size;
      setMessage(`Downloaded ${fileName} with ${rows.length} rows from ${submissions} submission${submissions === 1 ? '' : 's'}.`);
    } catch {
      setError('The export could not be completed. No partial file was downloaded. Your reviewer access may have changed, or the connection dropped. Try again in a moment.');
    } finally {
      setBusy(false); setProgress(null);
    }
  }

  return (
    <main className="record-inner" style={{ maxWidth: 1000, margin: '0 auto', overflow: 'auto' }}>
      <p><a href="/review">Back to the review workspace</a></p>
      <h1>Data export</h1>
      <p className="muted" style={{ maxWidth: '68ch' }}>
        Download observation records as a CSV file for analysis. This file is private research data for the project team.
        Keep it within the project and do not post or share it publicly.
      </p>
      {error ? <Notice kind="error" role="alert">{error}</Notice> : null}
      {message ? <Notice kind="ok">{message}</Notice> : null}
      <form className="export-form" onSubmit={prepare} aria-busy={busy}>
        <fieldset disabled={busy}>
          <legend>Records</legend>
          <label className="radio-row">
            <input type="radio" name="scope" value="approved" checked={scope === 'approved'} onChange={() => setScope('approved')} />
            <span><strong>Approved records only</strong><br /><span className="field-help">The current revision of each submission a reviewer approved. Approval and publication are tracked separately.</span></span>
          </label>
          <label className="radio-row">
            <input type="radio" name="scope" value="all" checked={scope === 'all'} onChange={() => setScope('all')} />
            <span><strong>All records with status</strong><br /><span className="field-help">Every stored revision, including drafts, superseded revisions and records still in review. Use the status columns to filter.</span></span>
          </label>
        </fieldset>
        <label className="field">
          <span className="field-label">Site</span>
          <select value={siteId} onChange={event => setSiteId(event.target.value)} disabled={busy}>
            <option value="">All sites</option>
            {(sites ?? []).map(site => <option key={site.id} value={site.id}>{site.name}</option>)}
          </select>
          {sites !== null && sites.length === 0 ? <span className="field-help">The site list is unavailable. You can still export all sites.</span> : null}
        </label>
        <div>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Preparing…' : 'Prepare CSV download'}</button>
        </div>
        {busy ? <p role="status" aria-live="polite">{progressText(progress)}</p> : null}
      </form>

      <section className="panel" style={{ marginTop: 24 }}>
        <div className="panel-head"><h2 className="panel-title">What the file contains</h2></div>
        <div className="panel-body">
          <p>
            One row per reading: water temperature from the revision, then each stored measurement. Each row has the canonical
            value and unit, the value and unit exactly as entered, and the analysis stage and time where they were recorded.
            A revision with no readings still has one row. Values are written as stored and are never converted or rounded.
          </p>
          <p>
            Times are in UTC, with the collection time also in Eastern time. Collector name columns show the verified profile
            name and the name recorded on the revision, as the console shows them. Text cells that start with =, +, - or @
            are prefixed with an apostrophe so spreadsheets do not run them as formulas.
          </p>
          <p>Not included: collector and reviewer account IDs, reviewer comments, free-text notes and discussion messages.</p>
          <p className="export-columns"><strong>Columns:</strong> {EXPORT_COLUMNS.join(', ')}</p>
        </div>
      </section>
    </main>
  );
}

export default function ExportPage() {
  return <AuthGate area="review"><ExportWorkspace /></AuthGate>;
}
