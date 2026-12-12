import { describe, expect, it } from "vitest";
import { drawSheet } from "../render/layoutRenderer";
import { Layout, PAPER_SIZES, paperSizeIn, type PaperSize } from "./layout";
import { hardwareMargin, paperToFitInto, sheetPrintableRect } from "./plotPresets";
import { fitBorder, type MediaArea } from "./printerBorder";
import {
  arrangeViewports,
  printableArea,
  THREE_ARRANGEMENTS,
  TWO_ARRANGEMENTS,
  type PaperRect,
  type ViewportArrangement,
} from "./viewportArrangement";
import type { BaseUnit } from "../units/units";
import type { PlotMargins } from "../../ui/common/plotDialogModel";

/**
 * ⛔⛔ **"Inside the dashed line"** (ruled 2026-10-19, overturning 2026-10-06's
 * "no margins means Fit fills the paper").
 *
 * On a sheet with no margins, `MVIEW Fit` and the presets 2 / 3 / 4 filled the
 * WHOLE paper, so the window's frame sat on the paper's edge, where no printer
 * prints. They now fill the rectangle the sheet draws DASHED — the hardware
 * limit — which is the rectangle the plot's fit uses too.
 *
 * The rule, per side: the TIGHTER of the sheet's own margin and the hardware
 * border (`plotPresets.sheetPrintableRect`).
 *
 * ⚠ The dashed line is READ BACK from `drawSheet` on a recording context, not
 * recomputed here: a test that computed "the dashed rectangle" itself would
 * agree with a Fit that used the same wrong formula
 * (`two-instruments-agreeing`).
 */

interface Rect { x: number; y: number; w: number; h: number }

/** 4 px per paper unit, the paper's lower-left corner at screen (10, 1000). */
const CAM = { scale: 4, offsetX: 10, offsetY: 1000 };
const COLORS = { sheet: "#fff", edge: "#000", shadow: "#0004", margin: "#0008" };

/** The DASHED rectangle `drawSheet` strokes, back in PAPER units. */
function dashedLine(paper: PaperSize, base: BaseUnit, margins?: PlotMargins): PaperRect | undefined {
  let dash: number[] = [];
  let frame: Rect | undefined;
  const ctx: Record<string, unknown> = {
    strokeStyle: "",
    fillStyle: "",
    lineWidth: 1,
    setLineDash: (d: number[]) => (dash = d),
    strokeRect: (x: number, y: number, w: number, h: number) => {
      if (dash.length) frame = { x, y, w, h };
    },
  };
  drawSheet(
    new Proxy(ctx, {
      get: (t, k) => (k in t ? t[k as string] : () => {}),
      set: (t, k, v) => ((t[k as string] = v), true),
    }) as unknown as CanvasRenderingContext2D,
    CAM,
    paper,
    base,
    COLORS,
    margins,
  );
  if (!frame) return undefined;
  // ⚠ The margins dash is stroked half a pixel in, the hardware one is not.
  const half = margins ? 0.5 : 0;
  const x0 = frame.x - half;
  const y0 = frame.y - half;
  return {
    minX: (x0 - CAM.offsetX) / CAM.scale,
    maxX: (x0 + frame.w - CAM.offsetX) / CAM.scale,
    maxY: (CAM.offsetY - y0) / CAM.scale,
    minY: (CAM.offsetY - (y0 + frame.h)) / CAM.scale,
  };
}

function expectRect(got: PaperRect | null | undefined, want: PaperRect, digits = 9): void {
  expect(got, "no rectangle").toBeTruthy();
  for (const k of ["minX", "minY", "maxX", "maxY"] as const) {
    expect(got![k], k).toBeCloseTo(want[k], digits);
  }
}

/** Several stock papers, each in its own unit, BOTH ways round. */
const PAPERS: { name: string; base: BaseUnit; paper: PaperSize }[] = (
  [
    ["ANSI-A", "inches"],
    ["ANSI-D", "inches"],
    ["ARCH-D", "inches"],
    ["ISO_A4", "millimeters"],
    ["ISO_A3", "millimeters"],
    ["ISO_A1", "millimeters"],
  ] as const
).flatMap(([key, base]) => {
  const p = paperSizeIn(PAPER_SIZES[key]!, base);
  return [
    { name: `${key} landscape`, base, paper: p },
    { name: `${key} portrait`, base, paper: { width: p.height, height: p.width } },
  ];
});

const ALL_ARRANGEMENTS: ViewportArrangement[] = [
  { count: "Fit" },
  ...TWO_ARRANGEMENTS.map((how) => ({ count: "2", how }) as const),
  ...THREE_ARRANGEMENTS.map((how) => ({ count: "3", how }) as const),
  { count: "4" },
];

describe("⛔⛔ no margins: Fit fills the DASHED rectangle, not the paper", () => {
  for (const { name, base, paper } of PAPERS) {
    it(name, () => {
      const layout = new Layout("L", "Sheet", paper);
      const fit = printableArea(layout, undefined, base);
      const dashed = dashedLine(paper, base);
      expect(dashed, "the sheet drew no dashed line").toBeDefined();
      expectRect(fit, dashed!);

      // And it is NOT the paper: a quarter inch in, in the drawing's unit.
      const m = hardwareMargin(base);
      expect(m).toBeGreaterThan(0);
      expectRect(fit, { minX: m, minY: m, maxX: paper.width - m, maxY: paper.height - m });

      // The plot's FIT fits into the same size of paper.
      const into = paperToFitInto(paper, { kind: "fit" }, base);
      expect(fit!.maxX - fit!.minX).toBeCloseTo(into.width, 9);
      expect(fit!.maxY - fit!.minY).toBeCloseTo(into.height, 9);
    });
  }

  it("on a millimetre sheet the border is 6.35 mm, not a quarter of a millimetre", () => {
    const r = printableArea(new Layout("L", "S", { width: 420, height: 297 }), undefined, "millimeters");
    expectRect(r, { minX: 6.35, minY: 6.35, maxX: 413.65, maxY: 290.65 });
  });
});

describe("a PRINTER whose hardware area is known, against the fallback", () => {
  // ANSI-A in points, portrait as a queue gives it, with a border of 30 pt at
  // the top and bottom and 12 pt at the sides — so the two axes differ, and
  // neither is the quarter inch (18 pt).
  const LETTER: MediaArea = { name: "Letter", width: 612, height: 792, left: 12, right: 12, bottom: 30, top: 30 };
  const paper = { width: 11, height: 8.5 };

  it("a known area: the printer's border per axis, and the plot's fit agrees", () => {
    const border = fitBorder(paper, "inches", { kind: "printer", printer: "Desk", areas: [LETTER] });
    expect(border.source).toBe("printer");
    // Landscape on portrait media: the queue's top/bottom are this paper's sides.
    expect(border.x).toBeCloseTo(30 / 72, 12);
    expect(border.y).toBeCloseTo(12 / 72, 12);
    const r = sheetPrintableRect(paper, undefined, "inches", border);
    expectRect(r, { minX: 30 / 72, minY: 12 / 72, maxX: 11 - 30 / 72, maxY: 8.5 - 12 / 72 }, 12);
    const into = paperToFitInto(paper, { kind: "fit" }, "inches", border);
    expect(r.maxX - r.minX).toBeCloseTo(into.width, 12);
    expect(r.maxY - r.minY).toBeCloseTo(into.height, 12);
  });

  it("the fallback — no printer, or one that cannot say — is the quarter inch", () => {
    for (const output of [undefined, { kind: "pdf" } as const, { kind: "printer", printer: "Q", areas: null } as const]) {
      const border = fitBorder(paper, "inches", output);
      expectRect(sheetPrintableRect(paper, undefined, "inches", border), { minX: 0.25, minY: 0.25, maxX: 10.75, maxY: 8.25 }, 12);
    }
    // And no border argument at all is that same fallback.
    expectRect(sheetPrintableRect(paper, undefined, "inches"), { minX: 0.25, minY: 0.25, maxX: 10.75, maxY: 8.25 }, 12);
  });

  it("a known area TIGHTER than a margin wins on that side only", () => {
    const border = { x: 0.6, y: 0.1 };
    const r = sheetPrintableRect(paper, { top: 0.5, right: 0.5, bottom: 0.5, left: 0.5 }, "inches", border);
    expectRect(r, { minX: 0.6, minY: 0.5, maxX: 10.4, maxY: 8 }, 12);
  });
});

describe("with margins: unchanged where they are at least the hardware border", () => {
  const cases: { name: string; base: BaseUnit; paper: PaperSize; margins: PlotMargins }[] = [
    { name: "ARCH-D, half an inch", base: "inches", paper: { width: 36, height: 24 }, margins: { top: 0.5, right: 0.5, bottom: 0.5, left: 0.5 } },
    { name: "portrait ANSI-B, uneven", base: "inches", paper: { width: 11, height: 17 }, margins: { top: 1, right: 0.5, bottom: 3, left: 2 } },
    { name: "A3, 10 mm and a 25 mm binding edge", base: "millimeters", paper: { width: 420, height: 297 }, margins: { top: 10, right: 10, bottom: 10, left: 25 } },
  ];
  for (const { name, base, paper, margins } of cases) {
    it(name, () => {
      const want = { minX: margins.left, minY: margins.bottom, maxX: paper.width - margins.right, maxY: paper.height - margins.top };
      const fit = printableArea(new Layout("L", "S", paper), margins, base);
      expectRect(fit, want);
      expectRect(dashedLine(paper, base, margins), want);
    });
  }

  it("⚠ a margin NARROWER than the hardware border: the tighter one, per side — and the line agrees", () => {
    // Left 0.1 and top 0 are inside the quarter inch; right and bottom are not.
    const paper = { width: 17, height: 11 };
    const margins = { top: 0, right: 1, bottom: 2, left: 0.1 };
    const want = { minX: 0.25, minY: 2, maxX: 16, maxY: 10.75 };
    expectRect(printableArea(new Layout("L", "S", paper), margins, "inches"), want);
    expectRect(dashedLine(paper, "inches", margins), want);
  });
});

describe("⛔ every preset lies inside the dashed line, and together fills it", () => {
  const cases = [
    { name: "ANSI-A landscape, no margins", base: "inches" as BaseUnit, paper: { width: 11, height: 8.5 } },
    { name: "A3 portrait, no margins", base: "millimeters" as BaseUnit, paper: { width: 297, height: 420 } },
    {
      name: "ANSI-D, uneven margins",
      base: "inches" as BaseUnit,
      paper: { width: 34, height: 22 },
      margins: { top: 1, right: 0.5, bottom: 3, left: 2 },
    },
  ];
  for (const c of cases) {
    for (const a of ALL_ARRANGEMENTS) {
      it(`${c.name} — ${a.count}${"how" in a ? ` ${a.how}` : ""}`, () => {
        const dashed = dashedLine(c.paper, c.base, c.margins)!;
        expect(dashed).toBeDefined();
        const windows = arrangeViewports(printableArea(new Layout("L", "S", c.paper), c.margins, c.base)!, a);
        const eps = 1e-9;
        for (const w of windows) {
          expect(w.minX).toBeGreaterThanOrEqual(dashed.minX - eps);
          expect(w.minY).toBeGreaterThanOrEqual(dashed.minY - eps);
          expect(w.maxX).toBeLessThanOrEqual(dashed.maxX + eps);
          expect(w.maxY).toBeLessThanOrEqual(dashed.maxY + eps);
        }
        // Not merely inside: they reach the line, so none is drawn short of it.
        expect(Math.min(...windows.map((w) => w.minX))).toBeCloseTo(dashed.minX, 9);
        expect(Math.min(...windows.map((w) => w.minY))).toBeCloseTo(dashed.minY, 9);
        expect(Math.max(...windows.map((w) => w.maxX))).toBeCloseTo(dashed.maxX, 9);
        expect(Math.max(...windows.map((w) => w.maxY))).toBeCloseTo(dashed.maxY, 9);
      });
    }
  }
});
