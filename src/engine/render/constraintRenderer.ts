import { worldToScreen, type CameraState } from "../viewport/camera";
import type { Point } from "../geometry/vec";
import type { Entity } from "../scene/entity";
import type { Drawing } from "../scene/drawing";
import type { Constraint2D, PointRef } from "../constraints/types";
import { place, planeFrame } from "../geometry/plane";

export interface ConstraintRenderStyle {
  readonly bg: string;
  readonly border: string;
  readonly text: string;
  readonly accent: string;
  readonly redundant: string;
  readonly conflict: string;
  readonly font?: string;
}

export type ConstraintBadgeStatus = "ok" | "redundant" | "conflict";

export interface ConstraintBadge {
  readonly id: string;
  readonly kind: Constraint2D["kind"];
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly status: ConstraintBadgeStatus;
  readonly parameterBound?: boolean;
}

function pointInWorld(e: Entity, p: Point): Point {
  if (!e.normal) return p;
  const w = place(p, planeFrame(e.normal), e.elevation ?? 0);
  return { x: w.x, y: w.y };
}

function resolveRefPoint(drawing: Drawing, ref: PointRef): Point | null {
  const e = drawing.get(ref.entityId);
  if (!e) return null;
  switch (ref.part) {
    case "start":
      if (e.type === "line") return pointInWorld(e, e.a);
      if (e.type === "arc") {
        return pointInWorld(e, {
          x: e.center.x + e.radius * Math.cos(e.startAngle),
          y: e.center.y + e.radius * Math.sin(e.startAngle),
        });
      }
      return null;
    case "end":
      if (e.type === "line") return pointInWorld(e, e.b);
      if (e.type === "arc") {
        return pointInWorld(e, {
          x: e.center.x + e.radius * Math.cos(e.endAngle),
          y: e.center.y + e.radius * Math.sin(e.endAngle),
        });
      }
      return null;
    case "center":
      if (e.type === "circle" || e.type === "arc" || e.type === "ellipse") {
        return pointInWorld(e, e.center);
      }
      return null;
    case "position":
      if (e.type === "point") return pointInWorld(e, e.at);
      return null;
    case "vertex":
      if (e.type === "polyline") {
        const v = e.vertices[ref.index];
        return v ? pointInWorld(e, v) : null;
      }
      return null;
  }
}

function entityAnchor(drawing: Drawing, id: string): Point | null {
  const e = drawing.get(id);
  if (!e) return null;
  switch (e.type) {
    case "line":
      return pointInWorld(e, { x: (e.a.x + e.b.x) * 0.5, y: (e.a.y + e.b.y) * 0.5 });
    case "circle":
    case "arc":
    case "ellipse":
      return pointInWorld(e, e.center);
    case "point":
      return pointInWorld(e, e.at);
    case "polyline": {
      if (e.vertices.length === 0) return null;
      let sx = 0;
      let sy = 0;
      for (const v of e.vertices) {
        sx += v.x;
        sy += v.y;
      }
      return pointInWorld(e, { x: sx / e.vertices.length, y: sy / e.vertices.length });
    }
    default:
      return null;
  }
}

function midpoint(a: Point | null, b: Point | null): Point | null {
  if (a && b) return { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
  return a ?? b;
}

function formatNum(v: number): string {
  if (!Number.isFinite(v)) return "0";
  const rounded = Math.round(v * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function paramPrefix(drawing: Drawing, parameterId?: string): string {
  if (!parameterId) return "";
  const p = drawing.system?.parameters.find((x) => x.id === parameterId || x.name === parameterId);
  return `${p ? p.name : parameterId}=`;
}

function badgeLabel(drawing: Drawing, c: Constraint2D): string {
  switch (c.kind) {
    case "coincident":
      return "●";
    case "fix":
      return "F";
    case "horizontal":
      return "H";
    case "vertical":
      return "V";
    case "parallel":
      return "//";
    case "perpendicular":
      return "⊥";
    case "collinear":
      return "≡";
    case "equal":
      return "=";
    case "concentric":
      return "◎";
    case "midpoint":
      return "M";
    case "tangent":
      return "T";
    case "symmetric":
      return "S";
    case "distance": {
      const pfx = paramPrefix(drawing, c.parameterId);
      return pfx ? `${pfx}${formatNum(c.value)}` : `d=${formatNum(c.value)}`;
    }
    case "dx": {
      const pfx = paramPrefix(drawing, c.parameterId);
      return pfx ? `${pfx}${formatNum(c.value)}` : `dx=${formatNum(c.value)}`;
    }
    case "dy": {
      const pfx = paramPrefix(drawing, c.parameterId);
      return pfx ? `${pfx}${formatNum(c.value)}` : `dy=${formatNum(c.value)}`;
    }
    case "angle": {
      const deg = (c.value * 180) / Math.PI;
      const pfx = paramPrefix(drawing, c.parameterId);
      return pfx ? `${pfx}${formatNum(deg)}°` : `∠=${formatNum(deg)}°`;
    }
    case "radius": {
      const pfx = paramPrefix(drawing, c.parameterId);
      return pfx ? `${pfx}${formatNum(c.value)}` : `R=${formatNum(c.value)}`;
    }
  }
}

function badgeAnchor(drawing: Drawing, c: Constraint2D): Point | null {
  switch (c.kind) {
    case "coincident":
      return midpoint(resolveRefPoint(drawing, c.a), resolveRefPoint(drawing, c.b));
    case "fix":
      return resolveRefPoint(drawing, c.point) ?? { x: c.x, y: c.y };
    case "horizontal":
    case "vertical":
    case "distance":
    case "dx":
    case "dy":
      return midpoint(resolveRefPoint(drawing, c.a), resolveRefPoint(drawing, c.b));
    case "parallel":
    case "perpendicular":
    case "angle":
      return midpoint(entityAnchor(drawing, c.lineA), entityAnchor(drawing, c.lineB));
    case "collinear":
      return midpoint(resolveRefPoint(drawing, c.point), entityAnchor(drawing, c.line));
    case "equal":
    case "concentric":
    case "tangent":
      return midpoint(entityAnchor(drawing, c.a), entityAnchor(drawing, c.b));
    case "midpoint":
      return resolveRefPoint(drawing, c.point) ?? midpoint(resolveRefPoint(drawing, c.a), resolveRefPoint(drawing, c.b));
    case "symmetric":
      return midpoint(resolveRefPoint(drawing, c.a), resolveRefPoint(drawing, c.b));
    case "radius": {
      const e = drawing.get(c.entityId);
      if (e && (e.type === "circle" || e.type === "arc")) {
        const ang = Math.PI / 4;
        return pointInWorld(e, {
          x: e.center.x + e.radius * Math.cos(ang),
          y: e.center.y + e.radius * Math.sin(ang),
        });
      }
      return entityAnchor(drawing, c.entityId);
    }
  }
}

/**
 * Compute world-space constraint badge anchors, labels, and solver status for
 * every 2D constraint in `drawing`.
 */
export function computeConstraintBadges(drawing: Drawing): ConstraintBadge[] {
  const list = drawing.constraints();
  if (list.length === 0) return [];
  const solved = drawing.solveConstraintsNow();
  const conflictSet = new Set(solved.diagnostics.conflictingIds);
  const redundantSet = new Set(solved.diagnostics.redundantIds);

  const out: ConstraintBadge[] = [];
  for (const c of list) {
    const pos = badgeAnchor(drawing, c);
    if (!pos) continue;
    const status: ConstraintBadgeStatus = conflictSet.has(c.id)
      ? "conflict"
      : redundantSet.has(c.id)
        ? "redundant"
        : "ok";
    const parameterBound =
      "parameterId" in c && typeof c.parameterId === "string" && c.parameterId.length > 0;
    out.push({
      id: c.id,
      kind: c.kind,
      label: badgeLabel(drawing, c),
      x: pos.x,
      y: pos.y,
      status,
      ...(parameterBound ? { parameterBound: true } : {}),
    });
  }
  return out;
}

const BADGE_HEIGHT = 16;
const BADGE_PAD_X = 5;
const BADGE_MIN_W = 16;

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * Draw screen-sized 2D constraint badges on the canvas at each constraint's
 * world anchor, neatly offsetting overlapping badges in screen space.
 */
export function drawConstraints(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  drawing: Drawing,
  style: ConstraintRenderStyle,
): void {
  const badges = computeConstraintBadges(drawing);
  if (badges.length === 0) return;

  ctx.save();
  ctx.font = style.font ?? "600 10px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 1;

  const placed: { x: number; y: number; w: number }[] = [];

  for (const b of badges) {
    const s = worldToScreen(cam, b.x, b.y);
    const measured = typeof ctx.measureText === "function" ? ctx.measureText(b.label).width : b.label.length * 6;
    const w = Math.max(BADGE_MIN_W, Math.ceil(measured) + BADGE_PAD_X * 2);
    let cx = s.x;
    let cy = s.y - 12;

    // Offset horizontally first, then step upward if the row fills up.
    let guard = 0;
    while (
      guard < 12 &&
      placed.some((p) => Math.abs(p.x - cx) < (p.w + w) * 0.5 + 3 && Math.abs(p.y - cy) < BADGE_HEIGHT + 2)
    ) {
      if (guard % 4 === 3) {
        cx = s.x;
        cy -= BADGE_HEIGHT + 3;
      } else {
        cx += Math.max(24, w + 4);
      }
      guard++;
    }
    placed.push({ x: cx, y: cy, w });

    const bx = cx - w * 0.5;
    const by = cy - BADGE_HEIGHT * 0.5;
    const borderColor =
      b.status === "conflict" ? style.conflict : b.status === "redundant" ? style.redundant : style.accent;

    ctx.fillStyle = style.bg;
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = b.parameterBound && b.status === "ok" ? 1.5 : 1;
    roundRectPath(ctx, bx, by, w, BADGE_HEIGHT, 3);
    ctx.fill();
    if (b.parameterBound && b.status === "ok") {
      ctx.save();
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = style.accent;
      ctx.fill();
      ctx.restore();
    }
    ctx.stroke();

    ctx.fillStyle = b.status === "ok" ? (b.parameterBound ? style.accent : style.text) : borderColor;
    ctx.fillText(b.label, cx, cy + 0.5);
  }

  ctx.restore();
}
