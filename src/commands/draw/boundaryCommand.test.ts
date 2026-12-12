import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine, type PolylineEntity } from "../../engine/scene/entity";
import { historyFor } from "../../engine/commands/historyFor";
import { CommandSession } from "../session";
import { registry } from "../registry";

/**
 * §5.12's BOUNDARY, driven.
 *
 * **The fixture is a room drawn as overlapping walls**, and that is the whole
 * argument for the command rather than a convenience of the test: not one of the
 * four sides is a closed object, so no command that takes an OBJECT can be
 * handed this region. §7.6's search is the only thing that can answer it.
 */
async function run(d: Drawing, answers: string[]): Promise<string[]> {
  const log: string[] = [];
  const session = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => log.push(t),
  });
  void session.run(registry.get("draw.boundary")!);
  for (let i = 0; i < 4; i++) await Promise.resolve();
  for (const a of answers) {
    session.submitText(a);
    for (let i = 0; i < 8; i++) await Promise.resolve();
  }
  session.cancel();
  return log;
}

const polylines = (d: Drawing): PolylineEntity[] =>
  [...d.modelSpace().all()].filter((e): e is PolylineEntity => e.type === "polyline");

/** Four walls that OVERLAP at the corners — no closed object anywhere. */
function room(): Drawing {
  const d = new Drawing("d", "D");
  d.add(makeLine("w1", { x: -1, y: 0 }, { x: 11, y: 0 }, "0"));
  d.add(makeLine("w2", { x: 10, y: -1 }, { x: 10, y: 11 }, "0"));
  d.add(makeLine("w3", { x: 11, y: 10 }, { x: -1, y: 10 }, "0"));
  d.add(makeLine("w4", { x: 0, y: 11 }, { x: 0, y: -1 }, "0"));
  return d;
}

describe("BOUNDARY", () => {
  it("traces a room whose walls are four overlapping lines", async () => {
    const d = room();
    const log = await run(d, ["5,5"]);
    const made = polylines(d);
    expect(made).toHaveLength(1);
    expect(made[0].closed, "a boundary that is not closed is not a boundary").toBe(true);
    expect(log.join(" ")).toContain("1 boundary polyline created");
  });

  it("⚠ leaves the loop OPEN-ENDED in the array, with `closed` carrying the last edge", async () => {
    // The arrangement returns faces without a repeated closing point and a
    // polyline wants exactly that. Closing the array as well leaves a
    // zero-length segment at the start of every boundary — invisible, grip-
    // selectable, and something OFFSET divides by.
    const d = room();
    await run(d, ["5,5"]);
    const v = polylines(d)[0].vertices;
    const first = v[0];
    const last = v[v.length - 1];
    expect(first.x === last.x && first.y === last.y).toBe(false);
  });

  it("traces the room AND the column standing in it", async () => {
    // §5.12: emitting only the outer loop would hand back a boundary enclosing
    // the column as though it were floor, which is wrong for both things a
    // drafter does next — hatching it and measuring it.
    const d = room();
    d.add(makeLine("c1", { x: 4, y: 4 }, { x: 6, y: 4 }, "0"));
    d.add(makeLine("c2", { x: 6, y: 4 }, { x: 6, y: 6 }, "0"));
    d.add(makeLine("c3", { x: 6, y: 6 }, { x: 4, y: 6 }, "0"));
    d.add(makeLine("c4", { x: 4, y: 6 }, { x: 4, y: 4 }, "0"));
    const log = await run(d, ["1,1"]);
    expect(polylines(d).length).toBeGreaterThan(1);
    expect(log.join(" ")).toContain("boundary polylines created");
  });

  it("commits every loop as ONE undoable step", async () => {
    // A boundary and its islands describe one region, and half of that is not a
    // thing anybody wants back.
    const d = room();
    d.add(makeLine("c1", { x: 4, y: 4 }, { x: 6, y: 4 }, "0"));
    d.add(makeLine("c2", { x: 6, y: 4 }, { x: 6, y: 6 }, "0"));
    d.add(makeLine("c3", { x: 6, y: 6 }, { x: 4, y: 6 }, "0"));
    d.add(makeLine("c4", { x: 4, y: 6 }, { x: 4, y: 4 }, "0"));
    await run(d, ["1,1"]);
    expect(polylines(d).length).toBeGreaterThan(1);
    historyFor(d).undo();
    expect(polylines(d), "one undo must take the whole boundary").toHaveLength(0);
  });

  it("refuses a point enclosed by nothing, in §7.6's own words", async () => {
    const d = new Drawing("d", "D");
    d.add(makeLine("l1", { x: 0, y: 0 }, { x: 10, y: 0 }, "0"));
    const log = await run(d, ["5,5"]);
    expect(polylines(d)).toHaveLength(0);
    // The refusal names a command a drafter can type, which is what makes it
    // actionable rather than merely polite.
    expect(log.join(" ")).toContain("HPGAPTOL");
  });
});
