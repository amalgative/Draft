import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing, createDrawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { MODEL_SPACE, PAPER_SIZES } from "../../engine/scene/layout";
import { pt } from "../../engine/geometry/vec";
import { registry } from "../registry";
import { plotCommand } from "./plotCommand";
import { plotPreviewCommand } from "./plotPreviewCommand";
import { t } from "../../i18n/t";
import type { CommandDef } from "../types";

/**
 * Which space a plot is OF (spec.md §13.1a).
 *
 * ⚠ **`PLOT` used to REFUSE** a drawing with no sheet, with a message naming
 * `LAYOUT` as the fix; then it OFFERED to make one (`Fit` / `Blank`). Since
 * 2026-10-06 model space plots the MODEL (by ruling), so a drawing with no sheet
 * plots from where the drafter is, and the offer — unreachable once model space
 * stopped falling through to a sheet — was deleted with its strings. A new
 * DOCUMENT still starts with a sheet, which is the first block below.
 */

function harness(drawing = new Drawing("d1", "D")) {
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => log.push(t),
  });
  return { drawing, session, log };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function run(session: CommandSession, def: CommandDef, script: readonly string[]) {
  const running = session.run(def);
  for (const line of script) {
    await settle();
    session.submitText(line);
  }
  await settle();
  session.cancel();
  await running;
}

describe("a new DOCUMENT starts with a sheet", () => {
  it("has one at ARCH-D, with the model still current", () => {
    const d = createDrawing();
    const layouts = d.layouts();
    expect(layouts).toHaveLength(1);
    expect(layouts[0].paper).toEqual(PAPER_SIZES["ARCH-D"].size);
    // ⚠ The MODEL is where a drafter starts drawing. A new document that opened
    // on a blank sheet would be a document you have to leave before you can draw.
    expect(d.activeSpace).toBe(MODEL_SPACE);
  });

  it("⚠ is NOT modified by it, so a fresh drawing does not prompt to save", () => {
    // `addLayout` notifies, which sets the dirty flag — so without `markSaved`
    // every new drawing would claim unsaved changes before anybody touched it.
    expect(createDrawing().modified).toBe(false);
  });

  it("⚠ does NOT reach `new Drawing`, which is the structure the loader uses", () => {
    // The distinction the seam rests on: a sheet appearing in a loaded `.amdr`
    // or in a test fixture would be geometry nobody authored.
    expect(new Drawing("d9", "D").layouts()).toHaveLength(0);
  });
});

/**
 * ⚠⚠ **PLOT with no sheets, from model space, PLOTS THE MODEL now** (ruled
 * 2026-10-06 — model space has its own surface). The offer to make a sheet
 * (`Fit` / `Blank`) was the answer to not being able to print with no layout; plotting
 * the model is a better one, and from model space it is what PLOT does. The
 * offer itself was deleted (2026-10-06): nothing could reach it.
 */
describe("PLOT with no sheets at all", () => {
  it("⚠⚠ from model space it plots the MODEL — no sheet is made and none is offered", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine(drawing.nextId(), pt(0, 0), pt(480, 300), drawing.activeLayer));
    session.run(plotCommand);
    await settle();
    expect(session.prompt).toContain(t("modelPlot.prompt.area", { current: "Extents" }));
    session.cancel();
    await settle();
    expect(drawing.layouts()).toHaveLength(0);
  });
});

describe("what plotting is no longer blocked BY", () => {
  it("neither plot command carries an availability predicate any more", () => {
    // ⚠ The greyed-out menu item was the visible half of the dead end, and it
    // would now be a lie: there is no state in which plotting is unavailable.
    expect(registry.get("layout.plot")!.unavailable).toBeUndefined();
    expect(registry.get("layout.plotPreview")!.unavailable).toBeUndefined();
  });

  it("still plots the sheet you are ON when there are several", async () => {
    // ⚠ The active sheet is the SECOND one, deliberately. Made current the first,
    // "the sheet you are on" and "the first sheet" are the same layout and the
    // test cannot tell them apart — which is exactly what a mutation returning
    // `layouts[0]` survived on.
    const { drawing, session, log } = harness();
    drawing.addLayout("A1", PAPER_SIZES["ISO_A1"].size);
    const a3 = drawing.addLayout("A3", PAPER_SIZES["ISO_A3"].size);
    drawing.setActiveSpace(a3.id);
    await run(session, plotPreviewCommand, [""]);
    expect(log.join(" ")).toMatch(/"A3"/);
    expect(log.join(" ")).not.toMatch(/"A1"/);
  });

  it("⚠ from MODEL space it previews the model, not the first sheet (decided 2026-10-06)", async () => {
    const { drawing, session, log } = harness();
    drawing.addLayout("A1", PAPER_SIZES["ISO_A1"].size);
    drawing.addLayout("A3", PAPER_SIZES["ISO_A3"].size);
    expect(drawing.activeSpace).toBe(MODEL_SPACE);
    await run(session, plotPreviewCommand, [""]);
    expect(log.join(" ")).not.toMatch(/"A1"/);
    expect(log.join(" ")).toContain(t("layout.echo.previewing", { name: t("spaceTabs.model") }));
  });
});
