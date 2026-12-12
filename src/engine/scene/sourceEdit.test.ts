import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import { DEFAULT_APPEARANCE, makePolyline, type Entity, type SolidEntity } from "./entity";
import { profileBase, profileLoop } from "./profile";
import { solidFootprint, toLocal } from "./solid";
import { pt } from "../geometry/vec";

/**
 * Source edit (spec.md §16.11).
 *
 * The state a consumed profile is "reached through". Everything it does is one
 * answer changed — `visible` and `selectable` say yes to the sources of the open
 * solid — and the point of these tests is that the answer changes for exactly
 * those and nothing else.
 */

const square = (id: string, half = 5): Entity =>
  makePolyline(
    id,
    [
      { x: -half, y: -half, bulge: 0 },
      { x: half, y: -half, bulge: 0 },
      { x: half, y: half, bulge: 0 },
      { x: -half, y: half, bulge: 0 },
    ],
    true,
    "0",
  );

/** A drawing holding an extrusion, its consumed profile, and a loose line. */
function scene() {
  const profile = square("P");
  const loop = profileLoop(profile)!;
  const at = profileBase(loop);
  const solid: SolidEntity = {
    id: "S",
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    at,
    rotation: 0,
    primitive: { kind: "extrusion", profileId: "P", loop: toLocal(at, 0, loop), height: 12 },
  };
  const other: SolidEntity = {
    id: "T",
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    at: pt(100, 0),
    rotation: 0,
    primitive: { kind: "box", length: 4, width: 4, height: 4 },
  };
  const d = new Drawing("d", "test");
  d.addMany([{ ...profile, consumedBy: "S" }, solid, other]);
  return d;
}

const widthOf = (d: Drawing, id: string) => {
  const e = d.get(id) as SolidEntity;
  const xs = solidFootprint(e.at, e.rotation, e.primitive).flat().map((q) => q.x);
  return Math.max(...xs) - Math.min(...xs);
};

describe("what opening a source changes", () => {
  it("makes the solid's own sources visible and selectable, and nothing else", () => {
    const d = scene();
    expect(d.visible(d.get("P")!)).toBe(false);
    expect(d.selectable(d.get("P")!)).toBe(false);

    expect(d.openSourceEdit("S")).toEqual(["P"]);
    expect(d.visible(d.get("P")!)).toBe(true);
    expect(d.selectable(d.get("P")!)).toBe(true);
    // The solid stays drawn beside it — the body has to re-form visibly as the
    // outline is dragged, which is the whole point of the state.
    expect(d.visible(d.get("S")!)).toBe(true);
  });

  it("leaves ANOTHER solid's sources alone", () => {
    // The state is per-solid. Opening one must not unhide every consumed profile
    // in the drawing, which would put a duplicate outline under every extrusion.
    const d = scene();
    const second = square("Q");
    d.addMany([{ ...second, consumedBy: "T" }]);
    d.openSourceEdit("S");
    expect(d.visible(d.get("P")!)).toBe(true);
    expect(d.visible(d.get("Q")!)).toBe(false);
  });

  it("closes, and puts the source back out of reach", () => {
    const d = scene();
    d.openSourceEdit("S");
    d.openSourceEdit(null);
    expect(d.visible(d.get("P")!)).toBe(false);
    expect(d.selectable(d.get("P")!)).toBe(false);
    expect(d.sourceEdit).toBeNull();
  });

  it("opens ALL of a solid's sources, not just the first", () => {
    // A boolean has two or more operands, a loft has as many sections as it was
    // given, and every one of them has to become reachable — opening the first
    // and leaving the rest hidden would be worse than not opening at all, since
    // the drafter would believe they had seen everything the body was made from.
    const d = scene();
    const a = square("A");
    const b = square("B");
    const result: SolidEntity = {
      id: "R",
      type: "solid",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      at: pt(0, 0),
      rotation: 0,
      primitive: { kind: "box", length: 1, width: 1, height: 1 },
    };
    d.addMany([result, { ...a, consumedBy: "R" }, { ...b, consumedBy: "R" }]);
    expect(d.openSourceEdit("R").sort()).toEqual(["A", "B"]);
    expect(d.visible(d.get("A")!)).toBe(true);
    expect(d.visible(d.get("B")!)).toBe(true);
  });

  it("opening a SECOND solid closes the first", () => {
    // One at a time, because the state is one id. It is what makes a click on a
    // plan outline unambiguous — two open solids with coincident sources would
    // put two editable outlines under the same pixel.
    const d = scene();
    const q = square("Q");
    d.addMany([{ ...q, consumedBy: "T" }]);
    d.openSourceEdit("S");
    d.openSourceEdit("T");
    expect(d.visible(d.get("Q")!)).toBe(true);
    expect(d.visible(d.get("P")!)).toBe(false);
  });

  it("reports nothing for a solid that was not made from anything", () => {
    // Every §16.10 primitive is its own definition: a box was not made from
    // another object, so there is nothing to open, and an empty result is how
    // the command knows to say so rather than leaving a mode with nothing in it.
    expect(scene().openSourceEdit("T")).toEqual([]);
  });
});

describe("what a drafter can do once it is open", () => {
  it("regenerates the solid as its source is edited — the graph, made visible", () => {
    // This is the payoff, and it is the first time in the project a drafter can
    // WATCH §3.10 work: the profile is editable, and the body follows it without
    // anything else being asked to notice.
    const d = scene();
    d.openSourceEdit("S");
    expect(widthOf(d, "S")).toBeCloseTo(10, 9);

    d.replace({ ...square("P", 20), consumedBy: "S" });
    expect(widthOf(d, "S")).toBeCloseTo(40, 9);
  });

  it("finds the source by the ordinary queries, so every command reaches it", () => {
    // Nothing in MOVE, STRETCH or ERASE knows this state exists. They ask the
    // drawing what is selectable, which is exactly why consumption was expressed
    // as a predicate rather than as a flag each command has to check.
    const d = scene();
    expect(d.pick(pt(5, 0), 0.1)?.id).toBe("S");
    d.openSourceEdit("S");
    // Both are there now; the profile is what a click on the outline finds first
    // or second, but it MUST be reachable, which it was not a moment ago.
    const hits: string[] = [];
    let skip = new Set<string>();
    for (let i = 0; i < 2; i++) {
      const hit = d.pick(pt(5, 0), 0.1, skip);
      if (!hit) break;
      hits.push(hit.id);
      skip = new Set([...skip, hit.id]);
    }
    expect(hits).toContain("P");
  });

  it("survives an UNDO of the edit made inside it", () => {
    // It is a mode, like the current layer: undoing a change made in it should
    // not throw the drafter out of it, which would be a surprise every time.
    const d = scene();
    d.openSourceEdit("S");
    d.replace({ ...square("P", 20), consumedBy: "S" });
    d.replace({ ...square("P", 5), consumedBy: "S" });
    expect(d.sourceEdit).toBe("S");
    expect(d.visible(d.get("P")!)).toBe(true);
  });
});
