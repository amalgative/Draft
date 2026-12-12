import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "./session";
import { historyFor } from "../engine/commands/historyFor";
import { registry } from "./registry";
import { lineCommand } from "./draw/line";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";

/**
 * ⚠⚠ **ONE COMMAND IS ONE UNDO STEP — for the commands that LOOP, which is where
 * nothing was asserting it.**
 *
 * `session.run` groups whatever a command executed (`history.ts`'s
 * `GroupedCommand`). The defect that forced it was REGION's erase-then-commit
 * pair, and that is gated in `regionShips.test.ts`. **These are the OTHER shape:
 * a command that pushes one entry per segment, per target, per anything.**
 *
 * ⚠⚠ **They are here because an instrument said they were not.** Grouping was
 * measured by instrumenting `session.run` and driving it with the whole suite —
 * 7,605 tests — which reported ELEVEN commands ever pushing more than one entry.
 * `draw.line` and `modify.trim` were NOT among them, and both do: LINE leaves one
 * entry per segment and TRIM one per target. The suite simply never drew a
 * second segment or trimmed a second object while anything was counting.
 *
 * **So "the suite found one exception" and "there is one exception" were
 * different claims**, and the gap was exactly the commands whose multi-entry
 * behaviour no test asserted — which is the set that would be regrouped
 * silently. Measured by hand with grouping disabled:
 *
 *     LINE, three segments   3 entries → 1
 *     TRIM, two targets      2 entries → 1
 *
 * ⚠ Both are what other CAD programs do: `U` after the command undoes the whole
 * command, and LINE's in-command `Undo` keyword still removes just the last
 * segment because that happens BEFORE the group is formed.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("u", "U");
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  return { drawing, session, history: historyFor(drawing) };
}

describe("a command that loops still leaves ONE step", () => {
  it("⚠ LINE: three segments, one undo entry, and one undo removes all three", async () => {
    const { drawing, session, history } = harness();
    const running = session.run(lineCommand);
    await settle();
    for (const p of ["0,0", "10,0", "10,10", "20,10"]) {
      session.submitText(p);
      await settle();
    }
    session.submitText("");
    await running;

    expect([...drawing.all()], "three segments should have been drawn").toHaveLength(3);
    expect(history.entries().map((e) => e.label)).toEqual(["Line"]);

    history.undo();
    expect([...drawing.all()], "one undo must remove the whole polyline run").toHaveLength(0);
    history.redo();
    expect([...drawing.all()], "and one redo must bring all three back").toHaveLength(3);
  });

  it("⚠ LINE's in-command Undo still removes ONE segment, because it runs before the group", async () => {
    const { drawing, session } = harness();
    const running = session.run(lineCommand);
    await settle();
    for (const p of ["0,0", "10,0", "10,10"]) {
      session.submitText(p);
      await settle();
    }
    expect([...drawing.all()], "two segments so far").toHaveLength(2);
    // ⚠⚠ The keyword, not the history. Grouping must not take this away — it is
    // the drafter's way to drop a mis-clicked segment without leaving the
    // command, and it happens while the command is still running.
    session.submitText("Undo");
    await settle();
    expect([...drawing.all()], "the Undo keyword should drop the last segment").toHaveLength(1);
    session.submitText("");
    await running;
  });

  it("⚠ TRIM: two targets, one undo entry", async () => {
    const { drawing, session, history } = harness();
    drawing.add(makeLine(drawing.nextId(), pt(0, 1), pt(10, 1), drawing.activeLayer));
    drawing.add(makeLine(drawing.nextId(), pt(0, 3), pt(10, 3), drawing.activeLayer));
    const cutter = drawing.nextId();
    drawing.add(makeLine(cutter, pt(5, 0), pt(5, 5), drawing.activeLayer));
    drawing.setSelection([cutter]);

    const running = session.run(registry.get("modify.trim")!);
    await settle();
    for (const p of ["2,1", "2,3"]) {
      session.submitText(p);
      await settle();
    }
    session.submitText("");
    await settle();
    session.cancel();
    await settle();
    await running;

    // ⚠ Anti-vacuity: if TRIM refused or cut nothing there would be no entry at
    // all, and "one entry" would pass for the wrong reason.
    const labels = history.entries().map((e) => e.label);
    expect(labels, "TRIM did not cut anything").not.toEqual([]);
    expect(labels).toEqual(["Trim"]);
  });
});
