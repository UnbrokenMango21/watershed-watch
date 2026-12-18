/**
 * One color and one shape for each public site, the same in every chart, on the home page and in downloads.
 * The first five colors stay distinct from one another under simulated protanopia, deuteranopia and tritanopia,
 * and each has at least 3:1 contrast with the chart background. styles/site-marks.css carries the same values.
 * Shape is the second cue, so color never works alone.
 */
export const SITE_COLORS_LIGHT = ["#0858af", "#f24e33", "#369a7a", "#a17acf", "#834c03", "#b1056f", "#576bf5", "#df4ead"] as const;
export const SITE_COLORS_DARK = ["#1182fd", "#d22b0d", "#0a7f60", "#9b51ac", "#ba9320", "#f155a5", "#958ed6", "#38b366"] as const;
const SHAPES = ["triangle", "diamond", "circle", "square", "wedge", "plus", "hexagon", "star"] as const;
export type MarkShape = (typeof SHAPES)[number];

/** A site's place in the full public list, ordered by name. It never depends on what a chart shows. */
export function siteSlots(sites: ReadonlyArray<{ id: string; name: string }>): Map<string, number> {
  return new Map([...sites].sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true })).map((site, slot) => [site.id, slot]));
}

/** Past eight sites the colors repeat with the shapes moved along, so each pair of color and shape stays unique up to 64. */
export const slotColor = (slot: number) => slot % 8;
export const slotShape = (slot: number): MarkShape => SHAPES[(slot + Math.floor(slot / 8)) % 8];
export const siteColorVar = (slot: number) => `var(--site-${slotColor(slot) + 1})`;

const polygon = (x: number, y: number, r: number, sides: number, turn: number) =>
  `${Array.from({ length: sides }, (_, i) => {
    const angle = turn + (i * 2 * Math.PI) / sides;
    return `${i ? "L" : "M"}${num(x + r * Math.cos(angle))} ${num(y + r * Math.sin(angle))}`;
  }).join("")}Z`;
const num = (value: number) => String(Math.round(value * 100) / 100);

/** SVG path for a site's mark, sized so every shape covers about the area of a circle of radius `r`. */
export function markPath(slot: number, x: number, y: number, r: number): string {
  const up = -Math.PI / 2;
  switch (slotShape(slot)) {
    case "circle": return `M${num(x - r)} ${num(y)}a${num(r)} ${num(r)} 0 1 0 ${num(2 * r)} 0a${num(r)} ${num(r)} 0 1 0 ${num(-2 * r)} 0Z`;
    case "square": return polygon(x, y, r * 1.25, 4, up + Math.PI / 4);
    case "diamond": return polygon(x, y, r * 1.28, 4, up);
    case "triangle": return polygon(x, y + r * 0.2, r * 1.42, 3, up);
    case "wedge": return polygon(x, y - r * 0.2, r * 1.42, 3, -up);
    case "hexagon": return polygon(x, y, r * 1.12, 6, up);
    case "plus": {
      const a = r * 1.2, b = r * 0.48;
      return `M${num(x - b)} ${num(y - a)}h${num(2 * b)}v${num(a - b)}h${num(a - b)}v${num(2 * b)}h${num(b - a)}v${num(a - b)}h${num(-2 * b)}v${num(b - a)}h${num(b - a)}v${num(-2 * b)}h${num(a - b)}Z`;
    }
    case "star": return `${Array.from({ length: 10 }, (_, i) => {
      const radius = i % 2 ? r * 0.66 : r * 1.45, angle = up + (i * Math.PI) / 5;
      return `${i ? "L" : "M"}${num(x + radius * Math.cos(angle))} ${num(y + radius * Math.sin(angle))}`;
    }).join("")}Z`;
  }
}
