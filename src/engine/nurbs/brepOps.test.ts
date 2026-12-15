import { describe, expect, it } from "vitest";
import { domainOf, nurbsCurve, pointAt, v3 } from "@amalgative/geometry-kernel";
import { Drawing } from "../scene/drawing";
import { exportStep } from "../../io/stepExport";
import { defaultNurbsTol, makeNurbsSurfaceEntity, surfExtrude } from "./surfaceOps";
import {
  blendSurfaceEntities,
  editNurbsSurfaceControlPoint,
  extractSurfaceIsocurve,
  intersectNurbsSurfaces,
  rebuildSurfaceEntity,
  splitNurbsSurface,
  trimNurbsSurface,
  untrimNurbsSurface,
  worldNurbsFaces,
} from "./brepOps";

function unwrap<T>(r: { ok: true; value: T } | { ok: false; reason?: string; refusal?: { key: string } }): T {
  if (!r.ok) throw new Error(r.reason ?? r.refusal?.key ?? "failed");
  return r.value;
}

function meshSurfaceArea(verts: readonly number[], tris: readonly number[]): number {
  let area = 0;
  for (let i = 0; i + 2 < tris.length; i += 3) {
    const i0 = tris[i]! * 3;
    const i1 = tris[i + 1]! * 3;
    const i2 = tris[i + 2]! * 3;
    const ax = verts[i1]! - verts[i0]!;
    const ay = verts[i1 + 1]! - verts[i0 + 1]!;
    const az = verts[i1 + 2]! - verts[i0 + 2]!;
    const bx = verts[i2]! - verts[i0]!;
    const by = verts[i2 + 1]! - verts[i0 + 1]!;
    const bz = verts[i2 + 2]! - verts[i0 + 2]!;
    const cx = ay * bz - az * by;
    const cy = az * bx - ax * bz;
    const cz = ax * by - ay * bx;
    area += 0.5 * Math.hypot(cx, cy, cz);
  }
  return area;
}

describe("NURBS B-rep intersection and trimming (brepOps)", () => {
  const tol = defaultNurbsTol();

  function crossingPlanes() {
    const c1 = unwrap(nurbsCurve({ degree: 1, controls: [v3(0, 0, 0), v3(10, 0, 0)], knots: [0, 0, 1, 1] }, tol));
    const s1 = unwrap(surfExtrude(c1, v3(0, 6, 0), tol));
    const ent1 = unwrap(makeNurbsSurfaceEntity("s1", [s1], "BaseSheet", "0", tol));

    // Tilted vertical plane along x = 4 from y = -1..7 and z = -3..3
    const c2 = unwrap(nurbsCurve({ degree: 1, controls: [v3(4, -1, -3), v3(4, 7, -3)], knots: [0, 0, 1, 1] }, tol));
    const s2 = unwrap(surfExtrude(c2, v3(0, 0, 6), tol));
    const ent2 = unwrap(makeNurbsSurfaceEntity("s2", [s2], "CutterSheet", "0", tol));
    return { ent1, ent2 };
  }

  it("computes exact 3D NURBS intersection curve across two intersecting surfaces", () => {
    const { ent1, ent2 } = crossingPlanes();
    const n1 = unwrap(worldNurbsFaces(ent1, tol))[0]!;
    const n2 = unwrap(worldNurbsFaces(ent2, tol))[0]!;
    const xs = unwrap(intersectNurbsSurfaces(n1, n2, tol));
    expect(xs.length).toBeGreaterThanOrEqual(1);
    const x = xs[0]!;
    expect(x.closed).toBe(false);
    const [u0, u1] = domainOf(x.curve3d);
    const mid = unwrap(pointAt(x.curve3d, (u0 + u1) / 2));
    expect(mid.x).toBeCloseTo(4, 3);
    expect(mid.z).toBeCloseTo(0, 3);
    expect(x.points3d[0]!.x).toBeCloseTo(4, 3);
  });

  it("splits and trims a NURBS surface cleanly into halves whose areas sum to original area and export to STEP", () => {
    const { ent1, ent2 } = crossingPlanes();
    const [halfA, halfB] = unwrap(splitNurbsSurface(ent1, ent2, "hA", "hB", "0", tol));
    const areaA = meshSurfaceArea(halfA.faces[0]!.mesh.verts, halfA.faces[0]!.mesh.tris);
    const areaB = meshSurfaceArea(halfB.faces[0]!.mesh.verts, halfB.faces[0]!.mesh.tris);
    expect(areaA).toBeGreaterThan(0);
    expect(areaB).toBeGreaterThan(0);
    // Original 10x6 = 60; split along x=4 gives 24 and 36.
    expect(areaA + areaB).toBeCloseTo(60, 1);
    expect([areaA, areaB].sort((a, b) => a - b)[0]).toBeCloseTo(24, 1);
    expect([areaA, areaB].sort((a, b) => a - b)[1]).toBeCloseTo(36, 1);

    const d = new Drawing("trim", "Trim");
    d.add(halfA);
    const stepOut = exportStep(d, "millimeters");
    expect(stepOut.surfaces).toBe(1);
    expect(stepOut.text).toContain("SHELL_BASED_SURFACE_MODEL");
  });

  it("intersects and trims an open cylindrical sheet with an angled cutting plane", () => {
    const cylBase = unwrap(
      nurbsCurve(
        {
          degree: 2,
          controls: [v3(5, 0, 0), v3(5, 5, 0), v3(0, 5, 0)],
          weights: [1, Math.SQRT1_2, 1],
          knots: [0, 0, 0, 1, 1, 1],
        },
        tol,
      ),
    );
    const cylSurf = unwrap(surfExtrude(cylBase, v3(0, 0, 10), tol));
    const cylEnt = unwrap(makeNurbsSurfaceEntity("cyl", [cylSurf], "Cyl", "0", tol));

    const cutLine = unwrap(nurbsCurve({ degree: 1, controls: [v3(-2, -2, 5), v3(7, -2, 5)], knots: [0, 0, 1, 1] }, tol));
    const cutSurf = unwrap(surfExtrude(cutLine, v3(0, 9, 0), tol));
    const cutEnt = unwrap(makeNurbsSurfaceEntity("cut", [cutSurf], "Cut", "0", tol));

    const trimmed = unwrap(trimNurbsSurface(cylEnt, cutEnt, 0, "tc", "0", tol));
    expect(trimmed.faces).toHaveLength(1);
    expect(meshSurfaceArea(trimmed.faces[0]!.mesh.verts, trimmed.faces[0]!.mesh.tris)).toBeGreaterThan(10);
  });

  it("refuses disjoint surfaces", () => {
    const { ent1 } = crossingPlanes();
    const cFar = unwrap(nurbsCurve({ degree: 1, controls: [v3(50, 0, 0), v3(50, 6, 0)], knots: [0, 0, 1, 1] }, tol));
    const sFar = unwrap(surfExtrude(cFar, v3(0, 0, 4), tol));
    const entFar = unwrap(makeNurbsSurfaceEntity("far", [sFar], "Far", "0", tol));

    const n1 = unwrap(worldNurbsFaces(ent1, tol))[0]!;
    const n2 = unwrap(worldNurbsFaces(entFar, tol))[0]!;
    expect(intersectNurbsSurfaces(n1, n2, tol).ok).toBe(false);
    expect(trimNurbsSurface(ent1, entFar, 0, "t", "0", tol).ok).toBe(false);
  });

  it("edits a NURBS surface control vertex by delta or point while preserving rational weights and placement", () => {
    const arc = unwrap(
      nurbsCurve(
        {
          degree: 2,
          controls: [v3(4, 0, 0), v3(4, 4, 0), v3(0, 4, 0)],
          weights: [1, Math.SQRT1_2, 1],
          knots: [0, 0, 0, 1, 1, 1],
        },
        tol,
      ),
    );
    const s = unwrap(surfExtrude(arc, v3(0, 0, 5), tol));
    const ent = unwrap(makeNurbsSurfaceEntity("rat", [s], "ArcSheet", "0", tol));
    const placed = { ...ent, at: { x: 10, y: 2 }, color: "#ff0000" };

    const moved = unwrap(editNurbsSurfaceControlPoint(placed, 0, 1, 1, v3(0, 0, 3), "delta", tol));
    const movedFace = moved.faces[0]!.surface as { controls: { x: number; y: number; z: number }[][]; weights?: number[][] };
    expect(moved.color).toBe("#ff0000");
    expect(moved.at).toEqual({ x: 0, y: 0 });
    expect(movedFace.weights?.[1]?.[1]).toBeCloseTo(Math.SQRT1_2, 6);
    expect(movedFace.controls[1]![1]).toEqual({ x: 14, y: 6, z: 8 });

    const pinned = unwrap(editNurbsSurfaceControlPoint(moved, 0, 0, 0, v3(1, 2, 9), "point", tol));
    const pinnedFace = pinned.faces[0]!.surface as { controls: { x: number; y: number; z: number }[][] };
    expect(pinnedFace.controls[0]![0]).toEqual({ x: 1, y: 2, z: 9 });

    expect(editNurbsSurfaceControlPoint(placed, 0, 99, 0, v3(0, 0, 1), "delta", tol).ok).toBe(false);
    expect(editNurbsSurfaceControlPoint(placed, 2, 0, 0, v3(0, 0, 1), "delta", tol).ok).toBe(false);
  });

  it("rebuilds, extracts isocurves, untrims, and blends SurfaceEntities", () => {
    const tol = defaultNurbsTol();
    const profA = unwrap(nurbsCurve({ degree: 1, controls: [v3(0, 0, 0), v3(10, 0, 0)], knots: [0, 0, 1, 1] }, tol));
    const surfA = unwrap(surfExtrude(profA, v3(0, 8, 0), tol));
    const entA = {
      ...unwrap(makeNurbsSurfaceEntity("sA", [surfA], "SheetA", "0", tol)),
      color: "#00aa88",
    };

    const rebuilt = unwrap(rebuildSurfaceEntity(entA, { degreeU: 3, degreeV: 2, countU: 5, countV: 4 }, tol));
    const rebuiltFace = rebuilt.faces[0]!.surface as { degreeU: number; degreeV: number; controls: unknown[][] };
    expect(rebuiltFace.degreeU).toBe(3);
    expect(rebuiltFace.degreeV).toBe(2);
    expect(rebuiltFace.controls).toHaveLength(5);
    expect(rebuiltFace.controls[0]).toHaveLength(4);
    expect(rebuilt.color).toBe("#00aa88");

    const iso = unwrap(extractSurfaceIsocurve(entA, "v", 0.5, "iso1", "0", tol));
    expect(iso.type).toBe("spline");
    expect(iso.points.length).toBeGreaterThanOrEqual(2);
    for (const pt of iso.points) {
      expect(pt.y).toBeCloseTo(4, 3);
    }
    expect(extractSurfaceIsocurve(entA, "u", 1.5, "badIso", "0", tol).ok).toBe(false);

    const cutterProf = unwrap(nurbsCurve({ degree: 1, controls: [v3(5, -2, -4), v3(5, 10, -4)], knots: [0, 0, 1, 1] }, tol));
    const cutterSurf = unwrap(surfExtrude(cutterProf, v3(0, 0, 8), tol));
    const cutterEnt = unwrap(makeNurbsSurfaceEntity("cut", [cutterSurf], "Cut", "0", tol));
    const trimmed = unwrap(trimNurbsSurface(entA, cutterEnt, 0, "trimmed", "0", tol));
    const trimmedArea = meshSurfaceArea(trimmed.faces[0]!.mesh.verts, trimmed.faces[0]!.mesh.tris);
    expect(trimmedArea).toBeCloseTo(40, 0);

    const untrimmed = unwrap(untrimNurbsSurface({ ...trimmed, color: "#00aa88" }, tol));
    const untrimmedArea = meshSurfaceArea(untrimmed.faces[0]!.mesh.verts, untrimmed.faces[0]!.mesh.tris);
    expect(untrimmedArea).toBeCloseTo(80, 0);
    expect(untrimmed.color).toBe("#00aa88");

    const profB = unwrap(nurbsCurve({ degree: 1, controls: [v3(15, 0, 3), v3(20, 0, 3)], knots: [0, 0, 1, 1] }, tol));
    const surfB = unwrap(surfExtrude(profB, v3(0, 8, 0), tol));
    const entB = unwrap(makeNurbsSurfaceEntity("sB", [surfB], "SheetB", "0", tol));

    const blendG1 = unwrap(blendSurfaceEntities(entA, entB, { continuity: "G1" }, "b1", "0", tol));
    const blendFaceG1 = blendG1.faces[0]!.surface as { degreeV: number };
    expect(blendFaceG1.degreeV).toBe(3);

    const blendG2 = unwrap(blendSurfaceEntities(entA, entB, { continuity: "G2" }, "b2", "0", tol));
    const blendFaceG2 = blendG2.faces[0]!.surface as { degreeV: number };
    expect(blendFaceG2.degreeV).toBe(5);
  });
});
