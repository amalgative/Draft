/**
 * Pure G-code backplot parser and stock verification engine (zero React imports).
 *
 * Parses modal `G0`/`G1` linear moves with `X`/`Y`/`Z`/`F` words and checks every
 * segment against stock dimensions for out-of-bounds cuts, spoilboard through-cuts,
 * and rapid gouges below Z=0.
 */

export interface BackplotSegment {
  readonly line: number;
  readonly mode: "rapid" | "cut";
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
  readonly rapidLengthMm: number;
  readonly cutLengthMm: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly issues: readonly BackplotIssue[];
}

const WORD_RE = /([A-Za-z])([+-]?(?:\d+\.?\d*|\.\d+))/g;

/** Parse modal G0/G1 motion segments from G-code text. */
export function parseGcodeSegments(gcode: string): BackplotSegment[] {
  const segments: BackplotSegment[] = [];
  let mode: "rapid" | "cut" = "rapid";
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
    let hasMotion = false;
    let nextMode: "rapid" | "cut" = mode;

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
      } else if (letter === "X") {
        nx = val;
        hasMotion = true;
      } else if (letter === "Y") {
        ny = val;
        hasMotion = true;
      } else if (letter === "Z") {
        nz = val;
        hasMotion = true;
      } else if (letter === "F") {
        feed = val;
      }
    }

    mode = nextMode;
    if (!hasMotion) continue;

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
  let minZ = Infinity;
  let maxZ = -Infinity;
  const issues: BackplotIssue[] = [];

  for (const seg of segments) {
    if (seg.mode === "rapid") rapidLengthMm += seg.lengthMm;
    else cutLengthMm += seg.lengthMm;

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
    rapidLengthMm: Math.round(rapidLengthMm * 10) / 10,
    cutLengthMm: Math.round(cutLengthMm * 10) / 10,
    minZ: Number.isFinite(minZ) ? Math.round(minZ * 100) / 100 : 0,
    maxZ: Number.isFinite(maxZ) ? Math.round(maxZ * 100) / 100 : 0,
    issues,
  };
}
