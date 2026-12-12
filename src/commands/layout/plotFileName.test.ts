import { describe, expect, test } from "vitest";
import { plotFileName } from "./writePlot";

/**
 * What a plotted PDF is called before the drafter renames it.
 *
 * ⚠⚠ **Seen on `:98` while driving something else**: the save dialog offered
 * **`Ruler check-Ruler check.pdf`**. The drawing is called "Ruler check" and so
 * is its only sheet — which is the ordinary case for a check sheet or a detail,
 * not an oddity of this fixture.
 *
 * ⚠ **A default a drafter retypes is worse than a blank one, because it looks
 * answered.** The same argument that moved the shipped title block's SCALE from
 * `1:48` to `1/4" = 1'-0"`.
 */

describe("one sheet", () => {
  test("⚠⚠ a drawing named after its sheet is not said twice", () => {
    expect(plotFileName("Ruler check", "Ruler check")).toBe("Ruler check.pdf");
  });

  test("⚠ and case does not smuggle the repeat back in", () => {
    // "Ruler check-RULER CHECK.pdf" is the same defect wearing a hat.
    expect(plotFileName("Ruler check", "RULER CHECK")).toBe("Ruler check.pdf");
    // ⚠ The DRAWING's spelling is the one offered — it is the name the drafter
    // gave the file, and the sheet is a part of it.
    expect(plotFileName("Ruler check", "ruler check")).toBe("Ruler check.pdf");
  });

  test("names that genuinely differ still say both", () => {
    // The case the dash exists for, and the one a bad fix would break.
    expect(plotFileName("Basement", "Sheet 2")).toBe("Basement-Sheet 2.pdf");
  });

  test("⚠ surrounding space is not a difference", () => {
    expect(plotFileName("  Plan  ", "Plan")).toBe("Plan.pdf");
  });
});

describe("⚠ a SET is named after the DRAWING", () => {
  test("not after whichever sheet the dialog was previewing", () => {
    // The name used to be built from the previewed sheet, so a forty-sheet issue
    // arrived called `Project-Sheet 3.pdf`. One file holding forty sheets is the
    // drawing.
    expect(plotFileName("Project", "Sheet 3", 40)).toBe("Project.pdf");
  });

  test("a set of one is still one sheet", () => {
    expect(plotFileName("Project", "Sheet 3", 1)).toBe("Project-Sheet 3.pdf");
  });
});

describe("⚠ nothing to go on", () => {
  test("an unnamed drawing falls back to the sheet", () => {
    expect(plotFileName("", "Sheet 1")).toBe("Sheet 1.pdf");
  });

  test("an unnamed sheet falls back to the drawing", () => {
    expect(plotFileName("Basement", "")).toBe("Basement.pdf");
  });

  test("⚠⚠ and neither still produces a NAME, not `.pdf`", () => {
    // A leading-dot filename is hidden on every unix, so the save dialog would
    // appear to offer nothing at all.
    expect(plotFileName("", "")).toBe("Plot.pdf");
    expect(plotFileName("   ", "  ")).toBe("Plot.pdf");
  });
});
