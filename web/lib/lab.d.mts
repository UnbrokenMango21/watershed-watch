import type { ExportRow } from './csvExport.mjs';
export type SampleResult = {
  result_id: string; parameter_code: string; replicate: number; outcome: 'MEASURED' | 'NOT_DETECTED' | 'NO_RESULT'; entered_value: number | null; entered_unit_code: string;
  mark: string | null; detection_limit: number | null; method_name: string | null; instrument_name: string | null; analyzed_at: unknown; notes: string | null; hold: string | null;
  revision: number; entered_by: string; entered_at: unknown; visit: { submission_id: string } | null; sent_before?: { submission_id: string };
};
export type Sample = {
  sample_id: string; code: string; kind: string; submission_id: string | null; site_id: string | null; collected_at: unknown; time_known: boolean | null; requested: string[]; outstanding: string[];
  batch: string | null; due_on: string | null; notes: string | null; assigned_to: string | null; received_at: unknown; received_by: string | null; condition: string | null; closed_at: unknown;
  status: string; held: boolean; open: boolean; version: number; results: SampleResult[];
};
export const SAMPLE_STATUS: Record<string, string>;
export const SAMPLE_KINDS: Record<string, string>;
export const HOLD_REASONS: Record<string, string>;
export function readResult(text: unknown): { state: 'empty' } | { state: 'measured'; value: number } | { state: 'not-detected'; mark: string } | { state: 'problem'; message: string };
export function resultsByMeasurement(results: SampleResult[]): { code: string; unit: string; results: SampleResult[]; spread: number | null }[];
export function resultText(result?: SampleResult | null): string;
export function placePaste(text: string, labels: string[], start?: { r: number; c: number }, width?: number): { byLabel: boolean; cells: { r: number; c: number; text: string }[]; unmatched: string[]; repeated: string[] };
export function labDays(sample: Sample, now?: number): number | null;
export function overdue(sample: Sample, today: string): boolean;
export function sampleRows(samples: Sample[], names: { siteName: (id: string | null) => string; personName: (id: string | null) => string; parameterName: (code: string) => string; unitName: (code: string) => string; eastern: (value: unknown, timeKnown?: boolean | null) => string }): ExportRow[];
