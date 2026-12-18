'use client';

/**
 * Sign-in, the steps before access, and the shared header for every private page.
 *
 * IMPORTANT: this gate shapes the screen. Reads are enforced by firebase/firestore.rules and writes by
 * the callables and the review API, which check the stored profile and current claims themselves.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { GoogleAuthProvider, OAuthProvider, signInWithPopup, createUserWithEmailAndPassword, onIdTokenChanged, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { Notice } from '@/components/ui';
import { clientAuth, clientDb, isFirebaseConfigured } from '@/lib/firebase-client';
import { createAuthSequence, nextStep, type Step } from '@/lib/gate.mjs';
import { createAccountWithVerification } from '@/lib/signup.mjs';
import type { Area, Level } from '@/lib/roles.mjs';
import { IdentityReveal } from './IdentityReveal';
import Onboarding from './Onboarding';
import WorkspaceBar from './WorkspaceBar';
import './entry.css';

export interface Session {
  user: User;
  level: Level | null;
  /** Stored role identifier, kept for the pages that talk to the review API. */
  role: string;
}
type GateState =
  | { kind: 'loading' }
  | { kind: 'misconfigured' }
  | { kind: 'signed-out' }
  | { kind: 'signed-in'; user: User; step: Step; level: Level | null };

const SessionContext = createContext<Session | null>(null);
const ROLE: Record<Level, string> = { VOLUNTEER: 'COLLECTOR', LAB: 'COLLECTOR', SUPERVISOR: 'QC_REVIEWER', ADMIN: 'ADMIN' };

/** Available to anything rendered inside a signed-in AuthGate. */
export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession must be used inside a signed-in AuthGate.');
  return session;
}

function friendlyAuthError(error: unknown): string {
  const code = typeof error === 'object' && error !== null ? String((error as { code?: unknown }).code ?? '') : '';
  switch (code) {
    case 'auth/popup-blocked': return 'Allow a sign-in window or use email and password.';
    case 'auth/popup-closed-by-user': return 'Sign-in window closed. Try again when ready.';
    case 'auth/invalid-email':
      return 'That email address is not valid.';
    case 'auth/email-already-in-use':
    case 'auth/account-exists-with-different-credential':
      return 'Use your existing account to sign in or recover access. Link another provider only after signing in.';
    case 'auth/weak-password':
      return 'Choose a stronger password with at least 8 characters.';
    case 'auth/operation-not-allowed':
      return 'This sign-in method is turned off. Use email and password, or contact the project admin.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password.';
    case 'auth/user-disabled':
      return 'That account has been disabled.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a few minutes and try again.';
    case 'auth/network-request-failed':
      return 'Could not reach the sign-in service. Check your network connection.';
    default:
      return 'Sign-in did not finish. Try again. If it keeps happening, contact the project admin.';
  }
}

/** `area` names what this page needs. Without it, any account with a finished profile may enter. */
export default function AuthGate({ children, area = null, bare = false }: { children: ReactNode; area?: Area | null; bare?: boolean }) {
  const [state, setState] = useState<GateState>({ kind: 'loading' });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [sendingReset, setSendingReset] = useState(false);
  const [registering, setRegistering] = useState(false);
  /** Set when a new account exists but its first verification email did not send. */
  const [verificationNotice, setVerificationNotice] = useState<string | null>(null);
  const refreshed = useRef(new Set<string>());

  async function providerLogin(kind: 'apple' | 'google') {
    setSigningIn(true); setFormError(null);
    const provider = kind === 'apple' ? new OAuthProvider('apple.com') : new GoogleAuthProvider();
    provider.addScope('email');
    try { await signInWithPopup(clientAuth(), provider); }
    catch (error) { setFormError(friendlyAuthError(error)); }
    finally { setSigningIn(false); }
  }

  async function handlePasswordReset() {
    setFormError(null); setResetMessage(null); setSendingReset(true);
    const sent = 'If this email has an account, a link to set your password is on its way.';
    try {
      await sendPasswordResetEmail(clientAuth(), email.trim());
      setResetMessage(sent);
    } catch (error) {
      if ((error as { code?: string }).code === 'auth/user-not-found') setResetMessage(sent);
      else setFormError(friendlyAuthError(error));
    } finally { setSendingReset(false); }
  }

  useEffect(() => {
    if (!isFirebaseConfigured()) { setState({ kind: 'misconfigured' }); return; }
    const sequence = createAuthSequence();
    let stopProfile = () => {};
    // The profile is live, so a role granted by an administrator opens the page without signing in again.
    const stopAuth = onIdTokenChanged(clientAuth(), (user) => {
      const isCurrent = sequence.begin();
      stopProfile();
      if (!user) { refreshed.current.clear(); setVerificationNotice(null); setState({ kind: 'signed-out' }); return; }
      // Metadata changes are included so the server's answer arrives even when it matches the cache. A
      // new account has no profile yet; after the email is verified the token refresh starts a new
      // listener whose first snapshot is that cached absence, and the server confirming it changes no data.
      stopProfile = onSnapshot(doc(clientDb(), 'users', user.uid), { includeMetadataChanges: true }, async (snap) => {
        // An empty offline cache says nothing about the account, so wait for the server.
        if (!snap.exists() && snap.metadata.fromCache) {
          if (isCurrent()) setState({ kind: 'signed-in', user, step: 'refresh', level: null });
          return;
        }
        try {
          const profile = snap.data() ?? null;
          const { claims } = await user.getIdTokenResult();
          if (!isCurrent()) return;
          const next = nextStep({ verified: user.emailVerified || Boolean(user.phoneNumber), emailVerified: user.emailVerified, profile, claims, area });
          // A role change writes the profile before and after the claims. Refresh once for each write.
          const version = `${profile?.access_version ?? ''}:${profile?.updated_at?.toMillis?.() ?? ''}`;
          if (next.step === 'refresh' && !refreshed.current.has(version)) {
            refreshed.current.add(version);
            await user.getIdToken(true); // onIdTokenChanged runs again with the new claims.
            return;
          }
          setState({ kind: 'signed-in', user, ...next });
        } catch {
          if (isCurrent()) setState((old) => (old.kind === 'signed-in' ? old : { kind: 'signed-in', user, step: 'refresh', level: null }));
        }
      }, () => {
        if (isCurrent()) setState({ kind: 'signed-in', user, step: 'refresh', level: null });
      });
    });
    return () => { sequence.invalidate(); stopProfile(); stopAuth(); };
  }, [area]);

  const refresh = useCallback(async () => {
    const user = clientAuth().currentUser;
    refreshed.current.clear();
    await user?.reload();
    await user?.getIdToken(true);
  }, []);

  async function handleSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setVerificationNotice(null);
    setSigningIn(true);
    try {
      if (registering) {
        // Only a failure to create the account is a failed sign-up. A failed email leaves the account in
        // place, so the verify step says so and offers to send the link again.
        const outcome = await createAccountWithVerification(
          () => createUserWithEmailAndPassword(clientAuth(), email.trim(), password),
          (user) => sendEmailVerification(user),
        );
        if (outcome.notice) setVerificationNotice(outcome.notice);
      } else await signInWithEmailAndPassword(clientAuth(), email.trim(), password);
    } catch (error) {
      setFormError(friendlyAuthError(error));
    } finally {
      setSigningIn(false);
    }
  }

  if (state.kind === 'loading') {
    return (
      <div className="app">
        <div className="loading-pane" role="status" aria-live="polite">
          <span className="loading-mark"><IdentityReveal /></span>
          <span>Opening Watershed Watch…</span>
        </div>
      </div>
    );
  }
  if (state.kind === 'misconfigured') {
    return <main className="auth-wrap"><div className="state-card"><h1>Not configured</h1><p className="muted">Copy web/.env.example to web/.env.local and set the NEXT_PUBLIC_FIREBASE_* values.</p></div></main>;
  }
  if (state.kind === 'signed-out') {
    return (
      <main className="ww-entry">
        <section>
          <a href="https://watershedwatch.app" className="ww-name">
            <picture><source srcSet="/brand/pww-mark-on-dark.svg" media="(prefers-color-scheme: dark)" /><img src="/brand/pww-mark-master.svg" width="31" height="36" alt="" /></picture>
            Watershed Watch
          </a>
          <div className="ww-signin">
            <h1>{registering ? 'Create an account' : 'Sign in'}</h1>
            <p>{registering ? 'We will email you a link to confirm the address. Lab access is added separately.' : 'Use the same account as the field app.'}</p>
            {formError ? (
              <Notice kind="error" role="alert">
                {formError}
              </Notice>
            ) : null}

            <form onSubmit={handleSignIn} aria-busy={signingIn}>
              <label className="field">
                <span className="field-label">Email</span>
                <input
                  type="email"
                  name="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </label>
              <label className="field">
                <span className="field-label">Password</span>
                <input
                  type="password"
                  name="password"
                  autoComplete={registering ? 'new-password' : 'current-password'}
                  required
                  minLength={registering ? 8 : undefined}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </label>
              <button type="submit" className="btn btn-primary btn-lg" disabled={signingIn || !email.trim() || !password}>
                {signingIn ? (registering ? 'Creating account…' : 'Signing in…') : registering ? 'Create account' : 'Sign in'}
              </button>
            </form>

            <div className="ww-authlinks">
              <button type="button" disabled={signingIn} onClick={() => { setRegistering(value => !value); setFormError(null); }}>
                {registering ? 'Back to sign in' : 'Create account'}
              </button>
              {!registering && <button type="button" disabled={sendingReset || signingIn} onClick={() => email.trim() ? void handlePasswordReset() : setFormError('Enter your email above to reset your password.')}>
                {sendingReset ? 'Sending link…' : 'Forgot password?'}
              </button>}
            </div>
            <p role="status" className="ww-reset-status">{resetMessage}</p>
            {!registering && <>
              <div className="ww-method">or continue with</div>
              <div className="ww-providers">
                <button className="btn" type="button" disabled={signingIn} onClick={() => void providerLogin('google')}>Google</button>
                <button className="btn" type="button" disabled={signingIn} onClick={() => void providerLogin('apple')}>Apple</button>
              </div>
            </>}
          </div>
          <footer><a href="https://watershedwatch.app/dashboard">Public data</a><a href="https://watershedwatch.app/support">Help</a><a href="https://watershedwatch.app/privacy">Privacy</a></footer>
        </section>
        <picture className="ww-entry-photo">
          <img fetchPriority="high" decoding="async" alt="Two researchers measuring streamflow in central Pennsylvania" src="https://watershedwatch.app/media/field/wading-measurement-1600.avif" />
        </picture>
      </main>
    );
  }

  const session: Session = { user: state.user, level: state.level, role: state.level ? ROLE[state.level] : 'COLLECTOR' };
  const content = state.step === 'ready' ? children : <Onboarding key={state.step} user={state.user} step={state.step} refresh={refresh} notice={verificationNotice} />;
  return (
    <SessionContext.Provider value={session} key={session.user.uid}>
      <div className={bare && state.step === 'ready' ? undefined : 'app'}>
        <WorkspaceBar session={session} />
        {content}
      </div>
    </SessionContext.Provider>
  );
}
