import { describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE, type CircleEntity } from "./entity";
import { editableFields, type NumberField } from "./properties";

/**
 * **An entity's PLANE is visible** (spec.md §16.1, §16.3).
 *
 * ⚠⚠ **Written because §16.3's Dynamic UCS made off-plane geometry easy to
 * create and nothing in the application said so.** Before the hover, geometry
 * left the world plane only when a drafter deliberately set a tilted UCS. Now
 * hovering a solid's face during any point prompt does it, and that is ON by
 * default — so a circle can land on a wall and, until this, `LIST` reported an
 * ordinary circle with a centre and a radius, and `PROPERTIES` offered three
 * rows that said nothing about which plane those coordinates were measured in.
 *
 * **Two surfaces, one table.** `describeEntity` maps over `editableFields`, so
 * the Elevation row reaches `LIST` and the properties palette together — which
 * is why it is appended in ONE place rather than added to twenty cases.
 */

/**
 * ⚠ Built as a LITERAL rather than through `makeCircle`. An earlier draft
 * spread the factory's result and the spread produced an object with **no
 * `type`** in this file's import graph, so `editableFields`' switch fell through
 * and every assertion failed with *"its return value is not iterable"* — which
 * reads like a defect in the code under test and was a defect in the fixture.
 * A literal has no such dependency.
 */
const circle = (extra: Partial<CircleEntity>): CircleEntity => ({
  id: "c1",
  type: "circle",
  layerId: "0",
  center: { x: 5, y: 6 },
  radius: 2,
  ...DEFAULT_APPEARANCE,
  ...extra,
});

/** A circle on a wall facing south, two units along its own normal. */
const onWall = (): CircleEntity => circle({ normal: { x: 0, y: -1, z: 0 }, elevation: 2 });
const onThePlan = (): CircleEntity => circle({});

describe("PROPERTIES offers an Elevation row when there is one to offer", () => {
  /** The row, or undefined — `fieldNamed` THROWS when absent, which is the case here. */
  const elevationRow = (e: CircleEntity) =>
    editableFields(e).find((f) => f.label === "Elevation");

  it("gives an off-plane entity a row it can be put back with", () => {
    const f = elevationRow(onWall());
    expect(f, "an entity two units off its plane offered no Elevation row").toBeDefined();
    expect(f!.kind).toBe("number");
    expect((f as NumberField).get(onWall())).toBe(2);
  });

  it("says NOTHING for an entity on its plane, which is every 2D drawing", () => {
    /**
     * ⚠⚠ **This is the whole reason the row is conditional, and it was
     * MEASURED.** Offering it unconditionally — the way `solid` does — failed
     * **29 tests**: every `"line offers 4 rows"` count, and the deliberate
     * `"spline offers 0 rows"` / `"polyline offers 0 rows"` positions several
     * types take. Absent means zero (§16.1), and zero needs no saying.
     */
    expect(elevationRow(onThePlan())).toBeUndefined();
  });

  it("keeps the type's own rows, rather than replacing them", () => {
    // The append must not cost a circle its centre and radius.
    const labels = editableFields(onWall()).map((f) => f.label);
    expect(labels).toContain("Radius");
    expect(labels).toContain("Elevation");
  });

  it("stores zero as ABSENT, so putting it back is not a different entity", () => {
    // §16.1's sparseness: a drawing that never left the plane must carry no
    // field at all, or its file and its equality change because 3D exists.
    const f = elevationRow(onWall()) as NumberField;
    const back = f.set(onWall(), 0) as CircleEntity;
    expect(back.elevation, "zero was stored rather than removed").toBeUndefined();
  });
});
