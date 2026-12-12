import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { orderOf } from "../../engine/scene/drawOrder";
import { CommandSession } from "../session";
import { registry } from "../registry";
import { historyFor } from "../../engine/commands/historyFor";

/**
 * §6.11's DRAWORDER, driven through the command line rather than called.
 *
 * ⚠ What these assert is the COMMAND's half: which entities move, what they are
 * measured against, and that it is one undo step. The arithmetic is
 * `drawOrder.test.ts`'s and what the renderers do with it is
 * `drawOrderAgrees.test.ts`'s.
 */

function drawingOf(n: number): Drawing {
  const d = new Drawing("d", "d");
  for (let i = 0; i < n; i++) {
    d.add(makeLine(`e${i}`, { x: 0, y: i }, { x: 10, y: i }, "0"));
  }
  return d;
}

/**
 * An answer at the command line: a typed keyword, or a PICK on the canvas.
 *
 * ⚠ The reference object is a genuine second selection, so it cannot be typed —
 * a drafter answering "above what?" is pointing. The drive has to point too, or
 * it would be testing a prompt the command does not have.
 */
type Answer = string | { pick: string };

/** Drive a command over a selection and hand back the echo log. */
async function run(
  d: Drawing,
  commandId: string,
  select: string[],
  answers: Answer[],
): Promise<string[]> {
  d.setSelection(select);
  const log: string[] = [];
  const session = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => log.push(t),
  });
  void session.run(registry.get(commandId)!);
  for (let i = 0; i < 4; i++) await Promise.resolve();
  for (const a of answers) {
    if (typeof a === "string") {
      session.submitText(a);
    } else {
      session.pointerPick({ x: 0, y: 0 }, a.pick);
      for (let i = 0; i < 4; i++) await Promise.resolve();
      // Enter FINISHES a selection prompt, which is what a drafter presses.
      session.submitText("");
    }
    for (let i = 0; i < 6; i++) await Promise.resolve();
  }
  session.cancel();
  return log;
}

const painted = (d: Drawing) => d.ordered().map((e) => e.id);

describe("DRAWORDER moves the selection", () => {
  it("sends objects to the back, which is where a stray hatch belongs", async () => {
    const d = drawingOf(6);
    await run(d, "modify.draworder", ["e5"], ["Back"]);
    expect(painted(d)[0]).toBe("e5");
  });

  it("brings objects to the front", async () => {
    const d = drawingOf(6);
    await run(d, "modify.draworder", ["e0"], ["Front"]);
    expect(painted(d)[painted(d).length - 1]).toBe("e0");
  });

  it("⚠ a whole selection travels as a GROUP, keeping its relative order", async () => {
    // The conventional behaviour, and what "bring these to the front" means. Flattening
    // them into pick order would silently restack the group.
    const d = drawingOf(8);
    await run(d, "modify.draworder", ["e1", "e3"], ["Front"]);
    const order = painted(d);
    expect(order.slice(-2)).toEqual(["e1", "e3"]);
  });

  it("⚠⚠ running it twice does not creep", async () => {
    // The moving entities are excluded from what the new value is measured
    // against. If they were not, each run would read its own value back and add
    // one — a command that rewrote the drawing every time and reported success.
    const d = drawingOf(6);
    await run(d, "modify.draworder", ["e0"], ["Front"]);
    const first = orderOf(d.get("e0")!);
    await run(d, "modify.draworder", ["e0"], ["Front"]);
    expect(orderOf(d.get("e0")!)).toBe(first);
  });

  it("is ONE undo step for the whole selection", async () => {
    const d = drawingOf(8);
    const before = painted(d);
    await run(d, "modify.draworder", ["e0", "e1", "e2"], ["Front"]);
    expect(painted(d)).not.toEqual(before);
    historyFor(d).undo();
    expect(painted(d)).toEqual(before);
  });
});

describe("Above and Under need a reference, and it is a second pick", () => {
  it("puts the selection just above the object named", async () => {
    const d = drawingOf(6);
    // The reference is answered as a second SELECTION, so the drive supplies an
    // id the way the command line takes one.
    await run(d, "modify.draworder", ["e0"], ["Above", { pick: "e3" }]);
    const order = painted(d);
    expect(order.indexOf("e0")).toBe(order.indexOf("e3") + 1);
  });

  it("puts the selection just under the object named", async () => {
    const d = drawingOf(6);
    await run(d, "modify.draworder", ["e5"], ["Under", { pick: "e2" }]);
    const order = painted(d);
    expect(order.indexOf("e5")).toBe(order.indexOf("e2") - 1);
  });

  it("⚠ refuses a reference that is one of the objects being moved", async () => {
    const d = drawingOf(6);
    const log = await run(d, "modify.draworder", ["e2"], ["Above", { pick: "e2" }]);
    expect(log.join(" ")).toMatch(/reference object is one of the objects/i);
  });
});

describe("the two shortcuts", () => {
  it("BRINGTOFRONT needs no option prompt at all", async () => {
    const d = drawingOf(6);
    await run(d, "modify.bringtofront", ["e0"], []);
    expect(painted(d)[painted(d).length - 1]).toBe("e0");
  });

  it("SENDTOBACK likewise", async () => {
    const d = drawingOf(6);
    await run(d, "modify.sendtoback", ["e5"], []);
    expect(painted(d)[0]).toBe("e5");
  });

  it("⚠ and they share DRAWORDER's exclusion rule rather than a copy of it", async () => {
    const d = drawingOf(6);
    await run(d, "modify.bringtofront", ["e0"], []);
    const first = orderOf(d.get("e0")!);
    await run(d, "modify.bringtofront", ["e0"], []);
    expect(orderOf(d.get("e0")!)).toBe(first);
  });
});
