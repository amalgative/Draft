import { nestParts2d, type NestPart } from "../cam/nest2d";
import { pt, type Point } from "../geometry/vec";
import {
  DEFAULT_APPEARANCE,
  type Entity,
  type PolylineEntity,
  type SolidEntity,
} from "../scene/entity";
import { profileLoop } from "../scene/profile";
import type { NodeType } from "./nodeTypes";
import { value } from "./values";

const num = (name: string) => ({ name, kind: "number" as const });
const point = (name: string) => ({ name, kind: "point" as const });
const curve = (name: string) => ({ name, kind: "curve" as const });
const sol = (name: string) => ({ name, kind: "solid" as const });

function makeClosedPoly(id: string, layerId: string, pts: readonly Point[], color?: string): PolylineEntity {
  return {
    id,
    type: "polyline",
    layerId,
    ...DEFAULT_APPEARANCE,
    ...(color ? { color } : {}),
    closed: true,
    vertices: pts.map((p) => ({ x: p.x, y: p.y, bulge: 0 })),
  };
}

function makeOpenPoly(id: string, layerId: string, pts: readonly Point[], color?: string): PolylineEntity {
  return {
    id,
    type: "polyline",
    layerId,
    ...DEFAULT_APPEARANCE,
    ...(color ? { color } : {}),
    closed: false,
    vertices: pts.map((p) => ({ x: p.x, y: p.y, bulge: 0 })),
  };
}

function boundsOf(pts: readonly Point[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

function polyAreaMm2(pts: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

/** Minimal single-stroke polyline font (0-1 normalized box) for laser/CNC etching. */
const STROKE_GLYPHS: Readonly<Record<string, readonly (readonly (readonly [number, number])[])[]>> = {
  "0": [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
  "1": [[[0.5, 0], [0.5, 1]], [[0.2, 0.8], [0.5, 1]]],
  "2": [[[0, 1], [1, 1], [1, 0.5], [0, 0.5], [0, 0], [1, 0]]],
  "3": [[[0, 1], [1, 1], [1, 0], [0, 0]], [[0, 0.5], [1, 0.5]]],
  "4": [[[0, 1], [0, 0.5], [1, 0.5]], [[1, 1], [1, 0]]],
  "5": [[[1, 1], [0, 1], [0, 0.5], [1, 0.5], [1, 0], [0, 0]]],
  "6": [[[1, 1], [0, 1], [0, 0], [1, 0], [1, 0.5], [0, 0.5]]],
  "7": [[[0, 1], [1, 1], [0.4, 0]]],
  "8": [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]], [[0, 0.5], [1, 0.5]]],
  "9": [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0.5], [1, 0.5]]],
  A: [[[0, 0], [0.5, 1], [1, 0]], [[0.2, 0.4], [0.8, 0.4]]],
  B: [[[0, 0], [0, 1], [0.8, 1], [1, 0.8], [0.8, 0.5], [0, 0.5]], [[0.8, 0.5], [1, 0.25], [0.8, 0], [0, 0]]],
  C: [[[1, 1], [0, 1], [0, 0], [1, 0]]],
  D: [[[0, 0], [0, 1], [0.7, 1], [1, 0.7], [1, 0.3], [0.7, 0], [0, 0]]],
  E: [[[1, 1], [0, 1], [0, 0], [1, 0]], [[0, 0.5], [0.75, 0.5]]],
  F: [[[1, 1], [0, 1], [0, 0]], [[0, 0.5], [0.75, 0.5]]],
  G: [[[1, 1], [0, 1], [0, 0], [1, 0], [1, 0.45], [0.55, 0.45]]],
  H: [[[0, 0], [0, 1]], [[1, 0], [1, 1]], [[0, 0.5], [1, 0.5]]],
  I: [[[0.5, 0], [0.5, 1]], [[0.2, 1], [0.8, 1]], [[0.2, 0], [0.8, 0]]],
  J: [[[0.8, 1], [0.8, 0], [0.2, 0], [0, 0.25]]],
  K: [[[0, 0], [0, 1]], [[1, 1], [0, 0.5], [1, 0]]],
  L: [[[0, 1], [0, 0], [1, 0]]],
  M: [[[0, 0], [0, 1], [0.5, 0.45], [1, 1], [1, 0]]],
  N: [[[0, 0], [0, 1], [1, 0], [1, 1]]],
  O: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
  P: [[[0, 0], [0, 1], [1, 1], [1, 0.55], [0, 0.55]]],
  Q: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]], [[0.55, 0.35], [1, 0]]],
  R: [[[0, 0], [0, 1], [1, 1], [1, 0.55], [0, 0.55]], [[0.45, 0.55], [1, 0]]],
  S: [[[1, 1], [0, 1], [0, 0.5], [1, 0.5], [1, 0], [0, 0]]],
  T: [[[0, 1], [1, 1]], [[0.5, 1], [0.5, 0]]],
  U: [[[0, 1], [0, 0], [1, 0], [1, 1]]],
  V: [[[0, 1], [0.5, 0], [1, 1]]],
  W: [[[0, 1], [0.2, 0], [0.5, 0.5], [0.8, 0], [1, 1]]],
  X: [[[0, 0], [1, 1]], [[0, 1], [1, 0]]],
  Y: [[[0, 1], [0.5, 0.5], [1, 1]], [[0.5, 0.5], [0.5, 0]]],
  Z: [[[0, 1], [1, 1], [0, 0], [1, 0]]],
  "-": [[[0.2, 0.5], [0.8, 0.5]]],
};

function renderEtchText(
  text: string,
  center: Point,
  height: number,
  nextId: () => string,
  layerId: string,
): PolylineEntity[] {
  const clean = text.toUpperCase();
  const gw = height * 0.65;
  const adv = gw + height * 0.22;
  const totalW = Math.max(0, clean.length * adv - height * 0.22);
  let cursorX = center.x - totalW / 2;
  const baseY = center.y - height / 2;
  const out: PolylineEntity[] = [];

  for (const ch of clean) {
    const glyph = STROKE_GLYPHS[ch];
    if (glyph) {
      for (const stroke of glyph) {
        out.push(
          makeOpenPoly(
            nextId(),
            layerId,
            stroke.map(([sx, sy]) => pt(cursorX + sx * gw, baseY + sy * height)),
            "#f59e0b",
          ),
        );
      }
    }
    cursorX += adv;
  }
  return out;
}

/**
 * Four pure parametric fabrication & CNC/laser-cut nesting nodes:
 * `unrollSheet`, `ribContour`, `labelEtch`, and `nestingPack`.
 * Reuses `nestParts2d` from `src/engine/cam/nest2d.ts`; zero `src/bim/` imports.
 */
export const FAB_NODE_TYPES: readonly NodeType[] = [
  {
    type: "unrollSheet",
    inputs: [sol("solid"), curve("curve")],
    outputs: [curve("panels"), num("areaM2")],
    params: { gap: 25, includeCaps: true },
    run: ({ inputs, params, nextId, layerId }) => {
      const solids = (inputs.solid?.items ?? []) as SolidEntity[];
      const curves = (inputs.curve?.items ?? []) as Entity[];
      const gap = Math.max(0, Number(params.gap ?? 25));
      const includeCaps = Boolean(params.includeCaps ?? true);

      const panels: PolylineEntity[] = [];
      let totalAreaMm2 = 0;
      let cursorX = 0;

      const emitPanel = (pts: readonly Point[]) => {
        if (pts.length < 3) return;
        const b = boundsOf(pts);
        const w = b.maxX - b.minX;
        const shifted = pts.map((p) => pt(p.x - b.minX + cursorX, p.y - b.minY));
        panels.push(makeClosedPoly(nextId(), layerId, shifted));
        totalAreaMm2 += polyAreaMm2(pts);
        cursorX += Math.max(10, w) + gap;
      };

      for (const s of solids) {
        if (s.primitive.kind === "extrusion") {
          const loop = s.primitive.loop;
          const h = Math.abs(s.primitive.height);
          if (includeCaps && loop.length >= 3) {
            emitPanel(loop);
            emitPanel(loop);
          }
          for (let i = 0; i < loop.length; i++) {
            const a = loop[i]!;
            const b = loop[(i + 1) % loop.length]!;
            const segLen = Math.hypot(b.x - a.x, b.y - a.y);
            if (segLen < 1e-4 || h < 1e-4) continue;
            emitPanel([pt(0, 0), pt(segLen, 0), pt(segLen, h), pt(0, h)]);
          }
        } else if (s.primitive.kind === "loft" && s.primitive.sections.length >= 2) {
          const secs = s.primitive.sections;
          if (includeCaps) {
            emitPanel(secs[0]!.loop);
            emitPanel(secs[secs.length - 1]!.loop);
          }
          for (let si = 0; si < secs.length - 1; si++) {
            const s0 = secs[si]!;
            const s1 = secs[si + 1]!;
            const dz = Math.abs(s1.z - s0.z);
            const n = Math.min(s0.loop.length, s1.loop.length);
            for (let i = 0; i < n; i++) {
              const a0 = s0.loop[i]!;
              const b0 = s0.loop[(i + 1) % n]!;
              const a1 = s1.loop[i]!;
              const b1 = s1.loop[(i + 1) % n]!;
              const w0 = Math.hypot(b0.x - a0.x, b0.y - a0.y);
              const w1 = Math.hypot(b1.x - a1.x, b1.y - a1.y);
              const slant = Math.hypot(dz, (w1 - w0) * 0.5);
              if (Math.max(w0, w1) < 1e-4 || slant < 1e-4) continue;
              const dx = (w0 - w1) * 0.5;
              emitPanel([pt(0, 0), pt(w0, 0), pt(dx + w1, slant), pt(dx, slant)]);
            }
          }
        }
      }

      for (const e of curves) {
        const loop = profileLoop(e);
        if (loop && loop.length >= 3) emitPanel(loop);
      }

      return {
        outputs: {
          panels: value("curve", panels),
          areaM2: value("number", [Math.round((totalAreaMm2 / 1e6) * 1000) / 1000]),
        },
        truncated: false,
      };
    },
  },
  {
    type: "ribContour",
    inputs: [sol("solid"), curve("curve")],
    outputs: [curve("ribs"), num("count")],
    params: { axis: "both", count: 6, slotDepth: 0.5, materialThickness: 12, gap: 30 },
    run: ({ inputs, params, nextId, layerId }) => {
      const solids = (inputs.solid?.items ?? []) as SolidEntity[];
      const curves = (inputs.curve?.items ?? []) as Entity[];
      const axis = String(params.axis ?? "both").toLowerCase();
      const count = Math.max(2, Math.min(30, Math.round(Number(params.count ?? 6))));
      const slotDepth = Math.max(0.1, Math.min(0.9, Number(params.slotDepth ?? 0.5)));
      const matThick = Math.max(1, Number(params.materialThickness ?? 12));
      const gap = Math.max(5, Number(params.gap ?? 30));

      const ribs: PolylineEntity[] = [];
      let cursorX = 0;

      const buildRibGrid = (w: number, d: number, h: number) => {
        const addNotchedRib = (span: number, slots: number, fromTop: boolean, yRow: number) => {
          const pts: Point[] = [];
          const notchH = h * slotDepth;
          const halfT = Math.min(matThick * 0.5, (span / (slots + 1)) * 0.35);
          if (fromTop) {
            pts.push(pt(cursorX, yRow), pt(cursorX + span, yRow), pt(cursorX + span, yRow + h));
            for (let i = slots; i >= 1; i--) {
              const cx = cursorX + (span * i) / (slots + 1);
              pts.push(
                pt(cx + halfT, yRow + h),
                pt(cx + halfT, yRow + h - notchH),
                pt(cx - halfT, yRow + h - notchH),
                pt(cx - halfT, yRow + h),
              );
            }
            pts.push(pt(cursorX, yRow + h));
          } else {
            pts.push(pt(cursorX, yRow));
            for (let i = 1; i <= slots; i++) {
              const cx = cursorX + (span * i) / (slots + 1);
              pts.push(
                pt(cx - halfT, yRow),
                pt(cx - halfT, yRow + notchH),
                pt(cx + halfT, yRow + notchH),
                pt(cx + halfT, yRow),
              );
            }
            pts.push(pt(cursorX + span, yRow), pt(cursorX + span, yRow + h), pt(cursorX, yRow + h));
          }
          ribs.push(makeClosedPoly(nextId(), layerId, pts));
          cursorX += span + gap;
        };

        const nx = axis === "y" ? 0 : count;
        const ny = axis === "x" ? 0 : count;
        for (let i = 0; i < nx; i++) addNotchedRib(d, ny, true, 0);
        for (let i = 0; i < ny; i++) addNotchedRib(w, nx, false, h + gap);
      };

      for (const s of solids) {
        if (s.primitive.kind === "extrusion") {
          const b = boundsOf(s.primitive.loop);
          buildRibGrid(Math.max(40, b.maxX - b.minX), Math.max(40, b.maxY - b.minY), Math.max(20, Math.abs(s.primitive.height)));
        } else if (s.primitive.kind === "loft" && s.primitive.sections.length >= 2) {
          const b = boundsOf(s.primitive.sections[0]!.loop);
          const zs = s.primitive.sections.map((sec) => sec.z);
          const h = Math.max(20, Math.max(...zs) - Math.min(...zs));
          buildRibGrid(Math.max(40, b.maxX - b.minX), Math.max(40, b.maxY - b.minY), h);
        }
      }

      if (solids.length === 0) {
        for (const e of curves) {
          const loop = profileLoop(e);
          if (!loop || loop.length < 3) continue;
          const b = boundsOf(loop);
          buildRibGrid(Math.max(40, b.maxX - b.minX), Math.max(40, b.maxY - b.minY), 200);
        }
      }

      return {
        outputs: { ribs: value("curve", ribs), count: value("number", [ribs.length]) },
        truncated: false,
      };
    },
  },
  {
    type: "labelEtch",
    inputs: [curve("panels")],
    outputs: [curve("labels"), point("at")],
    params: { prefix: "P", height: 40, start: 1 },
    run: ({ inputs, params, nextId, layerId }) => {
      const panels = (inputs.panels?.items ?? []) as Entity[];
      const prefix = String(params.prefix ?? "P").trim() || "P";
      const height = Math.max(8, Number(params.height ?? 40));
      const start = Math.round(Number(params.start ?? 1));

      const labels: PolylineEntity[] = [];
      const at: Point[] = [];
      panels.forEach((e, i) => {
        const pts =
          e.type === "polyline" && e.closed && e.vertices.length >= 3
            ? e.vertices
            : profileLoop(e);
        if (!pts || pts.length < 3) return;
        const b = boundsOf(pts);
        const center = pt((b.minX + b.maxX) * 0.5, (b.minY + b.maxY) * 0.5);
        const maxFitH = Math.min(height, Math.max(8, (b.maxY - b.minY) * 0.45));
        const text = `${prefix}${start + i}`;
        labels.push(...renderEtchText(text, center, maxFitH, nextId, layerId));
        at.push(center);
      });

      return {
        outputs: { labels: value("curve", labels), at: value("point", at) },
        truncated: false,
      };
    },
  },
  {
    type: "nestingPack",
    inputs: [curve("panels")],
    outputs: [curve("nested"), curve("sheets"), num("utilizationPct")],
    params: { sheetWidth: 2440, sheetHeight: 1220, spacing: 15, margin: 20, allowRotate: true },
    run: ({ inputs, params, nextId, layerId }) => {
      const panels = (inputs.panels?.items ?? []) as Entity[];
      const sheetW = Math.max(100, Number(params.sheetWidth ?? 2440));
      const sheetH = Math.max(100, Number(params.sheetHeight ?? 1220));
      const spacing = Math.max(0, Number(params.spacing ?? 15));
      const margin = Math.max(0, Number(params.margin ?? 20));
      const allowRotate90 = Boolean(params.allowRotate ?? true);

      const loopById = new Map<string, { loop: Point[]; minX: number; minY: number; width: number; height: number }>();
      const parts: NestPart[] = [];

      panels.forEach((e, idx) => {
        const loop = profileLoop(e);
        if (!loop || loop.length < 3) return;
        const rawLoop =
          loop.length > 3 &&
          Math.hypot(loop[0]!.x - loop[loop.length - 1]!.x, loop[0]!.y - loop[loop.length - 1]!.y) < 1e-6
            ? loop.slice(0, -1)
            : loop;
        const b = boundsOf(rawLoop);
        const width = b.maxX - b.minX;
        const height = b.maxY - b.minY;
        if (width <= 1e-4 || height <= 1e-4) return;
        const id = `part-${idx}`;
        loopById.set(id, { loop: rawLoop, minX: b.minX, minY: b.minY, width, height });
        parts.push({ id, width, height, minX: b.minX, minY: b.minY, area: polyAreaMm2(rawLoop), quantity: 1 });
      });

      if (parts.length === 0) {
        return {
          outputs: {
            nested: value("curve", []),
            sheets: value("curve", []),
            utilizationPct: value("number", [0]),
          },
          truncated: false,
        };
      }

      const result = nestParts2d(parts, { sheetWidth: sheetW, sheetHeight: sheetH, spacing, margin, allowRotate90 });
      const sheetGap = 150;
      const nested: PolylineEntity[] = [];
      const sheets: PolylineEntity[] = [];

      for (let s = 0; s < result.sheetCount; s++) {
        const ox = s * (sheetW + sheetGap);
        sheets.push(
          makeClosedPoly(
            nextId(),
            layerId,
            [pt(ox, 0), pt(ox + sheetW, 0), pt(ox + sheetW, sheetH), pt(ox, sheetH)],
            "#38bdf8",
          ),
        );
      }

      for (const pl of result.placements) {
        const src = loopById.get(pl.id);
        if (!src) continue;
        const ox = pl.sheetIndex * (sheetW + sheetGap) + pl.x;
        const oy = pl.y;
        const transformed = src.loop.map((p) => {
          const lx = p.x - src.minX;
          const ly = p.y - src.minY;
          if (pl.rotate90) {
            return pt(ox + (src.height - ly), oy + lx);
          }
          return pt(ox + lx, oy + ly);
        });
        nested.push(makeClosedPoly(nextId(), layerId, transformed, "#22c55e"));
      }

      return {
        outputs: {
          nested: value("curve", nested),
          sheets: value("curve", sheets),
          utilizationPct: value("number", [Math.round(result.utilization * 1000) / 10]),
        },
        truncated: false,
      };
    },
  },
];
