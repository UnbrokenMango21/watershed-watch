import { toCsv, type ExportRow } from './csvExport.mjs';
import { workbook, type Cell } from './xlsx/xlsx.ts';

/** Gives a finished file to the browser. Nothing is uploaded. */
export function saveBlob(blob: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}

/** One table as Excel or CSV. Excel also gets a sheet that explains the file. */
export function saveTable({ rows, name, format, sheet, about, columns = [...new Set(rows.flatMap((row) => Object.keys(row)))] }: { rows: ExportRow[]; name: string; format: 'xlsx' | 'csv'; sheet: string; about: string[]; columns?: string[] }) {
  if (format === 'csv') {
    saveBlob(new Blob([toCsv(rows, columns, { bom: true })], { type: 'text/csv;charset=utf-8' }), name + '.csv');
    return;
  }
  const cell = (value: ExportRow[string]): Cell => (value === true ? 'true' : value === false ? 'false' : value ?? null);
  const file = workbook([
    { name: sheet, rows: [columns, ...rows.map((row) => columns.map((key) => cell(row[key])))] },
    { name: 'About this file', rows: about.map((line) => [line]) },
  ], new Date());
  saveBlob(new Blob([file], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name + '.xlsx');
}
