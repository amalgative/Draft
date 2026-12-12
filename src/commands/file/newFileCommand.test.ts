import { beforeEach, describe, expect, it } from "vitest";
import { newFileCommand } from "./templateCommands";
import { defaultNewFileOptions } from "./newFileOptions";
import { serveNewFile } from "../../ui/newFileRequest";
import {
  activeDocument,
  addDocument,
  documents,
  resetDocuments,
  serveDocuments,
  type DraftDocument,
} from "../../state/documents";
import { Drawing, createDrawing } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import { historyFor } from "../../engine/commands/historyFor";
import { AddEntitiesCommand } from "../../engine/commands/entityCommands";
import { makeLine } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import type { CommandContext } from "../types";
import { useSettingsStore } from "../../state/settingsStore";
import { serialize } from "../../io/amdr";
import { DEFAULT_UNITS } from "../../engine/units/units";
import { amdrWrite } from "../../ipc/commands";
import { resetWritten } from "../../ipc/browserFiles";

/**
 * NEW opens a TAB (`MULTIDOC_SESSION_PROMPT.md` (removed 2026-10-27; in git history)).
 *
 * ⚠⚠ **It used to replace the drawing you were on.** `adoptFrom(createDrawing())`
 * emptied the open document, which is why NEW had to refuse when there were
 * unsaved changes — it was about to destroy them. A new tab destroys nothing, so
 * **the refusal is gone**, and this file is what says both halves of that out
 * loud: a second document appears, and the first is untouched.
 */

function makeDoc(id: string): DraftDocument {
  const drawing = new Drawing(id, id.toUpperCase());
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  return { drawing, session };
}

/** A context for the document the command was typed on. */
function contextFor(doc: DraftDocument, echoes: string[]): CommandContext {
  return {
    drawing: doc.drawing,
    versions: doc.session.versions,
    history: historyFor(doc.drawing),
    echo: (t: string) => echoes.push(t),
  } as unknown as CommandContext;
}

beforeEach(() => resetDocuments());

describe("NEW opens a document rather than replacing one", () => {
  it("⚠⚠ leaves the drawing it was typed on alone, unsaved work and all", () => {
    // The claim the old behaviour could not make. A drafter with a line drawn
    // and nothing saved must be able to start a second drawing.
    const first = addDocument(makeDoc("first"));
    historyFor(first.drawing).execute(
      new AddEntitiesCommand(first.drawing, [makeLine("L", pt(0, 0), pt(10, 0), "0")]),
    );
    expect(first.drawing.modified, "the fixture is not dirty, so this proves nothing").toBe(true);

    const offDocs = serveDocuments(() => {
      const drawing = createDrawing();
      return { drawing, session: new CommandSession(drawing, {
        onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {},
      }) };
    });
    const offNew = serveNewFile((resolve) => resolve(defaultNewFileOptions()));
    const echoes: string[] = [];

    return newFileCommand.run(contextFor(first, echoes)).then(() => {
      offNew();
      offDocs();
      expect(documents(), "a second document was not opened").toHaveLength(2);
      // ⚠ The new one takes the focus, which is what "open" means.
      expect(activeDocument()).not.toBe(first);
      // ⚠⚠ And the first still holds its line.
      expect([...first.drawing.all()], "NEW emptied the drawing it was typed on").toHaveLength(1);
      expect(echoes.join(" ")).toContain("New drawing");
    });
  });

  it("⚠ says so rather than half-opening when there is no shell", () => {
    // Headless — a test, a script, a macro replayed with no window. Returning
    // null and carrying on would configure a document nothing can draw.
    const first = addDocument(makeDoc("first"));
    const offNew = serveNewFile((resolve) => resolve(defaultNewFileOptions()));
    const echoes: string[] = [];
    return newFileCommand.run(contextFor(first, echoes)).then(() => {
      offNew();
      expect(documents()).toHaveLength(1);
      expect(echoes.join(" ")).toContain("application window");
    });
  });

  it("⚠ cancelling the dialog opens nothing", () => {
    const first = addDocument(makeDoc("first"));
    const offNew = serveNewFile((resolve) => resolve(null));
    const echoes: string[] = [];
    return newFileCommand.run(contextFor(first, echoes)).then(() => {
      offNew();
      expect(documents()).toHaveLength(1);
      expect(echoes).toEqual([]);
    });
  });
});


/**
 * ⛔⛔ **A TEMPLATE'S UNITS, AND THE LINE THAT THREW THEM AWAY.**
 *
 * ⚠⚠ **Found by DRIVING the built app, not here.** A drafter picks the shipped
 * *Architectural (imperial)* template and gets decimal inches: lengths read
 * `14.5000` where the template asked for `1'-2 1/2"`. `startFromTemplate`
 * applies the template's units deliberately, and `newFileCommand` then called
 * `setUnits(unitsFor(options))` two lines later with the dialog's dropdowns —
 * which are not updated when a template is chosen.
 *
 * ⚠⚠ **The in-app oracle is what made it certain**: `TEMPLATE`, the standalone
 * door, calls `startFromTemplate` and stops, so the SAME template in the SAME
 * session yields architectural through one door and decimal through the other.
 *
 * ⛔ **AND THREE OF THE FOUR SHIPPED TEMPLATES CANNOT DETECT IT.** Architectural
 * (metric), Engineering (imperial) and Engineering (metric) all store
 * `lengthType: "decimal"`, identical to the dialog default — *a fixture that
 * cannot distinguish will confirm whichever answer you propose.* The fixture
 * below is deliberately the one that can, and the control beneath it is the one
 * that cannot, so the pair says which is which.
 */
describe("⛔⛔ NEW from a template keeps the TEMPLATE's units", () => {
  const TPL = "Architectural test.amdt";

  /** ⚠ A real `.amdt` in the browser branch's file store since W2 (it was a localStorage slot). */
  async function seedTemplate(lengthType: "architectural" | "decimal"): Promise<void> {
    const tpl = new Drawing("tpl", "TPL");
    const store = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
      key: (i: number) => [...store.keys()][i] ?? null,
      get length() {
        return store.size;
      },
    } as Storage;
    resetWritten();
    await amdrWrite(
      TPL,
      JSON.stringify(serialize(tpl, { ...DEFAULT_UNITS, lengthType, baseUnit: "inches" })),
    );
  }

  /** The dialog's dropdowns, left at the default the drafter never touched. */
  const withTemplate = () => ({ ...defaultNewFileOptions(), templatePath: TPL });

  it("⛔⛔ the dialog's dropdowns do NOT overwrite them", async () => {
    await seedTemplate("architectural");
    useSettingsStore.getState().setUnits({ ...DEFAULT_UNITS, lengthType: "decimal" });
    expect(
      defaultNewFileOptions().lengthType,
      "the dialog default is not decimal — this case cannot distinguish",
    ).toBe("decimal");

    const off = serveDocuments(() => makeDoc("made"));
    const offNew = serveNewFile((resolve) => resolve(withTemplate()));
    try {
      await newFileCommand.run(contextFor(addDocument(makeDoc("first")), []));
      expect(
        useSettingsStore.getState().units.lengthType,
        "the template asked for architectural and the dialog's dropdown overwrote it",
      ).toBe("architectural");
    } finally {
      offNew();
      off();
    }
  });

  /**
   * ⚠⚠ **THE CONTROL, and it is the point of the pair.** A decimal template
   * leaves the store decimal — which is what THREE of the four shipped
   * templates would have shown, and it is indistinguishable from the defect.
   * Without this case somebody could "confirm" the fix on the wrong template.
   */
  it("⚠⚠ a DECIMAL template is the fixture that cannot distinguish", async () => {
    await seedTemplate("decimal");
    useSettingsStore.getState().setUnits({ ...DEFAULT_UNITS, lengthType: "architectural" });
    const off = serveDocuments(() => makeDoc("made"));
    const offNew = serveNewFile((resolve) => resolve(withTemplate()));
    try {
      await newFileCommand.run(contextFor(addDocument(makeDoc("first")), []));
      expect(useSettingsStore.getState().units.lengthType).toBe("decimal");
    } finally {
      offNew();
      off();
    }
  });

  /**
   * ⚠ **A BLANK NEW still takes the dropdowns.** The fix is "the template wins",
   * not "the dropdowns never apply" — and a mutation that simply deleted the
   * `setUnits` call would pass both cases above.
   */
  it("⚠ with NO template, the dropdowns still apply", async () => {
    useSettingsStore.getState().setUnits({ ...DEFAULT_UNITS, lengthType: "architectural" });
    const off = serveDocuments(() => makeDoc("made"));
    const offNew = serveNewFile((resolve) =>
      resolve({ ...defaultNewFileOptions(), lengthType: "fractional" }),
    );
    try {
      await newFileCommand.run(contextFor(addDocument(makeDoc("first")), []));
      expect(
        useSettingsStore.getState().units.lengthType,
        "NEW stopped applying the dialog's units at all",
      ).toBe("fractional");
    } finally {
      offNew();
      off();
    }
  });
});
