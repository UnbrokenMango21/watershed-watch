'use client';

/** The laboratory record behind a visit: its samples with every replicate, and checks run in the same batch. Read only. */
import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { clientDb } from '@/lib/firebase-client';
import { HOLD_REASONS, SAMPLE_KINDS, SAMPLE_STATUS, resultText, resultsByMeasurement, type Sample } from '@/lib/lab.mjs';
import { MARKED } from '@/lib/csvExport.mjs';
import { formatEasternDate, formatText, formatUnit, NOT_RECORDED } from '@/lib/format';
import { Badge, Panel } from '@/components/ui';

const nameOf = (code: string) => MARKED[code] ?? code;

export default function LabEvidence({ submissionId }: { submissionId: string }) {
  const [samples, setSamples] = useState<Sample[]>();
  const [checks, setChecks] = useState<Sample[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setSamples(undefined);
    setFailed(false);
    return onSnapshot(query(collection(clientDb(), 'labSamples'), where('submission_id', '==', submissionId)), (snap) => setSamples(snap.docs.map((d) => d.data() as Sample)), () => setFailed(true));
  }, [submissionId]);
  const batches = [...new Set((samples ?? []).flatMap((s) => s.batch ?? []))].sort().slice(0, 30).join('\u0000');
  useEffect(() => {
    setChecks([]);
    if (!batches) return;
    return onSnapshot(query(collection(clientDb(), 'labSamples'), where('batch', 'in', batches.split('\u0000'))), (snap) =>
      setChecks(snap.docs.map((d) => d.data() as Sample).filter((s) => s.kind !== 'SAMPLE' && s.submission_id !== submissionId)), () => setFailed(true));
  }, [batches, submissionId]);

  if (failed) return <Panel title="Laboratory samples" icon="flask"><p className="muted" role="alert">The laboratory samples could not be loaded. Refresh before you decide.</p></Panel>;
  if (!samples?.length) return null; // Most field visits have no bottle. Nothing to show is the normal case.
  const table = (s: Sample) => (
    <section key={s.sample_id} className="lab-evidence">
      <h3>{s.code} <span className="cell-sub">{SAMPLE_KINDS[s.kind] ?? s.kind} · {SAMPLE_STATUS[s.status] ?? s.status}{s.batch ? ` · batch ${s.batch}` : ''}{s.received_at ? ` · received ${formatEasternDate(s.received_at as never)}` : ''}</span></h3>
      {s.condition && <p className="muted">Condition on arrival: {s.condition}</p>}
      {!s.results.length ? <p className="muted">No results yet.</p> : (
        <div className="table-scroll" role="region" aria-label={`Results for sample ${s.code}`} tabIndex={0}>
          <table className="dtable stack-table">
            <thead><tr><th scope="col">Measurement</th><th scope="col">Results</th><th scope="col">Difference</th><th scope="col">Method</th><th scope="col">Analyzed</th></tr></thead>
            <tbody>
              {resultsByMeasurement(s.results).map((m) => (
                <tr key={m.code}>
                  <th scope="row">{nameOf(m.code)}</th>
                  <td data-label="Results">
                    {m.results.map((r) => (
                      <span className="cell-sub" style={{ color: 'var(--text-secondary)' }} key={r.result_id}>
                        {m.results.length > 1 || r.replicate > 1 ? `Replicate ${r.replicate}: ` : ''}<strong>{resultText(r)}</strong>{r.outcome === 'NO_RESULT' ? '' : ` ${formatUnit(r.entered_unit_code)}`}
                        {r.detection_limit != null ? `, limit ${r.detection_limit}` : ''} {r.visit ? <Badge tone="brand">In this visit</Badge> : null}
                        {r.hold ? ` ${HOLD_REASONS[r.hold] ?? 'Held.'}` : ''}{r.notes ? ` ${r.notes}` : ''}
                      </span>
                    ))}
                  </td>
                  <td data-label="Difference">{m.spread == null ? '' : `${m.spread} ${formatUnit(m.unit)}`}</td>
                  <td data-label="Method">{[...new Set(m.results.map((r) => formatText([r.method_name, r.instrument_name].filter(Boolean).join(', ') || null, NOT_RECORDED)))].join('; ')}</td>
                  <td data-label="Analyzed">{[...new Set(m.results.map((r) => formatEasternDate(r.analyzed_at as never, NOT_RECORDED)))].join('; ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {s.outstanding.length > 0 && <p className="muted">Still to run: {s.outstanding.map(nameOf).join(', ')}.</p>}
    </section>
  );
  return (
    <Panel title="Laboratory samples" icon="flask" note={`${samples.length} linked`}>
      {samples.map(table)}
      {checks.length > 0 && <><h3>Blanks and duplicates in the same batch</h3>{checks.map(table)}</>}
      <p className="muted">Difference is the highest replicate minus the lowest. The lab has not set a limit for it.</p>
    </Panel>
  );
}
