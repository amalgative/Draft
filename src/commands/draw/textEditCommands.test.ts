import { beforeEach, describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine, makeText } from "../../engine/scene/entity";
import type { TextEntity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { historyFor } from "../../engine/commands/historyFor";
import { textCommand, textEditCommand } from "./textCommands";
import { useSettingsStore } from "../../state/settingsStore";

/**
 * ⚠ TEXT asks for a BOX by default since 2026-09-29 (spec.md §8.2's ruling) —
 * a first corner, then the opposite one. This file drives the SINGLE-LINE path
 * (point, height, rotation), so it says so rather than relying on a default
 * that is no longer that path. `textBoxCommand.test.ts` drives the box.
 */
beforeEach(() => useSettingsStore.getState().setDrafting({ textSingleLine: true }));

/**
 * TEXT and TEXTEDIT through the in-place editor (spec.md §8.2, §14 gap 11).
 *
 * Driven with no DOM at all: the editor is a REQUEST, so a test answers it the
 * same way it answers a point or a distance. That is the reason it was built as
 * a request rather than as something the command opens for itself — a command
 * that reached for a textarea could only be tested by rendering one.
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

/** Let the awaited request settle before answering it. */
const settle = () => new Promise((r) => setTimeout(r, 0));

const texts = (d: Drawing) => [...d.all()].filter((e): e is TextEntity => e.type === "text");

describe("TEXT authors its content in the editor", () => {
  it("commits ONE entity holding every line", async () => {
    // The behaviour this replaced committed one entity PER LINE — the
    // conventional DTEXT, and a workaround for having no editor. §8.2 says a text
    // entity is multi-line, so the lines of one label belong in one object: they
    // then move, restyle and export as the one thing they are.
    const { drawing, session } = harness();
    const running = session.run(textCommand);
    await settle();
    session.submitText("0,0");
    await settle();
    session.submitText("2.5");
    await settle();
    session.submitText(""); // rotation default
    await settle();

    expect(session.pendingTextEdit).not.toBeNull();
    session.submitTextEdit("ROOM 101\nFINISHED FLOOR");
    await running;

    expect(texts(drawing)).toHaveLength(1);
    expect(texts(drawing)[0].content).toBe("ROOM 101\nFINISHED FLOOR");
  });

  it("hands the editor a DRAFT with the height and rotation already on it", async () => {
    // The editor places itself from the entity, so the draft has to be the real
    // one — a placeholder would put the box somewhere the committed text is not,
    // and the text would visibly jump when it committed.
    const { session } = harness();
    const running = session.run(textCommand);
    await settle();
    session.submitText("3,4");
    await settle();
    session.submitText("2");
    await settle();
    session.submitText("90");
    await settle();

    const draft = session.pendingTextEdit!.entity;
    expect(draft.at).toEqual(pt(3, 4));
    expect(draft.height).toBe(2);
    expect(draft.rotation).toBeCloseTo(Math.PI / 2, 9);
    expect(draft.content).toBe("");

    session.cancel();
    await running;
  });

  it("draws NOTHING when the editor is cancelled", async () => {
    const { drawing, session } = harness();
    const running = session.run(textCommand);
    await settle();
    session.submitText("0,0");
    await settle();
    session.submitText("2");
    await settle();
    session.submitText("");
    await settle();
    session.cancel();
    await running;
    expect([...drawing.all()]).toHaveLength(0);
  });

  it("draws nothing when the editor is committed EMPTY", async () => {
    // An empty text is invisible and unpickable — an entity a drafter could
    // find only by clicking at blank space. Better to leave nothing.
    const { drawing, session } = harness();
    const running = session.run(textCommand);
    await settle();
    session.submitText("0,0");
    await settle();
    session.submitText("2");
    await settle();
    session.submitText("");
    await settle();
    session.submitTextEdit("");
    await running;
    expect([...drawing.all()]).toHaveLength(0);
  });

  it("still accepts `\\P` as a hard break, for a typed drawing script", async () => {
    // The escape §8.2 documents does not go away because the editor exists —
    // it is how multi-line text is reachable from a script or a macro, where
    // there is no editor to type Enter into.
    const { drawing, session } = harness();
    const running = session.run(textCommand);
    await settle();
    session.submitText("0,0");
    await settle();
    session.submitText("2");
    await settle();
    session.submitText("");
    await settle();
    session.submitTextEdit("A\\PB");
    await running;
    expect(texts(drawing)[0].content).toBe("A\nB");
  });
});

describe("TEXTEDIT re-opens an existing text", () => {
  /** A drawing with one text and one line, and the text selected. */
  function drawn() {
    const h = harness();
    h.drawing.addMany([
      makeText("t1", pt(1, 2), "OLD", 2, "0"),
      makeLine("l1", pt(0, 0), pt(5, 0), "0"),
    ]);
    return h;
  }

  it("opens on the SELECTED text and commits the change as one undo step", async () => {
    const { drawing, session } = drawn();
    drawing.setSelection(["t1"]);
    const running = session.run(textEditCommand);
    await settle();

    expect(session.pendingTextEdit?.entity.id).toBe("t1");
    session.submitTextEdit("NEW\nTEXT");
    await running;

    expect((drawing.get("t1") as TextEntity).content).toBe("NEW\nTEXT");
    historyFor(drawing).undo();
    expect((drawing.get("t1") as TextEntity).content).toBe("OLD");
  });

  it("IGNORES a selected line and says so when nothing is text", async () => {
    // A drafter who picked the wrong thing gets a reason. Silently doing
    // nothing looks like the command is broken.
    const { drawing, session, log } = drawn();
    drawing.setSelection(["l1"]);
    await session.run(textEditCommand);
    expect(session.pendingTextEdit).toBeNull();
    expect(log.join(" ")).toMatch(/No text selected/);
  });

  it("edits each of SEVERAL selected texts in turn", async () => {
    // Editing a column of labels is one command rather than one per label.
    const { drawing, session } = harness();
    drawing.addMany([
      makeText("a", pt(0, 0), "one", 2, "0"),
      makeText("b", pt(0, 5), "two", 2, "0"),
    ]);
    drawing.setSelection(["a", "b"]);
    const running = session.run(textEditCommand);
    await settle();

    expect(session.pendingTextEdit?.entity.id).toBe("a");
    session.submitTextEdit("ONE");
    await settle();
    expect(session.pendingTextEdit?.entity.id).toBe("b");
    session.submitTextEdit("TWO");
    await running;

    expect((drawing.get("a") as TextEntity).content).toBe("ONE");
    expect((drawing.get("b") as TextEntity).content).toBe("TWO");
  });

  it("STOPS at a cancel rather than advancing to the next one", async () => {
    // Escape means "stop", not "skip". Advancing would make it impossible to
    // get out of a long selection without editing every label in it.
    const { drawing, session } = harness();
    drawing.addMany([
      makeText("a", pt(0, 0), "one", 2, "0"),
      makeText("b", pt(0, 5), "two", 2, "0"),
    ]);
    drawing.setSelection(["a", "b"]);
    const running = session.run(textEditCommand);
    await settle();
    session.cancel();
    await running;

    expect(session.pendingTextEdit).toBeNull();
    expect((drawing.get("a") as TextEntity).content).toBe("one");
    expect((drawing.get("b") as TextEntity).content).toBe("two");
  });

  it("records NO undo step when the text comes back unchanged", async () => {
    // Opening an editor and closing it is not an edit. A step for it would make
    // Ctrl+Z do nothing visible, which is worse than doing nothing at all.
    const { drawing, session } = drawn();
    drawing.setSelection(["t1"]);
    const before = historyFor(drawing).entries().length;
    const running = session.run(textEditCommand);
    await settle();
    session.submitTextEdit("OLD");
    await running;
    expect(historyFor(drawing).entries().length).toBe(before);
  });

  it("ACCEPTS an empty result, unlike TEXT", async () => {
    // Clearing a label is a thing a drafter does; ERASE is how the object goes.
    // TEXT refuses an empty because there would be no object to erase.
    const { drawing, session } = drawn();
    drawing.setSelection(["t1"]);
    const running = session.run(textEditCommand);
    await settle();
    session.submitTextEdit("");
    await running;
    expect((drawing.get("t1") as TextEntity).content).toBe("");
  });
});

describe("the request itself", () => {
  it("is CANCELLED by Escape, and reports it as cancelled rather than empty", async () => {
    // The two outcomes have to stay distinguishable: TEXT abandons a new entity
    // on a cancel and refuses an empty commit, while TEXTEDIT blanks an
    // existing one on an empty commit and leaves it alone on a cancel.
    const { session } = harness();
    let result: unknown;
    const running = session.run({
      id: "t",
      title: "t",
      aliases: ["t"],
      run: async (ctx) => {
        result = await ctx.editText({
          entity: makeText("x", pt(0, 0), "hi", 2, "0"),
          prompt: "type",
        });
      },
    });
    await settle();
    session.cancel();
    await running;
    expect(result).toEqual({ kind: "cancelled" });
  });

  it("swallows command-line input while it is open", async () => {
    // The editor has focus and is the input surface. A stray keystroke reaching
    // the command line would appear in the transcript as though the command had
    // received it — and would resolve nothing, since the request is not a
    // string request.
    const { session, log } = harness();
    const running = session.run({
      id: "t",
      title: "t",
      aliases: ["t"],
      run: async (ctx) => {
        await ctx.editText({
          entity: makeText("x", pt(0, 0), "hi", 2, "0"),
          prompt: "type",
        });
      },
    });
    await settle();
    const before = log.length;
    session.submitText("LINE");
    expect(log.length).toBe(before);
    expect(session.pendingTextEdit).not.toBeNull();
    session.cancel();
    await running;
  });
});
