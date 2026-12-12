import { describe, expect, it } from "vitest";
import { cuttersFor } from "./cutterPlane";
import { trimEntity } from "./trim";
import { makeLine, type Entity, type LineEntity } from "../scene/entity";
import { pt } from "./vec";
import { useSettingsStore } from "../../state/settingsStore";

/**
 * Which entities may CUT which (spec.md §6.8's apparent-intersection bullet,
 * resolved in §16.6).
 *
 * §6.8 says every visible entity is an implicit cutting edge, and that was written
 * when every entity was on one plane. The fixtures here are two lines that cross in
 * the DRAWING PANE and are ten units apart in space — a wall line and a roof line,
 * in the section's own example — and the two settings are the two answers §16.6
 * gives for them.
 */
const L = "0";
const nextId = (() => {
  let n = 0;
  return () => `t${++n}`;
})();

/** Runs east along y = 0, on the world plane. */
const ground = (): LineEntity => makeLine("g", pt(-10, 0), pt(10, 0), L);
/** Runs north through x = 0, TEN UNITS UP. They cross in plan and nowhere else. */
const overhead = (): LineEntity => ({
  ...makeLine("o", pt(0, -10), pt(0, 10), L),
  elevation: 10,
});

describe("by default, only COPLANAR entities cut", () => {
  it("drops a cutter at another elevation", () => {
    const got = cuttersFor(ground(), [overhead()], false);
    expect(got).toEqual([]);
  });

  it("keeps one on the same plane, untouched", () => {
    const same: Entity = makeLine("s", pt(0, -10), pt(0, 10), L);
    const got = cuttersFor(ground(), [same], false);
    expect(got).toEqual([same]);
  });

  it("keeps the TARGET itself, because a polyline must cut itself (§6.8)", () => {
    const g = ground();
    expect(cuttersFor(g, [g], false)).toEqual([g]);
  });

  it("means a TRIM against it does nothing at all", () => {
    // The behaviour §16.6 asks for in one assertion: "silently trimming against
    // something that isn't there is worse than a trim that doesn't happen". The
    // click is past the crossing, so with the cutter present this would have cut.
    const target = ground();
    const outcome = trimEntity(target, cuttersFor(target, [overhead()], false), pt(5, 0), nextId);
    expect(outcome.kind).toBe("none");
  });
});

describe("with projection mode ON, the VIEW decides", () => {
  it("offers the cutter as its plan projection", () => {
    const got = cuttersFor(ground(), [overhead()], true);
    expect(got).toHaveLength(1);
    const cutter = got[0] as LineEntity;
    // The same line, seen from above: its own x and y, with the elevation gone —
    // because the target's plane IS the plan here, and the map into it is the
    // identity. Its geometry in the drawing is untouched; this is a stand-in.
    expect(cutter.a).toEqual({ x: 0, y: -10 });
    expect(cutter.b).toEqual({ x: 0, y: 10 });
  });

  it("TRIMS against it, and the target keeps its own plane", () => {
    // §16.6: "a wall line trimmed against a roof line seen in plan stays on the
    // wall's plane." Here the ground line is cut at x = 0 by a line ten units above
    // it, and what comes back is still a ground line.
    const target = ground();
    const outcome = trimEntity(target, cuttersFor(target, [overhead()], true), pt(5, 0), nextId);
    expect(outcome.kind).toBe("modified");
    const cut = (outcome as { kind: "modified"; entity: LineEntity }).entity;
    // The half the click was NOT on survives: the click at x = 5 removes the east
    // half, leaving −10 → 0.
    expect(cut.a).toEqual({ x: -10, y: 0 });
    expect(cut.b).toEqual({ x: 0, y: 0 });
    expect(cut.elevation ?? 0).toBe(0);
  });

  it("does NOT move the cutter's own elevation", () => {
    // The stand-in exists for the length of one trim. Nothing in the drawing is
    // edited, which is what "each entity keeps its own plane and elevation" means
    // for the cutter as well as for the target.
    const o = overhead();
    cuttersFor(ground(), [o], true);
    expect(o.elevation).toBe(10);
  });

  it("still cuts a coplanar entity the ordinary way", () => {
    // The vacuity guard: turning the setting on must not change the common case.
    const same: Entity = makeLine("s", pt(0, -10), pt(0, 10), L);
    expect(cuttersFor(ground(), [same], true)).toEqual([same]);
  });
});

describe("the map INTO the target's plane", () => {
  /**
   * A 60° roof as the TARGET, which is what makes this test able to see anything.
   *
   * ⚠ With a target on the world plane — every other fixture in this file — the
   * plan projection of a cutter IS its own coordinates and the map into the
   * target's plane is the IDENTITY, so "use the cutter unprojected", "use its plan
   * projection" and "map that into the target's frame" are three names for one
   * answer. Two mutations survived on exactly that. On this roof the map is a
   * factor-of-two stretch: the plane's own Y is foreshortened by cos 60° in plan,
   * so a plan y of 4 is 8 in the roof's frame.
   */
  const a = Math.PI / 3;
  const roofNormal = { x: 0, y: -Math.sin(a), z: Math.cos(a) };
  const onRoof = (): LineEntity => ({
    ...makeLine("r", pt(-10, 0), pt(10, 0), L),
    normal: roofNormal,
  });

  it("stretches a plan cutter into the target's own frame", () => {
    // A ground line running north at x = 3: in plan it spans y −4 … 4, and in the
    // roof's frame that is −8 … 8.
    const ground: Entity = makeLine("g", pt(3, -4), pt(3, 4), L);
    const [cutter] = cuttersFor(onRoof(), [ground], true) as LineEntity[];
    expect(cutter.a.x).toBeCloseTo(3, 9);
    expect(cutter.b.x).toBeCloseTo(3, 9);
    expect(cutter.a.y).toBeCloseTo(-8, 9);
    expect(cutter.b.y).toBeCloseTo(8, 9);
  });

  it("trims the roof line where the ground line CROSSES IT IN PLAN", () => {
    // The whole feature in one assertion, and the answer is in the roof's frame:
    // the cut lands at the roof's own x = 3, which is where the two cross when seen
    // from above — and the trimmed line is still on the roof.
    const target = onRoof();
    const outcome = trimEntity(
      target,
      cuttersFor(target, [makeLine("g", pt(3, -4), pt(3, 4), L)], true),
      pt(8, 0),
      nextId,
    );
    expect(outcome.kind).toBe("modified");
    const cut = (outcome as { kind: "modified"; entity: LineEntity }).entity;
    expect(cut.a).toEqual({ x: -10, y: 0 });
    expect(cut.b.x).toBeCloseTo(3, 9);
    expect(cut.normal).toEqual(roofNormal);
  });
});

describe("a target whose plane is EDGE-ON to the drawing pane", () => {
  it("takes no projected cutters, because the plan has no inverse there", () => {
    // §16.3's case: a wall's plane projects to a line, so "what this looks like in
    // the pane, read in the wall's frame" has no answer — the map into it is
    // singular. Coplanar cutters are unaffected, which is what keeps a wall
    // trimmable against its own geometry.
    const wall: Entity = { ...makeLine("w", pt(0, 0), pt(10, 0), L), normal: { x: 0, y: -1, z: 0 } };
    const onWall: Entity = {
      ...makeLine("w2", pt(5, -5), pt(5, 5), L),
      normal: { x: 0, y: -1, z: 0 },
    };
    expect(cuttersFor(wall, [overhead()], true)).toEqual([]);
    expect(cuttersFor(wall, [onWall], true)).toEqual([onWall]);
  });
});


describe("the setting itself", () => {
  it("is OFF by default, which is §16.6's own wording", () => {
    // "Trimming entities that are not coplanar is off by default and is a setting,
    // because silently trimming against something that isn't there is worse than a
    // trim that doesn't happen." Every test above passes the flag explicitly, so
    // without this the DEFAULT is untested — and a mutation flipping it survived.
    expect(useSettingsStore.getState().drafting.trimAcrossPlanes).toBe(false);
  });
});
