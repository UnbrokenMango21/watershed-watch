'use client';

/** Everything between signing in and opening the workspace: verify, name, ask for access. */
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { sendEmailVerification, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { accountAction, clientDb } from '@/lib/firebase-client';
import type { Step } from '@/lib/gate.mjs';
import { Notice } from '@/components/ui';
import { explainError } from '@/lib/errors';

type Request = { status?: string; decision_reason?: string };
const explain = (error: unknown) => {
  const code = (error as { code?: string })?.code;
  if (code === 'auth/too-many-requests') return 'An email was sent recently. Wait a few minutes before asking for another.';
  return explainError(error);
};

export default function Onboarding({ user, step, refresh, notice = null }: { user: User; step: Step; refresh: () => Promise<void>; notice?: string | null }) {
  const [name, setName] = useState(user.displayName ?? '');
  const [reason, setReason] = useState('');
  const [request, setRequest] = useState<Request | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  // A notice that the first email did not send stays until a link goes out.
  const [linkSent, setLinkSent] = useState(false);
  const unsent = step === 'verify' && Boolean(notice) && !linkSent;

  // A confirmed address may have an invitation waiting. Saving the same name again applies it.
  const settle = useCallback(async () => {
    await user.getIdToken(true);
    if (user.displayName) await accountAction('initializeMyAccount', { displayName: user.displayName });
    await refresh();
  }, [user, refresh]);
  const settled = useRef(false);
  useEffect(() => {
    if (step !== 'denied' || !user.emailVerified || settled.current) return;
    settled.current = true;
    void settle().catch(() => undefined);
  }, [step, user, settle]);
  // The link usually opens in another tab or on a phone. Notice it when this tab is used again.
  const check = useCallback(async () => {
    await user.reload();
    if (user.emailVerified) await settle();
    return user.emailVerified;
  }, [user, settle]);
  useEffect(() => {
    if (step !== 'verify') return;
    const look = () => document.visibilityState === 'visible' && void check().catch(() => undefined);
    const timer = window.setInterval(look, 8000);
    document.addEventListener('visibilitychange', look);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [step, check]);
  useEffect(() => {
    if (step !== 'denied' && step !== 'verify') return;
    return onSnapshot(
      doc(clientDb(), 'reviewerAccessRequests', user.uid),
      (snap) => setRequest(snap.exists() ? (snap.data() as Request) : null),
      () => setRequest(null),
    );
  }, [step, user.uid]);

  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
    } catch (cause) {
      setError(explain(cause));
    } finally {
      setBusy(false);
    }
  }
  const save = (event: FormEvent) => {
    event.preventDefault();
    void perform(async () => {
      await accountAction('initializeMyAccount', { displayName: name });
      await refresh();
    });
  };
  const ask = (event: FormEvent) => {
    event.preventDefault();
    void perform(async () => {
      await accountAction('requestMyReviewerAccess', { reason });
      setReason('');
    });
  };
  const title = {
    verify: 'One step left for lab access',
    profile: 'Add your name',
    paused: 'Your account is paused',
    refresh: 'Connecting to your account…',
    denied: request?.status === 'PENDING' ? 'Your request is with the lab' : 'Your account is ready',
    ready: '',
  }[step];
  return (
    <main className="auth-wrap">
      <div className="state-card">
        <h1>{title}</h1>
        {error && (
          <Notice kind="error" role="alert">
            {error}
          </Notice>
        )}
        <p role="status" className="onboarding-status">{message}</p>
        {unsent && (
          <Notice kind="warning" role="alert">
            {notice} Send the link again below.
          </Notice>
        )}
        {step === 'verify' && (
          <>
            {unsent ? (
              <p>
                Send a link to <strong>{user.email}</strong> to confirm the address. This page continues once it is
                confirmed.
              </p>
            ) : (
              <p>
                Open the link sent to <strong>{user.email}</strong>. This page continues once it is confirmed. Look in
                junk mail if it has not arrived.
              </p>
            )}
            <div className="filter-row">
              <button
                type="button"
                className={unsent ? 'btn' : 'btn btn-primary'}
                disabled={busy}
                onClick={() =>
                  void perform(async () => {
                    if (!(await check())) setMessage('Not confirmed yet. Open the link in the email first.');
                  })
                }
              >
                I opened the link
              </button>
              <button
                type="button"
                className={unsent ? 'btn btn-primary' : 'btn'}
                disabled={busy}
                onClick={() =>
                  void perform(async () => {
                    await sendEmailVerification(user);
                    setLinkSent(true);
                    setMessage('A new link is on its way. Only the newest link works.');
                  })
                }
              >
                {unsent ? 'Send the link again' : 'Send another link'}
              </button>
            </div>
            <p className="muted">
              No email? Sign out and choose Continue with Google using the same address, or ask an admin to confirm you on
              the People page. This page opens by itself.
            </p>
            {request?.status === 'PENDING' ? (
              <p>The lab has your request.</p>
            ) : (
              <form onSubmit={ask} aria-busy={busy}>
                <label className="field">
                  <span className="field-label">Tell the lab who you are</span>
                  <input required minLength={5} maxLength={1000} placeholder="For example, lab analyst with the ABE group" value={reason} onChange={(e) => setReason(e.target.value)} />
                </label>
                <button className="btn" disabled={busy || reason.trim().length < 5}>Ask the lab to confirm me</button>
              </form>
            )}
          </>
        )}
        {step === 'profile' && (
          <form onSubmit={save} aria-busy={busy}>
            <p>Reviewers see this name beside your observations.</p>
            <label className="field">
              <span className="field-label">Full name</span>
              <input
                autoComplete="name"
                required
                minLength={2}
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <button className="btn btn-primary" disabled={busy || name.trim().length < 2}>
              {busy ? 'Saving…' : 'Continue'}
            </button>
          </form>
        )}
        {step === 'paused' && <p>An admin paused this account. Contact the project admin to restore it.</p>}
        {step === 'refresh' && <p>Checking your access with the server. If this takes more than a minute, check your connection and try again.</p>}
        {step === 'refresh' && (
          <button type="button" className="btn" disabled={busy} onClick={() => void perform(refresh)}>
            Try again
          </button>
        )}
        {step === 'denied' && (
          <>
            <p>
              Signed in as {user.email ?? 'your account'}. You can record visits in the phone app and read{' '}
              <a href="/my-observations">messages about your observations</a>.
            </p>
            {request?.status === 'PENDING' ? (
              <p>An admin will confirm your role. This page opens the workspace as soon as they do.</p>
            ) : request?.status === 'SUSPENDED' ? (
              <p>Your access is suspended. Contact the project admin.</p>
            ) : (
              <form onSubmit={ask} aria-busy={busy}>
                <p>Lab members and supervisors need an admin to open the private workspace for them.</p>
                <label className="field">
                  <span className="field-label">Your role in the project</span>
                  <input
                    required
                    minLength={5}
                    maxLength={1000}
                    placeholder="For example, lab analyst with the ABE group"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
                <button className="btn btn-primary" disabled={busy || reason.trim().length < 5}>
                  {busy ? 'Sending…' : 'Ask for access'}
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </main>
  );
}
