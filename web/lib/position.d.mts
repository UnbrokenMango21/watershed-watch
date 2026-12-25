export type PositionSource = 'gps' | 'typed' | 'map';
export const ESTIMATES_M: number[];
export function positionSource(notes: unknown): PositionSource;
export function notesFor(notes: unknown, source: PositionSource, meters: unknown): string | null;
export function pastedCoordinates(text: unknown): { latitude: number; longitude: number } | null;
