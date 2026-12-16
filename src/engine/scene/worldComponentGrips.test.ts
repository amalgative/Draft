import { describe, expect, it } from "vitest";
import {
  applyComponentGrip,
  componentGripLabel,
  componentGripPillText,
  worldComponentGrips,
} from "./worldComponentGrips";
import { gripPoints, DEFAULT_APPEARANCE, makeLine, type BlockRefEntity } from "./entity";
import { applyGripStretch, gripRoles, gripStretchLabel } from "../geometry/gripEdit";
import { makeBlockRefFields, type BlockDefinition } from "./block";
import { pt } from "../geometry/vec";
import type { NodeGraph } from "../graph/nodeGraph";

/**
 * §17.6's parameter handles meeting §6.11's grip framework.
 *
 * ⚠⚠ The property everything here defends is that `gripPoints` and `gripRoles`
 * stay INDEX-ALIGNED, and that a caller without the block table sees a PREFIX of
 * what a caller with it sees rather than a different list. A mismatch between
 * the module that draws a diamond and the one that hit-tests it would put the
 * handle somewhere a click resolves to another parameter, silently.
 */

const graph = (): NodeGraph => ({
  nodes: [
    { id: "n1", type: "number", params: { value: 5 } },
    { id: "n2", type: "number", params: { value: 0 } },
    { id: "n3", type: "point", params: {} },
    { id: "n4", type: "circle", params: {} },
    // §17.3's sink: geometry is computed on the wire and COMMITTED here.
    { id: "draw_n4", type: "draw", params: {} },
  ],
  wires: [
    { from: { node: "n2", socket: "value" }, to: { node: "n3", socket: "x" } },
    { from: { node: "n2", socket: "value" }, to: { node: "n3", socket: "y" } },
    { from: { node: "n3", socket: "point" }, to: { node: "n4", socket: "centre" } },
    { from: { node: "n1", socket: "value" }, to: { node: "n4", socket: "radius" } },
    { from: { node: "n4", socket: "curve" }, to: { node: "draw_n4", socket: "curve" } },
  ],
});

const def: BlockDefinition = {
  id: "Ring",
  name: "Ring",
  basePoint: pt(0, 0),
  entities: [makeLine("r1", pt(0, 0), pt(1, 0), "0")],
  graph: graph(),
  params: { "n1.value": 5 },
};
const plain: BlockDefinition = {
  id: "Door",
  name: "Door",
  basePoint: pt(0, 0),
  entities: [makeLine("d1", pt(0, 0), pt(3, 0), "0")],
};
const blocks = (id: string) => (id === "Ring" ? def : id === "Door" ? plain : undefined);

const ref = (over: Parameters<typeof makeBlockRefFields>[2] = {}, at = pt(100, 50)): BlockRefEntity => ({
  id: "ref1",
  layerId: "0",
  ...DEFAULT_APPEARANCE,
  ...makeBlockRefFields("Ring", at, over),
});

describe("⚠⚠ the handles are a PREFIX-SAFE append", () => {
  it("index 0 is still the insertion point, with or without the table", () => {
    const r = ref();
    expect(gripPoints(r)[0]).toEqual(r.at);
    expect(gripPoints(r, blocks)[0]).toEqual(r.at);
    expect(gripRoles(r)[0]).toBe("vertex");
    expect(gripRoles(r, blocks)[0]).toBe("vertex");
  });

  it("a caller without the table sees a PREFIX, never a different list", () => {
    const r = ref();
    const without = gripPoints(r);
    const with_ = gripPoints(r, blocks);
    expect(with_.length).toBeGreaterThan(without.length);
    expect(with_.slice(0, without.length)).toEqual(without);
    expect(gripRoles(r, blocks).slice(0, gripRoles(r).length)).toEqual(gripRoles(r));
  });

  it("points and roles are the same length, which is what index-aligned means", () => {
    const r = ref();
    expect(gripPoints(r, blocks)).toHaveLength(gripRoles(r, blocks).length);
    expect(gripPoints(r)).toHaveLength(gripRoles(r).length);
  });

  it("every appended handle is a PARAMETER, and only those", () => {
    expect(gripRoles(ref(), blocks)).toEqual(["vertex", "parameter"]);
  });

  it("an ordinary block gains nothing, table or no table", () => {
    const door: BlockRefEntity = { ...ref(), definitionId: "Door" };
    expect(gripPoints(door, blocks)).toEqual(gripPoints(door));
    expect(gripRoles(door, blocks)).toEqual(["vertex"]);
  });

  it("⚠ and a reference whose definition is MISSING is not a crash", () => {
    const orphan: BlockRefEntity = { ...ref(), definitionId: "Gone" };
    expect(gripPoints(orphan, blocks)).toEqual([orphan.at]);
    expect(worldComponentGrips(orphan, blocks)).toEqual([]);
  });
});

describe("placed like the geometry it belongs to", () => {
  it("moves with the insertion point", () => {
    const g = worldComponentGrips(ref({}, pt(100, 50)), blocks)[0];
    // The radius handle is 5 out from the definition's origin, which lands 5
    // out from where the reference was inserted.
    expect(Math.hypot(g.at.x - 100, g.at.y - 50)).toBeCloseTo(5, 9);
  });

  it("⚠⚠ SCALES, so a half-size instance does not read a drag as twice the number", () => {
    const g = worldComponentGrips(ref({ scale: 2 }, pt(0, 0)), blocks)[0];
    expect(Math.hypot(g.at.x, g.at.y)).toBeCloseTo(10, 9);
    // Two drawing units of drag is one unit of radius at double scale.
    expect(g.perUnit).toBeCloseTo(2, 9);
  });

  it("⚠ TURNS, so the arrow points where the geometry actually grows", () => {
    const straight = worldComponentGrips(ref({}, pt(0, 0)), blocks)[0];
    const turned = worldComponentGrips(ref({ rotation: Math.PI / 2 }, pt(0, 0)), blocks)[0];
    // The same handle, a quarter turn round.
    expect(turned.at.x).toBeCloseTo(-straight.at.y, 9);
    expect(turned.at.y).toBeCloseTo(straight.at.x, 9);
    expect(turned.dir.x).toBeCloseTo(-straight.dir.y, 9);
    expect(turned.dir.y).toBeCloseTo(straight.dir.x, 9);
  });
});

describe("dragging one", () => {
  const grip = () => worldComponentGrips(ref(), blocks)[0];

  it("sets the parameter from the distance dragged", () => {
    const g = grip();
    const to = { x: g.at.x + g.dir.x * 7, y: g.at.y + g.dir.y * 7 };
    const out = applyGripStretch(ref(), 1, to, blocks) as BlockRefEntity;
    expect(out.params!["n1.value"]).toBeCloseTo(12, 9);
  });

  it("⚠ leaves the insertion point alone — this is not a move", () => {
    const g = grip();
    const to = { x: g.at.x + g.dir.x * 7, y: g.at.y + g.dir.y * 7 };
    const out = applyGripStretch(ref(), 1, to, blocks) as BlockRefEntity;
    expect(out.at).toEqual(ref().at);
  });

  it("and index 0 still MOVES the reference", () => {
    const out = applyGripStretch(ref(), 0, pt(7, 8), blocks) as BlockRefEntity;
    expect(out.at).toEqual(pt(7, 8));
    expect(out.params).toBeUndefined();
  });

  it("⚠⚠ dragging back to the default REMOVES the override", () => {
    // Sparse, like every other per-instance value: an instance put back where
    // it started must be indistinguishable from one nobody touched, so a later
    // change to the definition's default reaches it again.
    const started = ref({ params: { "n1.value": 40 } });
    const g = worldComponentGrips(started, blocks)[0];
    const back = { x: g.at.x + g.dir.x * (5 - 40) * g.perUnit, y: g.at.y + g.dir.y * (5 - 40) * g.perUnit };
    const out = applyGripStretch(started, 1, back, blocks) as BlockRefEntity;
    expect(out.params).toBeUndefined();
  });

  it("⚠ clears the cached bounds, because the geometry changed size", () => {
    const stale: BlockRefEntity = { ...ref(), cachedBounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 } };
    const g = worldComponentGrips(stale, blocks)[0];
    const to = { x: g.at.x + g.dir.x * 9, y: g.at.y + g.dir.y * 9 };
    expect((applyGripStretch(stale, 1, to, blocks) as BlockRefEntity).cachedBounds).toBeUndefined();
  });

  it("⚠⚠ refuses without the table rather than doing something else", () => {
    // A caller with no block table cannot resolve which parameter index 1 is,
    // and guessing would apply the wrong mutation silently. ⚠ The refusal is
    // downstream — there are no handles to find — rather than a guard on the
    // way in; a mutant proved the guard could not fail, so it is not there.
    expect(applyGripStretch(ref(), 1, pt(50, 50))).toBeNull();
    expect(applyComponentGrip(ref(), undefined, 0, pt(50, 50))).toBeNull();
  });
});

describe("what the undo list says", () => {
  it("names the parameter, not the gesture", () => {
    // §6.10's own finding, found by driving: a parameter drag landed in the
    // History panel as "Stretch". Nothing was stretched.
    expect(gripStretchLabel(ref(), 1, blocks)).toBe("Change n1.value");
    expect(componentGripLabel("n1.value")).toBe("Change n1.value");
  });

  it("and says nothing for the insertion point, which IS a move", () => {
    expect(gripStretchLabel(ref(), 0, blocks)).toBeNull();
    expect(gripStretchLabel(ref(), 1)).toBeNull();
  });
});

describe("applying it directly", () => {
  it("refuses an index past the end", () => {
    expect(applyComponentGrip(ref(), blocks, 9, pt(0, 0))).toBeNull();
  });
});

describe("non-uniform scale & parameter grip callout pill", () => {
  it("computes perUnit along a non-uniformly scaled grip axis and builds clean callout text", () => {
    // Non-uniform squash on X=1, Y=3: if the handle moves along (1, 0), perUnit stays 1;
    // when rotated or under swapped/diagonal directions, Math.hypot(dx*sx, dy*sy) tracks the true length.
    const r = ref({ scale: { x: 2, y: 4 } });
    const g = worldComponentGrips(r, blocks)[0];
    const pill = componentGripPillText({ paramSchema: { "n1.value": { name: "Radius" } } }, g);
    expect(pill).toBe("Radius = 5");
    expect(g.perUnit).toBeCloseTo(2, 6);
  });
});
