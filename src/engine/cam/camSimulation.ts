import type { Point } from "../geometry/vec";
import type { Drawing } from "../scene/drawing";
import type { PolyVertex } from "../scene/entity";
import type { BaseUnit } from "../units/units";
import type { CamOperation, CamOperationKind, CamSetupState, CamStock } from "../../state/camSetupStore";
import type { CamToolPreset } from "./toolLibrary";
import type { GcodePostId } from "./postProcessors";
import type { ProfileLookups } from "./profileCheck";
import { planProfileExport } from "./profileExport";
import { generatePocketToolpath } from "./pocketToolpath";
import { extractDrillHoles, writeDrillGcode } from "./drillToolpath";
import { writePocketGcode, writeProfileGcode } from "./gcodeExport";
import { applyHoldingTabs, rotateContourStart } from "./profileTabs";
import {
  buildVCarveDepthPasses,
  computeArcLeadInOut,
  computeChamferGeometry,
} from "./vcarveChamfer";

export type CamSimMoveKind = "rapid" | "plunge" | "cut" | "retract";

export interface CamSimPoint3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface CamSimSegment {
  readonly kind: CamSimMoveKind;
  readonly from: CamSimPoint3;
  readonly to: CamSimPoint3;
  readonly toolDiameter: number;
  readonly vBitAngleDeg?: number;
  readonly opId: string;
  readonly opName: string;
  readonly opKind: CamOperationKind;
  readonly passIndex: number;
  readonly passCount: number;
  readonly durationSec: number;
  readonly startSec: number;
  readonly endSec: number;
}

export interface CamSimTimeline {
  readonly segments: readonly CamSimSegment[];
  readonly totalSec: number;
  readonly rapidSec: number;
  readonly cutSec: number;
  readonly passCount: number;
  readonly bounds: { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number };
  readonly stock: CamStock;
}

export interface CamSimSnapshot {
  readonly elapsedSec: number;
  readonly progress: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly moveKind: CamSimMoveKind;
  readonly toolDiameter: number;
  readonly opName: string;
  readonly passIndex: number;
  readonly passCount: number;
  readonly completedIndex: number;
  readonly partialEnd: CamSimPoint3 | null;
}

const RAPID_FEED_MM_MIN = 3000;
const SAFE_Z_MM = 5;

export function stockRectOf(stock: CamStock): { minX: number; minY: number; maxX: number; maxY: number } {
  if (stock.origin === "center") {
    return {
      minX: -stock.width / 2,
      minY: -stock.height / 2,
      maxX: stock.width / 2,
      maxY: stock.height / 2,
    };
  }
  return {
    minX: 0,
    minY: 0,
    maxX: stock.width,
    maxY: stock.height,
  };
}

/** Flatten bulged polyline vertices into smooth linear XY samples for kerf swath rendering. */
export function flattenPolyVertices(vertices: readonly PolyVertex[], closed: boolean): Point[] {
  if (vertices.length === 0) return [];
  const out: Point[] = [{ x: vertices[0]!.x, y: vertices[0]!.y }];
  const spans = closed ? vertices.length : vertices.length - 1;
  for (let i = 0; i < spans; i++) {
    const a = vertices[i]!;
    const b = vertices[(i + 1) % vertices.length]!;
    if (Math.abs(a.bulge) <= 1e-6) {
      out.push({ x: b.x, y: b.y });
      continue;
    }
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const chord = Math.hypot(dx, dy);
    if (chord <= 1e-9) continue;
    const factor = (1 / a.bulge - a.bulge) / 2;
    const cx = (a.x + b.x) / 2 - (dy * factor) / 2;
    const cy = (a.y + b.y) / 2 + (dx * factor) / 2;
    const r = Math.hypot(a.x - cx, a.y - cy);
    const startA = Math.atan2(a.y - cy, a.x - cx);
    const sweep = 4 * Math.atan(a.bulge);
    const steps = Math.max(4, Math.min(32, Math.ceil((Math.abs(sweep) * 16) / Math.PI)));
    for (let s = 1; s <= steps; s++) {
      const ang = startA + (sweep * s) / steps;
      out.push({ x: cx + r * Math.cos(ang), y: cy + r * Math.sin(ang) });
    }
  }
  return out;
}

function lookupsFor(drawing: Drawing | null | undefined): ProfileLookups {
  return {
    block: (id) => drawing?.block(id),
    arrayItems: () => [],
  };
}

function effectiveOps(setup: CamSetupState): readonly CamOperation[] {
  const enabled = setup.operations.filter((o) => o.enabled);
  if (enabled.length > 0) return enabled;
  return [
    {
      id: "default-profile",
      kind: "profile",
      name: "Profile",
      enabled: true,
      toolId: setup.activeToolId,
      cutDepth: Math.min(setup.stock.thickness, 6),
      stepoverPct: 45,
      tabsCount: 0,
    },
  ];
}

function resolveTool(tools: readonly CamToolPreset[], toolId: string): CamToolPreset {
  return (
    tools.find((tl) => tl.id === toolId) ??
    tools[0] ?? {
      id: "em-3mm",
      name: "3mm",
      diameter: 3,
      stepoverPct: 45,
      stepDown: 1.5,
      feedRate: 700,
      plungeFeed: 240,
      spindleRpm: 16000,
      post: "grbl",
    }
  );
}

function filterBoundEntities(
  all: readonly import("../scene/entity").Entity[],
  op: CamOperation,
) {
  const b = op.binding;
  if (!b || b.kind === "all") return all;
  if (b.kind === "layer") return all.filter((e) => e.layerId === b.layerId);
  const idSet = new Set(b.entityIds);
  return all.filter((e) => idSet.has(e.id));
}

function orientPoints(pts: Point[], op: CamOperation): Point[] {
  if (op.direction === "conventional" && pts.length >= 2) {
    return [...pts].reverse();
  }
  return pts;
}

/** Build a deterministic multi-pass 2.5D CAM simulation timeline from the operation stack. */
export function buildCamSimulation(
  drawing: Drawing | null | undefined,
  setup: CamSetupState,
  tools: readonly CamToolPreset[],
): CamSimTimeline {
  const entities = drawing ? [...drawing.modelSpace().all()] : [];
  const lookups = lookupsFor(drawing);
  const ops = effectiveOps(setup);
  const sRect = stockRectOf(setup.stock);

  let minX = sRect.minX;
  let minY = sRect.minY;
  let maxX = sRect.maxX;
  let maxY = sRect.maxY;
  const expand = (p: CamSimPoint3) => {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  };

  const segments: CamSimSegment[] = [];
  let t = 0;
  let rapidSec = 0;
  let cutSec = 0;
  let maxPasses = 1;
  let cur: CamSimPoint3 = { x: sRect.minX, y: sRect.minY, z: SAFE_Z_MM };

  const pushMove = (
    kind: CamSimMoveKind,
    to: CamSimPoint3,
    tool: CamToolPreset,
    op: CamOperation,
    passIndex: number,
    passCount: number,
    vBitAngleDeg?: number,
  ) => {
    const dist3 = Math.hypot(to.x - cur.x, to.y - cur.y, to.z - cur.z);
    if (dist3 <= 1e-6) return;
    const rate =
      kind === "rapid"
        ? RAPID_FEED_MM_MIN
        : kind === "plunge"
          ? Math.max(30, tool.plungeFeed)
          : kind === "retract"
            ? RAPID_FEED_MM_MIN
            : Math.max(30, tool.feedRate);
    const durationSec = (dist3 / rate) * 60;
    const startSec = t;
    t += durationSec;
    if (kind === "rapid" || kind === "retract") rapidSec += durationSec;
    else cutSec += durationSec;
    expand(cur);
    expand(to);
    segments.push({
      kind,
      from: cur,
      to,
      toolDiameter: tool.diameter,
      ...(vBitAngleDeg !== undefined ? { vBitAngleDeg } : {}),
      opId: op.id,
      opName: op.name,
      opKind: op.kind,
      passIndex,
      passCount,
      durationSec,
      startSec,
      endSec: t,
    });
    cur = to;
  };

  for (const op of ops) {
    const tool = resolveTool(tools, op.toolId);
    const opEntities = filterBoundEntities(entities, op);
    const depth = Math.max(0.1, op.cutDepth);
    const stepDown = Math.max(0.1, Math.min(depth, tool.stepDown));
    const passCount = Math.max(1, Math.ceil(depth / stepDown - 1e-9));
    if (passCount > maxPasses) maxPasses = passCount;

    if (op.kind === "drill") {
      const holes = extractDrillHoles(opEntities, tool.diameter);
      for (const h of holes) {
        pushMove("rapid", { x: h.x, y: h.y, z: SAFE_Z_MM }, tool, op, 1, passCount);
        for (let p = 1; p <= passCount; p++) {
          const zCut = -Math.min(depth, p * stepDown);
          pushMove("plunge", { x: h.x, y: h.y, z: zCut }, tool, op, p, passCount);
          pushMove("retract", { x: h.x, y: h.y, z: SAFE_Z_MM }, tool, op, p, passCount);
        }
      }
      continue;
    }

    const allowance = op.stockToLeave && op.stockToLeave > 0 ? op.stockToLeave : 0;
    const isChamfer = op.kind === "chamfer";
    const isVCarve = op.kind === "vcarve";
    const chamferGeom = isChamfer
      ? computeChamferGeometry(op.chamferWidthMm ?? 1.5, op.vBitAngleDeg ?? 90)
      : null;
    const kerfSign = op.cutSide === "inside" ? -1 : op.cutSide === "on" ? 0 : 1;
    const kerfOffset = isChamfer
      ? kerfSign * (chamferGeom?.radialOffsetMm ?? 0)
      : op.kind === "profile"
        ? kerfSign * (tool.diameter * 0.5)
        : 0;
    const plan = planProfileExport(opEntities, lookups, undefined, kerfOffset + kerfSign * allowance);
    const rawPaths =
      op.kind === "pocket"
        ? generatePocketToolpath(plan, {
            toolDiameter: tool.diameter,
            stepover: Math.max(0.1, Math.min(0.95, op.stepoverPct / 100)),
          }).pathPlan.paths
        : [
            ...plan.paths.filter((p) => p.role === "hole"),
            ...plan.paths.filter((p) => p.role === "part"),
            ...plan.paths.filter((p) => p.role === "open"),
          ];
    const rotated =
      op.startFraction !== undefined
        ? rawPaths.map((rp) => rotateContourStart(rp, op.startFraction!))
        : rawPaths;
    const paths =
      op.kind === "profile" && (op.tabsCount > 0 || (op.customTabFractions && op.customTabFractions.length > 0))
        ? applyHoldingTabs(rotated, {
            count: op.tabsCount,
            width: Math.max(2, tool.diameter * 2),
            customFractions: op.customTabFractions,
          }).paths
        : rotated;

    if (isVCarve) {
      const vAng = op.vBitAngleDeg ?? 90;
      for (const path of paths) {
        const pts = orientPoints(flattenPolyVertices(path.vertices, path.closed), op);
        if (pts.length < 2) continue;
        const vPasses = buildVCarveDepthPasses(pts, depth, vAng, stepDown);
        if (vPasses.length > maxPasses) maxPasses = vPasses.length;
        vPasses.forEach((vp, vIdx) => {
          const lead =
            op.leadInMode === "arc" || op.leadInMode === "tangent"
              ? computeArcLeadInOut(
                  vp.points,
                  op.leadRadiusMm ?? Math.max(2, tool.diameter),
                  1,
                  op.leadInMode === "tangent" ? 2 : 6,
                )
              : null;
          const entryPt = lead && lead.leadIn.length > 0 ? lead.leadIn[0]! : vp.points[0]!;
          pushMove("rapid", { x: entryPt.x, y: entryPt.y, z: SAFE_Z_MM }, tool, op, vIdx + 1, vPasses.length);
          pushMove("plunge", { x: entryPt.x, y: entryPt.y, z: vp.z }, tool, op, vIdx + 1, vPasses.length, vAng);
          if (lead) {
            for (const lp of lead.leadIn.slice(1)) {
              pushMove("cut", { x: lp.x, y: lp.y, z: vp.z }, tool, op, vIdx + 1, vPasses.length, vAng);
            }
          }
          for (const pt of vp.points) {
            pushMove("cut", { x: pt.x, y: pt.y, z: vp.z }, tool, op, vIdx + 1, vPasses.length, vAng);
          }
          if (lead) {
            for (const lp of lead.leadOut) {
              pushMove("cut", { x: lp.x, y: lp.y, z: vp.z }, tool, op, vIdx + 1, vPasses.length, vAng);
            }
          }
          pushMove("retract", { x: cur.x, y: cur.y, z: SAFE_Z_MM }, tool, op, vIdx + 1, vPasses.length);
        });
      }
      continue;
    }

    const opVAng = isChamfer ? op.vBitAngleDeg ?? 90 : undefined;
    const opDepth = isChamfer && chamferGeom ? chamferGeom.depthMm : depth;
    const opStepDown = Math.max(0.1, Math.min(opDepth, tool.stepDown));
    const opPassCount = Math.max(1, Math.ceil(opDepth / opStepDown - 1e-9));
    if (opPassCount > maxPasses) maxPasses = opPassCount;

    for (let p = 1; p <= opPassCount; p++) {
      const zCut = -Math.min(opDepth, p * opStepDown);
      const zPrev = p === 1 ? 0 : -Math.min(opDepth, (p - 1) * opStepDown);
      for (const path of paths) {
        const pts = orientPoints(flattenPolyVertices(path.vertices, path.closed), op);
        if (pts.length < 2) continue;
        const lead =
          op.leadInMode === "arc" || op.leadInMode === "tangent"
            ? computeArcLeadInOut(
                pts,
                op.leadRadiusMm ?? Math.max(2, tool.diameter),
                1,
                op.leadInMode === "tangent" ? 2 : 6,
              )
            : null;
        const start = pts[0]!;
        const entry = lead && lead.leadIn.length > 0 ? lead.leadIn[0]! : start;
        pushMove("rapid", { x: entry.x, y: entry.y, z: SAFE_Z_MM }, tool, op, p, opPassCount);
        if (op.plungeMode === "ramp" && pts.length >= 2) {
          pushMove("plunge", { x: entry.x, y: entry.y, z: zPrev }, tool, op, p, opPassCount, opVAng);
          const rampPt = pts[1]!;
          pushMove("plunge", { x: rampPt.x, y: rampPt.y, z: zCut }, tool, op, p, opPassCount, opVAng);
          pushMove("cut", { x: entry.x, y: entry.y, z: zCut }, tool, op, p, opPassCount, opVAng);
        } else if (op.plungeMode === "helical") {
          const hr = Math.max(0.4, tool.diameter * 0.4);
          const steps = 8;
          pushMove("plunge", { x: entry.x + hr, y: entry.y, z: zPrev }, tool, op, p, opPassCount, opVAng);
          for (let s = 1; s <= steps; s++) {
            const ang = (s / steps) * Math.PI * 2;
            const zs = zPrev + ((zCut - zPrev) * s) / steps;
            pushMove(
              "plunge",
              { x: entry.x + Math.cos(ang) * hr, y: entry.y + Math.sin(ang) * hr, z: zs },
              tool,
              op,
              p,
              opPassCount,
              opVAng,
            );
          }
          pushMove("cut", { x: entry.x, y: entry.y, z: zCut }, tool, op, p, opPassCount, opVAng);
        } else {
          pushMove("plunge", { x: entry.x, y: entry.y, z: zCut }, tool, op, p, opPassCount, opVAng);
        }
        if (lead) {
          for (const lp of lead.leadIn.slice(1)) {
            pushMove("cut", { x: lp.x, y: lp.y, z: zCut }, tool, op, p, opPassCount, opVAng);
          }
          pushMove("cut", { x: start.x, y: start.y, z: zCut }, tool, op, p, opPassCount, opVAng);
        }
        for (let i = 1; i < pts.length; i++) {
          const pt = pts[i]!;
          pushMove("cut", { x: pt.x, y: pt.y, z: zCut }, tool, op, p, opPassCount, opVAng);
        }
        if (lead) {
          for (const lp of lead.leadOut) {
            pushMove("cut", { x: lp.x, y: lp.y, z: zCut }, tool, op, p, opPassCount, opVAng);
          }
        }
        pushMove("retract", { x: cur.x, y: cur.y, z: SAFE_Z_MM }, tool, op, p, opPassCount);
      }
    }

    // Spring / finish pass at 0 allowance when stockToLeave > 0
    if (allowance > 0 && op.kind === "profile") {
      const finishPlan = planProfileExport(opEntities, lookups, undefined, kerfOffset);
      for (const path of finishPlan.paths) {
        const pts = orientPoints(flattenPolyVertices(path.vertices, path.closed), op);
        if (pts.length < 2) continue;
        const start = pts[0]!;
        pushMove("rapid", { x: start.x, y: start.y, z: SAFE_Z_MM }, tool, op, passCount, passCount);
        pushMove("plunge", { x: start.x, y: start.y, z: -depth }, tool, op, passCount, passCount);
        for (let i = 1; i < pts.length; i++) {
          pushMove("cut", { x: pts[i]!.x, y: pts[i]!.y, z: -depth }, tool, op, passCount, passCount);
        }
        pushMove("retract", { x: cur.x, y: cur.y, z: SAFE_Z_MM }, tool, op, passCount, passCount);
      }
    }
  }

  return {
    segments,
    totalSec: t,
    rapidSec,
    cutSec,
    passCount: maxPasses,
    bounds: { minX, minY, maxX, maxY },
    stock: { ...setup.stock },
  };
}

/** Sample the cutter position, active move, and completed kerf index at `progress` in `[0, 1]`. */
export function sampleCamSimulation(timeline: CamSimTimeline, progress: number): CamSimSnapshot {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  if (timeline.segments.length === 0 || timeline.totalSec <= 0) {
    return {
      elapsedSec: 0,
      progress: clamped,
      x: 0,
      y: 0,
      z: SAFE_Z_MM,
      moveKind: "rapid",
      toolDiameter: 3,
      opName: "",
      passIndex: 1,
      passCount: 1,
      completedIndex: -1,
      partialEnd: null,
    };
  }

  const elapsedSec = clamped * timeline.totalSec;
  if (clamped >= 1) {
    const last = timeline.segments[timeline.segments.length - 1]!;
    return {
      elapsedSec: timeline.totalSec,
      progress: 1,
      x: last.to.x,
      y: last.to.y,
      z: last.to.z,
      moveKind: last.kind,
      toolDiameter: last.toolDiameter,
      opName: last.opName,
      passIndex: last.passIndex,
      passCount: last.passCount,
      completedIndex: timeline.segments.length - 1,
      partialEnd: null,
    };
  }

  for (let i = 0; i < timeline.segments.length; i++) {
    const seg = timeline.segments[i]!;
    if (elapsedSec <= seg.endSec || i === timeline.segments.length - 1) {
      const span = Math.max(1e-9, seg.endSec - seg.startSec);
      const localT = Math.max(0, Math.min(1, (elapsedSec - seg.startSec) / span));
      const x = seg.from.x + (seg.to.x - seg.from.x) * localT;
      const y = seg.from.y + (seg.to.y - seg.from.y) * localT;
      const z = seg.from.z + (seg.to.z - seg.from.z) * localT;
      return {
        elapsedSec,
        progress: clamped,
        x,
        y,
        z,
        moveKind: seg.kind,
        toolDiameter: seg.toolDiameter,
        opName: seg.opName,
        passIndex: seg.passIndex,
        passCount: seg.passCount,
        completedIndex: i - 1,
        partialEnd: { x, y, z },
      };
    }
  }

  const first = timeline.segments[0]!;
  return {
    elapsedSec: 0,
    progress: 0,
    x: first.from.x,
    y: first.from.y,
    z: first.from.z,
    moveKind: first.kind,
    toolDiameter: first.toolDiameter,
    opName: first.opName,
    passIndex: first.passIndex,
    passCount: first.passCount,
    completedIndex: -1,
    partialEnd: null,
  };
}

/** Combine G-code for the entire enabled CAM operation stack in order. */
export function exportStackGcode(
  drawing: Drawing | null | undefined,
  setup: CamSetupState,
  tools: readonly CamToolPreset[],
  post: GcodePostId,
  unit: BaseUnit,
): { gcode: string; opCount: number; lineCount: number } {
  const entities = drawing ? [...drawing.modelSpace().all()] : [];
  const lookups = lookupsFor(drawing);
  const ops = effectiveOps(setup);
  const chunks: string[] = [];

  ops.forEach((op, idx) => {
    const tool = resolveTool(tools, op.toolId);
    const opEntities = filterBoundEntities(entities, op);
    chunks.push(["(=== Op", String(idx + 1) + ":", op.name, "|", tool.name, "===)"].join(" "));
    if (op.kind === "drill") {
      const holes = extractDrillHoles(opEntities, tool.diameter);
      const res = writeDrillGcode(holes, {
        unit,
        post,
        cutDepth: op.cutDepth,
        peckDepth: tool.stepDown,
        feedRate: tool.plungeFeed,
        spindleRpm: tool.spindleRpm,
      });
      chunks.push(res.gcode);
      return;
    }
    const isChamfer = op.kind === "chamfer";
    const chamferGeom = isChamfer
      ? computeChamferGeometry(op.chamferWidthMm ?? 1.5, op.vBitAngleDeg ?? 90)
      : null;
    const kerfSign = op.cutSide === "inside" ? -1 : op.cutSide === "on" ? 0 : 1;
    const kerfOffset = isChamfer
      ? kerfSign * (chamferGeom?.radialOffsetMm ?? 0)
      : op.kind === "profile"
        ? kerfSign * (tool.diameter * 0.5)
        : 0;
    const plan = planProfileExport(opEntities, lookups, undefined, kerfOffset);
    if (op.kind === "pocket") {
      const pocket = generatePocketToolpath(plan, {
        toolDiameter: tool.diameter,
        stepover: Math.max(0.1, Math.min(0.95, op.stepoverPct / 100)),
      });
      const res = writePocketGcode(pocket, {
        unit,
        post,
        cutDepth: op.cutDepth,
        stepDown: tool.stepDown,
        feedRate: tool.feedRate,
        plungeFeed: tool.plungeFeed,
        spindleRpm: tool.spindleRpm,
      });
      chunks.push(res.gcode);
      return;
    }
    const res = writeProfileGcode(plan, {
      unit,
      post,
      cutDepth: isChamfer && chamferGeom ? chamferGeom.depthMm : op.cutDepth,
      stepDown: tool.stepDown,
      feedRate: tool.feedRate,
      plungeFeed: tool.plungeFeed,
      spindleRpm: tool.spindleRpm,
      tabCount: op.kind === "profile" ? op.tabsCount : 0,
      tabWidth: op.kind === "profile" && op.tabsCount > 0 ? Math.max(2, tool.diameter * 2) : 0,
    });
    chunks.push(res.gcode);
  });

  const gcode = chunks.join("\n\n");
  return {
    gcode,
    opCount: ops.length,
    lineCount: gcode ? gcode.split(/\r?\n/).length : 0,
  };
}
