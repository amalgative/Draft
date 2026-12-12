import { describe, expect, test } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { makeCircle, makeLine } from "../../engine/scene/entity";
import { historyFor } from "../../engine/commands/historyFor";
import { AddEntitiesCommand, ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { oopsCommand, needsErasedSet } from "./oopsCommand";
import { eraseCommand } from "./erase";
import { availabilityOf } from "../availability";
import { pt } from "../../engine/geometry/vec";

/**
 * OOPS (spec.md §4.5), and the contradiction it resolves.
 *
 * ⚠ **§0's dropped-features table said "`OOPS` — Dropped, undo covers it", and
 * §4.5 listed it as [OPEN] in the same document.** §0 is the one that was wrong,
 * and the whole feature is the difference: §4.5's own sentence is "restores the
 * most recently erased set **without undoing the commands executed since**".
 *
 * So the test that matters most is the one undo cannot pass — erase, then draw,
 * then restore, and the drawing afterwards has BOTH.
 */
const L = "0";
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("Plan", "Plan");
  drawing.setLayers(defaultLayers());
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session, echoes };
}

/** Erase `ids` through the real ERASE command, so the undo entry is the real one. */
async function erase(session: CommandSession, drawing: Drawing, ids: string[]) {
  drawing.setSelection(ids);
  const running = session.run(eraseCommand);
  await settle();
  await running;
}

const ids = (d: Drawing) => [...d.modelSpace().all()].map((e) => e.id).sort();

// ⚠ The `beforeEach` that cleared a shared stack is gone: undo is PER DRAWING
// now, and each test builds its own drawing, so there is no longer a stale erase
// from a previous test for OOPS to find.

describe("OOPS restores without unwinding", () => {
  test("the work done SINCE the erase survives — which is the whole point", () => {
    // ⚠ The test undo cannot pass. Erase A, draw B, OOPS: the drawing holds
    // both. An undo here would take B away and leave the drafter re-drawing it.
    const { drawing, session } = harness();
    drawing.add(makeLine("A", pt(0, 0), pt(10, 0), L));

    return (async () => {
      await erase(session, drawing, ["A"]);
      expect(ids(drawing)).toEqual([]);

      historyFor(drawing).execute(new AddEntitiesCommand(drawing, [makeCircle("B", pt(5, 5), 2, L)]));
      expect(ids(drawing)).toEqual(["B"]);

      await session.run(oopsCommand);
      expect(ids(drawing)).toEqual(["A", "B"]);
    })();
  });

  test("restores the WHOLE set, and the exact objects", () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("A", pt(0, 0), pt(10, 0), L));
    drawing.add(makeCircle("B", pt(5, 5), 2, L));

    return (async () => {
      await erase(session, drawing, ["A", "B"]);
      await session.run(oopsCommand);
      expect(ids(drawing)).toEqual(["A", "B"]);
      // The objects themselves, not stand-ins: the circle comes back a circle.
      expect(drawing.get("B")?.type).toBe("circle");
    })();
  });

  test("it is ONE undoable step, and undoing it erases them again", () => {
    // §4.2 without exception. ⚠ And undoing PAST it must not double-add: the
    // stack is LIFO, so OOPS comes off before the erase it read from.
    const { drawing, session } = harness();
    drawing.add(makeLine("A", pt(0, 0), pt(10, 0), L));

    return (async () => {
      await erase(session, drawing, ["A"]);
      await session.run(oopsCommand);
      expect(ids(drawing)).toEqual(["A"]);

      historyFor(drawing).undo();
      expect(ids(drawing)).toEqual([]);
      historyFor(drawing).undo();
      expect(ids(drawing)).toEqual(["A"]);
    })();
  });

  test("takes the MOST RECENT erase, not the first", () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("A", pt(0, 0), pt(10, 0), L));
    drawing.add(makeCircle("B", pt(5, 5), 2, L));

    return (async () => {
      await erase(session, drawing, ["A"]);
      await erase(session, drawing, ["B"]);
      await session.run(oopsCommand);
      expect(ids(drawing)).toEqual(["B"]);
    })();
  });

  test("looks PAST the commands since, so an erase buried under work is found", () => {
    // The pair for the test above: "most recent erase" is not "most recent
    // command", and a build that only checked the top of the stack would pass
    // every other test here.
    const { drawing, session } = harness();
    drawing.add(makeLine("A", pt(0, 0), pt(10, 0), L));

    return (async () => {
      await erase(session, drawing, ["A"]);
      historyFor(drawing).execute(new AddEntitiesCommand(drawing, [makeCircle("B", pt(5, 5), 2, L)]));
      historyFor(drawing).execute(new AddEntitiesCommand(drawing, [makeCircle("C", pt(9, 9), 2, L)]));
      await session.run(oopsCommand);
      expect(ids(drawing)).toEqual(["A", "B", "C"]);
    })();
  });
});

describe("what OOPS refuses", () => {
  test("is unavailable when nothing has been erased", () => {
    // ⚠ The predicate and the runtime guard are one sentence (§11.5), asserted
    // for every predicated command in `availability.test.ts`; this says WHICH
    // state it is about.
    const { drawing } = harness();
    drawing.add(makeLine("A", pt(0, 0), pt(10, 0), L));
    expect(needsErasedSet(availabilityOf(drawing))).toMatch(/Nothing has been erased/);
  });

  test("an UNDONE erase is not the most recently erased set", () => {
    // ⚠ The drafter has already taken it back, so there is nothing to restore —
    // and `lastErased` searches the UNDO stack only, which is what makes that
    // true rather than a second check. The message is the "nothing erased" one
    // rather than "already in the drawing", and that is the accurate sentence:
    // after an undo, nothing has been erased.
    const { drawing, session, echoes } = harness();
    drawing.add(makeLine("A", pt(0, 0), pt(10, 0), L));

    return (async () => {
      await erase(session, drawing, ["A"]);
      historyFor(drawing).undo();
      expect(ids(drawing)).toEqual(["A"]);

      await session.run(oopsCommand);
      expect(echoes.join("\n")).toMatch(/Nothing has been erased/);
      expect(ids(drawing)).toEqual(["A"]);
    })();
  });

  test("running it TWICE restores once and then says so", () => {
    const { drawing, session, echoes } = harness();
    drawing.add(makeLine("A", pt(0, 0), pt(10, 0), L));

    return (async () => {
      await erase(session, drawing, ["A"]);
      await session.run(oopsCommand);
      await session.run(oopsCommand);
      expect(ids(drawing)).toEqual(["A"]);
      expect(echoes.join("\n")).toMatch(/already in the drawing/);
    })();
  });

  test("a MODIFY that deleted something is not an erase", () => {
    // ⚠ The rule the `erased` field exists to express: a TRIM that splits an
    // entity removes one and creates two, and resurrecting the one it consumed
    // would put the pre-trim geometry back on top of the trimmed result. Only a
    // pure deletion offers itself to OOPS.
    const { drawing, session, echoes } = harness();
    drawing.add(makeLine("A", pt(0, 0), pt(10, 0), L));
    const a = drawing.get("A")!;

    return (async () => {
      historyFor(drawing).execute(new ModifyEntitiesCommand(drawing, [a], [], "Consume"));
      expect(ids(drawing)).toEqual([]);
      await session.run(oopsCommand);
      expect(echoes.join("\n")).toMatch(/Nothing has been erased/);
      expect(ids(drawing)).toEqual([]);
    })();
  });
});
