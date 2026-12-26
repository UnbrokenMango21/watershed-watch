'use client';
import { useState } from 'react';
import { reported, units, type Reading, type Science, type Param, type Settings } from './model';

type Edit = (code: string, row?: Reading) => void;
function FlowCalculator({ apply, close }: { apply: (row: Reading) => void; close: () => void }) {
  const [sections, setSections] = useState([{ area: '', speed: '' }]);
  const valid = sections.every(
    (r) =>
      [r.area, r.speed].every((x) => x.trim() !== '' && Number.isFinite(Number(x)) && Number(x) >= 0) &&
      Number(r.area) > 0,
  );
  const total = sections.reduce((sum, r) => sum + Number(r.area) * Number(r.speed), 0);
  return (
    <div className="cw-calc">
      <h3>Calculate discharge</h3>
      <p>
        Enter the measured cross-sectional area and mean velocity for each section. Discharge is the sum of
        area × velocity.
      </p>
      {sections.map((s, i) => (
        <div className="cw-calc-line" key={i}>
          <label>
            Area (m²)
            <input
              inputMode="decimal"
              type="number"
              min="0"
              step="any"
              value={s.area}
              onChange={(e) =>
                setSections(sections.map((r, j) => (i === j ? { ...r, area: e.target.value } : r)))
              }
            />
          </label>
          <label>
            Mean velocity (m/s)
            <input
              inputMode="decimal"
              type="number"
              min="0"
              step="any"
              value={s.speed}
              onChange={(e) =>
                setSections(sections.map((r, j) => (i === j ? { ...r, speed: e.target.value } : r)))
              }
            />
          </label>
          {sections.length > 1 && (
            <button
              type="button"
              className="cw-link"
              onClick={() => setSections(sections.filter((_, j) => j !== i))}
            >
              Remove
            </button>
          )}
        </div>
      ))}
      <div className="cw-row">
        <button
          type="button"
          className="cw-link"
          disabled={sections.length >= 20}
          onClick={() => setSections([...sections, { area: '', speed: '' }])}
        >
          Add section
        </button>
        <output>
          {valid && Number.isFinite(total)
            ? Number(total.toPrecision(12)) + ' m³/s'
            : 'Enter both measurements'}
        </output>
        <button type="button" className="btn" onClick={close}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!valid || !Number.isFinite(total)}
          onClick={() =>
            apply({
              value: Number(total.toPrecision(12)),
              unit: 'm3-s',
              method: 'Velocity-area method',
              notes:
                'Sum of area (m²) × mean velocity (m/s): ' +
                sections.map((s) => s.area + ' × ' + s.speed).join(' + '),
            })
          }
        >
          Use result
        </button>
      </div>
    </div>
  );
}

function Measurement({ p, row, mark, edit }: { p: Param; row?: Reading; mark: string | null; edit: Edit }) {
  const [calc, setCalc] = useState(false);
  const [more, setMore] = useState(false);
  const reading: Reading = row ?? { value: '', unit: p.units[0], stage: p.lab ? 'LAB' : '' };
  const update = (part: Partial<Reading>) => edit(p.code, { ...reading, ...part });
  const filled = reading.value !== '' && reading.value != null;
  const labDetails = p.lab && filled;
  return (
    <div className="cw-measure">
      <div className="cw-line">
        <label htmlFor={'value-' + p.code}>{p.name}</label>
        <input
          id={'value-' + p.code}
          inputMode="decimal"
          autoComplete="off"
          value={reading.value ?? ''}
          placeholder={mark ?? 'No result'}
          aria-describedby={mark ? 'mark-' + p.code : undefined}
          onChange={(e) => update({ value: e.target.value })}
        />
        {p.units.length === 1 ? (
          <span className="cw-unit">{units[reading.unit] || reading.unit}</span>
        ) : (
          <select
            aria-label={p.name + ' unit'}
            value={reading.unit}
            onChange={(e) => update({ unit: e.target.value })}
          >
            {p.units.map((u) => (
              <option key={u} value={u}>
                {units[u] || u}
              </option>
            ))}
          </select>
        )}
        <div className="cw-line-actions">
          {p.code === 'DISCHARGE_M3_S' && (
            <button type="button" className="cw-link" onClick={() => setCalc(!calc)} aria-expanded={calc}>
              Calculate
            </button>
          )}
          {(row || !p.lab) && (
            <button
              className="cw-link"
              type="button"
              aria-expanded={more}
              aria-label={(more ? 'Hide details for ' : 'Details for ') + p.name}
              onClick={() => setMore(!more)}
            >
              {more ? 'Less' : 'Details'}
            </button>
          )}
        </div>
      </div>
      {mark && !filled && (
        <p className="cw-hint" id={'mark-' + p.code}>
          Reported as {mark}. Typing a number replaces it when you save.
        </p>
      )}
      {calc && (
        <FlowCalculator
          close={() => setCalc(false)}
          apply={(next) => {
            if (filled && !confirm('Replace the current discharge and calculation notes in this draft?'))
              return;
            update(next);
            setCalc(false);
            setMore(true);
          }}
        />
      )}
      {(labDetails || more || (filled && p.code === 'DISCHARGE_M3_S')) && (
        <div className="cw-read-details">
          <div className="cw-grid">
            <label>
              Analysis setting
              <select
                aria-label={p.name + ' analysis setting'}
                value={reading.stage || ''}
                onChange={(e) =>
                  update({
                    stage: e.target.value,
                    exception: '',
                    analyzed: e.target.value ? reading.analyzed : '',
                  })
                }
              >
                {!p.lab && <option value="">Not recorded</option>}
                <option value="LAB">Laboratory</option>
                <option value="FIELD">{p.lab ? 'Field exception' : 'Field'}</option>
              </select>
            </label>
            {reading.stage && (
              <label>
                Analyzed (Eastern)
                <input
                  aria-label={p.name + ' analyzed'}
                  type="datetime-local"
                  value={reading.analyzed || ''}
                  onChange={(e) => update({ analyzed: e.target.value })}
                />
              </label>
            )}
            <label>
              Method
              <input
                aria-label={p.name + ' method'}
                placeholder={
                  p.lab
                    ? 'Analysis method'
                    : p.code === 'DISCHARGE_M3_S'
                      ? 'Discharge method'
                      : 'Use visit method'
                }
                value={reading.method || ''}
                onChange={(e) => update({ method: e.target.value })}
              />
            </label>
            {p.lab && reading.stage === 'FIELD' && (
              <label className="cw-wide">
                Field exception reason
                <input
                  value={reading.exception || ''}
                  onChange={(e) => update({ exception: e.target.value })}
                />
              </label>
            )}
            {more && (
              <>
                <label>
                  Instrument
                  <input
                    value={reading.instrument || ''}
                    onChange={(e) => update({ instrument: e.target.value })}
                  />
                </label>
                <label className="cw-span">
                  Measurement notes
                  <input
                    value={reading.notes || ''}
                    maxLength={1000}
                    onChange={(e) => update({ notes: e.target.value })}
                  />
                </label>
              </>
            )}
          </div>
          {more && row && (
            <button
              className="cw-link cw-remove"
              type="button"
              onClick={() => {
                if (confirm('Remove ' + p.name + ' from this draft? Submitted revisions will stay intact.')) {
                  edit(p.code);
                  setMore(false);
                }
              }}
            >
              Remove reading
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function Measurements({
  config,
  science,
  edit,
  lab,
  legacy,
}: {
  config: Settings;
  science: Science;
  edit: Edit;
  lab: boolean;
  legacy: boolean;
}) {
  const visible = config.params.filter(
    (p) =>
      (!p.retired || legacy || science.readings[p.code]) && (p.lab || p.code === 'DISCHARGE_M3_S') === lab,
  );
  const [when, setWhen] = useState('');
  const candidates = visible.filter(
    (p) =>
      p.lab &&
      science.readings[p.code]?.stage === 'LAB' &&
      science.readings[p.code].value !== '' &&
      !science.readings[p.code]?.analyzed,
  );
  const render = (p: Param) => <Measurement key={p.code} p={p} row={science.readings[p.code]} mark={reported(science, p.code)} edit={edit} />;
  return (
    <>
      {lab && (
        <section className="cw-section">
          <h2>Streamflow</h2>
          {visible.filter((p) => !p.lab).map(render)}
        </section>
      )}
      <section className="cw-section">
        <h2>{lab ? 'Laboratory results' : 'Field measurements'}</h2>
        <p>
          {lab
            ? 'Record the reported nutrient basis and analysis time for each result. Leave pending results blank. Type ND, BDL or <0.05 as the lab reported it.'
            : 'Only enter readings you measured. Units describe the value you type.'}
        </p>
        {candidates.length > 1 && (
          <div className="cw-batchtime">
            <label>
              Shared analysis time (Eastern)
              <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
            </label>
            <button
              className="btn"
              type="button"
              disabled={!when}
              onClick={() =>
                candidates.forEach((p) => edit(p.code, { ...science.readings[p.code], analyzed: when }))
              }
            >
              Fill {candidates.length} missing times
            </button>
          </div>
        )}
        {visible.filter((p) => p.lab === lab).map(render)}
      </section>
    </>
  );
}
