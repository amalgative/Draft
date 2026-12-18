/**
 * A schedule ON A SHEET (spec.md §14.2's last bullet) — **Phase 5, slice 2.**
 *
 * ⚠ **These tests are about the ARITHMETIC of splitting**, which is the half that is wrong
 * quietly. Whether a table draws is visible the first time anybody plots one; whether page 2
 * starts at the row page 1 ended on is not, and a schedule is the document where a repeated or
 * a skipped row is least likely to be noticed by the person holding it.
 *
 * ⚠⚠ **Every fixture here is ASYMMETRIC on purpose** (`HANDOFF.md` lesson 5). The capacities are
 * 5/3/4 rather than 5/5/5, because a run of equal sheets cannot tell a correct paginator from one
 * that assumes every sheet holds what the first one did — and mixing an A4 with an A3 is exactly
 * what a real drawing set does. The cell object is built in a different order from the fields for
 * the same reason: `Object.values()` would pass against a fixture whose two orders agreed.
 */

import { describe, expect, it } from "vitest";
import type { ScheduleDefinition, ScheduleResult, ScheduleRow } from "./schedule";
import type { Titleblock } from "./sheet";
import {
  columnWidth,
  formatCell,
  paginate,
  scheduleArea,
  scheduleCapacity,
  scheduleLines,
  SCHEDULE_COLUMN_WIDTH,
  type ScheduleLine,
} from "./scheduleTable";

const definition = (fields: string[], totals: string[] = [], groupBy?: string): ScheduleDefinition => ({
  category: "door",
  fields: fields.map((key) => ({ key })),
  sortBy: [],
  totals,
  groupBy,
  itemize: true,
});

const row = (cells: Record<string, string | number>, count = 1): ScheduleRow => ({
  elementIds: ["e1"],
  cells,
  count,
});

const result = (
  groups: { heading: string | null; rows: ScheduleRow[]; totals?: Record<string, number> }[],
  totals: Record<string, number> = {},
): ScheduleResult => ({
  groups: groups.map((g) => ({ heading: g.heading, rows: g.rows, totals: g.totals ?? {} })),
  totals,
  rowCount: groups.reduce((n, g) => n + g.rows.length, 0),
  refusal: null,
});

const kinds = (lines: readonly ScheduleLine[]): string[] => lines.map((l) => l.kind);

describe("§14.2 — a schedule flattens into printed lines", () => {
  it("puts a row's cells in FIELD order, not in the order the cells object was built", () => {
    // ⚠ The cells object is deliberately in the wrong order. `Object.values(row.cells)` would
    // give ["FD30", "D01", 900] and pass against any fixture whose two orders happened to agree.
    const lines = scheduleLines(
      definition(["mark", "width", "rating"]),
      result([{ heading: null, rows: [row({ rating: "FD30", mark: "D01", width: 900 })] }]),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0].kind).toBe("row");
    expect(lines[0].kind === "row" && lines[0].cells).toEqual(["D01", "900", "FD30"]);
  });

  it("⚠ counts a group HEADING and a group TOTAL as printed lines, because they take paper", () => {
    // A paginator that counted only rows would overrun a sheet by one line per group — a defect
    // that grows with the model and first appears on somebody's issued set.
    const lines = scheduleLines(
      definition(["mark", "count"], ["count"], "level"),
      result(
        [
          { heading: "Ground", rows: [row({ mark: "D01", count: 1 }), row({ mark: "D02", count: 1 })], totals: { count: 2 } },
          { heading: "First", rows: [row({ mark: "D03", count: 1 })], totals: { count: 1 } },
        ],
        { count: 3 },
      ),
    );
    expect(kinds(lines)).toEqual([
      "heading", "row", "row", "total",
      "heading", "row", "total",
      "total",
    ]);
    expect(lines[3].kind === "total" && lines[3].label).toBe("Total — Ground");
    expect(lines[7].kind === "total" && lines[7].label).toBe("Total");
  });

  it("⚠ prints ONE total line for an UNGROUPED schedule, not the same numbers twice", () => {
    // An ungrouped schedule resolves to a single group whose totals ARE the overall totals, so
    // printing both would put identical figures on two consecutive lines and a reader would
    // reasonably take the second for something else.
    const lines = scheduleLines(
      definition(["mark", "count"], ["count"]),
      result([{ heading: null, rows: [row({ mark: "D01", count: 1 })], totals: { count: 1 } }], { count: 1 }),
    );
    expect(kinds(lines)).toEqual(["row", "total"]);
  });

  it("leaves a non-totalled column blank on a total line", () => {
    const lines = scheduleLines(
      definition(["mark", "count"], ["count"]),
      result([{ heading: null, rows: [row({ mark: "D01", count: 4 }, 4)] }], { count: 4 }),
    );
    expect(lines[1].kind === "total" && lines[1].cells).toEqual(["", "4"]);
  });
});

describe("§14.2 — how a cell prints", () => {
  it("prints an integer as an integer and trims a rounded decimal", () => {
    expect(formatCell(900)).toBe("900");
    expect(formatCell(2.4599)).toBe("2.46");
    expect(formatCell(2.5)).toBe("2.5");
    expect(formatCell(2.0)).toBe("2");
  });

  it("prints a boolean, a string and an absent value", () => {
    expect(formatCell(true)).toBe("Yes");
    expect(formatCell(false)).toBe("No");
    expect(formatCell("FD30")).toBe("FD30");
    expect(formatCell(null)).toBe("");
  });
});

const titleblock = (size: Titleblock["size"], fieldCount: number): Titleblock => ({
  id: "tb",
  name: size,
  size,
  fields: (["sheetNumber", "sheetName", "projectName", "projectNumber", "clientName", "issueDate", "drawnBy", "checkedBy"] as const)
    .slice(0, fieldCount)
    .map((f) => f),
});

describe("§14.2 — how much of a sheet a table gets", () => {
  it("computes the capacity from the PAPER, and an A3 holds more than an A4", () => {
    // A4 is 210 tall: 15 top margin, 15 bottom margin + a 60 mm eight-field titleblock strip
    // leaves 120 mm, which is 20 lines of 6 mm, less the title and the column heading.
    expect(scheduleCapacity(scheduleArea(titleblock("A4", 8)))).toBe(18);
    // A3 is 297: 297 − 15 − 75 = 207, which is 34 lines, less the same two.
    expect(scheduleCapacity(scheduleArea(titleblock("A3", 8)))).toBe(32);
  });

  it("⚠ takes a line off the schedule when the TITLEBLOCK gains a field", () => {
    // The discriminator against ignoring the strip entirely: that would give 28 on an A4 whatever
    // the titleblock said, and the table would print straight through the title block.
    const eight = scheduleCapacity(scheduleArea(titleblock("A4", 8)));
    const four = scheduleCapacity(scheduleArea(titleblock("A4", 4)));
    expect(four - eight).toBe(4);
    expect(scheduleCapacity(scheduleArea(undefined))).toBeGreaterThan(four);
  });

  it("narrows a column only when the fields would run off the paper", () => {
    const area = scheduleArea(titleblock("A1", 4));
    expect(columnWidth(area, 4)).toBe(SCHEDULE_COLUMN_WIDTH);
    // An A1 box is 811 mm wide, so 20 columns at 40 mm fit and 40 columns want 1600 mm.
    expect(columnWidth(area, 20)).toBe(SCHEDULE_COLUMN_WIDTH);
    expect(columnWidth(area, 40)).toBeLessThan(SCHEDULE_COLUMN_WIDTH);
  });
});

describe("§14.2 — splitting across sheets", () => {
  const ten = Array.from({ length: 10 }, (_, i) =>
    ({ kind: "row", row: row({ mark: `D${i}` }), cells: [`D${i}`] }) as ScheduleLine,
  );
  const marks = (page: { lines: readonly ScheduleLine[] }): string[] =>
    page.lines.map((l) => (l.kind === "row" ? l.cells[0] : l.kind));

  it("⚠⚠ splits at EACH sheet's own capacity, not at the first sheet's", () => {
    // The fixture is 5/3/4 rather than 5/5/5 on purpose. An implementation that took capacity
    // from the first sheet and applied it to the rest would give D5–D9 on the second page here,
    // and every equal-capacity fixture in the world would let it through.
    const { pages, overflow } = paginate(ten, [5, 3, 4]);
    expect(pages.map(marks)).toEqual([
      ["D0", "D1", "D2", "D3", "D4"],
      ["D5", "D6", "D7"],
      ["D8", "D9"],
    ]);
    expect(overflow).toBe(0);
  });

  it("⚠ starts a page where the previous one ENDED — no repeated and no skipped line", () => {
    const { pages } = paginate(ten, [4, 4, 4]);
    expect(pages.map((p) => p.from)).toEqual([0, 4, 8]);
    // The claim in the form somebody would actually notice being broken: every line appears once.
    expect(pages.flatMap(marks)).toEqual(ten.map((_, i) => `D${i}`));
  });

  it("⚠ REPORTS what did not fit rather than truncating (invariant 10)", () => {
    const { pages, overflow } = paginate(ten, [3, 3]);
    expect(pages.flatMap(marks)).toHaveLength(6);
    expect(overflow).toBe(4);
  });

  it("stops consuming sheets once the lines run out", () => {
    // Placing a two-line schedule must not claim four sheets.
    const { pages, overflow } = paginate(ten.slice(0, 2), [5, 5, 5, 5]);
    expect(pages).toHaveLength(1);
    expect(overflow).toBe(0);
  });

  it("⚠ still emits a first page for a schedule with NO lines", () => {
    // An empty schedule prints its title and its column headings. A sheet showing nothing at all
    // reads as a broken viewport rather than as a schedule with nothing in it yet.
    const { pages, overflow } = paginate([], [5]);
    expect(pages).toHaveLength(1);
    expect(pages[0].lines).toEqual([]);
    expect(overflow).toBe(0);
  });
});
