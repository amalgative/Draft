/**
 * Reactive BIM Placement Options Bar state and live 2D ghost preview geometry.
 *
 * When a user runs a BIM authoring tool (`WALL`, `DOOR`, `WINDOW`, `OPENING`,
 * `COLUMN`, `BEAM`, `FLOOR`, `ROOF`), the command calls `beginPlacementTool`
 * and reads the live options while placing — letting the user switch Type,
 * Level, Height, Alignment, Chain, Offset, or Flip Swing mid-command without
 * cancelling or falling back to raw CLI defaults.
 */

import type { Point } from "../../engine/geometry/vec";
import type { BimGhostArc, BimPlacementGhost } from "../../state/bimCanvasHooks";
import type { ElementModel } from "../element/model";
import { wallThickness } from "../element/solve";
import {
  boundaryOffsets,
  LAYERS_PARAMETER,
  readLayers,
  totalThickness,
  type WallAlignment,
} from "../element/wallType";
import { allFamiliesForModel } from "../element/family";

export type BimPlacementTool =
  | "wall"
  | "door"
  | "window"
  | "opening"
  | "column"
  | "beam"
  | "floor"
  | "roof"
  | "ceiling"
  | "stair"
  | "ramp"
  | "railing"
  | "curtainWall"
  | "component";

export interface BimPlacementOptions {
  readonly activeTool: BimPlacementTool | null;
  readonly typeId: string;
  readonly levelId: string;
  readonly topLevelId: string;
  readonly heightMm: number;
  readonly alignment: WallAlignment;
  readonly chain: boolean;
  readonly offsetMm: number;
  readonly widthMm: number;
  readonly openingHeightMm: number;
  readonly sillHeightMm: number;
  readonly flipHand: boolean;
  readonly flipFacing: boolean;
  readonly roofPreset: "hip" | "gable" | "shed" | "flat";
  readonly roofSlopeDeg: number;
  readonly roofOverhangMm: number;
  readonly slabBoundaryMode: "sketch" | "pickWalls";
  readonly boundaryPoints: readonly Point[];
  readonly stairWidthMm: number;
  readonly stairTreadMm: number;
  readonly stairRiserMm: number;
  readonly curtainSpacingMm: number;
  readonly componentFamilyId: string;
  readonly componentRotationDeg: number;
}

const DEFAULT_OPTIONS: BimPlacementOptions = {
  activeTool: null,
  typeId: "",
  levelId: "",
  topLevelId: "",
  heightMm: 3000,
  alignment: "wallCentre",
  chain: true,
  offsetMm: 0,
  widthMm: 900,
  openingHeightMm: 2100,
  sillHeightMm: 900,
  flipHand: false,
  flipFacing: false,
  roofPreset: "hip",
  roofSlopeDeg: 25,
  roofOverhangMm: 450,
  slabBoundaryMode: "sketch",
  boundaryPoints: [],
  stairWidthMm: 1100,
  stairTreadMm: 280,
  stairRiserMm: 175,
  curtainSpacingMm: 1500,
  componentFamilyId: "wc-toilet",
  componentRotationDeg: 0,
};

let current: BimPlacementOptions = { ...DEFAULT_OPTIONS };
const listeners = new Set<() => void>();

function notify(): void {
  for (const fn of listeners) fn();
}

export function getPlacementOptions(): BimPlacementOptions {
  return current;
}

export function subscribePlacementOptions(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function updatePlacementOptions(patch: Partial<BimPlacementOptions>): BimPlacementOptions {
  current = { ...current, ...patch };
  notify();
  return current;
}

export function beginPlacementTool(
  tool: BimPlacementTool,
  model: ElementModel,
  defaults?: Partial<BimPlacementOptions>,
): BimPlacementOptions {
  const category = tool === "component" ? "genericModel" : tool;
  const types = model.types().filter((ty) => ty.category === category);
  const keepType = types.some((ty) => ty.id === current.typeId);
  const typeId = keepType ? current.typeId : (types[0]?.id ?? "");
  const activeLvl = model.activeLevel() ?? model.levels()[0];
  const levelId = model.levels().some((l) => l.id === current.levelId)
    ? current.levelId
    : (activeLvl?.id ?? "");
  const levels = model.levels().slice().sort((a, b) => a.elevation - b.elevation);
  const baseIdx = levels.findIndex((l) => l.id === levelId);
  const nextLvl = baseIdx >= 0 && baseIdx + 1 < levels.length ? levels[baseIdx + 1] : undefined;
  const topLevelId =
    current.topLevelId && levels.some((l) => l.id === current.topLevelId && l.id !== levelId)
      ? current.topLevelId
      : (nextLvl?.id ?? "");

  const pickedType = types.find((ty) => ty.id === typeId);
  const typeWidth =
    typeof pickedType?.values.width === "number" ? pickedType.values.width : undefined;
  const typeHeight =
    typeof pickedType?.values.height === "number" ? pickedType.values.height : undefined;
  const typeSill =
    typeof pickedType?.values.sillHeight === "number" ? pickedType.values.sillHeight : undefined;
  const families = tool === "component" ? allFamiliesForModel(model) : [];
  const componentFamilyId =
    defaults?.componentFamilyId ??
    (families.some((f) => f.id === current.componentFamilyId)
      ? current.componentFamilyId
      : (families[0]?.id ?? current.componentFamilyId));

  current = {
    ...current,
    ...defaults,
    activeTool: tool,
    typeId,
    levelId,
    topLevelId,
    boundaryPoints: [],
    componentFamilyId,
    widthMm:
      defaults?.widthMm ??
      typeWidth ??
      (tool === "window" ? 1200 : tool === "opening" ? 1200 : 900),
    openingHeightMm:
      defaults?.openingHeightMm ??
      typeHeight ??
      (tool === "window" ? 1200 : 2100),
    sillHeightMm:
      defaults?.sillHeightMm ??
      typeSill ??
      (tool === "window" ? 900 : 0),
  };
  notify();
  return current;
}

export function endPlacementTool(): void {
  if (current.activeTool === null) return;
  current = { ...current, activeTool: null, boundaryPoints: [] };
  notify();
}

export interface BimToolOptions {
  readonly offsetDistanceMm: number;
  readonly mirrorCopy: boolean;
  readonly gridSequence: "auto" | "number" | "letter";
  readonly gridBubbleStart: boolean;
  readonly gridBubbleEnd: boolean;
}

const DEFAULT_TOOL_OPTIONS: BimToolOptions = {
  offsetDistanceMm: 1000,
  mirrorCopy: true,
  gridSequence: "auto",
  gridBubbleStart: true,
  gridBubbleEnd: true,
};

let currentToolOptions: BimToolOptions = { ...DEFAULT_TOOL_OPTIONS };
const toolOptByDoc = new Map<string, BimToolOptions>();
const toolOptListeners = new Set<() => void>();

export function getBimToolOptions(docId?: string): BimToolOptions {
  if (docId) return toolOptByDoc.get(docId) ?? currentToolOptions;
  return currentToolOptions;
}

export function subscribeBimToolOptions(fn: () => void): () => void {
  toolOptListeners.add(fn);
  return () => toolOptListeners.delete(fn);
}

export function updateBimToolOptions(
  patch: Partial<BimToolOptions>,
  docId?: string,
): BimToolOptions {
  const base = docId ? (toolOptByDoc.get(docId) ?? currentToolOptions) : currentToolOptions;
  const next = { ...base, ...patch };
  currentToolOptions = next;
  if (docId) toolOptByDoc.set(docId, next);
  for (const fn of toolOptListeners) fn();
  return next;
}

/** Cycle hand/facing during door/window placement, or rotate 90° during component placement. */
export function cyclePlacementFlip(): boolean {
  if (current.activeTool === "component") {
    current = {
      ...current,
      componentRotationDeg: (current.componentRotationDeg + 90) % 360,
    };
    notify();
    return true;
  }
  if (
    current.activeTool !== "door" &&
    current.activeTool !== "window" &&
    current.activeTool !== "opening"
  ) {
    return false;
  }
  const stateIdx = (current.flipHand ? 1 : 0) + (current.flipFacing ? 2 : 0);
  const nextIdx = (stateIdx + 1) % 4;
  current = {
    ...current,
    flipHand: (nextIdx & 1) !== 0,
    flipFacing: (nextIdx & 2) !== 0,
  };
  notify();
  return true;
}

function resolvePreviewWallOffsets(
  model: ElementModel,
  opts: BimPlacementOptions,
): { outer: number; inner: number; thickness: number } {
  const ty = opts.typeId ? model.type(opts.typeId) : undefined;
  const rawLayers = ty?.values[LAYERS_PARAMETER];
  const parsed = rawLayers !== undefined ? readLayers(rawLayers).layers : [];
  const layers =
    parsed.length > 0
      ? parsed
      : [
          {
            material: "generic",
            thickness:
              typeof ty?.values.thickness === "number" && ty.values.thickness > 0
                ? ty.values.thickness
                : 200,
            function: "structure" as const,
          },
        ];
  const thick = totalThickness(layers);
  const res = boundaryOffsets(layers, opts.alignment);
  const offsets = "offsets" in res ? res.offsets : [thick / 2, -thick / 2];
  const outer = (offsets[0] ?? thick / 2) + opts.offsetMm;
  const inner = (offsets[offsets.length - 1] ?? -thick / 2) + opts.offsetMm;
  return { outer, inner, thickness: thick };
}

/**
 * Pure geometry helper computing the live 2D ghost preview for an active BIM placement
 * tool at `cursor` (with optional `basePoint` for 2-point tools like Wall/Beam).
 */
export function computeBimPlacementGhost(
  model: ElementModel,
  opts: BimPlacementOptions,
  cursor: Point,
  basePoint: Point | null,
): BimPlacementGhost | null {
  if (!opts.activeTool) return null;

  if (opts.activeTool === "wall" || opts.activeTool === "beam") {
    if (!basePoint) return null;
    const dx = cursor.x - basePoint.x;
    const dy = cursor.y - basePoint.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) return null;
    const ux = dx / len;
    const uy = dy / len;
    const px = -uy;
    const py = ux;

    const { outer, inner } =
      opts.activeTool === "wall"
        ? resolvePreviewWallOffsets(model, opts)
        : { outer: 100, inner: -100 };

    const p0: Point = { x: basePoint.x + px * outer, y: basePoint.y + py * outer };
    const p1: Point = { x: cursor.x + px * outer, y: cursor.y + py * outer };
    const p2: Point = { x: cursor.x + px * inner, y: cursor.y + py * inner };
    const p3: Point = { x: basePoint.x + px * inner, y: basePoint.y + py * inner };
    const deg = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
    const mid: Point = {
      x: (basePoint.x + cursor.x) / 2 + px * (Math.max(Math.abs(outer), Math.abs(inner)) + 160),
      y: (basePoint.y + cursor.y) / 2 + py * (Math.max(Math.abs(outer), Math.abs(inner)) + 160),
    };
    return {
      polygons: [[p0, p1, p2, p3]],
      lines: [[basePoint, cursor]],
      arcs: [],
      labels: [{ point: mid, text: [String(Math.round(len)), "mm", deg.toFixed(1) + "°"].join(" ") }],
      snapped: true,
    };
  }

  if (opts.activeTool === "column") {
    const ty = opts.typeId ? model.type(opts.typeId) : undefined;
    const w = typeof ty?.values.sectionWidth === "number" ? ty.values.sectionWidth : 300;
    const d = typeof ty?.values.sectionDepth === "number" ? ty.values.sectionDepth : 300;
    const hw = w / 2;
    const hd = d / 2;
    const poly: Point[] = [
      { x: cursor.x - hw, y: cursor.y - hd },
      { x: cursor.x + hw, y: cursor.y - hd },
      { x: cursor.x + hw, y: cursor.y + hd },
      { x: cursor.x - hw, y: cursor.y + hd },
    ];
    return {
      polygons: [poly],
      lines: [
        [poly[0]!, poly[2]!],
        [poly[1]!, poly[3]!],
      ],
      arcs: [],
      labels: [{ point: { x: cursor.x, y: cursor.y + hd + 180 }, text: `${Math.round(w)}×${Math.round(d)}` }],
      snapped: true,
    };
  }

  if (
    opts.activeTool === "door" ||
    opts.activeTool === "window" ||
    opts.activeTool === "opening"
  ) {
    const walls = model
      .elementsOfCategory("wall")
      .filter((w) => w.location?.kind === "line");
    let best: {
      wall: (typeof walls)[number];
      dist: number;
      u: number;
      len: number;
      ux: number;
      uy: number;
      px: number;
      py: number;
    } | null = null;
    for (const w of walls) {
      if (w.location?.kind !== "line") continue;
      const dx = w.location.end.x - w.location.start.x;
      const dy = w.location.end.y - w.location.start.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-3) continue;
      const ux = dx / len;
      const uy = dy / len;
      const proj = (cursor.x - w.location.start.x) * ux + (cursor.y - w.location.start.y) * uy;
      const clamped = Math.max(0, Math.min(len, proj));
      const nearestX = w.location.start.x + ux * clamped;
      const nearestY = w.location.start.y + uy * clamped;
      const d = Math.hypot(cursor.x - nearestX, cursor.y - nearestY);
      if (!best || d < best.dist) {
        best = { wall: w, dist: d, u: clamped, len, ux, uy, px: -uy, py: ux };
      }
    }
    if (!best || best.dist > 1500 || best.wall.location?.kind !== "line") {
      return null;
    }

    const loc = best.wall.location;
    const thick = wallThickness(model, best.wall);
    const halfT = thick / 2;
    const wMm = Math.max(200, Math.min(opts.widthMm, best.len - 20));
    const u0 = Math.max(10, Math.min(best.len - wMm - 10, best.u - wMm / 2));
    const u1 = u0 + wMm;

    const pt = (u: number, v: number): Point => ({
      x: loc.start.x + best.ux * u + best.px * v,
      y: loc.start.y + best.uy * u + best.py * v,
    });

    const box: Point[] = [pt(u0, halfT), pt(u1, halfT), pt(u1, -halfT), pt(u0, -halfT)];
    const lines: [Point, Point][] = [
      [pt(u0, halfT), pt(u0, -halfT)],
      [pt(u1, halfT), pt(u1, -halfT)],
    ];
    const arcs: BimGhostArc[] = [];

    if (opts.activeTool === "window") {
      lines.push([pt(u0, 0), pt(u1, 0)]);
      lines.push([pt(u0, halfT * 0.35), pt(u1, halfT * 0.35)]);
      lines.push([pt(u0, -halfT * 0.35), pt(u1, -halfT * 0.35)]);
    } else if (opts.activeTool === "door") {
      const hingeU = opts.flipHand ? u1 : u0;
      const faceV = opts.flipFacing ? -halfT : halfT;
      const hinge = pt(hingeU, faceV);
      const leafEnd = pt(hingeU, faceV + (opts.flipFacing ? -wMm : wMm));
      lines.push([hinge, leafEnd]);
      const wallAngle = Math.atan2(best.uy, best.ux);
      const leafAngle = wallAngle + (opts.flipFacing ? -Math.PI / 2 : Math.PI / 2);
      const shutAngle = wallAngle + (opts.flipHand ? Math.PI : 0);
      const [startAngle, endAngle] = opts.flipFacing
        ? [leafAngle, shutAngle]
        : [shutAngle, leafAngle];
      arcs.push({ center: hinge, radius: wMm, startAngle, endAngle });
    }

    const leftRem = Math.max(0, Math.round(u0));
    const rightRem = Math.max(0, Math.round(best.len - u1));
    const labels: { point: Point; text: string }[] = [
      { point: pt(u0 / 2, halfT + 220), text: `${leftRem}` },
      { point: pt(u1 + (best.len - u1) / 2, halfT + 220), text: `${rightRem}` },
      { point: pt((u0 + u1) / 2, -halfT - 220), text: `${Math.round(wMm)}×${Math.round(opts.openingHeightMm)}` },
    ];
    return {
      polygons: [box],
      lines,
      arcs,
      labels,
      snapped: true,
    };
  }

  if (opts.activeTool === "floor" || opts.activeTool === "roof" || opts.activeTool === "ceiling") {
    const pts = [...opts.boundaryPoints, cursor];
    if (pts.length < 2) return null;
    let area2 = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      area2 += a.x * b.y - b.x * a.y;
      cx += a.x;
      cy += a.y;
    }
    const areaM2 = Math.abs(area2) / 2e6;
    const center = { x: cx / pts.length, y: cy / pts.length };
    const lines: [Point, Point][] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      lines.push([pts[i]!, pts[i + 1]!]);
    }
    return {
      polygons: pts.length >= 3 ? [pts] : [],
      lines,
      arcs: [],
      labels:
        pts.length >= 3
          ? [{ point: center, text: [areaM2.toFixed(1), "m²"].join(" ") }]
          : [],
      snapped: true,
    };
  }

  if (opts.activeTool === "stair" || opts.activeTool === "ramp" || opts.activeTool === "curtainWall" || opts.activeTool === "railing") {
    if (!basePoint) return null;
    const dx = cursor.x - basePoint.x;
    const dy = cursor.y - basePoint.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) return null;
    const ux = dx / len;
    const uy = dy / len;
    const px = -uy;
    const py = ux;
    const pt = (u: number, v: number): Point => ({
      x: basePoint.x + ux * u + px * v,
      y: basePoint.y + uy * u + py * v,
    });

    if (opts.activeTool === "railing") {
      const lines: [Point, Point][] = [[basePoint, cursor]];
      const postStep = 1200;
      const count = Math.max(1, Math.floor(len / postStep));
      for (let i = 0; i <= count; i++) {
        const u = Math.min(len, i * postStep);
        lines.push([pt(u, -60), pt(u, 60)]);
      }
      return {
        polygons: [],
        lines,
        arcs: [],
        labels: [{ point: pt(len / 2, 220), text: [String(Math.round(len)), "mm"].join(" ") }],
        snapped: true,
      };
    }

    if (opts.activeTool === "curtainWall") {
      const half = 60;
      const spacing = Math.max(300, opts.curtainSpacingMm);
      const bays = Math.max(1, Math.round(len / spacing));
      const lines: [Point, Point][] = [];
      for (let i = 1; i < bays; i++) {
        const u = (len * i) / bays;
        lines.push([pt(u, half), pt(u, -half)]);
      }
      return {
        polygons: [[pt(0, half), pt(len, half), pt(len, -half), pt(0, -half)]],
        lines,
        arcs: [],
        labels: [
          {
            point: pt(len / 2, half + 220),
            text: [String(Math.round(len)), "mm", "·", String(bays) + "×"].join(" "),
          },
        ],
        snapped: true,
      };
    }

    const halfW = (opts.activeTool === "stair" ? opts.stairWidthMm : 1200) / 2;
    const poly: Point[] = [pt(0, halfW), pt(len, halfW), pt(len, -halfW), pt(0, -halfW)];
    const lines: [Point, Point][] = [[basePoint, cursor]];
    if (opts.activeTool === "stair") {
      const tread = Math.max(200, opts.stairTreadMm);
      const risers = Math.max(1, Math.floor(len / tread));
      for (let i = 1; i <= risers; i++) {
        const u = i * tread;
        if (u < len) lines.push([pt(u, halfW), pt(u, -halfW)]);
      }
      const blondel = 2 * opts.stairRiserMm + tread;
      const okMark = blondel >= 590 && blondel <= 660 ? "✓" : "!";
      return {
        polygons: [poly],
        lines,
        arcs: [],
        labels: [
          {
            point: pt(len / 2, halfW + 240),
            text: [String(risers) + "R", "×", String(Math.round(tread)), "mm", okMark].join(" "),
          },
        ],
        snapped: true,
      };
    }

    // Ramp ghost
    const rise = 600;
    const ratio = len > 1 ? len / rise : 12;
    return {
      polygons: [poly],
      lines,
      arcs: [],
      labels: [{ point: pt(len / 2, halfW + 240), text: ["1:" + ratio.toFixed(1), String(Math.round(len)), "mm"].join(" · ") }],
      snapped: true,
    };
  }

  if (opts.activeTool === "component") {
    const fam = allFamiliesForModel(model).find((f) => f.id === opts.componentFamilyId);
    const w = fam?.widthMm ?? 600;
    const d = fam?.depthMm ?? 600;
    const rad = (opts.componentRotationDeg * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const rot = (x: number, y: number): Point => ({
      x: cursor.x + x * c - y * s,
      y: cursor.y + x * s + y * c,
    });
    const hw = w / 2;
    const hd = d / 2;
    const poly: Point[] = [rot(-hw, -hd), rot(hw, -hd), rot(hw, hd), rot(-hw, hd)];
    return {
      polygons: [poly],
      lines: [[cursor, rot(0, hd * 0.85)]],
      arcs: [],
      labels: [
        {
          point: { x: cursor.x, y: cursor.y + Math.max(hw, hd) + 200 },
          text: [String(Math.round(w)) + "×" + String(Math.round(d)), String(opts.componentRotationDeg) + "°"].join(" "),
        },
      ],
      snapped: true,
    };
  }

  return null;
}
