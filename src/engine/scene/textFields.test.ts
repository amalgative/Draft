import { describe, expect, it } from "vitest";
import { evaluateField, refreshFields, UNRESOLVED, type FieldContext } from "./textFields";

const ctx = (over: Partial<FieldContext> = {}): FieldContext => ({
  now: new Date(2026, 8, 7, 14, 30),
  filePath: "/home/me/Dev/stair core.amdr",
  sheetName: "Sheet 1",
  sheetNumber: 1,
  ...over,
});

/**
 * ⚠⚠ **A FIELD'S TEXT IS PART OF THE DRAWING**, so every case here is really
 * asking the same question: *does this render the same for the person who saved
 * it and the person who opens it?*
 */
describe("§8.2's fields resolve to text", () => {
  it("a date renders YYYY-MM-DD, zero-padded", () => {
    expect(evaluateField("date", ctx())).toBe("2026-09-07");
    expect(evaluateField("date", ctx({ now: new Date(2026, 0, 1) }))).toBe("2026-01-01");
  });

  /**
   * ⚠⚠ **THE CASE THAT DECIDED THE IMPLEMENTATION, and my first version of it
   * could not fail.** `toISOString().slice(0, 10)` is the obvious way to get
   * `YYYY-MM-DD` and it converts to UTC first — so a drafter east of Greenwich
   * saving in the morning gets **yesterday's date on their own title block**.
   *
   * ⛔ The first test here was a double negative that asserted nothing, and a
   * mutant swapping the local getters for `toISOString` **survived**. *The
   * fixture could not distinguish them, because on this machine the time I
   * picked happened to fall on the same UTC day.*
   *
   * ⚠⚠ **BOTH ENDS OF THE DAY, because one fixture cannot cover every zone.**
   * Just after midnight differs from UTC everywhere EAST of Greenwich; just
   * before midnight differs everywhere WEST. Together they distinguish the two
   * implementations on any machine with a non-zero offset — *and on a machine
   * running exactly UTC the two programs are identical and nothing here can
   * fail, which is a fact about that machine rather than a gap in the test.*
   */
  it("⚠⚠ neither end of the day drifts to the UTC date", () => {
    const early = new Date(2026, 8, 7, 0, 30);
    const late = new Date(2026, 8, 7, 23, 30);
    expect(evaluateField("date", ctx({ now: early }))).toBe("2026-09-07");
    expect(evaluateField("date", ctx({ now: late }))).toBe("2026-09-07");

    // ⚠ Non-vacuity, reported rather than assumed: unless this machine is on
    // UTC, one of those two genuinely disagrees with the naive implementation.
    const offset = early.getTimezoneOffset();
    const drifts =
      early.toISOString().slice(0, 10) !== "2026-09-07" ||
      late.toISOString().slice(0, 10) !== "2026-09-07";
    expect(
      drifts || offset === 0,
      "neither end drifted and this machine is not on UTC — the fixture has stopped distinguishing",
    ).toBe(true);
  });

  it("a filename is the basename, not the path", () => {
    expect(evaluateField("filename", ctx())).toBe("stair core.amdr");
  });

  /**
   * ⚠ **BOTH separators, and this is not hypothetical.** A drawing saved on
   * Windows carries backslashes in its path; splitting on `/` alone would render
   * the entire path into a title block.
   */
  it("⚠ a Windows path yields its basename too", () => {
    expect(evaluateField("filename", ctx({ filePath: String.raw`C:\Jobs\8800\bed.amdr` }))).toBe(
      "bed.amdr",
    );
  });

  it("a sheet's name and number render as themselves", () => {
    expect(evaluateField("sheetName", ctx())).toBe("Sheet 1");
    expect(evaluateField("sheetNumber", ctx({ sheetNumber: 12 }))).toBe("12");
  });

  /**
   * ⚠⚠ **BLANK IS THE WRONG ANSWER, and every one of these would render as
   * nothing.** A field that cannot answer must say so where it stands: on a
   * title block, a silent blank is what a plotter prints, and the drafter has no
   * way to tell a field from a typo.
   */
  describe("⚠⚠ a field that cannot answer says so", () => {
    it("an unsaved drawing has no filename", () => {
      expect(evaluateField("filename", ctx({ filePath: null }))).toBe(UNRESOLVED);
    });

    it("⚠ and a path ending in a separator has no basename either", () => {
      expect(evaluateField("filename", ctx({ filePath: "/home/me/" }))).toBe(UNRESOLVED);
    });

    it("model space has no sheet", () => {
      expect(evaluateField("sheetName", ctx({ sheetName: null }))).toBe(UNRESOLVED);
      expect(evaluateField("sheetNumber", ctx({ sheetNumber: null }))).toBe(UNRESOLVED);
    });

    /** ⚠ An EMPTY name is not a missing one, and still renders as nothing. */
    it("⚠ a sheet whose name was cleared is unresolved, not blank", () => {
      expect(evaluateField("sheetName", ctx({ sheetName: "" }))).toBe(UNRESOLVED);
    });

    /**
     * ⚠⚠ **Sheet ZERO is not "no sheet".** `sheetNumber: 0` is falsy, and a
     * `!ctx.sheetNumber` test would render `####` for it — the classic
     * zero-versus-absent confusion, which `null` is checked for explicitly to
     * avoid.
     */
    it("⚠⚠ sheet 0 renders as 0, not as unresolved", () => {
      expect(evaluateField("sheetNumber", ctx({ sheetNumber: 0 }))).toBe("0");
    });
  });
});

/**
 * ⚠⚠ **RE-EVALUATION, which is where a field stops being a data structure and
 * starts being able to corrupt a drawing.**
 */
describe("⚠⚠ refreshFields rewrites the text and carries the formatting", () => {
  const base = {
    content: "Sheet 1 of 12",
    fields: [{ from: 6, to: 7, kind: "sheetNumber" as const }],
    runs: [{ from: 0, to: 5, bold: true }],
  };
  const at = (over: Partial<FieldContext> = {}): FieldContext => ({
    now: new Date(2026, 8, 7),
    filePath: "/x/plan.amdr",
    sheetName: "Sheet 1",
    sheetNumber: 1,
    ...over,
  });

  /**
   * ⚠⚠ **THE SAME OBJECT BACK when nothing changed.** A field re-evaluating to
   * what it already said must not mark a drawing modified — otherwise merely
   * opening a file dirties it, and the drafter is asked to save a drawing they
   * did not edit.
   */
  it("⚠⚠ returns the SAME object when every field is unchanged", () => {
    expect(refreshFields(base, at())).toBe(base);
  });

  it("a longer value rewrites the content and moves the field", () => {
    const r = refreshFields(base, at({ sheetNumber: 10 }));
    expect(r.content).toBe("Sheet 10 of 12");
    expect(r.fields).toEqual([{ from: 6, to: 8, kind: "sheetNumber" }]);
  });

  it("⚠ formatting before the field is untouched", () => {
    const r = refreshFields(base, at({ sheetNumber: 10 }));
    expect(r.runs).toEqual([{ from: 0, to: 5, bold: true }]);
  });

  /**
   * ⚠⚠ **TWO FIELDS, AND THE SPLICE ORDER IS THE TEST.** Each rewrite shifts
   * every offset after it, so walking forwards would apply the second field's
   * splice at a stale position — the classic, and it corrupts the text rather
   * than merely misplacing a format.
   */
  it("⚠⚠ two fields both land, and the earlier one does not displace the later", () => {
    const two = {
      content: "A of B",
      fields: [
        { from: 0, to: 1, kind: "sheetNumber" as const },
        { from: 5, to: 6, kind: "sheetName" as const },
      ],
      runs: [],
    };
    const r = refreshFields(two, at({ sheetNumber: 100, sheetName: "Ground" }));
    expect(r.content).toBe("100 of Ground");
    expect(r.fields).toEqual([
      { from: 0, to: 3, kind: "sheetNumber" },
      { from: 7, to: 13, kind: "sheetName" },
    ]);
  });

  /** ⚠ A field that shortens is the same operation with a negative delta. */
  it("⚠ a value that gets SHORTER works too", () => {
    const long = {
      content: "Sheet 100 of 12",
      fields: [{ from: 6, to: 9, kind: "sheetNumber" as const }],
      runs: [{ from: 10, to: 15, italic: true }],
    };
    const r = refreshFields(long, at({ sheetNumber: 2 }));
    expect(r.content).toBe("Sheet 2 of 12");
    expect(r.runs).toEqual([{ from: 8, to: 13, italic: true }]);
  });

  it("⚠ an entity with no fields is returned untouched", () => {
    const plain = { content: "NOT FOR CONSTRUCTION" };
    expect(refreshFields(plain, at())).toBe(plain);
  });

  /**
   * ⚠ An UNRESOLVED field is a value like any other — it splices, it moves the
   * text, and it must not be special-cased into a no-op.
   */
  it("⚠ a field that cannot resolve writes its marker into the content", () => {
    const r = refreshFields(base, at({ sheetNumber: null }));
    expect(r.content).toBe(`Sheet ${UNRESOLVED} of 12`);
  });
});
