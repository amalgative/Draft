import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import {
  AUTO_RIBBON_LINES,
  BUTTON_GAP,
  BUTTON_PX,
  DEFAULT_SIDE_COLUMNS,
  LEGACY_SIDE_WIDTH,
  MAX_RIBBON_LINES,
  OVERFLOW_WIDTH,
  RIBBON_DOCKS,
  RIBBON_ICON_SIZES,
  SIDE_CHROME_PX,
  bodyExtent,
  columnsForWidth,
  effectiveLines,
  fitPanels,
  linesForDrag,
  linesToFit,
  maxLines,
  panelExtent,
  sideDockWidth,
  type MeasuredPanel,
} from "./ribbonLayout";

/**
 * Stacked lines (spec.md §11.3b) — requested 2026-10-07: *in a left or right dock,
 * dragging right/left to stack additional icons into view*, as
 * some 3D modellers do.
 *
 * Everything the handle does that is a DECISION is here, without a browser: the
 * column a width snaps to, the most the drawing can give up, and the count that
 * fits every panel. What is left in `Ribbon.tsx` is measuring and wiring, and
 * `ribbonDock.test.tsx` holds that half.
 */

// ⚠ `node:fs`, as `inlineZIndex.test.ts` reads it: a `?raw` glob of a STYLESHEET
// comes back empty under vitest's CSS handling, which made the drift check below
// vacuous on its first run — caught only because it asserts it read something.
const CSS = readFileSync("src/theme/tokens.css", "utf8") as string;

describe("⛔ a side dock is WHOLE COLUMNS wide", () => {
  it("⛔⛔ the width and the column count are inverses, at every size and scale", () => {
    for (const size of RIBBON_ICON_SIZES) {
      for (const scale of [1, 1.25, 0.9]) {
        for (let n = 1; n <= MAX_RIBBON_LINES; n++) {
          const w = sideDockWidth(n, size, scale);
          expect(columnsForWidth(w, size, scale), `${n} ${size} columns at ${scale}`).toBe(n);
        }
      }
    }
  });

  it("⚠ a strip one pixel short of a column holds one fewer — the floor is the point", () => {
    // ⚠ The test that can SEE a rounding mistake: `round` instead of `floor`
    // passes the inverse above and fails here, because half a column is not a
    // column a button can sit in.
    for (const size of RIBBON_ICON_SIZES) {
      const three = sideDockWidth(3, size);
      expect(columnsForWidth(three - 1, size), size).toBe(2);
      expect(columnsForWidth(three + BUTTON_PX[size] - 1, size), size).toBe(3);
    }
  });

  it("⚠ each column costs exactly one button and one gap", () => {
    for (const size of RIBBON_ICON_SIZES) {
      expect(sideDockWidth(4, size) - sideDockWidth(3, size)).toBe(BUTTON_PX[size] + BUTTON_GAP);
      expect(sideDockWidth(1, size)).toBe(BUTTON_PX[size] + SIDE_CHROME_PX);
    }
  });

  it("⚠ never fewer than one column, whatever it is asked", () => {
    expect(columnsForWidth(0, "medium")).toBe(1);
    expect(columnsForWidth(-50, "large")).toBe(1);
    expect(sideDockWidth(0, "small")).toBe(sideDockWidth(1, "small"));
  });

  it("⛔ larger icons mean fewer columns in the same width", () => {
    const w = 400;
    expect(columnsForWidth(w, "small")).toBeGreaterThan(columnsForWidth(w, "medium"));
    expect(columnsForWidth(w, "medium")).toBeGreaterThan(columnsForWidth(w, "large"));
    // The exact numbers, so a change to a button width is a decision here too.
    expect([columnsForWidth(w, "small"), columnsForWidth(w, "medium"), columnsForWidth(w, "large")]).toEqual([
      8, 6, 5,
    ]);
  });

  /**
   * ⛔⛔ **THE STRIP'S WIDTH IS COMPUTED FROM A COPY OF THE STYLESHEET'S BUTTON
   * WIDTHS**, and a copy is two places for one number. If they disagree the strip
   * is a few pixels too narrow and every panel wraps one column short of what
   * the drafter dragged — no error, just a handle that seems to skip.
   */
  it("⛔⛔ BUTTON_PX is the stylesheet's button width, size by size", () => {
    expect(CSS.length, "tokens.css was not read — the comparison below would be vacuous").toBeGreaterThan(1000);
    const width = (selector: string): number => {
      const at = CSS.indexOf(`${selector} {`);
      expect(at, `${selector} is not in tokens.css`).toBeGreaterThanOrEqual(0);
      const block = CSS.slice(at, CSS.indexOf("}", at));
      const m = /width:\s*calc\((\d+(?:\.\d+)?)px \* var\(--ui-scale\)\)/.exec(block);
      expect(m, `${selector} has no scaled width`).not.toBeNull();
      return Number(m![1]);
    };
    expect(width("\n.ribbon-btn")).toBe(BUTTON_PX.medium);
    expect(width(".ribbon.icons-small .ribbon-btn")).toBe(BUTTON_PX.small);
    expect(width(".ribbon.icons-large .ribbon-btn")).toBe(BUTTON_PX.large);
  });

  it("⚠ the stylesheet no longer fixes a side dock's width — the setting does", () => {
    const at = CSS.indexOf(".ribbon.dock-left,\n.ribbon.dock-right {");
    expect(at).toBeGreaterThanOrEqual(0);
    const block = CSS.slice(at, CSS.indexOf("}", at));
    expect(block, "a stylesheet width would fight the inline one only on the first frame").not.toMatch(
      /\bwidth:/,
    );
  });
});

describe("⛔ the default is the OLD CONTENT, so nothing moves the day this ships", () => {
  it("⛔⛔ the default columns are exactly what the old fixed 178px held", () => {
    for (const size of RIBBON_ICON_SIZES) {
      expect(DEFAULT_SIDE_COLUMNS[size], size).toBe(columnsForWidth(LEGACY_SIDE_WIDTH, size));
    }
    // ⚠ Stated, not only derived: three small, two of either larger size.
    expect(DEFAULT_SIDE_COLUMNS).toEqual({ small: 3, medium: 2, large: 2 });
  });

  it("⛔ nothing stored means the default for that dock and size", () => {
    for (const dock of RIBBON_DOCKS) {
      expect(AUTO_RIBBON_LINES[dock], dock).toBe(0);
    }
    expect(effectiveLines(0, "left", "small")).toBe(3);
    expect(effectiveLines(0, "right", "large")).toBe(2);
    expect(effectiveLines(0, "top", "large")).toBe(1);
    expect(effectiveLines(0, "bottom", "small")).toBe(1);
    expect(effectiveLines(undefined, "left", "medium")).toBe(2);
  });

  it("⚠ a hand-edited value is read defensively: rounded, floored at the default, capped", () => {
    expect(effectiveLines(3, "left", "medium")).toBe(3);
    expect(effectiveLines(2.6, "left", "medium")).toBe(3);
    expect(effectiveLines(-4, "left", "medium"), "below one is the default").toBe(2);
    expect(effectiveLines(Number.NaN, "top", "medium")).toBe(1);
    expect(effectiveLines(Number.POSITIVE_INFINITY, "top", "medium")).toBe(1);
    expect(effectiveLines(400, "right", "small")).toBe(MAX_RIBBON_LINES);
    expect(effectiveLines(4, "top", "small"), "rows are stored the same way").toBe(4);
  });
});

describe("⛔ the drag snaps to whole lines", () => {
  const pitch = BUTTON_PX.medium + BUTTON_GAP; // 59

  it("⛔ to the NEAREST line, so the handle is not sticky in one direction", () => {
    expect(linesForDrag(2, 0, pitch, 8)).toBe(2);
    expect(linesForDrag(2, 29, pitch, 8), "under half a column").toBe(2);
    expect(linesForDrag(2, 30, pitch, 8), "over half a column").toBe(3);
    expect(linesForDrag(2, 2 * pitch, pitch, 8)).toBe(4);
    expect(linesForDrag(3, -30, pitch, 8), "back over half a column").toBe(2);
    expect(linesForDrag(3, -29, pitch, 8)).toBe(3);
  });

  it("⛔ never below one column, never past the most the drawing affords", () => {
    expect(linesForDrag(2, -10 * pitch, pitch, 8)).toBe(1);
    expect(linesForDrag(2, 10 * pitch, pitch, 5)).toBe(5);
    expect(linesForDrag(2, 10 * pitch, pitch, 0), "a max under one is still one").toBe(1);
  });

  it("⚠ a pitch that measured nothing moves nothing rather than dividing by zero", () => {
    expect(linesForDrag(3, 500, 0, 8)).toBe(3);
    expect(linesForDrag(3, 500, Number.NaN, 8)).toBe(3);
  });
});

describe("⛔ the drawing keeps a minimum", () => {
  it("⛔⛔ the cap is the same whichever line count it is measured at", () => {
    // ⚠ The property that lets the shell re-measure on every resize without the
    // clamp feeding back into itself: a column added to the strip is a column
    // taken from the drawing, so measuring at 2 or at 5 must agree.
    const pitch = 59;
    const spareAt2 = 400;
    for (let n = 2; n <= 6; n++) {
      const spare = spareAt2 - (n - 2) * pitch;
      expect(maxLines(n, pitch, spare), `measured at ${n}`).toBe(maxLines(2, pitch, spareAt2));
    }
    expect(maxLines(2, pitch, spareAt2)).toBe(8);
  });

  it("⚠ a window too small for even the current count gives fewer, never under one", () => {
    expect(maxLines(4, 59, -59)).toBe(3);
    expect(maxLines(4, 59, -1)).toBe(3);
    expect(maxLines(2, 59, -10_000)).toBe(1);
  });

  it("⚠ and never past the hard ceiling, on any screen", () => {
    expect(maxLines(2, 59, 1_000_000)).toBe(MAX_RIBBON_LINES);
    expect(maxLines(2, 0, 100), "an unmeasured pitch is no limit of its own").toBe(MAX_RIBBON_LINES);
  });
});

describe("⛔ a panel gets SHORTER as lines are added", () => {
  it("stacks buttons `lines` to a line, each line as deep as its deepest button", () => {
    expect(bodyExtent([50, 50, 50, 50, 50], 1)).toBe(5 * 50 + 4);
    expect(bodyExtent([50, 50, 50, 50, 50], 2)).toBe(3 * 50 + 2);
    expect(bodyExtent([50, 50, 50, 50, 50], 5)).toBe(50);
    // ⚠ The deepest in each GROUP, in order — not the deepest overall times
    // the rows. A two-line label only deepens the row it is in.
    expect(bodyExtent([40, 62, 40, 40], 2)).toBe(62 + 40 + 1);
    expect(bodyExtent([], 3)).toBe(0);
  });

  it("⚠ a caption wider than the folded buttons is the floor across the top", () => {
    const p: MeasuredPanel = { fixed: 5, items: [58, 58, 58, 58], floor: 90 };
    expect(panelExtent(p, 1)).toBe(5 + 4 * 58 + 3);
    expect(panelExtent(p, 2)).toBe(5 + 2 * 58 + 1);
    expect(panelExtent(p, 4), "one column of buttons, but the caption is wider").toBe(5 + 90);
  });

  /**
   * ⛔⛔ The behaviour that was asked for, end to end through the overflow rule: as
   * the strip widens, the panels the `»` was holding come back out, and none
   * goes IN.
   */
  it("⛔⛔ overflow SHRINKS as the strip widens — monotone, and actually moving", () => {
    // Draw-tab-shaped: six, five, four, three and seven buttons, captions 20px.
    const panels: MeasuredPanel[] = [6, 5, 4, 3, 7].map((n) => ({
      fixed: 20 + 9,
      items: Array.from({ length: n }, (_, i) => (i % 3 === 0 ? 62 : 48)),
    }));
    const available = 700;
    const shownAt = (n: number) =>
      fitPanels(
        panels.map((p) => panelExtent(p, n) + 4),
        available,
        OVERFLOW_WIDTH,
      );
    let prev = -1;
    const seen: number[] = [];
    for (let n = 1; n <= 6; n++) {
      const s = shownAt(n);
      expect(s, `fewer panels at ${n} columns than at ${n - 1}`).toBeGreaterThanOrEqual(prev);
      prev = s;
      seen.push(s);
    }
    expect(seen[0], "the fixture must overflow at one column or it proves nothing").toBeLessThan(panels.length);
    expect(seen[seen.length - 1]).toBe(panels.length);
  });
});

describe("⛔ double-click fits every panel", () => {
  const panels: MeasuredPanel[] = [6, 5, 4].map((n) => ({
    fixed: 30,
    items: Array.from({ length: n }, () => 50),
  }));
  const at = (n: number) => panels.map((p) => panelExtent(p, n) + 4);
  const total = (n: number) => at(n).reduce((a, b) => a + b, 0);

  it("⛔ the FEWEST lines that show them all — the narrowest strip with no `»`", () => {
    // ⚠ Built from the sums so the fixture states its own boundary: at three
    // columns everything fits with a pixel to spare, and at two it does not.
    const available = total(3);
    expect(total(2)).toBeGreaterThan(available);
    expect(linesToFit(panels, available, 8, 4)).toBe(3);
    expect(linesToFit(panels, total(1), 8, 4), "already fits at one").toBe(1);
  });

  it("⚠ never past what the drawing affords", () => {
    expect(linesToFit(panels, total(3), 2, 4)).toBeLessThanOrEqual(2);
  });

  it("⚠ where nothing affordable fits them all, the fewest that show the MOST", () => {
    // Too short for all three at any count: two show from some count on, and a
    // wider strip after that costs the drawing and buys nothing.
    const available = at(6)[0]! + at(6)[1]! + OVERFLOW_WIDTH;
    const best = linesToFit(panels, available, 6, 4);
    const shown = (n: number) => fitPanels(at(n), available);
    expect(shown(best)).toBe(Math.max(...[1, 2, 3, 4, 5, 6].map(shown)));
    for (let n = 1; n < best; n++) expect(shown(n), `${n} already showed as many`).toBeLessThan(shown(best));
  });
});
