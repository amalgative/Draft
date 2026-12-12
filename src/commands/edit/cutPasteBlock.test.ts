import { beforeEach, describe, expect, it, vi } from "vitest";
import { cutClipCommand, pasteBlockCommand } from "./clipboardCommands";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import { runGesture } from "../gesture";
import { historyFor } from "../../engine/commands/historyFor";
import { makeLine } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";

/**
 * §6.15's CUTCLIP and PASTEBLOCK (requested 2026-09-02 — the gap list against other
 * CAD programs).
 *
 * ⚠⚠ **A fake clipboard, because there is no real one here.** `navigator.clipboard`
 * does not exist under vitest, and the commands are written against the WEB api
 * on purpose (`tabCommands.ts` settled that) — so the seam is stubbed and what
 * is tested is everything on Draft's side of it.
 */
let held = "";
beforeEach(() => {
  held = "";
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      clipboard: {
        writeText: vi.fn(async (s: string) => void (held = s)),
        readText: vi.fn(async () => held),
      },
    },
  });
});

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

const lines = (d: Drawing) => [...d.modelSpace().all()].filter((e) => e.type === "line");

describe("CUTCLIP", () => {
  it("⚠⚠ copies and then erases, in that order", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("a", pt(0, 0), pt(10, 10), drawing.activeLayer));
    drawing.setSelection(["a"]);

    await runGesture(session, cutClipCommand, []);

    expect(lines(drawing), "the object was not erased").toHaveLength(0);
    expect(held, "nothing reached the clipboard").not.toBe("");
  });

  it("⚠⚠ erases NOTHING when the clipboard write fails", async () => {
    /**
     * The one ordering in which this command loses work. A platform can refuse a
     * clipboard write; erasing first and discovering that afterwards would
     * destroy the objects and leave nothing to paste.
     */
    const { drawing, session, log } = harness();
    drawing.add(makeLine("a", pt(0, 0), pt(10, 10), drawing.activeLayer));
    drawing.setSelection(["a"]);
    (navigator.clipboard.writeText as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error("denied"),
    );

    await runGesture(session, cutClipCommand, []);

    expect(lines(drawing), "it erased the object it could not copy").toHaveLength(1);
    expect(log.join(" ")).toMatch(/clipboard/i);
  });

  it("⚠ the erase is ONE undoable step", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("a", pt(0, 0), pt(10, 10), drawing.activeLayer));
    drawing.add(makeLine("b", pt(0, 5), pt(10, 5), drawing.activeLayer));
    drawing.setSelection(["a", "b"]);

    await runGesture(session, cutClipCommand, []);
    expect(lines(drawing)).toHaveLength(0);

    historyFor(drawing).undo();
    expect(lines(drawing), "one undo did not bring the whole cut back").toHaveLength(2);
  });
});

describe("PASTEBLOCK", () => {
  it("⚠⚠ lands as a DEFINITION plus one reference, in one step", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("a", pt(0, 0), pt(10, 10), drawing.activeLayer));
    drawing.setSelection(["a"]);
    await runGesture(session, cutClipCommand, []);

    await runGesture(session, pasteBlockCommand, ["widget", "0,0"]);

    const def = drawing.blockByName("widget");
    expect(def, "no definition was written").toBeDefined();
    expect(def!.entities.length).toBeGreaterThan(0);
    const refs = [...drawing.modelSpace().all()].filter((e) => e.type === "blockref");
    expect(refs, "no reference was inserted").toHaveLength(1);

    /**
     * ⚠⚠ **The definition and the reference leave TOGETHER.** A direct
     * `setBlock` would leave the row behind on Ctrl+Z, and the version log would
     * never hear about it — the exact defect `BLOCK` records having had, which
     * is why this goes through `RestoreCommand`.
     */
    historyFor(drawing).undo();
    expect(drawing.blockByName("widget"), "the definition outlived its undo").toBeUndefined();
    expect([...drawing.modelSpace().all()].filter((e) => e.type === "blockref")).toHaveLength(0);
  });

  it("⚠⚠ refuses a name already in use, at the PROMPT", async () => {
    /**
     * `BLOCK`'s shape: a name already taken is a thing to say while the drafter
     * can still type another one, not a refusal after the paste is assembled.
     *
     * ⚠⚠ **The first version asserted `outcome.asking`, and a mutant that
     * removed the validator SURVIVED it.** With no validator the command accepts
     * the name and goes on to ask for the insertion point — so it is still
     * "asking" either way, and the assertion could not tell the two apart.
     * **A test that watches the command's STATE cannot see a refusal that
     * changes which question is being asked.** It watches what was said, and
     * what the block table holds.
     */
    const { drawing, session, log } = harness();
    drawing.add(makeLine("a", pt(0, 0), pt(10, 10), drawing.activeLayer));
    drawing.setSelection(["a"]);
    await runGesture(session, cutClipCommand, []);
    await runGesture(session, pasteBlockCommand, ["widget", "0,0"]);
    const firstContents = drawing.blockByName("widget")!.entities.length;

    drawing.add(makeLine("b", pt(0, 5), pt(10, 5), drawing.activeLayer));
    drawing.add(makeLine("c", pt(0, 6), pt(10, 6), drawing.activeLayer));
    drawing.setSelection(["b", "c"]);
    await runGesture(session, cutClipCommand, []);
    await runGesture(session, pasteBlockCommand, ["widget"]);
    session.cancel();

    expect(log.join(" "), "the name was taken and nothing said so").toMatch(/already|taken|use/i);
    expect(
      drawing.blockByName("widget")!.entities.length,
      "a second paste redefined the block under the name it was refused",
    ).toBe(firstContents);
    expect(
      [...drawing.modelSpace().all()].filter((e) => e.type === "blockref"),
      "a second reference was inserted under a refused name",
    ).toHaveLength(1);
  });

  it("⚠ refuses content that is not Draft's, by name", async () => {
    // The system clipboard mostly holds somebody's email, and a paste that tried
    // to build entities out of prose would fail somewhere far from here.
    const { session, log } = harness();
    held = "Dear Bob, please find attached";
    await runGesture(session, pasteBlockCommand, []);
    expect(log.join(" ")).toMatch(/clipboard|draft/i);
  });
});
