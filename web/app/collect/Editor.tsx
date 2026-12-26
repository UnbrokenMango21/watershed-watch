'use client';
import dynamic from 'next/dynamic';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { clientDb, collectorAction } from '@/lib/firebase-client';
import { Icon } from '@/components/icons';
import { IdentityReveal } from '@/components/IdentityReveal';
import { ESTIMATES_M, notesFor, pastedCoordinates, positionSource, type PositionSource } from '@/lib/position.mjs';
import { Measurements } from './Measurements';
import { ChangeLog, History, CompareSheet, valueText } from './History';
import {
  asScience,
  dayLabel,
  label,
  patch,
  problem,
  reported,
  stageLabels,
  type Settings,
  type Site,
  type Visit,
  type Detail,
  type Comparison,
  type Science,
  type Reading,
} from './model';

const PositionMap = dynamic(() => import('./PositionMap').then((module) => module.PositionMap), { ssr: false });

type Props = {
  id: string;
  sites: Site[];
  config: Settings;
  go: (dest: string, c?: Comparison, message?: string) => void;
  dirty: RefObject<boolean>;
  offline: boolean;
  own: boolean;
  comparison?: Comparison;
  visit?: Visit;
};
const names: Record<string, string> = {
  weather_condition: 'Weather',
  flow_condition: 'Flow',
  precipitation: 'Precipitation',
  water_clarity: 'Water clarity',
  water_color: 'Water color',
};
function VisitLink({ id }: { id: string }) {
  const [result, setResult] = useState<'copied' | 'manual'>();
  useEffect(() => {
    if (result !== 'copied') return;
    const timer = window.setTimeout(() => setResult(undefined), 3500);
    return () => window.clearTimeout(timer);
  }, [result]);
  const url = () => new URL('/collect#' + encodeURIComponent(id), location.origin).href;
  async function copy() {
    try {
      await navigator.clipboard.writeText(url());
      setResult('copied');
    } catch {
      setResult('manual');
    }
  }
  return (
    <div className="cw-visit-link">
      <button type="button" className="cw-link" onClick={copy}>
        <Icon name={result === 'copied' ? 'check' : 'copy'} size={16} />
        <span aria-live="polite">{result === 'copied' ? 'Link copied' : 'Copy visit link'}</span>
      </button>
      {result === 'manual' && (
        <input
          readOnly
          aria-label="Visit link"
          value={url()}
          onFocus={(e) => e.currentTarget.select()}
          onClick={(e) => e.currentTarget.select()}
        />
      )}
    </div>
  );
}

function summaryTime(value: string) {
  const [day, clock] = value.split('T');
  return dayLabel(day) + (clock ? ' at ' + clock.slice(0, 5) + ' Eastern' : ' · time not recorded');
}

function describe(items: Array<string | number | null | undefined>) {
  return [...new Set(items.map((s) => String(s ?? '').trim()).filter(Boolean))].join(' · ');
}

export function Editor({ id, sites, config, go, dirty, offline, own, comparison, visit }: Props) {
  const creating = id === 'new';
  const [detail, setDetail] = useState<Detail>();
  const [siteId, setSiteId] = useState('');
  const [science, setScience] = useState<Science>(asScience());
  const [section, setSection] = useState(comparison ? 'Compare' : 'Visit');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [stale, setStale] = useState(false);
  const [editing, setEditing] = useState(creating);
  const [refresh, setRefresh] = useState(0);
  const [imported, setImported] = useState(false);
  const [placing, setPlacing] = useState(false);
  const confirmation = useRef<HTMLDialogElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const version = useRef('');
  const site = sites.find((s) => s.id === siteId);
  const active = detail?.canEdit ?? creating;
  const writable = active && editing;
  const legacy = detail?.schema === '0.2.0';
  const correction = detail && (detail.number > 1 || !detail.draft);
  const fields = science.fields;
  const stage = String(fields.collection_stage || 'DRAFT');
  const change = (key: string, value: string | number | null) => {
    dirty.current = true;
    setNotice('');
    setScience((old) => ({ ...old, fields: { ...old.fields, [key]: value } }));
  };
  // Chosen here but not yet written: the line in the notes needs the collector's own estimate, which is never filled in for them.
  const [chosenSource, setChosenSource] = useState<PositionSource | null>(null);
  const source = chosenSource ?? positionSource(fields.field_notes_original);
  /** Sets the position and keeps the line in the notes that says where it came from in step with it. */
  const locate = (next: { source?: PositionSource; accuracy?: string | number | null; latitude?: string | number | null; longitude?: string | number | null }) => {
    dirty.current = true;
    setNotice('');
    const from = next.source ?? source;
    setChosenSource(from);
    setScience((old) => {
      // A GPS accuracy is not an estimate, and an estimate is not a GPS accuracy.
      const kept = (from === 'gps') === (source === 'gps') ? old.fields.gps_accuracy_m : null;
      const accuracy = next.accuracy !== undefined ? next.accuracy : kept;
      return {
        ...old,
        fields: {
          ...old.fields,
          latitude: next.latitude !== undefined ? next.latitude : old.fields.latitude,
          longitude: next.longitude !== undefined ? next.longitude : old.fields.longitude,
          gps_accuracy_m: accuracy ?? null,
          field_notes_original: notesFor(old.fields.field_notes_original, from, accuracy),
        },
      };
    });
  };
  const reading = (code: string, row?: Reading) => {
    dirty.current = true;
    setNotice('');
    setScience((old) => {
      const readings = { ...old.readings };
      if (row) readings[code] = row;
      else delete readings[code];
      return { ...old, readings };
    });
  };
  useEffect(() => {
    if (creating || busy) return;
    let cancelled = false,
      serial = 0;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      const key = ++serial;
      try {
        const result = await collectorAction<Detail>({ action: 'open', id });
        if (cancelled || serial !== key) return;
        if (dirty.current) {
          if (result.version !== version.current) setStale(true);
          return;
        }
        if (version.current === result.version) return;
        version.current = result.version;
        const next = asScience(result.data);
        const returned = !result.draft && result.status === 'NEEDS_CORRECTION';
        if (returned) Object.assign(next.fields, { revision_note: null, collection_stage: 'DRAFT' });
        setDetail(result);
        setScience(next);
        setSiteId(result.siteId);
        setChosenSource(null);
        setStale(false);
        setError('');
        setEditing(result.draft || returned);
      } catch (e) {
        if (!cancelled && key === serial) setError(problem(e));
      }
    };
    const reload = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 180);
    };
    void load();
    const revisionId = visit?.desktop_revision_id || visit?.current_revision_id;
    const stop: (() => void)[] = [];
    if (
      revisionId &&
      !visit?.desktop_revision_id &&
      ['DRAFT', 'NEEDS_CORRECTION'].includes(visit?.status || '')
    ) {
      const ref = doc(clientDb(), 'submissions', id, 'revisions', revisionId);
      stop.push(onSnapshot(ref, reload, reload), onSnapshot(collection(ref, 'measurements'), reload, reload));
    }
    return () => {
      cancelled = true;
      clearTimeout(timer);
      stop.forEach((s) => s());
    };
  }, [
    id,
    creating,
    visit?.updated_at?.seconds,
    visit?.updated_at?.nanoseconds,
    visit?.status,
    visit?.desktop_revision_id,
    visit?.current_revision_id,
    dirty,
    refresh,
    busy,
    comparison,
  ]);
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveButton.current?.click();
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);
  function reload() {
    if (dirty.current && !confirm('Discard your unsaved changes and open the latest version?')) return;
    dirty.current = false;
    version.current = '';
    setRefresh((x) => x + 1);
    setNotice('');
    setError('');
  }
  async function save(submit = false) {
    if (busy || offline || stale || !active) return;
    setError('');
    setNotice('');
    try {
      if (!site) throw Error('Choose a monitoring site.');
      if (!fields.collected) throw Error('Enter the collection date.');
      if (source !== 'gps' && !fields.gps_accuracy_m) throw Error('Choose how close the position is, under Sampling location.');
      if (submit && dirty.current) throw Error('Save changes first.');
      if (!creating && !detail) return;
      setBusy(true);
      const changes = patch(science, asScience(detail?.data), creating);
      const request = creating
        ? { action: 'create', siteId, changes }
        : submit
          ? { action: 'submit', id, version: detail!.version }
          : { action: 'save', id, version: detail!.version, changes };
      const result = await collectorAction<{ id: string }>(request);
      dirty.current = false;
      if (creating) {
        go(result.id, undefined, 'Draft saved. Complete the visit before submitting it for review.');
        return;
      }
      if (submit) {
        go('list', undefined, 'Submitted for validation. Check the visit status for the review outcome.');
        return;
      }
      const resultDetail = await collectorAction<Detail>({ action: 'open', id });
      version.current = resultDetail.version;
      setDetail(resultDetail);
      setScience(asScience(resultDetail.data));
      setEditing(resultDetail.draft);
      setNotice('Draft saved');
      setStale(false);
    } catch (e) {
      setError(problem(e));
      if ((e as { code?: string })?.code === 'functions/aborted') setStale(true);
    } finally {
      setBusy(false);
    }
  }
  function field(key: string, title: string, kind = 'text', choices?: string[]) {
    return (
      <label key={key}>
        {title}
        {choices ? (
          <select value={fields[key] ?? ''} onChange={(e) => change(key, e.target.value || null)}>
            <option value="">Choose…</option>
            {choices.map((v) => (
              <option value={v} key={v}>
                {v}
              </option>
            ))}
          </select>
        ) : (
          <input
            type={kind === 'decimal' ? 'text' : kind}
            inputMode={kind === 'decimal' ? 'decimal' : undefined}
            value={fields[key] ?? ''}
            onChange={(e) => change(key, e.target.value || null)}
          />
        )}
      </label>
    );
  }
  function temperature(prefix: string, name: string) {
    const k = prefix + 'temp_entered_unit';
    return (
      <div className="cw-temperature">
        <label>
          {name}
          <input
            inputMode="decimal"
            type="text"
            value={fields[prefix + 'temp_entered_value'] ?? ''}
            placeholder="No result"
            onChange={(e) => {
              change(prefix + 'temp_entered_value', e.target.value || null);
              if (!fields[k]) change(k, 'C');
            }}
          />
        </label>
        <select
          aria-label={name + ' unit'}
          value={fields[k] || 'C'}
          onChange={(e) => change(k, e.target.value)}
        >
          <option value="C">°C</option>
          <option value="F">°F</option>
        </select>
      </div>
    );
  }
  const date = String(fields.collected || '').split('T');
  const origin = () => go('list');
  if (!creating && !detail)
    return (
      <section className="cw-section">
        <button className="cw-link" onClick={origin}>
          Back to observations
        </button>
        {error ? (
          <p role="alert">
            {error}{' '}
            <button className="btn" onClick={reload}>
              Retry
            </button>
          </p>
        ) : (
          <div className="cw-loading" role="status">
            <IdentityReveal />
            Opening visit…
          </div>
        )}
      </section>
    );
  const tabs = [
    ...(comparison && !imported && active ? ['Compare'] : []),
    'Visit',
    'Field readings',
    'Lab and flow',
    'Summary',
    ...(detail ? ['History'] : []),
  ];
  const tab = tabs.includes(section) ? section : 'Visit';
  const stageText = detail
    ? editing && !detail.draft
      ? 'Correction draft'
      : label(detail.status, stage, detail.locked)
    : 'New observation';
  const submitReady =
    detail?.locked &&
    detail.draft &&
    !dirty.current &&
    !busy &&
    !stale &&
    !offline &&
    stage !== 'LAB_PENDING';
  const startCorrection = () => {
    setEditing(true);
    change('collection_stage', 'DRAFT');
    change('revision_note', null);
    setSection('Visit');
  };
  return (
    <div className="cw-editor">
      <div className="cw-breadcrumb">
        <button type="button" className="cw-link cw-back" onClick={origin}>
          <Icon name="back" size={16} />
          Observations
        </button>
        {!creating && <VisitLink id={id} />}
      </div>
      <div className="cw-heading">
        <div>
          <h1>{creating ? 'New observation' : site?.name || 'Observation'}</h1>
          {!creating && (
            <p>
              {dayLabel(date[0])} · {stageText} · Revision{' '}
              {detail!.number + (!detail!.draft && editing ? 1 : 0)}
            </p>
          )}
        </div>
        {active && !editing && tab !== 'Compare' && (
          <button className="btn btn-primary" onClick={startCorrection}>
            Start correction
          </button>
        )}
      </div>
      {detail?.feedback && <p className="cw-notice">Reviewer feedback · {detail.feedback}</p>}
      {detail?.flags?.length ? (
        <details className="cw-flags">
          <summary>Validation findings ({detail.flags.length})</summary>
          <ul>
            {detail.flags.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </details>
      ) : null}
      {!active && (
        <p className="cw-notice">
          This revision is read-only.{' '}
          {detail?.status === 'PENDING_REVIEW'
            ? 'Ask a supervisor to return it if a correction is needed.'
            : ''}{' '}
          {own && <a href="/my-observations">Review messages</a>}
        </p>
      )}
      <label className="cw-compact-tabs cw-sticky">
        Section
        <select
          value={tab}
          onChange={(e) => {
            setSection(e.target.value);
            window.scrollTo(0, 0);
          }}
        >
          {tabs.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <div className="cw-tabs cw-sticky cw-sections" role="group" aria-label="Observation sections">
        {tabs.map((t) => (
          <button
            key={t}
            aria-pressed={t === tab}
            onClick={() => {
              setSection(t);
              window.scrollTo(0, 0);
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="cw-form">
        {tab === 'Compare' && comparison && (
          <CompareSheet
            legacy={legacy}
            comparison={comparison}
            science={science}
            config={config}
            apply={(next) => {
              if (!detail?.draft) next.fields.collection_stage = 'DRAFT';
              setScience(next);
              setEditing(true);
              setImported(true);
              dirty.current = true;
              setSection('Lab and flow');
              setNotice('Check units, method and analysis times. Save to keep this draft.');
            }}
          />
        )}
        {tab === 'History' && detail && <><History detail={detail} config={config} current={science} /><ChangeLog id={id} config={config} /></>}
        {tab === 'Summary' && (
          <section className="cw-section">
            <h2>Review the visit</h2>
            <p>{summaryTime(String(fields.collected || ''))}</p>
            <dl className="cw-summary">
              <div>
                <dt>Collected by</dt>
                <dd>
                  {describe([fields.data_collected_by, fields.collector_organization]) || 'Not recorded'}
                </dd>
              </div>
              <div>
                <dt>Method</dt>
                <dd>
                  {describe([
                    fields.test_type_other || fields.test_type,
                    fields.method_name,
                    fields.instrument_other || fields.instrument_name,
                  ]) || 'Not recorded'}
                </dd>
              </div>
              {Object.keys(config.visuals[detail?.schema || '0.3.0'] || {}).map((k) => (
                <div key={k}>
                  <dt>{names[k]}</dt>
                  <dd>{fields[k] || 'Choose a value'}</dd>
                </div>
              ))}
              {['', 'air_'].map(
                (pre) =>
                  fields[pre + 'temp_entered_value'] != null && (
                    <div key={pre}>
                      <dt>{pre ? 'Air' : 'Water'} temperature</dt>
                      <dd>
                        {fields[pre + 'temp_entered_value']} °{fields[pre + 'temp_entered_unit']}
                      </dd>
                    </div>
                  ),
              )}
              {config.params.map(
                (p) =>
                  !science.readings[p.code] &&
                  reported(science, p.code) && (
                    <div key={'mark-' + p.code}>
                      <dt>{p.name}</dt>
                      <dd>Reported as {reported(science, p.code)}</dd>
                    </div>
                  ),
              )}
              {config.params.map(
                (p) =>
                  science.readings[p.code] && (
                    <div key={p.code}>
                      <dt>{p.name}</dt>
                      <dd>
                        {valueText(science.readings[p.code])}
                        <small>
                          {describe([
                            science.readings[p.code].method,
                            science.readings[p.code].instrument,
                            science.readings[p.code].analyzed &&
                              summaryTime(science.readings[p.code].analyzed!),
                          ])}
                        </small>
                        {science.readings[p.code].notes && <small>{science.readings[p.code].notes}</small>}
                        {science.readings[p.code].exception && (
                          <small>{science.readings[p.code].exception}</small>
                        )}
                      </dd>
                    </div>
                  ),
              )}
            </dl>
            {fields.field_notes_original && <p>{fields.field_notes_original}</p>}
            {fields.revision_note && <p>Revision note · {fields.revision_note}</p>}
            {detail?.source && (
              <p>
                Source · {detail.source.file}, {detail.source.sheet}, row {detail.source.row}
              </p>
            )}
            {writable && (
              <p>
                Only submit when field and laboratory work is complete. A different team member must review
                this revision.
              </p>
            )}
          </section>
        )}
        <fieldset disabled={!writable || busy}>
          {tab === 'Visit' && (
            <>
              <section className="cw-section">
                <h2>Collection details</h2>
                <div className="cw-grid">
                  <label>
                    Monitoring site
                    <select
                      value={siteId}
                      disabled={!creating}
                      onChange={(e) => {
                        setSiteId(e.target.value);
                        dirty.current = true;
                      }}
                    >
                      <option value="">Choose a site</option>
                      {sites.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} · {s.code}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Collection date
                    <input
                      type="date"
                      value={date[0]}
                      onChange={(e) => change('collected', e.target.value + (date[1] ? 'T' + date[1] : ''))}
                    />
                  </label>
                  <label>
                    Time (Eastern, if known)
                    <input
                      type="time"
                      disabled={!date[0]}
                      value={date[1] || ''}
                      onChange={(e) =>
                        change('collected', date[0] + (e.target.value ? 'T' + e.target.value : ''))
                      }
                    />
                  </label>
                  {field('data_collected_by', 'Collected by')}
                  {!legacy && field('collector_organization', 'Organization')}
                  {field('test_type', 'Test type', 'text', config.tests)}
                  {fields.test_type === 'Other' && field('test_type_other', 'Other test type')}
                  {field('method_name', 'Measurement method')}
                  {field('instrument_name', 'Instrument')}
                  {fields.instrument_name === 'Other' && field('instrument_other', 'Other instrument')}
                </div>
                {writable && (
                  <p>
                    Field readings without a method use the visit method when saved. Record discharge and lab
                    methods separately.
                  </p>
                )}
                {correction && writable && (
                  <label className="cw-reason">
                    Reason for revision
                    <textarea
                      value={fields.revision_note || ''}
                      onChange={(e) => change('revision_note', e.target.value)}
                      rows={2}
                      maxLength={1000}
                    />
                  </label>
                )}
              </section>
              <section className="cw-section">
                <h2>Sampling location</h2>
                <p>
                  {detail?.source
                    ? 'Verify the workbook coordinates. Enter the documented location uncertainty in meters. Ask the lab if it was not recorded.'
                    : 'Enter the coordinates from the field, paste them, or choose the spot on a map. The site reference is for comparison only.'}
                </p>
                {site && (
                  <p>
                    Site reference · {site.lat}, {site.lon}
                  </p>
                )}
                <div className="cw-grid">
                  <label>
                    Where the position came from
                    <select
                      value={source}
                      onChange={(e) => locate({ source: e.target.value as PositionSource })}
                    >
                      <option value="gps">GPS reading</option>
                      <option value="typed">Typed in, no GPS reading</option>
                      <option value="map">Placed on a map</option>
                    </select>
                  </label>
                  <label>
                    Latitude
                    <input
                      type="text"
                      inputMode="decimal"
                      value={fields.latitude ?? ''}
                      onChange={(e) => change('latitude', e.target.value || null)}
                      onPaste={(e) => {
                        const pair = pastedCoordinates(e.clipboardData.getData('text'));
                        if (pair) {
                          e.preventDefault();
                          locate(pair);
                        }
                      }}
                    />
                  </label>
                  {field('longitude', 'Longitude', 'decimal')}
                  {source === 'gps' ? (
                    field('gps_accuracy_m', 'Location accuracy (m)', 'decimal')
                  ) : (
                    <label>
                      Within about
                      <select value={fields.gps_accuracy_m ?? ''} onChange={(e) => locate({ accuracy: Number(e.target.value) || null })}>
                        <option value="">Choose…</option>
                        {ESTIMATES_M.map((meters) => (
                          <option key={meters} value={meters}>
                            {meters} m
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
                {writable && site && (
                  <button type="button" className="btn" onClick={() => setPlacing(true)}>
                    Choose on a map
                  </button>
                )}
                {source !== 'gps' && <p>The field notes will say this position was not read by GPS.</p>}
                {placing && site && (
                  <PositionMap
                    start={
                      Number(fields.latitude) && Number(fields.longitude)
                        ? { latitude: Number(fields.latitude), longitude: Number(fields.longitude) }
                        : { latitude: site.lat, longitude: site.lon }
                    }
                    onChoose={(place) => locate({ source: 'map', ...place })}
                    onClose={() => setPlacing(false)}
                  />
                )}
              </section>
              <section className="cw-section">
                <h2>Conditions</h2>
                <p>Choose “Unknown” when the notebook has no entry.</p>
                <div className="cw-grid">
                  {Object.entries(config.visuals[detail?.schema || '0.3.0'] || {}).map(([key, choices]) =>
                    field(key, names[key] || key, 'text', choices),
                  )}
                  {!legacy && field('riparian_buffer', 'Riparian buffer', 'text', config.buffers)}
                </div>
                <label className="cw-reason">
                  Field notes
                  <textarea
                    rows={3}
                    value={fields.field_notes_original || ''}
                    maxLength={5000}
                    onChange={(e) => change('field_notes_original', e.target.value)}
                  />
                </label>
              </section>
            </>
          )}
          {tab === 'Field readings' && (
            <section className="cw-section">
              <h2>Temperature</h2>
              <div className="cw-grid">
                {temperature('', 'Water temperature')}
                {!legacy && temperature('air_', 'Air temperature')}
              </div>
            </section>
          )}
          {(tab === 'Field readings' || tab === 'Lab and flow') && (
            <Measurements
              config={config}
              legacy={legacy}
              science={science}
              edit={reading}
              lab={tab === 'Lab and flow'}
            />
          )}
        </fieldset>
      </div>
      {(writable || error || stale) && (
        <div className="cw-dock">
          {error && (
            <div className="cw-alert" role="alert">
              {error}
            </div>
          )}
          {stale && (
            <div className="cw-alert" role="alert">
              Another device changed this visit. Your entries are still here.{' '}
              <button className="cw-link" onClick={reload}>
                Reload saved visit
              </button>
            </div>
          )}
          {writable && (
            <div className="cw-row">
              <label className="cw-stage">
                Work status
                <select
                  disabled={busy}
                  value={stage}
                  onChange={(e) => change('collection_stage', e.target.value)}
                >
                  {Object.entries(stageLabels).map(([v, n]) => (
                    <option value={v} key={v}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <span role="status">
                {busy
                  ? 'Saving…'
                  : notice ||
                    (dirty.current
                      ? 'Unsaved changes'
                      : detail?.draft && !detail.locked
                        ? 'After the first web save, this visit is read-only on the phone.'
                        : '')}
              </span>
              <button
                ref={saveButton}
                className="btn"
                disabled={busy || offline || stale || (!dirty.current && Boolean(detail?.locked))}
                onClick={() => void save()}
              >
                Save draft
              </button>
              <button
                className="btn btn-primary"
                disabled={busy || offline || stale || (tab === 'Summary' && !submitReady)}
                onClick={() => {
                  if (tab !== 'Summary') {
                    setSection('Summary');
                    window.scrollTo(0, 0);
                  } else confirmation.current?.showModal();
                }}
              >
                {tab === 'Summary' ? 'Submit for review' : 'Review visit'}
              </button>
            </div>
          )}
        </div>
      )}
      <dialog ref={confirmation} aria-labelledby="cw-confirm">
        <h2 id="cw-confirm">Submit this revision?</h2>
        <p>
          {site?.name} · {dayLabel(date[0])}
        </p>
        <p>
          Submitting locks these readings and sends them for validation. Publication requires independent
          approval.
        </p>
        <div className="cw-row">
          <button type="button" className="btn" onClick={() => confirmation.current?.close()}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!submitReady}
            onClick={() => {
              confirmation.current?.close();
              void save(true);
            }}
          >
            Confirm submission
          </button>
        </div>
      </dialog>
    </div>
  );
}
