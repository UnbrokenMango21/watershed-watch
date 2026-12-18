'use client';

import { useEffect, useRef, useState } from 'react';
import { valueText } from './History';
import { collectorAction } from '@/lib/firebase-client';
import { toCsv, type ExportRow } from '@/lib/csvExport.mjs';
import { dayLabel, label, problem, type Detail, type Settings, type Site, type Reading } from './model';

// Keep exports private and narrow. No account ids, notes, free-text comments, or coordinates.
function download(records: Detail[], sites: Map<string, Site>) {
  const rows: ExportRow[] = [];
  for (const { id, data, siteId, number, status, draft, source } of records) {
    const common = {
      visit: id,
      site: sites.get(siteId)?.name || '',
      collected_eastern: data.collected,
      revision: number,
      status: draft ? 'DRAFT' : status,
      work_stage: String(data.collection_stage ?? ''),
      source_sheet: source?.sheet ?? null,
      source_row: source?.row ?? null,
    };
    const readings: Array<[string, Reading]> = Object.entries(data.readings);
    for (const prefix of ['', 'air_']) {
      const value = data[prefix + 'temp_entered_value'];
      if (typeof value === 'number')
        readings.unshift([
          prefix ? 'AIR_TEMPERATURE' : 'WATER_TEMPERATURE',
          { value, unit: String(data[prefix + 'temp_entered_unit']) },
        ]);
    }
    if (!readings.length) readings.push(['', { value: '', unit: '' }]);
    for (const [parameter, r] of readings)
      rows.push({
        ...common,
        parameter,
        entered_value: r.value,
        entered_unit: r.unit,
        analysis_stage: r.stage || '',
        analyzed_eastern: r.analyzed || '',
        method: r.method || '',
        instrument: r.instrument || '',
      });
  }
  const file = new Blob([toCsv(rows, Object.keys(rows[0]), { bom: true })], {
    type: 'text/csv;charset=utf-8',
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = 'watershed-private-visits.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

type Action = 'csv' | 'pending' | 'time' | 'submit';
const actions: Record<Action, { title: string; verb: string; hint: string }> = {
  csv: {
    title: 'Export readings',
    verb: 'Download CSV',
    hint: 'Keep this file in approved lab storage. It includes private site names, visit IDs, entered values, units, methods and analysis times. Each row represents a reading.',
  },
  pending: {
    title: 'Mark as awaiting lab',
    verb: 'Update drafts',
    hint: 'Only saved web drafts will change. This action will keep them out of review while results are pending.',
  },
  time: {
    title: 'Fill missing analysis times',
    verb: 'Save times',
    hint: 'Use only when the lab report confirms the same analysis time for all selected results. Recorded times and readings are preserved.',
  },
  submit: {
    title: 'Submit ready drafts',
    verb: 'Submit for review',
    hint: 'Check each visit first. Only drafts explicitly marked Ready for review can be submitted together. The server validates each draft and a separate reviewer decides it.',
  },
};
type Item = { id: string; detail?: Detail; error?: string };
export function Batch({
  ids,
  sites,
  config,
  close,
}: {
  ids: string[];
  sites: Map<string, Site>;
  config: Settings;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [action, choose] = useState<Action>('csv');
  const [parameter, setParam] = useState('');
  const [time, setTime] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcomes, setOutcomes] = useState<Record<string, string>>();
  const [error, setError] = useState('');
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    let current = true;
    async function load() {
      const next: Item[] = [];
      for (let i = 0; i < ids.length && current; i += 4) {
        next.push(
          ...(await Promise.all(
            ids.slice(i, i + 4).map(async (id) => {
              try {
                return { id, detail: await collectorAction<Detail>({ action: 'open', id }) };
              } catch (e) {
                return { id, error: problem(e) };
              }
            }),
          )),
        );
      }
      if (current) setItems(next);
    }
    void load();
    return () => {
      current = false;
      modal.close();
    };
  }, [ids]);
  const loading = !items.length;
  function hold({ detail: d, error }: Item) {
    if (!d) return error || 'Unavailable';
    if (action === 'csv') return '';
    if (!d.canEdit || !d.draft || !d.locked) return 'Open and save a web draft first';
    const stage = d.data.collection_stage;
    if (action === 'submit' && stage !== 'READY_FOR_REVIEW') return 'Not marked ready';
    if (action === 'pending' && stage === 'LAB_PENDING') return 'Already waiting for results';
    if (action === 'time') {
      const reading = d.data.readings[parameter];
      if (!parameter) return 'Choose a result';
      if (!reading || reading.stage !== 'LAB') return 'No lab result';
      if (reading.analyzed) return 'Time already recorded';
    }
    return '';
  }
  const ready = items.filter((i) => !hold(i)).map((i) => i.detail!);
  async function apply() {
    if (busy || outcomes || !ready.length) return;
    setError('');
    if (action === 'csv') {
      download(ready, sites);
      return;
    }
    if (action === 'time' && !time) return;
    if (
      !confirm(
        actions[action].verb +
          ' for ' +
          ready.length +
          ' of ' +
          ids.length +
          ' visits? Skipped visits will stay unchanged.',
      )
    )
      return;
    setBusy(true);
    const results: Record<string, string> = {};
    try {
      for (const d of ready) {
        const identity = { id: d.id, version: d.version };
        const changes =
          action === 'time'
            ? { readings: { [parameter]: { ...d.data.readings[parameter], analyzed: time } } }
            : { collection_stage: 'LAB_PENDING' };
        try {
          await collectorAction(
            action === 'submit'
              ? { ...identity, action: 'submit' }
              : { ...identity, action: 'save', changes },
          );
          results[d.id] = action === 'submit' ? 'Submitted for validation' : 'Saved';
        } catch (e) {
          results[d.id] = problem(e);
        }
        setOutcomes({ ...results });
      }
    } catch (e) {
      setError(problem(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      className="cw-batch"
      ref={dialog}
      aria-labelledby="batch-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <h2 id="batch-heading">Selected visits</h2>
      <fieldset disabled={busy || !!outcomes}>
        <div className="cw-grid">
          <label>
            Action
            <select value={action} onChange={(e) => choose(e.target.value as Action)}>
              {Object.entries(actions).map(([k, a]) => (
                <option key={k} value={k}>
                  {a.title}
                </option>
              ))}
            </select>
          </label>
          {action === 'time' && (
            <>
              <label>
                Lab result
                <select value={parameter} onChange={(e) => setParam(e.target.value)}>
                  <option value="">Choose a result</option>
                  {config.params
                    .filter((p) => p.lab)
                    .map((p) => (
                      <option value={p.code} key={p.code}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Analyzed (Eastern)
                <input type="datetime-local" value={time} onChange={(e) => setTime(e.target.value)} />
              </label>
            </>
          )}
        </div>
        <p>{actions[action].hint}</p>
      </fieldset>
      {loading ? (
        <p role="status">Checking selected visits…</p>
      ) : (
        <>
          <div className="cw-compare" tabIndex={0} role="region" aria-label="Selected records">
            <table>
              <thead>
                <tr>
                  <th scope="col">Site</th>
                  <th scope="col">Collected</th>
                  <th scope="col">Status</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id}>
                    <th scope="row">{i.detail ? sites.get(i.detail.siteId)?.name : 'Unavailable'}</th>
                    <td>{i.detail ? dayLabel(i.detail.data.collected) : ''}</td>
                    <td>
                      {i.detail
                        ? label(i.detail.status, String(i.detail.data.collection_stage), i.detail.locked)
                        : ''}
                    </td>
                    <td>
                      {outcomes?.[i.id] ||
                        hold(i) ||
                        (busy
                          ? 'Pending'
                          : action === 'csv'
                            ? 'Export'
                            : action === 'time'
                              ? valueText(i.detail?.data.readings[parameter])
                              : 'Include')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p role="status">
            {outcomes
              ? Object.keys(outcomes).length +
                ' of ' +
                ready.length +
                ' processed. Check the result for each visit.'
              : ready.length + ' of ' + ids.length + ' included'}
          </p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="cw-row">
        <button className="btn" disabled={busy} onClick={close}>
          {outcomes ? 'Done' : 'Close'}
        </button>
        {!outcomes && (
          <button
            className="btn btn-primary"
            disabled={busy || !ready.length || (action === 'time' && !time)}
            onClick={() => void apply()}
          >
            {actions[action].verb}
          </button>
        )}
      </div>
    </dialog>
  );
}
