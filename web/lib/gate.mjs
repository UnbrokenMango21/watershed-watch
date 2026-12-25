// What a signed-in person sees next. This shapes the screen only: the callables, the review API and
// firebase/firestore.rules decide access. Free of Firebase imports so node --test can exercise it.
import { accountLevel, canOpen } from './roles.mjs';

/**
 * @returns {{ step: 'verify'|'profile'|'paused'|'refresh'|'denied'|'ready', level: string|null }}
 * 'refresh' means an administrator changed this account after the current token was issued.
 */
export function nextStep({ verified, emailVerified, profile, claims, area = null }) {
  if (profile?.active === false) return { step: 'paused', level: null };
  if (!profile?.role) return { step: 'profile', level: null };
  const stale = Boolean(profile.access_version) && profile.access_version !== claims?.access_version;
  const level = accountLevel({ claims, profile, emailVerified });
  if (stale) return { step: 'refresh', level };
  if (!level) return { step: 'paused', level: null };
  if (!area || canOpen(level, area)) return { step: 'ready', level };
  // Only shared lab work waits for a confirmed address. Everything else is open to any signed-in person.
  return { step: verified ? 'denied' : 'verify', level };
}

/** Lets async work started for one auth event be ignored after a later one. */
export function createAuthSequence() {
  let generation = 0;
  return {
    begin() {
      const mine = ++generation;
      return () => mine === generation;
    },
    invalidate() { generation += 1; },
  };
}
