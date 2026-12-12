import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeArc, makeLine, type Entity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { curveLength } from "../../engine/geometry/along";
import { bulgeToArc } from "../../engine/geometry/arc";
import { chamferCommand, filletCommand } from "./filletCommands";
import { historyFor } from "../../engine/commands/historyFor";

/**
 * §6.9's **Join** mode — the section's last [OPEN]: "optionally merge the two
 * lines and the new arc into one polyline".
 *
 * ⚠ **Trim mode is THREE-valued rather than Trim plus a Join flag**, because a
 * fourth state (No trim + Join) would mean nothing: with the originals left
 * untouched there is no chain to merge. The tests here are as much about that
 * shape as about the geometry — which is why the cycle itself is asserted.
 *
 * ⚠ **The mode is MODULE state**, shared by every test in the process exactly as
 * the radius and the chamfer distances are. Every test reads the mode out of the
 * command's own opening line (`modeFromLog`) and cycles to the one it wants
 * (`pressesTo`), rather than assuming what the last test left behind. A test that
 * assumed would pass or fail on its POSITION IN THE FILE.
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

/**
 * A right-angled corner, and the two lines are DIFFERENT LENGTHS and different
 * colours.
 *
 * ⚠ Both differences are load-bearing. Equal arms would make "the first picked"
 * and "the second picked" indistinguishable in the result's length, and one
 * shared colour would make "inherits the first entity picked" and "inherits
 * either" the same claim.
 */
function corner(drawing: Drawing) {
  const l1: Entity = { ...makeLine("l1", pt(0, 0), pt(10, 0), "0"), color: "red" };
  const l2: Entity = { ...makeLine("l2", pt(10, 0), pt(10, 16), "0"), color: "blue" };
  drawing.add(l1);
  drawing.add(l2);
  return { l1, l2 };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function drive(session: CommandSession, script: string[]) {
  for (const line of script) {
    await settle();
    session.submitText(line);
  }
  await settle();
}

const MODES = ["No trim", "Trim", "Join"] as const;
type Mode = (typeof MODES)[number];

/** The `Trim` presses that take the mode from whatever it is to `want`. */
function pressesTo(current: Mode, want: Mode): string[] {
  const steps = (MODES.indexOf(want) - MODES.indexOf(current) + 3) % 3;
  return Array.from({ length: steps }, () => "T");
}

/** Read the mode out of a command's opening `Current settings:` line. */
function modeFromLog(log: readonly string[]): Mode {
  const line = [...log].reverse().find((t) => t.startsWith("Current settings:"));
  if (!line) throw new Error(`no settings line in ${JSON.stringify(log)}`);
  const found = MODES.find((m) => line.endsWith(`Trim = ${m}`));
  if (!found) throw new Error(`could not read the mode from ${line}`);
  return found;
}

const polylines = (d: Drawing) => [...d.all()].filter((e) => e.type === "polyline");
const drawn = (d: Drawing) => [...d.all()];
const len = (e: Entity) => curveLength(e) ?? 0;

describe("§6.9's Join mode", () => {
  it("merges the two trimmed lines and the new ARC into ONE polyline", async () => {
    const { drawing, session, log } = harness();
    corner(drawing);
    const running = session.run(filletCommand);
    await settle();
    const setup = pressesTo(modeFromLog(log), "Join");
    // Radius 2 on a corner at (10,0): tangent points (8,0) and (10,2). Each line
    // is picked on the side that survives, away from the corner.
    await drive(session, [...setup, "R", "2", "2,0", "10,12"]);
    session.cancel();
    await running;

    expect(drawn(drawing)).toHaveLength(1);
    const [merged] = polylines(drawing);
    expect(merged).toBeDefined();
    // 8 of the first arm, a quarter turn of radius 2, then 14 of the second.
    expect(len(merged)).toBeCloseTo(8 + (Math.PI * 2) / 2 + 14, 6);
  });

  it("keeps the fillet's ARC as a bulged span rather than a chord", async () => {
    // ⚠ The assertion §6.13's defect would have failed. Before JOIN carried
    // bulges, merging a fillet replaced the arc it had just built with that
    // arc's chord — the feature deleting its own output — and the picture is a
    // corner with a flat cut across it, which looks like a CHAMFER.
    const { drawing, session, log } = harness();
    corner(drawing);
    const running = session.run(filletCommand);
    await settle();
    await drive(session, [...pressesTo(modeFromLog(log), "Join"), "R", "2", "2,0", "10,12"]);
    session.cancel();
    await running;

    const merged = polylines(drawing)[0];
    if (merged.type !== "polyline") throw new Error("no polyline");
    const curved = merged.vertices.filter((v) => v.bulge !== 0);
    expect(curved).toHaveLength(1);
    // The span is a true quarter circle centred on (8, 2), which is where a
    // radius-2 fillet of that corner has to sit. The CENTRE is the assertion
    // because a bulge of the wrong sign gives the same two endpoints.
    const at = merged.vertices.findIndex((v) => v.bulge !== 0);
    const arc = bulgeToArc(merged.vertices[at], merged.vertices[at + 1], merged.vertices[at].bulge);
    expect(arc).not.toBeNull();
    expect(arc!.center.x).toBeCloseTo(8, 6);
    expect(arc!.center.y).toBeCloseTo(2, 6);
    expect(arc!.radius).toBeCloseTo(2, 6);
  });

  it("gives the merged curve the FIRST picked entity's colour", async () => {
    // §6.9's existing rule for the connector, applied to the merged curve. The
    // two arms are red and blue, and red is picked first.
    const { drawing, session, log } = harness();
    corner(drawing);
    const running = session.run(filletCommand);
    await settle();
    await drive(session, [...pressesTo(modeFromLog(log), "Join"), "R", "2", "2,0", "10,12"]);
    session.cancel();
    await running;
    expect(polylines(drawing)[0].color).toBe("red");
  });

  it("merges a CHAMFER too — the connector is a line and the result still one object", async () => {
    const { drawing, session, log } = harness();
    corner(drawing);
    const running = session.run(chamferCommand);
    await settle();
    await drive(session, [...pressesTo(modeFromLog(log), "Join"), "D", "2", "2", "2,0", "10,12"]);
    session.cancel();
    await running;

    expect(drawn(drawing)).toHaveLength(1);
    const merged = polylines(drawing)[0];
    if (merged.type !== "polyline") throw new Error("no polyline");
    // Every span straight, and the chamfer's own is the hypotenuse of 2 and 2.
    expect(merged.vertices.every((v) => v.bulge === 0)).toBe(true);
    expect(len(merged)).toBeCloseTo(8 + Math.sqrt(8) + 14, 6);
  });

  it("merges a ZERO-RADIUS clean corner, where there is no connector at all", async () => {
    // §6.9's clean-corner tool adds nothing, so this is the case where the merge
    // has two pieces rather than three — and it is the one that would break a
    // merge written to assume a connector exists.
    const { drawing, session, log } = harness();
    corner(drawing);
    const running = session.run(filletCommand);
    await settle();
    await drive(session, [...pressesTo(modeFromLog(log), "Join"), "R", "0", "2,0", "10,12"]);
    session.cancel();
    await running;

    expect(drawn(drawing)).toHaveLength(1);
    expect(len(polylines(drawing)[0])).toBeCloseTo(10 + 16, 6);
  });

  it("merges a fillet against an ARC", async () => {
    // The other construction — `filletWithArc` rather than `filletLines` — and a
    // separate commit site, so it needs its own case rather than being covered
    // by the line-line one.
    const { drawing, session, log } = harness();
    const line = { ...makeLine("l", pt(0, 0), pt(40, 0), "0"), color: "red" };
    const arc = makeArc("a", { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 }, "0");
    drawing.add(line);
    drawing.add(arc);

    const running = session.run(filletCommand);
    await settle();
    await drive(session, [...pressesTo(modeFromLog(log), "Join"), "R", "2", "25,0", "0,10"]);
    session.cancel();
    await running;

    expect(drawn(drawing)).toHaveLength(1);
    const merged = polylines(drawing)[0];
    if (merged.type !== "polyline") throw new Error("no polyline");
    // TWO curved spans: the fillet's arc and what is left of the original arc.
    // ⚠ This is the case that says the merge carries curvature from BOTH sides —
    // a merge that only handled its own connector would leave one of them flat.
    expect(merged.vertices.filter((v) => v.bulge !== 0)).toHaveLength(2);
  });

  it("merges §6.9's PARALLEL-line semicircle into one polyline", async () => {
    // Parallel lines are the branch that ignores the radius and returns a 180°
    // arc joining the ends, so it is a different construction reaching the same
    // commit site — and the result is a U, which is a chain like any other.
    const { drawing, session, log } = harness();
    drawing.add(makeLine("p1", pt(0, 0), pt(10, 0), "0"));
    drawing.add(makeLine("p2", pt(0, 4), pt(10, 4), "0"));
    const running = session.run(filletCommand);
    await settle();
    await drive(session, [...pressesTo(modeFromLog(log), "Join"), "2,0", "2,4"]);
    session.cancel();
    await running;

    expect(drawn(drawing)).toHaveLength(1);
    const merged = polylines(drawing)[0];
    if (merged.type !== "polyline") throw new Error("no polyline");
    // Ten along, a half turn of radius 2, ten back.
    expect(len(merged)).toBeCloseTo(10 + Math.PI * 2 + 10, 6);
    expect(merged.vertices.filter((v) => v.bulge !== 0)).toHaveLength(1);
  });

  it("leaves the pieces SEPARATE in Trim mode, which is what makes Join a mode", async () => {
    // The vacuity guard for every test above: without it they would all pass
    // against a fillet that merged unconditionally, and "Join" would name
    // nothing.
    const { drawing, session, log } = harness();
    corner(drawing);
    const running = session.run(filletCommand);
    await settle();
    await drive(session, [...pressesTo(modeFromLog(log), "Trim"), "R", "2", "2,0", "10,12"]);
    session.cancel();
    await running;

    expect(drawn(drawing)).toHaveLength(3);
    expect(polylines(drawing)).toHaveLength(0);
  });

  it("leaves the originals untouched in NO TRIM mode, and adds only the arc", async () => {
    const { drawing, session, log } = harness();
    corner(drawing);
    const running = session.run(filletCommand);
    await settle();
    await drive(session, [...pressesTo(modeFromLog(log), "No trim"), "R", "2", "2,0", "10,12"]);
    session.cancel();
    await running;

    expect(drawn(drawing)).toHaveLength(3);
    expect(polylines(drawing)).toHaveLength(0);
    // Both arms are their original full length.
    expect(len(drawing.get("l1")!)).toBeCloseTo(10, 9);
    expect(len(drawing.get("l2")!)).toBeCloseTo(16, 9);
  });

  it("CYCLES the three modes rather than toggling two", async () => {
    // ⚠ The shape of the feature, asserted directly: three states on one axis.
    // A Join flag beside a Trim flag would make No-trim-and-Join reachable, and
    // there is nothing it could mean.
    const { drawing, session, log } = harness();
    corner(drawing);
    const running = session.run(filletCommand);
    await settle();
    const start = modeFromLog(log);
    await drive(session, ["T", "T", "T"]);
    session.cancel();
    await running;

    const announced = log.filter((t) => t.startsWith("Trim mode:"));
    expect(announced).toHaveLength(3);
    // Three presses come back to where they started, which two states cannot do.
    const order = MODES.indexOf(start);
    expect(announced[0]).toContain(MODES[(order + 1) % 3]);
    expect(announced[1]).toContain(MODES[(order + 2) % 3]);
    expect(announced[2]).toContain(MODES[order]);
  });

  it("says that Join TRIMS, because its name does not", async () => {
    // ⚠ The one clause a drafter would otherwise have to discover: they have
    // just chosen a mode whose name is not "Trim", and the originals are still
    // cut. The other two modes say what they do and are announced bare.
    const { drawing, session, log } = harness();
    corner(drawing);
    const running = session.run(filletCommand);
    await settle();
    await drive(session, pressesTo(modeFromLog(log), "Join"));
    session.cancel();
    await running;

    const said = log.filter((t) => t.startsWith("Trim mode:")).pop();
    expect(said).toMatch(/Join\./);
    expect(said).toMatch(/trimmed/);
  });

  it("is ONE undo step, and undo puts the two original lines back", async () => {
    // §6.9 already required a corner to be undoable whole rather than in pieces;
    // merging must not have turned it into two.
    const { drawing, session, log } = harness();
    corner(drawing);
    const running = session.run(filletCommand);
    await settle();
    await drive(session, [...pressesTo(modeFromLog(log), "Join"), "R", "2", "2,0", "10,12"]);
    session.cancel();
    await running;
    expect(drawn(drawing)).toHaveLength(1);

    historyFor(drawing).undo();
    expect(drawn(drawing)).toHaveLength(2);
    expect(len(drawing.get("l1")!)).toBeCloseTo(10, 9);
    expect(len(drawing.get("l2")!)).toBeCloseTo(16, 9);
  });
});
