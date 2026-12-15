import { describe, expect, it } from "vitest";
import { makeCircle, makeLine, makePoint, makePolyline, type Entity, type LineEntity, type CircleEntity } from "../scene/entity";
import { pt } from "../geometry/vec";
import { solveConstraints } from "./solver";
import type { Constraint2D } from "./types";

const byId = (list: readonly Entity[]) => {
  const m = new Map(list.map((e) => [e.id, e]));
  return (id: string) => m.get(id);
};

describe("2D geometric & dimensional constraint solver", () => {
  it("solves a closed constrained rectangle to well-constrained (dof = 0) and flexes via parameterId", () => {
    // 4 slightly skewed lines forming a quad
    const l1 = makeLine("l1", pt(0, 0), pt(12, 1), "0");
    const l2 = makeLine("l2", pt(11, 2), pt(13, 14), "0");
    const l3 = makeLine("l3", pt(13, 14), pt(-1, 12), "0");
    const l4 = makeLine("l4", pt(-1, 12), pt(1, 0.5), "0");

    const constraints: Constraint2D[] = [
      { id: "c1", kind: "fix", point: { entityId: "l1", part: "start" }, x: 0, y: 0 },
      { id: "c2", kind: "coincident", a: { entityId: "l1", part: "end" }, b: { entityId: "l2", part: "start" } },
      { id: "c3", kind: "coincident", a: { entityId: "l2", part: "end" }, b: { entityId: "l3", part: "start" } },
      { id: "c4", kind: "coincident", a: { entityId: "l3", part: "end" }, b: { entityId: "l4", part: "start" } },
      { id: "c5", kind: "coincident", a: { entityId: "l4", part: "end" }, b: { entityId: "l1", part: "start" } },
      { id: "c6", kind: "horizontal", a: { entityId: "l1", part: "start" }, b: { entityId: "l1", part: "end" } },
      { id: "c7", kind: "vertical", a: { entityId: "l2", part: "start" }, b: { entityId: "l2", part: "end" } },
      { id: "c8", kind: "horizontal", a: { entityId: "l3", part: "start" }, b: { entityId: "l3", part: "end" } },
      { id: "c9", kind: "vertical", a: { entityId: "l4", part: "start" }, b: { entityId: "l4", part: "end" } },
      { id: "c10", kind: "dx", a: { entityId: "l1", part: "start" }, b: { entityId: "l1", part: "end" }, value: 100, parameterId: "p-w" },
      { id: "c11", kind: "dy", a: { entityId: "l2", part: "start" }, b: { entityId: "l2", part: "end" }, value: 50, parameterId: "p-h" },
    ];
    // Note: l4 vertical is implied by l1 horiz + l3 horiz + l2 vert + closed loop -> redundant!
    // Drop l4 vertical for minimal well-constrained set: 16 vars - (2+2+2+2+2 + 1+1+1 + 1+1) = 16 - 15 -> actually l4.start.x - l4.end.x is 0?
    // Wait: c2..c5 give 8 eqs, c1 gives 2 (10), c6(1), c7(1), c8(1), c10(1), c11(1) = 15 eqs; l4 vertical makes 16 eqs!
    //Wait: is l4 vertical independent? No! l1.start.x = 0 (c1), l1.end.x = 100 (c10), l2.end.x = 100 (c7), l3.end.x = free! So c9 (vertical l4: l4.start.x = l4.end.x = 0) IS independent!
    const res = solveConstraints(constraints, byId([l1, l2, l3, l4]));
    expect(res.ok).toBe(true);
    expect(res.diagnostics.status).toBe("well-constrained");
    expect(res.diagnostics.dof).toBe(0);
    expect(res.diagnostics.maxResidual).toBeLessThan(1e-8);

    const s2 = res.entities.get("l2") as LineEntity;
    const s3 = res.entities.get("l3") as LineEntity;
    expect(s2.a.x).toBeCloseTo(100, 6);
    expect(s2.b.y).toBeCloseTo(50, 6);
    expect(s3.b.x).toBeCloseTo(0, 6);
    expect(s3.b.y).toBeCloseTo(50, 6);

    // Flex parameters p-w -> 180, p-h -> 75
    const flexed = solveConstraints(constraints, byId([l1, l2, l3, l4]), {
      paramValues: { "p-w": 180, "p-h": 75 },
    });
    expect(flexed.ok).toBe(true);
    const f2 = flexed.entities.get("l2") as LineEntity;
    expect(f2.b.x).toBeCloseTo(180, 6);
    expect(f2.b.y).toBeCloseTo(75, 6);
  });

  it("solves a 3-4-5 right triangle linkage with perpendicular + distance constraints", () => {
    const base = makeLine("b", pt(0, 0), pt(3, 0), "0");
    const leg = makeLine("h", pt(3, 0), pt(2.5, 3), "0");
    const hyp = makeLine("hyp", pt(2.5, 3), pt(0, 0), "0");
    const constraints: Constraint2D[] = [
      { id: "1", kind: "fix", point: { entityId: "b", part: "start" }, x: 0, y: 0 },
      { id: "2", kind: "fix", point: { entityId: "b", part: "end" }, x: 3, y: 0 },
      { id: "3", kind: "coincident", a: { entityId: "b", part: "end" }, b: { entityId: "h", part: "start" } },
      { id: "4", kind: "coincident", a: { entityId: "h", part: "end" }, b: { entityId: "hyp", part: "start" } },
      { id: "5", kind: "coincident", a: { entityId: "hyp", part: "end" }, b: { entityId: "b", part: "start" } },
      { id: "6", kind: "perpendicular", lineA: "b", lineB: "h" },
      { id: "7", kind: "distance", a: { entityId: "hyp", part: "start" }, b: { entityId: "hyp", part: "end" }, value: 5 },
    ];
    const res = solveConstraints(constraints, byId([base, leg, hyp]));
    expect(res.ok).toBe(true);
    expect(res.diagnostics.dof).toBe(0);
    const solvedH = res.entities.get("h") as LineEntity;
    expect(solvedH.b.x).toBeCloseTo(3, 6);
    expect(solvedH.b.y).toBeCloseTo(4, 6);
  });

  it("handles parallel, collinear, equal, concentric, midpoint, tangent, symmetric, angle, radius", () => {
    const a = makeLine("a", pt(0, 0), pt(10, 0), "0");
    const b = makeLine("b", pt(0, 5), pt(8, 7), "0");
    const pMid = makePoint("pm", pt(1, 1), "0");
    const pSym = makePoint("ps", pt(3, -2), "0");
    const pSrc = makePoint("p0", pt(4, 4), "0");
    const c1 = makeCircle("c1", pt(5, 5), 2, "0");
    const c2 = makeCircle("c2", pt(6, 4), 1, "0");

    const list: Constraint2D[] = [
      { id: "g1", kind: "fix", point: { entityId: "a", part: "start" }, x: 0, y: 0 },
      { id: "g2", kind: "fix", point: { entityId: "a", part: "end" }, x: 10, y: 0 },
      { id: "g3", kind: "parallel", lineA: "a", lineB: "b" },
      { id: "g4", kind: "equal", a: "a", b: "b" },
      { id: "g5", kind: "midpoint", point: { entityId: "pm", part: "position" }, a: { entityId: "a", part: "start" }, b: { entityId: "a", part: "end" } },
      { id: "g6", kind: "fix", point: { entityId: "p0", part: "position" }, x: 4, y: 3 },
      { id: "g7", kind: "symmetric", a: { entityId: "p0", part: "position" }, b: { entityId: "ps", part: "position" }, axisLine: "a" },
      { id: "g8", kind: "concentric", a: "c1", b: "c2" },
      { id: "g9", kind: "radius", entityId: "c1", value: 3 },
      { id: "g10", kind: "equal", a: "c1", b: "c2" },
      { id: "g11", kind: "collinear", point: { entityId: "c1", part: "center" }, line: "b" },
    ];
    const res = solveConstraints(list, byId([a, b, pMid, pSym, pSrc, c1, c2]));
    expect(res.ok).toBe(true);
    const sb = res.entities.get("b") as LineEntity;
    expect(Math.hypot(sb.b.x - sb.a.x, sb.b.y - sb.a.y)).toBeCloseTo(10, 6);
    expect(sb.b.y).toBeCloseTo(sb.a.y, 6);
    const smid = res.entities.get("pm")!;
    if (smid.type === "point") expect(smid.at.x).toBeCloseTo(5, 6);
    const ssym = res.entities.get("ps")!;
    if (ssym.type === "point") {
      expect(ssym.at.x).toBeCloseTo(4, 6);
      expect(ssym.at.y).toBeCloseTo(-3, 6);
    }
    const sc2 = res.entities.get("c2") as CircleEntity;
    expect(sc2.radius).toBeCloseTo(3, 6);

    // Test line-circle tangent + angle separately
    const base = makeLine("base", pt(0, 0), pt(10, 0), "0");
    const diag = makeLine("diag", pt(0, 0), pt(8, 2), "0");
    const circ = makeCircle("circ", pt(5, 5), 2, "0");
    const res2 = solveConstraints(
      [
        { id: "t1", kind: "fix", point: { entityId: "base", part: "start" }, x: 0, y: 0 },
        { id: "t2", kind: "fix", point: { entityId: "base", part: "end" }, x: 10, y: 0 },
        { id: "t3", kind: "fix", point: { entityId: "diag", part: "start" }, x: 0, y: 0 },
        { id: "t4", kind: "angle", lineA: "base", lineB: "diag", value: Math.PI / 4 },
        { id: "t5", kind: "tangent", a: "base", b: "circ" },
        { id: "t6", kind: "radius", entityId: "circ", value: 2 },
      ],
      byId([base, diag, circ]),
    );
    expect(res2.ok).toBe(true);
    const sd = res2.entities.get("diag") as LineEntity;
    expect(Math.atan2(sd.b.y, sd.b.x)).toBeCloseTo(Math.PI / 4, 6);
    const sc = res2.entities.get("circ") as CircleEntity;
    expect(Math.abs(sc.center.y)).toBeCloseTo(2, 6);
  });

  it("supports soft drag target on an under-constrained linkage and polylines", () => {
    const poly = makePolyline(
      "poly",
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 10, y: 0, bulge: 0 },
      ],
      false,
      "0",
    );
    const res = solveConstraints(
      [
        { id: "p1", kind: "fix", point: { entityId: "poly", part: "vertex", index: 0 }, x: 0, y: 0 },
        { id: "p2", kind: "distance", a: { entityId: "poly", part: "vertex", index: 0 }, b: { entityId: "poly", part: "vertex", index: 1 }, value: 10 },
      ],
      byId([poly]),
      { drag: { ref: { entityId: "poly", part: "vertex", index: 1 }, target: pt(0, 12) } },
    );
    expect(res.ok).toBe(true);
    expect(res.diagnostics.status).toBe("under-constrained");
    expect(res.diagnostics.dof).toBe(1);
    const sp = res.entities.get("poly")!;
    if (sp.type === "polyline") {
      expect(sp.vertices[1]!.x).toBeCloseTo(0, 4);
      expect(sp.vertices[1]!.y).toBeCloseTo(10, 4);
    }
  });

  it("diagnoses redundant and conflicting/over-constrained systems cleanly", () => {
    const l = makeLine("l", pt(0, 0), pt(10, 0), "0");

    // Redundant: duplicate dx
    const red = solveConstraints(
      [
        { id: "f1", kind: "fix", point: { entityId: "l", part: "start" }, x: 0, y: 0 },
        { id: "h1", kind: "horizontal", a: { entityId: "l", part: "start" }, b: { entityId: "l", part: "end" } },
        { id: "d1", kind: "dx", a: { entityId: "l", part: "start" }, b: { entityId: "l", part: "end" }, value: 10 },
        { id: "d2", kind: "dx", a: { entityId: "l", part: "start" }, b: { entityId: "l", part: "end" }, value: 10 },
      ],
      byId([l]),
    );
    expect(red.ok).toBe(true);
    expect(red.diagnostics.status).toBe("redundant");
    expect(red.diagnostics.redundantIds).toEqual(["d2"]);

    // Conflicting: dx = 10 and dx = 20
    const bad = solveConstraints(
      [
        { id: "d1", kind: "dx", a: { entityId: "l", part: "start" }, b: { entityId: "l", part: "end" }, value: 10 },
        { id: "d2", kind: "dx", a: { entityId: "l", part: "start" }, b: { entityId: "l", part: "end" }, value: 20 },
      ],
      byId([l]),
    );
    expect(bad.ok).toBe(false);
    expect(bad.diagnostics.status).toBe("over-constrained");
    expect(bad.diagnostics.conflictingIds).toEqual(["d1", "d2"]);
    expect(bad.entities.size).toBe(0);
  });
});
