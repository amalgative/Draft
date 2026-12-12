import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeArc, makeLine, type ArcEntity, type LineEntity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { chamferCommand, filletCommand } from "./filletCommands";

/**
 * CHAMFER and FILLET against an ARC, at the command line (spec.md §6.9, closing
 * §1.7).
 *
 * The geometry is `chamferCurve.test.ts`'s; what is checked here is the half
 * that lives in the command and cannot be checked without it — **which piece of
 * each entity survives**. That is decided by the picks, and it is where driving
 * the app found a bug the suite could not: the rule was "keep the end the pick
 * is nearer", which keeps the wrong piece whenever the pick is nearer the corner
 * than the far end, and is a coin flip when the pick is exactly in the middle.
 */

/** A quarter arc from (0,10) round to (10,0), and a line on from (10,0). */
function harness() {
  const drawing = new Drawing("d1", "Drawing1");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  // The line SPANS the corner at (10, 0) rather than starting there, which is
  // what makes the trim rule's reference point observable: with the line
  // starting at the corner, measuring the pick from the corner and from the cut
  // give the same answer and a wrong one cannot be told from a right one.
  const line = makeLine("l", pt(0, 0), pt(40, 0), "0");
  const arc = makeArc(
    "a",
    { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 },
    "0",
  );
  drawing.add(line);
  drawing.add(arc);
  return { drawing, session, log };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function drive(session: CommandSession, script: string[]) {
  for (const line of script) {
    await settle();
    session.submitText(line);
  }
  await settle();
}

const lineOf = (d: Drawing) => [...d.all()].find((e) => e.type === "line" && e.id === "l") as LineEntity;
const arcOf = (d: Drawing) => [...d.all()].find((e) => e.type === "arc") as ArcEntity;
const lines = (d: Drawing) => [...d.all()].filter((e) => e.type === "line") as LineEntity[];

describe("CHAMFER against an arc", () => {
  it("cuts both sides by ARC LENGTH and joins them", async () => {
    const { drawing, session } = harness();
    const running = session.run(chamferCommand);
    // Distances 3 and 3, then a pick on the line and one on the arc.
    await drive(session, ["D", "3", "3", "25,0", "7.0711,7.0711"]);
    session.cancel();
    await running;

    // The line keeps its FAR end and starts three past the corner.
    const l = lineOf(drawing);
    expect(l.a.x).toBeCloseTo(13, 6);
    expect(l.b.x).toBe(40);
    // The arc keeps the far end too, and stops 3 of ARC LENGTH from the corner:
    // 3/10 of a radian.
    expect(arcOf(drawing).startAngle).toBeCloseTo(0.3, 6);
    expect(arcOf(drawing).endAngle).toBeCloseTo(Math.PI / 2, 9);
    // And a connector appeared between the two cuts.
    const connector = lines(drawing).find((e) => e.id !== "l")!;
    expect(connector).toBeTruthy();
    expect(connector.a.x).toBeCloseTo(13, 6);
    expect(connector.b.x).toBeCloseTo(10 * Math.cos(0.3), 6);
  });

  it("keeps the piece the pick is ON, even picking near the corner", async () => {
    // The bug driving the app found. A pick at 12 is nearer the corner end than
    // the far one, so "keep the nearer end" would leave a two-unit stub and
    // throw away twenty-seven units of line.
    const { drawing, session } = harness();
    const running = session.run(chamferCommand);
    await drive(session, ["D", "3", "3", "12,0", "7.0711,7.0711"]);
    session.cancel();
    await running;

    const l = lineOf(drawing);
    expect(l.a.x).toBeCloseTo(13, 6);
    expect(l.b.x).toBe(40);
  });

  it("refuses a distance the arc has not got, saying so", async () => {
    const { drawing, session, log } = harness();
    const running = session.run(chamferCommand);
    // The quarter is 15.7 long; 20 of it does not exist.
    await drive(session, ["D", "3", "20", "25,0", "7.0711,7.0711"]);
    session.cancel();
    await running;
    expect(lineOf(drawing).a.x).toBe(0); // untouched
    expect(log.join("\n")).toMatch(/has to give past the corner/);
  });
});

describe("FILLET against an arc", () => {
  it("keeps the piece the pick is ON, even picking near the corner", async () => {
    // The same bug, in the code CHAMFER's was copied from — shipped, and
    // reachable by any pick nearer the corner than the far end.
    const { drawing, session } = harness();
    const running = session.run(filletCommand);
    await drive(session, ["R", "2", "12,0", "7.0711,7.0711"]);
    session.cancel();
    await running;

    const l = lineOf(drawing);
    // Wherever the tangent lands, the FAR end is the one that survives.
    expect(l.b.x).toBe(40);
    expect(l.a.x).toBeGreaterThan(10);
  });
});

/**
 * §6.9's CLEAN-CORNER tool at survey coordinates.
 *
 * ⚠⚠ **A chamfer of 0 and 0 must add NOTHING**, and past 4.5e6 it added a
 * zero-length LINE. Both step-backs land on the corner, and the command decides
 * whether to draw a connector by asking whether they are the same point. For two
 * LINES they are equal to the bit — `stepBack` returns `add(at, scale(dir, 0))`,
 * which is `at` exactly. The ARC branch recomputes the point from an angle, so it
 * lands ulps away, and a flat `1e-9` then read that as a real gap: measured over
 * 120 rotations, **6 of 120 at 1e7 and 56 of 120 at 1e7.5**.
 *
 * A zero-length line is the worst kind of artefact — invisible, selectable,
 * plottable, and `OFFSET` divides by its length.
 *
 * ⚠ **The straight case is the symmetric fixture and cannot express this.** Two
 * lines give exact arithmetic at every scale, so a line/line sweep is green on
 * the broken version, 120/120. The arc has to be in the corner.
 */
describe("§6.9 a 0/0 CHAMFER adds nothing, at any scale", () => {
  const SWEEP = 40;

  /**
   * ⚠⚠ **The corner is OFF-AXIS, and the first version of this test was not.**
   * With the arc about the origin and the corner at `(s, 0)`, `pointAt(angle 0)`
   * is `centre + (1, 0)·s` — exact at every scale — and `dist(t1, t2)` measured
   * **0.00e+0 from 1 to 1e9**. Reverting the fix to a flat `1e-9` passed all
   * seven scales. An axis-aligned fixture cannot express this defect, which is
   * the same trap as a symmetric span in the perpendicular test and the third
   * time in this session that the *simpler* fixture was the blind one.
   *
   * ⚠ **Swept, not sampled, and the SWEEP SIZE was measured rather than picked.**
   * At 1e7 only about one corner in ten misfires, so one configuration per scale
   * agrees with the broken version even off-axis. At 24 rotations the flat-`1e-9`
   * mutant died at 1e7.5, 1e8 and 1e9 but SURVIVED at 1e7 — the onset scale, and
   * the one the register calls reachable at ten kilometres in millimetres. 40
   * rotations puts 4 corners over the old threshold at 1e7 instead of 1, and
   * kills it there too. A sweep that is too short is a sampled test wearing a
   * loop.
   */
  function atScale(s: number, theta: number) {
    const drawing = new Drawing("d1", "Drawing1");
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    const at = { x: s * Math.cos(theta), y: s * Math.sin(theta) };
    // A horizontal line SPANNING the corner, and an arc through it about the origin.
    drawing.add(makeLine("l", pt(at.x - s * 0.5, at.y), pt(at.x + s * 0.5, at.y), "0"));
    drawing.add(
      makeArc(
        "a",
        { center: pt(0, 0), radius: s, startAngle: theta - 0.4, endAngle: theta + 0.4 },
        "0",
      ),
    );
    return { drawing, session, at };
  }

  const angleAt = (i: number) => 0.15 + (i * Math.PI) / (2.5 * SWEEP);

  it.each([1, 1e6, 1e7, 10 ** 7.5, 1e8, 1e9])(
    "at a radius of %p, 40 corners each leave ONE line and no zero-length connector",
    async (s) => {
      let spurious = 0;
      for (let i = 0; i < SWEEP; i++) {
        const th = angleAt(i);
        const { drawing, session, at } = atScale(s, th);
        const running = session.run(chamferCommand);
        await drive(session, [
          "D",
          "0",
          "0",
          `${at.x + s * 0.3},${at.y}`,
          `${s * Math.cos(th + 0.2)},${s * Math.sin(th + 0.2)}`,
        ]);
        session.cancel();
        await running;
        if (lines(drawing).length > 1) spurious++;
      }
      expect(spurious, `zero-length connectors added at radius ${s}`).toBe(0);
    },
  );

  it("⚠ and a chamfer with REAL distances still adds its connector at 1e8", async () => {
    // The control: the fix must withhold the connector only where there is none
    // to draw. A tolerance widened until everything reads as one point would pass
    // every assertion above and quietly stop CHAMFER working.
    const s = 1e8;
    const th = angleAt(3);
    const { drawing, session, at } = atScale(s, th);
    const running = session.run(chamferCommand);
    await drive(session, [
      "D",
      `${0.2 * s}`,
      `${0.2 * s}`,
      `${at.x + s * 0.3},${at.y}`,
      `${s * Math.cos(th + 0.2)},${s * Math.sin(th + 0.2)}`,
    ]);
    session.cancel();
    await running;
    expect(lines(drawing), "the genuine connector went missing").toHaveLength(2);
  });
});
