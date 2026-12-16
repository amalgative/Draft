import fontkit from "@pdf-lib/fontkit";
import { rotate, type Point } from "../geometry/vec";
import {
  makePolyline,
  type EntityId,
  type PolylineEntity,
  type PolyVertex,
  type TextEntity,
} from "../scene/entity";

export interface TextOutlineOptions {
  readonly nextId: () => EntityId;
  readonly fontBytes?: Uint8Array | null;
  readonly widthFactor?: number;
  readonly obliqueDeg?: number;
  readonly curveSteps?: number;
}

export interface TextOutlineResult {
  readonly polylines: readonly PolylineEntity[];
  readonly usedFontOutlines: boolean;
}

interface FontkitCmd {
  readonly command: "moveTo" | "lineTo" | "quadraticCurveTo" | "bezierCurveTo" | "closePath";
  readonly args: readonly number[];
}

/** Deterministic engineering single-stroke glyph table in [0..0.65] x [0..1] cell units. */
const STROKE_GLYPHS: Readonly<Record<string, readonly (readonly [number, number][])[]>> = {
  A: [[[0, 0], [0.3, 1], [0.6, 0]], [[0.12, 0.35], [0.48, 0.35]]],
  B: [[[0, 0], [0, 1], [0.45, 1], [0.58, 0.85], [0.58, 0.65], [0.45, 0.52], [0, 0.52]], [[0.45, 0.52], [0.6, 0.38], [0.6, 0.14], [0.45, 0], [0, 0]]],
  C: [[[0.6, 0.84], [0.45, 1], [0.16, 1], [0, 0.82], [0, 0.18], [0.16, 0], [0.45, 0], [0.6, 0.16]]],
  D: [[[0, 0], [0, 1], [0.4, 1], [0.6, 0.8], [0.6, 0.2], [0.4, 0], [0, 0]]],
  E: [[[0.58, 1], [0, 1], [0, 0], [0.58, 0]], [[0, 0.52], [0.42, 0.52]]],
  F: [[[0.58, 1], [0, 1], [0, 0]], [[0, 0.52], [0.42, 0.52]]],
  G: [[[0.6, 0.84], [0.44, 1], [0.16, 1], [0, 0.82], [0, 0.18], [0.16, 0], [0.46, 0], [0.6, 0.16], [0.6, 0.45], [0.36, 0.45]]],
  H: [[[0, 0], [0, 1]], [[0.6, 0], [0.6, 1]], [[0, 0.5], [0.6, 0.5]]],
  I: [[[0.15, 1], [0.45, 1]], [[0.3, 1], [0.3, 0]], [[0.15, 0], [0.45, 0]]],
  J: [[[0.55, 1], [0.55, 0.2], [0.4, 0], [0.16, 0], [0, 0.18]]],
  K: [[[0, 0], [0, 1]], [[0.6, 1], [0, 0.45]], [[0.18, 0.62], [0.6, 0]]],
  L: [[[0, 1], [0, 0], [0.58, 0]]],
  M: [[[0, 0], [0, 1], [0.3, 0.4], [0.6, 1], [0.6, 0]]],
  N: [[[0, 0], [0, 1], [0.6, 0], [0.6, 1]]],
  O: [[[0.16, 0], [0.44, 0], [0.6, 0.18], [0.6, 0.82], [0.44, 1], [0.16, 1], [0, 0.82], [0, 0.18], [0.16, 0]]],
  P: [[[0, 0], [0, 1], [0.46, 1], [0.6, 0.84], [0.6, 0.64], [0.46, 0.5], [0, 0.5]]],
  Q: [[[0.16, 0], [0.44, 0], [0.6, 0.18], [0.6, 0.82], [0.44, 1], [0.16, 1], [0, 0.82], [0, 0.18], [0.16, 0]], [[0.36, 0.24], [0.64, -0.04]]],
  R: [[[0, 0], [0, 1], [0.46, 1], [0.6, 0.84], [0.6, 0.64], [0.46, 0.5], [0, 0.5]], [[0.34, 0.5], [0.6, 0]]],
  S: [[[0.58, 0.84], [0.44, 1], [0.16, 1], [0, 0.84], [0, 0.62], [0.16, 0.5], [0.44, 0.5], [0.6, 0.36], [0.6, 0.14], [0.44, 0], [0.16, 0], [0, 0.16]]],
  T: [[[0, 1], [0.6, 1]], [[0.3, 1], [0.3, 0]]],
  U: [[[0, 1], [0, 0.18], [0.16, 0], [0.44, 0], [0.6, 0.18], [0.6, 1]]],
  V: [[[0, 1], [0.3, 0], [0.6, 1]]],
  W: [[[0, 1], [0.15, 0], [0.3, 0.55], [0.45, 0], [0.6, 1]]],
  X: [[[0, 1], [0.6, 0]], [[0.6, 1], [0, 0]]],
  Y: [[[0, 1], [0.3, 0.52], [0.6, 1]], [[0.3, 0.52], [0.3, 0]]],
  Z: [[[0, 1], [0.6, 1], [0, 0], [0.6, 0]]],
  "0": [[[0.16, 0], [0.44, 0], [0.6, 0.18], [0.6, 0.82], [0.44, 1], [0.16, 1], [0, 0.82], [0, 0.18], [0.16, 0]], [[0.08, 0.16], [0.52, 0.84]]],
  "1": [[[0.16, 0.8], [0.32, 1], [0.32, 0]], [[0.14, 0], [0.5, 0]]],
  "2": [[[0, 0.82], [0.16, 1], [0.44, 1], [0.6, 0.82], [0.6, 0.62], [0, 0], [0.6, 0]]],
  "3": [[[0, 0.84], [0.16, 1], [0.44, 1], [0.6, 0.84], [0.6, 0.64], [0.44, 0.52], [0.24, 0.52]], [[0.44, 0.52], [0.6, 0.38], [0.6, 0.16], [0.44, 0], [0.16, 0], [0, 0.16]]],
  "4": [[[0.45, 0], [0.45, 1], [0, 0.34], [0.6, 0.34]]],
  "5": [[[0.58, 1], [0.05, 1], [0.05, 0.55], [0.44, 0.55], [0.6, 0.4], [0.6, 0.16], [0.44, 0], [0.16, 0], [0, 0.16]]],
  "6": [[[0.54, 0.92], [0.4, 1], [0.16, 1], [0, 0.8], [0, 0.18], [0.16, 0], [0.44, 0], [0.6, 0.18], [0.6, 0.4], [0.44, 0.54], [0, 0.54]]],
  "7": [[[0, 1], [0.6, 1], [0.2, 0]]],
  "8": [[[0.16, 0.5], [0, 0.64], [0, 0.84], [0.16, 1], [0.44, 1], [0.6, 0.84], [0.6, 0.64], [0.44, 0.5], [0.16, 0.5], [0, 0.36], [0, 0.16], [0.16, 0], [0.44, 0], [0.6, 0.16], [0.6, 0.36], [0.44, 0.5]]],
  "9": [[[0.6, 0.46], [0.16, 0.46], [0, 0.6], [0, 0.84], [0.16, 1], [0.44, 1], [0.6, 0.84], [0.6, 0.16], [0.44, 0], [0.16, 0], [0.04, 0.08]]],
  "-": [[[0.08, 0.5], [0.52, 0.5]]],
  "+": [[[0.08, 0.5], [0.52, 0.5]], [[0.3, 0.25], [0.3, 0.75]]],
  ".": [[[0.26, 0], [0.34, 0], [0.34, 0.08], [0.26, 0.08], [0.26, 0]]],
  ",": [[[0.32, 0.08], [0.24, -0.1]]],
  "/": [[[0.06, 0], [0.54, 1]]],
  ":": [[[0.26, 0.15], [0.34, 0.15]], [[0.26, 0.65], [0.34, 0.65]]],
  "(": [[[0.42, 1], [0.22, 0.72], [0.22, 0.28], [0.42, 0]]],
  ")": [[[0.18, 1], [0.38, 0.72], [0.38, 0.28], [0.18, 0]]],
  "[": [[[0.44, 1], [0.22, 1], [0.22, 0], [0.44, 0]]],
  "]": [[[0.16, 1], [0.38, 1], [0.38, 0], [0.16, 0]]],
  "_": [[[0.04, 0], [0.56, 0]]],
  "#": [[[0.18, 0.1], [0.26, 0.9]], [[0.36, 0.1], [0.44, 0.9]], [[0.06, 0.36], [0.54, 0.36]], [[0.1, 0.66], [0.58, 0.66]]],
  "\"": [[[0.2, 1], [0.2, 0.72]], [[0.4, 1], [0.4, 0.72]]],
  "'": [[[0.3, 1], [0.3, 0.72]]],
  "°": [[[0.2, 0.85], [0.3, 0.95], [0.4, 0.85], [0.3, 0.75], [0.2, 0.85]]],
  "Ø": [[[0.16, 0], [0.44, 0], [0.6, 0.18], [0.6, 0.82], [0.44, 1], [0.16, 1], [0, 0.82], [0, 0.18], [0.16, 0]], [[0.06, 0.06], [0.54, 0.94]]],
};

function strokeGlyphFor(ch: string): readonly (readonly [number, number][])[] {
  if (ch === " " || ch === "\t") return [];
  const exact = STROKE_GLYPHS[ch];
  if (exact) return exact;
  const upper = STROKE_GLYPHS[ch.toUpperCase()];
  if (upper) return upper;
  return [[[0.08, 0], [0.52, 0], [0.52, 1], [0.08, 1], [0.08, 0]]];
}

function quadPoint(p0: Point, p1: Point, p2: Point, t: number): Point {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
    y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
  };
}

function cubicPoint(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
}

function mapLocalToWorld(
  local: Point,
  entity: TextEntity,
  shearTan: number,
  widthFactor: number,
): Point {
  const sx = local.x * widthFactor + local.y * shearTan;
  const sy = local.y;
  const moved = { x: entity.at.x + sx, y: entity.at.y + sy };
  return entity.rotation !== 0 ? rotate(moved, entity.at, entity.rotation) : moved;
}

function makeContourPolyline(
  pts: readonly Point[],
  closed: boolean,
  entity: TextEntity,
  nextId: () => EntityId,
): PolylineEntity | null {
  const cleaned: PolyVertex[] = [];
  for (const p of pts) {
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 1e-7) {
      cleaned.push({ x: p.x, y: p.y, bulge: 0 });
    }
  }
  if (closed && cleaned.length >= 2) {
    const first = cleaned[0]!;
    const last = cleaned[cleaned.length - 1]!;
    if (Math.hypot(last.x - first.x, last.y - first.y) <= 1e-7) {
      cleaned.pop();
    }
  }
  if (cleaned.length < 2) return null;
  return {
    ...makePolyline(nextId(), cleaned, closed, entity.layerId),
    color: entity.color,
    lineweight: entity.lineweight,
    linetype: entity.linetype,
  };
}

function outlineWithFont(
  entity: TextEntity,
  fontBytes: Uint8Array,
  opts: TextOutlineOptions,
): PolylineEntity[] | null {
  let font: ReturnType<typeof fontkit.create>;
  try {
    font = fontkit.create(fontBytes);
  } catch {
    return null;
  }
  const unitsPerEm = font.unitsPerEm || 1000;
  const scale = entity.height / unitsPerEm;
  const widthFactor = opts.widthFactor ?? 1;
  const shearTan = Math.tan(((opts.obliqueDeg ?? 0) * Math.PI) / 180);
  const steps = Math.max(4, Math.min(24, opts.curveSteps ?? 8));
  const lines = entity.content.split(/\r?\n/);
  const lineStep = entity.height * 1.35;
  const vOffset =
    entity.vAlign === "top"
      ? -entity.height
      : entity.vAlign === "middle"
        ? -entity.height * 0.4 + ((lines.length - 1) * lineStep) / 2
        : entity.vAlign === "bottom"
          ? (lines.length - 1) * lineStep
          : 0;

  const out: PolylineEntity[] = [];
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li]!;
    const run = font.layout(line);
    let totalAdvance = 0;
    for (const pos of run.positions) totalAdvance += pos.xAdvance;
    const xStart =
      entity.hAlign === "center"
        ? -(totalAdvance * scale * widthFactor) / 2
        : entity.hAlign === "right"
          ? -(totalAdvance * scale * widthFactor)
          : 0;

    let penX = xStart / Math.max(1e-6, widthFactor);
    const baselineY = vOffset - li * lineStep;

    for (let gi = 0; gi < run.glyphs.length; gi++) {
      const glyph = run.glyphs[gi]!;
      const pos = run.positions[gi]!;
      const ox = penX + (pos.xOffset ?? 0) * scale;
      const oy = baselineY + (pos.yOffset ?? 0) * scale;
      const cmds = (glyph.path as unknown as { commands?: readonly FontkitCmd[] }).commands;
      if (Array.isArray(cmds)) {
        let curPts: Point[] = [];
        let cur: Point = { x: 0, y: 0 };
        const flush = (closed: boolean) => {
          if (curPts.length >= 2) {
            const worldPts = curPts.map((p) =>
              mapLocalToWorld({ x: ox + p.x * scale, y: oy + p.y * scale }, entity, shearTan, widthFactor),
            );
            const poly = makeContourPolyline(worldPts, closed, entity, opts.nextId);
            if (poly) out.push(poly);
          }
          curPts = [];
        };

        for (const cmd of cmds) {
          const a = cmd.args;
          switch (cmd.command) {
            case "moveTo":
              flush(false);
              cur = { x: a[0] ?? 0, y: a[1] ?? 0 };
              curPts.push(cur);
              break;
            case "lineTo":
              cur = { x: a[0] ?? 0, y: a[1] ?? 0 };
              curPts.push(cur);
              break;
            case "quadraticCurveTo": {
              const c = { x: a[0] ?? 0, y: a[1] ?? 0 };
              const end = { x: a[2] ?? 0, y: a[3] ?? 0 };
              for (let s = 1; s <= steps; s++) curPts.push(quadPoint(cur, c, end, s / steps));
              cur = end;
              break;
            }
            case "bezierCurveTo": {
              const c1 = { x: a[0] ?? 0, y: a[1] ?? 0 };
              const c2 = { x: a[2] ?? 0, y: a[3] ?? 0 };
              const end = { x: a[4] ?? 0, y: a[5] ?? 0 };
              for (let s = 1; s <= steps; s++) curPts.push(cubicPoint(cur, c1, c2, end, s / steps));
              cur = end;
              break;
            }
            case "closePath":
              flush(true);
              break;
          }
        }
        flush(false);
      }
      penX += (pos.xAdvance ?? 0) * scale;
    }
  }
  return out;
}

function outlineWithStrokeFallback(entity: TextEntity, opts: TextOutlineOptions): PolylineEntity[] {
  const widthFactor = opts.widthFactor ?? 1;
  const shearTan = Math.tan(((opts.obliqueDeg ?? 0) * Math.PI) / 180);
  const advance = entity.height * 0.85;
  const lines = entity.content.split(/\r?\n/);
  const lineStep = entity.height * 1.35;
  const vOffset =
    entity.vAlign === "top"
      ? -entity.height
      : entity.vAlign === "middle"
        ? -entity.height * 0.5 + ((lines.length - 1) * lineStep) / 2
        : entity.vAlign === "bottom"
          ? (lines.length - 1) * lineStep
          : 0;

  const out: PolylineEntity[] = [];
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li]!;
    const lineWidth = line.length > 0 ? (line.length - 1) * advance + entity.height * 0.6 : 0;
    const x0 =
      entity.hAlign === "center"
        ? -lineWidth / 2
        : entity.hAlign === "right"
          ? -lineWidth
          : 0;
    const y0 = vOffset - li * lineStep;

    for (let ci = 0; ci < line.length; ci++) {
      const ch = line[ci]!;
      const strokes = strokeGlyphFor(ch);
      const gx = x0 + ci * advance;
      for (const stroke of strokes) {
        const pts = stroke.map(([ux, uy]) =>
          mapLocalToWorld(
            { x: gx + ux * entity.height, y: y0 + uy * entity.height },
            entity,
            shearTan,
            widthFactor,
          ),
        );
        const poly = makeContourPolyline(pts, false, entity, opts.nextId);
        if (poly) out.push(poly);
      }
    }
  }
  return out;
}

/**
 * Convert a `TextEntity` into flattened world-space outline polylines.
 * Uses `@pdf-lib/fontkit` true glyph contours when readable SFNT font bytes are
 * supplied, or falls back to deterministic single-stroke vector geometry.
 */
export function textEntityToOutlines(
  entity: TextEntity,
  opts: TextOutlineOptions,
): TextOutlineResult {
  if (opts.fontBytes && opts.fontBytes.byteLength > 0) {
    const fromFont = outlineWithFont(entity, opts.fontBytes, opts);
    if (fromFont && fromFont.length > 0) {
      return { polylines: fromFont, usedFontOutlines: true };
    }
  }
  return {
    polylines: outlineWithStrokeFallback(entity, opts),
    usedFontOutlines: false,
  };
}
