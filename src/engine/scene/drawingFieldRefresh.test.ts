import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import { PAPER_SIZES } from "./layout";
import { AUTOMATIC_KINDS, UNRESOLVED } from "./textFields";
import type { TextField, TextFieldKind } from "./textRuns";
import type { TextEntity } from "./entity";

/**
 * §8.2's field TRIGGER — **which fields move without being asked, and when.**
 *
 * ⚠⚠ Every case here exists to defend one sentence: *what a drafter SEES is
 * what PRINTS.* The rule (decided 2026-09-07, relayed by the PM) is that fields
 * re-evaluate on **OPEN** and on explicit **`UPDATEFIELD`**, and nowhere else —
 * because if plotting re-evaluated and the screen did not, the approved drawing
 * and the printed drawing would differ by design rather than by accident.
 */

const HELD = "held";

/** A text entity whose whole content is one field, showing a stale cached value. */
const fielded = (id: string, kind: TextFieldKind): TextEntity =>
  ({
    id,
    type: "text",
    layerId: "0",
    at: { x: 0, y: 0 },
    content: HELD,
    height: 10,
    rotation: 0,
    styleId: "s1",
    hAlign: "left",
    vAlign: "baseline",
    fields: [{ kind, from: 0, to: HELD.length }] satisfies TextField[],
  }) as unknown as TextEntity;

const drawingWith = (...kinds: TextFieldKind[]): Drawing => {
  const d = new Drawing("d", "D");
  kinds.forEach((k, i) => d.add(fielded(`t${i}`, k)));
  d.filePath = "/home/me/Dev/stair core.amdr";
  return d;
};

const textOf = (d: Drawing, id: string): string =>
  (d.get(id) as unknown as TextEntity).content;

describe("§8.2 fields refresh on OPEN, and the date does not", () => {
  it("an automatic pass updates the filename", () => {
    const d = drawingWith("filename");
    expect(d.refreshAllFields(new Date(2026, 8, 7), true)).toBe(true);
    expect(textOf(d, "t0")).toBe("stair core.amdr");
  });

  /**
   * ⚠⚠ **THE CENTRAL CASE.** A "drawn on" date that silently re-dated itself
   * every time the sheet was opened would tell the recipient something untrue
   * about when the work was done — so the most obvious field of the set is the
   * one excluded from the automatic pass. **The reference application exempts its date
   * field from `FIELDEVAL` for the same reason**, which says they met this hazard and
   * answered it the same way.
   */
  it("an automatic pass leaves a DATE exactly as it was", () => {
    const d = drawingWith("date");
    expect(d.refreshAllFields(new Date(2026, 8, 7), true)).toBe(false);
    expect(textOf(d, "t0")).toBe(HELD);
  });

  it("an EXPLICIT pass updates the date, because the drafter asked", () => {
    const d = drawingWith("date");
    expect(d.refreshAllFields(new Date(2026, 8, 7), false)).toBe(true);
    expect(textOf(d, "t0")).toBe("2026-09-07");
  });

  /**
   * ⚠ **Both directions in one drawing**, because the two above could each pass
   * against a pass that simply did nothing or did everything. Here one field
   * must move and the other must not, in the same call.
   */
  it("a mixed drawing moves the filename and holds the date", () => {
    const d = drawingWith("filename", "date");
    expect(d.refreshAllFields(new Date(2026, 8, 7), true)).toBe(true);
    expect(textOf(d, "t0")).toBe("stair core.amdr");
    expect(textOf(d, "t1")).toBe(HELD);
  });

  /**
   * ⚠ The `changed` return is what OPEN would use to decide whether anything
   * happened, so a pass that rewrites identical text must still report false —
   * otherwise opening an up-to-date drawing looks like an edit.
   */
  it("reports false when every field already holds its current value", () => {
    const d = drawingWith("filename");
    d.refreshAllFields(new Date(2026, 8, 7), true);
    expect(d.refreshAllFields(new Date(2026, 8, 7), true)).toBe(false);
  });

  /**
   * ⚠⚠ **Model space is index 0 and has no sheet**, so a sheet field there must
   * show UNRESOLVED rather than borrow the first layout's name. A pass that
   * built one context for the whole drawing would put "Sheet 1" on a model-space
   * note and look entirely plausible.
   */
  it("a sheet field is UNRESOLVED in model space and named on a layout", () => {
    const d = drawingWith("sheetName");
    d.addLayout("Plans", PAPER_SIZES["ARCH-D"].size);
    const sheet = d.layouts()[0]!;
    d.setActiveSpace(sheet.id);
    d.add(fielded("s0", "sheetName"));
    d.add(fielded("s1", "sheetNumber"));

    expect(d.refreshAllFields(new Date(2026, 8, 7), true)).toBe(true);
    expect(textOf(d, "t0")).toBe(UNRESOLVED);
    expect(textOf(d, "s0")).toBe("Plans");
    expect(textOf(d, "s1")).toBe("1");
  });

  /**
   * ⚠ The sheet NUMBER is 1-based over layouts, and `spaces()` puts model
   * space first — so the index and the number differ by exactly one. A pass
   * using the raw space index would number the first sheet 0 or the second 1,
   * both of which read as plausible off-by-ones on a title block.
   */
  it("numbers the SECOND sheet 2, not 1 and not 3", () => {
    const d = new Drawing("d", "D");
    d.filePath = "/tmp/x.amdr";
    d.addLayout("A", PAPER_SIZES["ARCH-D"].size);
    const second = d.addLayout("B", PAPER_SIZES["ARCH-D"].size);
    d.setActiveSpace(second.id);
    d.add(fielded("n", "sheetNumber"));
    d.refreshAllFields(new Date(2026, 8, 7), true);
    expect(textOf(d, "n")).toBe("2");
  });
});

/**
 * ⚠⚠ **`currentFieldContext` and `fieldRefreshes` must AGREE, and that is the
 * only thing worth testing about the extraction.** A field evaluated one way
 * when PLACED and another way when REFRESHED would read correctly at both
 * moments and differ between them — *the hardest kind of defect to notice,
 * because neither value is ever wrong at the instant you look at it.*
 */
describe("placing and refreshing resolve against the same context", () => {
  it("agrees on the sheet a field is placed on", () => {
    const d = new Drawing("d", "D");
    d.filePath = "/tmp/x.amdr";
    d.addLayout("A", PAPER_SIZES["ARCH-D"].size);
    const second = d.addLayout("B", PAPER_SIZES["ARCH-D"].size);
    d.setActiveSpace(second.id);

    const placed = d.currentFieldContext(new Date(2026, 8, 7));
    expect(placed.sheetName).toBe("B");
    expect(placed.sheetNumber).toBe(2);

    // The refresh path, reached through a real entity on that same sheet.
    d.add(fielded("n", "sheetNumber"));
    d.add(fielded("s", "sheetName"));
    d.refreshAllFields(new Date(2026, 8, 7), true);
    expect(textOf(d, "n")).toBe(String(placed.sheetNumber));
    expect(textOf(d, "s")).toBe(placed.sheetName);
  });

  /** ⚠ Model space has no sheet, and must not borrow the first layout's. */
  it("answers null for both in model space, even with sheets present", () => {
    const d = new Drawing("d", "D");
    d.addLayout("A", PAPER_SIZES["ARCH-D"].size);
    const ctx = d.currentFieldContext(new Date(2026, 8, 7));
    expect(ctx.sheetName).toBeNull();
    expect(ctx.sheetNumber).toBeNull();
  });

  /** ⚠ The file path is the drawing's own, not a second reading of it. */
  it("carries the drawing's own file path", () => {
    const d = new Drawing("d", "D");
    d.filePath = "/home/me/plan.amdr";
    expect(d.currentFieldContext(new Date(2026, 8, 7)).filePath).toBe("/home/me/plan.amdr");
  });
});

/**
 * ⚠⚠ **The set itself is asserted, not just its effects.** A kind added to
 * `TextFieldKind` later lands in one of these two lists by someone's choice; a
 * test that only exercised filename and date would let a new kind default into
 * the automatic set silently, which is the direction that costs the drafter.
 */
describe("AUTOMATIC_KINDS is the trigger rule, written down", () => {
  it("holds the file and sheet kinds and NOT the date", () => {
    expect([...AUTOMATIC_KINDS].sort()).toEqual(["filename", "sheetName", "sheetNumber"]);
    expect(AUTOMATIC_KINDS.has("date" as TextFieldKind)).toBe(false);
  });
});
