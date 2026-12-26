/**
 * A minimal Excel workbook writer: plain sheets, a frozen bold header row, sensible column widths. Numbers are stored
 * as numbers and everything else as text, so nothing in a cell can ever run as a formula.
 */
import { zip, type ZipEntry } from "./zip.ts";

export type Cell = string | number | null;
export interface Sheet { name: string; rows: readonly (readonly Cell[])[] }

const escape = (text: string) => text
  // eslint-disable-next-line no-control-regex -- XML 1.0 does not allow these characters at all
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

export function columnName(index: number): string {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

function sheetXml({ rows }: Sheet, first: boolean): string {
  const widths: number[] = [];
  const body = rows.map((row, r) => {
    const cells = row.map((cell, c) => {
      if (cell === null || cell === "") return "";
      widths[c] = Math.max(widths[c] ?? 0, Math.min(60, String(cell).length));
      const at = `${columnName(c)}${r + 1}`, style = r === 0 ? ' s="1"' : "";
      if (typeof cell === "number") {
        if (!Number.isFinite(cell)) throw new Error("A reading is not a number.");
        return `<c r="${at}"${style}><v>${cell}</v></c>`;
      }
      return `<c r="${at}"${style} t="inlineStr"><is><t xml:space="preserve">${escape(cell)}</t></is></c>`;
    }).join("");
    return `<row r="${r + 1}">${cells}</row>`;
  }).join("");
  const cols = Array.from(widths, (width, c) => `<col min="${c + 1}" max="${c + 1}" width="${(width ?? 8) + 3}" customWidth="1"/>`).join("");
  return `${HEAD}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"${first ? ' tabSelected="1"' : ""}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols ? `<cols>${cols}</cols>` : ""}<sheetData>${body}</sheetData></worksheet>`;
}

export function workbook(sheets: readonly Sheet[], at: Date): Uint8Array<ArrayBuffer> {
  const names = new Set<string>();
  for (const { name } of sheets) {
    if (!name || name.length > 31 || /[\\/?*[\]:]/.test(name) || names.has(name)) throw new Error(`"${name}" is not a valid sheet name.`);
    names.add(name);
  }
  const list = (make: (sheet: Sheet, n: number) => string) => sheets.map((sheet, i) => make(sheet, i + 1)).join("");
  const styles = `${HEAD}<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf xfId="0"/><xf xfId="0" fontId="1" applyFont="1"/></cellXfs></styleSheet>`;
  const entries: ZipEntry[] = [
    { name: "[Content_Types].xml", content: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${list((_, n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)}</Types>` },
    { name: "_rels/.rels", content: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", content: `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${list(({ name }, n) => `<sheet name="${escape(name)}" sheetId="${n}" r:id="rId${n}"/>`)}</sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", content: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list((_, n) => `<Relationship Id="rId${n}" Type="${REL}/worksheet" Target="worksheets/sheet${n}.xml"/>`)}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>` },
    { name: "xl/styles.xml", content: styles },
    ...sheets.map((sheet, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, content: sheetXml(sheet, i === 0) })),
  ];
  return zip(entries, at);
}
