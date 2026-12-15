// All non-native writers share a day guard. Two desktop clients can otherwise both see
// an empty query before either commits. An imported date has no time to disambiguate visits.
import { stableId } from './engine.mjs';

const format = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York' });
export const visitDay = (timestamp) => (timestamp ? format.format(timestamp.toDate?.() ?? timestamp) : '');

export function visitDays(snapshot) {
  return new Set(
    [visitDay(snapshot.get('latest_collected_at')), visitDay(snapshot.get('desktop_collected_at'))].filter(
      Boolean,
    ),
  );
}

export async function indexVisits(db, siteIds) {
  const existing = new Map();
  for (const siteId of new Set(siteIds)) {
    const visits = await db.collection('submissions').where('site_id', '==', siteId).get();
    for (const visit of visits.docs)
      for (const day of visitDays(visit)) {
        const key = siteId + '|' + day;
        existing.set(key, [...(existing.get(key) ?? []), visit.id]);
      }
  }
  return existing;
}

export async function checkDay(tx, db, siteId, date, excluding = '') {
  const day = visitDay(date);
  const guard = db.collection('observationDays').doc(stableId('visit-day', siteId, day));
  // Read before writing to add a precondition even when no visits exist yet.
  await tx.get(guard);
  const start = new Date(day + 'T04:00:00Z');
  const end = new Date(+start + 25 * 3600_000);
  for (const field of ['latest_collected_at', 'desktop_collected_at']) {
    const query = db.collection('submissions').where(field, '>=', start).where(field, '<', end);
    const matches = await tx.get(query);
    if (
      matches.docs.some(
        (s) => s.id !== excluding && s.get('site_id') === siteId && visitDay(s.get(field)) === day,
      )
    )
      return null;
  }
  return (now) => tx.set(guard, { updated_at: now });
}
