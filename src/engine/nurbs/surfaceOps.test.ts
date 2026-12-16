import { describe, expect, it } from "vitest";
import {
  domainOf,
  nurbsCurve,
  pointAt,
  shellDefects,
  surfaceDomain,
  surfaceJetAt,
  surfacePointAt,
  tolerance,
  v3,
  type Result,
  type Vec3,
} from "@amalgative/geometry-kernel";
import { makeArc, makeCircle, makeLine, makePolyline, makeSpline } from "../scene/entity";
import { massPropertiesOf } from "../scene/massProperties";
import {
  entityToNurbsCurve,
  makeNurbsSurfaceEntity,
  rebuildNurbsSurface,
  safeSurfaceNormalAt,
  stitchSurfacesToSolid,
  surfBlend,
  surfCoonsPatch,
  surfExtrude,
  surfLoft,
  surfNetwork,
  surfOffset,
  surfRevolve,
  surfRuled,
  surfSweep,
  thickenSurfaceToSolid,
  type NurbsResult,
} from "./surfaceOps";

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(r.refusal.key);
  return r.value;
}

function unwrapNurbs<T>(r: NurbsResult<T>): T {
  if (!r.ok) throw new Error(r.reason);
  return r.value;
}

const tol = unwrap(tolerance(1e-6, 1e-3));

describe("NURBS surfaceOps", () => {
  it("converts Draft entities (line, arc, circle, fit spline, nurbs spline, bulged polyline) to 3D NURBS curves", () => {
    const line = makeLine("l1", { x: 1, y: 2 }, { x: 11, y: 2 }, "0");
    const cLine = unwrapNurbs(entityToNurbsCurve(line, tol));
    const [lo, hi] = domainOf(cLine);
    expect(unwrap(pointAt(cLine, lo))).toEqual(v3(1, 2, 0));
    expect(unwrap(pointAt(cLine, hi))).toEqual(v3(11, 2, 0));

    const circle = makeCircle("c1", { x: 2, y: 3 }, 5, "0");
    const cCircle = unwrapNurbs(entityToNurbsCurve(circle, tol));
    for (const u of [0, 0.13, 0.25, 0.5, 0.75, 0.91]) {
      const p = unwrap(pointAt(cCircle, u));
      expect(Math.hypot(p.x - 2, p.y - 3)).toBeCloseTo(5, 6);
    }

    const arc = makeArc("a1", { center: { x: 0, y: 0 }, radius: 4, startAngle: 0, endAngle: Math.PI / 2 }, "0");
    const cArc = unwrapNurbs(entityToNurbsCurve(arc, tol));
    const pMid = unwrap(pointAt(cArc, 0.5));
    expect(Math.hypot(pMid.x, pMid.y)).toBeCloseTo(4, 6);
    expect(pMid.x).toBeCloseTo(Math.SQRT1_2 * 4, 5);
    expect(pMid.y).toBeCloseTo(Math.SQRT1_2 * 4, 5);

    const spline = makeSpline(
      "s1",
      {
        points: [
          { x: 0, y: 0 },
          { x: 3, y: 4 },
          { x: 7, y: 2 },
          { x: 10, y: 6 },
        ],
        closed: false,
      },
      "0",
    );
    const cSpline = unwrapNurbs(entityToNurbsCurve(spline, tol));
    const [slo, shi] = domainOf(cSpline);
    expect(unwrap(pointAt(cSpline, slo)).x).toBeCloseTo(0, 6);
    expect(unwrap(pointAt(cSpline, shi)).x).toBeCloseTo(10, 6);
    expect(unwrap(pointAt(cSpline, shi)).y).toBeCloseTo(6, 6);

    const bulged = makePolyline(
      "p1",
      [
        { x: 0, y: 0, bulge: 1 },
        { x: 4, y: 0, bulge: 0 },
        { x: 4, y: 3, bulge: 0 },
      ],
      false,
      "0",
    );
    const cPoly = unwrapNurbs(entityToNurbsCurve(bulged, tol));
    const pArc = unwrap(pointAt(cPoly, 0.25));
    expect(pArc.x).toBeCloseTo(2, 5);
    expect(pArc.y).toBeCloseTo(-2, 5);
  });

  it("constructs surfExtrude, surfRevolve (partial & 360), and surfRuled across incompatible curve degrees", () => {
    const cLine = unwrap(
      nurbsCurve({ degree: 1, controls: [v3(5, 0, 0), v3(5, 0, 4)], knots: [0, 0, 1, 1] }, tol),
    );

    const ext = unwrapNurbs(surfExtrude(cLine, v3(0, 8, 0), tol));
    const p = surfacePointAt(ext, 0.5, 0.5);
    expect(p.x).toBeCloseTo(5, 6);
    expect(p.y).toBeCloseTo(4, 6);
    expect(p.z).toBeCloseTo(2, 6);

    const revHalf = unwrapNurbs(surfRevolve(cLine, v3(0, 0, 0), v3(0, 0, 1), Math.PI, tol));
    const dom = surfaceDomain(revHalf);
    const pEnd = surfacePointAt(revHalf, dom.u[1], 0.5);
    expect(pEnd.x).toBeCloseTo(-5, 5);
    expect(pEnd.y).toBeCloseTo(0, 5);
    expect(pEnd.z).toBeCloseTo(2, 5);

    const deg1 = unwrap(
      nurbsCurve({ degree: 1, controls: [v3(0, 0, 0), v3(10, 0, 0)], knots: [0, 0, 1, 1] }, tol),
    );
    const deg2 = unwrap(
      nurbsCurve(
        { degree: 2, controls: [v3(0, 6, 0), v3(5, 6, 4), v3(10, 6, 0)], knots: [0, 0, 0, 1, 1, 1] },
        tol,
      ),
    );
    const ruled = unwrapNurbs(surfRuled(deg1, deg2, tol));
    const mid = surfacePointAt(ruled, 0.5, 0.5);
    expect(mid.x).toBeCloseTo(5, 5);
    expect(mid.y).toBeCloseTo(3, 5);
    expect(mid.z).toBeCloseTo(1, 5);
  });

  it("skins surfLoft through 3 curved sections accurately", () => {
    const s0 = unwrap(
      nurbsCurve({ degree: 2, controls: [v3(0, 0, 0), v3(5, 0, 2), v3(10, 0, 0)], knots: [0, 0, 0, 1, 1, 1] }, tol),
    );
    const s1 = unwrap(
      nurbsCurve({ degree: 2, controls: [v3(0, 4, 1), v3(5, 4, 4), v3(10, 4, 1)], knots: [0, 0, 0, 1, 1, 1] }, tol),
    );
    const s2 = unwrap(
      nurbsCurve({ degree: 2, controls: [v3(0, 8, 0), v3(5, 8, 1), v3(10, 8, 0)], knots: [0, 0, 0, 1, 1, 1] }, tol),
    );

    const loft = unwrapNurbs(surfLoft([s0, s1, s2], undefined, tol));
    const d = surfaceDomain(loft);
    for (const u of [0, 0.25, 0.5, 0.75, 1]) {
      const pStart = surfacePointAt(loft, u, d.v[0]);
      const cStart = unwrap(pointAt(s0, u));
      expect(Math.hypot(pStart.x - cStart.x, pStart.y - cStart.y, pStart.z - cStart.z)).toBeLessThan(1e-6);

      const pEnd = surfacePointAt(loft, u, d.v[1]);
      const cEnd = unwrap(pointAt(s2, u));
      expect(Math.hypot(pEnd.x - cEnd.x, pEnd.y - cEnd.y, pEnd.z - cEnd.z)).toBeLessThan(1e-6);
    }
    const pMid = surfacePointAt(loft, 0.5, 0.5);
    expect(pMid.z).toBeGreaterThan(2);
  });

  it("sweeps a 1-rail and 2-rail surface cleanly along curved paths", () => {
    const prof = unwrap(
      nurbsCurve({ degree: 1, controls: [v3(0, -1, 0), v3(0, 1, 0)], knots: [0, 0, 1, 1] }, tol),
    );
    const rail1 = unwrap(
      nurbsCurve({ degree: 2, controls: [v3(0, 0, 0), v3(5, 0, 5), v3(10, 0, 0)], knots: [0, 0, 0, 1, 1, 1] }, tol),
    );
    const rail2 = unwrap(
      nurbsCurve({ degree: 2, controls: [v3(0, 2, 0), v3(5, 4, 5), v3(10, 2, 0)], knots: [0, 0, 0, 1, 1, 1] }, tol),
    );

    const sw1 = unwrapNurbs(surfSweep(prof, rail1, undefined, tol));
    expect(surfacePointAt(sw1, 0.5, 0).x).toBeCloseTo(0, 4);
    expect(surfacePointAt(sw1, 0.5, 1).x).toBeCloseTo(10, 4);

    const profBridge = unwrap(
      nurbsCurve({ degree: 1, controls: [v3(0, 0, 0), v3(0, 2, 0)], knots: [0, 0, 1, 1] }, tol),
    );
    const sw2 = unwrapNurbs(surfSweep(profBridge, rail1, { rail2 }, tol));
    const pMidTop = surfacePointAt(sw2, 1, 0.5);
    expect(pMidTop.x).toBeCloseTo(5, 2);
    expect(pMidTop.y).toBeCloseTo(3, 2);
    expect(pMidTop.z).toBeCloseTo(2.5, 2);
  });

  it("builds a Coons patch interpolating 4 boundary curves and a Gordon network patch", () => {
    const u0 = unwrap(
      nurbsCurve({ degree: 2, controls: [v3(0, 0, 0), v3(5, 0, 2), v3(10, 0, 0)], knots: [0, 0, 0, 1, 1, 1] }, tol),
    );
    const u1 = unwrap(
      nurbsCurve({ degree: 2, controls: [v3(0, 10, 0), v3(5, 10, -2), v3(10, 10, 0)], knots: [0, 0, 0, 1, 1, 1] }, tol),
    );
    const v0 = unwrap(
      nurbsCurve({ degree: 2, controls: [v3(0, 0, 0), v3(0, 5, 1), v3(0, 10, 0)], knots: [0, 0, 0, 1, 1, 1] }, tol),
    );
    const v1Rev = unwrap(
      nurbsCurve({ degree: 2, controls: [v3(10, 10, 0), v3(10, 5, 1), v3(10, 0, 0)], knots: [0, 0, 0, 1, 1, 1] }, tol),
    );

    const coons = unwrapNurbs(surfCoonsPatch(u0, u1, v0, v1Rev, tol));
    for (const tVal of [0, 0.25, 0.5, 0.75, 1]) {
      const pu0 = unwrap(pointAt(u0, tVal));
      const s0 = surfacePointAt(coons, tVal, 0);
      expect(Math.hypot(pu0.x - s0.x, pu0.y - s0.y, pu0.z - s0.z)).toBeLessThan(1e-5);

      const pv0 = unwrap(pointAt(v0, tVal));
      const sv0 = surfacePointAt(coons, 0, tVal);
      expect(Math.hypot(pv0.x - sv0.x, pv0.y - sv0.y, pv0.z - sv0.z)).toBeLessThan(1e-5);
    }
    expect(surfacePointAt(coons, 0.5, 0.5).z).toBeCloseTo(0.5, 5);

    const u1Sym = unwrap(
      nurbsCurve({ degree: 2, controls: [v3(0, 10, 0), v3(5, 10, 2), v3(10, 10, 0)], knots: [0, 0, 0, 1, 1, 1] }, tol),
    );
    const uMid = unwrap(
      nurbsCurve({ degree: 2, controls: [v3(0, 5, 0.5), v3(5, 5, 3.5), v3(10, 5, 0.5)], knots: [0, 0, 0, 1, 1, 1] }, tol),
    );
    const vMid = unwrap(
      nurbsCurve({ degree: 2, controls: [v3(5, 0, 1), v3(5, 5, 3), v3(5, 10, 1)], knots: [0, 0, 0, 1, 1, 1] }, tol),
    );
    const v1Fwd = unwrap(
      nurbsCurve({ degree: 2, controls: [v3(10, 0, 0), v3(10, 5, 1), v3(10, 10, 0)], knots: [0, 0, 0, 1, 1, 1] }, tol),
    );
    const gordon = unwrapNurbs(surfNetwork([u0, uMid, u1Sym], [v0, vMid, v1Fwd], tol));
    expect(surfacePointAt(gordon, 0.5, 0.5).z).toBeCloseTo(2, 4);
  });

  it("offsets a NURBS surface and thickens + stitches surfaces into watertight solids", () => {
    const flatSurf = unwrapNurbs(
      surfExtrude(
        unwrap(nurbsCurve({ degree: 1, controls: [v3(0, 0, 0), v3(4, 0, 0)], knots: [0, 0, 1, 1] }, tol)),
        v3(0, 3, 0),
        tol,
      ),
    );

    const off = unwrapNurbs(surfOffset(flatSurf, 2.5, tol));
    const n = safeSurfaceNormalAt(flatSurf, 0.5, 0.5, tol);
    expect(surfacePointAt(off, 0.5, 0.5).z).toBeCloseTo(2.5 * n.z, 5);

    const surfEnt = unwrapNurbs(makeNurbsSurfaceEntity("surf1", [flatSurf], "Plate", "0", tol));
    const thickSolid = unwrapNurbs(thickenSurfaceToSolid(surfEnt, 5, "sol1", "0", tol));
    if (thickSolid.primitive.kind === "imported") {
      expect(thickSolid.primitive.closed).toBe(true);
      expect(massPropertiesOf([thickSolid])?.volume).toBeCloseTo(4 * 3 * 5, 2);
      const { verts, tris } = thickSolid.primitive.mesh;
      const positions: Vec3[] = [];
      for (let i = 0; i + 2 < verts.length; i += 3) positions.push(v3(verts[i]!, verts[i + 1]!, verts[i + 2]!));
      const triangles: [number, number, number][] = [];
      for (let i = 0; i + 2 < tris.length; i += 3) triangles.push([tris[i]!, tris[i + 1]!, tris[i + 2]!]);
      expect(shellDefects({ positions, triangles })).toHaveLength(0);
    }

    const lineC = (a: Vec3, b: Vec3) =>
      unwrap(nurbsCurve({ degree: 1, controls: [a, b], knots: [0, 0, 1, 1] }, tol));
    const makePlane = (id: string, p00: Vec3, p10: Vec3, p01: Vec3, p11: Vec3) => {
      const r = unwrapNurbs(surfRuled(lineC(p00, p10), lineC(p01, p11), tol));
      return unwrapNurbs(makeNurbsSurfaceEntity(id, [r], id, "0", tol));
    };
    const fBottom = makePlane("fb", v3(0, 0, 0), v3(2, 0, 0), v3(0, 2, 0), v3(2, 2, 0));
    const fTop = makePlane("ft", v3(0, 0, 2), v3(2, 0, 2), v3(0, 2, 2), v3(2, 2, 2));
    const fFront = makePlane("ff", v3(0, 0, 0), v3(2, 0, 0), v3(0, 0, 2), v3(2, 0, 2));
    const fBack = makePlane("fk", v3(0, 2, 0), v3(2, 2, 0), v3(0, 2, 2), v3(2, 2, 2));
    const fLeft = makePlane("fl", v3(0, 0, 0), v3(0, 2, 0), v3(0, 0, 2), v3(0, 2, 2));
    const fRight = makePlane("fr", v3(2, 0, 0), v3(2, 2, 0), v3(2, 0, 2), v3(2, 2, 2));

    const openBox = stitchSurfacesToSolid([fBottom, fTop, fFront, fBack, fLeft], "bad", "0", tol);
    expect(openBox.ok).toBe(false);

    const closedBox = unwrapNurbs(stitchSurfacesToSolid([fBottom, fTop, fFront, fBack, fLeft, fRight], "box", "0", tol));
    expect(massPropertiesOf([closedBox])?.volume).toBeCloseTo(8, 3);
  });

  it("rebuilds NURBS surfaces to new UV degrees and CV counts while preserving shape", () => {
    const base = unwrapNurbs(
      surfRuled(
        unwrap(nurbsCurve({ degree: 1, controls: [v3(0, 0, 0), v3(10, 0, 0)], knots: [0, 0, 1, 1] }, tol)),
        unwrap(nurbsCurve({ degree: 1, controls: [v3(0, 8, 2), v3(10, 8, 0)], knots: [0, 0, 1, 1] }, tol)),
        tol,
      ),
    );
    const rebuilt = unwrapNurbs(rebuildNurbsSurface(base, { degreeU: 3, degreeV: 3, countU: 6, countV: 5 }, tol));
    expect(rebuilt.degreeU).toBe(3);
    expect(rebuilt.degreeV).toBe(3);
    expect(rebuilt.controls).toHaveLength(6);
    expect(rebuilt.controls[0]).toHaveLength(5);
    const dom = surfaceDomain(rebuilt);
    const mid = surfacePointAt(rebuilt, (dom.u[0] + dom.u[1]) / 2, (dom.v[0] + dom.v[1]) / 2);
    expect(mid.x).toBeCloseTo(5, 3);
    expect(mid.y).toBeCloseTo(4, 3);
    expect(mid.z).toBeCloseTo(0.5, 3);

    expect(rebuildNurbsSurface(base, { degreeU: 3, degreeV: 2, countU: 3, countV: 5 }, tol).ok).toBe(false);
    expect(rebuildNurbsSurface(base, { degreeU: 0, degreeV: 2, countU: 4, countV: 4 }, tol).ok).toBe(false);
  });

  it("blends two separated surfaces with G1 and G2 continuity", () => {
    const lineC = (a: Vec3, b: Vec3) =>
      unwrap(nurbsCurve({ degree: 1, controls: [a, b], knots: [0, 0, 1, 1] }, tol));
    const sA = unwrapNurbs(surfRuled(lineC(v3(0, 0, 0), v3(0, 5, 0)), lineC(v3(4, 0, 0), v3(4, 5, 0)), tol));
    const sB = unwrapNurbs(surfRuled(lineC(v3(8, 0, 2), v3(8, 5, 2)), lineC(v3(12, 0, 2), v3(12, 5, 2)), tol));

    const g1 = unwrapNurbs(surfBlend(sA, "v1", sB, "v0", { continuity: "G1" }, tol));
    expect(g1.degreeV).toBe(3);
    expect(surfacePointAt(g1, 0.5, 0).x).toBeCloseTo(4, 5);
    expect(surfacePointAt(g1, 0.5, 0).z).toBeCloseTo(0, 5);
    expect(surfacePointAt(g1, 0.5, 1).x).toBeCloseTo(8, 5);
    expect(surfacePointAt(g1, 0.5, 1).z).toBeCloseTo(2, 5);
    expect(g1.controls[0]![1]!.z).toBeCloseTo(0, 6);

    const g2 = unwrapNurbs(surfBlend(sA, "v1", sB, "v0", { continuity: "G2" }, tol));
    expect(g2.degreeV).toBe(5);
    expect(surfacePointAt(g2, 0.5, 0).x).toBeCloseTo(4, 5);
    expect(surfacePointAt(g2, 0.5, 1).x).toBeCloseTo(8, 5);
    expect(g2.controls[0]![1]!.z).toBeCloseTo(0, 6);
    expect(g2.controls[0]![2]!.z).toBeCloseTo(0, 6);
  });

  it("lofts through sections constrained by guide curves or a curved centerline", () => {
    const lineC = (a: Vec3, b: Vec3) =>
      unwrap(nurbsCurve({ degree: 1, controls: [a, b], knots: [0, 0, 1, 1] }, tol));

    // 1. Guide curve: quadratic arch at u = 0.5 rising to z = 4 at v = 0.5
    const s0 = lineC(v3(0, 0, 0), v3(10, 0, 0));
    const s1 = lineC(v3(0, 8, 0), v3(10, 8, 0));
    const archGuide = unwrap(
      nurbsCurve(
        { degree: 2, controls: [v3(5, 0, 0), v3(5, 4, 8), v3(5, 8, 0)], knots: [0, 0, 0, 1, 1, 1] },
        tol,
      ),
    );
    const guided = unwrapNurbs(surfLoft([s0, s1], { guides: [archGuide] }, tol));
    const domG = surfaceDomain(guided);
    const midGuideSurface = surfacePointAt(
      guided,
      (domG.u[0] + domG.u[1]) / 2,
      (domG.v[0] + domG.v[1]) / 2,
    );
    const midGuideCurve = unwrap(pointAt(archGuide, 0.5));
    expect(midGuideSurface.x).toBeCloseTo(midGuideCurve.x, 2);
    expect(midGuideSurface.y).toBeCloseTo(midGuideCurve.y, 2);
    expect(midGuideSurface.z).toBeCloseTo(midGuideCurve.z, 2);

    // 2. Centerline loft: spine curves upward and forward along XZ
    const secStart = lineC(v3(-1, 0, 0), v3(1, 0, 0));
    const secEnd = lineC(v3(-2, 0, 0), v3(2, 0, 0));
    const spine = unwrap(
      nurbsCurve(
        { degree: 2, controls: [v3(0, 0, 0), v3(0, 4, 6), v3(0, 8, 0)], knots: [0, 0, 0, 1, 1, 1] },
        tol,
      ),
    );
    const centered = unwrapNurbs(surfLoft([secStart, secEnd], { centerline: spine }, tol));
    const domC = surfaceDomain(centered);
    const midCenterPt = surfacePointAt(
      centered,
      (domC.u[0] + domC.u[1]) / 2,
      (domC.v[0] + domC.v[1]) / 2,
    );
    const spineMid = unwrap(pointAt(spine, 0.5));
    expect(Math.hypot(midCenterPt.x - spineMid.x, midCenterPt.y - spineMid.y, midCenterPt.z - spineMid.z)).toBeLessThan(1e-2);
  });

  it("matches exact G2 boundary curvature across curved NURBS surfaces", () => {
    const arc0 = unwrap(
      nurbsCurve(
        { degree: 2, controls: [v3(0, 0, 0), v3(2, 0, 2), v3(4, 0, 0)], knots: [0, 0, 0, 1, 1, 1] },
        tol,
      ),
    );
    const arc1 = unwrap(
      nurbsCurve(
        { degree: 2, controls: [v3(0, 5, 0), v3(2, 5, 2), v3(4, 5, 0)], knots: [0, 0, 0, 1, 1, 1] },
        tol,
      ),
    );
    const arc2 = unwrap(
      nurbsCurve(
        { degree: 2, controls: [v3(8, 0, 0), v3(10, 0, 2), v3(12, 0, 0)], knots: [0, 0, 0, 1, 1, 1] },
        tol,
      ),
    );
    const arc3 = unwrap(
      nurbsCurve(
        { degree: 2, controls: [v3(8, 5, 0), v3(10, 5, 2), v3(12, 5, 0)], knots: [0, 0, 0, 1, 1, 1] },
        tol,
      ),
    );
    const curvedA = unwrapNurbs(surfRuled(arc0, arc1, tol));
    const curvedB = unwrapNurbs(surfRuled(arc2, arc3, tol));

    // Blend across u1 of curvedA (x=4) to u0 of curvedB (x=8)
    const blendG2 = unwrapNurbs(surfBlend(curvedA, "u1", curvedB, "u0", { continuity: "G2" }, tol));
    const cross3 = (a: Vec3, b: Vec3) =>
      v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
    const curvatureOf = (d1: Vec3, d2: Vec3) => {
      const c = cross3(d1, d2);
      const s = Math.hypot(d1.x, d1.y, d1.z);
      return Math.hypot(c.x, c.y, c.z) / (s * s * s);
    };

    const jetSurfA = surfaceJetAt(curvedA, 1 - 1e-4, 0.5);
    const jetBlendA = surfaceJetAt(blendG2, 0.5, 1e-4);
    const tA1 = Math.hypot(jetSurfA.du.x, jetSurfA.du.y, jetSurfA.du.z);
    const tB1 = Math.hypot(jetBlendA.dv.x, jetBlendA.dv.y, jetBlendA.dv.z);
    const tangentDot =
      (jetSurfA.du.x * jetBlendA.dv.x + jetSurfA.du.y * jetBlendA.dv.y + jetSurfA.du.z * jetBlendA.dv.z) /
      (tA1 * tB1);
    expect(tangentDot).toBeGreaterThan(0.999);
    expect(curvatureOf(jetBlendA.dv, jetBlendA.dvv)).toBeCloseTo(
      curvatureOf(jetSurfA.du, jetSurfA.duu),
      2,
    );
  });
});
