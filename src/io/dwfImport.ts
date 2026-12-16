import {
  makeArc,
  makeCircle,
  makeLine,
  makePolyline,
  makeText,
  type Entity,
  type PolyVertex,
} from "../engine/scene/entity";
import type { Point } from "../engine/geometry/vec";
import { parsePath, type SubPath } from "./svgPath";
import { parseXml, type XmlNode } from "./svgXml";
import { readZipEntries } from "./zipRead";

/**
 * DWF / DWFx importer (pure TS, zero DOM/external zip deps).
 *
 * Supports:
 * - `.dwfx` OPC/XPS packages (`*.fpage` FixedPage vector Paths + Glyphs)
 * - `.dwf` v6 ZIP packages containing ASCII `*.w2d` sheets
 * - Raw uncompressed W2D streams beginning with `(DWF `
 */

export type DwfRefusal = "notDwf" | "corruptZip" | "empty" | "unsupported";

export interface DwfImportResult {
  readonly entities: Entity[];
  readonly pages: number;
  readonly unsupported: Map<string, number>;
  readonly skipped: Map<string, number>;
}

export type DwfOutcome =
  | { readonly ok: true; readonly value: DwfImportResult }
  | { readonly ok: false; readonly refusal: DwfRefusal };

type Mat2D = readonly [number, number, number, number, number, number];
const ID_MAT: Mat2D = [1, 0, 0, 1, 0, 0];
const XPS_UNITS_TO_INCHES = 1 / 96;

function bump(map: Map<string, number>, key: string): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function mulMat2D(m1: Mat2D, m2: Mat2D): Mat2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyMat2D(m: Mat2D, p: Point, pageHeight: number, scale: number): Point {
  const x = m[0] * p.x + m[2] * p.y + m[4];
  const y = m[1] * p.x + m[3] * p.y + m[5];
  return { x: x * scale, y: (pageHeight - y) * scale };
}

function parseRenderTransform(raw: string | undefined): Mat2D {
  if (!raw) return ID_MAT;
  const cleaned = raw.trim().replace(/^matrix\s*\(/i, "").replace(/\)$/, "");
  const nums = cleaned.split(/[\s,]+/).map(Number);
  if (nums.length === 6 && nums.every(Number.isFinite)) {
    return [nums[0], nums[1], nums[2], nums[3], nums[4], nums[5]];
  }
  return ID_MAT;
}

function parseXpsColor(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{8}$/.test(trimmed)) {
    // Strip alpha channel `#AARRGGBB` -> `#RRGGBB`
    return `#${trimmed.slice(3).toLowerCase()}`;
  }
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
  return undefined;
}

function sampleCubic(p0: Point, c1: Point, c2: Point, p3: Point, steps = 12): Point[] {
  const out: Point[] = [];
  for (let i = 1; i <= steps; i++) {
    const u = i / steps;
    const inv = 1 - u;
    const x =
      inv * inv * inv * p0.x +
      3 * inv * inv * u * c1.x +
      3 * inv * u * u * c2.x +
      u * u * u * p3.x;
    const y =
      inv * inv * inv * p0.y +
      3 * inv * inv * u * c1.y +
      3 * inv * u * u * c2.y +
      u * u * u * p3.y;
    out.push({ x, y });
  }
  return out;
}

function subPathsToEntities(
  subPaths: readonly SubPath[],
  mat: Mat2D,
  pageHeight: number,
  scale: number,
  color: string | undefined,
  nextId: () => string,
  layerId: string,
): Entity[] {
  const entities: Entity[] = [];
  const xform = (p: Point) => applyMat2D(mat, p, pageHeight, scale);

  for (const sp of subPaths) {
    if (sp.segs.length === 0) continue;
    const pts: Point[] = [xform(sp.start)];
    let cur = sp.start;
    for (const seg of sp.segs) {
      if (seg.kind === "line") {
        pts.push(xform(seg.to));
        cur = seg.to;
      } else if (seg.kind === "cubic") {
        for (const p of sampleCubic(cur, seg.c1, seg.c2, seg.to)) pts.push(xform(p));
        cur = seg.to;
      } else {
        // Sample elliptical/circular arc conservatively as chords if present
        const steps = 12;
        for (let i = 1; i <= steps; i++) {
          const u = i / steps;
          pts.push(xform({ x: cur.x + (seg.to.x - cur.x) * u, y: cur.y + (seg.to.y - cur.y) * u }));
        }
        cur = seg.to;
      }
    }

    if (!sp.closed && pts.length === 2) {
      const line = makeLine(nextId(), pts[0], pts[1], layerId);
      if (color) line.color = color;
      entities.push(line);
    } else if (pts.length >= 2) {
      const verts: PolyVertex[] = pts.map((p) => ({ x: p.x, y: p.y, bulge: 0 }));
      const poly = makePolyline(nextId(), verts, sp.closed, layerId);
      if (color) poly.color = color;
      entities.push(poly);
    }
  }
  return entities;
}

function parseFixedPage(
  xmlText: string,
  nextId: () => string,
  layerId: string,
  unsupported: Map<string, number>,
  skipped: Map<string, number>,
): Entity[] | null {
  const root = parseXml(xmlText);
  if (!root || root.name !== "FixedPage") return null;

  const pageHeightRaw = Number.parseFloat(root.attrs.Height ?? "1056");
  const pageHeight = Number.isFinite(pageHeightRaw) && pageHeightRaw > 0 ? pageHeightRaw : 1056;
  const out: Entity[] = [];

  const walk = (node: XmlNode, parentMat: Mat2D): void => {
    const local = parseRenderTransform(node.attrs.RenderTransform);
    const mat = mulMat2D(parentMat, local);

    if (node.name === "Path") {
      const data = node.attrs.Data;
      if (data) {
        const cleaned = data.replace(/^\s*F[01]\s+/i, "");
        const color = parseXpsColor(node.attrs.Stroke) ?? parseXpsColor(node.attrs.Fill);
        const subPaths = parsePath(cleaned, () => bump(skipped, "Path.Data"));
        out.push(
          ...subPathsToEntities(subPaths, mat, pageHeight, XPS_UNITS_TO_INCHES, color, nextId, layerId),
        );
      }
    } else if (node.name === "Glyphs") {
      const text = node.attrs.UnicodeString;
      const ox = Number.parseFloat(node.attrs.OriginX ?? "");
      const oy = Number.parseFloat(node.attrs.OriginY ?? "");
      const em = Number.parseFloat(node.attrs.FontRenderingEmSize ?? "12");
      if (text && Number.isFinite(ox) && Number.isFinite(oy)) {
        const at = applyMat2D(mat, { x: ox, y: oy }, pageHeight, XPS_UNITS_TO_INCHES);
        const height = (Number.isFinite(em) && em > 0 ? em : 12) * XPS_UNITS_TO_INCHES;
        const color = parseXpsColor(node.attrs.Fill);
        const ent = makeText(nextId(), at, text, height, layerId);
        if (color) ent.color = color;
        out.push(ent);
      }
    } else if (node.name !== "FixedPage" && node.name !== "Canvas" && node.name !== "FixedPage.Resources") {
      bump(unsupported, node.name);
    }

    for (const child of node.children) walk(child, mat);
  };

  walk(root, ID_MAT);
  return out;
}

function rgbHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}

function parseW2dPoints(raw: string, scale: number): Point[] {
  const pts: Point[] = [];
  const pairRe = /\(?\s*(-?[\d.]+(?:e[+-]?\d+)?)\s*,\s*(-?[\d.]+(?:e[+-]?\d+)?)\s*\)?/gi;
  for (let m = pairRe.exec(raw); m; m = pairRe.exec(raw)) {
    const x = Number.parseFloat(m[1]);
    const y = Number.parseFloat(m[2]);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      pts.push({ x: x * scale, y: y * scale });
    }
  }
  return pts;
}

function parseW2dStream(
  text: string,
  nextId: () => string,
  layerId: string,
  unsupported: Map<string, number>,
): Entity[] | null {
  if (!/^\s*\((?:DWF|W2D)\b/i.test(text) && !/\b(?:L|P|R)\s+-?[\d.]+,-?[\d.]+/m.test(text)) {
    return null;
  }

  const out: Entity[] = [];
  let activeColor: string | undefined;
  let unitScale = 1 / 1000;

  const lines = text.split(/\r\n|\n|\r/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("(DWF") || line.startsWith("(W2D") || line.startsWith("(EndOfDWF")) {
      continue;
    }

    // (Units 0.001 ...) or (Units <factor>)
    const unitMatch = /^\(Units\s+([\d.eE+-]+)/i.exec(line);
    if (unitMatch) {
      const s = Number.parseFloat(unitMatch[1]);
      if (Number.isFinite(s) && s > 0) unitScale = s;
      continue;
    }

    // Color: C r,g,b or (Color r,g,b)
    const colorMatch = /^(?:\(Color\s+|C\s+)(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(line);
    if (colorMatch) {
      activeColor = rgbHex(Number(colorMatch[1]), Number(colorMatch[2]), Number(colorMatch[3]));
      continue;
    }

    // Line: L x1,y1 x2,y2
    if (/^L\s+/.test(line)) {
      const pts = parseW2dPoints(line.slice(1), unitScale);
      if (pts.length >= 2) {
        const ent = makeLine(nextId(), pts[0], pts[1], layerId);
        if (activeColor) ent.color = activeColor;
        out.push(ent);
      }
      continue;
    }

    // Polyline / Polygon: P count x1,y1 ... or (Polygon x1,y1 ...)
    if (/^P\s+/.test(line) || /^\(Polygon\s+/i.test(line)) {
      const closed = /^\(Polygon\s+/i.test(line);
      const pts = parseW2dPoints(line.replace(/^\(Polygon\s+/i, "").replace(/^P\s+\d+\s*/, ""), unitScale);
      if (pts.length >= 2) {
        const verts: PolyVertex[] = pts.map((p) => ({ x: p.x, y: p.y, bulge: 0 }));
        const ent = makePolyline(nextId(), verts, closed, layerId);
        if (activeColor) ent.color = activeColor;
        out.push(ent);
      }
      continue;
    }

    // Circle: R cx,cy radius or (Circle cx,cy radius)
    const circMatch = /^(?:\(Circle\s+|R\s+)\(?(-?[\d.]+)\s*,\s*(-?[\d.]+)\)?\s+([\d.]+)/i.exec(line);
    if (circMatch) {
      const cx = Number.parseFloat(circMatch[1]) * unitScale;
      const cy = Number.parseFloat(circMatch[2]) * unitScale;
      const r = Number.parseFloat(circMatch[3]) * unitScale;
      if (Number.isFinite(cx) && Number.isFinite(cy) && Number.isFinite(r) && r > 0) {
        const ent = makeCircle(nextId(), { x: cx, y: cy }, r, layerId);
        if (activeColor) ent.color = activeColor;
        out.push(ent);
      }
      continue;
    }

    // Arc: A cx,cy r startDeg,endDeg
    const arcMatch = /^A\s+\(?(-?[\d.]+)\s*,\s*(-?[\d.]+)\)?\s+([\d.]+)\s+(-?[\d.]+)\s*,\s*(-?[\d.]+)/.exec(line);
    if (arcMatch) {
      const cx = Number.parseFloat(arcMatch[1]) * unitScale;
      const cy = Number.parseFloat(arcMatch[2]) * unitScale;
      const r = Number.parseFloat(arcMatch[3]) * unitScale;
      const a0 = (Number.parseFloat(arcMatch[4]) * Math.PI) / 180;
      const a1 = (Number.parseFloat(arcMatch[5]) * Math.PI) / 180;
      if (Number.isFinite(cx) && Number.isFinite(cy) && r > 0) {
        const ent = makeArc(nextId(), { center: { x: cx, y: cy }, radius: r, startAngle: a0, endAngle: a1 }, layerId);
        if (activeColor) ent.color = activeColor;
        out.push(ent);
      }
      continue;
    }

    // Text: (Text x,y height "string") or X x,y "string"
    const textMatch = /^(?:\(Text\s+|X\s+)\(?(-?[\d.]+)\s*,\s*(-?[\d.]+)\)?(?:\s+([\d.]+))?\s+"([^"]*)"/i.exec(line);
    if (textMatch) {
      const tx = Number.parseFloat(textMatch[1]) * unitScale;
      const ty = Number.parseFloat(textMatch[2]) * unitScale;
      const h = textMatch[3] ? Number.parseFloat(textMatch[3]) * unitScale : 0.125;
      const content = textMatch[4];
      if (Number.isFinite(tx) && Number.isFinite(ty) && content) {
        const ent = makeText(nextId(), { x: tx, y: ty }, content, h > 0 ? h : 0.125, layerId);
        if (activeColor) ent.color = activeColor;
        out.push(ent);
      }
      continue;
    }

    // Extended binary/compressed opcode or unhandled parenthesized tag
    const tagMatch = /^\(([A-Za-z0-9_]+)|^([A-Za-z])\s/.exec(line);
    if (tagMatch) {
      bump(unsupported, tagMatch[1] ?? tagMatch[2] ?? "opcode");
    }
  }

  return out;
}

export async function readDwf(
  bytes: Uint8Array,
  nextId: () => string,
  layerId: string,
): Promise<DwfOutcome> {
  if (bytes.length === 0) return { ok: false, refusal: "empty" };

  const unsupported = new Map<string, number>();
  const skipped = new Map<string, number>();
  const entities: Entity[] = [];
  let pages = 0;

  // Case 1: ZIP container (.dwfx OPC/XPS or .dwf v6 package)
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    const zip = await readZipEntries(bytes);
    if (!zip.ok) return { ok: false, refusal: "corruptZip" };

    const fpageNames = [...zip.entries.keys()]
      .filter((k) => /\.fpage$/i.test(k))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const w2dNames = [...zip.entries.keys()]
      .filter((k) => /\.w2d$/i.test(k))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    if (fpageNames.length === 0 && w2dNames.length === 0) {
      return { ok: false, refusal: "notDwf" };
    }

    const decoder = new TextDecoder("utf-8", { fatal: false });
    for (const name of fpageNames) {
      const xmlText = decoder.decode(zip.entries.get(name));
      const parsed = parseFixedPage(xmlText, nextId, layerId, unsupported, skipped);
      if (parsed) {
        entities.push(...parsed);
        pages++;
      }
    }
    for (const name of w2dNames) {
      const w2dText = decoder.decode(zip.entries.get(name));
      const parsed = parseW2dStream(w2dText, nextId, layerId, unsupported);
      if (parsed) {
        entities.push(...parsed);
        pages++;
      }
    }

    return { ok: true, value: { entities, pages, unsupported, skipped } };
  }

  // Case 2: Raw W2D ASCII stream
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  if (/^\s*\((?:DWF|W2D)\b/i.test(text)) {
    const parsed = parseW2dStream(text, nextId, layerId, unsupported);
    if (!parsed) return { ok: false, refusal: "notDwf" };
    return {
      ok: true,
      value: { entities: parsed, pages: 1, unsupported, skipped },
    };
  }

  return { ok: false, refusal: "notDwf" };
}
