import { describe, expect, it } from "vitest";
import { clipToBox, closestOnXLine, crossesBox, distanceTo, offsetXLine } from "./xline";
import { trimEntity, extendEntity } from "./trim";
import {
  entityBounds,
  flatten,
  gripPoints,
  intersectsBox,
  makeCircle,
  makeLine,
  type Entity,
  type XLineEntity,
} from "../scene/entity";
import { Drawing } from "../scene/drawing";
import { pt } from "./vec";

/**
 * Construction lines (spec.md §5.9).
 *
 * Every test here is really about the INFINITE EXTENT, because that is the only
 * thing an xline has that a line does not: what its bounds are, what it draws,
 * what it can be clicked by, and what happens when it is cut.
 */

const L = "0";
const xline = (over: Partial<XLineEntity> = {}): XLineEntity => ({
  id: "x",
  type: "xline",
  at: pt(0, 0),
  dir: pt(1, 0),
  layerId: L,
  color: "ByLayer",
  lineweight: "ByLayer",
  linetype: "ByLayer",
  ...over,
});

const ray = (over: Partial<XLineEntity> = {}) => xline({ ray: true, ...over });

describe("the infinite extent", () => {
  it("bounds an XLINE as infinite in every direction", () => {
    // Not a large finite box: that is a lie a drafter can zoom past, and the
    // R-tree treating it as a candidate everywhere is CORRECT — an infinite line
    // may cross any box, and the narrow phase rejects.
    const b = entityBounds(xline({ dir: pt(0.6, 0.8) }));
    expect(b).toEqual({
      minX: -Infinity,
      minY: -Infinity,
      maxX: Infinity,
      maxY: Infinity,
    });
  });

  it("bounds a RAY as a half-plane, closed behind its start", () => {
    // Pointing up and to the right: unbounded that way, and stopping at the
    // start in the other.
    const b = entityBounds(ray({ at: pt(3, 4), dir: pt(0.6, 0.8) }));
    expect(b.minX).toBe(3);
    expect(b.maxX).toBe(Infinity);
    expect(b.minY).toBe(4);
    expect(b.maxY).toBe(Infinity);
  });

  it("bounds an AXIS-PARALLEL ray to a strip, not a quadrant", () => {
    // A horizontal ray has no extent in Y at all, and a quadrant would claim
    // half the drawing.
    const b = entityBounds(ray({ at: pt(3, 4), dir: pt(-1, 0) }));
    expect(b.minY).toBe(4);
    expect(b.maxY).toBe(4);
    expect(b.minX).toBe(-Infinity);
    expect(b.maxX).toBe(3);
  });

  it("has ONE grip, its through point", () => {
    // A second grip would have to sit at some arbitrary distance along an
    // infinite line — a position invented by the renderer rather than a point
    // the drafter made (§5.9).
    expect(gripPoints(xline({ at: pt(3, 4) }))).toEqual([pt(3, 4)]);
  });

  it("is EXCLUDED from ZOOM EXTENTS", () => {
    // §5.9. An infinite line has no extent to zoom to, and including one would
    // poison everything derived from the extents — the pick tolerance included.
    const d = new Drawing("d", "D");
    d.add(makeLine("l", pt(0, 0), pt(10, 5), L));
    d.add(xline({ dir: pt(0.6, 0.8) }));
    expect(d.extents()).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 5 });

    // And through the SPACE's own extents, which is a second implementation
    // with its own callers — MVIEW fits a new viewport with it and the DXF
    // header writes it, and an infinite one there is a sheet that cannot be
    // laid out and a file that cannot be opened.
    const hooks = {
      selectable: () => true,
      visible: () => true,
      hits: () => false,
      touches: () => false,
    };
    expect(d.modelSpace().extents(hooks)).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 5 });
  });

  it("draws NOTHING through flatten", () => {
    // `flatten` answers "what path does this draw", and every consumer of it —
    // trim, fillet, join, the 3D pane, the hatch walker — would otherwise take a
    // clipped stand-in for the real geometry and give an answer that depends on
    // where the camera happened to be.
    expect(flatten(xline(), 0.01)).toEqual([]);
  });
});

describe("clipping, which is what actually gets drawn", () => {
  const box = { minX: -10, minY: -10, maxX: 10, maxY: 10 };

  it("cuts an xline to the box it crosses", () => {
    const seg = clipToBox(xline({ at: pt(0, 5) }), box)!;
    expect(seg[0]).toEqual(pt(-10, 5));
    expect(seg[1]).toEqual(pt(10, 5));
  });

  it("starts a RAY at its own start when that is inside", () => {
    const seg = clipToBox(ray({ at: pt(2, 0) }), box)!;
    expect(seg[0]).toEqual(pt(2, 0));
    expect(seg[1]).toEqual(pt(10, 0));
  });

  it("misses a box the line does not reach", () => {
    expect(clipToBox(xline({ at: pt(0, 50) }), box)).toBeNull();
    expect(crossesBox(xline({ at: pt(0, 50) }), box)).toBe(false);
    // And a RAY pointing away from the box misses it even though the LINE
    // through it would not.
    expect(clipToBox(ray({ at: pt(20, 0), dir: pt(1, 0) }), box)).toBeNull();
  });

  it("handles a line PARALLEL to the box edges without a special case", () => {
    // The slab method's degenerate axis. Clipping edge by edge needs a branch
    // here and gets it wrong when the line lies exactly on an edge.
    expect(clipToBox(xline({ at: pt(0, 10) }), box)).not.toBeNull();
    expect(clipToBox(xline({ at: pt(0, 10.001) }), box)).toBeNull();
  });

  it("is what the marquee tests, since the bounds cannot be", () => {
    // An xline's box is infinite, so a bounds-level crossing test would catch
    // every marquee anywhere in the drawing.
    expect(intersectsBox(xline({ at: pt(0, 5) }), box)).toBe(true);
    expect(intersectsBox(xline({ at: pt(0, 50) }), box)).toBe(false);
  });
});

describe("the nearest point, which is where a snap lands", () => {
  it("is the perpendicular foot on an xline", () => {
    expect(closestOnXLine(xline(), pt(4, 7))).toEqual(pt(4, 0));
    expect(distanceTo(xline(), pt(4, 7))).toBe(7);
  });

  it("is a RAY's START when the point is behind it", () => {
    // The same rule a segment follows at its ends, and what keeps the marker on
    // geometry that exists (§2.5).
    const r = ray({ at: pt(0, 0), dir: pt(1, 0) });
    expect(closestOnXLine(r, pt(-5, 0))).toEqual(pt(0, 0));
    expect(distanceTo(r, pt(-3, 4))).toBe(5);
    // Ahead of the start it is the foot, as usual.
    expect(closestOnXLine(r, pt(5, 3))).toEqual(pt(5, 0));
  });
});

describe("OFFSET gives a parallel construction line", () => {
  it("moves to the side the pick is on, and stays the same type", () => {
    const up = offsetXLine(xline(), 3, pt(0, 10))!;
    expect(up.at.y).toBeCloseTo(3, 9);
    const down = offsetXLine(xline(), 3, pt(0, -10))!;
    expect(down.at.y).toBeCloseTo(-3, 9);
    // No radius to collapse through: an offset construction line is always a
    // construction line, however far it goes.
    expect(offsetXLine(xline(), 1e6, pt(0, 1))!.at.y).toBeCloseTo(1e6, 3);
  });

  it("refuses a pick with no side", () => {
    expect(offsetXLine(xline(), 3, pt(5, 0))).toBeNull();
  });
});

describe("TRIM changes its TYPE, which §5.9 decided deliberately", () => {
  const cutters: Entity[] = [
    makeLine("c1", pt(-5, -5), pt(-5, 5), L),
    makeLine("c2", pt(5, -5), pt(5, 5), L),
  ];
  const nextId = () => "new";

  it("cuts an XLINE to a RAY, pointing away from the cut", () => {
    // Clicked past the last cutter: that tail goes, and what is left runs from
    // the cut back the way it came.
    const r = trimEntity(xline(), cutters, pt(20, 0), nextId);
    expect(r.kind).toBe("modified");
    if (r.kind !== "modified") return;
    const out = r.entity as XLineEntity;
    expect(out.type).toBe("xline");
    expect(out.ray).toBe(true);
    expect(out.at.x).toBeCloseTo(5, 9);
    expect(out.dir.x).toBeCloseTo(-1, 9);
  });

  it("cuts an XLINE to a RAY pointing FORWARD when the head goes", () => {
    // The other single-cut branch: clicked before every cutter, so what is left
    // starts at the first crossing and runs the way it always did.
    const r = trimEntity(xline(), cutters, pt(-20, 0), nextId);
    expect(r.kind).toBe("modified");
    if (r.kind !== "modified") return;
    const out = r.entity as XLineEntity;
    expect(out.ray).toBe(true);
    expect(out.at.x).toBeCloseTo(-5, 9);
    expect(out.dir.x).toBeCloseTo(1, 9);
  });

  it("cuts an XLINE in the MIDDLE into two rays facing apart", () => {
    const r = trimEntity(xline(), cutters, pt(0, 0), nextId);
    expect(r.kind).toBe("split");
    if (r.kind !== "split") return;
    const [back, forward] = r.pieces as XLineEntity[];
    expect(back.ray).toBe(true);
    expect(forward.ray).toBe(true);
    expect(back.at.x).toBeCloseTo(-5, 9);
    expect(back.dir.x).toBeCloseTo(-1, 9);
    expect(forward.at.x).toBeCloseTo(5, 9);
    expect(forward.dir.x).toBeCloseTo(1, 9);
  });

  it("cuts a RAY to a finite LINE when the far side goes", () => {
    // A ray cut once past everything is bounded at both ends, which is a LINE —
    // the second step of §5.9's chain, and the point at which the construction
    // line has become drawing content.
    const r = trimEntity(ray({ at: pt(-20, 0) }), cutters, pt(20, 0), nextId);
    expect(r.kind).toBe("modified");
    if (r.kind !== "modified") return;
    expect(r.entity.type).toBe("line");
    if (r.entity.type !== "line") return;
    expect(r.entity.a).toEqual(pt(-20, 0));
    expect(r.entity.b.x).toBeCloseTo(5, 9);
    // And it kept everything that was not geometry.
    expect(r.entity.layerId).toBe(L);
    expect("dir" in r.entity).toBe(false);
  });

  it("keeps a RAY a ray when the head goes", () => {
    const r = trimEntity(ray({ at: pt(-20, 0) }), cutters, pt(-10, 0), nextId);
    expect(r.kind).toBe("modified");
    if (r.kind !== "modified") return;
    const out = r.entity as XLineEntity;
    expect(out.type).toBe("xline");
    expect(out.ray).toBe(true);
    expect(out.at.x).toBeCloseTo(-5, 9);
  });

  it("ignores a cutter BEHIND a ray's start", () => {
    // The cutter is on the line but not on the ray, so it cuts nothing — the
    // same reason a segment is not cut by a crossing beyond its end.
    const behind: Entity[] = [makeLine("b", pt(-30, -5), pt(-30, 5), L)];
    const r = trimEntity(ray({ at: pt(0, 0) }), behind, pt(20, 0), nextId);
    expect(r.kind).toBe("none");
    // And with a cutter AHEAD as well, only the one ahead is used.
    const both = [...behind, makeLine("a", pt(10, -5), pt(10, 5), L)];
    const cut = trimEntity(ray({ at: pt(0, 0) }), both, pt(20, 0), nextId);
    expect(cut.kind).toBe("modified");
    if (cut.kind !== "modified") return;
    expect(cut.entity.type).toBe("line");
    if (cut.entity.type !== "line") return;
    expect(cut.entity.b.x).toBeCloseTo(10, 9);
  });

  it("says so when nothing crosses it", () => {
    const r = trimEntity(xline({ at: pt(0, 40) }), cutters, pt(0, 40), nextId);
    expect(r.kind).toBe("none");
    if (r.kind !== "none") return;
    expect(r.reason).toMatch(/Nothing crosses/);
  });

  it("cuts against a CIRCLE as readily as a line", () => {
    const r = trimEntity(xline(), [makeCircle("c", pt(0, 0), 4, L)], pt(20, 0), nextId);
    expect(r.kind).toBe("modified");
    if (r.kind !== "modified") return;
    expect((r.entity as XLineEntity).at.x).toBeCloseTo(4, 9);
  });
});

describe("EXTEND", () => {
  const behind: Entity[] = [makeLine("c", pt(-8, -5), pt(-8, 5), L)];

  it("pushes a RAY's start back to what is behind it", () => {
    const r = extendEntity(ray({ at: pt(0, 0) }), behind, pt(0, 0));
    expect(r.kind).toBe("modified");
    if (r.kind !== "modified") return;
    expect((r.entity as XLineEntity).at.x).toBeCloseTo(-8, 9);
    // Still a ray: it gained length, not an end.
    expect((r.entity as XLineEntity).ray).toBe(true);
  });

  it("stops at the NEAREST crossing behind, not the farthest", () => {
    // The same rule a line's extension follows: an extension stops at the first
    // thing it meets, or every EXTEND would leap to the far side of the drawing.
    const two: Entity[] = [
      makeLine("far", pt(-40, -5), pt(-40, 5), L),
      makeLine("near", pt(-8, -5), pt(-8, 5), L),
    ];
    const r = extendEntity(ray({ at: pt(0, 0) }), two, pt(0, 0));
    expect(r.kind).toBe("modified");
    if (r.kind !== "modified") return;
    expect((r.entity as XLineEntity).at.x).toBeCloseTo(-8, 9);
  });

  it("refuses an XLINE, which is already everywhere", () => {
    const r = extendEntity(xline(), behind, pt(0, 0));
    expect(r.kind).toBe("none");
    if (r.kind !== "none") return;
    expect(r.reason).toMatch(/already infinite/);
  });

  it("says so when there is nothing behind the ray", () => {
    const r = extendEntity(ray({ at: pt(-20, 0) }), behind, pt(-20, 0));
    expect(r.kind).toBe("none");
  });
});
