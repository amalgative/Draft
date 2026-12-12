import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeSpline, type SplineEntity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { splineCommand, splineEditCommand } from "./spline";

/**
 * SPLINE and SPLINEDIT (spec.md §5.8, §14 gap 5).
 *
 * Driven headlessly, like every other command: the picks are typed coordinates
 * and the keywords are typed words, so what is being checked is the COMMAND's
 * decisions rather than the geometry — which `geometry/spline.test.ts` covers.
 */

function harness() {
  const drawing = new Drawing("d1", "Drawing1");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  return { drawing, session, log };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

const splines = (d: Drawing) =>
  [...d.all()].filter((e): e is SplineEntity => e.type === "spline");

/** Type a script of answers into a running command. */
async function drive(session: CommandSession, script: string[]) {
  for (const line of script) {
    await settle();
    session.submitText(line);
  }
  await settle();
}

describe("SPLINE collects fit points", () => {
  it("commits one spline through every point picked", async () => {
    const { drawing, session } = harness();
    const running = session.run(splineCommand);
    await drive(session, ["0,0", "10,8", "14,-2", "30,4", ""]);
    await running;

    const [s] = splines(drawing);
    expect(s.points).toEqual([pt(0, 0), pt(10, 8), pt(14, -2), pt(30, 4)]);
    expect(s.closed).toBe(false);
  });

  it("KEEPS what is drawn when Escape ends it, like LINE", async () => {
    // The picks so far are a real curve. Throwing them away for wanting to stop
    // is the one thing a drafter never means.
    const { drawing, session } = harness();
    const running = session.run(splineCommand);
    await drive(session, ["0,0", "5,5"]);
    session.cancel();
    await running;
    expect(splines(drawing)).toHaveLength(1);
    expect(splines(drawing)[0].points).toHaveLength(2);
  });

  it("draws NOTHING from a single point", async () => {
    // One point is not a curve. Two is — a straight line, which is what the
    // solve produces and is honest rather than degenerate.
    const { drawing, session } = harness();
    const running = session.run(splineCommand);
    await drive(session, ["0,0"]);
    session.cancel();
    await running;
    expect(splines(drawing)).toHaveLength(0);
  });

  it("UNDO removes the last point rather than the whole command", async () => {
    const { drawing, session } = harness();
    const running = session.run(splineCommand);
    await drive(session, ["0,0", "10,8", "14,-2", "U", "20,20", ""]);
    await running;
    expect(splines(drawing)[0].points).toEqual([pt(0, 0), pt(10, 8), pt(20, 20)]);
  });

  it("REFUSES a point coincident with the last, naming why", async () => {
    // Two coincident fit points give a zero-length span and the interpolating
    // solve divides by it — the curve comes back NaN and invisible.
    const { drawing, session, log } = harness();
    const running = session.run(splineCommand);
    await drive(session, ["0,0", "10,8", "10,8", "20,0", ""]);
    await running;
    expect(log.join(" ")).toMatch(/needs distinct points/);
    expect(splines(drawing)[0].points).toEqual([pt(0, 0), pt(10, 8), pt(20, 0)]);
  });
});

describe("Close", () => {
  it("closes the curve and commits", async () => {
    const { drawing, session } = harness();
    const running = session.run(splineCommand);
    await drive(session, ["0,0", "10,0", "5,8", "C"]);
    await running;
    const [s] = splines(drawing);
    expect(s.closed).toBe(true);
    expect(s.points).toHaveLength(3);
  });

  it("is not OFFERED before there are three points", async () => {
    // Two points closed is a doubled line, not a curve. Rather than accepting
    // it and producing something degenerate, the keyword is simply not there —
    // so `C` at that prompt is read as a coordinate and rejected as one.
    const { session } = harness();
    const running = session.run(splineCommand);
    await settle();
    session.submitText("0,0");
    await settle();
    session.submitText("10,0");
    await settle();
    expect(session.prompt).not.toMatch(/Close/);
    session.cancel();
    await running;
  });
});

describe("Tangents hold the ends", () => {
  it("stores the two directions as given", async () => {
    const { drawing, session } = harness();
    const running = session.run(splineCommand);
    await drive(session, ["0,0", "10,8", "20,0", "T", "90", "0"]);
    await running;
    const [s] = splines(drawing);
    expect(s.startTangent).toBeCloseTo(Math.PI / 2, 9);
    expect(s.endTangent).toBeCloseTo(0, 9);
  });

  it("refuses before there are two points, since there is no end to hold", async () => {
    const { session, log } = harness();
    const running = session.run(splineCommand);
    await drive(session, ["0,0", "T"]);
    expect(log.join(" ")).toMatch(/at least two points/);
    session.cancel();
    await running;
  });
});

describe("SPLINEDIT", () => {
  function drawn() {
    const h = harness();
    h.drawing.add(
      makeSpline("s1", { points: [pt(0, 0), pt(10, 8), pt(20, 0)], closed: false }, "0"),
    );
    h.drawing.setSelection(["s1"]);
    return h;
  }

  const current = (d: Drawing) => d.get("s1") as SplineEntity;

  it("toggles CLOSE, and the prompt then offers Open", async () => {
    // The prompt names the state it is in. Reading a captured entity instead of
    // the current one offers the option that was just taken.
    const { drawing, session } = drawn();
    const running = session.run(splineEditCommand);
    await settle();
    // No selection prompt: the spline is already selected, so the first thing
    // asked is the menu itself (noun-verb, §4.1).
    session.submitText("C");
    await settle();
    expect(current(drawing).closed).toBe(true);
    expect(session.prompt).toMatch(/Open/);
    session.submitText("X");
    await running;
  });

  it("EXITS on an empty Enter, which is what its stated default says", async () => {
    // The default is the word "eXit", and it lowercases to "exit" — so a
    // first-letter test on `x` let an empty Enter fall through to Add and start
    // asking for a point. A prompt whose own default does something else is
    // worse than no default.
    const { drawing, session } = drawn();
    const running = session.run(splineEditCommand);
    await drive(session, [""]);
    await running;
    expect(session.pendingKind).toBeNull();
    expect(current(drawing).points).toHaveLength(3);
  });

  it("REMOVES the fit point nearest the pick", async () => {
    const { drawing, session } = drawn();
    const running = session.run(splineEditCommand);
    await drive(session, ["R", "11,9", "X"]);
    await running;
    expect(current(drawing).points).toEqual([pt(0, 0), pt(20, 0)]);
  });

  it("refuses to remove the second-to-last point", async () => {
    // Two points is the minimum a curve can be made of; below that there is
    // nothing to draw, and ERASE is the command for getting rid of it.
    const { drawing, session, log } = harness();
    drawing.add(makeSpline("s1", { points: [pt(0, 0), pt(10, 0)], closed: false }, "0"));
    drawing.setSelection(["s1"]);
    const running = session.run(splineEditCommand);
    await drive(session, ["R", "X"]);
    await running;
    expect(log.join(" ")).toMatch(/at least two points/);
    expect(current(drawing).points).toHaveLength(2);
  });

  it("ADDS a point INTO the span it was picked near, not onto the end", async () => {
    // A drafter adding a point is refining the curve where they clicked.
    // Appending would swing the whole tail of the curve across the drawing.
    const { drawing, session } = drawn();
    const running = session.run(splineEditCommand);
    await drive(session, ["A", "5,6", "X"]);
    await running;
    const p = current(drawing).points;
    expect(p).toHaveLength(4);
    expect(p[1]).toEqual(pt(5, 6)); // between (0,0) and (10,8)
    expect(p[2]).toEqual(pt(10, 8));
  });

  it("adds into the SECOND span when the pick is nearer that one", async () => {
    const { drawing, session } = drawn();
    const running = session.run(splineEditCommand);
    await drive(session, ["A", "16,5", "X"]);
    await running;
    const p = current(drawing).points;
    expect(p[2]).toEqual(pt(16, 5));
    expect(p[3]).toEqual(pt(20, 0));
  });

  it("refuses to add a point that IS a fit point", async () => {
    const { drawing, session, log } = drawn();
    const running = session.run(splineEditCommand);
    await drive(session, ["A", "10,8", "X"]);
    await running;
    expect(log.join(" ")).toMatch(/already a fit point/);
    expect(current(drawing).points).toHaveLength(3);
  });

  it("says so when the selection holds no spline", async () => {
    const { drawing, session, log } = harness();
    drawing.add(makeSpline("s1", { points: [pt(0, 0), pt(1, 0)], closed: false }, "0"));
    // Select nothing; the command's own prompt then finds nothing.
    const running = session.run(splineEditCommand);
    await settle();
    session.submitText("");
    await running;
    expect(log.join(" ")).toMatch(/No spline selected/);
  });
});
