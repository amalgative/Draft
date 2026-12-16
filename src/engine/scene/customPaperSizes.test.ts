import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import {
  PAPER_SIZES,
  allPaperNames,
  allPaperSizes,
  getCustomPaperSizes,
  paperStockByName,
  setCustomPaperSizes,
} from "./layout";
import { useSettingsStore } from "../../state/settingsStore";
import { pageSetupCommand } from "../../commands/layout/pageSetupCommand";
import { customPaperCommand } from "../../commands/layout/customPaperCommand";
import { CommandSession } from "../../commands/session";
import type { CommandDef } from "../../commands/types";

const settle = () => new Promise((r) => setTimeout(r, 0));

async function runScripted(drawing: Drawing, cmd: CommandDef, script: string[]) {
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  const running = session.run(cmd);
  for (const line of script) {
    await settle();
    session.submitText(line);
  }
  await settle();
  session.cancel();
  await running;
}

describe("custom paper sizes", () => {
  beforeEach(() => {
    useSettingsStore.getState().setDrafting({ customPaperSizes: [] });
    setCustomPaperSizes([]);
  });

  afterEach(() => {
    useSettingsStore.getState().setDrafting({ customPaperSizes: [] });
    setCustomPaperSizes([]);
  });

  it("merges valid custom stocks alongside PAPER_SIZES without allowing built-in overwrites", () => {
    useSettingsStore.getState().setDrafting({
      customPaperSizes: [
        { name: "ARCH-D", width: 10, height: 10, unit: "inches" },
        { name: "SuperB+", width: 19, height: 13, unit: "inches" },
        { name: "PosterA0+", width: 1200, height: 900, unit: "millimeters" },
        { name: "", width: 5, height: 5, unit: "inches" },
        { name: "BadDims", width: 0, height: 10, unit: "inches" },
      ],
    });

    expect(getCustomPaperSizes()).toEqual([
      { name: "SuperB+", width: 19, height: 13, unit: "inches" },
      { name: "PosterA0+", width: 1200, height: 900, unit: "millimeters" },
    ]);
    expect(allPaperNames()).toContain("SuperB+");
    expect(allPaperNames()).toContain("PosterA0+");
    expect(allPaperSizes()["ARCH-D"]).toEqual(PAPER_SIZES["ARCH-D"]);
    expect(paperStockByName("superb+")).toEqual({ size: { width: 19, height: 13 }, unit: "inches" });
  });

  it("lets PAPERSIZE add and remove custom paper sizes and makes them usable in PAGESETUP", async () => {
    const drawing = new Drawing("doc", "Test");
    const sheet = drawing.addLayout("Sheet1", PAPER_SIZES["ARCH-D"].size);
    drawing.setActiveSpace(sheet.id);

    await runScripted(drawing, customPaperCommand, ["Add", "ShopRoll", "42", "30", "Inches"]);
    expect(useSettingsStore.getState().drafting.customPaperSizes).toEqual([
      { name: "ShopRoll", width: 42, height: 30, unit: "inches" },
    ]);

    await runScripted(drawing, pageSetupCommand, ["ShopRoll", "Landscape"]);
    expect(drawing.layout(sheet.id)!.paper).toEqual({ width: 42, height: 30 });

    await runScripted(drawing, customPaperCommand, ["Remove", "ShopRoll"]);
    expect(useSettingsStore.getState().drafting.customPaperSizes).toEqual([]);
  });
});
