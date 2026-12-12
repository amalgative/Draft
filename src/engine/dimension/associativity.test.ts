import { describe, expect, test } from "vitest";
import { Drawing } from "../scene/drawing";
import { makeLine, type DimensionEntity } from "../scene/entity";
import { makeDimensionFields } from "../scene/dimension";
import { findRef, resolveRef } from "./associativity";
import { DEFAULT_APPEARANCE } from "../scene/entity";
import { pt } from "../geometry/vec";

/**
 * Associativity (spec.md §8.4) end to end through the Drawing, because that is
 * where it has to work: the graph, the recompute and the spatial index all have
 * to agree, and testing the recompute alone would miss two of the three.
 */
function setup() {
  const d = new Drawing("d1", "Drawing1");
  const line = makeLine(d.nextId(), pt(0, 0), pt(100, 0), d.activeLayer);
  d.add(line);

  const dim: DimensionEntity = {
    id: d.nextId(),
    layerId: d.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeDimensionFields("aligned", pt(0, 0), pt(100, 0), pt(50, 10), {
      ref1: { entityId: line.id, gripIndex: 0 },
      ref2: { entityId: line.id, gripIndex: 2 },
      measurement: 100,
    }),
  };
  d.add(dim);
  return { d, line, dim };
}

const dimOf = (d: Drawing, id: string) => d.get(id) as DimensionEntity;

describe("dimensions follow the geometry they measure", () => {
  test("the dimension line keeps its STANDOFF when the geometry moves", () => {
    // Following the origins alone is not enough: moving a dimensioned wall would
    // leave the dimension line where it was, with extension lines stretching all
    // the way back to it. What the drafter picked during placement is the
    // distance OFF the geometry, and that is what has to survive.
    const { d, line, dim } = setup();
    d.replace({ ...line, a: pt(0, 400), b: pt(100, 400) });

    const after = dimOf(d, dim.id);
    expect(after.linePoint.y).toBeCloseTo(410);
    expect(after.linePoint.x).toBeCloseTo(50);
  });

  test("a rotated measured line takes its dimension line around with it", () => {
    const { d, line, dim } = setup();
    // The same line, turned 90° about its start.
    d.replace({ ...line, b: pt(0, 100) });

    const after = dimOf(d, dim.id);
    // Standoff 10 to the left of an upward span, still halfway along it.
    expect(after.linePoint.x).toBeCloseTo(-10);
    expect(after.linePoint.y).toBeCloseTo(50);
  });

  test("stretching the measured line moves the origin AND re-measures", () => {
    // The whole of §8.4 in one assertion pair: the extension line follows, and
    // the displayed value changes with it.
    const { d, line, dim } = setup();
    d.replace({ ...line, b: pt(150, 0) });

    const after = dimOf(d, dim.id);
    expect(after.origin2).toEqual(pt(150, 0));
    expect(after.measurement).toBe(150);
  });

  test("moving the whole line carries the dimension's origins with it", () => {
    const { d, line, dim } = setup();
    d.replace({ ...line, a: pt(0, 20), b: pt(100, 20) });

    const after = dimOf(d, dim.id);
    expect(after.origin1).toEqual(pt(0, 20));
    expect(after.origin2).toEqual(pt(100, 20));
    expect(after.measurement).toBe(100);
  });

  test("an unrelated edit does not touch the dimension", () => {
    const { d, dim } = setup();
    const other = makeLine(d.nextId(), pt(500, 500), pt(600, 500), d.activeLayer);
    d.add(other);
    const before = dimOf(d, dim.id);
    d.replace({ ...other, b: pt(700, 500) });

    // Identity, not just equality: an untouched dimension must not be rewritten,
    // or every edit anywhere would dirty every dimension in the drawing.
    expect(dimOf(d, dim.id)).toBe(before);
  });

  test("erasing the measured geometry DETACHES the dimension, keeping its value", () => {
    // Deleting the annotation with the geometry would destroy work the drafter
    // may still want; leaving a dangling reference would let it silently
    // reattach to whatever is minted with that id next.
    const { d, line, dim } = setup();
    d.remove([line.id]);

    const after = dimOf(d, dim.id);
    expect(after).toBeTruthy();
    expect(after.ref1).toBeUndefined();
    expect(after.ref2).toBeUndefined();
    expect(after.measurement).toBe(100);
    expect(after.origin2).toEqual(pt(100, 0)); // last known position
  });

  test("a detached dimension stops following anything", () => {
    const { d, line, dim } = setup();
    d.remove([line.id]);
    const revived = makeLine(line.id, pt(0, 0), pt(999, 0), d.activeLayer);
    d.add(revived);

    expect(dimOf(d, dim.id).measurement).toBe(100);
  });

  test("the spatial index follows too, so the dimension stays selectable", () => {
    // The failure this catches is invisible on screen: the dimension renders in
    // its new place but window-selects only where it used to be.
    const { d, line, dim } = setup();
    d.replace({ ...line, a: pt(0, 400), b: pt(100, 400) });

    const found = d.pickCrossing({ minX: -10, minY: 380, maxX: 200, maxY: 460 });
    expect(found.map((e) => e.id)).toContain(dim.id);
  });

  test("a chain of edits keeps converging on the right answer", () => {
    const { d, line, dim } = setup();
    for (const x of [120, 80, 200, 100]) d.replace({ ...d.get(line.id)!, b: pt(x, 0) } as never);
    expect(dimOf(d, dim.id).measurement).toBe(100);
  });
});

describe("undo needs no bookkeeping of its own", () => {
  test("restoring the geometry re-derives the dimension from it", () => {
    // The reason the recompute is a pure function of the geometry: history can
    // restore entities and the annotation follows, with no separate undo record
    // for derived state that could fall out of step with it.
    const { d, line, dim } = setup();
    const before = { ...line };

    d.replace({ ...line, b: pt(150, 0) });
    expect(dimOf(d, dim.id).measurement).toBe(150);

    d.replace(before); // exactly what an undo does
    expect(dimOf(d, dim.id).measurement).toBe(100);
    expect(dimOf(d, dim.id).origin2).toEqual(pt(100, 0));
  });
});

describe("findRef", () => {
  test("associates to the nearest GRIP, not merely to the entity", () => {
    // Associating to "the line" would make stretching either end move both
    // extension lines. The grip is what makes the reference specific.
    const d = new Drawing("d1", "Drawing1");
    const line = makeLine(d.nextId(), pt(0, 0), pt(100, 0), d.activeLayer);
    d.add(line);

    expect(findRef(pt(0, 0), d.all(), 0.5)).toEqual({ entityId: line.id, gripIndex: 0 });
    expect(findRef(pt(50, 0), d.all(), 0.5)).toEqual({ entityId: line.id, gripIndex: 1 });
    expect(findRef(pt(100, 0), d.all(), 0.5)).toEqual({ entityId: line.id, gripIndex: 2 });
  });

  test("a point in free space associates to NOTHING", () => {
    const d = new Drawing("d1", "Drawing1");
    d.add(makeLine(d.nextId(), pt(0, 0), pt(100, 0), d.activeLayer));
    expect(findRef(pt(40, 40), d.all(), 0.5)).toBeNull();
  });

  test("never associates to another dimension", () => {
    // That is the cycle the graph refuses to allow: annotation measuring
    // annotation, which would re-enter its own recompute pass.
    const { d, dim } = setup();
    const ref = findRef(dim.origin1, d.all(), 0.5);
    expect(ref?.entityId).not.toBe(dim.id);
  });
});

describe("resolveRef", () => {
  test("a reference to a missing entity resolves to null, not a crash", () => {
    const d = new Drawing("d1", "Drawing1");
    expect(resolveRef({ entityId: "nope", gripIndex: 0 }, (id) => d.get(id))).toBeNull();
  });

  test("a grip index past the end of the entity resolves to null", () => {
    // A polyline that lost vertices leaves a reference pointing past its own
    // grips. Returning the last grip instead would silently re-measure to the
    // wrong corner.
    const d = new Drawing("d1", "Drawing1");
    const line = makeLine(d.nextId(), pt(0, 0), pt(10, 0), d.activeLayer);
    d.add(line);
    expect(resolveRef({ entityId: line.id, gripIndex: 9 }, (id) => d.get(id))).toBeNull();
  });
});
