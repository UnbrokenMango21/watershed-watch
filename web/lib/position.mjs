// Where a visit's position came from. The phones write exactly the same line (Position.kt and Position.swift),
// because the record has no field for it: a position nobody read from a GPS says so in the field notes, and
// its accuracy is the collector's own estimate. No Firebase imports (tests/qc/position.test.mjs).

const LINE = /\[Position (typed in|placed on a map) by the collector, not read by GPS\. Within about (\d+) m by their estimate\.\]/g;
const WORDS = { typed: 'typed in', map: 'placed on a map' };
export const ESTIMATES_M = [10, 50, 100, 500];

/** 'gps', 'typed' or 'map'. A visit without the line is a GPS reading, as it is on the phones. */
export function positionSource(notes) {
  const found = [...String(notes ?? '').matchAll(LINE)][0]?.[1];
  return Object.keys(WORDS).find((key) => WORDS[key] === found) ?? 'gps';
}

/** The notes with the right line for this source, once, after the collector's own words. Null when nothing is left. */
export function notesFor(notes, source, meters) {
  const own = String(notes ?? '').replace(LINE, '').trim();
  const estimate = Number(meters);
  const line = WORDS[source] && Number.isFinite(estimate) && meters !== '' && meters != null
    ? `[Position ${WORDS[source]} by the collector, not read by GPS. Within about ${Math.round(estimate)} m by their estimate.]` : '';
  return [own, line].filter(Boolean).join('\n') || null;
}

function degrees(text, positive, negative) {
  let value = text.trim().replaceAll('\u2212', '-').toUpperCase().replaceAll('°', '').trim();
  const letter = [positive, negative].find((item) => value.endsWith(item));
  if (letter) value = value.slice(0, -1).trim();
  if (!/^[+-]?\d{1,3}(\.\d+)?$/.test(value) || (letter && /^[+-]/.test(value))) return null;
  return letter === negative ? -Number(value) : Number(value);
}

/** Reads "40.7934, -77.8600" copied from a map or a notebook. Null when it is not a pair of coordinates. */
export function pastedCoordinates(text) {
  const parts = String(text ?? '').split(',');
  if (parts.length !== 2 || !parts[0].includes('.')) return null;
  const latitude = degrees(parts[0], 'N', 'S'), longitude = degrees(parts[1], 'E', 'W');
  if (latitude == null || longitude == null || Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || (!latitude && !longitude)) return null;
  return { latitude, longitude };
}
