import { dist, type Point } from "../geometry/vec";
import type { Entity } from "../scene/entity";
import type { BaseUnit } from "../units/units";
import { fmtGcodeNum, scaleToGcodeUnits, type GcodeWriteResult } from "./gcodeExport";
import { formatPostHeader, getPostProcessor, type GcodePostId } from "./postProcessors";

export interface DrillHole {
  readonly x: number;
  readonly y: number;
  readonly diameter: number;
  readonly sourceType: "circle" | "point";
}

export interface DrillGcodeOptions {
  readonly unit: BaseUnit;
  readonly post?: GcodePostId;
  /** Positive hole depth below Z=0. */
  readonly cutDepth: number;
  /** Positive peck step (`0` disables pecking and uses single plunge / G81). */
  readonly peckDepth?: number;
  /** Rapid clearance plane above stock (default 5mm / 0.25in). */
  readonly safeZ?: number;
  /** Canned cycle R retract plane above Z=0 (default 2mm / 0.1in). */
  readonly retractZ?: number;
  /** Plunge / drill feed rate in drawing units/min. */
  readonly feedRate: number;
  readonly spindleRpm?: number;
}

/**
 * Extract drill target centers from circles and point entities, deduplicate
 * coincident coordinates, and order deterministically by nearest neighbor from `(0, 0)`.
 */
export function extractDrillHoles(
  entities: readonly Entity[],
  pointDiameter = 0,
): DrillHole[] {
  const raw: DrillHole[] = [];
  for (const e of entities) {
    if (e.type === "circle" && e.radius > 1e-6) {
      raw.push({ x: e.center.x, y: e.center.y, diameter: e.radius * 2, sourceType: "circle" });
    } else if (e.type === "point") {
      raw.push({ x: e.at.x, y: e.at.y, diameter: Math.max(0, pointDiameter), sourceType: "point" });
    }
  }

  // Deduplicate coincident drill centers cleanly.
  const deduped: DrillHole[] = [];
  for (const h of raw) {
    const dup = deduped.some((existing) => dist(existing, h) <= 1e-5);
    if (!dup) deduped.push(h);
  }

  // Nearest-neighbor ordering from origin with deterministic coordinate tie-break.
  const remaining = [...deduped].sort((a, b) => a.x - b.x || a.y - b.y);
  const ordered: DrillHole[] = [];
  let cur: Point = { x: 0, y: 0 };
  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestD = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const candidate = remaining[i]!;
      const d = dist(cur, candidate);
      if (d < bestD - 1e-9) {
        bestD = d;
        bestIdx = i;
      }
    }
    const chosen = remaining.splice(bestIdx, 1)[0]!;
    ordered.push(chosen);
    cur = chosen;
  }
  return ordered;
}

/**
 * Deterministic 2.5D CNC drilling & peck-drilling G-code generator (`G81`/`G83`
 * canned cycles when supported by the active post, or expanded `G0`/`G1` peck plunges
 * on GRBL / Laser controllers).
 */
export function writeDrillGcode(
  holes: readonly DrillHole[],
  opts: DrillGcodeOptions,
): GcodeWriteResult {
  const post = getPostProcessor(opts.post);
  const { code, scale: unitScale, unitAssumed } = scaleToGcodeUnits(opts.unit);
  const safeZ = opts.safeZ ?? (code === "G20" ? 0.25 : 5);
  const retractZ = opts.retractZ ?? (code === "G20" ? 0.1 : 2);
  const cutDepth = Math.max(0.01, Math.abs(opts.cutDepth));
  const peckDepth = Math.max(0, Math.abs(opts.peckDepth ?? 0));
  const feedRate = Math.max(1, opts.feedRate);
  const spindleRpm = opts.spindleRpm ?? 10000;
  const zTarget = -cutDepth;
  const peckCount = peckDepth > 0 ? Math.max(1, Math.ceil(cutDepth / peckDepth - 1e-9)) : 1;

  const lines: string[] = formatPostHeader(
    post,
    code,
    "(Amalgative Draft CAM Drill G-code)",
    spindleRpm,
    `G0 Z${fmtGcodeNum(safeZ)}`,
  );

  const gcodeLine = (...parts: string[]): string => parts.join(" ");

  if (holes.length > 0 && post.supportsCannedCycles) {
    lines.push("G98");
    const first = holes[0]!;
    const fx = fmtGcodeNum(first.x * unitScale);
    const fy = fmtGcodeNum(first.y * unitScale);
    if (peckDepth > 0) {
      lines.push(
        gcodeLine(
          "G83",
          `X${fx}`,
          `Y${fy}`,
          `Z${fmtGcodeNum(zTarget)}`,
          `R${fmtGcodeNum(retractZ)}`,
          `Q${fmtGcodeNum(peckDepth)}`,
          `F${fmtGcodeNum(feedRate)}`,
        ),
      );
    } else {
      lines.push(
        gcodeLine(
          "G81",
          `X${fx}`,
          `Y${fy}`,
          `Z${fmtGcodeNum(zTarget)}`,
          `R${fmtGcodeNum(retractZ)}`,
          `F${fmtGcodeNum(feedRate)}`,
        ),
      );
    }
    for (let i = 1; i < holes.length; i++) {
      const h = holes[i]!;
      lines.push(gcodeLine(`X${fmtGcodeNum(h.x * unitScale)}`, `Y${fmtGcodeNum(h.y * unitScale)}`));
    }
    lines.push("G80");
    lines.push(`G0 Z${fmtGcodeNum(safeZ)}`);
  } else {
    for (const h of holes) {
      const hx = fmtGcodeNum(h.x * unitScale);
      const hy = fmtGcodeNum(h.y * unitScale);
      lines.push(gcodeLine("G0", `X${hx}`, `Y${hy}`));
      lines.push(gcodeLine("G0", `Z${fmtGcodeNum(retractZ)}`));
      if (peckDepth > 0) {
        for (let p = 1; p <= peckCount; p++) {
          const zStep = -Math.min(cutDepth, p * peckDepth);
          lines.push(gcodeLine("G1", `Z${fmtGcodeNum(zStep)}`, `F${fmtGcodeNum(feedRate)}`));
          if (p < peckCount) lines.push(gcodeLine("G0", `Z${fmtGcodeNum(retractZ)}`));
        }
      } else {
        lines.push(gcodeLine("G1", `Z${fmtGcodeNum(zTarget)}`, `F${fmtGcodeNum(feedRate)}`));
      }
      lines.push(gcodeLine("G0", `Z${fmtGcodeNum(safeZ)}`));
    }
  }

  if (spindleRpm > 0) lines.push(post.spindleOffCode);
  lines.push(post.programEndCode);
  if (post.wrapPercent) lines.push("%");

  return {
    gcode: lines.join("\n") + "\n",
    lineCount: lines.length,
    passCount: peckCount,
    tabCount: 0,
    unitAssumed,
  };
}
