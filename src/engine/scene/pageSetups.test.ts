import { describe, expect, it } from "vitest";
import { createDrawing } from "./drawing";
import { PAPER_SIZES } from "./layout";
import { serialize, deserialize } from "../../io/amdr";
import type { PlotSettings, PlotSetup } from "../../ui/common/plotDialogModel";
import { historyFor } from "../commands/historyFor";
import {
  DeletePageSetupCommand,
  SavePageSetupCommand,
  SetLayoutPageSetupCommand,
} from "../commands/layoutCommands";

/**
 * §13.1a's named PAGE SETUPS, saved in the drawing (added 2026-08-12).
 *
 * ⚠⚠ **The claim under test is that they SURVIVE**, which is where this repo's
 * load defects live. `adoptfrom-drops-author-tag` is the precedent: a field
 * `deserialize` restores perfectly and `adoptFrom` drops is lost with the whole
 * suite green, because the reader is right and nothing compares the two lists.
 *
 * ⚠ A named library, with each sheet pointing at one, was chosen over per-sheet
 * copies (2026-08-12), and that choice is what these assertions are about: the
 * NAME is what a sheet stores, so editing "Issue set" reaches every sheet
 * issuing under it rather than thirty-nine copies of it.
 */

const SETUP: PlotSetup = {
  name: "Issue set",
  paperIs: "plot",
  paperName: "ARCH-D",
  scaleMode: { kind: "actual" },
  areaId: "extents",
  monochrome: true,
};

/**
 * ⚠ `createDrawing()` already HAS a sheet, at `layout:1`. The first draft of
 * this file added one with that id and got a layout back that was not in the
 * drawing at all — every mutation landed on an orphan and two assertions read
 * `undefined` for reasons that had nothing to do with page setups.
 */
const SHEET = "layout:setups";

function withSetups() {
  const d = createDrawing();
  const sheet = d.addLayout("Plan", PAPER_SIZES["ARCH-D"].size, SHEET);
  d.savePageSetup(SETUP);
  d.savePageSetup({ ...SETUP, name: "Half-size check", scaleMode: { kind: "fit" } });
  sheet.pageSetup = "Issue set";
  return { d, sheet };
}

describe("a drawing's named page setups", () => {
  it("keeps the order the drafter put them in", () => {
    // A list rather than a map: "Issue set" is at the top because it is the one
    // they reach for, and a map would hand it back in whatever order it liked.
    const { d } = withSetups();
    expect(d.pageSetups().map((s) => s.name)).toEqual(["Issue set", "Half-size check"]);
  });

  it("⚠ replaces by name, case-insensitively, rather than growing a twin", () => {
    const { d } = withSetups();
    d.savePageSetup({ ...SETUP, name: "ISSUE SET", monochrome: false });
    expect(d.pageSetups()).toHaveLength(2);
    expect(d.pageSetups()[0].monochrome).toBe(false);
    // ⚠ The name the drafter last typed wins, so a rename to a different case
    // is a rename rather than a silent no-op.
    expect(d.pageSetups()[0].name).toBe("ISSUE SET");
  });

  it("⚠⚠ deleting one LETS GO of the sheets that pointed at it", () => {
    // A layout naming a setup that no longer exists plots on the defaults while
    // its properties still say otherwise — a dangling name nobody looks for
    // until a set comes out wrong.
    const { d, sheet } = withSetups();
    d.deletePageSetup("issue SET");
    expect(d.pageSetups().map((s) => s.name)).toEqual(["Half-size check"]);
    expect(sheet.pageSetup).toBeUndefined();
  });

  it("survives a save and a read — the library and the sheet's own choice", () => {
    const { d } = withSetups();
    const back = deserialize(JSON.parse(JSON.stringify(serialize(d))), "d2").drawing;
    expect(back.pageSetups()).toEqual(d.pageSetups());
    expect(back.layouts().find((l) => l.id === SHEET)?.pageSetup).toBe("Issue set");
  });

  it("⚠⚠ survives `adoptFrom`, which is the step AFTER the read", () => {
    /**
     * The seam this repo has lost a field at before. `deserialize` builds a
     * FRESH drawing and OPEN then pours it into the live one, so a setup the
     * reader restores perfectly and `adoptFrom` drops is gone with every test
     * green. Remove either line in `adoptFrom` and this fails.
     */
    const { d } = withSetups();
    const live = createDrawing();
    live.adoptFrom(d);
    expect(live.pageSetups()).toEqual(d.pageSetups());
    expect(live.layouts().find((l) => l.id === SHEET)?.pageSetup).toBe("Issue set");
  });

  it("a drawing written before setups existed reads as having none", () => {
    // Optional, like every field added after the format shipped.
    const d = createDrawing();
    d.addLayout("Plan", PAPER_SIZES["ARCH-D"].size, SHEET);
    const dto = JSON.parse(JSON.stringify(serialize(d))) as Record<string, unknown>;
    delete dto.pageSetups;
    const back = deserialize(dto, "d3").drawing;
    expect(back.pageSetups()).toEqual([]);
    expect(back.layouts().find((l) => l.id === SHEET)?.pageSetup).toBeUndefined();
  });

  it("⚠⚠ a sheet's OWN settings survive a save, a read and `adoptFrom`", () => {
    /**
     * The conventional "Apply to Layout" (added 2026-08-12). The same seam as the
     * named library, and the one this repo has lost a field at before — so it
     * is asserted through BOTH steps, not only the reader.
     */
    const { d, sheet } = withSetups();
    sheet.settings = { paperIs: "plot", paperName: "ARCH-A", scaleMode: { kind: "fit" }, areaId: "extents", monochrome: true };
    sheet.pageSetup = undefined;

    const back = deserialize(JSON.parse(JSON.stringify(serialize(d))), "d5").drawing;
    expect(back.layouts().find((l) => l.id === SHEET)?.settings).toEqual(sheet.settings);

    const live = createDrawing();
    live.adoptFrom(d);
    expect(live.layouts().find((l) => l.id === SHEET)?.settings).toEqual(sheet.settings);
  });

  it("⚠ a damaged settings record costs the SETTINGS, never the sheet", () => {
    // They live in the layout row, beside the paper size, the viewports and
    // every object on the sheet — so a strict field here would cost all of it.
    const { d, sheet } = withSetups();
    sheet.settings = { paperIs: "plot", scaleMode: { kind: "actual" }, areaId: "sheet", monochrome: false };
    const dto = JSON.parse(JSON.stringify(serialize(d))) as { layouts: { id: string; settings?: unknown }[] };
    const row = dto.layouts.find((l) => l.id === SHEET)!;
    row.settings = { paperIs: "sideways" };
    const back = deserialize(dto as never, "d6").drawing;
    const read = back.layouts().find((l) => l.id === SHEET)!;
    expect(read.settings).toBeUndefined();
    expect(read.paper.width, "the whole sheet was lost with its settings").toBe(36);
  });

  it("⚠ one malformed setup costs that setup, never the drawing", () => {
    const { d } = withSetups();
    const dto = JSON.parse(JSON.stringify(serialize(d))) as { pageSetups: unknown[] };
    dto.pageSetups[0] = { name: "broken", scaleMode: { kind: "sideways" } };
    const read = deserialize(dto as never, "d4");
    expect(read.drawing.pageSetups().map((s) => s.name)).toEqual(["Half-size check"]);
    expect(read.dropped.pageSetups).toBe(1);
  });
});

describe("⚠⚠ every page-setup act can be taken back", () => {
  /**
   * Decided 2026-08-12, asked with the alternatives: the undo net
   * covers all four acts, and `layoutFieldsGoThroughUndo.test.ts` is the gate
   * that stops a fifth appearing outside it. All of these were direct field
   * writes until that day — put there by the session that had just fixed
   * `PAGESETUP` and `PLOTSTYLE` for the same thing.
   */
  it("applying a named setup, and U", () => {
    const { d, sheet } = withSetups();
    historyFor(d).execute(
      new SetLayoutPageSetupCommand(d, sheet.id, { name: "Half-size check", settings: undefined }),
    );
    expect(d.layout(SHEET)!.pageSetup).toBe("Half-size check");
    historyFor(d).undo();
    expect(d.layout(SHEET)!.pageSetup, "the sheet kept the setup U was meant to remove").toBe(
      "Issue set",
    );
  });

  it("⚠ Apply to Layout, and U — the NAME comes back with the settings", () => {
    // The two fields move together or they lie about each other, so undoing
    // half would recreate exactly the state the pairing exists to prevent.
    const { d, sheet } = withSetups();
    const own: PlotSettings = {
      paperIs: "plot",
      paperName: "ARCH-A",
      scaleMode: { kind: "fit" },
      areaId: "sheet",
      monochrome: false,
    };
    historyFor(d).execute(new SetLayoutPageSetupCommand(d, sheet.id, { settings: own }));
    expect(d.layout(SHEET)!.settings).toEqual(own);
    expect(d.layout(SHEET)!.pageSetup).toBeUndefined();
    historyFor(d).undo();
    expect(d.layout(SHEET)!.settings).toBeUndefined();
    expect(d.layout(SHEET)!.pageSetup).toBe("Issue set");
  });

  it("⚠ saving over one, and U — the REPLACED setup comes back", () => {
    // Not merely "the new one is removed": a drawing left with no "Issue set"
    // at all is not the state that was undone.
    const { d } = withSetups();
    historyFor(d).execute(
      new SavePageSetupCommand(d, { ...SETUP, name: "Issue set", monochrome: false }),
    );
    expect(d.pageSetups()[0].monochrome).toBe(false);
    historyFor(d).undo();
    expect(d.pageSetups()[0].monochrome, "the replaced setup was lost").toBe(true);
    expect(d.pageSetups()).toHaveLength(2);
  });

  it("⚠⚠ forgetting one, and U — the SHEETS that pointed at it point again", () => {
    // Deleting lets go of every sheet that used it, so a restored setup that no
    // sheet issues under is not the state that was undone.
    const { d } = withSetups();
    historyFor(d).execute(new DeletePageSetupCommand(d, "Issue set"));
    expect(d.pageSetups()).toHaveLength(1);
    expect(d.layout(SHEET)!.pageSetup).toBeUndefined();
    historyFor(d).undo();
    expect(d.pageSetups().map((s) => s.name)).toEqual(["Issue set", "Half-size check"]);
    expect(d.layout(SHEET)!.pageSetup, "the sheet was left pointing at nothing").toBe("Issue set");
  });
});
