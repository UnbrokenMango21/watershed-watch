'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import AuthGate, { useSession } from '@/components/AuthGate';
import { Notice } from '@/components/ui';
import { accountAction } from '@/lib/firebase-client';
import { explainError } from '@/lib/errors';
import { LEVEL_LABELS, type Level } from '@/lib/roles.mjs';
import './people.css';

type Person = {
  uid: string; email: string; name: string; verified: boolean; disabled: boolean; profile: boolean; paused: boolean;
  level: Level | null; providers: string[]; lastSeen: number | null; request: { reason: string } | null;
};
type Directory = { people: Person[]; invites: { email: string; level: Level; status?: 'PENDING' | 'APPLYING' | 'FAILED'; stuck?: boolean }[]; more: boolean };
const CHOICES: Level[] = ['VOLUNTEER', 'LAB', 'SUPERVISOR'];
const MEANING: Record<Level, string> = {
  VOLUNTEER: 'Records visits in the phone app and sees only their own.',
  LAB: 'Also opens the shared Data workspace: edits drafts, adds lab results, imports and exports.',
  SUPERVISOR: 'Also reviews visits, except any they collected or edited.',
  ADMIN: 'Also manages people. Set outside this page.',
};
const day = (value: number | null) => (value ? new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'Never');
const problem = (cause: unknown) => explainError(cause, 'That change was not saved. Reload the page to see current access, then try again.');

function state(person: Person) {
  if (person.disabled) return 'Sign-in disabled';
  if (person.paused) return 'Paused';
  if (!person.verified) return 'Email not confirmed';
  if (!person.profile) return 'Has not added a name yet';
  return '';
}

function People() {
  const { user } = useSession();
  const [data, setData] = useState<Directory>();
  const [email, setEmail] = useState('');
  const [level, setLevel] = useState<Level>('LAB');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const load = useCallback(async () => {
    try { setData(await accountAction<Directory>('managePeopleAccess', { action: 'list' })); }
    catch (cause) { setError(problem(cause)); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const people = useMemo(
    () => [...(data?.people ?? [])].sort((a, b) => Number(Boolean(b.request)) - Number(Boolean(a.request)) || (a.name || a.email).localeCompare(b.name || b.email)),
    [data],
  );
  async function run(key: string, request: object, done: string) {
    setBusy(key); setError(''); setMessage('');
    try { await accountAction('managePeopleAccess', request); setMessage(done); await load(); return true; }
    catch (cause) { setError(problem(cause)); return false; }
    finally { setBusy(''); }
  }
  async function invite(event: FormEvent) {
    event.preventDefault();
    const address = email.trim();
    if (await run('invite', { action: 'invite', email: address, level }, `${address} will be a ${LEVEL_LABELS[level].toLowerCase()} once they sign in and confirm that address. Let them know yourself; no email is sent.`)) setEmail('');
  }
  return (
    <main className="people">
      <h1>People</h1>
      <p className="muted">Check that you know the person before opening the workspace to them.</p>
      {error && <Notice kind="error" role="alert">{error}</Notice>}
      <p role="status" className="people-done">{message}</p>
      <form className="people-invite" onSubmit={invite}>
        <label className="field"><span className="field-label">Add someone by email</span>
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@psu.edu" /></label>
        <label className="field"><span className="field-label">Role</span>
          <select value={level} onChange={(e) => setLevel(e.target.value as Level)}>{CHOICES.map((c) => <option key={c} value={c}>{LEVEL_LABELS[c]}</option>)}</select></label>
        <button className="btn btn-primary" disabled={Boolean(busy) || !email.trim()}>{busy === 'invite' ? 'Adding…' : 'Add'}</button>
      </form>
      {!data && !error && <p role="status">Loading people…</p>}
      {data && data.invites.length > 0 && <section aria-labelledby="waiting">
        <h2 id="waiting">Not signed in yet</h2>
        <ul className="people-list">{data.invites.map((i) => <li key={i.email}>
          <div><strong>{i.email}</strong><span>{LEVEL_LABELS[i.level]}</span>
            {i.status === 'APPLYING' && !i.stuck && <span>Applying access. Reload in a few minutes.</span>}
            {i.status === 'APPLYING' && i.stuck && <span>Stuck while applying access for over 10 minutes. Mark it failed, then check the account’s actual role.</span>}
            {i.status === 'FAILED' && <span>Access update failed or could not be confirmed. Check the actual account role before dismissing.</span>}
          </div>
          {i.status === 'APPLYING'
            ? <button type="button" className="btn" disabled={Boolean(busy) || !i.stuck} onClick={() => {
                if (!confirm('Mark this invitation failed? Account access is not changed. Check the account’s actual role next.')) return;
                void run(i.email, { action: 'release', email: i.email }, `Invitation for ${i.email} marked failed. Check the account’s role before dismissing it.`);
              }}>Mark failed</button>
            : <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => {
                if (i.status === 'FAILED' && !confirm('Have you checked this account’s actual role? Dismissing this invitation does not change access.')) return;
                void run(i.email, { action: 'cancel', email: i.email }, `Invitation for ${i.email} dismissed. Account access was not changed.`);
              }}>{i.status === 'FAILED' ? 'Dismiss' : 'Cancel'}</button>}
        </li>)}</ul>
      </section>}
      {data && <section aria-labelledby="accounts">
        <h2 id="accounts">Accounts</h2>
        <ul className="people-list">{people.map((p) => {
          const note = state(p), fixed = p.level === 'ADMIN' || p.uid === user.uid;
          return <li key={p.uid} data-asking={p.request ? 'true' : undefined}>
            <div>
              <strong>{p.name || p.email || 'No name'}</strong>
              <span>{p.name ? p.email : ''}</span>
              {p.request && <span className="people-ask">Asked for access: “{p.request.reason}”</span>}
              <span>{note || `Last signed in ${day(p.lastSeen)}`}</span>
            </div>
            {fixed ? <b>{LEVEL_LABELS[p.level ?? 'VOLUNTEER']}</b>
              : note && !p.verified && !p.disabled ? <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => {
                  if (!confirm(`Do you know ${p.name || p.email}, and is ${p.email} their address? Confirm only people you recognize.`)) return;
                  void run(p.uid, { action: 'confirm', uid: p.uid }, `${p.name || p.email} is confirmed.`);
                }}>Confirm person</button>
              : note ? <span className="muted">{note}</span>
              : <select aria-label={`Role for ${p.name || p.email}`} disabled={Boolean(busy)} value={p.level ?? 'VOLUNTEER'}
                  onChange={(e) => { const next = e.target.value as Level; void run(p.uid, { action: 'level', uid: p.uid, level: next }, `${p.name || p.email} is now a ${LEVEL_LABELS[next].toLowerCase()}.`); }}>
                  {CHOICES.map((c) => <option key={c} value={c}>{LEVEL_LABELS[c]}</option>)}
                </select>}
            {p.request && !note && <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => void run(p.uid, { action: 'level', uid: p.uid, level: 'VOLUNTEER' }, `Request from ${p.name || p.email} declined.`)}>Decline</button>}
          </li>;
        })}</ul>
        {data.more && <p className="muted">Showing the first 1,000 accounts.</p>}
      </section>}
      <section aria-labelledby="roles"><h2 id="roles">What each role can do</h2>
        <dl className="people-roles">{(Object.keys(MEANING) as Level[]).map((l) => <div key={l}><dt>{LEVEL_LABELS[l]}</dt><dd>{MEANING[l]}</dd></div>)}</dl>
      </section>
    </main>
  );
}

export default function AccessPage() { return <AuthGate area="people"><People /></AuthGate>; }
