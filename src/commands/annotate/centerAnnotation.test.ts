import { describe, expect, it } from "vitest";
import { centerLineCommand, centerMarkCommand } from "./dimCommands";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeArc, makeCircle, makeLine, type DimensionEntity } from "../../engine/scene/entity";
import { centerLineBetween, centerMarkStrokes } from "../../engine/dimension/centerGeometry";
import { dimensionGeometry } from "../../engine/dimension/geometry";
import { defaultDimStyles } from "../../engine/scene/dimStyle";
import { radialDimensionGeometry } from "../../engine/dimension/radialGeometry";
import { makeDimensionFields } from "../../engine/scene/dimension";
import { dist, pt } from "../../engine/geometry/vec";
import { t } from "../../i18n/t";
import type { CommandDef } from "../types";

/**
 * §8.13's centre marks and centrelines, driven through the commands.
 *
 * ⚠ Both are a KIND OF DIMENSION, so most of what they do is machinery that was
 * already tested — the style, the renderer, DXF. What is NEW and therefore what
 * is tested here: the construction, the association, and the two refusals.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

async function run(session: CommandSession, def: CommandDef, lines: readonly string[]) {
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

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (msg) => echoes.push(msg),
  });
  return { drawing, session, echoes };
}

const dims = (d: Drawing): DimensionEntity[] =>
  [...d.all()].filter((e): e is DimensionEntity => e.type === "dimension");

const style = () => defaultDimStyles()[0];

describe("§8.13 the centreline construction", () => {
  it("gives the MIDLINE between two parallel lines", () => {
    const line = centerLineBetween(
      { a: pt(0, 0), b: pt(100, 0) },
      { a: pt(0, 20), b: pt(100, 20) },
      0,
    )!;
    expect(line).not.toBeNull();
    // Halfway up, and running along the lines rather than across them.
    for (const p of line) expect(p.y).toBeCloseTo(10, 9);
    expect(Math.abs(line[1].x - line[0].x)).toBeGreaterThan(1);
  });

  it("⚠⚠ is not fooled by two lines drawn in OPPOSITE directions", () => {
    // The defect this guards: averaging raw direction vectors of anti-parallel
    // spans gives the PERPENDICULAR bisector — a centreline at right angles to
    // the slot it should run down. The second span here is the same edge as
    // above, drawn right-to-left.
    const line = centerLineBetween(
      { a: pt(0, 0), b: pt(100, 0) },
      { a: pt(100, 20), b: pt(0, 20) },
      0,
    )!;
    expect(line).not.toBeNull();
    for (const p of line) expect(p.y).toBeCloseTo(10, 9);
    expect(Math.abs(line[1].x - line[0].x)).toBeGreaterThan(1);
  });

  it("gives the BISECTOR of two converging lines — one construction, not two", () => {
    // A 90° corner: the bisector runs at 45°.
    const line = centerLineBetween(
      { a: pt(0, 0), b: pt(100, 0) },
      { a: pt(0, 0), b: pt(0, 100) },
      0,
    )!;
    expect(line).not.toBeNull();
    const dx = line[1].x - line[0].x;
    const dy = line[1].y - line[0].y;
    expect(Math.abs(Math.abs(dy / dx) - 1)).toBeLessThan(1e-6);
  });

  it("OVERSHOOTS what it marks, by the style's extension overshoot", () => {
    const plain = centerLineBetween({ a: pt(0, 0), b: pt(100, 0) }, { a: pt(0, 20), b: pt(100, 20) }, 0)!;
    const over = centerLineBetween({ a: pt(0, 0), b: pt(100, 0) }, { a: pt(0, 20), b: pt(100, 20) }, 5)!;
    // Five at each end.
    expect(dist(over[0], over[1]) - dist(plain[0], plain[1])).toBeCloseTo(10, 9);
  });

  it("refuses a degenerate pair rather than returning a shape nobody chose", () => {
    expect(centerLineBetween({ a: pt(0, 0), b: pt(0, 0) }, { a: pt(0, 20), b: pt(100, 20) }, 0)).toBeNull();
  });
});

describe("§8.13 the centre mark is the SAME mark §8.7 draws", () => {
  it("⚠⚠ radial dimensions now draw it through the shared builder", () => {
    // The extraction's whole point. If these two ever disagree, §8.13's "one
    // notion of a centre mark in the drawing" has quietly stopped being true.
    const s = style();
    const radial = makeDimensionFields("radial", pt(20, 0), pt(20, 0), pt(60, 0), {
      vertex: pt(0, 0),
    });
    const fromRadial = radialDimensionGeometry(radial, s, "20")!.centerMark;
    expect(fromRadial.length).toBeGreaterThan(0);
    expect(fromRadial).toEqual(centerMarkStrokes(pt(0, 0), s.centerMarkSize));
  });

  it("draws nothing at all when the style's size is zero", () => {
    expect(centerMarkStrokes(pt(0, 0), 0)).toEqual([]);
    const mark = makeDimensionFields("centermark", pt(0, 0), pt(0, 0), pt(0, 0), { vertex: pt(0, 0) });
    expect(dimensionGeometry(mark, { ...style(), centerMarkSize: 0 }, "")).toBeNull();
  });
});

describe("§8.13 CENTERMARK, driven", () => {
  it("marks a circle's centre and FOLLOWS it when the circle moves", async () => {
    const { drawing, session } = harness();
    const c = makeCircle(drawing.nextId(), pt(10, 10), 5, drawing.activeLayer);
    drawing.add(c);
    drawing.setSelection([c.id]);
    await run(session, centerMarkCommand, []);

    const [mark] = dims(drawing);
    expect(mark, "no centre mark was committed").toBeDefined();
    expect(mark.dimType).toBe("centermark");
    expect(mark.vertex!.x).toBeCloseTo(10, 9);

    // §8.4: move the circle, the mark goes with it. Through the drawing's own
    // derive pass, not by calling the recompute directly.
    // ⚠ ONE entity — `replace(raw: Entity)`. Passing an array here type-checks
    // nowhere and `npx vitest` ran it anyway, reporting a missing association
    // that was entirely this test's fault. `npm test` is the instrument.
    drawing.replace({ ...c, center: pt(40, 10) });
    const after = dims(drawing)[0];
    expect(after.vertex!.x, "the mark did not follow the circle").toBeCloseTo(40, 9);
  });

  it("⚠ marks an ARC's centre — NOT its start point, which is grip 0", async () => {
    // ⚠⚠ The twin of the test above, and its absence is why the defect shipped.
    // `runCenterMark` bound `refVertex` to grip 0 under a comment saying that was
    // the centre "for both circles and arcs". It is the centre of a circle and
    // the START of an arc. The circle test passed throughout.
    const { drawing, session } = harness();
    const a = makeArc(
      drawing.nextId(),
      { center: pt(10, 10), radius: 5, startAngle: 0, endAngle: Math.PI / 2 },
      drawing.activeLayer,
    );
    drawing.add(a);
    drawing.setSelection([a.id]);
    await run(session, centerMarkCommand, []);

    const [mark] = dims(drawing);
    expect(mark, "no centre mark was committed").toBeDefined();
    // The arc's start point is (15, 10) — five units east of where this belongs.
    expect(mark.vertex!.x, "the mark sat on the arc's START point").toBeCloseTo(10, 9);
    expect(mark.vertex!.y).toBeCloseTo(10, 9);

    drawing.replace({ ...a, center: pt(40, 10) });
    const after = dims(drawing)[0];
    expect(after.vertex!.x, "the mark did not follow the arc").toBeCloseTo(40, 9);
    expect(after.vertex!.y).toBeCloseTo(10, 9);
  });

  it("⚠ REFUSES a straight line, with ITS OWN sentence rather than §8.7's", async () => {
    const { drawing, session, echoes } = harness();
    const l = makeLine(drawing.nextId(), pt(0, 0), pt(10, 0), drawing.activeLayer);
    drawing.add(l);
    drawing.setSelection([l.id]);
    await run(session, centerMarkCommand, []);

    expect(dims(drawing)).toHaveLength(0);
    expect(echoes.join(" ")).toContain(t("dim.refuse.centerMarkNeedsArcOrCircle"));
    // ⚠ And NOT §8.7's, which is what it said until driving the app showed it
    // naming two commands the drafter had not run.
    expect(echoes.join(" ")).not.toContain(t("dim.refuse.needArcOrCircle"));
  });
});

describe("§8.13 CENTERLINE, driven", () => {
  async function twoLines() {
    const { drawing, session, echoes } = harness();
    const a = makeLine(drawing.nextId(), pt(0, 0), pt(100, 0), drawing.activeLayer);
    const b = makeLine(drawing.nextId(), pt(0, 20), pt(100, 20), drawing.activeLayer);
    drawing.add(a);
    drawing.add(b);
    return { drawing, session, echoes, a, b };
  }

  /**
   * ⚠ Driven with §3.4's TYPED WINDOWS, which is how a drafter reaches one line
   * without a mouse — and the only route a test has, since CENTERLINE's picks
   * are `useExisting: false` and so cannot be arranged with `setSelection`.
   * `W x,y x,y` then Enter closes one pick.
   */
  const pickWindow = async (session: CommandSession, box: string) => {
    await settle();
    session.submitText(box);
    await settle();
    session.submitText("");
  };

  it("draws the centreline between two picked lines, and FOLLOWS one that moves", async () => {
    const { drawing, session, a, b } = await twoLines();
    const running = session.run(centerLineCommand);
    await pickWindow(session, "W -1,-1 101,1");
    await pickWindow(session, "W -1,19 101,21");
    await settle();
    await running;

    const [line] = dims(drawing);
    expect(line, "no centreline was committed").toBeDefined();
    expect(line.dimType).toBe("centerline");
    // Halfway between them.
    expect(line.origin1.y).toBeCloseTo(10, 6);
    expect(line.origin2.y).toBeCloseTo(10, 6);
    expect(line.ref1?.entityId).toBe(a.id);
    expect(line.ref2?.entityId).toBe(b.id);

    // §8.13's whole reason for resolving ENTITIES: move one line and the
    // bisector changes, though no grip the centreline names determines it.
    drawing.replace({ ...b, a: pt(0, 40), b: pt(100, 40) });
    const after = dims(drawing)[0];
    expect(after.origin1.y, "the centreline did not follow the line").toBeCloseTo(20, 6);
  });

  it("REFUSES the same line twice", async () => {
    const { drawing, session, echoes } = await twoLines();
    const running = session.run(centerLineCommand);
    await pickWindow(session, "W -1,-1 101,1");
    await pickWindow(session, "W -1,-1 101,1");
    await settle();
    await running;

    expect(dims(drawing), "a centreline was drawn against one line").toHaveLength(0);
    expect(echoes.join(" ")).toContain(t("dim.refuse.centerLineSameLine"));
  });
});
