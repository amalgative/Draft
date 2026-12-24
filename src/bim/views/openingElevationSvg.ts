import type { Element } from "../element/element";
import type { ElementModel } from "../element/model";
import {
  FLIP_FACING_PARAMETER,
  FLIP_HAND_PARAMETER,
  HEIGHT_PARAMETER,
  MARK_PARAMETER,
  SILL_PARAMETER,
  WIDTH_PARAMETER,
} from "../element/opening";

export interface OpeningRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly fill: string;
  readonly stroke: string;
  readonly strokeWidth: number;
}

export interface OpeningLine {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly stroke: string;
  readonly strokeWidth: number;
  readonly dashed?: boolean;
}

export interface OpeningCircle {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  readonly fill: string;
}

export interface OpeningElevationSpec {
  readonly elementId: string;
  readonly category: "door" | "window";
  readonly mark: string;
  readonly typeName: string;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly sillMm: number;
  readonly fireRating: string;
  readonly viewBoxWidth: number;
  readonly viewBoxHeight: number;
  readonly rects: readonly OpeningRect[];
  readonly lines: readonly OpeningLine[];
  readonly circles: readonly OpeningCircle[];
  readonly dimensionLabel: string;
}

function numParam(
  el: Element,
  typeValues: Record<string, unknown> | undefined,
  key: string,
  fallback: number,
): number {
  const inst = el.parameters[key];
  if (typeof inst === "number" && Number.isFinite(inst) && inst > 0) return inst;
  const tv = typeValues?.[key];
  if (typeof tv === "number" && Number.isFinite(tv) && tv > 0) return tv;
  return fallback;
}

function strParam(
  el: Element,
  typeValues: Record<string, unknown> | undefined,
  key: string,
): string {
  const inst = el.parameters[key];
  if (typeof inst === "string" && inst.trim()) return inst.trim();
  const tv = typeValues?.[key];
  if (typeof tv === "string" && tv.trim()) return tv.trim();
  return "";
}

/**
 * Compute a proportional 2D front-elevation SVG specification for a door or window element.
 * Keeps geometry pure so React schedule cards and unit tests share a single source of truth.
 */
export function buildOpeningElevationSpec(
  model: ElementModel,
  element: Element,
): OpeningElevationSpec | null {
  if (element.category !== "door" && element.category !== "window") return null;

  const ty = model.type(element.typeId);
  const tv = ty?.values;
  const isDoor = element.category === "door";
  const widthMm = numParam(element, tv, WIDTH_PARAMETER, isDoor ? 900 : 1200);
  const heightMm = numParam(element, tv, HEIGHT_PARAMETER, isDoor ? 2100 : 1400);
  const sillMm = isDoor ? 0 : Math.max(0, numParam(element, tv, SILL_PARAMETER, 900));
  const mark = strParam(element, tv, MARK_PARAMETER) || element.id.slice(-4).toUpperCase();
  const fireRating = strParam(element, tv, "fireRating");
  const flipHand = Boolean(element.parameters[FLIP_HAND_PARAMETER]);
  const flipFacing = Boolean(element.parameters[FLIP_FACING_PARAMETER]);

  const vbW = 120;
  const vbH = 120;
  const padX = 16;
  const padTop = 12;
  const padBottom = 18;
  const maxW = vbW - padX * 2;
  const maxH = vbH - padTop - padBottom;
  const scale = Math.min(maxW / widthMm, maxH / heightMm);
  const drawW = Math.max(24, widthMm * scale);
  const drawH = Math.max(24, heightMm * scale);
  const ox = (vbW - drawW) * 0.5;
  const oy = padTop + (maxH - drawH) * 0.5;
  const frameT = Math.max(2.5, Math.min(5, Math.min(drawW, drawH) * 0.06));

  const rects: OpeningRect[] = [];
  const lines: OpeningLine[] = [];
  const circles: OpeningCircle[] = [];

  // Floor / sill datum reference line
  const floorY = oy + drawH;
  lines.push({
    x1: ox - 10,
    y1: floorY,
    x2: ox + drawW + 10,
    y2: floorY,
    stroke: "#64748b",
    strokeWidth: 1,
  });

  if (isDoor) {
    // Outer casing frame
    rects.push({
      x: ox,
      y: oy,
      width: drawW,
      height: drawH,
      fill: "rgba(148,163,184,0.22)",
      stroke: "#475569",
      strokeWidth: 1.4,
    });
    // Door leaf
    const lx = ox + frameT;
    const ly = oy + frameT;
    const lw = Math.max(8, drawW - frameT * 2);
    const lh = Math.max(8, drawH - frameT);
    rects.push({
      x: lx,
      y: ly,
      width: lw,
      height: lh,
      fill: flipFacing ? "rgba(217,119,6,0.20)" : "rgba(180,83,9,0.14)",
      stroke: "#92400e",
      strokeWidth: 1,
    });
    // Recessed decorative panels on wider/taller doors
    if (lw > 18 && lh > 36) {
      const px = lx + lw * 0.16;
      const pw = lw * 0.68;
      rects.push({
        x: px,
        y: ly + lh * 0.1,
        width: pw,
        height: lh * 0.36,
        fill: "none",
        stroke: "rgba(146,64,14,0.45)",
        strokeWidth: 0.75,
      });
      rects.push({
        x: px,
        y: ly + lh * 0.56,
        width: pw,
        height: lh * 0.32,
        fill: "none",
        stroke: "rgba(146,64,14,0.45)",
        strokeWidth: 0.75,
      });
    }
    // Elevation swing triangle (dashed toward latch side)
    const hingeX = flipHand ? lx + lw : lx;
    const latchX = flipHand ? lx : lx + lw;
    const midY = ly + lh * 0.5;
    lines.push(
      { x1: hingeX, y1: ly, x2: latchX, y2: midY, stroke: "#64748b", strokeWidth: 0.9, dashed: true },
      { x1: hingeX, y1: ly + lh, x2: latchX, y2: midY, stroke: "#64748b", strokeWidth: 0.9, dashed: true },
    );
    // Lever handle dot
    circles.push({
      cx: flipHand ? lx + Math.min(8, lw * 0.18) : lx + lw - Math.min(8, lw * 0.18),
      cy: midY,
      r: 2.2,
      fill: "#334155",
    });
  } else {
    // Window outer frame
    rects.push({
      x: ox,
      y: oy,
      width: drawW,
      height: drawH,
      fill: "rgba(56,189,248,0.18)",
      stroke: "#334155",
      strokeWidth: 1.4,
    });
    // Glazing inner box
    const gx = ox + frameT;
    const gy = oy + frameT;
    const gw = Math.max(8, drawW - frameT * 2);
    const gh = Math.max(8, drawH - frameT * 2);
    rects.push({
      x: gx,
      y: gy,
      width: gw,
      height: gh,
      fill: "rgba(56,189,248,0.22)",
      stroke: "#0284c7",
      strokeWidth: 0.9,
    });
    // Vertical center mullion for wide windows
    if (widthMm >= 900) {
      const mx = gx + gw * 0.5;
      lines.push({ x1: mx, y1: gy, x2: mx, y2: gy + gh, stroke: "#334155", strokeWidth: 1.2 });
    }
    // Horizontal transom for tall windows
    if (heightMm >= 1350) {
      const my = gy + gh * 0.35;
      lines.push({ x1: gx, y1: my, x2: gx + gw, y2: my, stroke: "#334155", strokeWidth: 1.1 });
    }
    // Glazing sheen diagonals
    lines.push(
      { x1: gx + gw * 0.12, y1: gy + gh * 0.32, x2: gx + gw * 0.28, y2: gy + gh * 0.12, stroke: "rgba(255,255,255,0.65)", strokeWidth: 1 },
      { x1: gx + gw * 0.22, y1: gy + gh * 0.42, x2: gx + gw * 0.38, y2: gy + gh * 0.22, stroke: "rgba(255,255,255,0.45)", strokeWidth: 0.8 },
    );
    // Protruding exterior sill cap
    rects.push({
      x: ox - 3,
      y: floorY - 1.5,
      width: drawW + 6,
      height: 3,
      fill: "#64748b",
      stroke: "#334155",
      strokeWidth: 0.8,
    });
  }

  return {
    elementId: element.id,
    category: element.category,
    mark,
    typeName: ty?.name ?? element.typeId,
    widthMm: Math.round(widthMm),
    heightMm: Math.round(heightMm),
    sillMm: Math.round(sillMm),
    fireRating,
    viewBoxWidth: vbW,
    viewBoxHeight: vbH,
    rects,
    lines,
    circles,
    dimensionLabel: [Math.round(widthMm), "×", Math.round(heightMm)].join(" "),
  };
}
