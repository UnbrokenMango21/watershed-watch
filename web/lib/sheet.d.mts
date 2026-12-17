export type SheetReading = { value: number | string; unit: string; stage?: string; analyzed?: string; method?: string; instrument?: string; exception?: string; notes?: string };
export type SheetScience = { fields: Record<string, string | number | null>; readings: Record<string, SheetReading> };
export type SheetColumn = {
  key: string; title: string; kind: 'site' | 'date' | 'reading' | 'temperature' | 'number' | 'choice' | 'text' | 'lab'; width: number;
  unit?: string; units?: string[]; scale?: Record<string, number>; lab?: boolean; readOnly?: boolean; modern?: boolean; corrections?: boolean;
  choices?: string[]; labels?: Record<string, string>; part?: 'analyzed' | 'method'; max?: number;
};
export type ColumnFilter = { text?: string; min?: number | null; max?: number | null; empty?: 'empty' | 'filled' | '' };
export type Finding = { id: string; key: string; message: string };
type LockRow = { canEdit: boolean; isNew?: boolean; schema: string; status?: string; number?: number };
export const SHEET_UNITS: Record<string, string>;
export function sheetColumns(config: object, options?: { orp?: boolean; units?: Record<string, string> }): SheetColumn[];
export function copyScience(science: SheetScience): SheetScience;
export function locked(row: LockRow, column: SheetColumn): boolean;
export function cellText(science: SheetScience, column: SheetColumn, columns?: SheetColumn[], siteName?: string): string;
export function cellKey(science: SheetScience, column: SheetColumn, columns: SheetColumn[], siteName: string): number | string | null;
export function editCell(science: SheetScience, column: SheetColumn, text: string, context?: { columns?: SheetColumn[]; sites?: { id: string; name: string; code: string }[] }):
  { science: SheetScience; siteId?: string; error?: undefined } | { error: string; science?: undefined; siteId?: undefined };
export function sameReading(a?: SheetReading, b?: SheetReading): boolean;
export function changedKeys(before: SheetScience, after: SheetScience): string[];
export function rebase(oldBase: SheetScience, newBase: SheetScience, edited: SheetScience): { science: SheetScience; conflicts: string[] };
export function mergeIncoming(row: LockRow, science: SheetScience, incoming: { temp: number | null; air: number | null; readings: Record<string, SheetReading> }, columns: SheetColumn[], note?: string): SheetScience;
export function parseClipboard(text: string): string[][];
export function toClipboard(rows: string[][]): string;
export function passes(key: number | string | null, filter?: ColumnFilter): boolean;
export function compareKeys(a: number | string | null, b: number | string | null): number;
export function oxygenSaturation(celsius: number): number;
export function checkRows(rows: { id: string; siteId: string; science: SheetScience }[], columns: SheetColumn[]): Finding[];
export function sedimentConcentration(input: { before: number; after: number; volume: number }): number | null;
