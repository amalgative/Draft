import { describe, expect, it } from "vitest";
import { createDrawing } from "./drawing";
import { PAPER_SIZES } from "./layout";
import {
  NO_PEN_TABLE,
  adoptDefaultPreset,
  builtinPlotSettings,
  sheetMargins,
  sheetPenTable,
  sheetPlotSettings,
} from "./plotPresets";
import {
  aciForPlot,
  emptyColorTable,
  grayColor,
  monochromeColorTable,
  styleFor,
  type ColorPenTable,
  type PlotStyleTable,
} from "./plotStyle";
import {
  defaultSetup,
  markDefault,
  marginsRefusal,
  plotInkOf,
  plotsLineweights,
  printableRect,
  withInk,
  withSavedSetup,
  type PlotSetup,
} from "../../ui/common/plotDialogModel";
import { historyFor } from "../commands/historyFor";
import {
  AddLayoutCommand,
  SavePageSetupCommand,
  SetDefaultPageSetupCommand,
  SetDefaultPlotStyleTableCommand,
} from "../commands/layoutCommands";

/**
 * PLOT-SETTINGS PRESETS and PEN TABLES — the foundation API (added 2026-10-06).
 *
 * ⚠ Three surfaces are built on these answers (the Sheet panel, model-space
 * PLOT and PUBLISH), so each RULE is pinned here where it is decided rather
 * than through any one of them.
 */

const BASE: PlotSetup = {
  name: "Issue",
  paperIs: "sheet",
  paperName: "ARCH-D",
  scaleMode: { kind: "actual" },
  areaId: "sheet",
  monochrome: false,
};

const TEXT = {
  marginNotNumber: "not a number",
  marginNegative: "negative",
  marginLeavesNothing: "nothing left",
};

describe("the ink — COLOUR / GREY / MONO", () => {
  it("`ink` wins; without it the legacy `monochrome` decides, as every older setup reads", () => {
    expect(plotInkOf({ monochrome: true })).toBe("mono");
    expect(plotInkOf({ monochrome: false })).toBe("color");
    expect(plotInkOf({ monochrome: false, ink: "gray" })).toBe("gray");
    // ⚠ The disagreeing record a hand-built row could hold: `ink` answers.
    expect(plotInkOf({ monochrome: true, ink: "color" })).toBe("color");
  });

  it("⚠ `withInk` keeps `monochrome` in step, so 0.6.5 — which reads only that — plots no colour when this build does not", () => {
    expect(withInk(BASE, "gray")).toMatchObject({ ink: "gray", monochrome: true });
    expect(withInk(BASE, "mono")).toMatchObject({ ink: "mono", monochrome: true });
    expect(withInk({ ...BASE, monochrome: true }, "color")).toMatchObject({ ink: "color", monochrome: false });
  });

  it("GREY is Rec. 601 luma: colours stay told apart, unlike MONO", () => {
    expect(grayColor("#ff0000")).toBe("#4c4c4c"); // 0.299 * 255 = 76
    expect(grayColor("#00ff00")).toBe("#969696"); // 0.587 * 255 = 150
    expect(grayColor("#0000ff")).toBe("#1d1d1d"); // 0.114 * 255 = 29
    expect(grayColor("#ffff00")).toBe("#e2e2e2"); // 226
    expect(grayColor("#000000")).toBe("#000000");
    expect(grayColor("#ffffff")).toBe("#ffffff");
    expect(grayColor("#f00")).toBe("#4c4c4c");
    // ⚠ Unparseable passes through untouched rather than being guessed at.
    expect(grayColor("rebeccapurple")).toBe("rebeccapurple");
  });

  it("lineweights are ON unless a record says OFF", () => {
    expect(plotsLineweights({})).toBe(true);
    expect(plotsLineweights({ lineweights: true })).toBe(true);
    expect(plotsLineweights({ lineweights: false })).toBe(false);
  });
});

describe("the DEFAULT preset — a flag on the row, at most one by every writer", () => {
  const two: PlotSetup[] = [BASE, { ...BASE, name: "Check" }];

  it("markDefault flags exactly one and DELETES the flag from the rest", () => {
    const marked = markDefault([{ ...two[0]!, default: true }, two[1]!], "check");
    expect(marked.map((s) => s.default)).toEqual([undefined, true]);
    expect("default" in marked[0]!).toBe(false);
    expect(markDefault(marked, undefined).some((s) => s.default)).toBe(false);
  });

  it("⚠ two flagged rows (a merge) resolve to the FIRST in list order", () => {
    expect(defaultSetup([{ ...BASE, default: true }, { ...BASE, name: "Check", default: true }])?.name).toBe("Issue");
  });

  it("⚠ saving OVER the default keeps it the default; a flagged arrival unflags the others", () => {
    const flagged = markDefault(two, "Issue");
    // The dialog's "save over" never says whether this is the default.
    const over = withSavedSetup(flagged, { ...BASE, name: "issue", scaleMode: { kind: "fit" } });
    expect(defaultSetup(over)?.name).toBe("issue");
    expect(over).toHaveLength(2);
    const moved = withSavedSetup(flagged, { ...BASE, name: "Check", default: true });
    expect(moved.filter((s) => s.default).map((s) => s.name)).toEqual(["Check"]);
    // `default: false` is "not the default", on purpose.
    expect(withSavedSetup(flagged, { ...BASE, default: false }).some((s) => s.default)).toBe(false);
  });
});

describe("a sheet's settings — its own, its preset, the drawing's default, the built-in", () => {
  function drawing() {
    const d = createDrawing();
    const sheet = d.addLayout("A1", PAPER_SIZES["ARCH-D"].size, "layout:a1");
    return { d, sheet };
  }

  it("falls through every level in order", () => {
    const { d, sheet } = drawing();
    expect(sheetPlotSettings(d, sheet)).toEqual({ settings: builtinPlotSettings(), source: "none" });

    d.savePageSetup({ ...BASE, name: "Default one", default: true, ink: "gray" });
    expect(sheetPlotSettings(d, sheet)).toMatchObject({ source: "default", presetName: "Default one" });

    d.savePageSetup({ ...BASE, name: "Named", ink: "mono" });
    sheet.pageSetup = "Named";
    expect(sheetPlotSettings(d, sheet)).toMatchObject({ source: "preset", presetName: "Named" });

    sheet.settings = { ...BASE, ink: "color" };
    expect(sheetPlotSettings(d, sheet).source).toBe("sheet");
    expect(plotInkOf(sheetPlotSettings(d, sheet).settings)).toBe("color");
  });

  it("⚠ a sheet naming a preset that has gone falls to the DEFAULT, not to nothing", () => {
    const { d, sheet } = drawing();
    d.savePageSetup({ ...BASE, name: "Default one", default: true });
    sheet.pageSetup = "Gone";
    expect(sheetPlotSettings(d, sheet).source).toBe("default");
  });

  it("margins come from the same resolution", () => {
    const { d, sheet } = drawing();
    expect(sheetMargins(d, sheet)).toBeUndefined();
    d.savePageSetup({ ...BASE, default: true, margins: { top: 1, right: 2, bottom: 3, left: 4 } });
    expect(sheetMargins(d, sheet)).toEqual({ top: 1, right: 2, bottom: 3, left: 4 });
  });
});

describe("a sheet's pen table — EITHER one table OR none, from the first level with an opinion", () => {
  function drawing() {
    const d = createDrawing();
    const sheet = d.addLayout("A1", PAPER_SIZES["ARCH-D"].size, "layout:a1");
    d.addPlotStyleTable(monochromeColorTable("mono.ctb"));
    d.addPlotStyleTable({ name: "Named", styles: [] });
    return { d, sheet };
  }

  it("sheet, then preset, then the drawing's default", () => {
    const { d, sheet } = drawing();
    expect(sheetPenTable(d, sheet)).toEqual({ table: undefined, name: undefined, source: "none" });

    d.setDefaultPlotStyleTable("mono.ctb");
    expect(sheetPenTable(d, sheet)).toMatchObject({ name: "mono.ctb", source: "drawing" });

    d.savePageSetup({ ...BASE, default: true, penTable: "Named" });
    expect(sheetPenTable(d, sheet)).toMatchObject({ name: "Named", source: "preset" });

    sheet.plotStyleTable = "mono.ctb";
    expect(sheetPenTable(d, sheet)).toMatchObject({ name: "mono.ctb", source: "sheet" });
    expect(sheetPenTable(d, sheet).table?.kind).toBe("color");
  });

  it("⚠ NONE on purpose stops the walk — one sheet plots as drawn in a drawing whose default is mono", () => {
    const { d, sheet } = drawing();
    d.setDefaultPlotStyleTable("mono.ctb");
    sheet.plotStyleTable = NO_PEN_TABLE;
    expect(sheetPenTable(d, sheet)).toEqual({ table: undefined, name: undefined, source: "sheet" });
    sheet.plotStyleTable = undefined;
    d.savePageSetup({ ...BASE, default: true, penTable: NO_PEN_TABLE });
    expect(sheetPenTable(d, sheet)).toEqual({ table: undefined, name: undefined, source: "preset" });
  });

  it("names a table the drawing no longer holds, rather than hiding it as 'as drawn'", () => {
    const { d, sheet } = drawing();
    sheet.plotStyleTable = "Gone.ctb";
    expect(sheetPenTable(d, sheet)).toEqual({ table: undefined, name: "Gone.ctb", source: "sheet" });
  });
});

describe("a colour table keys on the colour the object PLOTS in", () => {
  const ctb: ColorPenTable = {
    kind: "color",
    name: "office",
    pens: [
      { aci: 1, color: "#000000", lineweight: 0.5 },
      { aci: 7, lineweight: 0.18 },
      { aci: 8, plot: false },
    ],
  };

  it("black AND white are ACI 7; an exact palette colour is its lowest index; anything else the nearest", () => {
    expect(aciForPlot("#000000")).toBe(7);
    expect(aciForPlot("#FFFFFF")).toBe(7);
    expect(aciForPlot("#ff0000")).toBe(1); // also index 10
    expect(aciForPlot("#808080")).toBe(8);
    expect(aciForPlot("#fe0101")).toBe(1);
    expect(aciForPlot("not a colour")).toBe(7);
  });

  it("styleFor reads the pen for the colour and IGNORES the style names", () => {
    expect(styleFor(ctb, "#ff0000", "Heavy", "Heavier")).toMatchObject({ color: "#000000", lineweight: 0.5 });
    expect(styleFor(ctb, "#000000", undefined)).toMatchObject({ lineweight: 0.18 });
    expect(styleFor(ctb, "#808080", undefined)).toMatchObject({ plot: false });
    // An index with no pen is "as the object is".
    expect(styleFor(ctb, "#00ff00", undefined)).toBeUndefined();
    expect(styleFor(emptyColorTable("e"), "#ff0000", undefined)).toBeUndefined();
  });

  it("⚠ and a NAMED table ignores the colour — the either/or is one function", () => {
    const named: PlotStyleTable = { name: "n", styles: [{ name: "Heavy", lineweight: 0.7 }] };
    expect(styleFor(named, "#ff0000", "Heavy")).toMatchObject({ lineweight: 0.7 });
    expect(styleFor(named, "#ff0000", undefined)).toBeUndefined();
  });

  it("no pen of the seeded monochrome.ctb is missing, and every one is black", () => {
    const mono = monochromeColorTable("m");
    expect(mono.pens.map((p) => p.aci)).toEqual(Array.from({ length: 255 }, (_, i) => i + 1));
    expect(new Set(mono.pens.map((p) => p.color))).toEqual(new Set(["#000000"]));
  });
});

describe("margins", () => {
  it("the printable rectangle is inside them; none is the whole sheet", () => {
    expect(printableRect(36, 24, undefined)).toEqual({ minX: 0, minY: 0, maxX: 36, maxY: 24 });
    expect(printableRect(36, 24, { top: 1, right: 2, bottom: 0.5, left: 0.25 })).toEqual({
      minX: 0.25,
      minY: 0.5,
      maxX: 34,
      maxY: 23,
    });
  });

  it("⚠ refuses a margin that leaves nothing to print, a negative one, and a non-number", () => {
    expect(marginsRefusal({ top: 0, right: 18, bottom: 0, left: 18 }, 36, 24, TEXT)).toBe("nothing left");
    expect(marginsRefusal({ top: 12, right: 0, bottom: 12, left: 0 }, 36, 24, TEXT)).toBe("nothing left");
    expect(marginsRefusal({ top: -1, right: 0, bottom: 0, left: 0 }, 36, 24, TEXT)).toBe("negative");
    expect(marginsRefusal({ top: NaN, right: 0, bottom: 0, left: 0 }, 36, 24, TEXT)).toBe("not a number");
    expect(marginsRefusal({ top: 1, right: 17.9, bottom: 11.9, left: 18 - 0.2 }, 36, 24, TEXT)).toBeNull();
  });
});

describe("the commands — undoable, and on §18's log", () => {
  it("⚠ the FIRST preset a drawing gets becomes its default, and the delta carries the flag", () => {
    const d = createDrawing();
    const cmd = new SavePageSetupCommand(d, BASE);
    historyFor(d).execute(cmd);
    expect(d.defaultPageSetup()?.name).toBe("Issue");
    expect(cmd.versionDelta().tables?.after[0]?.value).toMatchObject({ default: true });
    // The second does not take it.
    historyFor(d).execute(new SavePageSetupCommand(d, { ...BASE, name: "Check" }));
    expect(d.defaultPageSetup()?.name).toBe("Issue");
  });

  it("⚠ a drawing that already holds setups from before defaults keeps NONE until somebody chooses", () => {
    const d = createDrawing();
    d.setPageSetups([BASE]);
    historyFor(d).execute(new SavePageSetupCommand(d, { ...BASE, name: "Check" }));
    expect(d.defaultPageSetup()).toBeUndefined();
  });

  it("⚠ choosing a new default logs BOTH rows — the one gaining the flag and the one losing it — and U puts it back", () => {
    const d = createDrawing();
    d.setPageSetups(markDefault([BASE, { ...BASE, name: "Check" }], "Issue"));
    const cmd = new SetDefaultPageSetupCommand(d, "Check");
    historyFor(d).execute(cmd);
    expect(d.defaultPageSetup()?.name).toBe("Check");
    const delta = cmd.versionDelta();
    expect(delta.tables?.before.map((r) => r.name).sort()).toEqual(["Check", "Issue"]);
    expect(delta.tables?.after.map((r) => [r.name, (r.value as { default?: boolean }).default])).toEqual(
      expect.arrayContaining([
        ["Issue", undefined],
        ["Check", true],
      ]),
    );
    historyFor(d).undo();
    expect(d.defaultPageSetup()?.name).toBe("Issue");
  });

  it("refuses to make an unknown name the default — the library is unchanged", () => {
    const d = createDrawing();
    d.setPageSetups(markDefault([BASE], "Issue"));
    expect(d.setDefaultPageSetup("Nope")).toBe(false);
    expect(d.defaultPageSetup()?.name).toBe("Issue");
    historyFor(d).execute(new SetDefaultPageSetupCommand(d, "Nope"));
    expect(d.defaultPageSetup()?.name).toBe("Issue");
  });

  it("⚠ a NEW sheet starts from the default preset, by name, and its delta says so", () => {
    const d = createDrawing();
    d.setPageSetups(markDefault([BASE], "Issue"));
    const add = new AddLayoutCommand(d, "A2", PAPER_SIZES["ARCH-D"].size);
    historyFor(d).execute(add);
    expect(add.made?.pageSetup).toBe("Issue");
    expect(add.versionDelta()?.tables?.after[0]?.value).toMatchObject({ pageSetup: "Issue" });
    // A sheet that arrives carrying its own answers keeps them.
    const own = d.addLayout("A3", PAPER_SIZES["ARCH-D"].size);
    own.settings = { ...BASE, ink: "mono" };
    adoptDefaultPreset(d, own);
    expect(own.pageSetup).toBeUndefined();
  });

  it("the default pen table is undoable", () => {
    const d = createDrawing();
    historyFor(d).execute(new SetDefaultPlotStyleTableCommand(d, "mono.ctb"));
    expect(d.defaultPlotStyleTable).toBe("mono.ctb");
    historyFor(d).undo();
    expect(d.defaultPlotStyleTable).toBeUndefined();
  });
});
