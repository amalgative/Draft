import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import { resetCloseGuard } from "./closeGuard";
import { closeCommand } from "./closeCommand";
import { closeAllCommand } from "./tabCommands";
import { addDocument, documents, resetDocuments, serveDocuments, type DraftDocument } from "../../state/documents";
import { resetLanguageSource, setLanguageSource, t } from "../../i18n/t";

/**
 * ⛔ **Closing the LAST drawing said nothing, and the sentence for it was untrue.**
 *
 * `CLOSE` and `CLOSEALL` echoed to "whoever is left", on the reasoning that
 * closing the last tab refills the window. Since 2026-09-02 it does not: the
 * window empties to the start screen (spec.md §11.9 — *"Closing the last drawing
 * returns to it"*). With no tab left there was no reader, so `CLOSE` and
 * `CLOSEALL` said nothing at all, and `close.echo.lastOne` still read *"…so a
 * new one is open"*.
 *
 * The start screen has a command line — the SHELL's — and that is who is told.
 */
const echoes: string[] = [];

afterEach(() => {
  resetDocuments();
  resetCloseGuard();
  resetLanguageSource();
  echoes.length = 0;
});

/** A shell as `App` serves one: every document's echoes reach the one log. */
function serveShell(): () => void {
  return serveDocuments((scaffolding = false): DraftDocument => {
    const drawing = new Drawing(scaffolding ? "d0" : "dn", scaffolding ? "" : "DrawingN");
    return {
      drawing,
      session: new CommandSession(drawing, {
        onRepaint: () => {},
        onPromptChange: () => {},
        onEcho: (text) => echoes.push(text),
      }),
    };
  });
}

function makeDoc(id: string, name: string): DraftDocument {
  const drawing = new Drawing(id, name);
  return {
    drawing,
    session: new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (text) => echoes.push(text),
    }),
  };
}

describe("⛔ the last drawing's close is said, on the start screen, and truly", () => {
  it("⛔ CLOSE on the only tab: the window empties and the start screen says so", async () => {
    setLanguageSource(() => "en-US");
    const off = serveShell();
    try {
      const doc = addDocument(makeDoc("d1", "Plans"));
      await doc.session.run(closeCommand);
      expect(documents(), "the premise: the window is empty").toHaveLength(0);
      expect(echoes).toContain(t("close.echo.lastOne", { name: "Plans" }));
    } finally {
      off();
    }
  });

  it("⚠ and the sentence is TRUE: it does not say a new drawing is open", () => {
    setLanguageSource(() => "en-US");
    expect(t("close.echo.lastOne", { name: "Plans" })).not.toMatch(/new one is open/);
  });

  it("⛔ CLOSEALL: 'All drawings closed.' reaches the start screen too", async () => {
    setLanguageSource(() => "en-US");
    const off = serveShell();
    try {
      addDocument(makeDoc("d1", "Plans"));
      const doc = addDocument(makeDoc("d2", "Framing"));
      await doc.session.run(closeAllCommand);
      expect(documents()).toHaveLength(0);
      expect(echoes).toContain(t("tab.echo.allClosed"));
    } finally {
      off();
    }
  });

  it("⚠ the control: closing one of two still says it on the tab that is left", async () => {
    setLanguageSource(() => "en-US");
    addDocument(makeDoc("d1", "Plans"));
    const doc = addDocument(makeDoc("d2", "Framing"));
    await doc.session.run(closeCommand);
    expect(echoes).toContain(t("close.echo.closed", { name: "Framing" }));
  });
});
