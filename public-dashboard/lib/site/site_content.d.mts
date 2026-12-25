export type SitePhoto = { id: string; alt?: string; width?: number; height?: number };
export type SiteSection = { title: string; text: string; photo: SitePhoto | null; url: string; label: string };
export type SiteContent = {
  notice: string;
  hero: { title: string; text: string; button: string; photo: SitePhoto };
  steps: { title: string; text: string; photo?: SitePhoto }[];
  data: { title: string; text: string; button: string };
  photos: { title: string; items: SitePhoto[] };
  sections: SiteSection[];
  team: { title: string; text: string };
};
export const PHOTO_IDS: string[];
export const MAX_SECTIONS: number;
export const STEP_NAMES: string[];
export const DEFAULT_CONTENT: SiteContent;
export class SiteContentError extends Error { code: string }
export const isUpload: (id: string) => boolean;
export function cleanContent(input: unknown): SiteContent;
