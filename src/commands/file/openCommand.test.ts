import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ⚠ **Only the PICKER is mocked**, and it answers `[PICKED_PATH]` unless a case
 * says otherwise — so every test written before multi-select existed still runs
 * against the real `amdrRead` — which since W2 reads a real `.amdr` from the
 * browser branch's file store (it read a localStorage slot). Mocking the whole
 * IPC module would have replaced the read this file exists to exercise.
 */
let picked: string[] | null = null;
/** DXF text the stubbed reader hands back, for the `.dxf` route below. */
let dxfText = "";
vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  return {
    ...actual,
    pickDrawings: vi.fn(async () => picked),
    // ⚠ Only the READ is stubbed; the DXF parser and the merge are the real ones.
    readTextFile: vi.fn(async () => dxfText),
  };
});

import { openCommand, openDrawingAt, preselectOpenPath } from "./fileCommands";
import { amdrWrite } from "../../ipc/commands";
import { resetWritten } from "../../ipc/browserFiles";
import {
  activeDocument,
  addDocument,
  documentLabel,
  documents,
  resetDocuments,
  serveBeforeClose,
  isShellDrawing,
  serveDocuments,
  shellDocument,
  type DraftDocument,
} from "../../state/documents";
import { guardUnsavedClose } from "./closeGuard";
import { Drawing, createDrawing } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import { historyFor } from "../../engine/commands/historyFor";
import { AddEntitiesCommand } from "../../engine/commands/entityCommands";
import { makeLine } from "../../engine/scene/entity";
import { serialize } from "../../io/amdr";
import { pt } from "../../engine/geometry/vec";
import type { CommandContext } from "../types";

/**
 * OPEN opens a TAB (`MULTIDOC_SESSION_PROMPT.md` (removed 2026-10-27; in git history)).
 *
 * ⚠⚠ **It used to `adoptFrom` the file into the drawing you were on**, which is
 * why it refused when there were unsaved changes: it was about to destroy them.
 * A new document destroys nothing, so **the refusal is gone** — and this file
 * says both halves out loud, because the second one is the property a drafter
 * would notice only by losing work.
 *
 * ⚠ **A `localStorage` stub rather than a jsdom environment** — the recent list
 * still lives there. The drawings themselves are `.amdr` files written through
 * the browser branch (`src/testing/vitestSetup.ts` installs Node's SQLite).
 */

class MemoryStorage {
  private map = new Map<string, string>();
  getItem = (k: string): string | null => this.map.get(k) ?? null;
  setItem = (k: string, v: string): void => void this.map.set(k, v);
  removeItem = (k: string): void => void this.map.delete(k);
  clear = (): void => this.map.clear();
  key = (i: number): string | null => [...this.map.keys()][i] ?? null;
  get length(): number {
    return this.map.size;
  }
}

/**
 * The path the mocked picker answers. ⚠ It was `dev-preview.amdr`, the retired
 * slot's name; nothing about it is special now.
 */
const PICKED_PATH = "picked.amdr";

function makeDoc(id: string): DraftDocument {
  const drawing = new Drawing(id, id.toUpperCase());
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  return { drawing, session };
}

function contextFor(doc: DraftDocument, echoes: string[]): CommandContext {
  return {
    drawing: doc.drawing,
    versions: doc.session.versions,
    history: historyFor(doc.drawing),
    echo: (t: string) => echoes.push(t),
  } as unknown as CommandContext;
}

/**
 * A drawing on "disk", with one line in it — a real `.amdr` in the browser
 * branch's file store since W2 (it was JSON in a localStorage slot).
 */
async function seedFile(): Promise<void> {
  const saved = new Drawing("saved", "SAVED");
  saved.add(makeLine(saved.nextId(), pt(0, 0), pt(42, 0), saved.activeLayer));
  (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage();
  await amdrWrite(PICKED_PATH, JSON.stringify(serialize(saved)));
}

/** Another drawing on "disk", under its own path and with `n` lines in it. */
async function seedAt(path: string, n: number): Promise<void> {
  const saved = new Drawing(path, path.toUpperCase());
  for (let i = 0; i < n; i++) {
    saved.add(makeLine(saved.nextId(), pt(0, i), pt(42, i), saved.activeLayer));
  }
  await amdrWrite(path, JSON.stringify(serialize(saved)));
}

/** A shell that mints a fresh document, as `App` does. */
function serveShell(): () => void {
  return serveDocuments(() => {
    const drawing = createDrawing();
    return {
      drawing,
      session: new CommandSession(drawing, {
        onRepaint: () => {},
        onPromptChange: () => {},
        onEcho: () => {},
      }),
    };
  });
}

beforeEach(async () => {
  resetDocuments();
  resetWritten();
  await seedFile();
  picked = [PICKED_PATH];
});

describe("OPEN opens a document rather than replacing one", () => {
  it("⚠⚠ leaves the drawing it was typed on alone, unsaved work and all", async () => {
    const first = addDocument(makeDoc("first"));
    historyFor(first.drawing).execute(
      new AddEntitiesCommand(first.drawing, [makeLine("L", pt(0, 0), pt(10, 0), "0")]),
    );
    expect(first.drawing.modified, "the fixture is not dirty, so this proves nothing").toBe(true);

    const off = serveDocuments(() => {
      const drawing = createDrawing();
      return {
        drawing,
        session: new CommandSession(drawing, {
          onRepaint: () => {},
          onPromptChange: () => {},
          onEcho: () => {},
        }),
      };
    });
    const echoes: string[] = [];
    await openCommand.run(contextFor(first, echoes));
    off();

    expect(documents(), "a second document was not opened").toHaveLength(2);
    // ⚠ The file's geometry landed in the NEW document…
    const opened = activeDocument()!;
    expect(opened).not.toBe(first);
    expect([...opened.drawing.all()].some((e) => e.type === "line")).toBe(true);
    // …and the first still holds its own line, which the old OPEN would have eaten.
    expect([...first.drawing.all()], "OPEN emptied the drawing it was typed on").toHaveLength(1);
    // ⚠ A drawing straight off the disk is not MODIFIED. Its tab would carry a
    // dirty dot, and closing it would refuse over work nobody did.
    expect(opened.drawing.modified, "a freshly opened drawing reads as unsaved").toBe(false);
  });

  /**
   * §13's multi-select, at the end a drafter meets it: **three ticked files are
   * three tabs** (added 2026-08-13).
   *
   * ⚠⚠ **The counts DIFFER on purpose — 1, 2 and 3 lines.** A test where every
   * file held the same geometry would pass just as happily if OPEN read the
   * first path three times, which is the plausible wrong answer here: the loop
   * is over paths and the read is inside it, and nothing about "three documents
   * exist" says the right file went into each. **Ask what the wrong answer would
   * look like, then write the assertion that sees it.**
   */
  it("⚠⚠ opens a TAB PER FILE, each holding its own drawing", async () => {
    await seedAt("one.amdr", 1);
    await seedAt("two.amdr", 2);
    await seedAt("three.amdr", 3);
    picked = ["one.amdr", "two.amdr", "three.amdr"];
    const first = addDocument(makeDoc("first"));

    const off = serveShell();
    const echoes: string[] = [];
    await openCommand.run(contextFor(first, echoes));
    off();

    // The one that was already open, plus one per ticked file.
    expect(documents(), "a tab per file is the whole feature").toHaveLength(4);
    const opened = documents().filter((d) => d !== first);
    expect(
      opened.map((d) => [...d.drawing.all()].length),
      "the same drawing arrived in more than one tab — the read is not following the loop",
    ).toEqual([1, 2, 3]);
    expect(
      opened.map((d) => d.drawing.filePath),
      "a document is not pointing at the file it was opened from",
    ).toEqual(["one.amdr", "two.amdr", "three.amdr"]);
  });

  it("⚠ counts a BATCH on the command line, and says nothing extra for one file", async () => {
    await seedAt("one.amdr", 1);
    await seedAt("two.amdr", 2);
    picked = ["one.amdr", "two.amdr"];
    const first = addDocument(makeDoc("first"));
    const off = serveShell();
    const many: string[] = [];
    await openCommand.run(contextFor(first, many));
    off();
    // ⚠ Was `"2 of 2 drawing(s) opened."` — this assertion was PINNING the
    // parenthesised-s dodge, and failed when the count became a tPlural pair.
    expect(many.join(" ")).toContain("2 of 2 drawings opened.");

    // ⚠ The control. One file reports itself already, and a second line after it
    // is how a command line trains a drafter to stop reading.
    resetDocuments();
    picked = [PICKED_PATH];
    const alone = addDocument(makeDoc("alone"));
    const off2 = serveShell();
    const one: string[] = [];
    await openCommand.run(contextFor(alone, one));
    off2();
    expect(one.join(" "), "a single Open grew a batch summary").not.toContain("drawings opened.");
  });

  /**
   * ⚠⚠ **One bad file must not cost the good ones.** A selection of three where
   * the middle one has been deleted since the listing was read is the ordinary
   * way this fails, and abandoning the batch there would be the worst answer:
   * the drafter would not know which of the three arrived.
   */
  it("⚠⚠ opens the readable files and NAMES the shortfall", async () => {
    await seedAt("one.amdr", 1);
    await seedAt("three.amdr", 3);
    picked = ["one.amdr", "missing.amdr", "three.amdr"];
    const first = addDocument(makeDoc("first"));
    const off = serveShell();
    const echoes: string[] = [];
    await openCommand.run(contextFor(first, echoes));
    off();

    /**
     * ⚠⚠ **This asserted `[1, 0, 3]` until 2026-09-02** — the `0` being the
     * EMPTY DOCUMENT a failed read left behind, written down here as though it
     * were the intended outcome. It was the defect: opening one file produced
     * a blank tab called `Drawing2` beside the refusal that explained why there
     * was nothing in it.
     *
     * ⚠ **A test can pin a defect as a feature**, and this one did for weeks.
     * What it was really guarding — that a bad file does not stop the good ones
     * — is unchanged and still asserted; the extra `0` was never part of that
     * claim, it was just what the code happened to do.
     */
    expect(
      documents().filter((d) => d !== first).map((d) => [...d.drawing.all()].length),
      "a failed read stopped the ones after it, or left its empty tab behind",
    ).toEqual([1, 3]);
    expect(echoes.join(" ")).toContain("No such drawing: missing.amdr");
    expect(echoes.join(" "), "the count claimed every file arrived").toContain("2 of 3");
  });

  it("⚠ says so rather than half-opening when there is no shell", async () => {
    const first = addDocument(makeDoc("first"));
    const echoes: string[] = [];
    await openCommand.run(contextFor(first, echoes));
    expect(documents()).toHaveLength(1);
    expect(echoes.join(" ")).toContain("application window");
  });
});

/**
 * §7's start screen answers "which file?" by being clicked, so `OPEN` must not
 * ask again (decided 2026-09-02).
 *
 * ⚠⚠ **The chooser is mocked to answer NOTHING in these cases**, which is what
 * makes them real: a preselection that was ignored would fall through to
 * `pickDrawings`, get `null`, and open nothing — so "a drawing opened" can only
 * mean the preselected path was used.
 */
describe("a preselected path", () => {
  it("⚠⚠ opens without raising the chooser at all", async () => {
    await seedFile();
    await seedAt("plans.amdr", 3);
    const off = serveShell();
    const a = addDocument(makeDoc("d1"));
    const echoes: string[] = [];

    picked = null;
    preselectOpenPath("plans.amdr");
    await openCommand.run(contextFor(a, echoes));
    off();

    expect(documents(), "the chooser was raised instead of the preselection used").toHaveLength(2);
    expect(activeDocument()!.drawing.name.toUpperCase()).toContain("PLANS");
  });

  it("⚠⚠ is CONSUMED, so it cannot fire on an unrelated later OPEN", async () => {
    // The rule every preselection in this app follows. A path left armed would
    // reopen the start screen's file the next time somebody typed OPEN — with
    // nothing on screen to explain where it came from.
    await seedFile();
    await seedAt("plans.amdr", 3);
    const off = serveShell();
    const a = addDocument(makeDoc("d1"));
    const echoes: string[] = [];

    picked = null;
    preselectOpenPath("plans.amdr");
    await openCommand.run(contextFor(a, echoes));
    const after = documents().length;

    await openCommand.run(contextFor(a, echoes));
    off();

    expect(documents(), "the preselection fired a second time").toHaveLength(after);
  });
});

/**
 * §11.9 made this possible and a report made it necessary: opening
 * dev-preview.amdr the first time called it Drawing2, and the second time
 * named it correctly.
 */
describe("an open that FAILS", () => {
  it("⚠⚠ leaves no blank tab behind under a number nobody asked for", async () => {
    // The document is minted BEFORE the file is read — `openDrawingAt` adopts
    // into a drawing that must already exist — so a read that failed used to
    // leave a blank `DrawingN` in the strip, contradicting the refusal printed
    // beside it.
    await seedFile();
    const off = serveShell();
    const a = addDocument(makeDoc("d1"));
    const echoes: string[] = [];

    picked = ["nothing-was-ever-saved-here.amdr"];
    await openCommand.run(contextFor(a, echoes));
    off();

    expect(documents().map((d) => d.drawing.id), "the failed open left a tab").toEqual(["d1"]);
    // ⚠ And it still SAID so. A silent cleanup would be the other half of the
    // same defect: nothing on screen, and nothing explaining why.
    expect(echoes.join(" | ")).toMatch(/no such drawing/i);
  });

  it("⚠⚠ closes it even when the unsaved-work guard would refuse", async () => {
    /**
     * The `allowDiscard` half, and it took a SURVIVING MUTANT to notice no test
     * reached it: deleting that line left every case green.
     *
     * ⚠ The path it guards is real but awkward to reach — `adoptFrom` throwing
     * PART WAY through a file that parsed, which leaves the drawing modified
     * and the outer catch returning false. Rather than manufacture a file that
     * corrupts `adoptFrom`, this puts the drawing in the state that path ends
     * in: modified when the open fails. The interaction under test is the same
     * one — a close that the unsaved guard would veto.
     */
    await seedFile();
    const off = serveDocuments(() => {
      const drawing = createDrawing();
      // Modified before the open even starts, standing in for a drawing that
      // `adoptFrom` half-filled before it threw.
      drawing.add(makeLine(drawing.nextId(), pt(0, 0), pt(1, 1), drawing.activeLayer));
      return {
        drawing,
        session: new CommandSession(drawing, {
          onRepaint: () => {},
          onPromptChange: () => {},
          onEcho: () => {},
        }),
      };
    });
    const unhook = serveBeforeClose((id) => {
      const doc = documents().find((d) => d.drawing.id === id);
      if (!doc) return true;
      return guardUnsavedClose(doc.drawing, () => {});
    });
    const a = addDocument(makeDoc("d1"));
    const echoes: string[] = [];

    picked = ["nothing-was-ever-saved-here.amdr"];
    await openCommand.run(contextFor(a, echoes));
    unhook();
    off();

    expect(
      documents().map((d) => d.drawing.id),
      "the guard vetoed the cleanup, so the failed open kept its tab",
    ).toEqual(["d1"]);
  });

  it("⚠ and a bad file among good ones costs only itself", async () => {
    await seedFile();
    await seedAt("plans.amdr", 3);
    const off = serveShell();
    const a = addDocument(makeDoc("d1"));
    const echoes: string[] = [];

    picked = ["plans.amdr", "nothing-was-ever-saved-here.amdr", PICKED_PATH];
    await openCommand.run(contextFor(a, echoes));
    off();

    // Two opened, one refused, and the strip holds exactly the two.
    expect(documents()).toHaveLength(3);
  });
});

/**
 * What a TAB is named after an open (reported 2026-09-02: opening
 * dev-preview.amdr the first time called it Drawing2).
 *
 * ⚠⚠ **The tab's title is set when its panel is ADDED, and at that moment the
 * drawing has no path yet.** `OPEN` mints the document, the shell's reconciler
 * gives it a panel titled `DrawingN`, and only then is the file read. Everything
 * that makes the name right afterwards is downstream of the two facts below, and
 * neither was pinned by anything.
 */
describe("an opened drawing knows its own name", () => {
  it("⚠⚠ the LABEL comes from the path, not from the name in the file", async () => {
    // A drawing saved under one name and opened from another path must read as
    // the PATH — which is what a drafter reasons about, and what every other
    // editor shows. The name inside the file is whatever it was called when it
    // was created, and for this fixture that is deliberately not the filename.
    await seedAt("plans.amdr", 2);
    const off = serveShell();
    const a = addDocument(makeDoc("d1"));
    picked = ["plans.amdr"];
    await openCommand.run(contextFor(a, []));
    off();

    const opened = documents().find((d) => d.drawing.id !== "d1")!;
    expect(opened.drawing.filePath).toBe("plans.amdr");
    expect(documentLabel(opened.drawing)).toBe("plans");
    // ⚠ And explicitly NOT the `DrawingN` the document was minted as — the exact
    // string the report saw on the tab.
    expect(documentLabel(opened.drawing)).not.toMatch(/^Drawing\d/);
  });

  it("⚠⚠ setting the path NOTIFIES, which is what re-titles the tab", () => {
    /**
     * The shell subscribes to the drawing and re-titles on every notification.
     * `set filePath` calling `repaint()` is therefore load-bearing for every
     * opened tab's name — and it looks like an implementation detail, so nothing
     * said so until a tab was seen reading `Drawing2` for a file that had
     * opened.
     *
     * ⚠ The shell now ALSO re-titles on `drawing:opened`, so this is no longer
     * the only thing holding the name up. It is still asserted, because removing
     * it would silently take the belt off and leave only the braces.
     */
    const d = new Drawing("x", "Drawing7");
    let notified = 0;
    const off = d.subscribe(() => notified++);
    d.filePath = "/somewhere/plans.amdr";
    off();

    expect(notified, "nothing was told the drawing has a path now").toBeGreaterThan(0);
    expect(documentLabel(d)).toBe("plans");
  });
});

describe("⛔⛔ OPEN on a .dxf — REFUSED, and pointed at IMPORT", () => {
  /**
   * ⛔⛔ **THIS BLOCK HAS BEEN WRITTEN FOUR TIMES AND EVERY VERSION WAS RIGHT ON
   * ITS DAY.** Before any door: `amdrRead` on a DXF gave SQLite's `file is not a
   * database`. Then a door, and it opened. Then a morning ruling made it a
   * refusal. Then **I argued the ruling away** and it opened again. This is the
   * ruling standing.
   *
   * ⚠⚠ **THE PRINCIPLE behind the ruling is what makes it stable this time:**
   * `.amdr` should always work in Draft with no issues; OPEN means it is going
   * to work, IMPORT and EXPORT that it might. **OPEN is a promise
   * about FIDELITY, not a list of extensions** — and `.amdr` is the only format
   * that can make it. `amdrRoundTrip.test.ts` compares what was OPENED to the
   * first save; every other reader in `src/io/` carries §13.2's loss channels,
   * and a DWG loses eleven record types on a real drawing.
   *
   * ⚠⚠ **My objection to the ruling was real and was never a reason to move the
   * line.** Opening a DWG became three steps — NEW, its dialog, IMPORT — and
   * **that was §11.9's gate, not the ruling**: IMPORT was refused at the start
   * screen for want of a drawing to merge into. It makes its own now, so a
   * foreign file is one command. *The cost was in a different file the whole
   * time.*
   */
  const MINIMAL_DXF = [
    "0", "SECTION", "2", "ENTITIES",
    "0", "LINE", "8", "0", "10", "0.0", "20", "0.0", "11", "10.0", "21", "10.0",
    "0", "ENDSEC", "0", "EOF",
  ].join("\n");

  /** Run OPEN over `path` as a DXF; hand back what it said and what survived. */
  async function openDxf(path: string): Promise<{ said: string; opened: readonly DraftDocument[] }> {
    dxfText = MINIMAL_DXF;
    picked = [path];
    const first = addDocument(makeDoc("first"));
    const before = new Set(documents());
    const echoes: string[] = [];
    const off = serveShell();
    await openCommand.run(contextFor(first, echoes));
    off();
    return { said: echoes.join(" "), opened: documents().filter((d) => !before.has(d)) };
  }

  it("⛔⛔ it is refused, and the refusal NAMES the format and the command", async () => {
    const { said } = await openDxf("/tmp/plans/basement.dxf");
    expect(said, "the refusal does not say which file").toContain("basement.dxf");
    expect(said, "the refusal does not name the format").toContain("DXF");
    // ⛔⛔ The whole point of the sentence: an action the drafter can take.
    expect(said, "the refusal names no command — this is the old defect").toContain("IMPORT");
  });

  it("⛔⛔ and it does NOT say SQLite's words — the defect this family is named for", async () => {
    const { said } = await openDxf("/tmp/plans/basement.dxf");
    expect(said.toLowerCase()).not.toContain("not a database");
  });

  /**
   * ⛔⛔ **NO EMPTY TAB IS LEFT BEHIND.** `openCommand` mints the document BEFORE
   * it reads the file, so a refusal that forgot to close it leaves a blank
   * `Drawing2` claiming something opened — the shape reported on
   * 2026-09-02 for a FAILED open, reachable a second way through a refusal.
   */
  it("⛔⛔ the blank document minted for it is closed again", async () => {
    const { opened } = await openDxf("/tmp/plans/basement.dxf");
    expect(
      opened.map((d) => d.drawing.name),
      "a blank tab was left behind for a file that never opened",
    ).toEqual([]);
  });

  it("⚠ whatever case the filesystem hands back", async () => {
    const { said } = await openDxf("/tmp/plans/basement.DXF");
    expect(said).toContain("IMPORT");
    expect(said.toLowerCase()).not.toContain("not a database");
  });

  it("⚠ an .amdr still goes the ORIGINAL way — the control", async () => {
    // Without this, routing everything through the DXF path would pass above.
    const first = addDocument(makeDoc("first"));
    const off = serveShell();
    picked = [PICKED_PATH];
    await openCommand.run(contextFor(first, []));
    off();
    expect(
      activeDocument()!.drawing.filePath,
      "the amdr path stopped claiming its file",
    ).toBe(PICKED_PATH);
  });
});

/**
 * ⛔⛔ **ONE PATH, ONE TAB.** Opening one `.amdr` twice produced two independent
 * tabs on it with no refusal and no notice, and **the second tab to SAVE
 * silently destroyed the first one's saved work.** Driven and measured
 * 2026-09-10 against the SQLite container rather than the app's own view: a
 * 22-entity drawing, one line drawn and saved from each of two tabs, and the
 * file came back holding **23 entities, not 24** — the earlier tab's line was
 * simply gone. The ruling was to adopt the existing tab, which makes the
 * collision unrepresentable rather than warning about it.
 *
 * ⚠⚠ **This is the WIRING, and it is the half that matters.** `pathIdentity.ts`
 * has its own tests and they pass with the guard deleted from `openDrawingAt` —
 * testing the ingredients is not testing the wiring. These run the real command
 * against the real reader and ask what the window contains afterwards.
 */
describe("⛔⛔ one path, one tab — a second OPEN adopts rather than duplicating", () => {
  it("⛔ switches to the tab already holding the file instead of opening a second", async () => {
    const first = addDocument(makeDoc("first"));
    const off = serveShell();
    const echoes: string[] = [];

    await openCommand.run(contextFor(first, echoes));
    const opened = activeDocument()!;
    expect(opened.drawing.filePath, "the fixture never opened, so this proves nothing").toBe(
      PICKED_PATH,
    );
    const after = documents().length;

    await openCommand.run(contextFor(first, echoes));
    off();

    expect(documents(), "a second tab was opened on one file").toHaveLength(after);
    expect(activeDocument(), "did not switch to the tab already holding the path").toBe(opened);
    expect(
      documents().filter((d) => d.drawing.filePath === PICKED_PATH),
      "two documents claim one path, so whichever saves last wins",
    ).toHaveLength(1);
  });

  /**
   * ⚠ **It SAYS so.** A tab switch with no sentence reads as "I clicked Open and
   * nothing happened" — the same defect shape as a guard answering a click from
   * a console the drafter is not looking at.
   */
  it("⚠ tells the drafter the file was already open", async () => {
    const first = addDocument(makeDoc("first"));
    const off = serveShell();
    const echoes: string[] = [];
    await openCommand.run(contextFor(first, echoes));
    const before = echoes.length;
    await openCommand.run(contextFor(first, echoes));
    off();
    expect(echoes.length, "the second OPEN said nothing at all").toBeGreaterThan(before);
    expect(echoes[echoes.length - 1]).toContain("already open");
  });

  /**
   * ⛔⛔ **THE GATE MUTATED THE OTHER WAY.** A guard that adopted unconditionally
   * would pass every test above — a permanently shut gate satisfies each "it
   * refuses" assertion. **Two different files must still be two tabs**, or the
   * fix has quietly broken opening a second drawing at all.
   */
  it("⛔ still opens a second tab for a DIFFERENT file", async () => {
    const first = addDocument(makeDoc("first"));
    await seedAt("other.amdr", 3);
    const off = serveShell();
    const echoes: string[] = [];

    await openCommand.run(contextFor(first, echoes));
    const one = documents().length;
    picked = ["other.amdr"];
    await openCommand.run(contextFor(first, echoes));
    off();

    expect(documents(), "a different drawing failed to get its own tab").toHaveLength(one + 1);
    expect(activeDocument()!.drawing.filePath).toBe("other.amdr");
  });

  /**
   * ⚠ Case-differing names are two files on Linux and must stay two tabs — the
   * reason `pathIdentity` refuses `toLowerCase()`.
   */
  it("⚠ keeps two paths differing only in case in two tabs", async () => {
    const first = addDocument(makeDoc("first"));
    await seedAt("Picked.amdr", 2);
    const off = serveShell();
    const echoes: string[] = [];

    await openCommand.run(contextFor(first, echoes));
    const one = documents().length;
    picked = ["Picked.amdr"];
    await openCommand.run(contextFor(first, echoes));
    off();

    expect(documents(), "two differently-cased files were folded into one tab").toHaveLength(
      one + 1,
    );
  });
});

/**
 * ⛔⛔ **THE EXEMPTION, PINNED — and a surviving mutant is why this exists.**
 * Flipping `if (!opts?.atVersion)` to `if (true)` — which makes `VOPEN` adopt
 * too and so deletes the feature — left all 43 tests passing. The gate was
 * guarded in one direction only, and *a permanently shut gate satisfies every
 * "it refuses" assertion*.
 *
 * ⚠ The ruling, relayed 2026-09-10: **`VOPEN` must NOT adopt.** Showing one
 * drawing at two different versions side by side is the command's entire
 * purpose, so two documents on one path is CORRECT here and the assertion below
 * says so deliberately.
 *
 * ⛔⛔ **AND THE SECOND RULING, WHICH THIS TEST USED TO PIN THE WRONG WAY ROUND.**
 * It previously asserted that the at-a-version tab OWNED the path, with a note
 * that this was today's behaviour and not the desired end state. It was ruled on
 * 2026-09-10 that it must not: `VOPEN` restores the drawing to an older mark, so
 * a tab owning the save target let a plain `SAVE` silently revert the file.
 *
 * ⚠⚠ **The two rulings share the `atVersion` flag and must stay apart.**
 * Adoption is unchanged — two tabs on one path is the point — and only ownership
 * moved. So the tab count is what proves adoption did not happen, and
 * `filePath` is what proves ownership did not transfer. **Asserting one through
 * the other is what made the old version of this test wrong.**
 */
describe("⛔ VOPEN opts out of adoption, so one file can be open at two versions", () => {
  it("⛔ atVersion leaves the second document alone instead of adopting it away", async () => {
    const first = addDocument(makeDoc("first"));
    const off = serveShell();
    const echoes: string[] = [];

    await openCommand.run(contextFor(first, echoes));
    const opened = activeDocument()!;
    expect(opened.drawing.filePath, "the fixture never opened").toBe(PICKED_PATH);
    const before = documents().length;

    // ⚠ A second document on the SAME path, as VOPEN mints before restoring.
    const atVersion = addDocument(makeDoc("at-version"));
    const ok = await openDrawingAt(
      {
        drawing: atVersion.drawing,
        versions: atVersion.session.versions,
        history: historyFor(atVersion.drawing),
        echo: (line: string) => echoes.push(line),
      },
      PICKED_PATH,
      { atVersion: true },
    );
    off();

    expect(ok, "the at-a-version open failed outright").toBe(true);
    expect(documents(), "the at-a-version tab was adopted away and VOPEN is broken").toHaveLength(
      before + 1,
    );
    // ⛔ ADOPTION did not happen: two tabs exist, which is VOPEN's whole point.
    expect(
      documents().filter((d) => d.drawing === atVersion.drawing || d.drawing === opened.drawing),
      "VOPEN must be able to hold one file at two versions in two tabs",
    ).toHaveLength(2);
    // ⛔ OWNERSHIP did not transfer: the stale tab has no save target, so SAVE
    // degrades to SAVEAS and asks, rather than reverting the file to an old state.
    expect(
      atVersion.drawing.filePath,
      "the at-a-version tab owns the save target — a plain SAVE will revert the file",
    ).toBe(null);
    // ⚠ …and the tab that opened it normally still owns it, which is the
    // direction a predicate that never grants ownership would break.
    expect(opened.drawing.filePath, "an ordinary open stopped owning its file").toBe(PICKED_PATH);
  });
});


/**
 * ⛔⛔ **OPEN FROM THE START SCREEN — the case 24 other run-sites in this file
 * do not cover.** Every one of them hands the command a real drawing; none asks
 * what happens with nothing open, which is where a first-launch drafter is.
 *
 * ⚠⚠ **That gap is not hypothetical.** `file.template` sits on the same
 * allowlist — headed *"The commands that MAKE a drawing, plus leaving"* — and
 * it did **not** make one: from the start screen it reported *"Started from
 * …"* and left the drafter on *"No drawing is open"*, because `ctx.drawing` is
 * the SHELL there. **A membership test asserting the entry passes either way**,
 * so the entry is checked here by running the command and asking the document
 * store.
 */
describe("⛔⛔ OPEN with nothing open makes its own document", () => {
  it("⛔ a document appears, and it is not the shell", async () => {
    const off = serveShell();
    const shell = shellDocument()!;
    // ⚠ Prove the fixture before trusting the result: if this stops being a
    // shell the test keeps passing while no longer testing the start screen.
    expect(isShellDrawing(shell.drawing), "the fixture is not a shell document").toBe(true);
    const echoes: string[] = [];
    picked = [PICKED_PATH];

    await openCommand.run({
      drawing: shell.drawing,
      versions: shell.session.versions,
      history: historyFor(shell.drawing),
      echo: (t: string) => echoes.push(t),
    } as unknown as CommandContext);
    off();

    expect(documents(), "OPEN from the start screen made no document").toHaveLength(1);
    expect(
      documents()[0]!.drawing,
      "the file was read into the SHELL, which a drafter cannot draw in",
    ).not.toBe(shell.drawing);
  });

  it("⛔ the start screen's own drawing is left empty", async () => {
    const off = serveShell();
    const shell = shellDocument()!;
    picked = [PICKED_PATH];

    await openCommand.run({
      drawing: shell.drawing,
      versions: shell.session.versions,
      history: historyFor(shell.drawing),
      echo: () => {},
    } as unknown as CommandContext);
    off();

    expect(
      [...shell.drawing.all()],
      "geometry landed in the shell document nobody can save or list",
    ).toHaveLength(0);
    expect(
      [...documents()[0]!.drawing.all()].some((e) => e.type === "line"),
      "a document appeared but the file did not arrive in it",
    ).toBe(true);
  });
});
