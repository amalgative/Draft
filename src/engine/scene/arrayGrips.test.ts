import { describe, expect, test } from "vitest";
import { arrayGrips, arrayParameterEdit, type ArrayGripKind } from "./arrayGrips";
import { gripPoints, DEFAULT_APPEARANCE, makeLine, type ArrayEntity } from "./entity";
import { gripRoles, applyGripStretch, gripStretchLabel } from "../geometry/gripEdit";
import { pt } from "../geometry/vec";

/**
 * §6.10's PARAMETER GRIPS — "the arrows that change a count or a spacing by
 * dragging".
 *
 * The claim under all of it: **a grip that edits a number is a different thing
 * from a grip that edits a position**, and the two have to be distinguishable
 * before they are dragged and behave differently when they are. So every test
 * here is about one of three things — where a handle SITS, what dragging it
 * CHANGES, and what it refuses.
 */
const at = pt(10, 20);

function grid(over: Partial<Extract<ArrayEntity["params"], { kind: "rectangular" }>> = {}) {
  return {
    id: "A",
    type: "array" as const,
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    at,
    sourceIds: ["S"],
    params: {
      kind: "rectangular" as const,
      columns: 4,
      rows: 3,
      columnSpacing: 5,
      rowSpacing: 2,
      angle: 0,
      ...over,
    },
    placements: [],
  } satisfies ArrayEntity;
}

function ring(over: Partial<Extract<ArrayEntity["params"], { kind: "polar" }>> = {}) {
  return {
    id: "A",
    type: "array" as const,
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    // Straight out along +X from the centre, so a swept angle is readable
    // without any trigonometry in the assertion.
    at: pt(10, 0),
    sourceIds: ["S"],
    params: {
      kind: "polar" as const,
      centre: pt(0, 0),
      count: 4,
      fill: Math.PI / 2,
      rotateItems: true,
      ...over,
    },
    placements: [],
  } satisfies ArrayEntity;
}

const kinds = (e: ArrayEntity): ArrayGripKind[] => arrayGrips(e).map((g) => g.kind);
const gripAt = (e: ArrayEntity, kind: ArrayGripKind) =>
  arrayGrips(e).find((g) => g.kind === kind)!.at;
const indexOf = (e: ArrayEntity, kind: ArrayGripKind) =>
  arrayGrips(e).findIndex((g) => g.kind === kind);

describe("where the handles sit", () => {
  test("a grid has a base and four parameter handles", () => {
    expect(kinds(grid())).toEqual([
      "base",
      "columnSpacing",
      "columnCount",
      "rowSpacing",
      "rowCount",
    ]);
    expect(gripAt(grid(), "base")).toEqual(at);
  });

  test("the SPACING handle sits on the second item of its axis", () => {
    // The gap it names is the one between the first two items, and putting the
    // handle anywhere else would make the drag a conversion rather than a drag.
    expect(gripAt(grid(), "columnSpacing")).toEqual(pt(15, 20)); // 10 + 5
    expect(gripAt(grid(), "rowSpacing")).toEqual(pt(10, 22)); // 20 + 2
  });

  test("the COUNT handle sits one spacing PAST the last item", () => {
    // ⚠ The property that matters is not the position but what it implies:
    // `round(distance / spacing)` there is the current count, so grabbing the
    // handle and dropping it where it was found changes nothing. A handle that
    // jumps on grab is worse than no handle, and the test for that is below.
    expect(gripAt(grid(), "columnCount")).toEqual(pt(30, 20)); // 10 + 5×4
    expect(gripAt(grid(), "rowCount")).toEqual(pt(10, 26)); // 20 + 2×3
  });

  test("dropping a handle where it was found changes NOTHING", () => {
    // The no-jump property, asserted for all four rather than argued for.
    const e = grid();
    for (const kind of ["columnSpacing", "columnCount", "rowSpacing", "rowCount"] as const) {
      expect(arrayParameterEdit(e, kind, gripAt(e, kind)), kind).toEqual(e.params);
    }
  });

  test("an axis with ONE item has no spacing handle", () => {
    // There is no gap to show, and the handle would land exactly on the count
    // one — two meanings in one place.
    expect(kinds(grid({ columns: 1 }))).toEqual(["base", "columnCount", "rowSpacing", "rowCount"]);
    expect(gripAt(grid({ columns: 1 }), "columnCount")).toEqual(pt(15, 20));
  });

  test("a non-positive spacing has NO handles on that axis", () => {
    // Both would stack on the base point, and three grips in one place is a pick
    // nobody can aim.
    expect(kinds(grid({ columnSpacing: 0 }))).toEqual(["base", "rowSpacing", "rowCount"]);
  });

  test("a ROTATED grid's handles turn with it", () => {
    // ⚠ The fixture that stops "along the column axis" and "along world X" from
    // being the same claim — every other test here is at angle 0, where they are.
    const e = grid({ angle: Math.PI / 2 });
    // Columns now run up, rows to the left.
    const col = gripAt(e, "columnSpacing");
    expect(col.x).toBeCloseTo(10, 9);
    expect(col.y).toBeCloseTo(25, 9);
    const row = gripAt(e, "rowSpacing");
    expect(row.x).toBeCloseTo(8, 9);
    expect(row.y).toBeCloseTo(20, 9);
  });
});

describe("dragging a grid's handles", () => {
  test("the spacing handle sets the SPACING and leaves the count", () => {
    const next = arrayParameterEdit(grid(), "columnSpacing", pt(18, 20));
    expect(next).toEqual({ ...grid().params, columnSpacing: 8 });
  });

  test("it PROJECTS onto the axis rather than measuring to the cursor", () => {
    // ⚠ A drafter dragging a column handle is naming a column spacing, and
    // sideways wander in the gesture must not shorten it. Measured to the cursor
    // this would be hypot(8, 6) = 10; projected it is 8.
    const next = arrayParameterEdit(grid(), "columnSpacing", pt(18, 26));
    expect(next).toMatchObject({ columnSpacing: 8 });
  });

  test("the count handle sets the COUNT and leaves the spacing", () => {
    // 10 + 5×7 = 45 — seven spacings out is seven columns.
    const next = arrayParameterEdit(grid(), "columnCount", pt(45, 20));
    expect(next).toEqual({ ...grid().params, columns: 7 });
  });

  test("the count ROUNDS, so a handle between two items picks the nearer", () => {
    // A count is a whole number and a drag is continuous; the alternative is a
    // count that only changes at exact multiples, which reads as a stuck handle.
    expect(arrayParameterEdit(grid(), "columnCount", pt(43, 20))).toMatchObject({ columns: 7 });
    expect(arrayParameterEdit(grid(), "columnCount", pt(42, 20))).toMatchObject({ columns: 6 });
  });

  test("rows and columns are the SAME rule on the other axis", () => {
    // The pair that makes every test above about a named axis rather than about
    // "the first one".
    expect(arrayParameterEdit(grid(), "rowSpacing", pt(10, 27))).toMatchObject({ rowSpacing: 7 });
    expect(arrayParameterEdit(grid(), "rowCount", pt(10, 32))).toMatchObject({ rows: 6 });
  });

  test("dragging PAST the base refuses rather than inverting", () => {
    // A negative spacing would mirror the grid through its own base point, which
    // is not what a drag backwards asks for; a count below one is not an array.
    expect(arrayParameterEdit(grid(), "columnSpacing", pt(4, 20))).toBeNull();
    expect(arrayParameterEdit(grid(), "columnCount", pt(4, 20))).toBeNull();
    // And exactly AT the base, where the projection is zero.
    expect(arrayParameterEdit(grid(), "columnSpacing", at)).toBeNull();
  });
});

describe("a polar array's FILL handle", () => {
  test("sits at the angle the parameter names", () => {
    // fill = 90°, source at (10, 0) → the handle is at (0, 10).
    const p = gripAt(ring(), "fill");
    expect(p.x).toBeCloseTo(0, 9);
    expect(p.y).toBeCloseTo(10, 9);
  });

  test("dragging it sets the fill", () => {
    const next = arrayParameterEdit(ring(), "fill", pt(-10, 0));
    expect(next).toMatchObject({ fill: Math.PI });
  });

  test("a CLOCKWISE array stays clockwise", () => {
    // ⚠ `normalizeAngle` answers in (−π, π], which says nothing about which way
    // round the ring was built — so without this a clockwise array dragged past
    // its start silently reverses every item for a gesture that asked only for a
    // wider sweep.
    const e = ring({ fill: -Math.PI / 2 });
    const next = arrayParameterEdit(e, "fill", pt(0, -10));
    expect(next).toMatchObject({ fill: -Math.PI / 2 });
    // And a drag round to the far side widens it the same way round.
    expect(arrayParameterEdit(e, "fill", pt(-10, 0))).toMatchObject({ fill: -Math.PI });
  });

  test("a FULL ring has no fill handle at all", () => {
    // The point `fill` names is the START angle when the fill is a whole turn,
    // so the handle would land on the base grip. Stated as a narrowing: ARRAYEDIT
    // still reaches the parameter.
    expect(kinds(ring({ fill: Math.PI * 2 }))).toEqual(["base"]);
    expect(kinds(ring({ fill: -Math.PI * 2 }))).toEqual(["base"]);
  });

  test("a source AT the centre has none either", () => {
    // There is no radius to place a handle on, and a handle at the centre would
    // be the base grip again.
    expect(kinds(ring({ centre: pt(10, 0) }))).toEqual(["base"]);
  });
});

describe("a PATH array has no parameter handles", () => {
  test("only the base, whatever the rule", () => {
    // ⚠ Structural rather than a shortcut: a path array's spacing is a distance
    // ALONG a curve, and `applyGripStretch` is a pure function of one entity with
    // no drawing to find the path in. Approximating it with a straight-line
    // distance would make the number a drag sets disagree with the number
    // ARRAYEDIT types for the same parameter.
    const e: ArrayEntity = {
      ...grid(),
      params: { kind: "path", pathId: "P", rule: { kind: "measure", spacing: 3 }, align: true },
    };
    expect(kinds(e)).toEqual(["base"]);
    expect(arrayParameterEdit(e, "columnSpacing", pt(99, 99))).toBeNull();
  });
});

describe("through the grip framework", () => {
  test("`gripPoints` and `gripRoles` agree, index for index", () => {
    // ⚠ The invariant the whole module exists to protect: the two arrays are
    // parallel, and a mismatch applies the WRONG mutation silently. Asserted
    // across the shapes that change the grip COUNT, because that is what a
    // hand-written role list would get wrong.
    for (const e of [grid(), grid({ columns: 1 }), grid({ columnSpacing: 0 }), ring(), ring({ fill: Math.PI * 2 })]) {
      expect(gripPoints(e)).toHaveLength(gripRoles(e).length);
      expect(gripRoles(e)[0]).toBe("center");
      expect(gripRoles(e).slice(1).every((r) => r === "parameter")).toBe(true);
    }
  });

  test("stretching the BASE grip still MOVES the array", () => {
    // The behaviour that existed before this feature, unchanged — including the
    // polar centre coming along, which is the one thing an array carries that a
    // solid does not.
    const e = ring();
    const moved = applyGripStretch(e, 0, pt(13, 4)) as ArrayEntity;
    expect(moved.at).toEqual(pt(13, 4));
    expect(moved.params).toMatchObject({ centre: pt(3, 4) });
  });

  test("stretching a PARAMETER grip regenerates the placements", () => {
    // ⚠ The end-to-end claim, and the one the unit tests above cannot make:
    // editing a parameter without re-deriving the cache would leave an array
    // drawing the old items until something unrelated touched it.
    const e = grid({ columns: 2, rows: 1 });
    const i = indexOf(e, "columnCount");
    const next = applyGripStretch(e, i, pt(10 + 5 * 6, 20)) as ArrayEntity;
    expect(next.params).toMatchObject({ columns: 6 });
    expect(next.placements).toHaveLength(6);
    // And the original is untouched — grip edits preview on every pointer move.
    expect(e.params).toMatchObject({ columns: 2 });
  });

  test("a parameter grip names itself in the UNDO list", () => {
    // ⚠ Found by driving, in the History panel: a parameter drag landed there as
    // "Stretch", which is what the grip MODE is called and what every other grip
    // does. Nothing is stretched when a count changes, and an undo list that
    // describes the gesture rather than the effect is unusable for the one thing
    // it is for.
    const e = grid();
    expect(gripStretchLabel(e, indexOf(e, "columnCount"))).toBe("Change the columns");
    expect(gripStretchLabel(e, indexOf(e, "rowSpacing"))).toBe("Change the row spacing");
    expect(gripStretchLabel(ring(), indexOf(ring(), "fill"))).toBe("Change the angle to fill");
    // The BASE grip is an ordinary stretch and says nothing, so the mode names
    // it — otherwise every array move would be labelled twice over.
    expect(gripStretchLabel(e, 0)).toBeNull();
    // And so does every other entity, which is what keeps this to §6.10.
    expect(gripStretchLabel(makeLine("L", pt(0, 0), pt(1, 0), "0"), 0)).toBeNull();
  });

  test("a drag that makes no array leaves the entity ALONE", () => {
    // Refusing by returning null is what keeps a count dragged down through zero
    // from blinking the array out of existence on the way past.
    const e = grid();
    expect(applyGripStretch(e, indexOf(e, "columnCount"), pt(-100, 20))).toBeNull();
  });
});
