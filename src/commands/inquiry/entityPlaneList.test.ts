import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type CircleEntity } from "../../engine/scene/entity";
import { describeEntity } from "./inquiryCommands";
import type { CommandContext } from "../types";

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

const ctx = (d: Drawing): CommandContext => ({ drawing: d }) as unknown as CommandContext;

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

describe("LIST says which plane the coordinates are measured in", () => {
  it("names the normal for an entity on a wall", () => {
    const d = new Drawing("d", "D");
    const e = onWall();
    d.add(e);
    const lines = describeEntity(ctx(d), e).join("\n");

    // The plane, and the elevation through the shared table.
    expect(lines, "LIST described a circle on a wall without mentioning its plane").toMatch(
      /normal|normale/i,
    );
    expect(lines).toContain("-1");
  });

  it("stays quiet for an entity on the world plane", () => {
    // Every entity of every 2D drawing takes this path. A line repeating "plane
    // normal 0, 0, 1" on every LIST would train a drafter to skim the output,
    // which is the state this whole file exists to avoid.
    const d = new Drawing("d", "D");
    const e = onThePlan();
    d.add(e);
    const lines = describeEntity(ctx(d), e).join("\n");

    expect(lines).not.toMatch(/normal|normale/i);
    expect(lines, "the ordinary description was lost").toContain("CIRCLE");
  });
});
