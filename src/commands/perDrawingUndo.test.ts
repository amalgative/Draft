import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "./session";
import { lineCommand } from "./draw/line";
import { historyFor } from "../engine/commands/historyFor";
import type { CommandDef } from "./types";

/**
 * ⚠⚠ **CTRL+Z IN ONE DRAWING MUST NOT UNDO WORK IN ANOTHER.**
 *
 * This is the whole point of the multi-document work, and the brief was explicit
 * that undo must be split and tested **before any tab appears**
 * (`MULTIDOC_SESSION_PROMPT.md` (removed 2026-10-27; in git history)). The failure to design against is not a crash:
 * a half-migrated stack compiles, looks finished, and quietly undoes the wrong
 * drawing. Silent, intermittent, and it destroys work.
 *
 * ⚠ **Written through the real command path, not against the map.** Asking
 * `historyFor` for two drawings and finding two stacks proves the map works and
 * says nothing about whether COMMANDS use it — and the commands are the 65 call
 * sites that have to move. This test is meant to fail until they have.
 *
 * ⚠ **It was written before the migration finished, and seen to fail**, which is
 * this repo's rule for trusting a gate.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

/** Run a command to completion, feeding it lines as if typed. */
async function run(session: CommandSession, cmd: CommandDef, lines: string[]): Promise<void> {
  const running = session.run(cmd);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  session.cancel();
  await settle();
  await running;
}

function doc(id: string) {
  const drawing = new Drawing(id, id.toUpperCase());
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  return { drawing, session };
}

const lines = (d: Drawing) => [...d.all()].filter((e) => e.type === "line").length;

describe("two drawings open at once keep their own undo (multi-document)", () => {
  it("⚠⚠ undoing in one drawing leaves the other untouched", async () => {
    const a = doc("da");
    const b = doc("db");

    await run(a.session, lineCommand, ["0,0", "10,0", ""]);
    await run(b.session, lineCommand, ["0,0", "20,0", ""]);
    expect(lines(a.drawing), "A did not draw").toBe(1);
    expect(lines(b.drawing), "B did not draw").toBe(1);

    historyFor(a.drawing).undo();

    expect(lines(a.drawing), "undo did not reach the drawing it was asked of").toBe(0);
    expect(lines(b.drawing), "⚠ undo in A reached into B").toBe(1);
  });

  it("⚠ and redo is equally its own", async () => {
    // The other half: a shared stack would let B's redo replay A's work, which
    // is the same defect wearing the opposite sign.
    const a = doc("da2");
    const b = doc("db2");

    await run(a.session, lineCommand, ["0,0", "10,0", ""]);
    historyFor(a.drawing).undo();
    expect(lines(a.drawing)).toBe(0);

    historyFor(b.drawing).redo();
    expect(lines(a.drawing), "⚠ B's redo replayed A's work").toBe(0);
    expect(lines(b.drawing), "B gained geometry it never drew").toBe(0);
  });

  it("⚠ each stack knows only its own depth", async () => {
    // A count, because "can undo" is a boolean that a shared stack answers
    // correctly by accident whenever either drawing has work.
    const a = doc("da3");
    const b = doc("db3");
    await run(a.session, lineCommand, ["0,0", "10,0", ""]);
    await run(a.session, lineCommand, ["0,5", "10,5", ""]);
    await run(b.session, lineCommand, ["0,0", "20,0", ""]);

    historyFor(b.drawing).undo();
    expect(historyFor(b.drawing).canUndo(), "B should be empty").toBe(false);
    expect(historyFor(a.drawing).canUndo(), "A lost its stack to B's undo").toBe(true);
    expect(lines(a.drawing), "A lost geometry to B's undo").toBe(2);
  });
});
