import type { Area, Level } from './roles.mjs';
export type Step = 'verify' | 'profile' | 'paused' | 'refresh' | 'denied' | 'ready';
export function nextStep(input: {
  verified: boolean;
  emailVerified: boolean;
  profile: Record<string, unknown> | null | undefined;
  claims: Record<string, unknown> | null | undefined;
  area?: Area | null;
}): { step: Step; level: Level | null };
export function createAuthSequence(): { begin(): () => boolean; invalidate(): void };
