// Reading workbooks and writing an import plan. Shared by the command-line import
// (scripts/import_workbook.mjs) and the review console's upload (profile/workbook_import.mjs, deployed with functions),
// so both paths parse cells and write documents in exactly the same way.

import { checkDay } from './visits.mjs';
import ExcelJS from 'exceljs';
import { COLUMN_SPECS, calendarDay, normalizeHeader, parseCell } from './engine.mjs';

export function cellValue(v) {
  if (v == null) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    // A formula, or a filled-down copy of one (sharedFormula), with no saved result was never calculated.
    if ('error' in v || (('formula' in v || 'sharedFormula' in v) && v.result == null)) throw new Error('Resolve Excel errors and recalculate formulas before importing.');
    if ('result' in v) return cellValue(v.result);
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return v.text;
    return null;
  }
  return v;
}

/**
 * One worksheet cell's value. ExcelJS's cell.value leaves out a formula's saved result when it is 0,
 * false or empty text, so a measured 0 from a formula would read as "never calculated" or, for a
 * filled-down formula, as a blank cell. The cell's own result keeps it.
 */
export function readCell(cell) {
  if (cell?.type === ExcelJS.ValueType.Formula) {
    const result = cell.result;
    if (result == null || (typeof result === 'object' && 'error' in result)) throw new Error('Resolve Excel errors and recalculate formulas before importing.');
    return cellValue(result);
  }
  return cellValue(cell?.value);
}

export function rowsFromCsvText(input) {
  // Respect quoted commas, CRLF, escaped quotes and multiline notes. Reject ambiguous rows
  // instead of shifting a reading into the next column or dropping malformed text.
  const text=input.replace(/^\uFEFF/,'');
  const rows=[];
  let values=[],value='',quoted=false,closed=false;
  function endCell(){
    values.push(value===''?null:value);
    if(values.length>100)throw Error('Limit the sheet to 100 columns.');
    value='';closed=false;
  }
  function endRow(){
    endCell();rows.push(values);values=[];
    if(rows.length>10001)throw Error('Limit the sheet to 10,000 data rows.');
  }
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){
      if(c!=='"')value+=c;
      else if(text[i+1]==='"'){value+='"';i++;}
      else{quoted=false;closed=true;}
    }else if(c===',')endCell();
    else if(c==='\r'||c==='\n'){
      endRow();if(c==='\r'&&text[i+1]==='\n')i++;
    }else if(closed)throw Error('Unexpected text after a closing quote.');
    else if(c==='"'){
      if(value)throw Error('Unexpected quote in a CSV cell.');
      quoted=true;
    }else value+=c;
  }
  if(quoted)throw Error('Unclosed CSV quote.');
  if(value||closed||values.length)endRow();
  return rows;
}

/** Rows of one sheet (the first by default). CSV files have a single sheet named "CSV". */
export async function rowsFromBuffer(buffer, fileName, sheetName) {
  if (String(fileName).toLowerCase().endsWith('.csv')) {
    return { sheet: 'CSV', sheets: ['CSV'], rows: rowsFromCsvText(Buffer.from(buffer).toString('utf8')) };
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = sheetName ? wb.getWorksheet(sheetName) : wb.worksheets[0];
  if (!ws) throw new Error(`Sheet "${sheetName}" not found`);
  if (ws.rowCount > 10001 || ws.columnCount > 100) throw new Error('Limit the sheet to 10,000 data rows and 100 columns.');
  const notes = wb.worksheets.find(s => /^(read[ _-]?me|metadata)$/i.test(s.name));
  const metadata = [];
  if (notes) {
    if (notes.rowCount > 500 || notes.columnCount > 50) throw new Error('Metadata sheet is too large.');
    notes.eachRow(r => { const text = []; for (let c = 1; c < r.values.length; c += 1) text.push(readCell(r.getCell(c))); metadata.push(text.join(' ').trim()); });
    if (metadata.join('').length > 60000) throw new Error('Metadata text is too long.');
  }
  const rows = [];
  ws.eachRow({ includeEmpty: true }, (row, n) => {
    const vals = []; for (let c = 1; c <= ws.columnCount; c += 1) vals.push(readCell(row.getCell(c)));
    rows[n - 1] = vals;
  });
  return { metadata, sheet: ws.name, sheets: wb.worksheets.map((w) => w.name), rows: rows.map((r) => r ?? []) };
}

/**
 * Per-site sheets (named by workbook site ID) still say "BDL" where the single sheet went blank.
 * Returns Map("site-id|yyyy-mm-dd" -> Map(parameter code -> { qualifier, sheet, row, file })).
 * `qualifier` is the cell text exactly as written, so "<DL" never becomes "BDL".
 * The map's `warnings` lists result cells and dates on those sheets that could not be read, so a mark
 * is never dropped without a word.
 */
export async function belowDetectionFromBuffer(buffer, sites, { file = null } = {}) {
  const map = new Map();
  map.warnings = [];
  if (!buffer) return map;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const where = (sheet, row) => `${file ? file + ' ' : ''}sheet "${sheet}" row ${row}`;
  for (const site of sites) {
    const ws = wb.getWorksheet(String(site.workbook_site_id));
    if (!ws) continue;
    const header = [];
    ws.getRow(1).eachCell({ includeEmpty: true }, (cell, c) => { header[c] = normalizeHeader(readCell(cell)); });
    ws.eachRow((row, n) => {
      if (n === 1) return;
      const marks = [];
      row.eachCell((cell, c) => {
        const spec = COLUMN_SPECS.find((s) => s.kind === 'measurement' && s.match.includes(header[c]));
        if (!spec) return;
        const parsed = parseCell(readCell(cell));
        if (parsed.state === 'below_detection') marks.push([spec, parsed.raw]);
        else if (parsed.state === 'invalid') map.warnings.push(`Companion ${where(ws.name, n)}: ${spec.display} "${parsed.raw}" is neither a number nor a below-detection mark, so it was not read.`);
      });
      if (!marks.length) return;
      const raw = readCell(row.getCell(1));
      const day = calendarDay(raw);
      if (!day) {
        map.warnings.push(`Companion ${where(ws.name, n)}: date "${raw ?? ''}" could not be read, so its below-detection marks (${marks.map(([spec]) => spec.display).join(', ')}) were not applied.`);
        return;
      }
      const key = `${site.site_id}|${day}`;
      if (!map.has(key)) map.set(key, new Map());
      for (const [spec, qualifier] of marks) map.get(key).set(spec.parameter, { qualifier, sheet: ws.name, row: n, file });
    });
  }
  return map;
}

/**
 * The companion below-detection data for one upload, read the same way by every import path:
 * a separate companion workbook when one is given, and the uploaded workbook's own per-site sheets.
 * Where both mark the same visit and result, the separate companion file wins.
 */
export async function companionBelowDetection({ buffer, fileName, companion, companionName, sites }) {
  const own = String(fileName ?? '').toLowerCase().endsWith('.xlsx') ? await belowDetectionFromBuffer(buffer, sites, { file: fileName }) : Object.assign(new Map(), { warnings: [] });
  const extra = companion ? await belowDetectionFromBuffer(companion, sites, { file: companionName ?? 'companion workbook' }) : Object.assign(new Map(), { warnings: [] });
  for (const [key, results] of extra) own.set(key, new Map([...(own.get(key) ?? []), ...results]));
  own.warnings = [...own.warnings, ...extra.warnings];
  return own;
}

export const countBelowDetection = (map) => [...map.values()].reduce((n, s) => n + s.size, 0);

export const batchIdFor = (fileSha256) => `wb-${fileSha256.slice(0, 16)}`;

/**
 * Writes a checked plan: one batch record, then each submission with its revision and measurements,
 * then server validation. Existing submissions (same deterministic ID) are skipped, never overwritten.
 */
export async function applyImportPlan({ db, Timestamp, GeoPoint, plan, fileName, fileSha256, sheet, importerUid, collectorId, now, runValidationForSubmission, onRecord = () => {} }) {
  if (plan.errors.length) throw new Error('The plan has errors; nothing was written.');
  const toFs = (v) => {
    if (v instanceof Date) return Timestamp.fromDate(v);
    if (Array.isArray(v)) return v.map(toFs);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toFs(x)]));
    return v;
  };
  const batchId = batchIdFor(fileSha256);
  const batchDoc=db.collection('importBatches').doc(batchId);
  await db.runTransaction(async tx=>{
    const previous=await tx.get(batchDoc);
    if(previous.exists){
      if(previous.get('file_sha256')!==fileSha256)throw Error('Batch identifier conflict. Contact the project administrator.');
      return;
    }
    tx.create(batchDoc,toFs({
    batch_id: batchId, kind: 'SUPERVISOR_WORKBOOK', file_name: fileName, file_sha256: fileSha256, sheet,
    importer_user_id: importerUid, collector_attribution: collectorId, created_at: now, rows: plan.summary.rows, records: plan.records.length,
    schema_version: '0.2.0',
    }));
  });

  let created = 0; let skipped = 0;
  const statuses = {};
  for (const r of plan.records) {
    const subRef = db.collection('submissions').doc(r.submission.submission_id);
    const added=await db.runTransaction(async tx=>{
      if((await tx.get(subRef)).exists)return false;
      const reserve=await checkDay(tx,db,r.siteId,r.revision.collected_at);
      if(!reserve)return false;
      reserve(now);
      const revRef = subRef.collection('revisions').doc(r.revision.revision_id);
      tx.create(subRef, toFs({ ...r.submission, import_batch_id: batchId, science_editors: [importerUid] }));
      // Keep GeoPoint intact. Converting the instance as a plain object loses its Firestore type.
      tx.create(revRef, { ...toFs(r.revision), location: new GeoPoint(r.revision.latitude, r.revision.longitude) });
      for (const m of r.measurements) tx.create(revRef.collection('measurements').doc(m.measurement_id), toFs({ ...m, entered_at: now }));
      return true;
    });
    if(!added){skipped+=1;continue;}
    await runValidationForSubmission({ db, Timestamp, submissionId: r.submission.submission_id, now: new Date() });
    const status = (await subRef.get()).get('status') ?? 'UNKNOWN';
    statuses[status] = (statuses[status] ?? 0) + 1;
    onRecord(r, status);
    created += 1;
  }
  return { batchId, created, skipped, statuses };
}
