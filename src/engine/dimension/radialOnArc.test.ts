import { describe, expect, it, test } from "vitest";
import { Drawing } from "../scene/drawing";
import {
  centerGripIndex,
  DEFAULT_APPEARANCE,
  makeArc,
  makeCircle,
  type ArcEntity,
  type CircleEntity,
  type DimensionEntity,
} from "../scene/entity";
import { makeDimensionFields } from "../scene/dimension";
import { pt } from "../geometry/vec";
import { CommandSession } from "../../commands/session";
import { dimRadiusCommand } from "../../commands/annotate/dimCommands";

/**
 * ⚠⚠ **A radius dimension on an ARC put its vertex on the arc's START POINT.**
 *
 * `runRadial` and `runCenterMark` both bound `refVertex` to grip 0 under the
 * comment *"Grip 0 is the centre for both circles and arcs"*. It is the centre
 * of a circle and the START of an arc — `gripPoints` leads with the centre on
 * closed curves and ends with it on open ones. Measured on 2026-09-03: an arc of
 * radius 10, dimension built with `vertex` on the centre, vertex at (10, 0)
 * after the first recompute. The full radius, in the wrong place.
 *
 * ⚠ **The recompute runs as the dimension is ADDED** (`drawing.ts`'s derive), so
 * this was not a slow drift under editing — the dimension was wrong before the
 * drafter let go of it.
 *
 * ⚠⚠ Tested THROUGH the Drawing, not against `recomputeDimension` directly. Five
 * test files exercised this binding on circles and passed; what none of them did
 * was use the other entity type the comment named. The arc is the case, so the
 * circle is here beside it as the control that says the test can tell them apart.
 */
function place(d: Drawing, target: ArcEntity | CircleEntity): DimensionEntity {
  const gripIndex = centerGripIndex(target);
  expect(gripIndex).not.toBeNull();
  const centre = { ...target.center };
  const onCurve = pt(target.center.x + target.radius, target.center.y);
  const dim: DimensionEntity = {
    id: d.nextId(),
    layerId: d.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeDimensionFields("radial", onCurve, onCurve, pt(50, 50), {
      vertex: centre,
      refVertex: { entityId: target.id, gripIndex: gripIndex as number },
    }),
  };
  d.add(dim);
  return d.get(dim.id) as DimensionEntity;
}

describe("a radial dimension measures from the CENTRE", () => {
  test("on an ARC, whose centre is the LAST grip", () => {
    const d = new Drawing("d1", "Drawing1");
    const arc = makeArc(
      d.nextId(),
      { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 },
      d.activeLayer,
    );
    d.add(arc);
    const dim = place(d, arc);

    expect(dim.vertex).toBeDefined();
    expect(dim.vertex!.x).toBeCloseTo(0, 12);
    expect(dim.vertex!.y).toBeCloseTo(0, 12);
    // Stated as a distance too: binding to grip 0 landed it exactly 10 away.
    expect(Math.hypot(dim.vertex!.x, dim.vertex!.y)).toBeCloseTo(0, 12);
  });

  test("on a CIRCLE, whose centre is the FIRST grip — the control", () => {
    const d = new Drawing("d1", "Drawing1");
    const circle = makeCircle(d.nextId(), pt(0, 0), 10, d.activeLayer);
    d.add(circle);
    const dim = place(d, circle);

    expect(dim.vertex!.x).toBeCloseTo(0, 12);
    expect(dim.vertex!.y).toBeCloseTo(0, 12);
  });

  test("the vertex still FOLLOWS the arc when it moves", () => {
    // The binding has to be right AND live: an index that resolves to the centre
    // once but does not track it would pass the first test and be useless.
    const d = new Drawing("d1", "Drawing1");
    const arc = makeArc(
      d.nextId(),
      { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 },
      d.activeLayer,
    );
    d.add(arc);
    const dim = place(d, arc);

    d.replace({ ...arc, center: pt(30, -7) });
    const after = d.get(dim.id) as DimensionEntity;
    expect(after.vertex!.x).toBeCloseTo(30, 12);
    expect(after.vertex!.y).toBeCloseTo(-7, 12);
  });
});

/**
 * ⚠⚠ **Driven through the COMMAND, because the tests above cannot see the
 * defect's actual home.** They build the dimension with `centerGripIndex`
 * themselves, so reverting `runRadial` to a literal `gripIndex: 0` leaves every
 * one of them green. A guard that watches the helper is not a guard on the
 * caller — the caller is where the wrong number was written.
 */
describe("§8.7 DIMRADIUS, driven", () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));

  async function radiusOn(target: ArcEntity | CircleEntity): Promise<DimensionEntity> {
    const d = new Drawing("d", "D");
    d.add(target);
    d.setSelection([target.id]);
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    const running = session.run(dimRadiusCommand);
    await settle();
    session.submitText("50,50"); // the placement pick
    await settle();
    session.cancel();
    await settle();
    await running;
    const dim = [...d.all()].find((e): e is DimensionEntity => e.type === "dimension");
    expect(dim, "the command committed no dimension").toBeDefined();
    return dim as DimensionEntity;
  }

  it("on an ARC, measures from the centre and not from grip 0", async () => {
    const arc = makeArc(
      "a1",
      { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 },
      "0",
    );
    const dim = await radiusOn(arc);
    expect(dim.refVertex, "the dimension did not associate at all").toBeDefined();
    // The binding, named: grip 0 of this arc is (10, 0).
    expect(dim.refVertex!.gripIndex).toBe(centerGripIndex(arc));
    expect(dim.vertex!.x).toBeCloseTo(0, 9);
    expect(dim.vertex!.y).toBeCloseTo(0, 9);
  });

  it("on a CIRCLE — the control that says the test can tell them apart", async () => {
    const circle = makeCircle("c1", pt(0, 0), 10, "0");
    const dim = await radiusOn(circle);
    expect(dim.refVertex!.gripIndex).toBe(0);
    expect(dim.vertex!.x).toBeCloseTo(0, 9);
  });
});
