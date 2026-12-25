// One definition of who may open what. Firebase keeps the identifiers COLLECTOR, QC_REVIEWER and ADMIN;
// `lab_access` on a verified COLLECTOR separates a lab member from a volunteer.
// web/lib/roles.mjs is an exact copy (the web service deploys from its own folder). A test compares them.

export const LEVELS = ['VOLUNTEER', 'LAB', 'SUPERVISOR', 'ADMIN'];
export const LEVEL_LABELS = {
  VOLUNTEER: 'Volunteer',
  LAB: 'Lab member',
  SUPERVISOR: 'Supervisor',
  ADMIN: 'Admin',
};
const AREAS = {
  VOLUNTEER: [],
  LAB: ['collector'],
  SUPERVISOR: ['collector', 'review', 'website'],
  ADMIN: ['collector', 'review', 'people', 'website'],
};

/**
 * The level an account holds right now. Privileged roles need the signed claim and the stored profile
 * to agree, including the access version, so a half-finished or stale change counts as a volunteer.
 * Returns null when the profile is missing or paused.
 */
export function accountLevel({ claims, profile, emailVerified }) {
  if (!profile || profile.active !== true || !profile.role) return null;
  const privileged =
    profile.role === claims?.role && (!profile.access_version || profile.access_version === claims?.access_version);
  if (privileged && profile.role === 'ADMIN') return 'ADMIN';
  if (privileged && profile.role === 'QC_REVIEWER') return 'SUPERVISOR';
  return profile.lab_access === true && emailVerified === true ? 'LAB' : 'VOLUNTEER';
}

export const canOpen = (level, area) => Boolean(AREAS[level]?.includes(area));
