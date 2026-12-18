'use client';

import {
  applyActionCode,
  checkActionCode,
  confirmPasswordReset,
  verifyPasswordResetCode,
} from 'firebase/auth';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type FormEvent } from 'react';

import { IdentityReveal } from '../../../components/IdentityReveal';
import { Notice } from '../../../components/ui';
import { confirmStep, matchesOperation } from '../../../lib/authAction.mjs';
import { clientAuth, isFirebaseConfigured } from '../../../lib/firebase-client';

/**
 * Branded handler for the links in Watershed Watch account emails (verify email, reset password,
 * restore a changed email). Firebase sends people here once the project's action URL points at
 * https://review.watershedwatch.app/auth/action. Every check happens in Firebase Auth; this page only
 * applies the one-time code from the link and explains the result in plain words.
 *
 * Opening the page never uses up the code. Mail scanners and link previews load links before people
 * do, so on load the page only inspects the code. The change waits for the person to press the button.
 */

type Mode = 'verifyEmail' | 'resetPassword' | 'recoverEmail' | 'verifyAndChangeEmail';

type View =
  | { kind: 'working'; label: string }
  | { kind: 'confirm'; email: string | null }
  | { kind: 'done'; title: string; body: string }
  | { kind: 'reset'; email: string }
  | { kind: 'error'; title: string; body: string };

const SAFE_CONTINUE_HOSTS = new Set(['watershedwatch.app', 'www.watershedwatch.app', 'review.watershedwatch.app']);

function safeContinueUrl(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && SAFE_CONTINUE_HOSTS.has(url.hostname) ? url.toString() : null;
  } catch {
    return null;
  }
}

function linkProblem(error: unknown): { title: string; body: string } {
  const code = (error as { code?: string })?.code ?? '';
  if (code === 'auth/expired-action-code' || code === 'auth/invalid-action-code') {
    return {
      title: 'This link has expired',
      body: 'Links in Watershed Watch emails work once and expire after a while. Each new email also replaces the one before it. Request a new email from the app or the web workspace and use the newest one.',
    };
  }
  if (code === 'auth/user-disabled') {
    return { title: 'This account is turned off', body: 'Contact the project admin if you think this is a mistake.' };
  }
  if (code === 'auth/user-not-found') {
    return { title: 'Account not found', body: 'The account for this link no longer exists.' };
  }
  if (code === 'auth/network-request-failed') {
    return { title: 'No connection', body: 'Check your internet connection and open the link again.' };
  }
  return { title: 'This link did not work', body: 'The link could not be used. Open it again from the email, or request a new email and use the newest link.' };
}

function ActionHandler() {
  const params = useSearchParams();
  const mode = params.get('mode') as Mode | null;
  const oobCode = params.get('oobCode');
  const continueUrl = safeContinueUrl(params.get('continueUrl'));
  const [view, setView] = useState<View>({ kind: 'working', label: 'Checking your link' });
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const step = confirmStep(mode);

  useEffect(() => {
    if (!mode || !oobCode) {
      setView({ kind: 'error', title: 'This link is incomplete', body: 'Open the link straight from the email, or copy the whole address into your browser.' });
      return;
    }
    if (!isFirebaseConfigured()) {
      setView({ kind: 'error', title: 'Not available right now', body: 'This page is not configured. Try again later.' });
      return;
    }
    const auth = clientAuth();
    let cancelled = false;
    (async () => {
      try {
        // Both calls only inspect the code. Nothing here uses it up.
        if (step) {
          const info = await checkActionCode(auth, oobCode);
          if (cancelled) return;
          if (!matchesOperation(mode, info.operation)) {
            setView({ kind: 'error', title: 'Unknown link', body: 'This link is not one Watershed Watch sends.' });
            return;
          }
          setView({ kind: 'confirm', email: info.data.email ?? null });
        } else if (mode === 'resetPassword') {
          const email = await verifyPasswordResetCode(auth, oobCode);
          if (!cancelled) setView({ kind: 'reset', email });
        } else {
          setView({ kind: 'error', title: 'Unknown link', body: 'This link is not one Watershed Watch sends.' });
        }
      } catch (error) {
        if (!cancelled) setView({ kind: 'error', ...linkProblem(error) });
      }
    })();
    return () => { cancelled = true; };
  }, [mode, oobCode, step]);

  async function applyCode() {
    if (!step || !oobCode || view.kind !== 'confirm') return;
    const email = view.email;
    setView({ kind: 'working', label: step.working });
    try {
      await applyActionCode(clientAuth(), oobCode);
      setView({ kind: 'done', title: step.doneTitle, body: step.doneBody(email) });
    } catch (error) {
      setView({ kind: 'error', ...linkProblem(error) });
    }
  }

  async function submitReset(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    if (password.length < 8) { setFormError('Use at least 8 characters.'); return; }
    if (password !== confirm) { setFormError('The two passwords do not match.'); return; }
    setSaving(true);
    try {
      await confirmPasswordReset(clientAuth(), oobCode as string, password);
      setView({ kind: 'done', title: 'Your password is changed', body: 'Sign in with your new password in the app or the web workspace.' });
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'auth/weak-password') setFormError('Choose a longer password that is harder to guess.');
      else setView({ kind: 'error', ...linkProblem(error) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="auth-card action-card" aria-live="polite">
      {view.kind === 'working' ? (
        <div className="action-working" role="status">
          <span className="loading-mark"><IdentityReveal /></span>
          <span>{view.label}</span>
        </div>
      ) : null}

      {view.kind === 'confirm' && step ? (
        <>
          <p className="auth-kicker">Watershed Watch</p>
          <h1>{step.title}</h1>
          <p className="muted">{step.body(view.email)}</p>
          <div className="action-links">
            <button type="button" className="btn btn-primary btn-lg" onClick={() => void applyCode()}>{step.button}</button>
          </div>
        </>
      ) : null}

      {view.kind === 'done' ? (
        <>
          <p className="auth-kicker">Watershed Watch</p>
          <h1>{view.title}</h1>
          <p className="muted">{view.body}</p>
          <div className="action-links">
            {continueUrl ? <a className="btn btn-primary btn-lg" href={continueUrl}>Continue</a> : null}
            <a className={continueUrl ? 'btn' : 'btn btn-primary btn-lg'} href="/">Open the workspace</a>
          </div>
        </>
      ) : null}

      {view.kind === 'reset' ? (
        <>
          <p className="auth-kicker">Watershed Watch</p>
          <h1>Choose a new password</h1>
          <p className="muted">For {view.email}</p>
          {formError ? <Notice kind="error" role="alert">{formError}</Notice> : null}
          <form onSubmit={submitReset} aria-busy={saving}>
            <label className="field">
              <span className="field-label">New password</span>
              <input type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Repeat new password</span>
              <input type="password" autoComplete="new-password" minLength={8} required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </label>
            <button type="submit" className="btn btn-primary btn-lg" disabled={saving || !password || !confirm}>
              {saving ? 'Saving…' : 'Save new password'}
            </button>
          </form>
        </>
      ) : null}

      {view.kind === 'error' ? (
        <>
          <p className="auth-kicker">Watershed Watch</p>
          <h1>{view.title}</h1>
          <p className="muted">{view.body}</p>
          <div className="action-links">
            <a className="btn btn-primary btn-lg" href="/">Open the workspace</a>
          </div>
        </>
      ) : null}
    </div>
  );
}

export default function AuthActionPage() {
  return (
    <div className="app">
      <header className="action-bar">
        <a href="https://watershedwatch.app" className="action-brand">
          <picture>
            <source media="(prefers-color-scheme: dark)" srcSet="/brand/pww-mark-on-dark.svg" />
            <img src="/brand/pww-mark-master.svg" alt="" width={22} height={26} />
          </picture>
          <span>Watershed Watch</span>
        </a>
      </header>
      <main className="auth-wrap">
        <Suspense fallback={null}>
          <ActionHandler />
        </Suspense>
      </main>
    </div>
  );
}
