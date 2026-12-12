import { plotModelText } from "../plotModelText";
import { describe, expect, it } from "vitest";
import { CENTERED } from "./plotCamera";
import {
  DEFAULT_SCALE_MODE,
  describeOutputScale,
  describeSetup,
  findSetup,
  outputScaleFor,
  outputScaleProblem,
  parsePageRange,
  setupNameRefusal,
  type PaperSize,
  type PlotPage,
  type PlotSetup,
  plotOffsetProblem,
} from "./plotDialogModel";

/**
 * The plot dialog's rules (`PLOT_SESSION_PROMPT.md` (removed 2026-10-27; in git history)).
 *
 * ⚠⚠ **The claim under test is a DRAFTING one, not a code one.** An AEC drawing
 * is measured off the paper: a print that has been silently rescaled still looks
 * right, and a takeoff done off it is wrong by a percentage nobody can see. Most
 * of this file is about refusing to be quietly wrong rather than about producing
 * a number.
 */

const ARCH_D: PlotPage = { id: "s1", label: "Sheet 1", width: 36, height: 24, unit: "inches", unitName: "inches" };
const ARCH_D_PAPER: PaperSize = { width: 36, height: 24, unit: "inches", unitName: "inches" };
const A4_PAPER: PaperSize = { width: 11.69, height: 8.27, unit: "inches", unitName: "inches" };

describe("actual size", () => {
  it("⚠⚠ is the DEFAULT, and nothing else may be", () => {
    // The single most important line in this file. A dialog that opens on Fit
    // rescales every sheet a drafter prints without ever saying so.
    expect(DEFAULT_SCALE_MODE).toEqual({ kind: "actual" });
    expect(outputScaleFor(ARCH_D, ARCH_D_PAPER).factor).toBe(1);
    expect(outputScaleFor(ARCH_D, ARCH_D_PAPER).exact).toBe(true);
  });

  it("⚠⚠ a sheet too big for the paper REFUSES rather than shrinking", () => {
    const why = outputScaleProblem(ARCH_D, A4_PAPER, DEFAULT_SCALE_MODE, plotModelText());
    expect(why, "an ARCH-D sheet silently fitted onto A4").not.toBeNull();
    expect(why).toContain("does not fit");
    // ⚠ And it says what Fit would cost, because that is the choice being made.
    expect(why).toContain("NOT be actual size");
  });

  it("⚠ but the same sheet on its own paper is fine", () => {
    // The guard against 'fixing' the above by refusing everything.
    expect(outputScaleProblem(ARCH_D, ARCH_D_PAPER, DEFAULT_SCALE_MODE, plotModelText())).toBeNull();
  });

  it("⚠⚠ mismatched UNITS are refused, not compared as bare numbers", () => {
    /**
     * 297 against 24 makes an A3 sheet look eleven times too big for ARCH-C —
     * and in the other direction makes something enormous look like it fits.
     * Either way the number is arithmetic on two different quantities, which is
     * the shape of defect this repo's screen-vs-plot audit was made of.
     */
    const metric: PlotPage = { ...ARCH_D, width: 420, height: 297, unit: "millimeters", unitName: "millimeters" };
    const why = outputScaleProblem(metric, ARCH_D_PAPER, DEFAULT_SCALE_MODE, plotModelText());
    expect(why, "millimetres were compared against inches").not.toBeNull();
    expect(why).toContain("millimeters");
    expect(why).toContain("inches");
  });
});

describe("fit", () => {
  const fit = { kind: "fit" } as const;

  it("⚠ shrinks to the limiting axis, and says it is not actual size", () => {
    const scale = outputScaleFor(ARCH_D, A4_PAPER, fit);
    expect(scale.fits).toBe(true);
    expect(scale.exact, "a fitted plot claimed to be actual size").toBe(false);
    // 11.69/36 is the tighter of the two ratios.
    expect(scale.factor).toBeCloseTo(11.69 / 36, 10);
  });

  it("⚠⚠ NEVER enlarges", () => {
    // A small sheet blown up to fill big paper is not what anyone means by fit,
    // and it would make a check plot measure LARGER than the drawing.
    const small: PlotPage = { ...ARCH_D, width: 6, height: 4 };
    expect(outputScaleFor(small, ARCH_D_PAPER, fit).factor).toBe(1);
  });

  it("⚠ a sheet that already fits is left alone rather than nudged", () => {
    expect(outputScaleFor(ARCH_D, ARCH_D_PAPER, fit).factor).toBe(1);
    expect(outputScaleFor(ARCH_D, ARCH_D_PAPER, fit).exact).toBe(true);
  });
});

describe("a custom factor", () => {
  it("⚠⚠ of exactly 1 IS actual size", () => {
    // Not `mode.kind === "actual"`: a drafter who types 1 has asked for a
    // dimensionally exact plot and must not be told otherwise.
    const scale = outputScaleFor(ARCH_D, ARCH_D_PAPER, { kind: "custom", factor: 1 });
    expect(scale.exact).toBe(true);
    expect(describeOutputScale(scale, plotModelText())).toContain("actual size");
  });

  it("⚠ zero or negative is refused", () => {
    for (const factor of [0, -1]) {
      expect(outputScaleProblem(ARCH_D, ARCH_D_PAPER, { kind: "custom", factor }, plotModelText())).not.toBeNull();
    }
  });

  it("⚠ one that does not fit is refused like any other", () => {
    expect(
      outputScaleProblem(ARCH_D, ARCH_D_PAPER, { kind: "custom", factor: 2 }, plotModelText()),
      "a 2× plot ran off the paper without a word",
    ).not.toBeNull();
  });
});

describe("saying the number", () => {
  it("⚠⚠ actual size says so in WORDS as well as figures", () => {
    // `1:1.06` at a glance is `1:1`. The words are what stop a rescaled plot
    // passing for an exact one.
    expect(describeOutputScale({ factor: 1, fits: true, exact: true }, plotModelText())).toBe("1:1 (actual size)");
  });

  it("⚠⚠ and anything else says it is NOT", () => {
    expect(describeOutputScale({ factor: 0.5, fits: true, exact: false }, plotModelText())).toContain(
      "NOT actual size",
    );
    expect(describeOutputScale({ factor: 2, fits: true, exact: false }, plotModelText())).toContain(
      "NOT actual size",
    );
  });

  it("⚠ reads as 1:n when shrunk and n:1 when enlarged", () => {
    expect(describeOutputScale({ factor: 0.25, fits: true, exact: false }, plotModelText())).toContain("1:4");
    expect(describeOutputScale({ factor: 4, fits: true, exact: false }, plotModelText())).toContain("4:1");
  });
});

/**
 * ⚠⚠ **An off-by-one here prints the WRONG SHEET**, and nobody finds out until
 * it is on paper in somebody's hand. That is why this is a pure rule with its
 * own tests rather than a few lines inside a component.
 */
describe("page ranges", () => {
  const pagesOf = (text: string, total = 12) => {
    const r = parsePageRange(text, total, plotModelText());
    if ("error" in r) throw new Error(`unexpected refusal: ${r.error}`);
    return r.pages;
  };
  const errorOf = (text: string, total = 12) => {
    const r = parsePageRange(text, total, plotModelText());
    return "error" in r ? r.error : null;
  };

  it("⚠ empty means EVERY sheet, which is what a blank box means to everyone", () => {
    expect(pagesOf("")).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(pagesOf("   ")).toHaveLength(12);
  });

  it("⚠⚠ the documented example, exactly", () => {
    expect(pagesOf("1-3,7,12-")).toEqual([1, 2, 3, 7, 12]);
  });

  it("⚠ an open start means from the first", () => {
    expect(pagesOf("-3")).toEqual([1, 2, 3]);
  });

  it("⚠ a single sheet is a range of one", () => {
    expect(pagesOf("7")).toEqual([7]);
  });

  it("⚠ whitespace around the parts is a typing habit, not an error", () => {
    expect(pagesOf(" 1 - 2 , 5 ")).toEqual([1, 2, 5]);
  });

  it("⚠⚠ duplicates are KEPT, in the order asked for", () => {
    // A drafter who typed a sheet twice meant it. Deduplicating hands back a
    // stack that does not match what they asked for, and they find out at the
    // printer.
    expect(pagesOf("3,1,3")).toEqual([3, 1, 3]);
  });

  it("⚠⚠ a sheet that does not exist is refused, not clamped", () => {
    // Clamping prints SOMETHING, which reads as success.
    expect(errorOf("13", 12)).toContain("does not exist");
    expect(errorOf("1-13", 12)).toContain("outside");
  });

  it("⚠⚠ a backwards range is refused rather than reversed", () => {
    // `7-3` is a typo far more often than a request, and three sheets silently
    // in reverse is not visible until the stack is in a hand.
    expect(errorOf("7-3")).toContain("backwards");
  });

  it("⚠ nonsense is refused with the part that was nonsense", () => {
    expect(errorOf("1,,3")).toContain("empty range");
    expect(errorOf("one")).toContain("not a sheet number");
    expect(errorOf("1.5")).toContain("not a sheet number");
    expect(errorOf("0")).toContain("does not exist");
    // ⚠ `1e3` parses as 1000 through `Number` and must not.
    expect(errorOf("1e3")).toContain("not a sheet number");
  });

  it("⚠ no sheets at all is said plainly rather than returning an empty list", () => {
    expect(errorOf("1", 0)).toContain("no sheets");
  });
});

describe("named page setups", () => {
  const setup = (name: string, over: Partial<PlotSetup> = {}): PlotSetup => ({
    name,
    paperIs: "plot",
    scaleMode: { kind: "actual" },
    areaId: "sheet",
    monochrome: false,
    ...over,
  });

  it("refuses a blank name, and a name already taken", () => {
    const existing = [setup("Issue set")];
    expect(setupNameRefusal(existing, "  ", plotModelText())).toMatch(/needs a name/);
    expect(setupNameRefusal(existing, "Half size", plotModelText())).toBeNull();
    expect(setupNameRefusal(existing, "Issue set", plotModelText())).toMatch(/already exists/);
  });

  it("⚠ tells the same name apart from itself in another case", () => {
    // Two entries a drafter cannot distinguish is a list where the one they get
    // is whichever the sort put first.
    const existing = [setup("Issue set")];
    expect(setupNameRefusal(existing, "ISSUE SET", plotModelText())).toMatch(/already exists/);
    expect(findSetup(existing, "issue SET")?.name).toBe("Issue set");
    expect(findSetup(existing, undefined)).toBeUndefined();
    expect(findSetup(existing, "nothing like it")).toBeUndefined();
  });

  it("⚠⚠ says in the LIST when a setup is not actual size", () => {
    // A setup is applied without opening what is inside it, so the warning has
    // to be where it is chosen rather than after it has printed.
    expect(describeSetup(setup("Issue"), "the sheet", plotModelText())).toBe("the sheet, actual size.");
    expect(describeSetup(setup("Issue", { paperName: "ARCH-A" }), "the sheet", plotModelText())).toBe("ARCH-A, actual size.");
    expect(describeSetup(setup("Check", { paperName: "ARCH-A", scaleMode: { kind: "fit" } }), "the sheet", plotModelText())).toMatch(
      /NOT to scale/,
    );
    expect(
      describeSetup(setup("Half", { scaleMode: { kind: "custom", factor: 0.5 }, monochrome: true }), "the sheet", plotModelText()),
    ).toBe("the sheet, 0.5× — NOT actual size, monochrome.");
  });

  it("⚠⚠ a setup that RE-SIZES the sheet says so before it is picked", () => {
    /**
     * The two readings of one paper name do opposite things and look identical
     * in a list. A setup that makes the sheet ARCH-A and one that plots a
     * check onto ARCH-A are a re-sheeting and a check plot; a drafter who
     * cannot tell them apart from the list picks the wrong one eventually, and
     * finds out when their title block is hanging off the page.
     */
    expect(describeSetup(setup("Issue", { paperIs: "sheet", paperName: "ARCH-A" }), "the sheet", plotModelText())).toBe(
      "Makes the sheet ARCH-A.",
    );
    expect(describeSetup(setup("Check", { paperIs: "plot", paperName: "ARCH-A" }), "the sheet", plotModelText())).toBe(
      "ARCH-A, actual size.",
    );
    // A sheet setup with no named paper leaves the size alone — what a sheet
    // drawn at a size no paper is named for gets.
    expect(describeSetup(setup("Issue", { paperIs: "sheet" }), "the sheet", plotModelText())).toBe("the sheet at its own size.");
  });

  it("the host's own word for its whole page is used, not Draft's", () => {
    // The Editor says "page" where Draft says "sheet"; neither is in the model.
    expect(describeSetup(setup("Issue"), "this page", plotModelText())).toBe("this page, actual size.");
  });
});

describe("Plot offset — an offset that crops SAYS so (added 2026-08-12)", () => {
  const sheet = { id: "s", label: "Sheet 1", width: 12, height: 8, unit: "inches", unitName: "inches" };
  const paper = { width: 12, height: 9, unit: "inches", unitName: "inches" };

  it("centred is never refused — it cannot push anything off", () => {
    expect(plotOffsetProblem(sheet, paper, CENTERED, DEFAULT_SCALE_MODE, plotModelText())).toBeNull();
    // ⚠ Even for a sheet too big for its paper: that is `outputScaleProblem`'s
    // to refuse, and saying it twice in two wordings names neither fault.
    const big = { ...sheet, width: 99, height: 99 };
    expect(plotOffsetProblem(big, paper, CENTERED, DEFAULT_SCALE_MODE, plotModelText())).toBeNull();
  });

  it("an offset that keeps the plot on the paper is fine", () => {
    // 12 × 8 on 12 × 9 leaves exactly one inch of headroom in Y and none in X.
    expect(
      plotOffsetProblem(sheet, paper, { centered: false, offsetX: 0, offsetY: 1 }, DEFAULT_SCALE_MODE, plotModelText()),
    ).toBeNull();
  });

  it("⚠ off the right, and it says by how much and in what unit", () => {
    const problem = plotOffsetProblem(sheet, paper, {
      centered: false,
      offsetX: 0.5,
      offsetY: 0,
    }, DEFAULT_SCALE_MODE, plotModelText());
    expect(problem).toContain("0.5 inches off the right");
    expect(problem).toContain("CROPPED");
  });

  it("⚠ ONE unit agrees in number — '1 inches' was on screen", () => {
    // Found by DRIVING, not by a test: every assertion here was about the
    // number and the edge, and the sentence between them said "1 inches".
    const problem = plotOffsetProblem(sheet, paper, {
      centered: false,
      offsetX: 0,
      offsetY: 2,
    }, DEFAULT_SCALE_MODE, plotModelText());
    expect(problem).toContain("1 inch off the top");
    expect(problem).not.toContain("1 inches");
    // ⚠ And the plural is untouched — a rule that dropped a trailing "s" would
    // turn "inches" into "inche".
    expect(
      plotOffsetProblem(sheet, paper, { centered: false, offsetX: 0, offsetY: 3 }, DEFAULT_SCALE_MODE, plotModelText()),
    ).toContain("2 inches off the top");
  });

  it("⚠ an unknown unit keeps the name the host gave it", () => {
    // The unit is an opaque display string. Anything not in the map is left
    // exactly as it arrived rather than mangled by a guess.
    const odd = { width: 12, height: 9, unit: "cubits", unitName: "cubits" };
    const oddSheet = { ...sheet, unit: "cubits", unitName: "cubits" };
    expect(
      plotOffsetProblem(oddSheet, odd, { centered: false, offsetX: 1, offsetY: 0 }, DEFAULT_SCALE_MODE, plotModelText()),
    ).toContain("1 cubits off the right");
  });

  it("⚠ off the top too, and BOTH are named in one sentence", () => {
    // A drafter told about one edge fixes it and meets the other; naming both
    // is the difference between one correction and two.
    const problem = plotOffsetProblem(sheet, paper, {
      centered: false,
      offsetX: 1,
      offsetY: 2,
    }, DEFAULT_SCALE_MODE, plotModelText());
    expect(problem).toContain("off the right");
    expect(problem).toContain("off the top");
  });

  it("⚠ a NEGATIVE offset is refused for OVERFLOWING, not for its sign", () => {
    // Off the left is a real fault and says so...
    expect(
      plotOffsetProblem(sheet, paper, { centered: false, offsetX: -0.25, offsetY: 0 }, DEFAULT_SCALE_MODE, plotModelText()),
    ).toContain("0.25 inches off the left");
    // ...but a negative that stays on the paper is a legitimate request, and
    // there is nothing here that can be negative and on the paper at once, so
    // the claim is made where it can be: Y has an inch of headroom.
    expect(
      plotOffsetProblem(sheet, paper, { centered: false, offsetX: 0, offsetY: 0.5 }, DEFAULT_SCALE_MODE, plotModelText()),
    ).toBeNull();
  });

  it("⚠ it measures the SCALED size, not the sheet's", () => {
    // A sheet that overflows at actual size fits at half, and an offset refusal
    // computed off the unscaled sheet would refuse a plot that is fine.
    const wide = { ...sheet, width: 20, height: 8 };
    const half = { kind: "custom", factor: 0.5 } as const;
    expect(
      plotOffsetProblem(wide, paper, { centered: false, offsetX: 1, offsetY: 0 }, half, plotModelText()),
    ).toBeNull();
    // At actual size the same offset is well off the paper.
    expect(
      plotOffsetProblem(wide, paper, { centered: false, offsetX: 1, offsetY: 0 }, DEFAULT_SCALE_MODE, plotModelText()),
    ).toContain("off the right");
  });

  it("⚠ a NaN offset is refused as a number, not as a size", () => {
    // An empty box is `NaN` on its way to being a number and reaches here; the
    // arithmetic below would compare NaN and report nothing at all.
    expect(
      plotOffsetProblem(sheet, paper, { centered: false, offsetX: Number.NaN, offsetY: 0 }, DEFAULT_SCALE_MODE, plotModelText()),
    ).toBe("A plot offset has to be a number.");
  });

  it("⚠ mismatched units are left to `outputScaleProblem`", () => {
    // Comparing 297 millimetres to 12 inches as bare numbers is how an A3 sheet
    // looks eleven times too big. One refusal for one fault.
    const metric = { ...sheet, unit: "millimetres", unitName: "millimetres" };
    expect(
      plotOffsetProblem(metric, paper, { centered: false, offsetX: 99, offsetY: 99 }, DEFAULT_SCALE_MODE, plotModelText()),
    ).toBeNull();
    expect(outputScaleProblem(metric, paper, DEFAULT_SCALE_MODE, plotModelText())).toContain("Convert one before plotting");
  });
});
