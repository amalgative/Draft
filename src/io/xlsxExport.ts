/**
 * Zero-dependency multi-tab OOXML `.xlsx` workbook writer built on `zipStore`.
 * Produces valid OOXML SpreadsheetML archives (`[Content_Types].xml`, `_rels/.rels`,
 * `xl/workbook.xml`, `xl/_rels/workbook.xml.rels`, `xl/styles.xml`,
 * and `xl/worksheets/sheet{n}.xml`) with bold headers and numeric cell detection.
 */
import { zipStore, type ZipEntry } from "./zipStore";

export interface XlsxSheetSpec {
  readonly name: string;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

const enc = new TextEncoder();

function xmlEsc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function colLetters(idx0: number): string {
  let n = idx0 + 1;
  let out = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function sanitizeSheetName(raw: string, used: Set<string>, fallbackIdx: number): string {
  const cleaned = (raw || "Sheet" + String(fallbackIdx))
    .replace(/[[\]:*?/\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const base = (cleaned || "Sheet" + String(fallbackIdx)).slice(0, 31);
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  for (let n = 2; n < 999; n++) {
    const suffix = " " + String(n);
    const candidate = base.slice(0, 31 - suffix.length) + suffix;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }
  const fallback = "Sheet" + String(fallbackIdx);
  used.add(fallback);
  return fallback;
}

function buildWorksheetXml(sheet: XlsxSheetSpec): string {
  const rowXml: string[] = [];
  // Header row (style s="1" bold)
  const headerCells = sheet.columns.map((col, ci) => {
    const ref = colLetters(ci) + "1";
    return `<c r="${ref}" t="inlineStr" s="1"><is><t>${xmlEsc(col)}</t></is></c>`;
  });
  rowXml.push(`<row r="1">${headerCells.join("")}</row>`);

  for (let ri = 0; ri < sheet.rows.length; ri++) {
    const row = sheet.rows[ri]!;
    const rNum = ri + 2;
    const cells = row.map((val, ci) => {
      const ref = colLetters(ci) + String(rNum);
      const trimmed = val.trim();
      if (trimmed !== "" && /^-?\d+(\.\d+)?$/.test(trimmed)) {
        const num = Number(trimmed);
        if (Number.isFinite(num)) {
          return `<c r="${ref}"><v>${trimmed}</v></c>`;
        }
      }
      return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(val)}</t></is></c>`;
    });
    rowXml.push(`<row r="${rNum}">${cells.join("")}</row>`);
  }

  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    "<sheetData>",
    ...rowXml,
    "</sheetData>",
    "</worksheet>",
  ].join("");
}

export function buildXlsxWorkbook(sheets: readonly XlsxSheetSpec[]): Uint8Array {
  const safeSheets =
    sheets.length > 0 ? sheets : [{ name: "Sheet1", columns: ["Value"], rows: [] }];
  const used = new Set<string>();
  const named = safeSheets.map((s, idx) => ({
    ...s,
    safeName: sanitizeSheetName(s.name, used, idx + 1),
    id: idx + 1,
  }));

  const overrides = named
    .map(
      (s) =>
        `<Override PartName="/xl/worksheets/sheet${s.id}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join("");

  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    overrides +
    "</Types>";

  const rootRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    "</Relationships>";

  const wbSheets = named
    .map(
      (s) =>
        `<sheet name="${xmlEsc(s.safeName)}" sheetId="${s.id}" r:id="rId${s.id}"/>`,
    )
    .join("");
  const workbook =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheets>${wbSheets}</sheets>` +
    "</workbook>";

  const wbRelsList = named
    .map(
      (s) =>
        `<Relationship Id="rId${s.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${s.id}.xml"/>`,
    )
    .join("");
  const stylesRelId = named.length + 1;
  const wbRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    wbRelsList +
    `<Relationship Id="rId${stylesRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    "</Relationships>";

  const styles =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
    "</styleSheet>";

  const entries: ZipEntry[] = [
    { name: "[Content_Types].xml", bytes: enc.encode(contentTypes) },
    { name: "_rels/.rels", bytes: enc.encode(rootRels) },
    { name: "xl/workbook.xml", bytes: enc.encode(workbook) },
    { name: "xl/_rels/workbook.xml.rels", bytes: enc.encode(wbRels) },
    { name: "xl/styles.xml", bytes: enc.encode(styles) },
  ];
  for (const s of named) {
    entries.push({
      name: `xl/worksheets/sheet${s.id}.xml`,
      bytes: enc.encode(buildWorksheetXml(s)),
    });
  }
  return zipStore(entries);
}
