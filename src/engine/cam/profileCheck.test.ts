import { describe, expect, it } from "vitest";
import type { BlockDefinition } from "../scene/block";
import { makeBlockRefFields } from "../scene/block";
import {
  DEFAULT_APPEARANCE,
  makeArc,
  makeCircle,
  makeLine,
  makePoint,
  makePolyline,
  makeText,
  type Entity,
  type PolyVertex,
} from "../scene/entity";
import { checkProfiles, type ProfileLookups } from "./profileCheck";

/**
 * CAM S1's profile check (`docs/internal/CAM_SCOPE.md` §3), one detector per block.
 *
 * ⚠ **Every fixture is built to DISTINGUISH.** A lone square is a part under the
 * right nesting rule and under "everything is a part"; a lone circle is closed
 * under an exact arc and under its chord polygon. So each rule is asked a
 * question only it answers the right way: a hole inside a part, an island inside
 * the hole, an area that only an exact arc gets right, a gap of a known size, a
 * faceted circle beside a true one.
 */

const NONE: ProfileLookups = { block: () => undefined, arrayItems: () => [] };
const check = (es: Entity[], lookups: ProfileLookups = NONE) => checkProfiles(es, lookups);

const v = (x: number, y: number, bulge = 0): PolyVertex => ({ x, y, bulge });
/** An axis-aligned square, anticlockwise from its lower-left corner. */
const square = (id: string, x: number, y: number, s: number, cw = false): Entity => {
  const pts = [v(x, y), v(x + s, y), v(x + s, y + s), v(x, y + s)];
  return makePolyline(id, cw ? pts.reverse() : pts, true, "0");
};
/** A regular polygon of `n` sides as a closed polyline — a circle, faceted. */
const ngon = (id: string, n: number, r: number, cx = 0, cy = 0): Entity =>
  makePolyline(
    id,
    Array.from({ length: n }, (_, i) =>
      v(cx + r * Math.cos((2 * Math.PI * i) / n), cy + r * Math.sin((2 * Math.PI * i) / n)),
    ),
    true,
    "0",
  );
const line = (id: string, ax: number, ay: number, bx: number, by: number): Entity =>
  makeLine(id, { x: ax, y: ay }, { x: bx, y: by }, "0");

describe("nesting: part or hole by depth", () => {
  it("a circle inside a square is a HOLE, and the square a part", () => {
    const r = check([square("sq", 0, 0, 20), makeCircle("c", { x: 10, y: 10 }, 4, "0")]);
    expect(r.contours).toHaveLength(2);
    const sq = r.contours.find((c) => c.pieces[0].entityId === "sq")!;
    const hole = r.contours.find((c) => c.pieces[0].entityId === "c")!;
    expect(sq.role).toBe("part");
    expect(sq.depth).toBe(0);
    expect(hole.role, "a lone square passes under 'everything is a part'; this cannot").toBe("hole");
    expect(hole.depth).toBe(1);
    expect(hole.parent).toBe(r.contours.indexOf(sq));
  });

  it("an island inside the hole is a PART again — parity, not 'inside anything'", () => {
    const r = check([
      square("outer", 0, 0, 40),
      square("hole", 10, 10, 20),
      makeCircle("island", { x: 20, y: 20 }, 3, "0"),
    ]);
    const role = (id: string) => r.contours.find((c) => c.pieces[0].entityId === id)!;
    expect(role("outer").role).toBe("part");
    expect(role("hole").role).toBe("hole");
    expect(role("island").depth).toBe(2);
    expect(role("island").role, "depth 2 is material").toBe("part");
    expect(role("island").parent, "the innermost encloser, not the outer part").toBe(
      r.contours.indexOf(role("hole")),
    );
  });

  /**
   * ⚠ A duplicate is not a hole in its twin. Each contour's probe point lies ON
   * the other's boundary, where a ray cast may answer either way, so enclosing
   * also requires being LARGER — otherwise a drawing with a doubled outline
   * would report half its parts as holes, on top of the overlap.
   */
  it("two identical outlines are both parts, not a part and its hole", () => {
    for (const pair of [
      [square("a", 0, 0, 10), square("b", 0, 0, 10)],
      [square("a", 0, 0, 10), square("b", 0, 0, 10, true)],
      [makeCircle("a", { x: 0, y: 0 }, 5, "0"), makeCircle("b", { x: 0, y: 0 }, 5, "0")],
    ]) {
      const r = check(pair);
      expect(r.contours.map((c) => c.role)).toEqual(["part", "part"]);
      expect(r.overlaps.length).toBeGreaterThan(0);
    }
  });

  it("two separate parts side by side are both depth 0", () => {
    const r = check([square("a", 0, 0, 10), square("b", 20, 0, 10)]);
    expect(r.contours.map((c) => c.role)).toEqual(["part", "part"]);
  });
});

describe("direction against CAM_SCOPE's ruling — parts anticlockwise, holes clockwise", () => {
  it("reads the sense from the exact area, arcs included", () => {
    const r = check([square("cw", 0, 0, 20, true), makeCircle("c", { x: 10, y: 10 }, 4, "0")]);
    const part = r.contours.find((c) => c.pieces[0].entityId === "cw")!;
    const hole = r.contours.find((c) => c.pieces[0].entityId === "c")!;
    expect(part.direction).toBe("cw");
    expect(part.area).toBeCloseTo(-400, 9);
    expect(part.againstConvention, "a clockwise part runs against the ruling").toBe(true);
    // A circle is written as two anticlockwise halves, so as a HOLE it is wrong.
    expect(hole.direction).toBe("ccw");
    expect(hole.area).toBeCloseTo(Math.PI * 16, 9);
    expect(hole.againstConvention).toBe(true);
  });

  it("a part drawn anticlockwise with a clockwise hole is not flagged", () => {
    const hole: Entity = makePolyline("h", [v(5, 5, -1), v(15, 5, -1)], true, "0");
    const r = check([square("p", 0, 0, 20), hole]);
    expect(r.contours.map((c) => c.againstConvention)).toEqual([false, false]);
    expect(r.contours[1].area, "a two-vertex bulged circle, exact").toBeCloseTo(-Math.PI * 25, 9);
  });
});

describe("chaining loose objects into contours", () => {
  it("four LINEs drawn in mixed directions close into one contour", () => {
    const r = check([
      line("a", 0, 0, 10, 0),
      line("b", 10, 10, 10, 0), // backwards
      line("c", 10, 10, 0, 10),
      line("d", 0, 0, 0, 10), // backwards
    ]);
    expect(r.open).toHaveLength(0);
    expect(r.contours).toHaveLength(1);
    expect(r.contours[0].pieces).toHaveLength(4);
    expect(Math.abs(r.contours[0].area)).toBeCloseTo(100, 9);
    // Each piece starts where the previous ended.
    const ps = r.contours[0].pieces;
    ps.forEach((p, i) => {
      const next = ps[(i + 1) % ps.length];
      expect(p.end.x).toBeCloseTo(next.start.x, 9);
      expect(p.end.y).toBeCloseTo(next.start.y, 9);
    });
    expect(ps.filter((p) => p.reversed).length, "two lines are walked backwards").toBe(2);
  });

  it("an ARC keeps its curve — a D shape's area is a half disc, which a chord makes zero", () => {
    const r = check([
      line("base", 0, 0, 10, 0),
      makeArc("top", { center: { x: 5, y: 0 }, radius: 5, startAngle: 0, endAngle: Math.PI }, "0"),
    ]);
    expect(r.contours).toHaveLength(1);
    expect(r.contours[0].exact).toBe(true);
    expect(Math.abs(r.contours[0].area)).toBeCloseTo((Math.PI * 25) / 2, 9);
    expect(r.contours[0].pieces.find((p) => p.entityId === "top")!.bulge).not.toBe(0);
  });
});

describe("open chains: the gap is NAMED", () => {
  const openSquare = (k: number, ox = 0, oy = 0) => [
    line("a", ox, oy, ox + 10 * k, oy),
    line("b", ox + 10 * k, oy, ox + 10 * k, oy + 10 * k),
    line("c", ox + 10 * k, oy + 10 * k, ox, oy + 10 * k),
    line("d", ox, oy + 10 * k, ox, oy + 0.25 * k),
  ];

  it("measures the gap to its known size, and says where both ends are", () => {
    const r = check(openSquare(1));
    expect(r.contours).toHaveLength(0);
    expect(r.open).toHaveLength(1);
    const c = r.open[0];
    expect(c.gap).toBeCloseTo(0.25, 12);
    const ends = [c.start.at, c.end.at].sort((p, q) => p.y - q.y);
    expect(ends[0]).toEqual({ x: 0, y: 0 });
    expect(ends[1]).toEqual({ x: 0, y: 0.25 });
    expect(c.start.kind).toBe("loose");
    expect(c.end.kind).toBe("loose");
    expect(c.start.nearest?.distance, "its own other end is the nearest").toBeCloseTo(0.25, 12);
  });

  it("names the nearest loose end on ANOTHER chain — S3's bridge candidate", () => {
    const r = check([line("l1", 0, 0, 10, 0), line("l2", 10.1, 0, 20, 0)]);
    expect(r.open).toHaveLength(2);
    const l1 = r.open.find((c) => c.pieces[0].entityId === "l1")!;
    const toward = [l1.start, l1.end].find((e) => e.at.x === 10)!;
    expect(toward.nearest?.distance).toBeCloseTo(0.1, 12);
    expect(toward.nearest?.path).toBe(r.open.indexOf(r.open.find((c) => c.pieces[0].entityId === "l2")!));
  });

  it("three ends at one point are a BRANCH, and the chain stops there", () => {
    const r = check([line("a", 0, 0, 10, 0), line("b", 10, 0, 20, 0), line("c", 10, 0, 10, 10)]);
    expect(r.branches).toEqual([{ at: { x: 10, y: 0 }, ends: 3 }]);
    expect(r.open).toHaveLength(3);
    expect(r.open.every((c) => [c.start.kind, c.end.kind].includes("branch"))).toBe(true);
    expect(r.crossings, "three chains ENDING at one point meet there; none crosses").toHaveLength(0);
  });

  it("a line ending on the middle of another is reported where it meets it", () => {
    const r = check([line("a", 0, 0, 10, 0), line("t", 5, 0, 5, 8)]);
    expect(r.crossings).toHaveLength(1);
    expect(r.crossings[0].at.x).toBeCloseTo(5, 9);
    expect(r.crossings[0].at.y).toBeCloseTo(0, 9);
  });
});

/**
 * ⚠⚠ **The tolerance has a unit, and these pin that it is the SELECTION's.**
 * Draft stores unitless coordinates; an absolute `meet` would close a real gap
 * on a small part and open a spurious one on a large drawing. Both directions.
 */
describe("the meet tolerance is relative to the selection's extent", () => {
  it("a 1e-7 gap on a part 1e-4 across (a micro part in metres) is still a gap", () => {
    const k = 1e-5;
    const r = check([
      line("a", 0, 0, 10 * k, 0),
      line("b", 10 * k, 0, 10 * k, 10 * k),
      line("c", 10 * k, 10 * k, 0, 10 * k),
      line("d", 0, 10 * k, 0, 1e-7),
    ]);
    expect(r.contours, "an absolute 1e-6 would have closed this").toHaveLength(0);
    expect(r.open[0].gap).toBeCloseTo(1e-7, 18);
  });

  it("a 1e-5 discrepancy on a drawing 1e7 across is the same point", () => {
    const k = 1e6;
    const r = check([
      line("a", 0, 0, 10 * k, 0),
      line("b", 10 * k, 0, 10 * k, 10 * k),
      line("c", 10 * k, 10 * k, 0, 10 * k),
      line("d", 0, 10 * k, 1e-5, 0),
    ]);
    expect(r.open, "an absolute 1e-6 would have reported a 1e-5 gap here").toHaveLength(0);
    expect(r.contours).toHaveLength(1);
  });

  it("the same gap scaled with its part gets the same verdict", () => {
    for (const k of [1e-3, 1, 1e3]) {
      const r = check([
        line("a", 0, 0, 10 * k, 0),
        line("b", 10 * k, 0, 10 * k, 10 * k),
        line("c", 10 * k, 10 * k, 0, 10 * k),
        line("d", 0, 10 * k, 0, 0.25 * k),
      ]);
      expect(r.open, `scale ${k}`).toHaveLength(1);
      expect(r.open[0].gap / k, `scale ${k}`).toBeCloseTo(0.25, 9);
    }
  });
});

describe("duplicates and overlaps", () => {
  it("two identical circles overlap; two concentric ones half a unit apart do not", () => {
    const dup = check([makeCircle("a", { x: 0, y: 0 }, 5, "0"), makeCircle("b", { x: 0, y: 0 }, 5, "0")]);
    expect(dup.overlaps.length).toBeGreaterThan(0);
    const apart = check([makeCircle("a", { x: 0, y: 0 }, 5, "0"), makeCircle("b", { x: 0, y: 0 }, 5.5, "0")]);
    expect(apart.overlaps).toHaveLength(0);
  });

  /**
   * ⚠⚠ The case `curvesRunTogether` alone misses: a line samples to its two
   * ends, so two lines overlapping by half each have one end on the other and
   * the run is a single point. Measured `false` for `0→10` against `5→15`.
   */
  it("two lines overlapping by HALF are an overlap, named where they overlap", () => {
    const r = check([line("a", 0, 0, 10, 0), line("b", 5, 0, 15, 0)]);
    expect(r.overlaps).toHaveLength(1);
    expect(r.overlaps[0].at.x).toBeCloseTo(7.5, 9);
  });

  it("two lines meeting end to end are a joint, not an overlap", () => {
    expect(check([line("a", 0, 0, 10, 0), line("b", 10, 0, 20, 0)]).overlaps).toHaveLength(0);
  });

  it("a line lying on a square's edge is an overlap", () => {
    const r = check([square("sq", 0, 0, 10), line("l", 2, 0, 8, 0)]);
    expect(r.overlaps).toHaveLength(1);
    expect(r.overlaps[0].at.y).toBeCloseTo(0, 9);
  });
});

describe("crossings", () => {
  it("a bowtie crosses itself once, at its middle", () => {
    const bow = makePolyline("bow", [v(0, 0), v(10, 10), v(10, 0), v(0, 10)], true, "0");
    const r = check([bow]);
    expect(r.contours[0].selfCrossings).toHaveLength(1);
    expect(r.contours[0].selfCrossings[0].x).toBeCloseTo(5, 9);
    expect(r.contours[0].selfCrossings[0].y).toBeCloseTo(5, 9);
  });

  it("two squares that overlap cross each other twice; nested ones never", () => {
    const r = check([square("a", 0, 0, 10), square("b", 5, 5, 10)]);
    expect(r.crossings).toHaveLength(2);
    expect(check([square("a", 0, 0, 10), square("b", 2, 2, 5)]).crossings).toHaveLength(0);
  });

  it("a square is not reported crossing itself at its corners", () => {
    const r = check([square("a", 0, 0, 10)]);
    expect(r.contours[0].selfCrossings).toHaveLength(0);
    expect(r.crossings).toHaveLength(0);
  });
});

describe("faceted curves", () => {
  it("a sixteen-sided polygon — BOUNDARY's circle — is reported with its radius", () => {
    const r = check([ngon("f", 16, 10, 3, 4)]);
    expect(r.facets).toHaveLength(1);
    expect(r.facets[0].spans).toBe(16);
    expect(r.facets[0].radius).toBeCloseTo(10, 9);
    expect(r.facets[0].center.x).toBeCloseTo(3, 9);
    expect(r.facets[0].center.y).toBeCloseTo(4, 9);
  });

  it("a TRUE circle of the same size is not", () => {
    expect(check([makeCircle("c", { x: 3, y: 4 }, 10, "0")]).facets).toHaveLength(0);
  });

  it("an octagon and a hexagon are shapes, not facets", () => {
    expect(check([ngon("o", 8, 10)]).facets).toHaveLength(0);
    expect(check([ngon("h", 6, 10)]).facets).toHaveLength(0);
  });

  it("a faceted fillet between two straight edges is found as ONE run of its facets", () => {
    // A quarter circle of radius 5 about (10,5), in six equal chords, between a
    // bottom edge and a right edge — the edges are straight, but their lengths
    // differ from the facets', so they stay out of the run.
    const arc: PolyVertex[] = [];
    for (let i = 0; i <= 6; i++) {
      const a = -Math.PI / 2 + ((Math.PI / 2) * i) / 6;
      arc.push(v(10 + 5 * Math.cos(a), 5 + 5 * Math.sin(a)));
    }
    const pl = makePolyline("f", [v(0, 0), ...arc, v(15, 20)], false, "0");
    const r = check([pl]);
    expect(r.facets).toHaveLength(1);
    expect(r.facets[0].spans).toBe(6);
    expect(r.facets[0].radius).toBeCloseTo(5, 9);
  });

  it("chords of UNEQUAL length are not reported — the stated limit, pinned", () => {
    const pts: PolyVertex[] = [0, 0.1, 0.3, 0.6, 1.0, 1.5].map((a) => v(10 * Math.cos(a), 10 * Math.sin(a)));
    expect(check([makePolyline("u", pts, false, "0")]).facets).toHaveLength(0);
  });
});

describe("what it did NOT examine is named, never skipped", () => {
  it("text and points are named as not linework, by selected id", () => {
    const r = check([
      square("sq", 0, 0, 10),
      makeText("t", { x: 1, y: 1 }, "PART 7", 1, "0"),
      makePoint("p", { x: 2, y: 2 }, "0"),
    ]);
    const types = r.unexamined.map((u) => `${u.reason}:${u.type}:${u.ids.join()}`).sort();
    expect(types).toEqual(["notLinework:point:p", "notLinework:text:t"]);
    expect(r.contours).toHaveLength(1);
  });

  it("a circle drawn on another plane is named, not flattened onto the sheet", () => {
    const wall: Entity = { ...makeCircle("w", { x: 0, y: 0 }, 5, "0"), normal: { x: 1, y: 0, z: 0 } };
    const r = check([wall]);
    expect(r.contours).toHaveLength(0);
    expect(r.unexamined).toEqual([{ reason: "offPlane", type: "circle", ids: ["w"], count: 1 }]);
  });

  it("a zero-length line is named as degenerate", () => {
    const r = check([line("z", 3, 3, 3, 3)]);
    expect(r.open).toHaveLength(0);
    expect(r.unexamined).toEqual([{ reason: "degenerate", type: "line", ids: ["z"], count: 1 }]);
  });
});

describe("block references are looked inside", () => {
  const def: BlockDefinition = {
    id: "bolt",
    name: "BOLT",
    basePoint: { x: 0, y: 0 },
    entities: [makeCircle("inner", { x: 0, y: 0 }, 3, "0"), makeText("tag", { x: 0, y: 0 }, "M6", 1, "0")],
  } as BlockDefinition;
  const lookups: ProfileLookups = { block: (id) => (id === "bolt" ? def : undefined), arrayItems: () => [] };
  const ref = (id: string, scale: number | { x: number; y: number }, definition = "bolt"): Entity =>
    ({
      id,
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields(definition, { x: 10, y: 10 }, { scale }),
    }) as Entity;

  it("a bolt-hole block inside a plate is a HOLE at its placed size", () => {
    const r = check([square("plate", 0, 0, 20), ref("r", 2)], lookups);
    const hole = r.contours.find((c) => c.pieces[0].entityId === "r")!;
    expect(hole.role).toBe("hole");
    expect(Math.abs(hole.area), "scale 2 → radius 6").toBeCloseTo(Math.PI * 36, 9);
    // The tag inside the block is named against the REFERENCE that was selected.
    expect(r.unexamined).toEqual([{ reason: "notLinework", type: "text", ids: ["r"], count: 1 }]);
  });

  it("⚠⚠ a NON-UNIFORMLY scaled reference is EXAMINED, at the shape it draws", () => {
    // This was named and skipped while the block walk drew `{x:2, y:1}` as a
    // uniform 2 — a circle of radius 6. It draws the ELLIPSE now (6 by 3), so the
    // check can look: area π·6·3, where the old wrong shape was π·36.
    const r = check([square("plate", 0, 0, 40), ref("r", { x: 2, y: 1 })], lookups);
    expect(r.contours).toHaveLength(2);
    const hole = r.contours.find((c) => c.pieces[0].entityId === "r")!;
    expect(hole.role).toBe("hole");
    expect(Math.abs(hole.area) / (Math.PI * 18)).toBeCloseTo(1, 3);
    expect(r.unexamined).toEqual([{ reason: "notLinework", type: "text", ids: ["r"], count: 1 }]);
  });

  it("⚠ a stretched reference holding what a stretch only APPROXIMATES is still named", () => {
    // A REGION's arc cannot become an elliptical arc — its loops are bulges — so
    // under a stretch it is tessellated (`placedExactly`). A check that cut the
    // facets would be cutting something the drafter did not draw.
    const round = {
      id: "disc",
      type: "region",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      loops: [[{ x: -3, y: 0, bulge: 1 }, { x: 3, y: 0, bulge: 1 }]],
    } as Entity;
    const slot = { id: "slot", name: "SLOT", basePoint: { x: 0, y: 0 }, entities: [round] } as BlockDefinition;
    const both: ProfileLookups = { block: (id) => (id === "slot" ? slot : def), arrayItems: () => [] };
    const stretched = check([ref("r", { x: 2, y: 1 }, "slot")], both);
    expect(stretched.unexamined).toEqual([{ reason: "nonUniformScale", type: "blockref", ids: ["r"], count: 1 }]);
    // ⚠ Non-vacuity: the same block at a UNIFORM scale is examined.
    expect(check([ref("u", 2, "slot")], both).unexamined).toEqual([]);
  });

  it("a mirrored reference (-1, 1) is uniform and IS examined", () => {
    const r = check([square("plate", 0, 0, 40), ref("r", { x: -1, y: 1 })], lookups);
    expect(r.contours).toHaveLength(2);
  });

  it("a reference to a missing definition is named", () => {
    const r = check([ref("r", 1, "gone")], lookups);
    expect(r.unexamined).toEqual([{ reason: "missingDefinition", type: "blockref", ids: ["r"], count: 1 }]);
  });
});

describe("it changes nothing", () => {
  it("leaves its input entities exactly as they were", () => {
    const es = [square("a", 0, 0, 10, true), line("l", 0, 0, 5, 5), makeCircle("c", { x: 5, y: 5 }, 2, "0")];
    const before = JSON.stringify(es);
    check(es);
    expect(JSON.stringify(es)).toBe(before);
  });
});
