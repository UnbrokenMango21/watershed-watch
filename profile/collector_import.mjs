import { createHash } from 'node:crypto';
import { rowsFromBuffer, batchIdFor, companionBelowDetection, countBelowDetection } from '../workbook/io.mjs';
import { buildImportPlan, calendarDay, mapColumns } from '../workbook/engine.mjs';
import { decode, catalogSites, workbookSites, suggest, mappedSites } from './workbook_import.mjs';
import { checkDay, indexVisits } from '../workbook/visits.mjs';
import { editable, fail, only, text } from './collector_science.mjs';

// Never accept a client-built plan. Reparse, remap, and recheck selected rows on the server.
// Deterministic workbook IDs remain compatible with the command-line and reviewer imports.
export async function collectorImport({ db, data, now, uid, accessFor, createDraft, siteFor }) {
  only(data, ['action', 'mode', 'fileName', 'fileBase64', 'bdlBase64', 'sheet', 'siteMap', 'basis', 'selected', 'sha']);
  const fileName = text(data.fileName);
  if (!/\.(xlsx|csv)$/i.test(fileName ?? '')) fail('Select an Excel workbook or CSV.');
  const buffer = decode(data.fileBase64, 'Spreadsheet', true);
  const fileSha256 = createHash('sha256').update(buffer).digest('hex');
  let input;
  try {
    input = await rowsFromBuffer(buffer, fileName, text(data.sheet));
  } catch {
    fail('Could not read this sheet. Check the file, formulas and dates.');
  }
  const { rows, sheet, sheets, metadata = [] } = input;
  if (!rows.length || rows.length > 2001 || rows.some((r) => r.length > 100))
    fail('Use up to 2,000 visits and 100 columns in each sheet.');
  const sites = await catalogSites(db);
  const entries = workbookSites(rows);
  const { mapping, errors } = mapColumns(rows[0]);
  if (data.mode === 'inspect')
    return {
      sheet,
      sheets,
      metadata,
      errors,
      sha: fileSha256,
      columns: [...mapping.values()].filter((c) => c.kind !== 'reference').length,
      skipped: [...mapping.values()].filter((c) => c.kind === 'reference').map((c) => c.title),
      count: rows.length - 1,
      sites: entries.map((e) => ({ ...e, suggestion: suggest(e, sites) })),
    };
  if (data.sha !== fileSha256 || !['preview', 'stage'].includes(data.mode) || errors.length)
    fail('Inspect the file and resolve its column names first.');
  if (
    !['mg-no3-l', 'mg-n-l'].includes(data.basis?.nitrate) ||
    !['mg-po4-l', 'mg-p-l'].includes(data.basis?.phosphate)
  )
    fail('Confirm how nitrate and phosphate were reported.');
  const mapped = mappedSites(entries, sites, data.siteMap ?? {});
  // Companion below-detection sheets are read exactly as the reviewer import reads them, so a result
  // that is blank on this sheet but "BDL" on its per-site sheet keeps that qualifier and its source.
  let belowDetection;
  try {
    belowDetection = await companionBelowDetection({ buffer, fileName, companion: decode(data.bdlBase64, 'The below-detection workbook', false), sites: mapped });
  } catch (error) {
    if (error?.code) throw error;
    fail('Could not read the below-detection workbook. Check the file.');
  }
  const plan = buildImportPlan({
    rows,
    sheetName: sheet,
    fileName,
    fileSha256,
    sites: mapped,
    basis: data.basis,
    belowDetection,
    importerUid: uid,
    now,
    staging: true,
  });
  const issues = new Map();
  for (const message of [...plan.errors, ...plan.warnings]) {
    const match = message.slice(sheet.length).match(/^ row (\d+): (.*)$/s);
    if (!match) fail(message);
    const n = Number(match[1]);
    issues.set(n, [...(issues.get(n) ?? []), match[2]]);
  }
  const dateColumn = [...mapping].find(([, v]) => v.key === 'date')[0];
  const siteColumn = [...mapping].find(([, v]) => v.key === 'site_id')[0];
  const rowKeys = new Map();
  for (const [index, row] of rows.entries()) {
    if (!index) continue;
    const d = row[dateColumn];
    const siteId = mapped.find((s) => s.workbook_site_id === String(row[siteColumn] ?? '').trim())?.site_id;
    if (!siteId || !d) continue;
    const key = siteId + '|' + (calendarDay(d) ?? String(d).trim());
    const previous = rowKeys.get(key);
    if (previous)
      for (const n of [previous, index + 1])
        issues.set(n, ['Duplicate site and date in sheet. Reconcile both rows.']);
    rowKeys.set(key, index + 1);
  }
  const valid = plan.records.filter((r) => !issues.has(r.rowNumber));
  if (data.mode === 'preview') {
    const existing = await indexVisits(
      db,
      valid.map((r) => r.siteId),
    );
    const records = valid.map((r) => {
      const matches = existing.get(r.siteId + '|' + r.day) ?? [];
      const incoming = editable(r.revision, r.measurements);
      return {
        row: r.rowNumber,
        siteId: r.siteId,
        day: r.day,
        matches,
        values: r.measurements.length + Number(r.revision.temp_c != null),
        belowDetection: r.belowDetection.map((b) => b.display_name),
        ...(matches.length === 1
          ? {
              incoming: {
                temp: incoming.temp_entered_value,
                air: incoming.air_temp_entered_value,
                readings: incoming.readings,
              },
            }
          : {}),
      };
    });
    return {
      records,
      belowDetectionCount: countBelowDetection(belowDetection),
      notices: belowDetection.warnings,
      issues: [...issues]
        .sort(([a], [b]) => a - b)
        .map(([row, messages]) => ({ row, message: messages.join(' ') })),
    };
  }
  if (
    !Array.isArray(data.selected) ||
    !data.selected.length ||
    data.selected.length > 20 ||
    new Set(data.selected).size !== data.selected.length
  )
    fail('Select between 1 and 20 distinct rows.');
  const chosen = valid.filter((r) => data.selected.includes(r.rowNumber));
  if (chosen.length !== data.selected.length) fail('Only checked, unambiguous rows may be staged.');
  const batchId = batchIdFor(fileSha256);
  return db.runTransaction(async (tx) => {
    await accessFor(tx); // Refuses an account whose lab access ended after the preview.
    for (const s of mapped) {
      const current = await siteFor(tx, db, s.site_id);
      if (current.latitude !== s.latitude || current.longitude !== s.longitude)
        fail('Site changed. Preview again.');
    }
    const reservations = [];
    for (const record of chosen) {
      const reserve = await checkDay(tx, db, record.siteId, record.revision.collected_at);
      if (
        !reserve ||
        (await tx.get(db.collection('submissions').doc(record.submission.submission_id))).exists
      ) {
        fail(
          'Row ' + record.rowNumber + ' matches an existing visit. Preview again to compare it.',
          'already-exists',
        );
      }
      reservations.push(reserve);
    }
    reservations.forEach((reserve) => reserve(now));
    // Keep the original metadata private. Each selection has its own actor and mapping record.
    // Retain original mapped cell values, including missing-value markers, in the private
    // selection record. Never copy workbook comments into a QC decision or public view.
    const originals = chosen.map((r) => ({
      row: r.rowNumber,
      below_detection: r.belowDetection,
      cells: Object.fromEntries(
        [...mapping].map(([column, spec]) => [spec.key, rows[r.rowNumber - 1][column] ?? null]),
      ),
    }));
    if (Buffer.byteLength(JSON.stringify(originals)) > 600_000)
      fail('The selected notes are too long. Select fewer rows.');
    const source = db.collection('importBatches').doc(batchId).collection('selections').doc();
    tx.create(source, {
      file_sha256: fileSha256,
      file_name: fileName,
      sheet,
      metadata,
      originals,
      selected: data.selected,
      actor: uid,
      at: now,
      basis: { nitrate: data.basis.nitrate, phosphate: data.basis.phosphate },
      sites: mapped.map((s) => ({ workbook_id: s.workbook_site_id, site_id: s.site_id })),
    });
    const ids = chosen.map((r) => {
      const revision = {
        ...r.revision,
        collection_stage: r.measurements.some((m) => m.analysis_stage === 'LAB') ? 'LAB_PENDING' : 'DRAFT',
      };
      return createDraft(tx, db, uid, revision, r.measurements, now, {
        ...r.submission.import_source,
        batch: batchId,
        selection: source.id,
      });
    });
    return { ids };
  });
}
