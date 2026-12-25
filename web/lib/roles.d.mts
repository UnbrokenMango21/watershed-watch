export type Level = 'VOLUNTEER' | 'LAB' | 'SUPERVISOR' | 'ADMIN';
export type Area = 'collector' | 'review' | 'people' | 'website';
export const LEVELS: Level[];
export const LEVEL_LABELS: Record<Level, string>;
export function accountLevel(input: {
  claims: Record<string, unknown> | null | undefined;
  profile: Record<string, unknown> | null | undefined;
  emailVerified: boolean;
}): Level | null;
export function canOpen(level: Level | null | undefined, area: Area): boolean;
