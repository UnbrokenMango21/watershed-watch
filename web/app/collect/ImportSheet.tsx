'use client';

import { useState } from 'react';
import { collectorAction } from '@/lib/firebase-client';
import { toCsv } from '@/lib/csvExport.mjs';
import { saveBlob } from '@/lib/saveFile';
import type { Seed } from './useSheet';
import { dayLabel, problem, type Site, type Comparison, type Incoming } from './model';
type Entry = {
  key: string;
  workbookId: string;
  workbookName: string;
  rows: number;
  suggestion: string | null;
};
type Inspection = {
  sheet: string;
  sheets: string[];
  metadata: string[];
  sha: string;
  columns: number;
  skipped: string[];
  count: number;
  errors: string[];
  sites: Entry[];
  fields: { key: string; title: string; required: boolean }[];
  headers: { index: number; title: string; key: string | null }[];
};
type Row = {
  row: number;
  matches: string[];
  siteId: string;
  day: string;
  values: number;
  belowDetection?: string[];
  incoming?: Incoming;
};
type Preview = { records: Row[]; issues: { row: number; message: string; siteId: string | null; day: string | null }[]; empty: number; notices?: string[] };
type FileData = { fileName: string; fileBase64: string };

export function ImportSheet({
  sites,
  go,
  bring,
}: {
  sites: Site[];
  go: (dest: string, c?: Comparison, message?: string) => void;
  /** Opens the sheet with workbook results laid over saved visits as unsaved cells. */
  bring: (seeds: Seed[]) => void;
}) {
  const [file, setFile] = useState<FileData>();
  const [companion, setCompanion] = useState<FileData>();
  const [info, setInfo] = useState<Inspection>();
  /** Column choices a person made, by column number. '' leaves a column out. */
  const [columns, setColumns] = useState<Record<string, string>>({});
  const [matching, setMatching] = useState(false);
  const [kept, setKept] = useState('');
  const [siteMap, setMap] = useState<Record<string, string>>({});
  const [basis, setBasis] = useState({ nitrate: '', phosphate: '' });
  const [preview, setPreview] = useState<Preview>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [selected, select] = useState<number[]>([]);
  const [filter, setFilter] = useState('New visits');
  const [siteFilter, setSite] = useState('');
  function reset() {
    setKept('');
    setPreview(undefined);
    select([]);
    setMessage('');
    setError('');
  }
  async function inspect(input: FileData, sheet?: string, choices: Record<string, string> = {}) {
    reset();
    if (!Object.keys(choices).length) setInfo(undefined);
    setBusy(true);
    try {
      const result = await collectorAction<Inspection>({
        action: 'import',
        mode: 'inspect',
        ...input,
        ...(sheet ? { sheet } : {}),
        columns: choices,
      });
      setInfo(result);
      setColumns(choices);
      if (result.errors.length) setMatching(true);
      setMap(Object.fromEntries(result.sites.map((e) => [e.key, e.suggestion || ''])));
    } catch (e) {
      setError(problem(e));
    } finally {
      setBusy(false);
    }
  }
  function choose(f?: File) {
    if (!f) return;
    reset();
    setInfo(undefined);
    setFile(undefined);
    setCompanion(undefined);
    setBasis({ nitrate: '', phosphate: '' });
    setColumns({});
    setMatching(false);
    setSite('');
    if (f.size > 6 * 1024 * 1024) {
      setError('Choose a spreadsheet under 6 MB.');
      return;
    }
    const reader = new FileReader();
    setBusy(true);
    reader.onload = () => {
      const data = { fileName: f.name, fileBase64: String(reader.result).split(',')[1] };
      setFile(data);
      void inspect(data);
    };
    reader.onerror = () => {
      setError('This browser could not open the file. Close it in Excel if it is open, then choose it again.');
      setBusy(false);
    };
    reader.readAsDataURL(f);
  }
  function chooseCompanion(f?: File) {
    reset();
    setCompanion(undefined);
    if (!f) return;
    if (f.size > 6 * 1024 * 1024) {
      setError('Choose a below-detection workbook under 6 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setCompanion({ fileName: f.name, fileBase64: String(reader.result).split(',')[1] });
    reader.onerror = () => setError('This browser could not open the below-detection workbook. Close it in Excel if it is open, then choose it again.');
    reader.readAsDataURL(f);
  }
  async function run(stage = false) {
    if (!info || !file || busy) return;
    if (
      stage &&
      !confirm(
        'Save ' +
          selected.length +
          ' selected visits as private drafts? No visits will be submitted for review.',
      )
    )
      return;
    setBusy(true);
    setError('');
    setMessage('');
    const request = { action: 'import', ...file, sha: info.sha, sheet: info.sheet, columns, siteMap, basis, ...(companion ? { bdlBase64: companion.fileBase64 } : {}) };
    try {
      if (stage) {
        // The server writes up to 20 visits in one all-or-nothing step, so report exactly how far it got.
        let saved = 0;
        try {
          for (let i = 0; i < selected.length; i += 20) {
            const part = selected.slice(i, i + 20);
            await collectorAction({ ...request, mode: 'stage', selected: part });
            saved += part.length;
            setMessage(saved + ' of ' + selected.length + ' drafts saved…');
          }
        } catch (e) {
          throw Error(saved + ' of ' + selected.length + ' drafts were saved. ' + problem(e));
        }
        setMessage(saved + ' private drafts saved. Open Data to finish them.');
        setPreview(undefined);
      }
      select([]);
      const result = await collectorAction<Preview>({ ...request, mode: 'preview' });
      setPreview(result);
      setFilter(
        result.records.some((r) => !r.matches.length)
          ? 'New visits'
          : result.records.length
            ? 'Existing visits'
            : 'Held rows',
      );
    } catch (e) {
      setError(problem(e));
    } finally {
      setBusy(false);
    }
  }
  /** Every held row as a file, to check against the source or send to whoever made it. */
  function report() {
    const lines = preview!.issues.map((i) => ({ file: file!.fileName, sheet: info!.sheet, row: i.row, site: sites.find((s) => s.id === i.siteId)?.name ?? '', date: i.day ?? '', reason: i.message }));
    saveBlob(new Blob([toCsv(lines, Object.keys(lines[0]), { bom: true })], { type: 'text/csv;charset=utf-8' }), file!.fileName.replace(/\.[^.]+$/, '') + '-held-rows.csv');
  }
  async function keepHeld() {
    if (!info || !file) return;
    setBusy(true);
    setError('');
    try {
      const { kept: added, total } = await collectorAction<{ kept: number; total: number }>({ action: 'import', ...file, sha: info.sha, sheet: info.sheet, columns, siteMap, basis, ...(companion ? { bdlBase64: companion.fileBase64 } : {}), mode: 'hold' });
      setKept(added ? added + ' of ' + total + ' rows are now kept in Lab, Held rows.' : 'These ' + total + ' rows were already kept in Lab, Held rows.');
    } catch (e) {
      setError(problem(e));
    } finally {
      setBusy(false);
    }
  }
  const chosenField = (index: number, key: string | null) => (String(index) in columns ? columns[index] : key ?? 'ask');
  const categories = ['New visits', 'Existing visits', 'Held rows'];
  const records = preview?.records.filter((r) => !siteFilter || r.siteId === siteFilter) ?? [];
  const rows = records.filter((r) => (filter === categories[0] ? !r.matches.length : r.matches.length));
  const count = [
    records.filter((r) => !r.matches.length).length,
    records.filter((r) => r.matches.length).length,
    preview?.issues.length ?? 0,
  ];
  return (
    <div className="cw-import">
      <div className="cw-heading">
        <div>
          <h1>Import a workbook</h1>
          <p>New visits become private drafts. Results for saved visits open in the sheet, where you choose what to keep.</p>
        </div>
      </div>
      <fieldset disabled={busy}>
        <section className="cw-section">
          <div className="cw-row">
            <label>
              Excel or CSV, up to 6 MB
              <input type="file" accept=".xlsx,.csv" onChange={(e) => choose(e.target.files?.[0])} />
            </label>
            {info && file && (
              <label>
                Worksheet
                <select value={info.sheet} onChange={(e) => void inspect(file, e.target.value)}>
                  {info.sheets.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              </label>
            )}
            {info && (
              <p>
                {info.count} rows · {info.columns} mapped columns
              </p>
            )}
          </div>
          {info && info.skipped.length > 0 && <p>Not read from this file: {info.skipped.join(', ')}. Change those in the sheet.</p>}
          {info && info.metadata.length > 0 && (
            <details className="cw-flags">
              <summary>Workbook metadata and open questions</summary>
              {info.metadata.map((line, i) => (
                <div key={i}>{line}</div>
              ))}
            </details>
          )}
          {info && (
            <details className="cw-flags cw-columns" open={matching} onToggle={(e) => setMatching(e.currentTarget.open)}>
              <summary>Columns in this file</summary>
              <p>Each heading is matched to a field. Correct any that are wrong, or leave a column out. Units come from the field, so check them against the heading.</p>
              <div className="cw-grid">
                {info.headers.map((h) => (
                  <label key={h.index}>
                    {h.title}
                    <select
                      aria-label={'Field for ' + h.title}
                      value={chosenField(h.index, h.key)}
                      onChange={(e) => void inspect(file!, info.sheet, { ...columns, [h.index]: e.target.value })}
                    >
                      {chosenField(h.index, h.key) === 'ask' && <option value="ask" disabled>Not recognized. Choose…</option>}
                      <option value="">Leave this column out</option>
                      {info.fields.map((f) => (
                        <option key={f.key} value={f.key}>{f.title}</option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </details>
          )}
          {info?.errors.map((s, i) => (
            <p role="alert" key={i}>
              {s}
            </p>
          ))}
        </section>
        {info && !info.errors.length && (
          <>
            <section className="cw-section">
              <h2>Match monitoring sites</h2>
              <p>
                Verify each match. Leave unconfirmed sites on hold.{' '}
                <a href="/site-locations" target="_blank" rel="noreferrer">
                  Propose a site
                </a>
              </p>
              <div className="cw-grid">
                {info.sites.map((entry) => (
                  <label key={entry.key}>
                    {entry.workbookId} · {entry.workbookName} ({entry.rows})
                    <select
                      value={siteMap[entry.key] || ''}
                      onChange={(e) => {
                        setMap({ ...siteMap, [entry.key]: e.target.value });
                        reset();
                      }}
                    >
                      <option value="">Hold for confirmation</option>
                      {sites.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} · {s.code}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <h3>Reporting basis</h3>
              <p>Check the lab report. A heading in mg/L alone does not identify the chemical basis.</p>
              <div className="cw-grid">
                <label>
                  Nitrate
                  <select
                    aria-label="Nitrate"
                    value={basis.nitrate}
                    onChange={(e) => {
                      setBasis({ ...basis, nitrate: e.target.value });
                      reset();
                    }}
                  >
                    <option value="">Confirm basis…</option>
                    <option value="mg-no3-l">mg/L as NO₃</option>
                    <option value="mg-n-l">mg/L as N</option>
                  </select>
                </label>
                <label>
                  Phosphate
                  <select
                    aria-label="Phosphate"
                    value={basis.phosphate}
                    onChange={(e) => {
                      setBasis({ ...basis, phosphate: e.target.value });
                      reset();
                    }}
                  >
                    <option value="">Confirm basis…</option>
                    <option value="mg-po4-l">mg/L as PO₄</option>
                    <option value="mg-p-l">mg/L as P</option>
                  </select>
                </label>
              </div>
              <h3>Below detection</h3>
              <p>Per-site sheets named by the workbook site ID are read from this file. If those sheets are in a separate workbook, add it here. A blank result marked BDL there is kept as below detection.</p>
              <label>
                Below-detection workbook (optional)
                <input type="file" accept=".xlsx" onChange={(e) => chooseCompanion(e.target.files?.[0])} />
              </label>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!basis.nitrate || !basis.phosphate || !Object.values(siteMap).some(Boolean)}
                onClick={() => void run()}
              >
                Check rows
              </button>
            </section>
          </>
        )}
      </fieldset>
      {message && (
        <p role="status" className="cw-notice">
          {message}
        </p>
      )}
      {busy && <p role="status">Checking the spreadsheet and current visits…</p>}
      {error && (
        <p role="alert" className="cw-alert">
          {error}
        </p>
      )}
      {preview && (
        <section className="cw-results">
          {preview.notices?.length ? (
            <div className="cw-alert" role="status">
              <p>Some cells on the below-detection sheets could not be read. Check them in the source file.</p>
              <ul>
                {preview.notices.map((notice) => (
                  <li key={notice}>{notice}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <p>
            {count[0]} new {count[0] === 1 ? 'visit' : 'visits'}, with {records.filter((r) => !r.matches.length).reduce((n, r) => n + r.values, 0)} readings. {count[1]} already saved. {preview.issues.length} {preview.issues.length === 1 ? 'row is' : 'rows are'} held.{preview.empty ? ` ${preview.empty} ${preview.empty === 1 ? 'row has' : 'rows have'} no measurements and will be left out.` : ''} Nothing is saved until you choose it.
          </p>
          <div className="cw-tabs">
            {categories.map((f, i) => (
              <button
                key={f}
                aria-pressed={filter === f}
                onClick={() => {
                  setFilter(f);
                  select([]);
                }}
              >
                {f} <span>{count[i]}</span>
              </button>
            ))}
          </div>
          {filter === categories[2] ? (
            <>
              <p>These rows stay out of the import, and never stop the others. Check the source before changing a value.</p>
              {preview.issues.length > 0 && (
                <div className="cw-row cw-heldtools">
                  <button className="btn" onClick={report}>Download the list</button>
                  <button className="btn" disabled={busy || Boolean(kept)} onClick={() => void keepHeld()}>Keep for a lab decision</button>
                  {kept && <span role="status">{kept} <a href="/lab#held">Open held rows</a></span>}
                </div>
              )}
              <table>
                <thead>
                  <tr>
                    <th scope="col">Row</th>
                    <th scope="col">Site and date</th>
                    <th scope="col">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.issues.map((issue) => (
                    <tr key={issue.row}>
                      <td>{issue.row}</td>
                      <td>{[sites.find((s) => s.id === issue.siteId)?.name, issue.day].filter(Boolean).join(' · ')}</td>
                      <td>{issue.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : (
            <>
              <div className="cw-row cw-selection">
                <select
                  aria-label="Filter import by site"
                  value={siteFilter}
                  onChange={(e) => {
                    setSite(e.target.value);
                    select([]);
                  }}
                >
                  <option value="">All sites</option>
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                {filter === categories[0] ? (
                  <>
                    <button
                      className="cw-link"
                      onClick={() => select(selected.length ? [] : rows.map((r) => r.row))}
                    >
                      {selected.length ? 'Clear selection' : 'Select all ' + rows.length}
                    </button>
                    <button
                      className="btn btn-primary"
                      disabled={busy || !selected.length}
                      onClick={() => void run(true)}
                    >
                      Save {selected.length || ''} drafts
                    </button>
                  </>
                ) : (
                  <button
                    className="btn btn-primary"
                    disabled={busy || !rows.some((r) => r.incoming)}
                    onClick={() =>
                      bring(
                        rows.flatMap((r) =>
                          r.incoming
                            ? [{ id: r.matches[0], incoming: r.incoming, note: 'Results from ' + file?.fileName + ', ' + info?.sheet + ' row ' + r.row + '.' }]
                            : [],
                        ),
                      )
                    }
                  >
                    Show differences in the sheet
                  </button>
                )}
              </div>
              <div className="cw-compare" role="region" aria-label="Sheet rows" tabIndex={0}>
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Row</th>
                      <th scope="col">Site</th>
                      <th scope="col">Collected</th>
                      <th scope="col">Readings</th>
                      <th scope="col">{filter === categories[0] ? 'Select' : 'Match'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.row}>
                        <td>{r.row}</td>
                        <td>{sites.find((s) => s.id === r.siteId)?.name}</td>
                        <td>{dayLabel(r.day)}</td>
                        <td>{r.values}{r.belowDetection?.length ? `, ${r.belowDetection.length} below detection` : ''}</td>
                        <td>
                          {!r.matches.length ? (
                            <input
                              type="checkbox"
                              aria-label={'Stage row ' + r.row}
                              disabled={busy}
                              checked={selected.includes(r.row)}
                              onChange={(e) =>
                                select(
                                  e.target.checked
                                    ? [...selected, r.row]
                                    : selected.filter((i) => i !== r.row),
                                )
                              }
                            />
                          ) : r.incoming ? (
                            <button
                              className="cw-link"
                              onClick={() =>
                                go(r.matches[0], {
                                  incoming: r.incoming!,
                                  source:
                                    file?.fileName +
                                    ' · ' +
                                    info?.sheet +
                                    ' row ' +
                                    r.row +
                                    ' · SHA-256 ' +
                                    info?.sha,
                                })
                              }
                            >
                              Compare
                            </button>
                          ) : (
                            'Multiple visits'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
