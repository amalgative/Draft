import { describe, expect, it } from "vitest";
import { plotFingerprint, stableText } from "./plotFingerprint";
import type { PlotJob } from "./plotJob";
import { Drawing } from "../../engine/scene/drawing";
import { Layout, PAPER_SIZES } from "../../engine/scene/layout";
import { makeLine } from "../../engine/scene/entity";
import { monochromeColorTable } from "../../engine/scene/plotStyle";
import { ModelSheet } from "../../engine/scene/modelSheet";
import { pt } from "../../engine/geometry/vec";
import type { PlotMargins } from "../../ui/common/plotDialogModel";
import type { PlotPlacement } from "../../ui/common/plotCamera";
import type { PlotStamp, PlotStampValues } from "../../ui/common/plotStamp";

/**
 * ⚠⚠ **THE LIVE PREVIEW REDRAWS ON ANY SETTING — held by enumerating them.**
 *
 * Decided 2026-10-07: the plot preview must be LIVE, redrawing as ANY setting
 * changes, with no refresh step. The old redraw key was a hand-written list,
 * and the pen table was missing from it: choosing one changed every colour on
 * the paper and the picture stayed as it was.
 *
 * ⚠ `FULL` is a `PlotJob` with EVERY field present, down to the stamp's last
 * flag — `Full<…>` makes a field that is added to the job and not to this
 * fixture a TYPE error, so `tsc` (not this file's author) is what notices. Each
 * LEAF is then changed on its own and must move the fingerprint. A mutant that
 * drops one field from the serialisation fails here, by name.
 */
type Full<T> = { [K in keyof T]-?: NonNullable<T[K]> };

function sheeted() {
  const d = new Drawing("d", "Fingerprinted");
  const a = d.addLayout("A1", PAPER_SIZES["ARCH-D"].size, "layout:a1");
  const b = d.addLayout("A2", PAPER_SIZES["ARCH-D"].size, "layout:a2");
  d.setActiveSpace(a.id);
  d.add(makeLine(d.nextId(), pt(1, 1), pt(10, 1), d.activeLayer));
  d.addPlotStyleTable(monochromeColorTable("mono.ctb"));
  return { d, a, b };
}

function fullJob(a: Layout, b: Layout): Full<PlotJob> {
  return {
    ink: "gray",
    lineweights: false,
    margins: { top: 0.5, right: 0.25, bottom: 0.75, left: 1 } satisfies Full<PlotMargins>,
    window: { min: { x: 1, y: 2 }, max: { x: 20, y: 15 } },
    paper: { width: 11, height: 8.5 },
    outputScale: 0.5,
    placement: { centered: false, offsetX: 0.5, offsetY: 0.25 } satisfies Full<PlotPlacement>,
    scaleLineweights: true,
    sheets: [a, b],
    stamp: {
      enabled: true,
      drawingName: true,
      layoutName: true,
      date: true,
      login: true,
      paperSize: true,
      plotScale: true,
      corner: "bottom-left",
      height: 0.125,
      margin: 0.375,
    } satisfies Full<PlotStamp>,
    stampValues: {
      drawingName: "Fingerprinted",
      layoutName: "A1",
      date: "2026-10-07 09:00",
      login: "",
      paperSize: "11 × 8.5 inches",
      plotScale: "1:2",
    } satisfies Full<PlotStampValues>,
  };
}

/** Every leaf of a value, as a path and a way to put a different value there. */
function leaves(value: unknown, at: (string | number)[] = []): (string | number)[][] {
  if (value instanceof Layout) return [at];
  if (Array.isArray(value)) return value.flatMap((v, i) => leaves(v, [...at, i]));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => leaves(v, [...at, k]));
  }
  return [at];
}

/** A copy of `job` with the leaf at `path` changed — and changed to something DIFFERENT. */
function mutate(job: unknown, path: (string | number)[], other: Layout): unknown {
  const change = (v: unknown): unknown => {
    if (v instanceof Layout) return other;
    switch (typeof v) {
      case "number":
        return v + 0.5;
      case "boolean":
        return !v;
      case "string":
        return v === "" ? "someone" : `${v}!`;
      default:
        throw new Error(`no mutation for ${String(v)} at ${path.join(".")}`);
    }
  };
  const walk = (v: unknown, i: number): unknown => {
    if (i === path.length) return change(v);
    const key = path[i]!;
    if (Array.isArray(v)) return v.map((x, j) => (j === key ? walk(x, i + 1) : x));
    const rec = v as Record<string, unknown>;
    return { ...rec, [key]: walk(rec[key], i + 1) };
  };
  return walk(job, 0);
}

describe("⚠⚠ EVERY field of the plot job moves the fingerprint", () => {
  const { d, a, b } = sheeted();
  const other = d.addLayout("A3", PAPER_SIZES["ARCH-D"].size, "layout:a3");
  const job = fullJob(a, b);
  const base = plotFingerprint({ drawing: d, layout: a, job, baseUnit: "inches" });
  const paths = leaves(job);

  it("⚠ the census has something in it — every top-level field, and their insides", () => {
    // A vacuous list passes every assertion below; this is the line that cannot.
    const top = new Set(paths.map((p) => p[0]));
    expect([...top].sort()).toEqual(Object.keys(job).sort());
    expect(paths.length).toBeGreaterThanOrEqual(30);
  });

  it.each(paths.map((p) => [p.join("."), p] as const))("%s", (_name, path) => {
    const changed = mutate(job, [...path], other) as PlotJob;
    expect(plotFingerprint({ drawing: d, layout: a, job: changed, baseUnit: "inches" })).not.toBe(base);
  });

  it("an ABSENT field and a present one differ — every field, one at a time", () => {
    for (const key of Object.keys(job) as (keyof PlotJob)[]) {
      const without: PlotJob = { ...job, [key]: undefined };
      expect(plotFingerprint({ drawing: d, layout: a, job: without, baseUnit: "inches" }), key).not.toBe(base);
    }
  });
});

describe("what the composer reads from the DRAWING moves it too", () => {
  const job: PlotJob = { ink: "color" };
  const fp = (d: Drawing, l: Layout, unit = "inches") => plotFingerprint({ drawing: d, layout: l, job, baseUnit: unit });

  it("⚠⚠ the PEN TABLE — choosing one, the gap the old key had", () => {
    const { d, a } = sheeted();
    const before = fp(d, a);
    a.plotStyleTable = "mono.ctb";
    expect(fp(d, a)).not.toBe(before);
  });

  it("⚠⚠ a pen table's CONTENTS, edited in place with nothing notified", () => {
    const { d, a } = sheeted();
    a.plotStyleTable = "mono.ctb";
    const before = fp(d, a);
    const table = d.plotStyleTable("mono.ctb");
    if (!table || table.kind !== "color") throw new Error("fixture: no colour table");
    table.pens[0] = { ...table.pens[0]!, color: "#ff0000" };
    expect(fp(d, a)).not.toBe(before);
  });

  it("the drawing's own default table, when the sheet follows it", () => {
    const { d, a } = sheeted();
    const before = fp(d, a);
    d.setDefaultPlotStyleTable("mono.ctb");
    expect(fp(d, a)).not.toBe(before);
  });

  it("any edit to the drawing — through `editCount`", () => {
    const { d, a } = sheeted();
    const before = fp(d, a);
    d.add(makeLine(d.nextId(), pt(2, 2), pt(3, 3), d.activeLayer));
    expect(fp(d, a)).not.toBe(before);
  });

  it("the sheet's own size and settings — margins included", () => {
    const { d, a } = sheeted();
    const before = fp(d, a);
    a.paper = { ...a.paper, width: a.paper.width + 1 };
    const resized = fp(d, a);
    expect(resized).not.toBe(before);
    a.settings = { paperIs: "sheet", scaleMode: { kind: "actual" }, areaId: "sheet", monochrome: false, margins: { top: 1, right: 1, bottom: 1, left: 1 } };
    expect(fp(d, a)).not.toBe(resized);
  });

  it("⚠ a PRESET's margins, when the sheet issues under one — the resolved contents, not the sheet's own field", () => {
    // The sheet holds no settings of its own, so nothing on the SHEET moves when
    // its preset's margins do; only the resolved `sheetMargins` can see it.
    // Changed in place with nothing notified, as the pen-table case above.
    const { d, a } = sheeted();
    d.savePageSetup({ name: "Bordered", paperIs: "sheet", scaleMode: { kind: "actual" }, areaId: "sheet", monochrome: false, margins: { top: 1, right: 1, bottom: 1, left: 1 } });
    a.pageSetup = "Bordered";
    const before = fp(d, a);
    const preset = d.pageSetups().find((s) => s.name === "Bordered")!;
    (preset as { margins?: unknown }).margins = { top: 2, right: 1, bottom: 1, left: 1 };
    expect(fp(d, a)).not.toBe(before);
  });

  it("the base unit — it is how big a paper unit is", () => {
    const { d, a } = sheeted();
    expect(fp(d, a, "millimeters")).not.toBe(fp(d, a, "inches"));
  });

  it("⚠ model space's BUILT sheet is not in the drawing, so its viewports are written out", () => {
    const { d } = sheeted();
    const sheet = new ModelSheet("Model", { width: 11, height: 8.5 }, 1);
    sheet.space.put(makeLine("v", pt(0, 0), pt(1, 1), "~model-plot"));
    const before = fp(d, sheet);
    const moved = new ModelSheet("Model", { width: 11, height: 8.5 }, 1);
    moved.space.put(makeLine("v", pt(0, 0), pt(2, 1), "~model-plot"));
    expect(fp(d, moved)).not.toBe(before);
  });

  it("`also` — anything else a dialog names", () => {
    const { d, a } = sheeted();
    const one = plotFingerprint({ drawing: d, layout: a, job, baseUnit: "inches", also: { border: { x: 0.25 } } });
    const two = plotFingerprint({ drawing: d, layout: a, job, baseUnit: "inches", also: { border: { x: 0.11 } } });
    expect(one).not.toBe(two);
  });
});

describe("…and NOTHING else moves it, or the picture would recompose for nothing", () => {
  it("the same answers built in another order are the same fingerprint", () => {
    const { d, a } = sheeted();
    const one: PlotJob = { ink: "mono", outputScale: 0.5, placement: { centered: true, offsetX: 0, offsetY: 0 } };
    const two: PlotJob = { placement: { offsetY: 0, offsetX: 0, centered: true }, outputScale: 0.5, ink: "mono" };
    expect(plotFingerprint({ drawing: d, layout: a, job: one, baseUnit: "inches" })).toBe(
      plotFingerprint({ drawing: d, layout: a, job: two, baseUnit: "inches" }),
    );
  });

  it("an explicitly undefined field reads as absent — as the composer reads it", () => {
    const { d, a } = sheeted();
    expect(plotFingerprint({ drawing: d, layout: a, job: { ink: "color", window: undefined }, baseUnit: "inches" })).toBe(
      plotFingerprint({ drawing: d, layout: a, job: { ink: "color" }, baseUnit: "inches" }),
    );
  });

  it("a SELECTION repaint does not move it (`editCount` is not `repaint`)", () => {
    const { d, a } = sheeted();
    const job: PlotJob = { ink: "color" };
    const before = plotFingerprint({ drawing: d, layout: a, job, baseUnit: "inches" });
    d.setSelection([[...d.all()][0]!.id]);
    expect(plotFingerprint({ drawing: d, layout: a, job, baseUnit: "inches" })).toBe(before);
  });

  it("a sheet IN the drawing is not walked entity by entity — `editCount` covers it", () => {
    const { d, a } = sheeted();
    const text = plotFingerprint({ drawing: d, layout: a, job: { ink: "color" }, baseUnit: "inches" });
    expect(text).not.toContain('"entities"');
  });
});

describe("stableText", () => {
  it("tells NaN, Infinity and absent apart — a half-typed scale is not no scale", () => {
    expect(stableText({ s: NaN })).not.toBe(stableText({}));
    expect(stableText({ s: Infinity })).not.toBe(stableText({ s: NaN }));
  });
  it("refuses a function and a cycle rather than fingerprinting past them", () => {
    expect(() => stableText({ f: () => 1 })).toThrow(/function/);
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect(() => stableText(loop)).toThrow(/cycle/);
  });
  it("a value seen twice that is not a cycle is fine", () => {
    const shared = { x: 1 };
    expect(() => stableText({ a: shared, b: shared })).not.toThrow();
  });
});
