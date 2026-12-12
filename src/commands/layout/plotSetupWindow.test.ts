import { describe, expect, it } from "vitest";
import { planSet, type SheetPlan } from "./plotSet";
import { createDrawing, Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { PAPER_SIZES } from "../../engine/scene/layout";
import { pt } from "../../engine/geometry/vec";
import { serialize, deserialize } from "../../io/amdr";
import { PLOT_AREA_WINDOW } from "../../ui/common/PlotAreaControls";
import type { PlotSetup } from "../../ui/common/plotDialogModel";

/**
 * A page setup that names the picked WINDOW now carries its rectangle (decided
 * 2026-08-12).
 *
 * ⚠⚠ **It could name the window and not carry it.** The rectangle was dragged
 * on the picture and was never part of the record, so re-running a windowed
 * check plot as part of a set fell back to the WHOLE SHEET — a different
 * drawing on the paper. It said so out loud, which is the only reason this was
 * a known gap rather than a silent one, and a drafter who had set up a cropped
 * detail plot could not issue it in a set at all.
 *
 * ⚠ **PAPER coordinates**, chosen over dropping the window when the
 * sheet is re-sized: the rectangle is a region of the PAGE, so geometry moving
 * underneath it leaves the window where it is. It is also what makes a NAMED
 * setup usable across a set — the same page region on every sheet that issues
 * under it, which is what the reference application stores.
 */

/**
 * ⚠ `unit` is IDENTITY and `unitName` is DISPLAY — one field until
 * 2026-08-28, when a French dialog was found saying "9 inches". The two
 * carry the same text HERE only because these fixtures predate the split
 * and every assertion below was written against the token.
 */
const BASE = { pointsPerPaperUnit: 72, unit: "inches", unitName: "inches" };

const setup = (over: Partial<PlotSetup> & { name: string }): PlotSetup => ({
  paperIs: "plot",
  scaleMode: { kind: "actual" },
  areaId: "sheet",
  monochrome: false,
  ...over,
});

function plansOf(result: ReturnType<typeof planSet>): SheetPlan[] {
  if ("error" in result) throw new Error(`the set was refused: ${result.error}`);
  return result.plans;
}

/** One ARCH-D sheet with something on it, issuing under `name`. */
function sheetIssuingUnder(d: Drawing, name: string) {
  const sheet = d.addLayout("A-101", PAPER_SIZES["ARCH-D"].size, "L:a");
  d.setActiveSpace(sheet.id);
  d.add(makeLine(d.nextId(), pt(2, 2), pt(10, 8), d.activeLayer));
  sheet.pageSetup = name;
  return sheet;
}

describe("a saved window is reproduced by a set", () => {
  it("⚠⚠ plots the stored rectangle instead of falling back to the sheet", () => {
    const d = createDrawing();
    d.savePageSetup(
      setup({
        name: "Detail crop",
        areaId: PLOT_AREA_WINDOW,
        window: { minX: 3, minY: 4, maxX: 9, maxY: 8 },
      }),
    );
    const sheet = sheetIssuingUnder(d, "Detail crop");

    // ⚠ THIS sheet, not `d.layouts()` — `createDrawing()` already has one at
    // `layout:1`, and it issues under no setup at all, so plans[0] was it.
    const [plan] = plansOf(planSet(d, [sheet], BASE));
    // The plotted PAGE is the window — 6 × 4 in, not the ARCH-D sheet's 36 × 24.
    expect(plan.options.window).toEqual({ min: { x: 3, y: 4 }, max: { x: 9, y: 8 } });
    expect(plan.note, "it fell back and said so").toBeUndefined();
  });

  it("⚠ still falls back AND SAYS SO for a setup written before the field", () => {
    // The note is not dead code. Every setup saved before 2026-08-12 names the
    // window and has no rectangle, and a sheet that silently plots whole when a
    // crop was asked for is the failure it exists to prevent.
    const d = createDrawing();
    d.savePageSetup(setup({ name: "Old crop", areaId: PLOT_AREA_WINDOW }));
    const sheet = sheetIssuingUnder(d, "Old crop");

    const [plan] = plansOf(planSet(d, [sheet], BASE));
    expect(plan.options.window, "a rectangle was invented from nothing").toBeUndefined();
    expect(plan.note).toMatch(/whole sheet was plotted/);
  });

  it("⚠⚠ survives the .amdr round trip, through adoptFrom", () => {
    // The seam this repo's load defects live in. A field the writer keeps and
    // the reader drops looks perfect in the process that saved it.
    const d = createDrawing();
    d.savePageSetup(
      setup({
        name: "Detail crop",
        areaId: PLOT_AREA_WINDOW,
        window: { minX: 3, minY: 4, maxX: 9, maxY: 8 },
      }),
    );
    sheetIssuingUnder(d, "Detail crop");

    const reopened = new Drawing("r", "R");
    reopened.adoptFrom(deserialize(JSON.parse(JSON.stringify(serialize(d))), "r").drawing);

    const back = reopened.pageSetups().find((s) => s.name === "Detail crop");
    expect(back?.window, "the window did not survive the file").toEqual({
      minX: 3,
      minY: 4,
      maxX: 9,
      maxY: 8,
    });

    // And it still plots as a window after the trip, which is the thing that
    // actually matters — the field surviving is only the means.
    const back2 = reopened.layouts().find((l) => l.name === "A-101")!;
    const [plan] = plansOf(planSet(reopened, [back2], BASE));
    expect(plan.options.window).toEqual({ min: { x: 3, y: 4 }, max: { x: 9, y: 8 } });
    expect(plan.note).toBeUndefined();
  });
});
