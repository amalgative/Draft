import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeCircle, makeLine, makePoint } from "../../engine/scene/entity";
import type { CircleEntity, LineEntity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { offsetCommand } from "./trimCommands";
import { CATALOG } from "../../i18n/catalog";
import { historyFor } from "../../engine/commands/historyFor";

/**
 * §6.7's `Both` — offsetting to both sides from one pick.
 *
 * ⚠⚠ **`Multiple` is deliberately absent, and that is the finding this work
 * started from.** The register carried a row claiming OFFSET lacked the
 * conventional `Multiple`; it does not. `offsetCommand` is a `for(;;)` over
 * object-and-side picks at one distance, which IS that behaviour, unnamed. The
 * row was written by grepping the command's keyword list and inferring the rest —
 * **the keyword list is the wrong instrument for "what does this command do"** —
 * and the same mistake was made a second time, from the same grep, before the row
 * was read. `Both` is what was genuinely missing.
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
async function drive(session: CommandSession, script: string[]) {
  for (const line of script) {
    await settle();
    session.submitText(line);
  }
  await settle();
}
const lines = (d: Drawing) => [...d.all()].filter((e): e is LineEntity => e.type === "line");
const circles = (d: Drawing) => [...d.all()].filter((e): e is CircleEntity => e.type === "circle");

describe("§6.7 OFFSET Both", () => {
  it("⚠⚠ makes TWO offsets from ONE pick, one on each side", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("l1", pt(0, 0), pt(10, 0), "0"));
    const running = session.run(offsetCommand);
    await drive(session, ["2", "5,0", "Both"]);
    session.cancel();
    await running;

    const made = lines(drawing).filter((l) => l.id !== "l1");
    expect(made).toHaveLength(2);
    // One each side of y = 0 — not two copies of the same side, which is what a
    // wrong perpendicular would silently produce.
    const ys = made.map((l) => l.a.y).sort((x, y) => x - y);
    expect(ys[0]).toBeCloseTo(-2, 9);
    expect(ys[1]).toBeCloseTo(2, 9);
  });

  it("a circle gets a larger AND a smaller one", async () => {
    const { drawing, session } = harness();
    drawing.add(makeCircle("c1", pt(0, 0), 10, "0"));
    const running = session.run(offsetCommand);
    await drive(session, ["3", "10,0", "Both"]);
    session.cancel();
    await running;

    const radii = circles(drawing)
      .filter((c) => c.id !== "c1")
      .map((c) => c.radius)
      .sort((a, b) => a - b);
    expect(radii).toEqual([7, 13]);
  });

  it("⚠ counts BOTH in the tally the command reports on exit", async () => {
    const { drawing, session, log } = harness();
    drawing.add(makeLine("l1", pt(0, 0), pt(10, 0), "0"));
    const running = session.run(offsetCommand);
    await drive(session, ["2", "5,0", "Both"]);
    session.cancel();
    await running;
    expect(log.join("\n")).toContain(CATALOG["offset.echo.created.other"].replace("{count}", "2"));
  });

  it("⚠⚠ ONE undo takes back what ONE pick made", async () => {
    // Committed together deliberately. A drafter who asked for both sides does
    // not think of them as two edits, and undoing half a `Both` is a state they
    // never asked for.
    const { drawing, session } = harness();
    drawing.add(makeLine("l1", pt(0, 0), pt(10, 0), "0"));
    const running = session.run(offsetCommand);
    await drive(session, ["2", "5,0", "Both"]);
    session.cancel();
    await running;
    expect(lines(drawing)).toHaveLength(3);
    historyFor(drawing).undo();
    expect(lines(drawing)).toHaveLength(1);
  });

  it("⚠ a side that cannot be offset reports ONCE, and the other side is still made", async () => {
    // Offsetting a radius-2 circle by 5: outward is fine, inward collapses.
    const { drawing, session, log } = harness();
    drawing.add(makeCircle("c1", pt(0, 0), 2, "0"));
    const running = session.run(offsetCommand);
    await drive(session, ["5", "2,0", "Both"]);
    session.cancel();
    await running;

    const made = circles(drawing).filter((c) => c.id !== "c1");
    expect(made).toHaveLength(1);
    expect(made[0].radius).toBeCloseTo(7, 9);
    // ⚠ And the failed side SAYS SO — silently making one where two were asked
    // for is the reading of "Both" a drafter would not notice was wrong.
    expect(log.join("\n")).toContain(CATALOG["offset.refuse.collapse"]);
  });

  it("⚠⚠ refuses a POINT rather than drawing the same offset twice", async () => {
    // A point has no direction, so there is no perpendicular and no two sides.
    // The danger is not refusing: an arbitrary perpendicular puts both `through`
    // points on the same side and `offsetEntity` would honour it, reporting two
    // successes for one piece of geometry.
    const { drawing, session, log } = harness();
    drawing.add(makePoint("p1", pt(0, 0), "0"));
    const running = session.run(offsetCommand);
    await drive(session, ["2", "0,0", "Both"]);
    session.cancel();
    await running;
    expect([...drawing.all()]).toHaveLength(1);
    expect(log.join("\n")).not.toBe("");
  });
});
