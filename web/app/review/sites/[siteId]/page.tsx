'use client';

/**
 * /review/sites/[siteId]: every stored submission and revision for one monitoring site, newest
 * collection first. Read-only. Reads run under the reviewer's own credentials and
 * firebase/firestore.rules; corrections stay with the collector as new revisions.
 */
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { Icon } from '@/components/icons';
import { Badge, EmptyState, Notice, StatusBadge } from '@/components/ui';
import { buildExportRows, exportFileName, toCsv, type ExportScope } from '@/lib/csvExport.mjs';
import { fetchSiteHistory, type SiteHistoryResult } from '@/lib/data';
import { downloadText } from '@/lib/download';
import { NOT_RECORDED, formatEasternDate, formatEasternTime, formatNumber, formatUnit, humanizeCode } from '@/lib/format';
import { SITE_HISTORY_MAX_SUBMISSIONS, buildSiteHistoryRows, siteHistorySummary, type KeyReading, type SiteHistoryRow } from '@/lib/siteHistory.mjs';
import '@/components/site-history.css';

function Reading({ reading }: { reading: KeyReading }) {
  // pH carries its own name as its unit; repeating it would read as "pH 7.2 pH".
  const unit = reading.unit && reading.unit !== 'pH' ? ` ${formatUnit(reading.unit)}` : '';
  return (
    <li>
      <span className="reading-label">{reading.label}</span>
      <span className="tabular">{formatNumber(reading.value)}{unit}</span>
      {reading.stage === 'LAB' ? <span className="faint"> (lab)</span> : null}
    </li>
  );
}

function Standing({ row }: { row: SiteHistoryRow }) {
  if (row.standing === 'DRAFT') return <Badge tone="neutral">Unsubmitted draft</Badge>;
  if (row.standing === 'SUPERSEDED') return <Badge tone="neutral">Superseded by a correction</Badge>;
  return <StatusBadge status={row.submissionStatus} />;
}

export default function SiteHistoryPage() {
  const params = useParams<{ siteId: string }>();
  const siteId = typeof params?.siteId === 'string' ? decodeURIComponent(params.siteId) : '';
  const [result, setResult] = useState<SiteHistoryResult | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState('loading');
    try {
      setResult(await fetchSiteHistory(siteId));
      setState('ready');
    } catch {
      setState('error');
    }
  }, [siteId]);
  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => (result ? buildSiteHistoryRows(result.records) : []), [result]);
  const summary = useMemo(() => siteHistorySummary(rows), [rows]);
  const siteName = result?.site?.site_name_display ?? result?.site?.site_code ?? siteId;
  const publicName = result?.site?.site_name_public ?? (result?.site?.site_code ? `Sampling Site ${result.site.site_code}` : null);
  const context = [publicName ? `Public name: ${publicName}` : null, result?.site?.site_code, result?.site?.county ? `${result.site.county} County` : null, result?.site?.watershed_name]
    .filter((part): part is string => Boolean(part && String(part).trim()));

  function download(scope: ExportScope) {
    if (!result) return;
    setDownloadError(null);
    const exportRows = buildExportRows(result.records, { scope });
    if (exportRows.length === 0) {
      setDownloadError(scope === 'approved' ? 'This site has no approved records to download yet.' : 'This site has no records to download.');
      return;
    }
    downloadText(exportFileName({ scope, siteId }), toCsv(exportRows));
  }

  return (
    <div className="record-inner">
      <Link href="/review" className="record-back">
        <Icon name="back" size={15} />
        Review queue
      </Link>
      <header className="record-head">
        <div className="record-titles">
          <div className="record-title-line"><h1>{state === 'loading' && !result ? 'Site history' : `${siteName} history`}</h1></div>
          <p className="record-sub">
            {context.length > 0 ? `${context.join(', ')}. ` : ''}Every submission and revision recorded for this site, newest collection first.
          </p>
        </div>
      </header>

      {state === 'loading' ? <p className="empty-inline" role="status">Loading site history…</p> : null}
      {state === 'error' ? (
        <>
          <Notice kind="error" role="alert">The site history could not be loaded. Check your connection and try again. If it fails again, ask an admin to check your role.</Notice>
          <p><button type="button" className="btn" onClick={() => void load()}><Icon name="refresh" size={15} />Try again</button></p>
        </>
      ) : null}

      {state === 'ready' && result ? (
        <>
          {result.truncated ? (
            <Notice kind="warning">This site has more than {SITE_HISTORY_MAX_SUBMISSIONS} submissions. Only the first {SITE_HISTORY_MAX_SUBMISSIONS} by record ID are shown here; use Data export for the full set.</Notice>
          ) : null}
          {downloadError ? <Notice kind="info">{downloadError}</Notice> : null}
          <div className="site-history-stats">
            <div><span className="metric-label">Submissions</span><span className="metric-value">{summary.submissions}</span></div>
            <div><span className="metric-label">Revisions</span><span className="metric-value">{summary.revisions}</span></div>
            <div><span className="metric-label">Approved</span><span className="metric-value">{summary.approved}</span></div>
            <div><span className="metric-label">Collected</span><span className="metric-value small">{summary.firstCollected ? `${formatEasternDate(summary.firstCollected)} to ${formatEasternDate(summary.lastCollected)}` : NOT_RECORDED}</span></div>
          </div>
          <div className="site-history-actions" style={{ marginBottom: 16 }}>
            <button type="button" className="btn" onClick={() => void load()}><Icon name="refresh" size={15} />Refresh</button>
            <button type="button" className="btn" onClick={() => download('approved')} disabled={rows.length === 0}>Download approved records (CSV)</button>
            <button type="button" className="btn" onClick={() => download('all')} disabled={rows.length === 0}>Download all revisions with status (CSV)</button>
          </div>

          {rows.length === 0 ? (
            <EmptyState icon="inbox" title="No submissions for this site">
              Records appear here after a collector saves an observation at this site and it synchronizes.
            </EmptyState>
          ) : (
            <section className="panel panel-flush">
              <div className="panel-body">
                <div className="table-scroll">
                  <table className="dtable stack-table site-history-table">
                    <caption className="sr-only">All revisions for this site, newest collection first. Values are canonical, exactly as stored.</caption>
                    <thead>
                      <tr>
                        <th scope="col">Collected</th>
                        <th scope="col">Revision</th>
                        <th scope="col">Status</th>
                        <th scope="col">Collector</th>
                        <th scope="col">Key measurements</th>
                        <th scope="col"><span className="sr-only">Record</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(row => (
                        <tr key={row.key}>
                          <th scope="row" className="nowrap">
                            <span className="cell-strong">{formatEasternDate(row.collectedAt, NOT_RECORDED)}</span>
                            <span className="cell-sub">{formatEasternTime(row.collectedAt, '')}</span>
                          </th>
                          <td data-label="Revision" className="nowrap">
                            <span className="cell-strong">{row.revisionNo == null ? 'Revision' : `Rev ${row.revisionNo}`}</span>
                            <span className="cell-sub">{row.submittedAt ? `Submitted ${formatEasternDate(row.submittedAt)}` : 'Not submitted'}</span>
                          </td>
                          <td data-label="Status">
                            <Standing row={row} />
                            {row.collectionStage ? <span className="cell-sub">{humanizeCode(row.collectionStage)}</span> : null}
                          </td>
                          <td data-label="Collector">
                            <span className="cell-strong">{row.collectorName}</span>
                            <span className="cell-sub">
                              {row.collectorVerified ? 'Verified account profile' : 'Name recorded on this revision'}
                              {row.collectorVerified && row.recordedName && row.recordedName !== row.collectorName ? `. Recorded as ${row.recordedName}` : ''}
                            </span>
                          </td>
                          <td data-label="Key measurements">
                            {row.readings.length === 0 ? <span className="faint">No numeric readings recorded</span> : (
                              <ul className="reading-list">{row.readings.map((reading, index) => <Reading key={`${reading.code}-${index}`} reading={reading} />)}</ul>
                            )}
                          </td>
                          <td data-label="Record">
                            <Link className="history-open" href={row.href}>
                              Open record<span className="sr-only">, revision {row.revisionNo ?? ''} collected {formatEasternDate(row.collectedAt, 'on an unrecorded date')}</span>
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}
          <p className="field-help" style={{ marginTop: 12 }}>
            Open record shows the submission with its current revision and its full revision history. Superseded revisions stay on record unchanged.
          </p>
        </>
      ) : null}
    </div>
  );
}
