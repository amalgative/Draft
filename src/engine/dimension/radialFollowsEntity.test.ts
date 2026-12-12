import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import {
  makeArc,
  makeCircle,
  type ArcEntity,
  type CircleEntity,
  type DimensionEntity,
} from "../scene/entity";
import { CommandSession } from "../../commands/session";
import { dimDiameterCommand, dimRadiusCommand } from "../../commands/annotate/dimCommands";
import { moveCommand } from "../../commands/modify/transformCommands";
import { pt } from "../geometry/vec";
import type { CommandDef } from "../../commands/types";

/**
 * §8.7's radial family follows the whole CIRCLE OR ARC (§8.4).
 *
 * ⚠⚠ **Measured on 2026-09-03, through the shipping commands:**
 *
 * | edit | reported | truth |
 * |---|---|---|
 * | radius 10 -> 25 | **10.0000** | 25 |
 * | MOVE the circle 100 right | **93.1976** | 10 |
 *
 * `runRadial` associated the CENTRE and nothing else, and `measureRadial` reads
 * `dist(vertex, origin1)`. So the vertex followed the centre while `origin1` —
 * the point on the curve the whole measurement rests on — followed nothing. The
 * second row is the bad one: an ordinary MOVE, on a drawing that looked
 * completely normal, and the dimension reported a radius belonging to no circle
 * in it.
 *
 * ⚠⚠ **The entire suite stayed green when this was fixed**, 7085 tests over 513
 * files, because not one of them moved or resized a dimensioned circle. The
 * defect and its absence of cover are the same fact.
 *
 * ⚠ Driven through MOVE rather than `Drawing.replace`, because "is this
 * reachable by a drafter" is the question a probe on the internals cannot
 * answer.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  return { drawing, session };
}

async function drive(session: CommandSession, def: CommandDef, lines: readonly string[]) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  session.cancel();
  await settle();
  await running;
}

const theDim = (d: Drawing): DimensionEntity =>
  [...d.all()].find((e): e is DimensionEntity => e.type === "dimension")!;

async function dimensioned(kind: "circle" | "arc", def: CommandDef = dimRadiusCommand) {
  const { drawing, session } = harness();
  const target: CircleEntity | ArcEntity =
    kind === "circle"
      ? makeCircle(drawing.nextId(), pt(0, 0), 10, drawing.activeLayer)
      : makeArc(
          drawing.nextId(),
          { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 },
          drawing.activeLayer,
        );
  drawing.add(target);
  drawing.setSelection([target.id]);
  await drive(session, def, ["30,30"]);
  return { drawing, target };
}

describe("a radial dimension follows the curve it measures", () => {
  for (const kind of ["circle", "arc"] as const) {
    it(`${kind}: RESIZING it re-measures`, async () => {
      const { drawing, target } = await dimensioned(kind);
      expect(theDim(drawing).measurement).toBeCloseTo(10, 9);
      drawing.replace({ ...target, radius: 25 });
      expect(theDim(drawing).measurement, "the radius did not follow a resize").toBeCloseTo(25, 9);
    });

    it(`${kind}: ⚠⚠ MOVING it does not invent a radius`, async () => {
      const { drawing, target } = await dimensioned(kind);
      drawing.setSelection([target.id]);
      const mover = new CommandSession(drawing, {
        onRepaint: () => {},
        onPromptChange: () => {},
        onEcho: () => {},
      });
      await drive(mover, moveCommand, ["0,0", "100,0"]);

      const moved = drawing.get(target.id) as CircleEntity;
      expect(moved.center.x, "the MOVE itself did not happen").toBeCloseTo(100, 9);
      const dim = theDim(drawing);
      // The number 93.1976 is what this reported before: the distance from the
      // circle's NEW centre to the point on the curve it had before it moved.
      expect(dim.measurement, "a radius belonging to no circle in the drawing").toBeCloseTo(10, 9);
      expect(dim.measurement).not.toBeCloseTo(93.1976, 3);
      // The vertex sits on the centre and the arrow point on the curve — both,
      // because the failure was that only one of them moved.
      expect(dim.vertex!.x).toBeCloseTo(100, 9);
      expect(Math.hypot(dim.origin1.x - 100, dim.origin1.y)).toBeCloseTo(10, 9);
    });

    it(`${kind}: the placement TRAVELS with the centre`, async () => {
      // Otherwise the arrow points at the circle's new home and the text is left
      // 100 units away across the sheet.
      const { drawing, target } = await dimensioned(kind);
      const before = theDim(drawing).linePoint;
      drawing.setSelection([target.id]);
      const mover = new CommandSession(drawing, {
        onRepaint: () => {},
        onPromptChange: () => {},
        onEcho: () => {},
      });
      await drive(mover, moveCommand, ["0,0", "100,0"]);
      const after = theDim(drawing).linePoint;
      expect(after.x - before.x).toBeCloseTo(100, 9);
      expect(after.y - before.y).toBeCloseTo(0, 9);
    });
  }

  it("DIAMETER follows too, and stays a diameter", async () => {
    const { drawing, target } = await dimensioned("circle", dimDiameterCommand);
    expect(theDim(drawing).measurement).toBeCloseTo(20, 9);
    drawing.replace({ ...target, radius: 25 });
    // 50, not 25 — the doubling is `measureRadial`'s and must survive the rebuild.
    expect(theDim(drawing).measurement).toBeCloseTo(50, 9);
  });

  it("⚠ ERASING the circle DETACHES and keeps the last measurement", async () => {
    // A dimension whose geometry is gone must not start reporting zero, and must
    // not keep a reference that resolves to nothing.
    const { drawing, target } = await dimensioned("circle");
    drawing.remove([target.id]);
    const dim = theDim(drawing);
    expect(dim.refVertex, "it kept a reference to an entity that is gone").toBeUndefined();
    expect(dim.measurement).toBeCloseTo(10, 9);
  });
});
