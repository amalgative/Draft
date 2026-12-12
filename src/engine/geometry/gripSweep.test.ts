import { describe, expect, it } from "vitest";
import { pt } from "./vec";
import {
  gripPoints,
  makeArc,
  makeCircle,
  makeLine,
  makePoint,
  makePolyline,
  makeText,
  type Entity,
  type EntityType,
} from "../scene/entity";
import { gripRoles } from "./gripEdit";
import { applyGripStretch } from "./gripEdit";
import { makeTable } from "../../commands/draw/tableCommands";

/**
 * A SWEEP over grip generation — the gate that makes two copies of one rule
 * agree (spec.md §6.11).
 *
 * ⚠ **`gripEdit.ts` keeps its OWN copy of `gripPoints`**, deliberately — the
 * module note says it is "a local import indirection so gripEdit does not pull
 * the whole entity module". That is a reasonable trade and it is also two
 * implementations of one answer, with `gripRoles` as a THIRD array that has to
 * be index-aligned with both. Nothing checked any of that until this file: the
 * duplication predates tables by a long way and was found by adding an entity
 * type to it.
 *
 * A mismatch is not a crash. `applyGripStretch` looks the role up by INDEX, so a
 * copy that is one entry short or one entry out silently applies the wrong
 * mutation to the wrong handle — a drag that moves an entity when it should have
 * resized it, with nothing in the type system to say so.
 *
 * ⚠ This is a sweep rather than a per-type test on purpose: the point is that it
 * fails the day a NEW entity type is added to one copy and not the other, which
 * is the only way this can go wrong.
 */

/** One representative of every entity type that has grips worth comparing. */
const SPECIMENS: Partial<Record<EntityType, Entity>> = {
  line: makeLine("L", pt(1, 2), pt(5, 7), "0"),
  point: makePoint("P", pt(3, 4), "0"),
  circle: makeCircle("C", pt(2, 3), 4, "0"),
  arc: makeArc("A", { center: pt(0, 1), radius: 3, startAngle: 0.2, endAngle: 2.1 }, "0"),
  /**
   * ⚠ **CLOSED, and with one BULGED span**, both deliberately.
   *
   * §6.11's span-midpoint grips made this specimen's shape matter: an OPEN
   * polyline has one fewer span than it has vertices and a closed one has the
   * same number, so an open specimen cannot tell a copy that forgot the closing
   * span from one that did not. And a straight span's midpoint is the chord's
   * midpoint, so an unbulged specimen cannot tell a copy that puts the grip on
   * the ARC from one that puts it on the chord — which is the one place the two
   * copies compute the position by different routes.
   */
  polyline: makePolyline(
    "PL",
    [
      { x: 0, y: 0, bulge: 0.5 },
      { x: 3, y: 1, bulge: 0 },
      { x: 6, y: 5, bulge: 0 },
    ],
    true,
    "0",
  ),
  text: makeText("T", pt(2, 2), "hello", 0.5, "0"),
  // ⚠ Deliberately NOT square: 3 columns and 2 rows produce a different number
  // of column grips than row grips, so an implementation that swapped the two
  // lists produces a different LENGTH rather than a coincidentally equal one.
  table: makeTable("TB", pt(10, 20), 3, 2, "0"),
  /**
   * §7.5b's underlay: four corner grips, each of which RESCALES about the corner
   * opposite rather than moving a point.
   *
   * ⚠ **Deliberately not square (40 by 20) and deliberately ROTATED.** A square
   * page cannot tell a corner from its neighbour, and an unrotated one lets a
   * copy that forgot the rotation agree by coincidence — which is the same
   * blindness the polyline specimen above is shaped to avoid.
   */
  underlay: {
    id: "U",
    layerId: "0",
    color: "#ffffff",
    lineweight: 0.25,
    linetype: "Continuous",
    type: "underlay",
    source: { path: "/plans/A-101.pdf", page: 1 },
    at: pt(5, 7),
    rotation: 0.4,
    scale: 1,
    size: { width: 40, height: 20 },
    fade: 0.5,
  },
};

describe("the two grip lists agree", () => {
  for (const [type, entity] of Object.entries(SPECIMENS) as [EntityType, Entity][]) {
    it(`${type}: a role for every point`, () => {
      const points = gripPoints(entity);
      const roles = gripRoles(entity);
      // Vacuity guard: an entity with no grips at all would satisfy the equality
      // without testing anything.
      expect(points.length).toBeGreaterThan(0);
      expect(roles).toHaveLength(points.length);
    });

    it(`${type}: every grip index is drag-able through the same indices`, () => {
      // The property that matters downstream: `applyGripStretch` is called with
      // an index taken from `gripPoints`, and must find a role there. A `null`
      // here is the silent wrong-mutation defect this file exists for.
      const points = gripPoints(entity);
      points.forEach((p, i) => {
        const moved = applyGripStretch(entity, i, { x: p.x + 0.25, y: p.y + 0.25 });
        expect(moved, `grip ${i} of a ${type} answered nothing`).not.toBeNull();
      });
    });
  }
});

describe("the table's grips, as the type this sweep was written for", () => {
  it("⛔ has one anchor, THREE column boundaries and TWO row boundaries", () => {
    // 3 columns → 3 vertical edges with the outer one included; 2 rows → 2.
    // ⛔ It was 2 and 1: the last column and row had no handle, so they could not
    // be resized. The ROLES are unchanged — an outer edge is a `columnEdge`
    // because `columnEdge` already changes the table's extent.
    const roles = gripRoles(SPECIMENS.table!);
    expect(roles).toEqual([
      "through",
      "columnEdge",
      "columnEdge",
      "columnEdge",
      "rowEdge",
      "rowEdge",
    ]);
  });
});
