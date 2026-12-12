import { afterEach, describe, expect, it, vi } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { CommandSession } from "../session";
import { guardUnsavedClose, resetCloseGuard } from "./closeGuard";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";
import {
  closeAllCommand,
  closeOthersCommand,
  copyPathCommand,
  revealCommand,
} from "./tabCommands";
import {
  addDocument,
  documents,
  resetDocuments,
  serveBeforeClose,
  serveDocuments,
  type DraftDocument,
} from "../../state/documents";

/**
 * The commands the DOCUMENT TAB's right-click menu runs.
 *
 * ⚠⚠ **Every one of these can lose a drawing, so the close guard is installed
 * in every case here exactly as the shell installs it.** `closeGuard.test.ts`
 * records why: two guards that are each correct alone, with no test installing
 * BOTH, shipped a tab that saved and then refused to close. A `closeAll` tested
 * against a store with no veto in front of it would prove nothing about the app.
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
    // ⚠⚠ TAGGED WITH THE SESSION. Untagged, every document pushed into one
    // array and the survivor test passed with `ctx.echo` — a teeth check that
    // PASSES is the finding: the assertion could not see which command line the
    // message actually landed on, which is the entire claim being made.
    onEcho: (t) => echoes.push(`${id}: ${t}`),
  });
  return { drawing, session };
}

/** The shell's real composition — the veto that these commands must get past. */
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
  vi.unstubAllGlobals();
});

const dirty = (d: Drawing) => d.add(makeLine("e1", { x: 0, y: 0 }, { x: 1, y: 1 }, d.activeLayer));

describe("CLOSEOTHERS", () => {
  it("closes the others and KEEPS the one it was run from", async () => {
    served = serveDocuments(() => makeDoc("spare", "Spare"));
    const a = addDocument(makeDoc("d1", "Drawing1"));
    addDocument(makeDoc("d2", "Drawing2"));
    addDocument(makeDoc("d3", "Drawing3"));
    installGuard();

    await a.session.run(closeOthersCommand);
    await settle();

    expect(documents().map((d) => d.drawing.id)).toEqual(["d1"]);
  });

  it("⚠ says so rather than nothing when there IS no other drawing", async () => {
    served = serveDocuments(() => makeDoc("spare", "Spare"));
    const a = addDocument(makeDoc("d1", "Drawing1"));
    installGuard();

    await a.session.run(closeOthersCommand);
    expect(echoes.join(" | ")).toContain("no other drawing");
  });

  it("⚠⚠ gets PAST the veto — and names every drawing it would lose", async () => {
    served = serveDocuments(() => makeDoc("spare", "Spare"));
    const a = addDocument(makeDoc("d1", "Drawing1"));
    const b = addDocument(makeDoc("d2", "Drawing2"));
    dirty(b.drawing);
    installGuard();

    const running = a.session.run(closeOthersCommand);
    await settle();
    // ⚠ It LISTS them — `QUIT`'s ruling that a warning a drafter cannot act on
    // is not a warning.
    expect(echoes.join(" | ")).toContain("Drawing2");
    a.session.submitText("Yes");
    await running;
    await settle();

    expect(documents().map((d) => d.drawing.id), "the veto held against its own way out").toEqual(["d1"]);
  });

  it("a NO keeps every one of them", async () => {
    served = serveDocuments(() => makeDoc("spare", "Spare"));
    const a = addDocument(makeDoc("d1", "Drawing1"));
    const b = addDocument(makeDoc("d2", "Drawing2"));
    dirty(b.drawing);
    installGuard();

    const running = a.session.run(closeOthersCommand);
    await settle();
    a.session.submitText("No");
    await running;
    await settle();

    // ⚠ Anything that is not YES keeps them — the safest key must never be the
    // destructive one.
    expect(documents().map((d) => d.drawing.id)).toEqual(["d1", "d2"]);
    expect(echoes.join(" | ")).toContain("Still open");
  });
});

describe("CLOSEALL", () => {
  it("closes every drawing, and leaves the window EMPTY", async () => {
    // ⚠ It refilled with a fresh drawing until 2026-09-02, which is what made
    // "the echo goes to whoever is left" possible at all — see the case below.
    // The window now empties and the shell renders a start screen (§7).
    served = serveDocuments(() => makeDoc("spare", "Spare"));
    const a = addDocument(makeDoc("d1", "Drawing1"));
    addDocument(makeDoc("d2", "Drawing2"));
    installGuard();

    await a.session.run(closeAllCommand);
    await settle();

    expect(documents().map((d) => d.drawing.id)).toEqual([]);
  });

  it("⚠⚠ says NOTHING when nothing is left to say it to", async () => {
    /**
     * ⚠⚠ **The trap `CLOSE` documents, now with no floor under it.** This
     * command's own command line unmounts with its tab, so a message sent
     * through `ctx` is written and never read — and until 2026-09-02 the store
     * refilled the window, so there was always a survivor to send it to instead.
     * There is not any more.
     *
     * ⚠ **The start screen IS the confirmation**, which is why nothing is
     * echoed rather than something being echoed nowhere. A drafter who runs
     * CLOSEALL is looking straight at the answer.
     */
    served = serveDocuments(() => makeDoc("spare", "Spare"));
    const a = addDocument(makeDoc("d1", "Drawing1"));
    installGuard();

    await a.session.run(closeAllCommand);
    await settle();

    expect(documents()).toHaveLength(0);
    // ⚠ Explicitly NOT through the tab that ran it. This is the assertion that
    // survived the change, and it is the one that mattered: `ctx.echo` here
    // would look correct in every test and be invisible in the app.
    expect(echoes.join(" | ")).not.toContain("d1: All drawings closed");
  });

  it("a NO keeps everything", async () => {
    served = serveDocuments(() => makeDoc("spare", "Spare"));
    const a = addDocument(makeDoc("d1", "Drawing1"));
    dirty(a.drawing);
    installGuard();

    const running = a.session.run(closeAllCommand);
    await settle();
    a.session.submitText("No");
    await running;
    await settle();

    expect(documents().map((d) => d.drawing.id)).toEqual(["d1"]);
  });
});

describe("COPYPATH", () => {
  it("REFUSES a drawing that has never been saved", async () => {
    const a = addDocument(makeDoc("d1", "Drawing1"));
    const write = vi.fn();
    vi.stubGlobal("navigator", { clipboard: { writeText: write } });

    await a.session.run(copyPathCommand);

    // ⚠ Inventing a path from the name would hand over a string pointing at
    // nothing — a path is a promise that something is there.
    expect(write, "it copied a path for a file that does not exist").not.toHaveBeenCalled();
    expect(echoes.join(" | ")).toContain("never been saved");
  });

  it("copies the full path of one that HAS", async () => {
    const a = addDocument(makeDoc("d1", "Drawing1"));
    a.drawing.filePath = "/home/drafter/site.amdr";
    const write = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText: write } });

    await a.session.run(copyPathCommand);

    expect(write).toHaveBeenCalledWith("/home/drafter/site.amdr");
    expect(echoes.join(" | ")).toContain("/home/drafter/site.amdr");
  });

  it("⚠ a refused clipboard is SAID, and the path echoed anyway", async () => {
    const a = addDocument(makeDoc("d1", "Drawing1"));
    a.drawing.filePath = "/home/drafter/site.amdr";
    vi.stubGlobal("navigator", {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
    });

    await a.session.run(copyPathCommand);

    // A menu row that silently did nothing would be worse than one that
    // explains — and the path is still there to copy by hand.
    expect(echoes.join(" | ")).toContain("could not be copied");
    expect(echoes.join(" | ")).toContain("/home/drafter/site.amdr");
  });
});

describe("REVEAL", () => {
  it("REFUSES a drawing that has never been saved", async () => {
    const a = addDocument(makeDoc("d1", "Drawing1"));
    await a.session.run(revealCommand);
    expect(echoes.join(" | ")).toContain("nothing to show");
  });

  it("⚠⚠ says WHY in the preview rather than failing silently", async () => {
    // `hasTauri()` is false under vitest and in the browser preview — the seam
    // NEITHER cheap harness can see past. `revealPath` answers with the reason
    // instead of rejecting, so the drafter is told rather than ignored.
    const a = addDocument(makeDoc("d1", "Drawing1"));
    a.drawing.filePath = "/home/drafter/site.amdr";
    await a.session.run(revealCommand);
    expect(echoes.join(" | ")).toContain(
      "Show in Folder needs the desktop app — the browser build has no file manager.",
    );
  });

  it("says it in the drafter's language — it was a hard-coded English fragment", async () => {
    setLanguageSource(() => "fr-FR");
    try {
      const a = addDocument(makeDoc("d1", "Drawing1"));
      a.drawing.filePath = "/home/drafter/site.amdr";
      await a.session.run(revealCommand);
      expect(echoes.join(" | ")).toContain(
        "Afficher dans le dossier nécessite l'application de bureau",
      );
      expect(echoes.join(" | ")).not.toContain("file manager");
    } finally {
      resetLanguageSource();
    }
  });
});
