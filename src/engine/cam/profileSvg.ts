import { BY_BACKGROUND, BY_BLOCK, BY_LAYER, type PolyVertex } from "../scene/entity";
import { DEFAULT_LAYER_ID, type Layer, type LayerId } from "../scene/layer";
import type { BaseUnit } from "../units/units";
import type { CutPath } from "./profileExport";

/**
 * The laser cut file as SVG — the same processed paths `writeProfileDxf` writes
 * (after S1's check, S3's healing, S4's merging, S5's arcs, direction and S6's
 * kerf), for laser software that takes SVG.
 *
 * ## What the file holds, and why
 *
 * - **Real-world size.** `width` and `height` carry the unit — `mm` for a metric
 *   drawing, `in` for an imperial one — and `viewBox` is in DRAWING units, so one
 *   user unit is one drawing unit and the part imports at the size it was drawn.
 *   A foot drawing is written in inches (SVG has no foot unit); centimetres and
 *   metres in millimetres. ⚠ A UNITLESS drawing has no size: it is written as
 *   millimetres, and the report says so (`unitAssumed`).
 * - **Arcs as arcs.** Every bulged span is an SVG `A` command with its radius —
 *   never facets.
 * - **y up.** Drawing y is up and SVG y is down, so every y is written negated
 *   and the `viewBox` starts at −maxY. An anticlockwise arc on the drawing is
 *   anticlockwise on screen, which in SVG's y-down numbers is sweep-flag 0.
 * - **Layers as groups**, one `<g>` per layer the paths use, in the source's
 *   layer order, stroked in the layer's colour — laser software assigns cut and
 *   etch operations by colour, so the drafter's layers ARE the operations
 *   (CAM_SCOPE §1's default). A path whose own colour is not ByLayer carries it.
 *   The layer's exact name is `data-layer`; `id` is it too where it is a legal
 *   XML id, and otherwise a spelling of it that is.
 * - **Hairline strokes**, 0.001 in (0.0254 mm) in drawing units — the width
 *   laser drivers that read stroke width take as "vector cut", and invisible in
 *   the result for those that do not.
 * - The default layer colour (`BY_BACKGROUND`) is black: the file is paper.
 */

/** Millimetres per drawing unit, and the SVG unit the size is written in. */
const UNIT: Record<BaseUnit, { mm: number; svg: "mm" | "in" }> = {
  millimeters: { mm: 1, svg: "mm" },
  centimeters: { mm: 10, svg: "mm" },
  meters: { mm: 1000, svg: "mm" },
  inches: { mm: 25.4, svg: "in" },
  feet: { mm: 304.8, svg: "in" },
  // ⚠ No size to state: taken as millimetres, and REPORTED.
  unitless: { mm: 1, svg: "mm" },
};

/** The hairline stroke, in millimetres. */
export const HAIRLINE_MM = 0.0254;

export interface SvgExportReport {
  /** The drawing is unitless, and one drawing unit was written as one millimetre. */
  readonly unitAssumed: boolean;
  /** The size written, in the SVG's own unit. */
  readonly width: number;
  readonly height: number;
  readonly unit: "mm" | "in";
}

/** A size as the file writes it: 12 significant digits, no −0. */
export function num(n: number): string {
  if (Object.is(n, -0) || Math.abs(n) < 1e-300) return "0";
  return Number(n.toPrecision(12)).toString();
}

/**
 * A COORDINATE formatter for a sheet whose largest coordinate is `reach`: a
 * fixed number of decimals, so every coordinate is written to the same absolute
 * precision — twelve significant digits of the sheet, 1e-10 on a sheet 100 across.
 *
 * ⚠ Not `num`'s twelve significant digits of each NUMBER: a corner that should be
 * 0 arrives as 6.1e-18 from a cosine, and that was written as `6.12323399574e-18`
 * — correct, and noise to every reader of the file.
 */
export function coordinates(reach: number): (n: number) => string {
  const decimals = Math.max(0, Math.min(20, 12 - Math.ceil(Math.log10(Math.max(reach, 1e-300)))));
  return (n: number): string => {
    const s = n.toFixed(decimals);
    const t = s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s;
    return t === "-0" ? "0" : t;
  };
}

const escape = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A legal, unique XML id for a layer name. */
function idFor(name: string, taken: Set<string>): string {
  let base = name.replace(/[^A-Za-z0-9_.-]/g, "_");
  if (!/^[A-Za-z_]/.test(base)) base = `layer_${base}`;
  let id = base;
  for (let k = 2; taken.has(id); k++) id = `${base}_${k}`;
  taken.add(id);
  return id;
}

/** A layer or path colour as the file strokes it. */
const ink = (c: string): string => (c === BY_BACKGROUND ? "#000000" : c);

/** The exact box of the paths, arcs included. */
function extentOf(paths: readonly CutPath[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (x: number, y: number): void => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };
  for (const p of paths) {
    const n = p.vertices.length;
    const spans = p.closed ? n : n - 1;
    for (let i = 0; i < n; i++) add(p.vertices[i].x, p.vertices[i].y);
    for (let i = 0; i < spans; i++) {
      const a = p.vertices[i];
      const b = p.vertices[(i + 1) % n];
      if (!a.bulge) continue;
      // An arc reaches past its ends at every axis direction inside its sweep.
      const arc = arcOf(a, b, a.bulge);
      for (let k = 0; k < 4; k++) {
        const ang = (k * Math.PI) / 2;
        let rel = (ang - arc.a0) * Math.sign(arc.sweep);
        rel = ((rel % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        if (rel <= Math.abs(arc.sweep)) add(arc.cx + arc.r * Math.cos(ang), arc.cy + arc.r * Math.sin(ang));
      }
    }
  }
  return { minX, minY, maxX, maxY };
}

function arcOf(a: PolyVertex, b: { x: number; y: number }, bulge: number) {
  const chord = Math.hypot(b.x - a.x, b.y - a.y);
  const sweep = 4 * Math.atan(bulge);
  const r = chord / (2 * Math.sin(Math.abs(sweep) / 2));
  const ux = (b.x - a.x) / chord;
  const uy = (b.y - a.y) / chord;
  const apothem = r * Math.cos(Math.abs(sweep) / 2) * Math.sign(sweep);
  const cx = (a.x + b.x) / 2 - uy * apothem;
  const cy = (a.y + b.y) / 2 + ux * apothem;
  return { r, sweep, cx, cy, a0: Math.atan2(a.y - cy, a.x - cx) };
}

/**
 * One path command: its letter and its numbers, space-separated.
 *
 * ⚠ File syntax, not prose. It was a template literal, and the drafter-facing
 * census read `A${num(r)} … ${large} ${flag}` as a SENTENCE — its placeholder
 * names are words. A helper states what the string is, rather than leaving a
 * heuristic to guess: nothing here ever reaches a drafter as text.
 */
const op = (letter: "M" | "L" | "A", ...args: (string | number)[]): string => [letter + args[0], ...args.slice(1)].join(" ");

/**
 * One path as SVG path data, y negated.
 *
 * ⚠ A closed path's closing span is written EXPLICITLY when it is an arc — `Z`
 * only ever draws a straight line back — and then closed with `Z`.
 */
export function pathData(p: CutPath, at: (n: number) => string): string {
  const v = p.vertices;
  const n = v.length;
  const out: string[] = [op("M", at(v[0].x), at(-v[0].y))];
  const spans = p.closed ? n : n - 1;
  for (let i = 0; i < spans; i++) {
    const a = v[i];
    const b = v[(i + 1) % n];
    const closing = p.closed && i === n - 1;
    if (!a.bulge) {
      if (!closing) out.push(op("L", at(b.x), at(-b.y)));
      continue;
    }
    const { r, sweep } = arcOf(a, b, a.bulge);
    const large = Math.abs(sweep) > Math.PI ? 1 : 0;
    // Anticlockwise on the drawing (bulge > 0) is sweep-flag 0 in y-down numbers.
    const flag = a.bulge > 0 ? 0 : 1;
    // ⚠ The radius is a SIZE: twelve significant digits of its own, not rounded
    // to the sheet — a half circle's radius is half its chord to the last digit.
    out.push(op("A", num(r), num(r), 0, large, flag, at(b.x), at(-b.y)));
  }
  if (p.closed) out.push("Z");
  return out.join(" ");
}

/**
 * The paths as an SVG document. `sourceLayers` gives each layer's name, colour
 * and order; a path on a layer the source no longer has is written on layer 0,
 * as `writeProfileDxf` does.
 */
export function writeProfileSvg(
  paths: readonly CutPath[],
  sourceLayers: readonly Layer[],
  name: string,
  unit: BaseUnit,
): { text: string; report: SvgExportReport } {
  const u = UNIT[unit];
  const box = paths.length ? extentOf(paths) : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  // ⚠ A viewBox with no width or height is not rendered at all, so a sheet that
  // is one straight score line gets a hairline either side across it.
  const pad = HAIRLINE_MM / u.mm;
  if (box.maxX === box.minX) {
    box.minX -= pad;
    box.maxX += pad;
  }
  if (box.maxY === box.minY) {
    box.minY -= pad;
    box.maxY += pad;
  }
  const w = box.maxX - box.minX;
  const h = box.maxY - box.minY;
  const known = new Map(sourceLayers.map((l) => [l.id, l]));
  const layerOf = (p: CutPath): LayerId => (known.has(p.layerId) ? p.layerId : DEFAULT_LAYER_ID);
  const used = new Set(paths.map(layerOf));
  const order = [
    ...sourceLayers.filter((l) => used.has(l.id)).map((l) => l.id),
    // Layer 0 even when the source list lacks it — the fallback above lands there.
    ...(used.has(DEFAULT_LAYER_ID) && !known.has(DEFAULT_LAYER_ID) ? [DEFAULT_LAYER_ID] : []),
  ];
  const stroke = HAIRLINE_MM / u.mm;
  const at = coordinates(Math.max(Math.abs(box.minX), Math.abs(box.maxX), Math.abs(box.minY), Math.abs(box.maxY), w, h));
  const width = (w * u.mm) / (u.svg === "in" ? 25.4 : 1);
  const height = (h * u.mm) / (u.svg === "in" ? 25.4 : 1);

  const lines: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="${num(width)}${u.svg}" height="${num(height)}${u.svg}" viewBox="${at(box.minX)} ${at(-box.maxY)} ${at(w)} ${at(h)}" fill="none" stroke-width="${num(stroke)}" stroke-linecap="round" stroke-linejoin="round">`,
    `<title>${escape(name)}</title>`,
  ];
  const taken = new Set<string>();
  for (const id of order) {
    const layer = known.get(id);
    const layerName = layer?.name ?? "0";
    const colour = ink(layer?.color ?? BY_BACKGROUND);
    lines.push(`<g id="${escape(idFor(layerName, taken))}" data-layer="${escape(layerName)}" stroke="${escape(colour)}">`);
    for (const p of paths) {
      if (layerOf(p) !== id) continue;
      const own = p.color === BY_LAYER || p.color === BY_BLOCK ? "" : ` stroke="${escape(ink(p.color))}"`;
      lines.push(`<path d="${pathData(p, at)}"${own}/>`);
    }
    lines.push(`</g>`);
  }
  lines.push(`</svg>`, "");
  return {
    text: lines.join("\n"),
    report: { unitAssumed: unit === "unitless", width, height, unit: u.svg },
  };
}
