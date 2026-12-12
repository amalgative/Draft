import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { PAPER_SIZES } from "../../engine/scene/layout";
import { isColorTable, type ColorPenTable } from "../../engine/scene/plotStyle";
import { NO_PEN_TABLE, sheetPenTable, sheetPlotSettings } from "../../engine/scene/plotPresets";
import { historyFor } from "../../engine/commands/historyFor";
import { plotInkOf, plotsLineweights, type PlotSetup } from "../../ui/common/plotDialogModel";
import { CommandSession } from "../session";
import { registry } from "../registry";
import { addSheet } from "./spaces";
import { parseMargins } from "./pageSetupOutput";

/**
 * The TYPED doors to plot presets and pen tables (added 2026-10-06; the PM's
 * "every change is a command"): PAGESETUP's `Ink`, `Lineweights`, `Margins`
 * and `Default`; PLOTSTYLE's `Color`, `Pen`, `Default`, and `Set None/Inherit`.
 *
 * ⚠ Each is driven through the real session and read back from the DRAWING —
 * and through `sheetPlotSettings`, the resolver every surface plots by.
 */

async function run(id: string, answers: string[], d: Drawing) {
  const log: string[] = [];
  const session = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => log.push(t),
  });
  void session.run(registry.get(id)!);
  for (let i = 0; i < 4; i++) await Promise.resolve();
  for (const a of answers) {
    session.submitText(a);
    for (let i = 0; i < 6; i++) await Promise.resolve();
  }
  session.cancel();
  return log;
}

const PRESET: PlotSetup = {
  name: "Issue",
  paperIs: "plot",
  paperName: "ARCH-D",
  scaleMode: { kind: "fit" },
  areaId: "sheet",
  monochrome: false,
};

function onSheet() {
  const d = new Drawing("d", "D");
  const sheet = d.addLayout("A1", PAPER_SIZES["ARCH-D"].size, "layout:a1");
  d.setActiveSpace(sheet.id);
  d.savePageSetup(PRESET);
  sheet.pageSetup = "Issue";
  return { d, sheet };
}

describe("PAGESETUP Ink / Lineweights / Margins", () => {
  it("Ink Gray: the sheet's own settings, keeping the preset's scale, name kept beside them; U undoes", async () => {
    const { d, sheet } = onSheet();
    await run("layout.pagesetup", ["Ink", "Gray"], d);
    expect(sheet.settings).toMatchObject({ ink: "gray", monochrome: true, scaleMode: { kind: "fit" } });
    expect(sheet.pageSetup).toBe("Issue");
    expect(plotInkOf(sheetPlotSettings(d, sheet).settings)).toBe("gray");
    // ⚠ The record is a sheet's, not a library row.
    expect(sheet.settings).not.toHaveProperty("name");
    historyFor(d).undo();
    expect(sheet.settings).toBeUndefined();
  });

  it("Lineweights Off, then On writes NO field — absent is on", async () => {
    const { d, sheet } = onSheet();
    await run("layout.pagesetup", ["Lineweights", "Off"], d);
    expect(plotsLineweights(sheetPlotSettings(d, sheet).settings)).toBe(false);
    await run("layout.pagesetup", ["Lineweights", "On"], d);
    expect(sheet.settings).not.toHaveProperty("lineweights");
  });

  it("Margins: one size for four sides, four sizes in order, Off — and a margin that leaves nothing is refused", async () => {
    const { d, sheet } = onSheet();
    await run("layout.pagesetup", ["Margins", "0.5"], d);
    expect(sheetPlotSettings(d, sheet).settings.margins).toEqual({ top: 0.5, right: 0.5, bottom: 0.5, left: 0.5 });
    await run("layout.pagesetup", ["Margins", "1,2,0.25,0.75"], d);
    expect(sheet.settings?.margins).toEqual({ top: 1, right: 2, bottom: 0.25, left: 0.75 });
    const log = await run("layout.pagesetup", ["Margins", "20"], d);
    expect(log.join(" ")).toMatch(/leave nothing of the sheet/);
    expect(sheet.settings?.margins).toEqual({ top: 1, right: 2, bottom: 0.25, left: 0.75 });
    await run("layout.pagesetup", ["Margins", "Off"], d);
    expect(sheet.settings).not.toHaveProperty("margins");
  });

  it("parses what a drafter types, and nothing else", () => {
    expect(parseMargins("off")).toBe("off");
    expect(parseMargins("0")).toBe("off");
    expect(parseMargins(" .5 ")).toEqual({ top: 0.5, right: 0.5, bottom: 0.5, left: 0.5 });
    expect(parseMargins("1, 2,3 ,4")).toEqual({ top: 1, right: 2, bottom: 3, left: 4 });
    expect(parseMargins("1,2")).toBeNull();
    expect(parseMargins("-1")).toBeNull();
    expect(parseMargins("a")).toBeNull();
  });

  it("Default chooses the drawing's default preset — and a NEW sheet then starts from it", async () => {
    const { d } = onSheet();
    d.savePageSetup({ ...PRESET, name: "Check" });
    await run("layout.pagesetup", ["Default", "check"], d);
    expect(d.defaultPageSetup()?.name).toBe("Check");
    const fresh = addSheet(d);
    expect(fresh.pageSetup).toBe("Check");
    expect(sheetPlotSettings(d, fresh)).toMatchObject({ source: "preset", presetName: "Check" });
    await run("layout.pagesetup", ["Default", "None"], d);
    expect(d.defaultPageSetup()).toBeUndefined();
  });
});

/**
 * `PAGESETUP Apply` (added 2026-10-06) — the Sheet panel's preset row, typed.
 * ⚠ Read back through `sheetPlotSettings`, the resolver every surface plots by.
 */
describe("PAGESETUP Apply", () => {
  it("puts THIS sheet under a named preset, clearing its own settings — one undo step", async () => {
    const { d, sheet } = onSheet();
    d.savePageSetup({ ...PRESET, name: "Check", paperName: "ARCH-A", ink: "gray", monochrome: true });
    // The sheet departs from "Issue" with settings of its own first.
    await run("layout.pagesetup", ["Ink", "Monochrome"], d);
    expect(sheetPlotSettings(d, sheet).source).toBe("sheet");

    await run("layout.pagesetup", ["Apply", "check"], d);
    expect(sheet.pageSetup).toBe("Check");
    expect(sheet.settings, "applying a preset must clear the sheet's own settings").toBeUndefined();
    expect(sheetPlotSettings(d, sheet)).toMatchObject({ source: "preset", presetName: "Check" });
    expect(plotInkOf(sheetPlotSettings(d, sheet).settings)).toBe("gray");

    historyFor(d).undo();
    expect(sheet.pageSetup).toBe("Issue");
    expect(sheetPlotSettings(d, sheet).source).toBe("sheet");
  });

  it("None lets go of the name, and the sheet follows the drawing's Default", async () => {
    const { d, sheet } = onSheet();
    d.savePageSetup({ ...PRESET, name: "House" });
    await run("layout.pagesetup", ["Default", "House"], d);
    await run("layout.pagesetup", ["Apply", "None"], d);
    expect(sheet.pageSetup).toBeUndefined();
    expect(sheetPlotSettings(d, sheet)).toMatchObject({ source: "default", presetName: "House" });
  });

  it("⚠ a name the library lacks is refused at the prompt, and the sheet is untouched", async () => {
    const { d, sheet } = onSheet();
    const log = await run("layout.pagesetup", ["Apply", "Nope"], d);
    expect(sheet.pageSetup).toBe("Issue");
    expect(log.join("\n")).toContain("Nope");
  });
});

describe("PLOTSTYLE Color / Pen / Default / Set", () => {
  it("Color makes a colour table; Pen sets one ACI's pen; a pen overriding nothing is removed", async () => {
    const { d } = onSheet();
    await run("layout.plotstyle", ["Color", "office", "Empty"], d);
    expect(d.plotStyleTable("office")).toEqual({ kind: "color", name: "office", pens: [] });
    await run("layout.plotstyle", ["Pen", "office", "1", "#000000", ".", "0.5", "Yes"], d);
    expect((d.plotStyleTable("office") as ColorPenTable).pens).toEqual([
      { aci: 1, color: "#000000", lineweight: 0.5 },
    ]);
    await run("layout.plotstyle", ["Pen", "office", "1", ".", ".", ".", "Yes"], d);
    expect((d.plotStyleTable("office") as ColorPenTable).pens).toEqual([]);
  });

  it("Color Monochrome starts all 255 pens black", async () => {
    const { d } = onSheet();
    await run("layout.plotstyle", ["Color", "mono.ctb", "Monochrome"], d);
    const tbl = d.plotStyleTable("mono.ctb");
    expect(isColorTable(tbl) && tbl.pens.length).toBe(255);
  });

  it("Default sets the drawing's default table; Set None plots as drawn ON PURPOSE; Set Inherit lets go", async () => {
    const { d, sheet } = onSheet();
    await run("layout.plotstyle", ["Color", "mono.ctb", "Monochrome"], d);
    await run("layout.plotstyle", ["Default", "MONO.CTB"], d);
    expect(d.defaultPlotStyleTable).toBe("mono.ctb");
    expect(sheetPenTable(d, sheet).source).toBe("drawing");
    await run("layout.plotstyle", ["Set", "None"], d);
    expect(sheet.plotStyleTable).toBe(NO_PEN_TABLE);
    expect(sheetPenTable(d, sheet).table).toBeUndefined();
    await run("layout.plotstyle", ["Set", "Inherit"], d);
    expect(sheet.plotStyleTable).toBeUndefined();
    expect(sheetPenTable(d, sheet).name).toBe("mono.ctb");
    historyFor(d).undo();
    expect(sheet.plotStyleTable).toBe(NO_PEN_TABLE);
  });

  it("a new table goes through undo now", async () => {
    const { d } = onSheet();
    await run("layout.plotstyle", ["Color", "office", "Empty"], d);
    historyFor(d).undo();
    expect(d.plotStyleTable("office")).toBeUndefined();
  });
});
