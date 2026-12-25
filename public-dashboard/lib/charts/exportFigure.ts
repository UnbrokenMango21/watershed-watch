/** Turns a figure into a standalone SVG with its title, units, sample count, dates, key, notes and source. */
import { markPath, SITE_COLORS_LIGHT, slotColor } from "./siteStyle.ts";
import type { Figure, FigureNode, LineStyle, Size, TextStyle } from "./figure.ts";

export interface FigureCaption {
  title: string;
  /** Sample count, sites and dates, for example "81 samples at 5 sites, February 25 to August 21, 2025". */
  subtitle: string;
  source: string;
}
export interface KeyEntry { name: string; slot: number }

/** Plot size in a download. The page adds a title above and notes below. 1000 px wide prints well at full page width. */
export const EXPORT_PLOT: Size = { width: 936, height: 520 };
const WIDTH = 1000, MARGIN = 32;
const FONT = "'Public Sans', 'Helvetica Neue', Helvetica, Arial, sans-serif";
// Downloads always use the light colors, which print on white.
const INK = "#1C2522", MUTED = "#4C5854";
const LINES: Record<LineStyle, string> = {
  grid: 'stroke="#E3DCCF" stroke-width="1"',
  axis: 'stroke="#4C5854" stroke-width="1"',
  tick: 'stroke="#7E8984" stroke-width="1"',
  series: 'stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"',
  median: `stroke="${INK}" stroke-width="2.5"`,
  reference: `stroke="${MUTED}" stroke-width="1.5" stroke-dasharray="6 4"`,
};
const TEXTS: Record<TextStyle, string> = {
  tick: `font-size="12" fill="${MUTED}"`,
  title: `font-size="12.5" font-weight="600" fill="${INK}"`,
  name: `font-size="13" font-weight="600" fill="${INK}"`,
  note: `font-size="12" fill="${MUTED}"`,
  value: `font-size="13" font-weight="600" fill="${INK}"`,
};
const color = (slot: number) => SITE_COLORS_LIGHT[slotColor(slot)];

export const escapeXml = (text: string) =>
  // eslint-disable-next-line no-control-regex -- control characters are not allowed in XML
  text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

function nodeSvg(node: FigureNode): string {
  switch (node.kind) {
    case "path": return `<path d="${node.d}" fill="none" ${node.slot === undefined ? "" : `stroke="${color(node.slot)}" `}${LINES[node.style]}/>`;
    case "box": return `<rect x="${node.x}" y="${node.y}" width="${node.width}" height="${node.height}" rx="2" fill="${color(node.slot)}" fill-opacity="0.16" stroke="${color(node.slot)}" stroke-width="1"/>`;
    case "mark": return node.hollow
      ? `<path d="${markPath(node.slot, node.x, node.y, node.r)}" fill="#FFFFFF" stroke="${color(node.slot)}" stroke-width="1.6"/>`
      : `<path d="${markPath(node.slot, node.x, node.y, node.r)}" fill="${color(node.slot)}" stroke="#FFFFFF" stroke-width="1"/>`;
    case "text": return `<text x="${Math.round(node.x * 10) / 10}" y="${Math.round(node.y * 10) / 10}" text-anchor="${node.anchor ?? "start"}" ${TEXTS[node.style]}>${escapeXml(node.text)}</text>`;
  }
}

/** Breaks text into lines by an estimate of its width. */
export function wrapText(text: string, width: number, size: number): string[] {
  const limit = Math.floor(width / (size * 0.52)), lines: string[] = [];
  let current = "";
  for (const word of text.split(" ")) {
    if (current && current.length + word.length + 1 > limit) { lines.push(current); current = word; } else current = current ? `${current} ${word}` : word;
  }
  return current ? [...lines, current] : lines;
}

export function figureSvg(figure: Figure, caption: FigureCaption, key: KeyEntry[]): { svg: string; width: number; height: number } {
  const parts: string[] = [];
  let y = 40;
  for (const row of wrapText(caption.title, WIDTH - 2 * MARGIN, 21)) { parts.push(`<text x="${MARGIN}" y="${y}" font-size="20" font-weight="700" fill="${INK}">${escapeXml(row)}</text>`); y += 25; }
  for (const row of wrapText(caption.subtitle, WIDTH - 2 * MARGIN, 14)) { parts.push(`<text x="${MARGIN}" y="${y}" font-size="14" fill="${MUTED}">${escapeXml(row)}</text>`); y += 19; }
  if (key.length > 0) {
    let x = MARGIN; y += 8;
    for (const entry of key) {
      const width = 22 + entry.name.length * 7.4 + 20;
      if (x + width > WIDTH - MARGIN) { x = MARGIN; y += 22; }
      parts.push(`<path d="${markPath(entry.slot, x + 6, y - 4.5, 5)}" fill="${color(entry.slot)}"/><text x="${x + 18}" y="${y}" font-size="13" fill="${INK}">${escapeXml(entry.name)}</text>`);
      x += width;
    }
    y += 8;
  }
  y += 8;
  parts.push(`<g transform="translate(${MARGIN} ${y})">${figure.nodes.map(nodeSvg).join("")}</g>`);
  y += figure.height + 26;
  for (const note of figure.notes) for (const row of wrapText(note, WIDTH - 2 * MARGIN, 12.5)) { parts.push(`<text x="${MARGIN}" y="${y}" font-size="12.5" fill="${MUTED}">${escapeXml(row)}</text>`); y += 17; }
  for (const row of wrapText(caption.source, WIDTH - 2 * MARGIN, 12.5)) { parts.push(`<text x="${MARGIN}" y="${y}" font-size="12.5" fill="${MUTED}">${escapeXml(row)}</text>`); y += 17; }
  const height = Math.ceil(y + 8);
  return { width: WIDTH, height, svg:
    `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" font-family="${FONT}" font-variant-numeric="tabular-nums">` +
    `<title>${escapeXml(caption.title)}</title><desc>${escapeXml([caption.subtitle, ...figure.notes, caption.source].join(" "))}</desc>` +
    `<rect width="${WIDTH}" height="${height}" fill="#FFFFFF"/>${parts.join("")}</svg>\n` };
}

/** Draws the SVG to a PNG in the browser. At three times size, 1000 px becomes 3000: 7 inches wide at over 400 dpi. */
export async function svgToPng(svg: string, width: number, height: number, scale = 3): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = width * scale;
    canvas.height = height * scale;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser cannot draw the picture.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The picture could not be saved."))), "image/png"));
  } finally { URL.revokeObjectURL(url); }
}
