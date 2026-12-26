// Tries a lab workbook on the real importer without a database: everything is kept in memory and nothing is sent.
// Prints counts only, never a cell, a site or a person. The file is only read.
//
//   node scripts/ops/import_dry_run.mjs <workbook.xlsx>
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { collectorWorkspace } from '../../profile/collector.mjs';
import { rowsFromBuffer } from '../../workbook/io.mjs';
import { mapColumns, parseCell } from '../../workbook/engine.mjs';
import { workbookSites } from '../../profile/workbook_import.mjs';
const file = process.argv[2], buffer = readFileSync(file), before = createHash('sha256').update(buffer).digest('hex');
const store = new Map(); let seq = 0;
const snap = (path) => { const d = store.get(path); return { id: path.split('/').pop(), ref: docRef(path), exists: !!d, data: () => d, get: (k) => d?.[k], createTime: { toMillis: () => 0 }, updateTime: { seconds: 0, nanoseconds: 0 } }; };
const ms = (v) => (v instanceof Date ? +v : v?.toDate ? +v.toDate() : v);
const query = (path, filters = []) => ({ where: (f, o, v) => query(path, [...filters, [f, o, v]]), orderBy: () => query(path, filters), limit: () => query(path, filters),
  get: async () => { const docs = [...store.keys()].filter((k) => k.startsWith(path + '/') && !k.slice(path.length + 1).includes('/')).map(snap).filter((s) => filters.every(([f, o, v]) => { const x = ms(s.get(f)), y = ms(v); return x == null ? false : o === '==' ? x === y : o === '>=' ? x >= y : o === '<' ? x < y : true; })); return { docs, size: docs.length }; },
  doc: (id = 'auto' + ++seq) => docRef(path + '/' + id) });
const docRef = (path) => ({ path, id: path.split('/').pop(), get: async () => snap(path), collection: (c) => query(path + '/' + c) });
const tx = { get: (r) => r.get(), create: (r, d) => { if (store.has(r.path)) throw Error('exists'); store.set(r.path, d); }, set: (r, d) => store.set(r.path, d), update: (r, d) => store.set(r.path, { ...store.get(r.path), ...d }), delete: (r) => store.delete(r.path) };
const db = { collection: (c) => query(c), runTransaction: (f) => f(tx) };
const auth = { getUser: async (uid) => ({ uid, email: 'dry-run@example.org', emailVerified: true, customClaims: { role: 'COLLECTOR' } }) };
store.set('users/u', { active: true, role: 'COLLECTOR', lab_access: true, display_name: 'Dry run' });
const { rows, sheet } = await rowsFromBuffer(buffer, 'workbook.xlsx');
const { mapping } = mapColumns(rows[0]); const col = (k) => [...mapping].find(([, v]) => v.key === k)?.[0];
const siteMap = {};
for (const e of workbookSites(rows)) {
  const id = 'site-' + e.workbookId, mine = rows.slice(1).filter((r) => String(r[col('site_id')] ?? '').trim() === e.workbookId).map((r) => [parseCell(r[col('latitude')]), parseCell(r[col('longitude')])]).filter(([a, b]) => a.state === 'value' && b.state === 'value').map(([a, b]) => [a.value, b.value]);
  mine.sort((a, b) => a[0] - b[0]); const mid = mine[Math.floor(mine.length / 2)] ?? [40.8, -77.8];
  store.set('siteCatalog/' + id, { site_id: id, site_code: 'S' + e.workbookId, site_name_display: e.workbookName, active: true, latitude: mid[0], longitude: mid[1], site_tolerance_m: 40 });
  siteMap[e.key] = id;
}
const call = (data) => collectorWorkspace({ db, auth, uid: 'u', now: new Date(), data: { action: 'import', fileName: 'workbook.xlsx', fileBase64: buffer.toString('base64'), ...data } });
const info = await call({ mode: 'inspect' });
const req = { sha: info.sha, sheet: info.sheet, siteMap, basis: { nitrate: 'mg-no3-l', phosphate: 'mg-po4-l' } };
const p = await call({ ...req, mode: 'preview' });
const reasons = {}; for (const i of p.issues) { const k = i.message.replace(/-?\d+(\.\d+)?/g, '#').replace(/"[^"]*"/g, '"…"').slice(0, 60); reasons[k] = (reasons[k] ?? 0) + 1; }
console.log('rows', info.count, 'columns', info.columns, 'sites', info.sites.length, 'unrecognized', info.errors.length);
console.log('ready visits', p.records.length, 'readings', p.records.reduce((n, r) => n + r.values, 0), 'below detection', p.records.reduce((n, r) => n + r.belowDetection.length, 0), 'held', p.issues.length, 'empty', p.empty);
console.log('reasons', JSON.stringify(reasons));
const hold = await call({ ...req, mode: 'hold' }), again = await call({ ...req, mode: 'hold' });
const all = p.records.filter((r) => !r.matches.length).map((r) => r.row), t = Date.now();
for (let i = 0; i < 100; i += 20) await call({ ...req, mode: 'stage', selected: all.slice(i, i + 20) });
const rest = (await call({ ...req, mode: 'preview' })).records.filter((r) => !r.matches.length).map((r) => r.row);
for (let i = 0; i < rest.length; i += 20) await call({ ...req, mode: 'stage', selected: rest.slice(i, i + 20) });
const last = await call({ ...req, mode: 'preview' });
const made = [...store].filter(([k]) => /^submissions\/[^/]+$/.test(k)).map(([, v]) => v), ms2 = [...store].filter(([k]) => /\/measurements\//.test(k)).length, temps = [...store].filter(([k, v]) => /\/revisions\/[^/]+$/.test(k) && v.temp_c != null).length;
console.log('kept for a decision', hold.kept, 'again', again.kept, '| stopped after 100, still to do', rest.length, '| drafts', made.length, 'all private drafts', made.every((d) => d.status === 'DRAFT'), 'measurements', ms2, 'water temperatures', temps, '| still new after', last.records.filter((r) => !r.matches.length).length, '|', Math.round((Date.now() - t) / 1000) + 's');
const negatives = [...store].filter(([k, v]) => /\/measurements\//.test(k) && v.value < 0 && v.parameter_code !== 'ORP_MV').length;
console.log('negative values in drafts', negatives, '| file unchanged', createHash('sha256').update(readFileSync(file)).digest('hex') === before);
