import type { ReviewerDisplayProfile } from './queue-types';
import type { MeasurementDoc, RevisionDoc, SiteDoc, SubmissionDoc } from './types';

export type ExportScope = 'approved' | 'all';
export const APPROVED_STATUSES: string[];
export const EXPORT_COLUMNS: string[];
export const MARKED: Record<string, string>;
export function isApprovedRevision(submission: SubmissionDoc | null | undefined, revisionId: string | null | undefined): boolean;
export function protectFormula(text: string): string;
export function isoUtc(value: unknown): string;
export function easternLocal(value: unknown): string;
export function csvCell(value: unknown): string;
export type ExportRow = Record<string, string | number | boolean | null>;
export function toCsv(rows: ExportRow[], columns?: string[], options?: { bom?: boolean }): string;
export interface ExportRecord {
  submission: SubmissionDoc;
  site?: SiteDoc | null;
  collectorProfile?: ReviewerDisplayProfile | null;
  revisions: Array<{ revision: RevisionDoc; measurements?: MeasurementDoc[] }>;
}
export function exportRowsForRevision(record: {
  submission: SubmissionDoc; site?: SiteDoc | null; revision: RevisionDoc; measurements?: MeasurementDoc[];
  collectorProfile?: ReviewerDisplayProfile | null;
}): ExportRow[];
export function buildExportRows(records: ExportRecord[], options?: { scope?: ExportScope }): ExportRow[];
export function exportFileName(options?: { scope?: ExportScope; siteId?: string; now?: Date }): string;
