// What a result cell says when it holds no number. One definition for the lab spreadsheet
// (web/lib/sheet.mjs), both workbook imports and the companion below-detection sheets (workbook/engine.mjs
// and workbook/io.mjs), so the same text means the same thing on every path.
// web/lib/qualifier.mjs is an exact copy (the web service deploys from its own folder). A test compares them.
//
// A below-detection mark is kept exactly as written and never becomes a number. A stated limit such as
// "<0.05" stays text: no value is stored from it. "ND" is read as a below-detection style mark and kept
// as "ND". Whether the lab means "not detected" or something else by it is a lab decision, not made here.

const MISSING = /^(?:na|n\/a|n\.a\.|no data|-|--)$/i;
const LIMIT = String.raw`(?:dl|mdl|lod|loq|rl|(?:\d+(?:\.\d*)?|\.\d+)(?:\s*(?:mg|µg|μg|ug)\/l)?)`;
const BELOW = new RegExp(String.raw`^(?:bdl|nd|below detection(?: limit)?|<\s*${LIMIT})$`, 'i');

/**
 * 'missing' for an empty cell or a no-data mark (NA, N/A, -), 'below_detection' for a below-detection
 * mark (BDL, ND, <DL, <0.05 ...), and null for anything else, which is then read as a number or refused.
 */
export function resultMark(text) {
  const t = String(text ?? '').trim().replace(/\s+/g, ' ');
  if (!t || MISSING.test(t)) return 'missing';
  return BELOW.test(t) ? 'below_detection' : null;
}
