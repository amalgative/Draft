import { describe, expect, it } from "vitest";
import { buildJogged, dimJoggedCommand } from "./dimCommands";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import {
  makeArc,
  makeCircle,
  makeLine,
  type ArcEntity,
  type DimensionEntity,
} from "../../engine/scene/entity";
import { moveCommand } from "../modify/transformCommands";
import { dimensionGeometry } from "../../engine/dimension/geometry";
import { defaultDimStyles } from "../../engine/scene/dimStyle";
import { dist, pt } from "../../engine/geometry/vec";
import { resolveRef } from "../../engine/dimension/associativity";
import { t } from "../../i18n/t";
import type { CommandDef } from "../types";

/**
 * §8.15's DIMJOGGED — the radius of a curve whose centre is off the sheet.
 *
 * ⚠⚠ **The invariant worth testing is that the CENTRE OVERRIDE cannot change the
 * MEASUREMENT.** The override is a fiction the drafter places for the picture's
 * sake; `vertex` stays the true centre and `origin1` a point genuinely on the
 * curve, so `measureRadial` reads the real radius. If the override ever leaked
 * into the number, a drafter could move a label and silently restate the size of
 * a part — the same class of failure as a radius dimension reporting 93.1976
 * after a MOVE, which is what the association fix beneath this was for.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (m) => echoes.push(m),
  });
  return { drawing, session, echoes };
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

const dims = (d: Drawing): DimensionEntity[] =>
  [...d.all()].filter((e): e is DimensionEntity => e.type === "dimension");

async function jogged(overridePick: string, placement: string, radius = 10) {
  const { drawing, session, echoes } = harness();
  const c = makeCircle(drawing.nextId(), pt(0, 0), radius, drawing.activeLayer);
  drawing.add(c);
  drawing.setSelection([c.id]);
  await drive(session, dimJoggedCommand, [overridePick, placement]);
  return { drawing, circle: c, echoes };
}

const ctxFor = (drawing: Drawing) =>
  ({ drawing, nextId: () => "p", commit: () => {}, echo: () => {} }) as unknown as Parameters<
    typeof buildJogged
  >[1];

describe("§8.15 DIMJOGGED, driven", () => {
  it("reports the TRUE radius, not the distance from the override", async () => {
    const { drawing } = await jogged("4,4", "7,7");
    const [dim] = dims(drawing);
    expect(dim, "no dimension was committed").toBeDefined();
    expect(dim.dimType).toBe("jogged");
    expect(dim.measurement).toBeCloseTo(10, 9);
    // The override is 5.66 from the centre and the text 9.90. Neither is 10, and
    // both are close enough to look plausible if one had leaked in.
    expect(dist(pt(0, 0), dim.origin2)).toBeCloseTo(Math.hypot(4, 4), 9);
    expect(dim.measurement).not.toBeCloseTo(Math.hypot(4, 4), 3);
  });

  it("⚠⚠ moving the override ANYWHERE leaves the measurement alone", async () => {
    const drawing = new Drawing("d", "D");
    const circle = makeCircle("c", pt(0, 0), 10, "0");
    // Four wildly different overrides, including one outside the circle and one
    // on the far side of it.
    for (const o of [pt(1, 1), pt(9, -3), pt(-40, 60), pt(0.001, 0)]) {
      const built = buildJogged("p", ctxFor(drawing), circle, "Standard", o, pt(7, 7));
      expect(built.measurement, `override at ${o.x},${o.y}`).toBeCloseTo(10, 9);
      expect(built.vertex!.x).toBeCloseTo(0, 9);
      expect(built.vertex!.y).toBeCloseTo(0, 9);
    }
  });

  it("the arrow point sits ON the curve, along a real radius", async () => {
    const { drawing } = await jogged("4,4", "7,7");
    const [dim] = dims(drawing);
    // Exactly the radius from the centre — the arrow is radial, which is what
    // makes the picture read as a radius rather than as a leader that touches.
    expect(dist(dim.vertex!, dim.origin1)).toBeCloseTo(10, 9);
  });

  it("the drawn leader STARTS at the override and has a kink in it", async () => {
    const { drawing } = await jogged("4,4", "7,7");
    const [dim] = dims(drawing);
    const g = dimensionGeometry(dim, defaultDimStyles()[0], "R10.0000")!;
    expect(g, "the jogged geometry returned nothing").not.toBeNull();
    // Four segments: override -> before, the two 45-degree strokes, after -> tip.
    expect(g.dimLine).toHaveLength(4);
    const first = g.dimLine[0][0];
    expect(first.x).toBeCloseTo(dim.origin2.x, 9);
    expect(first.y).toBeCloseTo(dim.origin2.y, 9);
    const last = g.dimLine[3][1];
    expect(dist(dim.vertex!, last), "the leader does not end on the curve").toBeCloseTo(10, 9);
    // The two middle strokes leave the leader at 45 degrees, in opposite senses.
    const seg = (i: number) => {
      const [a, b] = g.dimLine[i];
      return Math.atan2(b.y - a.y, b.x - a.x);
    };
    const leader = seg(0);
    // Signed turn off the leader, wrapped into (-pi, pi].
    const turn = (a: number) => {
      const raw = (a - leader + Math.PI * 3) % (Math.PI * 2);
      return raw - Math.PI;
    };
    // One stroke out at +45 and one back at -45: equal and opposite, which is
    // what makes it a symmetric kink rather than a bend in the leader.
    expect(turn(seg(1))).toBeCloseTo(Math.PI / 4, 6);
    expect(turn(seg(2))).toBeCloseTo(-Math.PI / 4, 6);
  });

  it("a leader too short for a kink is still drawn, as one segment", () => {
    const drawing = new Drawing("d", "D");
    const circle = makeCircle("c", pt(0, 0), 10, "0");
    // Override almost on the curve: no room for the jog.
    const built = buildJogged("p", ctxFor(drawing), circle, "Standard", pt(9.98, 0), pt(20, 0));
    const g = dimensionGeometry(built, defaultDimStyles()[0], "R10.0000")!;
    expect(g).not.toBeNull();
    expect(g.dimLine).toHaveLength(1);
    expect(built.measurement).toBeCloseTo(10, 9);
  });

  it("follows the circle: RESIZE re-measures, MOVE does not invent a radius", async () => {
    const { drawing, circle } = await jogged("4,4", "7,7");
    drawing.replace({ ...circle, radius: 25 });
    expect(dims(drawing)[0].measurement, "did not follow a resize").toBeCloseTo(25, 9);

    const before = dims(drawing)[0].origin2;
    drawing.setSelection([circle.id]);
    const mover = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    await drive(mover, moveCommand, ["0,0", "100,0"]);
    const after = dims(drawing)[0];
    expect(after.measurement, "invented a radius after a MOVE").toBeCloseTo(25, 9);
    // ⚠ The override travels too. Overwriting it with the point on the curve —
    // which is what the radial branch does for the other two kinds — would
    // collapse the leader to nothing on the first recompute.
    expect(after.origin2.x - before.x).toBeCloseTo(100, 9);
    expect(dist(after.vertex!, after.origin2)).toBeGreaterThan(0);
  });

  it("works on an ARC, whose centre grip is not grip 0", async () => {
    const { drawing, session } = harness();
    const a: ArcEntity = makeArc(
      drawing.nextId(),
      { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 },
      drawing.activeLayer,
    );
    drawing.add(a);
    drawing.setSelection([a.id]);
    await drive(session, dimJoggedCommand, ["4,4", "7,7"]);
    const [dim] = dims(drawing);
    expect(dim).toBeDefined();
    expect(dim.measurement).toBeCloseTo(10, 9);
    expect(dim.vertex!.x).toBeCloseTo(0, 9);
    expect(dim.vertex!.y).toBeCloseTo(0, 9);
  });

  it("⚠ REFUSES a straight line, with §8.7's sentence because it IS §8.7's rule", async () => {
    const { drawing, session, echoes } = harness();
    const l = makeLine(drawing.nextId(), pt(0, 0), pt(10, 0), drawing.activeLayer);
    drawing.add(l);
    drawing.setSelection([l.id]);
    await drive(session, dimJoggedCommand, ["4,4", "7,7"]);
    expect(dims(drawing)).toHaveLength(0);
    expect(echoes.join(" ")).toContain(t("dim.refuse.needArcOrCircle"));
  });

  it("⚠ the arrow ray comes from the TRUE centre, not from the override", () => {
    // ⚠⚠ Called DIRECTLY, and the first two attempts at this test could not work.
    // The first put the override and the placement on the same 45-degree ray, so
    // the two candidate sources agreed and nothing could tell them apart. The
    // second gave them different angles but still drove the COMMAND — and
    // `followRadialEntity` recomputes `origin1` from `linePoint` as the entity is
    // added, so the Drawing corrected the builder before the test could read it.
    // Same trap as §8.14's: the committed entity measures the CORRECTOR, and the
    // preview is the only path with no corrector in it.
    const drawing = new Drawing("d", "D");
    const circle = makeCircle("c", pt(0, 0), 10, "0");
    // Override straight DOWN, placement up and to the right.
    const built = buildJogged("p", ctxFor(drawing), circle, "Standard", pt(0, -6), pt(8, 8));
    expect(built.origin1.x).toBeCloseTo(10 / Math.SQRT2, 6);
    expect(built.origin1.y).toBeCloseTo(10 / Math.SQRT2, 6);
    // From the override it would have been straight down, at (0, -10).
    expect(built.origin1.y).toBeGreaterThan(0);
  });

  it("a placement exactly ON the centre falls back to the override's direction", () => {
    // The ray has no direction when those two points coincide, and the override
    // is the only other thing the drafter has told us. Arbitrary would be a
    // choice too, so this branch is stated rather than left to atan2(0, 0).
    const drawing = new Drawing("d", "D");
    const circle = makeCircle("c", pt(0, 0), 10, "0");
    const built = buildJogged("p", ctxFor(drawing), circle, "Standard", pt(0, -6), pt(0, 0));
    expect(built.origin1.x).toBeCloseTo(0, 6);
    expect(built.origin1.y).toBeCloseTo(-10, 6);
    expect(built.measurement).toBeCloseTo(10, 9);
  });

  it("⚠⚠ the STORED association names the centre grip, whichever index that is", async () => {
    // `followRadialEntity` resolves the ENTITY and never reads `gripIndex`, so a
    // wrong index changes no behaviour any other test here can see — and a
    // mutant restoring the literal 0 survived them all. It is still written to
    // the drawing FILE, and a record that resolves to the arc's start point is a
    // lie in that file whether or not this version of Draft reads it back.
    const { drawing, session } = harness();
    const a = makeArc(
      drawing.nextId(),
      { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 },
      drawing.activeLayer,
    );
    drawing.add(a);
    drawing.setSelection([a.id]);
    await drive(session, dimJoggedCommand, ["4,4", "7,7"]);
    const [dim] = dims(drawing);
    const resolved = resolveRef(dim.refVertex, (id) => drawing.get(id));
    expect(resolved, "the stored reference resolves to nothing").not.toBeNull();
    expect(resolved!.x, "it names the arc's START point, not its centre").toBeCloseTo(0, 9);
    expect(resolved!.y).toBeCloseTo(0, 9);
  });

  it("carries the R prefix, because it IS a radius", async () => {
    const { drawing } = await jogged("4,4", "7,7");
    const g = dimensionGeometry(dims(drawing)[0], defaultDimStyles()[0], "10.0000")!;
    expect(g.text.content.startsWith("R")).toBe(true);
  });
});
