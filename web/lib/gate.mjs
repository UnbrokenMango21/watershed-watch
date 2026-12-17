// What a signed-in person sees next. This shapes the screen only: the callables, the review API and
// firebase/firestore.rules decide access. Free of Firebase imports so node --test can exercise it.
import { accountLevel, canOpen } from './roles.mjs';

/**
 * @returns {{ step: 'verify'|'profile'|'paused'|'refresh'|'denied'|'ready', level: string|null }}
 * 'refresh' means an administrator changed this account after the current token was issued.
 */
export function nextStep({ verified, emailVerified, profile, claims, area = null }) {
  if (profile?.active === false) return { step: 'paused', level: null };
  if (!verified) return { step: 'verify', level: null };
  if (!profile?.role) return { step: 'profile', level: null };
  const stale = Boolean(profile.access_version) && profile.access_version !== claims?.access_version;
  const level = accountLevel({ claims, profile, emailVerified });
  if (stale) return { step: 'refresh', level };
  if (!level) return { step: 'paused', level: null };
  return { step: !area || canOpen(level, area) ? 'ready' : 'denied', level };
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
