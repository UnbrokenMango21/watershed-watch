import { createHash } from 'node:crypto';
import { rowsFromBuffer, batchIdFor } from '../workbook/io.mjs';
import { buildImportPlan, mapColumns } from '../workbook/engine.mjs';
import { decode, catalogSites, workbookSites, suggest, mappedSites } from './workbook_import.mjs';
import { editable, eastern, fail, only, text } from './collector_science.mjs';

// Never accept a client-built plan. Reparse, remap, and recheck selected rows on the server.
// Deterministic workbook IDs remain compatible with the command-line and reviewer imports.
export async function collectorImport({ db, data, now, uid, accessFor, createDraft, findVisit, siteFor }) {
  only(data, ['action','mode','fileName','fileBase64','sheet','siteMap','basis','selected','sha']);
  const fileName = text(data.fileName);
  if (!/\.(xlsx|csv)$/i.test(fileName ?? '')) fail('Select an Excel workbook or CSV.');
  const buffer = decode(data.fileBase64, 'Spreadsheet', true);
  const fileSha256 = createHash('sha256').update(buffer).digest('hex');
  let input;
  try { input = await rowsFromBuffer(buffer, fileName, text(data.sheet)); }
  catch { fail('Could not read this sheet. Check the file, formulas and dates.'); }
  const { rows, sheet, sheets, metadata = [] } = input;
  if (!rows.length || rows.length > 2001 || rows.some(r => r.length > 100)) fail('Use up to 2,000 visits and 100 columns in each sheet.');
  const sites = await catalogSites(db);
  const entries = workbookSites(rows);
  const { mapping, errors } = mapColumns(rows[0]);
  if (data.mode === 'inspect') return {
    sheet, sheets, metadata, errors, sha: fileSha256, columns: mapping.size, count: rows.length - 1,
    sites: entries.map(e => ({ ...e, suggestion: suggest(e, sites) })),
  };
  if (data.sha !== fileSha256 || !['preview','stage'].includes(data.mode) || errors.length) fail('Inspect the file and resolve its column names first.');
  if (!['mg-no3-l','mg-n-l'].includes(data.basis?.nitrate) || !['mg-po4-l','mg-p-l'].includes(data.basis?.phosphate)) fail('Confirm how nitrate and phosphate were reported.');
  const mapped = mappedSites(entries, sites, data.siteMap ?? {});
  const plan = buildImportPlan({ rows, sheetName: sheet, fileName, fileSha256, sites: mapped, basis: data.basis, importerUid: uid, now, staging: true });
  const issues = new Map();
  for (const message of [...plan.errors,...plan.warnings]) {
    const match = message.slice(sheet.length).match(/^ row (\d+): (.*)$/s);
    if (!match) fail(message);
    const n = Number(match[1]);
    issues.set(n, [...(issues.get(n) ?? []), match[2]]);
  }
  const dateColumn = [...mapping].find(([,v]) => v.key === 'date')[0];
  const siteColumn = [...mapping].find(([,v]) => v.key === 'site_id')[0];
  const rowKeys = new Map();
  for (const [index,row] of rows.entries()) {
    if (!index) continue;
    const d = row[dateColumn];
    const siteId = mapped.find(s => s.workbook_site_id === String(row[siteColumn] ?? '').trim())?.site_id;
    if (!siteId || !d) continue;
    const key = siteId + '|' + (d instanceof Date ? d.toISOString().slice(0,10) : String(d).trim());
    const previous = rowKeys.get(key);
    if (previous) for (const n of [previous,index+1]) issues.set(n, ['Duplicate site and date in sheet. Reconcile both rows.']);
    rowKeys.set(key,index+1);
  }
  const valid = plan.records.filter(r => !issues.has(r.rowNumber));
  if (data.mode === 'preview') {
    const existing = new Map();
    for (const siteId of new Set(valid.map(r => r.siteId))) {
      const visits = await db.collection('submissions').where('site_id','==',siteId).get();
      for (const visit of visits.docs) {
        const key = siteId + '|' + eastern(visit.get('latest_collected_at')).slice(0,10);
        existing.set(key, [...(existing.get(key) ?? []), visit.id]);
      }
    }
    const records = valid.map(r => {
      const matches = existing.get(r.siteId + '|' + r.day) ?? [];
      const incoming = editable(r.revision,r.measurements);
      return { row: r.rowNumber, siteId: r.siteId, day: r.day, matches, values: r.measurements.length + Number(r.revision.temp_c != null),
        ...(matches.length === 1 ? { incoming: { temp: incoming.temp_entered_value, readings: incoming.readings } } : {}) };
    });
    return { records, issues: [...issues].sort(([a],[b]) => a-b).map(([row, messages]) => ({ row, message: messages.join(' ') })) };
  }
  if (!Array.isArray(data.selected) || !data.selected.length || data.selected.length > 20 || new Set(data.selected).size !== data.selected.length) fail('Select between 1 and 20 distinct rows.');
  const chosen = valid.filter(r => data.selected.includes(r.rowNumber));
  if (chosen.length !== data.selected.length) fail('Only checked, unambiguous rows may be staged.');
  const batchId = batchIdFor(fileSha256);
  return db.runTransaction(async tx => {
    if (!(await accessFor(tx)).lab) fail('Lab access is required.', 'permission-denied');
    for (const s of mapped) {
      const current = await siteFor(tx,db,s.site_id);
      if (current.latitude !== s.latitude || current.longitude !== s.longitude) fail('Site changed. Preview again.');
    }
    for (const record of chosen) {
      if ((await findVisit(tx,db,record.siteId,record.revision.collected_at)).length
          || (await tx.get(db.collection('submissions').doc(record.submission.submission_id))).exists) {
        fail('Row ' + record.rowNumber + ' matches an existing visit. Preview again to compare it.', 'already-exists');
      }
    }
    // Keep the original metadata private. Each selection has its own actor and mapping record.
    const source = db.collection('importBatches').doc(batchId).collection('selections').doc();
    tx.create(source, { file_sha256: fileSha256, file_name: fileName, sheet, metadata, selected: data.selected,
      actor: uid, at: now, basis: { nitrate: data.basis.nitrate, phosphate: data.basis.phosphate },
      sites: mapped.map(s => ({ workbook_id: s.workbook_site_id, site_id: s.site_id })) });
    const ids = chosen.map(r => {
      const revision = { ...r.revision, collection_stage: r.measurements.some(m => m.analysis_stage === 'LAB') ? 'LAB_PENDING' : 'DRAFT' };
      return createDraft(tx,db,uid,revision,r.measurements,now,{ ...r.submission.import_source, batch: batchId, selection: source.id });
    });
    return { ids };
  });
}
