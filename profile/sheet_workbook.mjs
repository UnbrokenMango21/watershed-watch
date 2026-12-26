// Formats a lab member's visible sheet as .xlsx. The header names match workbook/engine.mjs, so the file
// can be edited in Excel and imported again. Cells arrive already converted to the stated column unit.
import ExcelJS from 'exceljs';
import { fail, only, text } from './collector_science.mjs';

const MAX_ROWS = 2000, MAX_COLUMNS = 60;

export async function sheetWorkbook(data, now) {
  if (!Array.isArray(data.columns) || !data.columns.length || data.columns.length > MAX_COLUMNS) fail('Choose columns to export.');
  if (!Array.isArray(data.rows) || !data.rows.length || data.rows.length > MAX_ROWS) fail('Export between 1 and 2,000 visits.');
  const columns = data.columns.map((c) => {
    only(c, ['title', 'kind']);
    return { title: text(c.title, 80) ?? '', date: c.kind === 'date' };
  });
  const book = new ExcelJS.Workbook();
  book.creator = 'Watershed Watch';
  book.created = now;
  const sheet = book.addWorksheet('Visits', { views: [{ state: 'frozen', xSplit: 2, ySplit: 1 }] });
  sheet.columns = columns.map((c) => ({ header: c.title, width: Math.min(34, Math.max(11, c.title.length + 3)) }));
  const dayOnly = [];
  for (const row of data.rows) {
    if (!Array.isArray(row) || row.length !== columns.length) fail('The export does not match its columns. Refresh and try again.');
    const number = sheet.rowCount + 1;
    sheet.addRow(row.map((value, i) => {
      if (value == null || value === '') return null;
      if (typeof value === 'number' && Number.isFinite(value)) return value;
      const cell = text(value, 5000);
      if (!columns[i].date || !cell) return cell;
      // Excel has no time zones. Keep the Eastern clock time exactly as recorded.
      const at = /^(\d{4}-\d\d-\d\d)(?:T(\d\d:\d\d))?$/.exec(cell);
      if (at && !at[2]) dayOnly.push([number, i + 1]);
      return at ? new Date(`${at[1]}T${at[2] ?? '00:00'}:00Z`) : cell;
    }));
  }
  columns.forEach((c, i) => { if (c.date) sheet.getColumn(i + 1).numFmt = 'yyyy-mm-dd hh:mm'; });
  // A date with no recorded time shows no time, so it cannot be read as midnight.
  for (const [row, column] of dayOnly) sheet.getRow(row).getCell(column).numFmt = 'yyyy-mm-dd';
  sheet.getRow(1).font = { bold: true };
  sheet.getRow(1).alignment = { wrapText: true, vertical: 'middle' };
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  const about = book.addWorksheet('About this file');
  about.getColumn(1).width = 110;
  for (const line of [
    'Watershed Watch private lab export',
    `Created ${now.toISOString()} (UTC)`,
    'Includes drafts and visits that have not been approved. Do not publish it or share it outside the lab.',
    'Dates and times are US Eastern. An empty Time cell means that only the date was recorded.',
    'Each heading states its unit. Results entered in another unit were converted for this file. The original stays in Watershed Watch.',
    'An empty cell means no result was recorded. It does not mean zero. A result reported as not detected is written as the lab wrote it, such as ND.',
  ]) about.addRow([line]);
  about.getRow(1).font = { bold: true };
  return Buffer.from(await book.xlsx.writeBuffer()).toString('base64');
}
