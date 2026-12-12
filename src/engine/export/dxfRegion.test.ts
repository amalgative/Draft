import { describe, expect, it } from "vitest";
import { exportDxf } from "./dxf";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE } from "../scene/entity";
import type { RegionEntity, PolyVertex } from "../scene/entity";

/**
 * §5.14's REGION through §13.2's DXF channel.
 *
 * ⚠⚠ **The export path was written and NEVER TESTED.** `writeEntity`'s `region`
 * case has carried a careful argument about ACIS bodies since the entity
 * shipped, and no test read a single byte of what it produces. A hole is exactly
 * what a naive writer drops, and nothing here would have said so.
 *
 * ⚠ The degradation is REAL and declared: DXF's own REGION is an ACIS body whose
 * geometry rides as encoded SAT data, which Draft neither writes nor reads. What
 * arrives is the right SHAPE and not the right KIND — every boundary lands, and
 * the area stops being one object with booleans behind it. These assert the
 * shape survives; they do not pretend the kind does.
 */
const sq = (n: number, ox = 0, oy = 0): PolyVertex[] => [
  { x: ox, y: oy, bulge: 0 },
  { x: ox + n, y: oy, bulge: 0 },
  { x: ox + n, y: oy + n, bulge: 0 },
  { x: ox, y: oy + n, bulge: 0 },
];

function withRegion(loops: PolyVertex[][]): Drawing {
  const d = new Drawing("d", "D");
  // ⚠ `DEFAULT_APPEARANCE` included, as `regionCommand` builds it. Omitting it
  // made `parseColor` throw on `undefined` before a single assertion ran — five
  // failures that said nothing whatever about the export.
  d.add({
    id: d.nextId(),
    type: "region",
    layerId: d.activeLayer,
    ...DEFAULT_APPEARANCE,
    loops,
  } as unknown as RegionEntity);
  return d;
}

/**
 * Group-code pairs, exactly as `dxf.test.ts` reads them.
 *
 * ⚠ NOT filtered for blank lines: an empty VALUE is legal DXF, and dropping it
 * desynchronises every pair after it. My first version also split on `/\r?\n/`
 * and indexed past the end, which threw before any assertion ran — five failures
 * that said nothing about the subject.
 */
function pairs(text: string): { code: number; value: string }[] {
  const lines = text.split(/\r\n/);
  if (lines[lines.length - 1] === "") lines.pop();
  const out: { code: number; value: string }[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    out.push({ code: Number(lines[i]), value: lines[i + 1]! });
  }
  return out;
}

const entityCount = (text: string, name: string) =>
  pairs(text).filter((p) => p.code === 0 && p.value === name).length;

describe("§13.2 a region reaches DXF as its boundary loops", () => {
  it("a single-loop region writes ONE closed polyline", () => {
    const { text } = exportDxf(withRegion([sq(10)]));
    expect(entityCount(text, "POLYLINE") + entityCount(text, "LWPOLYLINE")).toBe(1);
  });

  it("⚠⚠ a region WITH A HOLE writes BOTH loops — the hole is not dropped", () => {
    // The whole reason REGION is an entity rather than a closed polyline. A
    // writer that emitted only `loops[0]` would produce a solid square and pass
    // every other assertion in this file.
    const { text } = exportDxf(withRegion([sq(30), sq(10, 10, 10)]));
    expect(entityCount(text, "POLYLINE") + entityCount(text, "LWPOLYLINE")).toBe(2);
  });

  it("⚠ and it DECLARES the degradation rather than letting the recipient find it", () => {
    // §13.2's channel reports what it could not carry. Silence here would be the
    // worse failure: a file that looks complete and is not the same kind.
    const { report } = exportDxf(withRegion([sq(10)]));
    expect(report.degraded.some((m) => /region/i.test(m))).toBe(true);
  });

  it("⚠⚠ every vertex survives at SURVEY-GRID coordinates", () => {
    /**
     * The distance axis, applied to the interop tier. The geometry-kernel
     * session's STEP importer returned a solid with ZERO triangles for a file
     * translated to 1e9 — `ok: true`, carrying nothing — because its tolerance
     * was finer than the coordinates could express. A DXF writer has the same
     * exposure through whatever precision it formats coordinates at.
     *
     * A 10-unit square at 1e6 has vertices that differ in the seventh
     * significant figure; if the writer formatted to six, all four corners would
     * land on the same point and the polyline would be a dot.
     */
    const off = 1e6;
    const { text } = exportDxf(withRegion([sq(10, off, off)]));
    const xs = pairs(text)
      .filter((p) => p.code === 10)
      .map((p) => Number(p.value));
    // Both distinct x coordinates present, and distinguishable.
    expect(xs).toContain(off);
    expect(xs.some((x) => Math.abs(x - (off + 10)) < 1e-6)).toBe(true);
    expect(new Set(xs.map((x) => x.toFixed(6))).size).toBeGreaterThan(1);
  });

  it("⚠ a millimetre-scale region a kilometre out keeps its corners apart", () => {
    // The harder case: the shape is 1e-3 across at 1e6, so the corners differ in
    // the tenth significant figure. If the writer rounds, the region collapses.
    const { text } = exportDxf(withRegion([sq(1e-3, 1e6, 1e6)]));
    const xs = pairs(text)
      .filter((p) => p.code === 10)
      .map((p) => Number(p.value));
    expect(new Set(xs.map((x) => String(x))).size).toBeGreaterThan(1);
  });
});
