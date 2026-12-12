import { beforeEach, describe, expect, it } from "vitest";
import {
  activeDocument,
  documentLabel,
  fileLabel,
  activeDocumentId,
  addDocument,
  closeDocument,
  documents,
  cycleDocument,
  resetDocuments,
  serveDocuments,
  serveBeforeClose,
  setActiveDocument,
  subscribeDocuments,
} from "./documents";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { historyFor, hasHistory } from "../engine/commands/historyFor";
import { AddEntitiesCommand } from "../engine/commands/entityCommands";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";

/**
 * The open drawings, and which one the drafter is on
 * (`MULTIDOC_SESSION_PROMPT.md` (removed 2026-10-27; in git history)).
 *
 * ⚠ **A document is a drawing AND its session**, because the session owns §18's
 * log and is built around one drawing — so the pair is the unit, and a shell
 * holding drawings with one shared session would write every document's history
 * into the first one's log.
 */

function doc(id: string) {
  const drawing = new Drawing(id, id.toUpperCase());
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  return { drawing, session };
}

beforeEach(() => resetDocuments());

describe("the open set", () => {
  it("⚠ opening makes it active, because that is what opening means", () => {
    // A file that opened invisibly behind the current one would read as nothing
    // having happened.
    const a = addDocument(doc("a"));
    expect(activeDocument()).toBe(a);
    const b = addDocument(doc("b"));
    expect(activeDocument()).toBe(b);
    expect(documents()).toHaveLength(2);
  });

  it("switches tabs, and ignores an id that is not open", () => {
    addDocument(doc("a"));
    const b = addDocument(doc("b"));
    setActiveDocument("a");
    expect(activeDocumentId()).toBe("a");
    // ⚠ Ignored rather than clearing the active one: a stale id from a closed
    // tab must not leave the shell with nothing to draw.
    setActiveDocument("nope");
    expect(activeDocumentId()).toBe("a");
    expect(documents()[1]).toBe(b);
  });

  it("⚠ tells its subscribers when the set or the active one changes", () => {
    let n = 0;
    const off = subscribeDocuments(() => n++);
    addDocument(doc("a"));
    addDocument(doc("b"));
    setActiveDocument("a");
    expect(n).toBe(3);
    // Switching to the one already active is not a change.
    setActiveDocument("a");
    expect(n).toBe(3);
    off();
    addDocument(doc("c"));
    expect(n, "a listener kept firing after it unsubscribed").toBe(3);
  });
});

describe("closing", () => {
  it("⚠⚠ hands focus to the NEIGHBOUR, not back to the first tab", () => {
    // Closing the third of five should leave a drafter where they were looking.
    for (const id of ["a", "b", "c", "d", "e"]) addDocument(doc(id));
    setActiveDocument("c");
    closeDocument("c");
    expect(activeDocumentId()).toBe("d");
  });

  it("falls back to the previous one when the last tab closes", () => {
    addDocument(doc("a"));
    addDocument(doc("b"));
    closeDocument("b");
    expect(activeDocumentId()).toBe("a");
  });

  it("leaves the active one alone when some other tab closes", () => {
    addDocument(doc("a"));
    addDocument(doc("b"));
    setActiveDocument("a");
    closeDocument("b");
    expect(activeDocumentId()).toBe("a");
    expect(documents()).toHaveLength(1);
  });

  it("⚠⚠ RELEASES the undo stack, so closing a drawing releases its work", () => {
    // A stack holds every delta, and every delta holds entities. Dropping the
    // document while its stack lived on would keep the whole drawing reachable.
    const a = doc("a");
    addDocument(a);
    historyFor(a.drawing).execute(
      new AddEntitiesCommand(a.drawing, [makeLine("L", pt(0, 0), pt(1, 0), "0")]),
    );
    expect(hasHistory(a.drawing)).toBe(true);
    closeDocument("a");
    expect(hasHistory(a.drawing), "the closed drawing's stack was kept").toBe(false);
  });

  it("reports an id it does not hold rather than pretending", () => {
    expect(closeDocument("ghost")).toBe(false);
  });

  it("⚠ empties cleanly, and says so", () => {
    addDocument(doc("a"));
    closeDocument("a");
    expect(documents()).toHaveLength(0);
    // Null rather than a dangling id — the shell has nothing to draw and needs
    // to be able to tell.
    expect(activeDocument()).toBeNull();
    expect(activeDocumentId()).toBeNull();
  });
});

/**
 * §7's empty state — closing the last drawing leaves the window with none
 * (decided 2026-09-02).
 *
 * ⚠⚠ **This describe block asserted the OPPOSITE until 2026-09-02**, and the
 * reason it did is the thing to keep: closing the last tab took the whole window
 * down, because every panel calls `useActiveDocument()`, which is non-null by
 * contract, and the store going to null unmounted the tree on the render that
 * followed. The store was made to refill instead — **a fix for a SHELL problem,
 * applied in the store.**
 *
 * ⚠ So removing the refill needed the shell fixed first, and it was: `App`
 * splits into an outer half that survives an empty window and a `Workspace` that
 * holds every `useActiveDocument()` and is not mounted when nothing is open. The
 * contract still holds everywhere it is relied on.
 */
describe("closing the last drawing leaves the window empty", () => {
  it("⚠⚠ the store does not conjure a replacement", () => {
    let built = 0;
    // ⚠ The factory stays SERVED, which is the whole point of the case: a store
    // that refilled would have everything it needed to, and the assertion is
    // that it does not.
    const off = serveDocuments(() => doc(`fresh${++built}`));
    const only = addDocument(doc("only"));

    closeDocument(only.drawing.id);
    off();

    expect(documents(), "a drawing was conjured to fill the window").toHaveLength(0);
    expect(activeDocument()).toBeNull();
    expect(built, "the factory was called for a document nobody asked for").toBe(0);
  });

  it("⚠⚠ and a listener is TOLD, on the render where nothing is open", () => {
    // The other half, and the one a shell depends on: the empty state has to be
    // published, or the start screen never learns to replace the workspace.
    const off = serveDocuments(() => doc("fresh"));
    const only = addDocument(doc("only"));
    const seen: number[] = [];
    const offSub = subscribeDocuments(() => seen.push(documents().length));

    closeDocument(only.drawing.id);
    offSub();
    off();

    expect(seen.length, "the close told nobody").toBeGreaterThan(0);
    expect(seen, "the empty window was never published").toContain(0);
  });

  it("⚠ the neighbour still takes focus when one is left", () => {
    // The guard against 'fixing' it by always building: closing the first of
    // two must hand over to the second, not to a new Drawing.
    let built = 0;
    const off = serveDocuments(() => doc(`fresh${++built}`));
    const a = addDocument(doc("a"));
    addDocument(doc("b"));
    setActiveDocument("a");

    closeDocument(a.drawing.id);
    off();

    expect(documents()).toHaveLength(1);
    expect(activeDocumentId()).toBe("b");
    expect(built, "a replacement was built while a document was still open").toBe(0);
  });

  it("⚠ with no shell there is nothing to build, and the store says so", () => {
    // Headless: a test or a script has nothing that can make a session.
    const only = addDocument(doc("only"));
    closeDocument(only.drawing.id);
    expect(documents()).toHaveLength(0);
    expect(activeDocumentId()).toBeNull();
  });
});

/**
 * Ctrl+Tab. ⚠ **In tab ORDER and WRAPPING** — a cycle that stopped at the end
 * would leave the keystroke doing nothing exactly when a drafter leans on it.
 */
describe("cycling documents", () => {
  const ids = () => documents().map((d) => d.drawing.id);

  beforeEach(() => {
    addDocument(doc("a"));
    addDocument(doc("b"));
    addDocument(doc("c"));
    setActiveDocument("a");
  });

  it("⚠ steps to the right, and wraps at the end", () => {
    expect(ids()).toEqual(["a", "b", "c"]);
    cycleDocument(1);
    expect(activeDocumentId()).toBe("b");
    cycleDocument(1);
    expect(activeDocumentId()).toBe("c");
    cycleDocument(1);
    expect(activeDocumentId(), "the cycle did not wrap").toBe("a");
  });

  it("⚠ Shift steps left, and wraps the other way", () => {
    cycleDocument(-1);
    expect(activeDocumentId(), "backwards from the first did not wrap to the last").toBe("c");
    cycleDocument(-1);
    expect(activeDocumentId()).toBe("b");
  });

  it("⚠ a full cycle returns to where it started, whatever the length", () => {
    for (let i = 0; i < documents().length; i++) cycleDocument(1);
    expect(activeDocumentId()).toBe("a");
  });

  it("⚠ one document is not a cycle, and must not notify", () => {
    // A repaint per keystroke on the single-document case every drafter is in.
    resetDocuments();
    addDocument(doc("solo"));
    let notices = 0;
    const off = subscribeDocuments(() => notices++);
    cycleDocument(1);
    off();
    expect(activeDocumentId()).toBe("solo");
    expect(notices, "cycling one document told the shell something changed").toBe(0);
  });
});

/**
 * The before-close veto — `spec.md` §7.4a's third constraint.
 *
 * ⚠⚠ **Written because a mutation SURVIVED.** Removing the veto — leaving the
 * hook called but ignoring its answer — broke nothing, and the hook's whole
 * purpose is that a block edit which cannot be saved keeps its tab. Without
 * this, `BCLOSE` saves and the ✕ discards: the same gesture to a drafter, and
 * opposite outcomes.
 */
describe("a document can refuse to close", () => {
  it("⚠⚠ stays open when the hook says no, and nothing is disposed", () => {
    const a = addDocument(doc("a"));
    const b = addDocument(doc("b"));
    const off = serveBeforeClose(() => false);

    expect(closeDocument(b.drawing.id), "the close was reported as done").toBe(false);
    expect(documents().map((d) => d.drawing.id)).toEqual([a.drawing.id, b.drawing.id]);
    off();
  });

  it("⚠ closes when the hook says yes — the veto is not a blanket", () => {
    // POSITIVE CONTROL. A hook wired to refuse everything would pass the test
    // above and make every tab unclosable.
    const a = addDocument(doc("a"));
    const b = addDocument(doc("b"));
    const off = serveBeforeClose(() => true);

    expect(closeDocument(b.drawing.id)).toBe(true);
    expect(documents().map((d) => d.drawing.id)).toEqual([a.drawing.id]);
    off();
  });

  it("⚠ is asked BEFORE the document leaves, so it can still read its geometry", () => {
    // A block edit's write-back reads the closing drawing. Asked after the
    // splice it would be handed a document the store no longer has.
    const a = addDocument(doc("a"));
    addDocument(doc("b"));
    let sawItOpen = false;
    const off = serveBeforeClose((id) => {
      sawItOpen = documents().some((d) => d.drawing.id === id);
      return true;
    });

    closeDocument(a.drawing.id);

    expect(sawItOpen, "the hook was asked after the document had gone").toBe(true);
    off();
  });

  it("uninstalls cleanly, so one test's veto cannot close another's tabs", () => {
    const a = addDocument(doc("a"));
    addDocument(doc("b"));
    serveBeforeClose(() => false)();
    expect(closeDocument(a.drawing.id)).toBe(true);
  });
});


/**
 * ⛔⛔ **"NO SAVE TARGET" AND "NO IDENTITY" ARE DIFFERENT THINGS**, and they
 * became different on 2026-09-10 when a document opened at a historical version
 * was made not to own its path — owning it let a plain `SAVE` silently revert
 * the file. `documentLabel` fell straight from `filePath` to the drawing's
 * internal name, so the tab, the window title, the close guard and **the quit
 * guard's unsaved list** all called it `Drawing5`.
 *
 * ⚠⚠ **That is a degraded data-loss guard, not a cosmetic gap:** the whole job
 * of the quit guard is to let a drafter identify what they are about to lose,
 * and it has 17 consumers — so the identity belongs here, where every surface
 * that names a document passes through, rather than at the tab strip.
 */
describe("⛔⛔ documentLabel — a document can be identifiable without being saveable", () => {
  const drawingWith = (opts: { path?: string | null; display?: string | null }): Drawing => {
    const d = new Drawing("doc-label", "Drawing5");
    if (opts.path !== undefined) d.filePath = opts.path;
    if (opts.display !== undefined) d.displayName = opts.display;
    return d;
  };

  it("⚠ a FILE names the document — the direction a display-name-wins bug would break", () => {
    const d = drawingWith({ path: "/home/me/plans/ver.amdr", display: "something else" });
    expect(d.filePath && documentLabel(d), "the file stopped naming its own document").toBe("ver");
  });

  it("⛔ a document with no file is named by its displayName, not by Drawing5", () => {
    const d = drawingWith({ display: "ver at one" });
    expect(
      documentLabel(d),
      "the quit guard will say 'Drawing5 has unsaved changes' and the drafter cannot act on it",
    ).toBe("ver at one");
  });

  it("⚠ and falls back to the internal name only when there is neither", () => {
    expect(documentLabel(drawingWith({}))).toBe("Drawing5");
    expect(documentLabel(drawingWith({ display: null }))).toBe("Drawing5");
  });

  /**
   * ⚠ Session-level, like `filePath`. Writing it into the file would make an
   * ordinary later open inherit "at version one".
   */
  it("⛔ adoptFrom clears it — adopted contents are not the old tab's identity", () => {
    const d = drawingWith({ display: "ver at one" });
    const other = new Drawing("other", "Other");
    d.adoptFrom(other);
    expect(d.displayName, "a stale version label survived new contents").toBe(null);
  });

  /**
   * ⛔ **`filePath`'s hard-won lesson, one block down from it**: a plain field
   * tells nobody, so a drawing kept a stale tab label until something unrelated
   * repainted. The tab strip is the surface that displays this.
   */
  it("⛔ setting it notifies, so the tab strip actually re-renders", () => {
    const d = drawingWith({});
    let seen = 0;
    const off = d.subscribe(() => (seen += 1));
    d.displayName = "ver at one";
    expect(seen, "assigning a display name told nobody — the tab will not repaint").toBeGreaterThan(0);
    const was = seen;
    d.displayName = "ver at one";
    expect(seen, "an unchanged value repainted anyway").toBe(was);
    off();
  });
});

describe("fileLabel — the one producer of a file's document name", () => {
  it("strips the directory and the extension", () => {
    expect(fileLabel("/home/me/plans/ver.amdr")).toBe("ver");
    expect(fileLabel("ver.amdr")).toBe("ver");
  });

  it("keeps a name that has no extension, and a leading dot", () => {
    expect(fileLabel("/a/README")).toBe("README");
    expect(fileLabel("/a/.hidden")).toBe(".hidden");
  });
});
