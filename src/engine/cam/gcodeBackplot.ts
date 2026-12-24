/**
 * Pure G-code backplot parser and stock verification engine (zero React imports).
 *
 * Parses modal `G0`/`G1`/`G2`/`G3` linear, arc, and helical moves with `X`/`Y`/`Z`/`I`/`J`/`R`/`F`
 * words, checks every segment against stock dimensions for out-of-bounds cuts, spoilboard
 * through-cuts, and rapid gouges below Z=0, and estimates total cycle time.
 */

export interface BackplotSegment {
  readonly line: number;
  readonly mode: "rapid" | "cut";
  readonly arc?: "cw" | "ccw";
  readonly x0: number;
  readonly y0: number;
  readonly z0: number;
  readonly x1: number;
  readonly y1: number;
  readonly z1: number;
  readonly feed: number;
  readonly lengthMm: number;
}

export interface BackplotIssue {
  readonly line: number;
  readonly kind: "out_of_bounds" | "spoilboard_through_cut" | "rapid_gouge";
  readonly detail: string;
}

export interface GcodeBackplotReport {
  readonly passed: boolean;
  readonly segmentCount: number;
  readonly arcCount: number;
  readonly rapidLengthMm: number;
  readonly cutLengthMm: number;
  readonly estimatedSec: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly issues: readonly BackplotIssue[];
  readonly segments: readonly BackplotSegment[];
}

const WORD_RE = /([A-Za-z])([+-]?(?:\d+\.?\d*|\.\d+))/g;
const DEFAULT_CUT_FEED = 1000;
const DEFAULT_RAPID_FEED = 3000;

function discretizeArc(
  line: number,
  arc: "cw" | "ccw",
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  cx: number,
  cy: number,
  feed: number,
): BackplotSegment[] {
  const r0 = Math.hypot(x0 - cx, y0 - cy);
  if (r0 < 1e-4) {
    const lengthMm = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    return lengthMm > 1e-6 ? [{ line, mode: "cut", arc, x0, y0, z0, x1, y1, z1, feed, lengthMm }] : [];
  }
  const a0 = Math.atan2(y0 - cy, x0 - cx);
  const a1 = Math.atan2(y1 - cy, x1 - cx);
  let sweep = a1 - a0;
  const isFullCircle = Math.hypot(x1 - x0, y1 - y0) < 1e-4;
  if (isFullCircle) {
    sweep = arc === "cw" ? -Math.PI * 2 : Math.PI * 2;
  } else if (arc === "cw") {
    while (sweep >= 0) sweep -= Math.PI * 2;
  } else {
    while (sweep <= 0) sweep += Math.PI * 2;
  }
  const steps = Math.max(4, Math.min(64, Math.ceil((Math.abs(sweep) * r0) / 4)));
  const out: BackplotSegment[] = [];
  let px = x0;
  let py = y0;
  let pz = z0;
  for (let i = 1; i <= steps; i++) {
    const frac = i / steps;
    const ang = a0 + sweep * frac;
    const nx = i === steps ? x1 : cx + Math.cos(ang) * r0;
    const ny = i === steps ? y1 : cy + Math.sin(ang) * r0;
    const nz = z0 + (z1 - z0) * frac;
    const lengthMm = Math.hypot(nx - px, ny - py, nz - pz);
    if (lengthMm > 1e-6) {
      out.push({ line, mode: "cut", arc, x0: px, y0: py, z0: pz, x1: nx, y1: ny, z1: nz, feed, lengthMm });
    }
    px = nx;
    py = ny;
    pz = nz;
  }
  return out;
}

/** Parse modal G0/G1/G2/G3 motion segments (including helical arcs) from G-code text. */
export function parseGcodeSegments(gcode: string): BackplotSegment[] {
  const segments: BackplotSegment[] = [];
  let mode: "rapid" | "cut" | "cw" | "ccw" = "rapid";
  let x = 0;
  let y = 0;
  let z = 0;
  let feed = 0;

  const lines = gcode.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx++) {
    const raw = lines[idx]!.replace(/;.*$/, "").replace(/\([^)]*\)/g, "").trim();
    if (!raw) continue;

    let nx = x;
    let ny = y;
    let nz = z;
    let iOff: number | null = null;
    let jOff: number | null = null;
    let rVal: number | null = null;
    let hasMotion = false;
    let nextMode: "rapid" | "cut" | "cw" | "ccw" = mode;

    WORD_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = WORD_RE.exec(raw)) !== null) {
      const letter = m[1]!.toUpperCase();
      const val = Number(m[2]);
      if (!Number.isFinite(val)) continue;
      if (letter === "G") {
        const gCode = Math.round(val);
        if (gCode === 0) nextMode = "rapid";
        else if (gCode === 1) nextMode = "cut";
        else if (gCode === 2) nextMode = "cw";
        else if (gCode === 3) nextMode = "ccw";
      } else if (letter === "X") {
        nx = val;
        hasMotion = true;
      } else if (letter === "Y") {
        ny = val;
        hasMotion = true;
      } else if (letter === "Z") {
        nz = val;
        hasMotion = true;
      } else if (letter === "I") {
        iOff = val;
        hasMotion = true;
      } else if (letter === "J") {
        jOff = val;
        hasMotion = true;
      } else if (letter === "R") {
        rVal = val;
        hasMotion = true;
      } else if (letter === "F") {
        feed = val;
      }
    }

    mode = nextMode;
    if (!hasMotion) continue;

    if (mode === "cw" || mode === "ccw") {
      let cx = x + (iOff ?? 0);
      let cy = y + (jOff ?? 0);
      if (iOff === null && jOff === null && rVal !== null) {
        const dx = nx - x;
        const dy = ny - y;
        const d = Math.hypot(dx, dy);
        const absR = Math.abs(rVal);
        if (d > 1e-6 && d <= absR * 2 + 1e-4) {
          const h = Math.sqrt(Math.max(0, absR * absR - (d * d) / 4));
          const mx = (x + nx) / 2;
          const my = (y + ny) / 2;
          const px = -dy / d;
          const py = dx / d;
          const flip = (mode === "ccw" ? 1 : -1) * (rVal >= 0 ? 1 : -1);
          cx = mx + px * h * flip;
          cy = my + py * h * flip;
        }
      }
      const arcSegs = discretizeArc(idx + 1, mode, x, y, z, nx, ny, nz, cx, cy, feed);
      for (const s of arcSegs) segments.push(s);
    } else {
      const lengthMm = Math.hypot(nx - x, ny - y, nz - z);
      if (lengthMm > 1e-6) {
        segments.push({
          line: idx + 1,
          mode,
          x0: x,
          y0: y,
          z0: z,
          x1: nx,
          y1: ny,
          z1: nz,
          feed,
          lengthMm,
        });
      }
    }
    x = nx;
    y = ny;
    z = nz;
  }

  return segments;
}

/** Verify parsed G-code toolpath motion against stock bounds and thickness. */
export function verifyGcodeAgainstStock(
  gcode: string,
  stock: { readonly widthMm: number; readonly heightMm: number; readonly thicknessMm: number },
  toolDiameterMm: number,
): GcodeBackplotReport {
  const segments = parseGcodeSegments(gcode);
  const toolR = Math.max(0, toolDiameterMm / 2);
  let rapidLengthMm = 0;
  let cutLengthMm = 0;
  let estimatedSec = 0;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const arcLines = new Set<number>();
  const issues: BackplotIssue[] = [];

  for (const seg of segments) {
    if (seg.arc) arcLines.add(seg.line);
    if (seg.mode === "rapid") {
      rapidLengthMm += seg.lengthMm;
      estimatedSec += (seg.lengthMm / DEFAULT_RAPID_FEED) * 60;
    } else {
      cutLengthMm += seg.lengthMm;
      const effFeed = seg.feed > 0 ? seg.feed : DEFAULT_CUT_FEED;
      estimatedSec += (seg.lengthMm / effFeed) * 60;
    }

    if (seg.z0 < minZ) minZ = seg.z0;
    if (seg.z1 < minZ) minZ = seg.z1;
    if (seg.z0 > maxZ) maxZ = seg.z0;
    if (seg.z1 > maxZ) maxZ = seg.z1;

    const loZ = Math.min(seg.z0, seg.z1);
    if (seg.mode === "cut") {
      if (
        seg.x1 < -toolR - 1e-3 ||
        seg.x1 > stock.widthMm + toolR + 1e-3 ||
        seg.y1 < -toolR - 1e-3 ||
        seg.y1 > stock.heightMm + toolR + 1e-3
      ) {
        issues.push({
          line: seg.line,
          kind: "out_of_bounds",
          detail: ["X" + seg.x1.toFixed(1), "Y" + seg.y1.toFixed(1)].join(","),
        });
      }
      if (loZ < -stock.thicknessMm - 0.5) {
        issues.push({
          line: seg.line,
          kind: "spoilboard_through_cut",
          detail: ["Z" + loZ.toFixed(2), "-" + stock.thicknessMm.toFixed(1)].join("<"),
        });
      }
    } else if (seg.mode === "rapid" && seg.z1 < -1e-3) {
      const inStockXY =
        seg.x1 >= -toolR &&
        seg.x1 <= stock.widthMm + toolR &&
        seg.y1 >= -toolR &&
        seg.y1 <= stock.heightMm + toolR;
      if (inStockXY) {
        issues.push({
          line: seg.line,
          kind: "rapid_gouge",
          detail: "G0:Z" + seg.z1.toFixed(2),
        });
      }
    }
  }

  return {
    passed: issues.length === 0,
    segmentCount: segments.length,
    arcCount: arcLines.size,
    rapidLengthMm: Math.round(rapidLengthMm * 10) / 10,
    cutLengthMm: Math.round(cutLengthMm * 10) / 10,
    estimatedSec: Math.round(estimatedSec * 10) / 10,
    minZ: Number.isFinite(minZ) ? Math.round(minZ * 100) / 100 : 0,
    maxZ: Number.isFinite(maxZ) ? Math.round(maxZ * 100) / 100 : 0,
    issues,
    segments,
  };
}
