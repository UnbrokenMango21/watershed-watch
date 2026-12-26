// Spreadsheet upload from the review console. Same engine and writer as scripts/import_workbook.mjs.
//
// Three steps, each a separate call so nothing is written by surprise:
//   inspect: read the file, report the columns and the distinct workbook sites (writes nothing)
//   check:   with the reviewer's confirmed site mapping, check every row (writes nothing)
//   apply:   the same check again on the server, then write only if every row passes
// Only an active QC_REVIEWER or ADMIN may call it. Rows are collected by the import itself
// ('import:supervisor-workbook'). The importing reviewer is recorded as a science editor, so another
// reviewer must decide the imported visits.

import { createHash } from 'node:crypto';
import { AccessError, currentAccount } from './access.mjs';
import { buildImportPlan, mapColumns } from '../workbook/engine.mjs';
import { indexVisits } from '../workbook/visits.mjs';
import { applyImportPlan, batchIdFor, companionBelowDetection, countBelowDetection, rowsFromBuffer } from '../workbook/io.mjs';

const fail = (code, message) => { throw new AccessError(code, message); };
const REVIEWERS = new Set(['QC_REVIEWER', 'ADMIN']);
const MODES = new Set(['inspect', 'check', 'apply']);
const NITRATE = new Set(['mg-no3-l', 'mg-n-l']);
const PHOSPHATE = new Set(['mg-po4-l', 'mg-p-l']);
const MAX_BYTES = 6 * 1024 * 1024;
export const IMPORT_COLLECTOR_ID = 'import:supervisor-workbook';

const key = (id, name) => `${String(id ?? '').trim()}|${String(name ?? '').trim().toLowerCase().replace(/\s+/g, ' ')}`;

export function decode(value, label, required) {
  if (value == null || value === '') { if (required) fail('invalid-argument', `${label} is missing.`); return null; }
  if (typeof value !== 'string' || value.length > Math.ceil(MAX_BYTES * 4 / 3) + 16) fail('invalid-argument', `${label} is too large (6 MB limit).`);
  const buffer = Buffer.from(value, 'base64');
  if (buffer.length === 0) fail('invalid-argument', `${label} is empty.`);
  return buffer;
}

async function requireActiveReviewer({ db, auth, uid }) {
  const account = await currentAccount(auth, uid);
  const role = account.customClaims?.role;
  if (!REVIEWERS.has(role)) fail('permission-denied', 'Only reviewers and administrators can import spreadsheets.');
  const profile = (await db.collection('users').doc(uid).get()).data();
  if (!profile || profile.active !== true || profile.role !== role
    || (Object.hasOwn(profile, 'access_version') && profile.access_version !== account.customClaims?.access_version)) {
    fail('permission-denied', 'Active reviewer authorization is required.');
  }
}

export async function catalogSites(db) {
  const snapshot = await db.collection('siteCatalog').where('active', '==', true).get();
  return snapshot.docs.map((d) => ({ ...d.data(), site_id: d.get('site_id') ?? d.id }))
    .filter((s) => !/^(TEST|SYN)(?:[-_]|$)/i.test(String(s.site_code ?? '')) && !/^site-(test|synthetic)/i.test(s.site_id));
}

/** Distinct (workbook site ID, site name) pairs with their row counts, in first-seen order. */
export function workbookSites(rows, columns = {}) {
  const [header, ...body] = rows;
  const { mapping } = mapColumns(header ?? [], columns);
  let idCol = -1; let nameCol = -1;
  for (const [index, spec] of mapping) { if (spec.key === 'site_id') idCol = index; if (spec.key === 'site_name') nameCol = index; }
  const found = new Map();
  if (idCol < 0) return [];
  for (const cells of body) {
    if (!cells || cells.every((c) => c == null || String(c).trim() === '')) continue;
    const id = String(cells[idCol] ?? '').trim(); const name = String(cells[nameCol] ?? '').trim();
    const k = key(id, name);
    const entry = found.get(k) ?? { key: k, workbookId: id, workbookName: name, rows: 0 };
    entry.rows += 1; found.set(k, entry);
  }
  return [...found.values()];
}

export function suggest(entry, sites) {
  const name = entry.workbookName.toLowerCase().replace(/\s+/g, ' ');
  const hit = sites.find((s) => [s.site_name_display, s.site_code, s.workbook_name, ...(s.workbook_aliases ?? [])]
    .some((v) => v && String(v).trim().toLowerCase().replace(/\s+/g, ' ') === name))
    ?? sites.find((s) => s.workbook_site_id != null && String(s.workbook_site_id) === entry.workbookId);
  return hit?.site_id ?? null;
}

/** Builds the engine's site list from the reviewer's confirmed mapping (workbook pair -> catalog site). */
export function mappedSites(entries, sites, siteMap) {
  const byId = new Map(sites.map((s) => [s.site_id, s]));
  const perWorkbookId = new Map();
  for (const entry of entries) {
    const target = siteMap[entry.key];
    if (!target) continue;
    const site = byId.get(target);
    if (!site) fail('invalid-argument', `Site "${target}" is not an active catalog site.`);
    const current = perWorkbookId.get(entry.workbookId);
    if (current && current.site_id !== site.site_id) fail('invalid-argument', `Workbook site ID ${entry.workbookId} is mapped to two different catalog sites. One ID must mean one site.`);
    const names = current ? [...current.names, entry.workbookName] : [entry.workbookName];
    perWorkbookId.set(entry.workbookId, { site_id: site.site_id, site, names });
  }
  return [...perWorkbookId.entries()].map(([workbookId, { site, names }]) => ({
    ...site, workbook_site_id: workbookId, workbook_name: names[0], workbook_aliases: names.slice(1),
  }));
}

export async function runWorkbookImport({ db, auth, uid, data, Timestamp, GeoPoint, runValidationForSubmission, now = new Date() }) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail('invalid-argument', 'Unsupported import request.');
  const allowed = ['mode', 'fileName', 'fileBase64', 'sheet', 'bdlBase64', 'basis', 'siteMap'];
  if (Object.keys(data).some((k) => !allowed.includes(k))) fail('invalid-argument', 'Unsupported import fields.');
  const mode = data.mode;
  if (!MODES.has(mode)) fail('invalid-argument', 'Choose inspect, check or apply.');
  const fileName = typeof data.fileName === 'string' ? data.fileName.trim().slice(0, 200) : '';
  if (!/\.(xlsx|csv)$/i.test(fileName)) fail('invalid-argument', 'Upload an .xlsx or .csv file.');
  await requireActiveReviewer({ db, auth, uid });

  const buffer = decode(data.fileBase64, 'The spreadsheet', true);
  const fileSha256 = createHash('sha256').update(buffer).digest('hex');
  let read;
  try { read = await rowsFromBuffer(buffer, fileName, typeof data.sheet === 'string' && data.sheet ? data.sheet : undefined); }
  catch (error) { fail('invalid-argument', `The file could not be read: ${String(error?.message ?? error).slice(0, 160)}`); }
  const { sheet, sheets, rows } = read;
  const sites = await catalogSites(db);
  const entries = workbookSites(rows);
  const header = rows[0] ?? [];
  const { mapping, errors: columnErrors } = mapColumns(header);
  const columns = header.map((h, index) => ({ header: h == null ? '' : String(h), field: mapping.get(index)?.key ?? null }))
    .filter((c) => c.header.trim() !== '' || c.field);

  const base = {
    fileName, fileSha256, batchId: batchIdFor(fileSha256), sheet, sheets, columns, columnErrors,
    workbookSites: entries.map((e) => ({ ...e, suggestion: suggest(e, sites) })),
    catalog: sites.map((s) => ({ siteId: s.site_id, name: s.site_name_display ?? s.site_code ?? s.site_id, publicName: s.site_name_public ?? null, code: s.site_code ?? null }))
      .sort((a, b) => String(a.name).localeCompare(String(b.name))),
  };
  if (mode === 'inspect') return base;

  const basis = data.basis ?? {};
  if (!NITRATE.has(basis.nitrate) || !PHOSPHATE.has(basis.phosphate)) fail('invalid-argument', 'State how nitrate and phosphate were reported before checking.');
  const siteMap = data.siteMap && typeof data.siteMap === 'object' && !Array.isArray(data.siteMap) ? data.siteMap : {};
  const engineSites = mappedSites(entries, sites, siteMap);
  const bdlBuffer = decode(data.bdlBase64, 'The below-detection workbook', false);
  const belowDetection = await companionBelowDetection({ buffer, fileName, companion: bdlBuffer, sites: engineSites });
  const plan = buildImportPlan({
    rows, sheetName: sheet, fileName, fileSha256, sites: engineSites, basis, belowDetection, importerUid: IMPORT_COLLECTOR_ID, now,
  });
  const names = new Map(sites.map((s) => [s.site_id, s.site_name_display ?? s.site_code ?? s.site_id]));
  const result = {
    ...base,
    summary: plan.summary ? { ...plan.summary, perSite: Object.entries(plan.summary.perSite).map(([siteId, count]) => ({ siteId, name: names.get(siteId) ?? siteId, count })) } : null,
    errors: plan.errors.slice(0, 300), errorCount: plan.errors.length,
    // Companion sheet cells that could not be read come first, so no mark is dropped without a word.
    warnings: [...belowDetection.warnings, ...plan.warnings].slice(0, 300), warningCount: belowDetection.warnings.length + plan.warnings.length,
    belowDetectionCount: countBelowDetection(belowDetection),
    preview: plan.records.slice(0, 8).map((r) => ({
      site: names.get(r.siteId) ?? r.siteId, day: r.day,
      readings: r.measurements.map((m) => `${m.display_name ?? m.parameter_code} ${m.entered_value ?? m.value} ${m.entered_unit_code ?? m.unit_code ?? ''}`.trim()),
    })),
    existing: 0,
  };
  if (plan.records.length) {
    const refs = plan.records.map((r) => db.collection('submissions').doc(r.submission.submission_id));
    const snaps = await db.getAll(...refs);
    const visits=await indexVisits(db, plan.records.map(r=>r.siteId));
    result.existing = snaps.filter((s,i)=>s.exists||visits.has(plan.records[i].siteId+'|'+plan.records[i].day)).length;
  }
  if (mode === 'check') return result;

  if (plan.errors.length) fail('failed-precondition', 'Every row must pass before anything is written. Fix the problems listed and check again.');
  if (!plan.records.length) fail('failed-precondition', 'There are no readings to import.');
  const applied = await applyImportPlan({
    db, Timestamp, GeoPoint, plan, fileName, fileSha256, sheet, importerUid: uid, collectorId: IMPORT_COLLECTOR_ID, now, runValidationForSubmission,
  });
  return { ...result, applied };
}

