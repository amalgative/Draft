import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import { DEFAULT_APPEARANCE, entityBounds, makeLine, makePolyline, type ArrayEntity, type Entity } from "./entity";
import { mirrorEntity, rotateEntity, scaleEntity, translateEntity } from "../geometry/transform";
import { pt } from "../geometry/vec";

/**
 * The ARRAY entity (spec.md §6.10).
 *
 * The placements themselves are checked in `array.test.ts`; this is about the
 * entity — that it is associative, that its items are real geometry, and that it
 * survives the transforms. The claim §6.10 makes and that all of this is for:
 * "the array is a live parametric entity, not a one-off copy operation."
 */

const source = (id: string, at = pt(0, 0)): Entity =>
  makeLine(id, at, { x: at.x + 2, y: at.y }, "0");

function arrayOf(params: ArrayEntity["params"], sourceIds = ["S"]): ArrayEntity {
  return {
    id: "A",
    type: "array",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    at: pt(1, 0),
    sourceIds,
    params,
    placements: [],
  };
}

const GRID: ArrayEntity["params"] = {
  kind: "rectangular",
  columns: 3,
  rows: 2,
  columnSpacing: 10,
  rowSpacing: 5,
  angle: 0,
};

/** A drawing holding one source, consumed into one array. */
function scene(params: ArrayEntity["params"] = GRID, extra: Entity[] = []) {
  const d = new Drawing("d", "test");
  d.addMany([{ ...source("S"), consumedBy: "A" }, ...extra, arrayOf(params)]);
  return d;
}

const arrayIn = (d: Drawing) => d.get("A") as ArrayEntity;

describe("an array is derived, not copied", () => {
  it("resolves its placements the moment it is added", () => {
    // The recompute pass only reaches DEPENDENTS of a change, and a newly added
    // array is the change itself — so without its own initialisation it would sit
    // there with no items until something else happened to touch it.
    expect(arrayIn(scene()).placements).toHaveLength(6);
  });

  it("draws its SOURCE at every placement", () => {
    const d = scene();
    const items = d.arrayItems(arrayIn(d));
    expect(items).toHaveLength(6);
    // Item zero is the source's own position: the source is consumed and hidden,
    // so this is the one a drafter sees where their object used to be.
    expect(items[0]).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 2, y: 0 } });
    expect(items[1]).toMatchObject({ a: { x: 10, y: 0 } });
    expect(items[3]).toMatchObject({ a: { x: 0, y: 5 } });
  });

  it("REGENERATES when its source is edited — §6.10's whole point", () => {
    // "A source edit state lets the user modify the base geometry and have every
    // instance follow." This is that, through §3.10's graph and no other
    // mechanism: SOURCE opens the consumed source, and editing it lands here.
    const d = scene();
    d.replace({ ...makeLine("S", pt(0, 0), pt(9, 0), "0"), consumedBy: "A" });
    const items = d.arrayItems(arrayIn(d));
    expect(items[0]).toMatchObject({ b: { x: 9, y: 0 } });
    // Every item followed, not just the first.
    expect(items[5]).toMatchObject({ b: { x: 29, y: 5 } });
  });

  it("keeps the last good placements when an edit makes it impossible", () => {
    // The rule every operation solid follows when its inputs stop working: a
    // measured path array whose path shrank below its spacing keeps the items it
    // had rather than emptying itself mid-drag.
    const d = new Drawing("d", "test");
    d.addMany([
      { ...source("S"), consumedBy: "A" },
      makeLine("P", pt(0, 20), pt(100, 20), "0"),
      arrayOf({ kind: "path", pathId: "P", rule: { kind: "measure", spacing: 30 }, align: false }),
    ]);
    expect(arrayIn(d).placements).toHaveLength(4);
    d.replace(makeLine("P", pt(0, 20), pt(5, 20), "0"));
    expect(arrayIn(d).placements).toHaveLength(4);
  });

  it("follows its PATH, which is not consumed", () => {
    const d = new Drawing("d", "test");
    d.addMany([
      { ...source("S"), consumedBy: "A" },
      makeLine("P", pt(0, 0), pt(100, 0), "0"),
      arrayOf({ kind: "path", pathId: "P", rule: { kind: "divide", count: 5 }, align: false }),
    ]);
    expect(arrayIn(d).placements).toHaveLength(5);
    // The path is drawing content in its own right — visible and selectable, the
    // same decision SWEEP made.
    expect(d.visible(d.get("P")!)).toBe(true);
    d.replace(makeLine("P", pt(0, 0), pt(200, 0), "0"));
    // The item's BASE POINT lands on the path, not its first endpoint — the
    // source's own centre is what rides the placement, and this source is two
    // units long with its centre one unit in.
    const items = d.arrayItems(arrayIn(d));
    const last = items[4];
    expect(last.type === "line" && Math.round((last.a.x + last.b.x) / 2)).toBe(200);
  });

  it("turns a ROTATING polar item about its own placed position", () => {
    // Not about the array's base point. A ring of chairs faces the centre, which
    // means each item turns where it stands; turning them about a shared origin
    // would swing them off their placements entirely — and the placements would
    // still look right in a count, which is why this needs real item geometry.
    const d = new Drawing("d", "test");
    d.addMany([
      { ...makeLine("S", pt(10, 0), pt(12, 0), "0"), consumedBy: "A" },
      {
        ...arrayOf({ kind: "polar", centre: pt(0, 0), count: 4, fill: Math.PI * 2, rotateItems: true }),
        at: pt(11, 0),
      },
    ]);
    const items = d.arrayItems(arrayIn(d));
    // A quarter turn round: the item's centre is at (0, 11) and the line now
    // stands vertically through it, spanning 10 to 12 in Y.
    const one = items[1];
    expect(one.type === "line" && one.a.x).toBeCloseTo(0, 6);
    expect(one.type === "line" && one.a.y).toBeCloseTo(10, 6);
    expect(one.type === "line" && one.b.y).toBeCloseTo(12, 6);
  });

  it("caches BOUNDS covering every item, not just the source", () => {
    // Without it the array is indexed as a point at its base and is then
    // unselectable anywhere else and invisible to ZOOM EXTENTS.
    const b = entityBounds(arrayIn(scene()));
    expect(b.minX).toBeCloseTo(0, 6);
    expect(b.maxX).toBeCloseTo(22, 6);
    expect(b.maxY).toBeCloseTo(5, 6);
  });

  it("is PICKED against its items, not its box", () => {
    // An array's box is mostly empty — a grid of small objects is one big
    // rectangle of which the items are a few percent. A bounds-level pick would
    // swallow every click in that rectangle.
    const d = scene();
    expect(d.pick(pt(10, 0), 0.2)?.id).toBe("A");
    // Dead centre of the grid, between items, and well inside the bounds.
    expect(d.pick(pt(5, 2.5), 0.2)).toBeNull();
  });
});

describe("transforming an array", () => {
  it("MOVES with its polar centre", () => {
    // The centre is a world position: left behind, the array would swing round
    // to point at where its centre used to be on the next recompute.
    const a = arrayOf({ kind: "polar", centre: pt(0, 0), count: 4, fill: Math.PI * 2, rotateItems: true });
    const moved = translateEntity(a, 100, 50) as ArrayEntity;
    expect(moved.at).toEqual({ x: 101, y: 50 });
    expect(moved.params.kind === "polar" && moved.params.centre).toEqual({ x: 100, y: 50 });
  });

  it("ROTATES the grid, not just its base point", () => {
    // A grid that moved without turning would slide round the origin while
    // stubbornly keeping its original bearing.
    const turned = rotateEntity(arrayOf(GRID), pt(0, 0), Math.PI / 2) as ArrayEntity;
    expect(turned.params.kind === "rectangular" && turned.params.angle).toBeCloseTo(Math.PI / 2, 9);
    const d = new Drawing("d", "test");
    d.addMany([{ ...source("S"), consumedBy: "A" }, turned]);
    // Columns now run up the page rather than across it.
    const items = d.arrayItems(arrayIn(d));
    expect(items[1].type === "line" && Math.round(items[1].a.y)).toBe(10);
  });

  it("SCALES lengths and leaves angles alone", () => {
    const big = scaleEntity(arrayOf(GRID), pt(0, 0), 3) as ArrayEntity;
    expect(big.params.kind === "rectangular" && big.params.columnSpacing).toBe(30);
    expect(big.params.kind === "rectangular" && big.params.angle).toBe(0);
    // A polar array's fill is an angle and its count is a count: neither scales.
    const polar = arrayOf({ kind: "polar", centre: pt(0, 0), count: 6, fill: Math.PI, rotateItems: true });
    const bigPolar = scaleEntity(polar, pt(0, 0), 3) as ArrayEntity;
    expect(bigPolar.params.kind === "polar" && bigPolar.params.fill).toBe(Math.PI);
    expect(bigPolar.params.kind === "polar" && bigPolar.params.count).toBe(6);
  });

  it("keeps a DIVIDED path array's count through a scale", () => {
    // Five posts stay five posts on a path three times longer, which is what
    // dividing a path means. A measured one keeps its spacing proportional.
    const divided = arrayOf({ kind: "path", pathId: "P", rule: { kind: "divide", count: 5 }, align: false });
    const scaled = scaleEntity(divided, pt(0, 0), 3) as ArrayEntity;
    expect(scaled.params.kind === "path" && scaled.params.rule).toEqual({ kind: "divide", count: 5 });
    const measured = arrayOf({ kind: "path", pathId: "P", rule: { kind: "measure", spacing: 4 }, align: false });
    const bigger = scaleEntity(measured, pt(0, 0), 3) as ArrayEntity;
    expect(bigger.params.kind === "path" && bigger.params.rule).toEqual({ kind: "measure", spacing: 12 });
  });

  it("REVERSES a polar array's sweep in a mirror", () => {
    // A reflection reverses handedness: a ring mirrored must run the other way
    // round, or it is not a reflection.
    const a = arrayOf({ kind: "polar", centre: pt(0, 0), count: 3, fill: Math.PI / 2, rotateItems: true });
    const m = mirrorEntity(a, pt(0, 0), pt(0, 1)) as ArrayEntity;
    expect(m.params.kind === "polar" && m.params.fill).toBeCloseTo(-Math.PI / 2, 9);
  });

  it("reflects a rectangular grid's bearing AND its row direction", () => {
    // Rows are ninety degrees anticlockwise from columns, which a mirror turns
    // into ninety clockwise — so the row spacing negates as well as the angle
    // reflecting. Deliberately a grid with an angle, since one at zero reflects
    // to zero and the fixture would prove nothing.
    const a = arrayOf({ ...GRID, angle: Math.PI / 6 } as ArrayEntity["params"]);
    const m = mirrorEntity(a, pt(0, 0), pt(1, 0)) as ArrayEntity;
    expect(m.params.kind === "rectangular" && m.params.angle).toBeCloseTo(-Math.PI / 6, 9);
    expect(m.params.kind === "rectangular" && m.params.rowSpacing).toBe(-5);
  });
});

describe("changing a parameter regenerates immediately (spec.md §6.10)", () => {
  it("re-derives every item from the new parameters", () => {
    // §6.10's "editing a parameter (e.g. row count 4 → 10) regenerates
    // immediately". The entity is what makes it true; ARRAYEDIT is what makes it
    // reachable. Committed as a REPLACEMENT of the array, which is what the
    // command does, so this exercises the same path.
    const d = scene();
    expect(d.arrayItems(arrayIn(d))).toHaveLength(6);
    const a = arrayIn(d);
    d.replace({ ...a, params: { ...GRID, columns: 5, rows: 4 } as ArrayEntity["params"] });
    expect(d.arrayItems(arrayIn(d))).toHaveLength(20);
  });

  it("re-derives the BOUNDS with them", () => {
    // The cache has to move with the parameters or the array stays selectable at
    // its old extent and invisible to ZOOM EXTENTS at its new one.
    const d = scene();
    const before = entityBounds(arrayIn(d)).maxX;
    const a = arrayIn(d);
    d.replace({ ...a, params: { ...GRID, columns: 6 } as ArrayEntity["params"] });
    expect(entityBounds(arrayIn(d)).maxX).toBeGreaterThan(before);
  });
});

describe("an array's sources are reached through SOURCE (spec.md §6.10, §16.11)", () => {
  it("hides the source and opens it on demand", () => {
    // §6.10: "a source edit state lets the user modify the base geometry and have
    // every instance follow". It is §16.11's state, unchanged and not extended —
    // SOURCE does not know arrays exist.
    const d = scene();
    expect(d.visible(d.get("S")!)).toBe(false);
    expect(d.openSourceEdit("A")).toEqual(["S"]);
    expect(d.visible(d.get("S")!)).toBe(true);
    expect(d.selectable(d.get("S")!)).toBe(true);
  });

  it("drops a CONSUMED source from the selection", () => {
    // An entity can stop being selectable without being removed — ARRAY and
    // EXTRUDE both consume their sources — and a selection left pointing at one
    // hands the next command a set it must refuse, which reads as "MOVE is
    // broken" rather than as "that object became part of something".
    const d = scene();
    d.setSelection(["S"]);
    expect([...d.selected]).toEqual([]);
    // And while its owner is open for source edit it IS selectable again, so it
    // comes back rather than being lost.
    d.openSourceEdit("A");
    d.setSelection(["S"]);
    expect([...d.selected]).toEqual(["S"]);
  });

  it("is reached by the SAME command a solid is", () => {
    // SOURCE was written for §16.11's operation solids and refused anything else.
    // §6.10's array is the second kind of entity to consume geometry, and it
    // would have needed a state of its own for no reason — the right question was
    // never "is this a solid" but "did this consume anything".
    const d = scene();
    expect(d.openSourceEdit("A")).toEqual(["S"]);
    expect(d.sourceEdit).toBe("A");
  });

  it("arrays SEVERAL sources as one thing", () => {
    // §6.10 arrays a selection: a door leaf and its swing are one thing to a
    // drafter and two entities to the drawing.
    const d = new Drawing("d", "test");
    d.addMany([
      { ...source("S"), consumedBy: "A" },
      { ...makePolyline("T", [{ x: 0, y: 1, bulge: 0 }, { x: 2, y: 1, bulge: 0 }], false, "0"), consumedBy: "A" },
      arrayOf(GRID, ["S", "T"]),
    ]);
    expect(d.arrayItems(arrayIn(d))).toHaveLength(12);
    expect(d.openSourceEdit("A").sort()).toEqual(["S", "T"]);
  });
});
