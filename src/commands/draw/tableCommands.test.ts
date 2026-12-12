import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { historyFor } from "../../engine/commands/historyFor";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { pt } from "../../engine/geometry/vec";
import { defaultTableStyles } from "../../engine/scene/tableStyle";
import { WORLD_UCS } from "../../engine/scene/ucs";
import type { TableEntity } from "../../engine/scene/entity";
import { tableParts } from "../../engine/scene/tableGeometry";
import {
  fitColumns,
  makeTable,
  tableCellCommand,
  tableCommand,
  tableEditCommand,
  withCellText,
  withCells,
  withStructure,
} from "./tableCommands";

/**
 * TABLE and TABLEDIT (spec.md §8.12), driven end to end.
 *
 * The pure helpers are tested directly and the two commands through the session,
 * because §11.1's rule is about the COMMAND: every executable action must be
 * reachable by typing. A helper that works behind a command nothing can drive is
 * the ninth mechanism this project has found built and unreachable.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("Plan", "Plan");
  drawing.setLayers(defaultLayers());
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session, echoes };
}

const STYLE = defaultTableStyles()[0];

/** A schedule with unequal columns, so an assertion cannot pass by symmetry. */
const schedule = (): TableEntity => ({
  ...makeTable("T", pt(10, 20), 3, 3, "0"),
  colWidths: [1, 2, 4],
  rowHeights: [0.5, 0.5, 0.5],
  cells: [
    ["DOOR SCHEDULE", "", ""],
    ["MARK", "WIDTH", "HEIGHT"],
    ["D1", "900", "2100"],
  ],
});

describe("TABLE draws one", () => {
  it("places a table of the size asked for, at the picked corner", async () => {
    const { drawing, session, echoes } = harness();
    const running = session.run(tableCommand);
    await settle();
    session.submitText("10,20");
    await settle();
    session.submitText("3");
    await settle();
    session.submitText("2");
    await settle();
    await running;

    const table = [...drawing.all()].find((e): e is TableEntity => e.type === "table")!;
    expect(table).toBeDefined();
    expect(table.at).toEqual(pt(10, 20));
    expect(table.colWidths).toHaveLength(3);
    expect(table.rowHeights).toHaveLength(2);
    // The rectangle invariant: `cells` is a true grid of the declared size.
    expect(table.cells).toEqual([
      ["", "", ""],
      ["", "", ""],
    ]);
    // ⚠ The echo names the cell RANGE, because the drafter's next move is
    // TABLEDIT and it asks for a cell by name — a command that produced a grid
    // without saying what its cells are called would leave them guessing.
    expect(echoes.join("\n")).toContain("A1 to C2");
  });

  it("takes the DEFAULTS on an empty Enter at both counts", async () => {
    // Both prompts advertise a default (`<3>`, `<4>`), so Enter has to take it —
    // a numeric prompt showing a default and then cancelling would be lying
    // about what Enter does.
    const { drawing, session } = harness();
    const running = session.run(tableCommand);
    await settle();
    session.submitText("0,0");
    await settle();
    session.submitText("");
    await settle();
    session.submitText("");
    await settle();
    await running;

    const table = [...drawing.all()].find((e): e is TableEntity => e.type === "table")!;
    expect(table.colWidths).toHaveLength(3);
    expect(table.rowHeights).toHaveLength(4);
  });

  it("starts with a title and a header row, which is what a schedule is", async () => {
    const { drawing, session } = harness();
    const running = session.run(tableCommand);
    await settle();
    session.submitText("0,0");
    await settle();
    session.submitText("");
    await settle();
    session.submitText("");
    await settle();
    await running;
    const table = [...drawing.all()].find((e): e is TableEntity => e.type === "table")!;
    expect(table.hasTitle).toBe(true);
    expect(table.hasHeader).toBe(true);
  });

  it("cancels cleanly at the point prompt, leaving nothing behind", async () => {
    const { drawing, session } = harness();
    const running = session.run(tableCommand);
    await settle();
    session.cancel();
    await settle();
    await running;
    expect([...drawing.all()].filter((e) => e.type === "table")).toHaveLength(0);
  });
});

describe("TABLEDIT edits one", () => {
  /** Select the table and answer the "edit what" prompt. */
  async function open(what: string) {
    const { drawing, session, echoes } = harness();
    const table = schedule();
    drawing.add(table);
    const running = session.run(tableEditCommand);
    await settle();
    session.pointerPickMany([table.id]);
    await settle();
    session.submitText("");
    await settle();
    session.submitText(what);
    await settle();
    return { drawing, session, echoes, running, table };
  }

  it("sets a cell's text, addressed the spreadsheet way", async () => {
    const { drawing, session, running } = await open("Cell");
    session.submitText("B3");
    await settle();
    session.submitText("1000");
    await settle();
    await running;

    const table = drawing.get("T") as TableEntity;
    expect(table.cells[2][1]).toBe("1000");
    // ⚠ And nothing else moved. A setter rebuilding the row would be invisible
    // here without the neighbours asserted.
    expect(table.cells[2][0]).toBe("D1");
    expect(table.cells[2][2]).toBe("2100");
  });

  it("names the HISTORY step for the cell, the same way TABLECELL does", async () => {
    // ⚠ Found by DRIVING, in the History panel rather than on the canvas. The
    // same edit reached two ways was called "Edit B3" by `TABLECELL` and "Edit
    // table cell" here — so a drafter scrubbing back saw two names for one
    // operation, and the second did not say which cell it touched. §6.10's
    // parameter grips gave the identical defect in the identical panel, and
    // twenty-one mutations there said nothing about what a step is CALLED.
    const { drawing, session, running } = await open("Cell");
    session.submitText("B3");
    await settle();
    session.submitText("1000");
    await settle();
    await running;
    expect(historyFor(drawing).entries().map((h) => h.label)).toContain("Edit B3");
    expect(drawing.get("T")).toBeDefined();
  });

  it("REPORTS where a cell's appearance came from, which is §8.12's requirement", async () => {
    // The Properties palette addresses an entity and a cell is not one, so this
    // echo is the surface that has to say whether a value is the cell's own or
    // its tier's. A height printed as a bare number reads as the cell's, and the
    // next drafter changes the style and cannot see why one cell did not follow.
    const { session: s2, echoes, running } = await open("Cell");
    s2.submitText("A2");
    await settle();
    s2.submitText("MARK");
    await settle();
    await running;
    const said = echoes.join("\n");
    expect(said).toContain("A2");
    expect(said).toContain("header tier");
    expect(said).toContain("the style");
  });

  it("says the CELL won when the cell overrides the tier", async () => {
    const { drawing, session, echoes } = harness();
    drawing.add({ ...schedule(), overrides: { A2: { height: 9 } } });
    const running = session.run(tableEditCommand);
    await settle();
    session.pointerPickMany(["T"]);
    await settle();
    session.submitText("");
    await settle();
    session.submitText("Cell");
    await settle();
    session.submitText("A2");
    await settle();
    session.submitText("MARK");
    await settle();
    await running;
    // ⚠ The vacuity guard for the test above: with no override the same prompt
    // says "the style", so this pair tells a real report from a fixed string.
    expect(echoes.join("\n")).toContain("this cell");
  });

  it("re-prompts for a cell OUTSIDE the table rather than giving up", async () => {
    const { drawing, session, running } = await open("Cell");
    session.submitText("Z9");
    await settle();
    session.submitText("A1");
    await settle();
    session.submitText("SCHEDULE");
    await settle();
    await running;
    expect((drawing.get("T") as TableEntity).cells[0][0]).toBe("SCHEDULE");
  });

  it("inserts a row, and the table grows by one", async () => {
    const { drawing, session, running } = await open("Row");
    session.submitText("Insert");
    await settle();
    session.submitText("3");
    await settle();
    await running;
    const table = drawing.get("T") as TableEntity;
    expect(table.rowHeights).toHaveLength(4);
    expect(table.cells[2]).toEqual(["", "", ""]);
    expect(table.cells[3]).toEqual(["D1", "900", "2100"]);
  });

  it("deletes a column, and every row loses that entry", async () => {
    const { drawing, session, running } = await open("Column");
    session.submitText("Delete");
    await settle();
    session.submitText("2");
    await settle();
    await running;
    const table = drawing.get("T") as TableEntity;
    expect(table.colWidths).toEqual([1, 4]);
    expect(table.cells[2]).toEqual(["D1", "2100"]);
  });

  it("REFUSES to delete the last row, and says why", async () => {
    const { drawing, session, echoes } = harness();
    drawing.add({
      ...makeTable("T", pt(0, 0), 1, 1, "0"),
      hasTitle: false,
      hasHeader: false,
    });
    const running = session.run(tableEditCommand);
    await settle();
    session.pointerPickMany(["T"]);
    await settle();
    session.submitText("");
    await settle();
    session.submitText("Row");
    await settle();
    session.submitText("Delete");
    await settle();
    session.submitText("1");
    await settle();
    await running;
    // A refusal with a REASON: a command that silently did nothing would read as
    // a table that refused to be edited at all.
    expect(echoes.join("\n")).toContain("at least one row");
    expect((drawing.get("T") as TableEntity).rowHeights).toHaveLength(1);
  });

  it("fits the columns to what they hold", async () => {
    const { drawing, running } = await open("Fit");
    await settle();
    await running;
    const table = drawing.get("T") as TableEntity;
    // ⚠ Asserted as an ORDERING rather than as three numbers, so the test says
    // what fitting MEANS instead of restating the estimator's constants.
    //
    // Column B holds "WIDTH" and column C holds "HEIGHT" — one character more —
    // so C comes out wider, and it started NARROWER relative to its content (2
    // against 4 authored). Column A holds the title, at the title tier's larger
    // height, so it is the widest of the three: the fit reads each cell's own
    // resolved height rather than one height for the table.
    expect(table.colWidths[2]).toBeGreaterThan(table.colWidths[1]);
    expect(table.colWidths[0]).toBeGreaterThan(table.colWidths[2]);
    // And it actually CHANGED them — the authored widths were [1, 2, 4], so an
    // implementation that returned the table untouched would satisfy an ordering
    // assertion about a decreasing sequence but not this.
    expect(table.colWidths).not.toEqual([1, 2, 4]);
  });

  it("says so when nothing selected is a table", async () => {
    const { drawing, session, echoes } = harness();
    drawing.add({ ...makeTable("T", pt(0, 0), 2, 2, "0") });
    const line = drawing.nextId();
    drawing.add({
      id: line,
      type: "line",
      a: pt(0, 0),
      b: pt(1, 1),
      layerId: "0",
      color: "ByLayer",
      lineweight: "ByLayer",
      linetype: "ByLayer",
    });
    const running = session.run(tableEditCommand);
    await settle();
    session.pointerPickMany([line]);
    await settle();
    // The Enter that FINISHES the selection. Without it the prompt is still
    // open and the command has not reached its refusal — which showed up as a
    // five-second timeout rather than a failure, and is worth knowing: a
    // selection-first command test that hangs has usually not been let go.
    session.submitText("");
    await settle();
    await running;
    expect(echoes.join("\n")).toContain("Nothing selected is a table");
  });
});

describe("TABLECELL — the double-click's typed equivalent (§8.12)", () => {
  /**
   * ⚠ A ROOMY schedule, and the reason is worth keeping: `schedule()`'s columns
   * are 1, 2 and 4 wide, which is narrow enough that "DOOR SCHEDULE" WRAPS — so
   * §8.12's minimum-height rule grows every row and the world y of a given row is
   * no longer the authored arithmetic. The first version of these tests picked
   * points computed from the authored heights and landed a row out.
   *
   * Columns are still UNEQUAL in the tests that need them to be; here they are
   * equal and wide because the claim under test is which cell a POINT is in, and
   * a fixture whose geometry has to be derived to be predicted cannot state it.
   */
  const roomy = (): TableEntity => ({
    ...schedule(),
    colWidths: [4, 4, 4],
    rowHeights: [1, 1, 1],
  });

  /** Run it and answer the point prompt with a world point. */
  async function pickAt(x: number, y: number, table = roomy()) {
    const { drawing, session, echoes } = harness();
    drawing.add(table);
    const running = session.run(tableCellCommand);
    await settle();
    session.submitText(`${x},${y}`);
    await settle();
    return { drawing, session, echoes, running };
  }

  it("opens the editor over the cell the point falls in", async () => {
    // Column A spans x = 10 to 14 and row 2 spans y = 19 down to 18, so this is
    // A2 — "MARK". Every other cell is a different letter or a different number,
    // so a lookup that got either axis wrong lands somewhere with other content.
    const { session, running } = await pickAt(11, 18.5);
    expect(session.pendingTextEdit).not.toBeNull();
    expect(session.pendingTextEdit!.entity.content).toBe("MARK");
    session.submitTextEdit("REF");
    await running;
  });

  it("finds the cell by the COLUMN, not by the table's width", async () => {
    // x = 15 is in column B. An implementation reading the table's total width
    // (12) rather than the column's puts this in A.
    const { session, running } = await pickAt(15, 18.5);
    expect(session.pendingTextEdit!.entity.content).toBe("WIDTH");
    session.submitTextEdit("W");
    await running;
  });

  it("places the editor exactly where the walk DRAWS that cell", async () => {
    // ⚠ §14 gap 11's promise: the glyphs must not move when the editor closes.
    // The draft is derived from the same walk that draws the committed value, so
    // this is true by construction — and this assertion is what says so, since
    // a second placement rule would look right in a screenshot and be a few
    // hundredths out.
    const table = roomy();
    const { session, running } = await pickAt(11, 18.5, table);
    const drawn = tableParts(table, STYLE).texts.find((t) => t.id === "T#A2")!;
    const draft = session.pendingTextEdit!.entity;
    expect(draft.at).toEqual(drawn.at);
    expect(draft.height).toBe(drawn.height);
    expect(draft.hAlign).toBe(drawn.hAlign);
    expect(draft.vAlign).toBe(drawn.vAlign);
    expect(draft.wrapWidth).toBe(drawn.wrapWidth);
    session.submitTextEdit("REF");
    await running;
  });

  it("places the editor for an EMPTY cell too, which is the common case", async () => {
    // A drafter double-clicks an empty cell to fill it in, and the walk produces
    // no text for one — so the placement has to be derived rather than found.
    // ⚠ Asserted against the position the value will occupy ONCE TYPED, which is
    // the only definition of "the right place" that means anything here.
    const table = roomy();
    const { session, running } = await pickAt(15, 19.5, table); // B1, empty
    const draft = session.pendingTextEdit!.entity;
    expect(draft.content).toBe("");
    const filled = tableParts(withCellText(table, 0, 1, "x"), STYLE).texts.find(
      (t) => t.id === "T#B1",
    )!;
    expect(draft.at).toEqual(filled.at);
    expect(draft.height).toBe(filled.height);
    session.submitTextEdit("SPAN");
    await running;
  });

  it("commits the typed value into that cell and nothing else", async () => {
    const { drawing, session, running } = await pickAt(11, 18.5);
    session.submitTextEdit("REF");
    await running;
    const table = drawing.get("T") as TableEntity;
    expect(table.cells[1][0]).toBe("REF");
    expect(table.cells[1][1]).toBe("WIDTH");
    expect(table.cells[0][0]).toBe("DOOR SCHEDULE");
  });

  it("CLEARS a cell on an empty commit, unlike TEXT", async () => {
    // ⚠ The one place this differs from §8.2's TEXT, which refuses an empty
    // commit because an invisible entity at a click point is worse than none.
    // A cell goes on existing either way — the grid still draws it — so an empty
    // value is how a drafter removes one, and refusing would leave them erasing
    // a character at a time with no way to end up at nothing.
    const { drawing, session, running } = await pickAt(11, 18.5);
    session.submitTextEdit("");
    await running;
    expect((drawing.get("T") as TableEntity).cells[1][0]).toBe("");
  });

  it("says so when the point is not on a table", async () => {
    const { echoes, running } = await pickAt(100, 100);
    await running;
    expect(echoes.join("\n")).toContain("No table there");
  });
});

describe("the structural helpers", () => {
  it("keeps the rectangle invariant through an insert", () => {
    const e = withStructure(schedule(), "column", 1, "insert")!;
    expect(e.colWidths).toHaveLength(4);
    expect(e.cells.every((r) => r.length === 4)).toBe(true);
    expect(e.cells[1]).toEqual(["MARK", "", "WIDTH", "HEIGHT"]);
  });

  it("carries the OVERRIDES across a structural edit", () => {
    // The bookkeeping half, asserted through the helper a command actually
    // calls rather than only through `shiftOverrides` — the two were free to
    // disagree until this test, since nothing forced the command to call it.
    const e = withStructure({ ...schedule(), overrides: { A3: { height: 9 } } }, "row", 0, "insert")!;
    expect(e.overrides).toEqual({ A4: { height: 9 } });
  });

  it("refuses to delete the last row or column", () => {
    const one = { ...makeTable("T", pt(0, 0), 1, 1, "0") };
    expect(withStructure(one, "row", 0, "delete")).toBeNull();
    expect(withStructure(one, "column", 0, "delete")).toBeNull();
  });

  it("drops the height cache whenever the shape or the text changes", () => {
    // Every one of these can change what a row needs, and `Drawing.derive` is
    // the one place that decides how much — so each has to hand the question
    // back rather than carrying a stale answer forward.
    const withCache = { ...schedule(), drawnHeights: [9, 9, 9] };
    expect(withCellText(withCache, 0, 0, "x").drawnHeights).toBeUndefined();
    expect(withStructure(withCache, "row", 0, "insert")!.drawnHeights).toBeUndefined();
    expect(withStructure(withCache, "column", 0, "delete")!.drawnHeights).toBeUndefined();
    expect(
      fitColumns(withCache, STYLE, (t, h) => t.length * h).drawnHeights,
    ).toBeUndefined();
  });

  it("grows the grid to hold the rows it is handed", () => {
    const e = withCells(makeTable("T", pt(0, 0), 1, 1, "0"), [
      ["a", "b", "c"],
      ["d", "e", "f"],
    ]);
    expect(e.colWidths).toHaveLength(3);
    expect(e.rowHeights).toHaveLength(2);
    expect(e.cells[1][2]).toBe("f");
  });

  it("pads a SHORT row rather than leaving it ragged", () => {
    // ⚠ The invariant is what the renderer depends on: a ragged `cells` is the
    // one corruption that throws inside it rather than drawing something wrong.
    const e = withCells(makeTable("T", pt(0, 0), 1, 1, "0"), [["a", "b", "c"], ["d"]]);
    expect(e.cells[1]).toEqual(["d", "", ""]);
  });
});

describe("FIT", () => {
  it("widens a column to its longest LINE, not to its whole content", () => {
    // A cell holding a hard line break is two lines; fitting to their total
    // would make a column wide enough for a line that is never drawn.
    const e = { ...schedule(), cells: [["one\ntwotwotwo", "", ""], ["", "", ""], ["", "", ""]] };
    const measure = (t: string, h: number) => t.length * h;
    const fitted = fitColumns(e, STYLE, measure);
    expect(fitted.colWidths[0]).toBeCloseTo(
      9 * STYLE.title.height + 2 * STYLE.title.marginX,
      9,
    );
  });

  it("leaves an EMPTY column the width it had", () => {
    // Collapsing it would be arithmetically right and destructive — a drafter
    // fits a schedule before filling in its last column all the time.
    const e = { ...schedule(), cells: [["", "", ""], ["", "", ""], ["", "", ""]] };
    expect(fitColumns(e, STYLE, (t, h) => t.length * h).colWidths).toEqual([1, 2, 4]);
  });
});

describe("TABLEDIT Merge and Unmerge (§8.12)", () => {
  async function open2(what: string, table = schedule()) {
    const { drawing, session, echoes } = harness();
    drawing.add(table);
    const running = session.run(tableEditCommand);
    await settle();
    session.pointerPickMany([table.id]);
    await settle();
    session.submitText("");
    await settle();
    session.submitText(what);
    await settle();
    return { drawing, session, echoes, running };
  }

  it("merges a title row across the table", () => {
    // The commonest schedule there is, and the thing §8.12's [OPEN] named as the
    // reason to build this at all.
    return (async () => {
      const { drawing, session, echoes, running } = await open2("Merge");
      session.submitText("A1");
      await settle();
      session.submitText("C1");
      await settle();
      await running;
      const t = drawing.get("T") as TableEntity;
      expect(t.merges).toEqual({ A1: { cols: 3, rows: 1 } });
      expect(echoes.join("\n")).toContain("is now one cell");
    })();
  });

  it("takes the corners in either order", async () => {
    const { drawing, session, running } = await open2("Merge");
    session.submitText("C1");
    await settle();
    session.submitText("A1");
    await settle();
    await running;
    expect((drawing.get("T") as TableEntity).merges).toEqual({ A1: { cols: 3, rows: 1 } });
  });

  it("REFUSES an overlapping merge with the reason", async () => {
    const already = { ...schedule(), merges: { A1: { cols: 2, rows: 1 } } };
    const { drawing, session, echoes, running } = await open2("Merge", already);
    session.submitText("B1");
    await settle();
    session.submitText("C1");
    await settle();
    await running;
    expect(echoes.join("\n")).toContain("already part of a merged cell");
    // And it did NOT change anything, which is what a refusal has to mean.
    expect((drawing.get("T") as TableEntity).merges).toEqual({ A1: { cols: 2, rows: 1 } });
  });

  it("REFUSES a single-cell merge", async () => {
    const { session, echoes, running } = await open2("Merge");
    session.submitText("B2");
    await settle();
    session.submitText("B2");
    await settle();
    await running;
    expect(echoes.join("\n")).toContain("single cell");
  });

  it("unmerges from a covered cell", async () => {
    const already = { ...schedule(), merges: { A1: { cols: 3, rows: 1 } } };
    const { drawing, session, running } = await open2("Unmerge", already);
    session.submitText("C1");
    await settle();
    await running;
    expect((drawing.get("T") as TableEntity).merges).toBeUndefined();
  });

  it("says so when the cell is not merged, rather than reporting a change", async () => {
    // §17.4's lesson in a smaller place: a refused mutation must not be reported
    // as a success.
    const { drawing, session, echoes, running } = await open2("Unmerge");
    session.submitText("B2");
    await settle();
    await running;
    expect(echoes.join("\n")).toContain("not part of a merged cell");
    expect(historyFor(drawing).entries().map((h) => h.label)).not.toContain("Unmerge B2");
    expect(drawing.get("T")).toBeDefined();
  });

  it("carries a merge through a row INSERT, growing the span it runs through", async () => {
    const already = { ...schedule(), merges: { A1: { cols: 1, rows: 3 } } };
    const { drawing, session, running } = await open2("Row", already);
    session.submitText("Insert");
    await settle();
    session.submitText("2");
    await settle();
    await running;
    expect((drawing.get("T") as TableEntity).merges).toEqual({ A1: { cols: 1, rows: 4 } });
  });

  it("carries a merge through a COLUMN delete", async () => {
    const already = { ...schedule(), merges: { A1: { cols: 3, rows: 1 } } };
    const { drawing, session, running } = await open2("Column", already);
    session.submitText("Delete");
    await settle();
    session.submitText("2");
    await settle();
    await running;
    expect((drawing.get("T") as TableEntity).merges).toEqual({ A1: { cols: 2, rows: 1 } });
  });
});

describe("⛔ a table EDIT changes the table, not a new one in its place (fix/066-small-five)", () => {
  // ⚠⚠ TABLEDIT and TABLECELL committed the edited table through `ctx.commit`,
  //    the door for NEW geometry. That door stamps the current state, so the
  //    edited table rose to ELEV, took THICKNESS, the tilted UCS's normal and
  //    the current colour, linetype and lineweight — and it is an ADD in the
  //    history, so Undo REMOVED THE TABLE rather than taking the edit back.
  //    An edit goes through `ctx.modify`, as every modify command does.

  /** Every ambient state a commit can stamp from, set to something. */
  function stampable(d: Drawing, tilted: boolean) {
    d.currentElevation = 10;
    d.currentThickness = 2;
    d.currentColor = "#ff0000";
    d.currentLinetype = "DASHED";
    d.currentLineweight = 0.5;
    if (tilted) d.setUcs({ ...WORLD_UCS, normal: { x: 0, y: -Math.SQRT1_2, z: Math.SQRT1_2 } });
  }

  const KEPT = ["elevation", "thickness", "normal", "color", "linetype", "lineweight", "layerId"] as const;

  function expectUnstamped(after: TableEntity, before: TableEntity) {
    for (const k of KEPT) expect(after[k], k).toEqual(before[k]);
  }

  const CASES: { name: string; answers: string[]; table?: () => TableEntity }[] = [
    { name: "Merge", answers: ["Merge", "A1", "C1"] },
    { name: "Unmerge", answers: ["Unmerge", "C1"], table: () => ({ ...schedule(), merges: { A1: { cols: 3, rows: 1 } } }) },
    { name: "Fit", answers: ["Fit"] },
    { name: "Cell", answers: ["Cell", "B3", "1000"] },
    { name: "Row Insert", answers: ["Row", "Insert", "2"] },
    { name: "Column Delete", answers: ["Column", "Delete", "2"] },
  ];

  for (const c of CASES) {
    it(`TABLEDIT ${c.name} keeps the table's own place and properties, and Undo takes the EDIT back`, async () => {
      const { drawing, session } = harness();
      drawing.add((c.table ?? schedule)());
      // As STORED — the drawing derives fields (`drawnHeights`) on the way in.
      const before = drawing.get("T") as TableEntity;
      stampable(drawing, true);
      const running = session.run(tableEditCommand);
      await settle();
      session.pointerPickMany([before.id]);
      await settle();
      session.submitText("");
      for (const a of c.answers) {
        await settle();
        session.submitText(a);
      }
      await settle();
      await running;
      const after = drawing.get("T") as TableEntity;
      expect(after, "the edit lost the table").toBeDefined();
      expect(after, "the edit changed nothing").not.toEqual(before);
      expectUnstamped(after, before);
      historyFor(drawing).undo();
      expect(drawing.get("T"), "Undo removed the table").toEqual(before);
    });
  }

  it("TABLECELL keeps the table's own place and properties, and Undo takes the EDIT back", async () => {
    const { drawing, session } = harness();
    drawing.add({ ...schedule(), colWidths: [4, 4, 4], rowHeights: [1, 1, 1] });
    const before = drawing.get("T") as TableEntity;
    stampable(drawing, false);
    const running = session.run(tableCellCommand);
    await settle();
    session.submitText("11,18.5");
    await settle();
    session.submitTextEdit("REF");
    await running;
    const after = drawing.get("T") as TableEntity;
    expect(after.cells[1][0]).toBe("REF");
    expectUnstamped(after, before);
    historyFor(drawing).undo();
    expect(drawing.get("T"), "Undo removed the table").toEqual(before);
  });
});
