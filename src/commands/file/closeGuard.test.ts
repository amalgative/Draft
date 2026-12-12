import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { CommandSession } from "../session";
import { allowDiscard, guardUnsavedClose, resetCloseGuard } from "./closeGuard";
import { closeCommand } from "./closeCommand";
import {
  addDocument,
  closeDocument,
  documents,
  resetDocuments,
  serveBeforeClose,
  serveDocuments,
  type DraftDocument,
} from "../../state/documents";

/**
 * Closing a drawing that has unsaved work — found by USE, 2026-08-19.
 *
 * ⚠⚠ **The tab's ✕ destroyed the drawing and asked nothing.** A dirty,
 * never-saved drawing — geometry, layers and block definitions — went with one
 * click, and closing the last tab refilled the window with a blank one, so the
 * app looked like it had simply started over. Nothing prompted anywhere.
 *
 * ⚠ Every case here is about the two halves being kept together: the REFUSAL,
 * and the way OUT of it. A veto whose escape hatch does not work is the trap it
 * was written to prevent.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

let served: (() => void) | null = null;
let unhook: (() => void) | null = null;
const echoes: string[] = [];

function makeDoc(id: string, name = id): DraftDocument {
  const drawing = new Drawing(id, name);
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session };
}

/** The shell's real composition: the guard vetoes, `CLOSE` gets past it. */
function installGuard(): void {
  unhook = serveBeforeClose((id) => {
    const doc = documents().find((d) => d.drawing.id === id);
    if (!doc) return true;
    return guardUnsavedClose(doc.drawing, (t) => doc.session.echo(t, "error"));
  });
}

afterEach(() => {
  unhook?.();
  served?.();
  unhook = null;
  served = null;
  resetDocuments();
  resetCloseGuard();
  echoes.length = 0;
});

const dirty = (d: Drawing) => d.add(makeLine("e1", { x: 0, y: 0 }, { x: 1, y: 1 }, d.activeLayer));

describe("the guard itself", () => {
  it("lets an UNMODIFIED drawing go without a word", () => {
    const said: string[] = [];
    const d = new Drawing("d", "Drawing1");
    expect(guardUnsavedClose(d, (t) => said.push(t))).toBe(true);
    // ⚠ Silence matters: a confirmation on a drawing nobody edited is the
    // prompt `OPEN` used to show, and it trained drafters to dismiss it.
    expect(said, "it spoke about a drawing with nothing to lose").toEqual([]);
  });

  it("REFUSES a modified one, and names both ways forward", () => {
    const said: string[] = [];
    const d = new Drawing("d", "Drawing1");
    dirty(d);
    expect(guardUnsavedClose(d, (t) => said.push(t))).toBe(false);
    expect(said).toHaveLength(1);
    // ⚠ Both, not one. "SAVE first" alone leaves somebody with a scratch
    // drawing they want to bin no way to do it.
    expect(said[0], "the refusal does not name SAVE").toMatch(/SAVE/);
    expect(said[0], "the refusal does not name its own way out").toMatch(/CLOSE/);
    expect(said[0]).toContain("Drawing1");
  });

  it("lets an AUTHORISED discard through, once", () => {
    const d = new Drawing("d", "Drawing1");
    dirty(d);
    allowDiscard(d.id);
    expect(guardUnsavedClose(d, () => {})).toBe(true);
    // ⚠⚠ CONSUMED. Ids are reused across a session's tabs, and an
    // authorisation that survived would answer a question nobody asked.
    expect(
      guardUnsavedClose(d, () => {}),
      "the discard stayed authorised after it was used",
    ).toBe(false);
  });
});

describe("CLOSE, the way out", () => {
  it("keeps the drawing when the answer is not YES", async () => {
    served = serveDocuments(() => makeDoc("spare", "Spare"));
    const doc = addDocument(makeDoc("d1", "Drawing1"));
    dirty(doc.drawing);
    installGuard();

    const running = doc.session.run(closeCommand);
    await settle();
    doc.session.submitText("No");
    await running;

    expect(documents().map((d) => d.drawing.id), "a No closed the drawing").toContain("d1");
    expect(echoes.join(" | ")).toContain("was left open");
  });

  it("gets PAST the veto on YES — the refusal is not a trap", async () => {
    served = serveDocuments(() => makeDoc("spare", "Spare"));
    addDocument(makeDoc("d1", "Drawing1"));
    const doc = addDocument(makeDoc("d2", "Drawing2"));
    dirty(doc.drawing);
    installGuard();

    // The bare close is refused while the guard is live...
    expect(closeDocument("d2"), "the veto did not hold").toBe(false);
    expect(documents().map((d) => d.drawing.id)).toContain("d2");

    // ...and CLOSE gets through it.
    const running = doc.session.run(closeCommand);
    await settle();
    doc.session.submitText("Yes");
    await running;
    await settle();

    expect(
      documents().map((d) => d.drawing.id),
      "CLOSE could not close what the ✕ refused — the veto IS a trap",
    ).not.toContain("d2");
  });

  it("closes an unmodified drawing without asking anything", async () => {
    served = serveDocuments(() => makeDoc("spare", "Spare"));
    addDocument(makeDoc("d1", "Drawing1"));
    const doc = addDocument(makeDoc("d2", "Drawing2"));
    installGuard();

    await doc.session.run(closeCommand);
    await settle();

    expect(documents().map((d) => d.drawing.id)).not.toContain("d2");
    expect(echoes.join(" | "), "it asked about a drawing with nothing to lose").not.toMatch(
      /Discard/,
    );
  });
});
