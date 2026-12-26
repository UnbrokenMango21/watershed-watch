'use client';
import {
  asScience,
  reported,
  stageLabels,
  units,
  type Settings,
  type Detail,
  type Reading,
  type Comparison,
  type Science,
} from './model';
import { useEffect, useState } from 'react';
import { collectorAction } from '@/lib/firebase-client';
import { formatEastern } from '@/lib/format';
import { problem } from './model';

export function valueText(row?: Reading) {
  return !row || row.value === '' ? 'Not recorded' : String(row.value) + ' ' + (units[row.unit] || row.unit);
}
const fieldLabels: Record<string, string> = {
  collected: 'Collection time (Eastern)',
  gps_accuracy_m: 'GPS accuracy (m)',
  temp_entered_value: 'Water temperature',
  temp_entered_unit: 'Water temperature unit',
  air_temp_entered_value: 'Air temperature',
  air_temp_entered_unit: 'Air temperature unit',
  field_notes_original: 'Field notes',
  collection_stage: 'Work status',
  data_collected_by: 'Collected by',
};
function summarize(data: Science, config: Settings) {
  const values: Record<string, string> = {};
  for (const [k, v] of Object.entries(data.fields)) {
    if (v == null || v === '' || k.startsWith('mark:')) continue;
    const label = fieldLabels[k] || (k.charAt(0).toUpperCase() + k.slice(1)).replaceAll('_', ' ');
    const raw = String(v);
    values[label] =
      k === 'collection_stage'
        ? stageLabels[raw] || raw
        : k === 'collected'
          ? raw.replace('T', ' ')
          : k.endsWith('_unit')
            ? units[raw] || raw
            : raw;
  }
  for (const p of config.params) {
    const item = data.readings[p.code];
    const mark = reported(data, p.code);
    if (!item && mark) values[p.name] = 'Reported as ' + mark;
    if (item) {
      values[p.name] = valueText(item);
      const info = [
        item.method,
        item.stage === 'LAB' ? 'Lab' : item.stage === 'FIELD' ? 'Field' : item.stage,
        item.analyzed?.replace('T', ' '),
        item.instrument,
        item.notes,
        item.exception,
      ].filter(Boolean);
      if (info.length) values[p.name + ' details'] = info.join(' · ');
    }
  }
  return values;
}
export function History({ detail, config, current }: { detail: Detail; config: Settings; current: Science }) {
  const options = detail.history;
  const [version, setVersion] = useState(detail.draft ? 0 : Math.min(1, options.length - 1));
  const [changesOnly, setChangesOnly] = useState(true);
  const old = options[version];
  if (!old) return <p>No revision has been submitted yet.</p>;
  const previous = summarize(asScience(old.data), config),
    active = summarize(current, config);
  const keys = [...new Set([...Object.keys(active), ...Object.keys(previous)])];
  const changed = keys.filter((k) => active[k] !== previous[k]);
  return (
    <section className="cw-section">
      <h2>Revision history</h2>
      <div className="cw-row cw-history">
        <label>
          Compare with
          <select value={version} onChange={(e) => setVersion(Number(e.target.value))}>
            {options.map((h, i) => (
              <option key={h.number} value={i}>
                Revision {h.number} · {h.submitted.replace('T', ' ')}
              </option>
            ))}
          </select>
        </label>
        {changed.length > 0 && (
          <button
            className="cw-link"
            type="button"
            aria-pressed={changesOnly}
            onClick={() => setChangesOnly((v) => !v)}
          >
            {changesOnly ? 'Show all fields' : 'Show ' + changed.length + ' changes'}
          </button>
        )}
      </div>
      <div className="cw-compare" tabIndex={0} role="region" aria-label="Revision comparison">
        <table>
          <thead>
            <tr>
              <th scope="col">Observation</th>
              <th scope="col">Revision {old.number}</th>
              <th scope="col">{detail.draft ? 'Draft' : 'Current'}</th>
            </tr>
          </thead>
          <tbody>
            {(changed.length && changesOnly ? changed : keys).map((key) => (
              <tr key={key} className={active[key] === previous[key] ? '' : 'cw-changed'}>
                <th scope="row">
                  {key}
                  {active[key] === previous[key] ? null : <span className="cw-changed-tag">Changed</span>}
                </th>
                <td>{previous[key] ?? 'Not recorded'}</td>
                <td>{active[key] ?? 'Not recorded'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

type Entry = { at: string; by: string; revision: number; changes: { field: string; before: unknown; after: unknown }[] };
/** Every saved change to this visit, with the value before and after. */
export function ChangeLog({ id, config }: { id: string; config: Settings }) {
  const [entries, setEntries] = useState<Entry[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    collectorAction<{ entries: Entry[] }>({ action: 'changes', id }).then((r) => live && setEntries(r.entries)).catch((e) => live && setError(problem(e)));
    return () => { live = false; };
  }, [id]);
  const line = ({ field, before, after }: Entry['changes'][number]) => {
    const code = field.startsWith('reading:') ? field.slice(8) : '';
    const show = (value: unknown) => {
      if (value == null || value === '') return 'empty';
      if (code) { const r = value as Reading; return [valueText(r), r.method, r.analyzed?.replace('T', ' '), r.notes].filter(Boolean).join(' · '); }
      return field === 'collection_stage' ? stageLabels[String(value)] ?? String(value) : String(value).replace(/^(\d{4}-\d\d-\d\d)T/, '$1 ');
    };
    const marked = field.startsWith('mark:') ? field.slice(5) : '';
    const name = marked ? (config.params.find((p) => p.code === marked)?.name ?? marked) + ', reported as' : code ? config.params.find((p) => p.code === code)?.name ?? code : fieldLabels[field] ?? (field.charAt(0).toUpperCase() + field.slice(1)).replaceAll('_', ' ');
    return `${name}: ${show(before)} → ${show(after)}`;
  };
  return (
    <section className="cw-section">
      <h2>Changes in the lab workspace</h2>
      {error ? <p role="alert">{error}</p> : !entries ? <p role="status">Opening changes…</p> : !entries.length ? <p>No draft of this visit has been changed on the web yet.</p> : (
        <ol className="cw-changes">
          {entries.map((e, i) => (
            <li key={i}>
              <strong>{e.by}</strong> · {formatEastern(e.at)} · revision {e.revision}
              <ul>{e.changes.map((c) => <li key={c.field}>{line(c)}</li>)}</ul>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function CompareSheet({
  legacy,
  comparison,
  science,
  config,
  apply,
}: {
  legacy: boolean;
  comparison: Comparison;
  science: Science;
  config: Settings;
  apply: (science: Science) => void;
}) {
  const [selection, set] = useState<string[]>([]);
  const { incoming, source } = comparison;
  const [location, hash] = source.split(' · SHA-256 ');
  const rows = config.params
    .filter((p) => incoming.readings[p.code])
    .map((p) => ({
      code: p.code,
      name: p.name,
      old: valueText(science.readings[p.code]),
      next: valueText(incoming.readings[p.code]),
    }));
  if (incoming.temp != null)
    rows.unshift({
      code: 'temp',
      name: 'Water temperature',
      old:
        science.fields.temp_entered_value == null
          ? 'Not recorded'
          : science.fields.temp_entered_value + ' °' + science.fields.temp_entered_unit,
      next: incoming.temp + ' °C',
    });
  if (!legacy && incoming.air != null)
    rows.unshift({
      code: 'air',
      name: 'Air temperature',
      old:
        science.fields.air_temp_entered_value == null
          ? 'Not recorded'
          : science.fields.air_temp_entered_value + ' °' + science.fields.air_temp_entered_unit,
      next: incoming.air + ' °F',
    });
  const changed = rows.filter((row) => row.old !== row.next);
  function merge() {
    const next = structuredClone(science);
    for (const code of selection) {
      if (code === 'temp') {
        next.fields.temp_entered_value = incoming.temp;
        next.fields.temp_entered_unit = 'C';
      } else if (code === 'air') {
        next.fields.air_temp_entered_value = incoming.air;
        next.fields.air_temp_entered_unit = 'F';
      } else next.readings[code] = incoming.readings[code];
    }
    next.fields.revision_note =
      'Compared with ' +
      source +
      '. Updated ' +
      changed
        .filter((r) => selection.includes(r.code))
        .map((r) => r.name)
        .join(', ') +
      '.';
    apply(next);
  }
  return (
    <section className="cw-section">
      <h2>Compare spreadsheet</h2>
      <p>{location}</p>
      <p>
        Blanks leave saved values unchanged. Check the reporting basis, methods and analysis times for
        selected results.
      </p>
      {hash && (
        <details>
          <summary>Workbook fingerprint</summary>
          <code style={{ overflowWrap: 'anywhere' }}>SHA-256 {hash}</code>
        </details>
      )}
      {legacy && incoming.air != null && (
        <p>
          Workbook air temperature · {incoming.air} °F. This older protocol stores air temperature in field
          notes. Check the note before submitting a correction.
        </p>
      )}
      {changed.length ? (
        <>
          <div className="cw-compare" tabIndex={0} role="region" aria-label="Workbook comparison">
            <table>
              <thead>
                <tr>
                  <th scope="col">Use</th>
                  <th scope="col">Parameter</th>
                  <th scope="col">Saved</th>
                  <th scope="col">Spreadsheet</th>
                </tr>
              </thead>
              <tbody>
                {changed.map((r) => (
                  <tr key={r.code}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={'Use ' + r.name}
                        checked={selection.includes(r.code)}
                        onChange={(e) =>
                          set(
                            e.target.checked ? [...selection, r.code] : selection.filter((k) => k !== r.code),
                          )
                        }
                      />
                    </td>
                    <th scope="row">{r.name}</th>
                    <td>{r.old}</td>
                    <td>{r.next}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" className="btn btn-primary" disabled={!selection.length} onClick={merge}>
            Use selected in draft
          </button>
        </>
      ) : (
        <p>No different numeric readings.</p>
      )}
    </section>
  );
}
