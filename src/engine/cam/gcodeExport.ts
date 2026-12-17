import type { Point } from "../geometry/vec";
import { dist } from "../geometry/vec";
import type { PolyVertex } from "../scene/entity";
import type { BaseUnit } from "../units/units";
import type { CutPath, ProfileExportPlan } from "./profileExport";
import type { PocketToolpathResult } from "./pocketToolpath";
import { applyHoldingTabs, computeLeadIn } from "./profileTabs";
import { formatPostHeader, getPostProcessor, type GcodePostId } from "./postProcessors";

export interface GcodeOptions {
  readonly unit: BaseUnit;
  /** Optional post-processor preset (`grbl` default). */
  readonly post?: GcodePostId;
  /** Total cut depth below Z=0 (positive depth, written as negative Z). */
  readonly cutDepth: number;
  /** Depth per pass (positive). */
  readonly stepDown: number;
  /** Safe clearance height above stock (positive). */
  readonly safeZ?: number;
  /** Cut feed rate (drawing units/min). */
  readonly feedRate: number;
  /** Plunge feed rate (drawing units/min). */
  readonly plungeFeed?: number;
  /** Spindle speed RPM (0 omits M3/M5 spindle codes for laser/drag-knife). */
  readonly spindleRpm?: number;
  /** Optional holding tab count on outer contours (0 disables tabs). */
  readonly tabCount?: number;
  /** Optional holding tab bridge width in drawing units. */
  readonly tabWidth?: number;
  /** Optional entry lead-in length (0 disables lead-ins). */
  readonly leadInLength?: number;
}

export interface GcodeWriteResult {
  readonly gcode: string;
  readonly lineCount: number;
  readonly passCount: number;
  readonly tabCount: number;
  readonly unitAssumed: boolean;
}

export const fmtGcodeNum = (n: number): string =>
  Math.abs(n) < 1e-9 ? "0" : Number(n.toFixed(4)).toString();
const fmt = fmtGcodeNum;

export function scaleToGcodeUnits(unit: BaseUnit): { code: "G20" | "G21"; scale: number; unitAssumed: boolean } {
  switch (unit) {
    case "inches":
      return { code: "G20", scale: 1, unitAssumed: false };
    case "feet":
      return { code: "G20", scale: 12, unitAssumed: false };
    case "millimeters":
      return { code: "G21", scale: 1, unitAssumed: false };
    case "centimeters":
      return { code: "G21", scale: 10, unitAssumed: false };
    case "meters":
      return { code: "G21", scale: 1000, unitAssumed: false };
    case "unitless":
    default:
      return { code: "G21", scale: 1, unitAssumed: true };
  }
}

function arcOffsets(a: Point, b: Point, bulge: number, k: number): { i: number; j: number; cw: boolean } | null {
  if (Math.abs(bulge) <= 1e-9) return null;
  const dx = (b.x - a.x) * k;
  const dy = (b.y - a.y) * k;
  const chord = Math.hypot(dx, dy);
  if (chord <= 1e-9) return null;
  const factor = (1 / bulge - bulge) / 2;
  const cx = dx / 2 - dy * factor;
  const cy = dy / 2 + dx * factor;
  return { i: cx, j: cy, cw: bulge < 0 };
}

/**
 * Emit multi-pass 2.5D G-code for an already-ordered path sequence.
 * Shared cleanly between profile cut-out (`writeProfileGcode`) and concentric
 * pocket clearing (`writePocketGcode`).
 */
function emitPathsGcode(
  paths: readonly CutPath[],
  opts: GcodeOptions,
  tabCount: number,
  allowLeadIn: boolean,
  headerComment: string,
): GcodeWriteResult {
  const post = getPostProcessor(opts.post);
  const { code, scale: unitScale, unitAssumed } = scaleToGcodeUnits(opts.unit);
  const safeZ = opts.safeZ ?? (code === "G20" ? 0.25 : 5);
  const cutDepth = Math.max(0.01, Math.abs(opts.cutDepth));
  const stepDown = Math.max(0.01, Math.min(cutDepth, Math.abs(opts.stepDown)));
  const passCount = Math.max(1, Math.ceil(cutDepth / stepDown - 1e-9));
  const feedRate = Math.max(1, opts.feedRate);
  const plungeFeed = Math.max(1, opts.plungeFeed ?? Math.round(feedRate * 0.4));
  const spindleRpm = opts.spindleRpm ?? 12000;

  const lines: string[] = formatPostHeader(
    post,
    code,
    headerComment,
    spindleRpm,
    `G0 Z${fmt(safeZ)}`,
  );

  const gcodeLine = (...parts: string[]): string => parts.join(" ");

  for (let pass = 1; pass <= passCount; pass++) {
    const passDepth = Math.min(cutDepth, pass * stepDown);
    const zCut = -passDepth;
    lines.push(`(Pass ${pass}/${passCount} Z=${fmt(zCut)})`);

    for (const path of paths) {
      if (path.vertices.length < 2) continue;
      const vs: readonly PolyVertex[] = path.vertices;
      const lead =
        allowLeadIn && (opts.leadInLength ?? 0) > 0
          ? computeLeadIn(path, { length: opts.leadInLength! })
          : null;

      const startX = (lead ? lead.entry.x : vs[0]!.x) * unitScale;
      const startY = (lead ? lead.entry.y : vs[0]!.y) * unitScale;
      lines.push(gcodeLine("G0", `X${fmt(startX)}`, `Y${fmt(startY)}`));
      lines.push(gcodeLine("G1", `Z${fmt(zCut)}`, `F${fmt(plungeFeed)}`));
      if (lead) {
        lines.push(gcodeLine("G1", `X${fmt(vs[0]!.x * unitScale)}`, `Y${fmt(vs[0]!.y * unitScale)}`, `F${fmt(feedRate)}`));
      } else {
        lines.push(`F${fmt(feedRate)}`);
      }

      const segCount = path.closed ? vs.length : vs.length - 1;
      for (let i = 0; i < segCount; i++) {
        const a = vs[i]!;
        const b = vs[(i + 1) % vs.length]!;
        if (dist(a, b) <= 1e-9) continue;
        const arc = arcOffsets(a, b, a.bulge, unitScale);
        const bx = fmt(b.x * unitScale);
        const by = fmt(b.y * unitScale);
        if (arc) {
          lines.push(gcodeLine(arc.cw ? "G2" : "G3", `X${bx}`, `Y${by}`, `I${fmt(arc.i)}`, `J${fmt(arc.j)}`));
        } else {
          lines.push(gcodeLine("G1", `X${bx}`, `Y${by}`));
        }
      }
      lines.push(gcodeLine("G0", `Z${fmt(safeZ)}`));
    }
  }

  if (spindleRpm > 0) lines.push(post.spindleOffCode);
  lines.push(post.programEndCode);
  if (post.wrapPercent) lines.push("%");
  const gcode = lines.join("\n") + "\n";
  return {
    gcode,
    lineCount: lines.length,
    passCount,
    tabCount,
    unitAssumed,
  };
}

/**
 * Deterministic 2.5D CNC / laser G-code generator for verified CAM profile plans.
 * Emits G20/G21, G90 absolute moves, exact G2/G3 circular arcs from poly bulges,
 * multi-pass Z step-downs, holding tabs, and optional perpendicular entry lead-ins.
 */
export function writeProfileGcode(
  plan: ProfileExportPlan,
  opts: GcodeOptions,
): GcodeWriteResult {
  // Order holes before outer parts so holes stay supported while stock is whole.
  const ordered = [
    ...plan.paths.filter((p) => p.role === "hole"),
    ...plan.paths.filter((p) => p.role === "part"),
    ...plan.paths.filter((p) => p.role === "open"),
  ];

  const tabbed =
    (opts.tabCount ?? 0) > 0 && (opts.tabWidth ?? 0) > 0
      ? applyHoldingTabs(ordered, {
          count: opts.tabCount!,
          width: opts.tabWidth!,
          outerOnly: true,
        })
      : { paths: ordered, tabCount: 0, tabs: [] };

  return emitPathsGcode(
    tabbed.paths,
    opts,
    tabbed.tabCount,
    true,
    "(Amalgative Draft CAM G-code)",
  );
}

/**
 * Deterministic 2.5D CNC G-code generator for concentric pocket-clearing toolpaths.
 * Preserves the computed `inside-out` / `outside-in` ring ordering without tabs.
 */
export function writePocketGcode(
  pocket: PocketToolpathResult,
  opts: GcodeOptions,
): GcodeWriteResult {
  return emitPathsGcode(
    pocket.pathPlan.paths,
    opts,
    0,
    false,
    "(Amalgative Draft CAM Pocket Clearing G-code)",
  );
}
