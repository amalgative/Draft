import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { CommandSession } from "../session";
import { guardUnsavedClose, resetCloseGuard } from "./closeGuard";
import { closeCommand } from "./closeCommand";
import { copyPathCommand, revealCommand } from "./tabCommands";
import {
  addDocument,
  documentLabel,
  resetDocuments,
  type DraftDocument,
} from "../../state/documents";
import { resetLanguageSource, setLanguageSource, t } from "../../i18n/t";
import type { CommandContext } from "../types";

/**
 * ⛔ **CLOSE named the drawing by its stored name, not its tab** (DRIVE nd1):
 * a drawing saved so its tab read "inch" was closed with *Closed "Drawing2".*
 * `drawing.name` is the `DrawingN` a document is made as, and a SAVE AS does
 * not change it; the tab reads `documentLabel` — the file, then a
 * `displayName`, then the stored name. Every echo that names a drawing to the
 * drafter must say what the tab says.
 *
 * ⚠ The fixture can distinguish: its stored name and its label differ.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));
const echoes: string[] = [];

afterEach(() => {
  resetDocuments();
  resetCloseGuard();
  resetLanguageSource();
  echoes.length = 0;
});

function makeDoc(id: string, name: string): DraftDocument {
  const drawing = new Drawing(id, name);
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => echoes.push(text),
  });
  return { drawing, session };
}

/** Saved as `inch.amdr`; still called Drawing2 inside. */
function savedAsInch(): DraftDocument {
  const doc = makeDoc("d2", "Drawing2");
  doc.drawing.filePath = "/work/inch.amdr";
  expect(documentLabel(doc.drawing), "the fixture's tab does not read inch").toBe("inch");
  return doc;
}

const dirty = (d: Drawing) => d.add(makeLine("e1", { x: 0, y: 0 }, { x: 1, y: 1 }, d.activeLayer));

describe("⛔ CLOSE names the tab", () => {
  it("⛔ Closed \"inch\", not Closed \"Drawing2\"", async () => {
    setLanguageSource(() => "en-US");
    addDocument(makeDoc("d1", "Drawing1"));
    const doc = addDocument(savedAsInch());
    await doc.session.run(closeCommand);
    expect(echoes).toContain(t("close.echo.closed", { name: "inch" }));
    expect(echoes.join(" | ")).not.toContain("Drawing2");
  });

  it("⚠ and in the drafter's language: the plain close is a catalogue sentence", async () => {
    setLanguageSource(() => "fr-FR");
    addDocument(makeDoc("d1", "Drawing1"));
    const doc = addDocument(savedAsInch());
    await doc.session.run(closeCommand);
    expect(echoes).toContain(t("close.echo.closed", { name: "inch" }));
    expect(echoes.join(" | "), "English in a French app").not.toContain("Closed");
  });

  it("⚠ the discard question and its answer name the tab", async () => {
    setLanguageSource(() => "en-US");
    addDocument(makeDoc("d1", "Drawing1"));
    const doc = addDocument(savedAsInch());
    dirty(doc.drawing);
    const running = doc.session.run(closeCommand);
    await settle();
    doc.session.submitText("No");
    await running;
    const said = echoes.join(" | ");
    expect(said).toContain(t("close.echo.leftOpen", { name: "inch" }));
    expect(said).not.toContain("Drawing2");
  });
});

describe("⚠ the other echoes that name a drawing", () => {
  it("the tab ✕'s unsaved-changes refusal names the tab", () => {
    setLanguageSource(() => "en-US");
    const doc = savedAsInch();
    dirty(doc.drawing);
    const said: string[] = [];
    expect(guardUnsavedClose(doc.drawing, (s) => said.push(s))).toBe(false);
    expect(said[0]).toBe(t("close.guard.unsaved", { name: "inch" }));
  });

  it("the tab menu's never-saved refusals name an IMPORT's tab by its file", async () => {
    // An IMPORT's tab: no path (naming is not owning), a `displayName`.
    setLanguageSource(() => "en-US");
    const doc = makeDoc("d3", "Drawing3");
    doc.drawing.displayName = "plan";
    const said: string[] = [];
    const ctx = { drawing: doc.drawing, echo: (s: string) => said.push(s) } as unknown as CommandContext;
    await copyPathCommand.run(ctx);
    await revealCommand.run(ctx);
    expect(said).toEqual([
      t("tab.refuse.neverSavedNoPath", { name: "plan" }),
      t("tab.refuse.neverSavedNothingToShow", { name: "plan" }),
    ]);
  });
});
