'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import AuthGate, { useSession } from '@/components/AuthGate';
import { accountAction, clientDb } from '@/lib/firebase-client';
import { Notice } from '@/components/ui';

interface Site { site_id: string; site_name_display?: string; latitude: number; longitude: number; active: boolean }
interface Proposal {
  proposal_id: string; site_id: string; kind: string; status: string; submitted_by_uid: string;
  submitted_by_display_name?: string; reason: string; proposed_site_name?: string;
  proposed_coordinates: { latitude: number; longitude: number };
  original_coordinates: { latitude: number; longitude: number } | null; decision_reason?: string;
}
interface DecisionValues { reason: string; name: string; code: string; tolerance: string; county: string; watershed: string }
interface Geography { county: string | null; countyFullName: string | null; watershed: string | null; huc10: string | null; subwatershed: string | null; huc12: string | null }

// Each pending proposal owns its decision fields, so one card's site name, code or tolerance can
// never be submitted as another card's decision; the fields clear after a saved decision.
function DecisionForm({ proposal, busy, onDecide }: {
  proposal: Proposal; busy: boolean; onDecide: (proposal: Proposal, status: string, values: DecisionValues) => Promise<boolean>;
}) {
  const empty: DecisionValues = { reason: '', name: proposal.proposed_site_name ?? '', code: '', tolerance: '', county: '', watershed: '' };
  const [values, setValues] = useState<DecisionValues>(empty);
  const [lookup, setLookup] = useState<{ state: 'idle' | 'loading' | 'done' | 'error'; found?: Geography }>({ state: 'idle' });
  const update = (key: keyof DecisionValues) => (event: { target: { value: string } }) => setValues(current => ({ ...current, [key]: event.target.value }));
  async function decide(status: string) { if (await onDecide(proposal, status, values)) { setValues(empty); setLookup({ state: 'idle' }); } }
  // Suggests county and watershed from public Census and USGS data for the proposed point. The
  // reviewer can change either before approving; nothing is saved by the lookup itself.
  async function fillGeography() {
    setLookup({ state: 'loading' });
    try {
      const found = await accountAction<Geography>('lookupSiteGeography', proposal.proposed_coordinates);
      setValues(current => ({ ...current, county: found.county ?? current.county, watershed: found.watershed ?? current.watershed }));
      setLookup({ state: 'done', found });
    } catch {
      setLookup({ state: 'error' });
    }
  }
  return <div>
    <label className="field"><span className="field-label">Coordinate decision reason</span><textarea value={values.reason} maxLength={1000} onChange={update('reason')} /></label>
    {proposal.kind === 'NEW_SITE' && <>
      <label className="field"><span className="field-label">Approved site name</span><input value={values.name} onChange={update('name')} /></label>
      <label className="field"><span className="field-label">Approved site code</span><input value={values.code} onChange={update('code')} /></label>
      <label className="field"><span className="field-label">Approved site tolerance in meters</span><input type="number" min={0} value={values.tolerance} onChange={update('tolerance')} /></label>
    </>}
    <fieldset className="field" style={{ border: 0, padding: 0, margin: '0 0 12px' }}>
      <legend className="field-label">County and watershed (saved only when you approve)</legend>
      <label className="field"><span className="field-label">County</span><input value={values.county} maxLength={80} placeholder={proposal.kind === 'NEW_SITE' ? 'For example, Centre' : 'Leave blank to keep the current county'} onChange={update('county')} /></label>
      <label className="field"><span className="field-label">Watershed</span><input value={values.watershed} maxLength={80} placeholder={proposal.kind === 'NEW_SITE' ? 'For example, Spring Creek' : 'Leave blank to keep the current watershed'} onChange={update('watershed')} /></label>
      <button type="button" className="btn" disabled={busy || lookup.state === 'loading'} onClick={() => void fillGeography()}>
        {lookup.state === 'loading' ? 'Looking up…' : 'Fill from map data'}
      </button>
      <p className="muted" role="status" style={{ marginTop: 6 }}>
        {lookup.state === 'done' && lookup.found
          ? [lookup.found.countyFullName ? `${lookup.found.countyFullName} (US Census).` : 'No county found.',
             lookup.found.watershed ? `${lookup.found.watershed} watershed, HUC ${lookup.found.huc10} (USGS).` : 'No watershed found.',
             lookup.found.subwatershed ? `Subwatershed: ${lookup.found.subwatershed}, HUC ${lookup.found.huc12}.` : ''].filter(Boolean).join(' ') + ' Check them before approving.'
          : lookup.state === 'error' ? 'The map services did not answer. You can type the county and watershed yourself.' : 'Fills both from the proposed coordinates using public US Census and USGS data.'}
      </p>
    </fieldset>
    <button type="button" className="btn btn-primary" disabled={busy || values.reason.trim().length < 5} onClick={() => void decide('APPROVED')}>Approve coordinates</button>{' '}
    <button type="button" className="btn" disabled={busy || values.reason.trim().length < 5} onClick={() => void decide('REJECTED')}>Reject proposal</button>
  </div>;
}

function Locations() {
  const { user, role } = useSession();
  const reviewer = ['QC_REVIEWER', 'ADMIN'].includes(role);
  const [sites, setSites] = useState<Site[]>([]);
  const [proposals, setProposals] = useState<Proposal[] | null>(null);
  const [kind, setKind] = useState('COORDINATE_CORRECTION');
  const [siteId, setSiteId] = useState('');
  const [name, setName] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [accuracy, setAccuracy] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const attempt = useRef<{ id: string; body: string } | null>(null);
  useEffect(() => {
    const stopSites = onSnapshot(collection(clientDb(), 'siteCatalog'), snapshot => setSites(snapshot.docs.map(document => ({ ...document.data(), site_id: document.id }) as Site)), () => setError('The approved site catalog could not be loaded.'));
    const source = collection(clientDb(), 'siteCoordinateProposals');
    const stopProposals = onSnapshot(reviewer ? source : query(source, where('submitted_by_uid', '==', user.uid)), snapshot => setProposals(snapshot.docs.map(document => document.data() as Proposal)), () => setError('Coordinate proposals could not be loaded.'));
    return () => { stopSites(); stopProposals(); };
  }, [user.uid, reviewer]);
  async function perform(action: () => Promise<void>) {
    setBusy(true); setError(''); setMessage('');
    try { await action(); } catch (cause) { setError(cause instanceof Error ? cause.message : 'The coordinate action could not be completed.'); }
    finally { setBusy(false); }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    const data = { kind, ...(kind === 'NEW_SITE' ? { proposedSiteName: name } : { siteId }), latitude: Number(latitude), longitude: Number(longitude), gpsAccuracyM: accuracy.trim() ? Number(accuracy) : null, reason };
    const body = JSON.stringify(data);
    if (!attempt.current || attempt.current.body !== body) attempt.current = { id: crypto.randomUUID(), body };
    await perform(async () => {
      await accountAction('proposeSiteCoordinates', { ...data, proposalId: attempt.current!.id });
      attempt.current = null; setReason(''); setMessage('Coordinate proposal saved. Approved site coordinates remain unchanged until a separate reviewer approves it.');
    });
  }
  async function decide(proposal: Proposal, status: string, values: DecisionValues): Promise<boolean> {
    let saved = false;
    await perform(async () => {
      await accountAction('decideSiteCoordinates', {
        proposalId: proposal.proposal_id, status, reason: values.reason,
        ...(proposal.kind === 'NEW_SITE' && status === 'APPROVED' ? { siteName: values.name, siteCode: values.code, siteToleranceM: Number(values.tolerance) } : {}),
        ...(status === 'APPROVED' && values.county.trim() ? { county: values.county.trim() } : {}),
        ...(status === 'APPROVED' && values.watershed.trim() ? { watershedName: values.watershed.trim() } : {}),
      });
      setMessage('Coordinate decision saved with its audit history.'); saved = true;
    });
    return saved;
  }
  const current = sites.find(site => site.site_id === siteId);
  return <main className="record-inner" style={{ maxWidth: 1000, margin: '0 auto', overflow: 'auto' }}>
    <h1>Site location proposals</h1><p><a href="/my-observations">My observations</a> · <a href="/review">Supervisor workspace</a></p>
    <p className="muted">Propose a new site or a coordinate correction. Approval updates the private authoritative catalog and preserves the original coordinates in the proposal audit.</p>
    {error && <Notice kind="error" role="alert">{error}</Notice>}{message && <p role="status">{message}</p>}
    <section className="panel"><div className="panel-body"><h2>Propose coordinates</h2>
      <p>Use your verified collector profile. <a href="/review">Complete your account profile</a> if needed.</p>
      <form onSubmit={submit} aria-busy={busy}>
        <label className="field"><span className="field-label">Proposal type</span><select value={kind} onChange={event => setKind(event.target.value)}><option value="COORDINATE_CORRECTION">Correct an existing site</option><option value="NEW_SITE">Propose a new site</option></select></label>
        {kind === 'NEW_SITE' ? <label className="field"><span className="field-label">Proposed site name</span><input required minLength={2} value={name} onChange={event => setName(event.target.value)} /></label> : <label className="field"><span className="field-label">Approved site</span><select required value={siteId} onChange={event => setSiteId(event.target.value)}><option value="">Choose a site</option>{sites.filter(site => site.active).map(site => <option key={site.site_id} value={site.site_id}>{site.site_name_display ?? site.site_id}</option>)}</select></label>}
        {kind === 'COORDINATE_CORRECTION' && current && <p>Current approved coordinates: <strong>{current.latitude}, {current.longitude}</strong></p>}
        <label className="field"><span className="field-label">Proposed latitude</span><input required type="number" step="any" min={-90} max={90} value={latitude} onChange={event => setLatitude(event.target.value)} /></label>
        <label className="field"><span className="field-label">Proposed longitude</span><input required type="number" step="any" min={-180} max={180} value={longitude} onChange={event => setLongitude(event.target.value)} /></label>
        <label className="field"><span className="field-label">GPS accuracy in meters (optional)</span><input type="number" step="any" min={0} value={accuracy} onChange={event => setAccuracy(event.target.value)} /></label>
        <label className="field"><span className="field-label">Reason for proposal</span><textarea required minLength={5} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></label>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Submit coordinate proposal'}</button>
      </form>
    </div></section>
    <h2>{reviewer ? 'Coordinate review' : 'My coordinate proposals'}</h2>
    {proposals === null && !error && <p role="status">Loading proposals…</p>}{proposals?.length === 0 && <p>No coordinate proposals yet.</p>}
    {proposals?.map(proposal => <section className="panel" key={proposal.proposal_id} style={{ marginBottom: 16 }}><div className="panel-body">
      <h3>{proposal.proposed_site_name ?? sites.find(site => site.site_id === proposal.site_id)?.site_name_display ?? proposal.site_id}</h3>
      <p>{proposal.status} · {proposal.submitted_by_display_name ?? 'Collector'}</p>
      <p>Original approved coordinates: {proposal.original_coordinates ? `${proposal.original_coordinates.latitude}, ${proposal.original_coordinates.longitude}` : 'New site; no approved coordinates yet'}</p>
      <p>Proposed coordinates: <strong>{proposal.proposed_coordinates.latitude}, {proposal.proposed_coordinates.longitude}</strong></p>
      <p>{proposal.reason}</p>{proposal.decision_reason && <p>Decision: {proposal.decision_reason}</p>}
      {reviewer && proposal.status === 'PENDING' && proposal.submitted_by_uid !== user.uid && <DecisionForm proposal={proposal} busy={busy} onDecide={decide} />}
    </div></section>)}
  </main>;
}
export default function SiteLocationsPage() { return <AuthGate allowCollector><Locations /></AuthGate>; }
