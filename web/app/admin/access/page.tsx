'use client';

import { useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import AuthGate, { useSession } from '@/components/AuthGate';
import { Notice } from '@/components/ui';
import { accountAction, clientDb, collectorAction } from '@/lib/firebase-client';

interface AccessRequest {
  uid: string; request_id: string; display_name: string; verified_email: string | null;
  status: string; reason: string; decision_reason?: string; provisioning_state?: string;
}

type Member = { uid:string; name:string; verified:string; active:boolean; shared:boolean };
function LabAccess() {
  const [members,setMembers]=useState<Member[]>();
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [status,setStatus]=useState('');
  useEffect(()=>onSnapshot(collection(clientDb(),'users'),snap=>{
    setMembers(snap.docs.filter(row=>['COLLECTOR','QC_REVIEWER'].includes(row.get('role'))||row.get('lab_access')).map(row=>({
      uid:row.id, name:row.get('display_name')||'Collector', verified:row.get('verified_email')||'',
      active:row.get('active')===true, shared:row.get('lab_access')===true,
    })).sort((a,b)=>a.name.localeCompare(b.name)));
  },()=>setError('Could not load lab membership. Check your administrator permissions.')),[]);
  async function change(member:Member){
    const grant=!member.shared;
    const identity=member.verified || member.uid;
    if(!confirm(grant?'Allow '+identity+' to read, edit and submit observations across the lab?':'Remove shared lab access for '+identity+'? They will retain their own visits and any separate review permissions.'))return;
    setError('');setStatus('');setSaving(true);
    try{
      await collectorAction({action:'membership',target:member.uid,grant});
      setStatus((grant?'Shared lab access granted to ':'Shared lab access removed for ')+member.name+'.');
    }catch(e){setError(e instanceof Error?e.message:'Could not update membership.');}
    finally{setSaving(false);}
  }
  return <section aria-labelledby="lab-access" style={{margin:'30px 0'}}>
    <h2 id="lab-access">Shared lab access</h2>
    <p className="muted">Confirm the person’s identity and lab membership before granting access. This lets a verified account read private observations across the lab, edit drafts, import workbooks and submit corrections. Review decisions require a separate role. Administrators already have access.</p>
    {error&&<Notice kind="error" role="alert">{error}</Notice>}
    {status&&<p role="status">{status}</p>}
    {!members&&!error&&<p role="status">Loading collectors…</p>}
    {members?.length===0&&<p>No collector profiles available yet.</p>}
    {members?.map(member=><div key={member.uid} style={{display:'flex',alignItems:'center',gap:16,flexWrap:'wrap',justifyContent:'space-between',borderBottom:'1px solid var(--pww-line)',padding:'16px 0'}}>
      <div style={{overflowWrap:'anywhere'}}><strong>{member.name}</strong><br/>{member.verified||member.uid}{!member.active?' · Inactive':''}</div>
      <button className="btn" disabled={saving||(!member.active&&!member.shared)} onClick={()=>void change(member)}>{member.shared?'Remove lab access':'Grant lab access'}</button>
    </div>)}
  </section>;
}

function AccessWorkspace() {
  const session = useSession();
  const [requests, setRequests] = useState<AccessRequest[] | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (session.role !== 'ADMIN') return;
    return onSnapshot(collection(clientDb(), 'reviewerAccessRequests'), snapshot => {
      setRequests(snapshot.docs.map(document => ({ ...document.data(), uid: document.id }) as AccessRequest));
    }, () => setError('Access requests could not be loaded. Your administrator authorization may have changed.'));
  }, [session.role]);
  if (session.role !== 'ADMIN') return <main className="record-inner"><h1>Administrator access required</h1><p>Only an active administrator can decide membership requests.</p><a href="/review">Return to review</a></main>;
  async function decide(request: AccessRequest, status: string) {
    setBusy(true); setError(''); setMessage('');
    try {
      await accountAction('decideReviewerMembership', { uid: request.uid, requestId: request.request_id, status, reason });
      setMessage(`Access decision saved for ${request.display_name}.`); setSelected(''); setReason('');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The access decision could not be saved.'); }
    finally { setBusy(false); }
  }
  return <main className="record-inner" style={{ maxWidth: 1000, margin: '0 auto', overflow: 'auto' }}>
    <p><a href="/review">← Review workspace</a></p>
    <h1>Manage access</h1>
    <LabAccess/>
    <h2>Supervisor access requests</h2>
    <p className="muted">Confirm project membership before granting private scientific review access. Approval grants reviewer permissions. Administrator privileges require a separate trusted operation.</p>
    {error && <Notice kind="error" role="alert">{error}</Notice>}
    {message && <p role="status">{message}</p>}
    {requests === null && !error && <p role="status">Loading access requests…</p>}
    {requests?.length === 0 && <p>No supervisor requests have been submitted.</p>}
    {requests?.map(request => <section className="panel" key={request.uid} style={{ marginBottom: 16 }}>
      <div className="panel-body">
        <h2>{request.display_name}</h2>
        <p>{request.verified_email ?? 'Verified phone account'} · {request.status.toLowerCase().replaceAll('_', ' ')}</p>
        <p>{request.reason}</p>
        <details><summary>Account provenance</summary><p>UID: <code>{request.uid}</code></p><p>Request: <code>{request.request_id}</code></p></details>
        {request.decision_reason && <p>Previous decision: {request.decision_reason}</p>}
        {selected !== request.uid ? <button type="button" className="btn" onClick={() => { setSelected(request.uid); setReason(''); }}>Review access</button> : <div aria-busy={busy}>
          <label className="field"><span className="field-label">Decision reason</span><textarea minLength={5} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></label>
          <div className="filter-row">
            {request.status !== 'REJECTED' && <button type="button" className="btn btn-primary" disabled={busy || reason.trim().length < 5} onClick={() => void decide(request, 'APPROVED')}>Approve reviewer access</button>}
            {request.status === 'PENDING' && <button type="button" className="btn" disabled={busy || reason.trim().length < 5} onClick={() => void decide(request, 'REJECTED')}>Decline request</button>}
            {request.status === 'APPROVED' && <button type="button" className="btn" disabled={busy || reason.trim().length < 5} onClick={() => void decide(request, 'SUSPENDED')}>Suspend review access</button>}
            {['APPROVED', 'SUSPENDED'].includes(request.status) && <button type="button" className="btn" disabled={busy || reason.trim().length < 5} onClick={() => void decide(request, 'REVOKED')}>Revoke review access</button>}
            <button type="button" className="btn" disabled={busy} onClick={() => setSelected('')}>Cancel</button>
          </div>
        </div>}
      </div>
    </section>)}
  </main>;
}

export default function AccessPage() { return <AuthGate><AccessWorkspace /></AuthGate>; }
