// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SheetPanel } from "./SheetPanel";
import { CREATE_CHOICES, type CreateChoice } from "./sheetPanelModel";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine, type ViewportEntity } from "../../engine/scene/entity";
import { viewportRect, type PaperSize } from "../../engine/scene/layout";
import { pt } from "../../engine/geometry/vec";
import { CommandSession } from "../../commands/session";
import { resetLanguageSource, setLanguageSource, t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import type { PlotMargins } from "../common/plotDialogModel";

/**
 * ⛔⛔ **Each Add… item's ICON is the arrangement that item MAKES** (requested 2026-10-19).
 *
 * The Sheet panel's Viewports ▸ Add… menu pictures each arrangement — the sheet's outline with
 * the windows in it — beside its words. The icon is drawn from `arrangeViewports`, the function
 * MVIEW places its windows with, on the sheet's own paper and printable area. This file does
 * not take that on trust: for EVERY item it opens the real menu, reads the icon's SVG, picks the
 * item — which runs MVIEW with the item's words, as typing them would — and compares the windows
 * MVIEW made with the icon's rectangles, both normalised to the printable area they divide.
 *
 * ⚠ TWO sheets, because one could not tell some mistakes apart: a landscape Letter sheet with no
 * margins, and a PORTRAIT one with uneven margins, where a picture drawn on a fixed landscape
 * box, or one that forgot the margins, comes out a different shape.
 *
 * ⛔ **The no-margin sheet's windows are INSIDE its dashed hardware line** (ruled 2026-10-19,
 * "Inside the dashed line"), a quarter inch in, not on the paper's edge — asserted on the
 * windows MVIEW made, in paper units (`printable` below). ⚠ In the icon a quarter inch on
 * Letter is under half a pixel, so the PICTURE cannot show it; that the icon and MVIEW divide
 * the same rectangle is what the per-window comparison proves.
 *
 * ⚠ The icon is on whole pixels (`arrangementIcon.tsx`), so each edge may sit up to half a
 * pixel from the exact one, and the normalisation divides by a rounded size too: the tolerance
 * is ONE icon pixel, stated per axis. Two arrangements differ by far more — half the box.
 */

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
  resetLanguageSource();
});

const settle = () => new Promise((r) => setTimeout(r, 0));
async function flush() {
  await act(async () => {
    for (let i = 0; i < 20; i++) await settle();
  });
}

interface Sheet {
  readonly name: string;
  readonly paper: PaperSize;
  readonly margins?: PlotMargins;
  /** Where the windows must land on the paper, in its units (y up): inside the dashed line. */
  readonly printable: { minX: number; minY: number; maxX: number; maxY: number };
}

const SHEETS: readonly Sheet[] = [
  {
    name: "landscape Letter, no margins — inside the quarter-inch hardware line",
    paper: { width: 11, height: 8.5 },
    printable: { minX: 0.25, minY: 0.25, maxX: 10.75, maxY: 8.25 },
  },
  {
    name: "portrait, uneven margins",
    paper: { width: 17, height: 22 },
    margins: { top: 1, right: 0.5, bottom: 3, left: 2 },
    printable: { minX: 2, minY: 3, maxX: 16.5, maxY: 21 },
  },
];

function setup(sheet: Sheet) {
  setLanguageSource(() => "en-US");
  const drawing = new Drawing("d", "D");
  drawing.add(makeLine("m1", pt(0, 0), pt(480, 240), "0"));
  if (sheet.margins) {
    drawing.savePageSetup({
      name: "Issue",
      paperIs: "sheet",
      scaleMode: { kind: "actual" },
      areaId: "sheet",
      monochrome: false,
      default: true,
      margins: sheet.margins,
    } as never);
  }
  const layout = drawing.addLayout("Sheet1", sheet.paper);
  drawing.setActiveSpace(layout.id);
  const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<SheetPanel drawing={drawing} session={session} />));
  return { drawing, layout, el: host };
}

const CHOICES = Object.keys(CREATE_CHOICES) as CreateChoice[];
/** The item's words, from the catalogue — so an item is found by what a drafter READS. */
const wordsOf = (k: CreateChoice) => t(`sheetPanel.create.${k}` as StringKey);

function openAdd(el: HTMLElement): HTMLElement[] {
  const box = el.querySelector<HTMLButtonElement>(`button[role="combobox"][aria-label="${t("sheetPanel.aria.create")}"]`);
  if (!box) throw new Error("no Add… dropdown");
  act(() => box.click());
  return [...document.querySelectorAll<HTMLElement>('[role="option"]')];
}

interface Edges {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A `rect`'s pixel edges, back from the half-pixel the stroke is centred on. */
function edgesOf(r: Element): Edges {
  const n = (a: string) => Number(r.getAttribute(a));
  return { left: n("x") - 0.5, top: n("y") - 0.5, right: n("x") - 0.5 + n("width"), bottom: n("y") - 0.5 + n("height") };
}

const union = (rs: readonly Edges[]): Edges => ({
  left: Math.min(...rs.map((r) => r.left)),
  top: Math.min(...rs.map((r) => r.top)),
  right: Math.max(...rs.map((r) => r.right)),
  bottom: Math.max(...rs.map((r) => r.bottom)),
});

/** Each rect as fractions of `of` — y DOWN, as the icon draws. */
const normalised = (rs: readonly Edges[], of: Edges) =>
  rs.map((r) => ({
    left: (r.left - of.left) / (of.right - of.left),
    right: (r.right - of.left) / (of.right - of.left),
    top: (r.top - of.top) / (of.bottom - of.top),
    bottom: (r.bottom - of.top) / (of.bottom - of.top),
  }));

describe("⛔ every Add… item draws an icon", () => {
  it("ten items, each with one aria-hidden SVG holding the sheet and at least one window", () => {
    const { el } = setup(SHEETS[0]!);
    const options = openAdd(el);
    expect(options.map((o) => o.textContent)).toEqual(CHOICES.map(wordsOf));
    expect(options).toHaveLength(10);
    for (const o of options) {
      const svgs = o.querySelectorAll("svg");
      expect(svgs, `"${o.textContent}" has no icon`).toHaveLength(1);
      const svg = svgs[0]!;
      expect(svg.getAttribute("aria-hidden"), "the icon must not be read out — the words are the name").toBe("true");
      expect(svg.textContent, "the icon holds text, which would join the option's accessible name").toBe("");
      expect(svg.querySelectorAll('rect[data-part="sheet"]')).toHaveLength(1);
      expect(svg.querySelectorAll('rect[data-part="window"]').length).toBeGreaterThan(0);
      // ⚠ No colour of its own: the row's, so it follows both themes and the highlight.
      for (const r of svg.querySelectorAll("rect")) {
        for (const a of ["fill", "stroke"]) {
          const v = r.getAttribute(a);
          expect(v === null || v === "none" || v === "currentColor", `a rect's ${a} is ${v}`).toBe(true);
        }
      }
    }
  });

  it("crisp: every edge on a whole pixel, every 1 px stroke centred half a pixel in", () => {
    const { el } = setup(SHEETS[1]!);
    for (const o of openAdd(el)) {
      for (const r of o.querySelectorAll("rect")) {
        for (const a of ["x", "y"]) expect(Number(r.getAttribute(a)) % 1, `${a} of a rect in "${o.textContent}"`).toBe(0.5);
        for (const a of ["width", "height"]) expect(Number.isInteger(Number(r.getAttribute(a)))).toBe(true);
      }
    }
  });
});

for (const sheet of SHEETS) {
  describe(`⛔ each icon is the windows its item makes — ${sheet.name}`, () => {
    for (const k of CHOICES) {
      it(`"${wordsOf(k)}"`, async () => {
        const { el, layout } = setup(sheet);
        const option = openAdd(el).find((o) => o.textContent === wordsOf(k));
        expect(option, `no item reading "${wordsOf(k)}"`).toBeDefined();
        const svg = option!.querySelector("svg")!;
        const sheetEdges = edgesOf(svg.querySelector('rect[data-part="sheet"]')!);
        const icon = [...svg.querySelectorAll('rect[data-part="window"]')].map(edgesOf);

        // The SHEET in the icon is this sheet's shape, to a pixel.
        const sw = sheetEdges.right - sheetEdges.left;
        const sh = sheetEdges.bottom - sheetEdges.top;
        expect(Math.abs(sw / sh - sheet.paper.width / sheet.paper.height) * Math.min(sw, sh)).toBeLessThanOrEqual(1);

        // Pick the item: MVIEW runs with its words, as typed.
        act(() => {
          option!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
        });
        await flush();
        const made = [...layout.space.all()]
          .filter((e): e is ViewportEntity => e.type === "viewport")
          .map(viewportRect)
          // Paper Y up, to the icon's y down: negate.
          .map((r) => ({ left: r.minX, right: r.maxX, top: -r.maxY, bottom: -r.minY }));
        expect(made.length, "the item made no windows").toBeGreaterThan(0);
        expect(icon, `"${wordsOf(k)}" makes ${made.length} windows and its icon shows ${icon.length}`).toHaveLength(made.length);

        // Where the windows sit ON THE SHEET: the printable area inside the paper.
        const printable = union(made);
        const want = sheet.printable;
        for (const [got, exp, side] of [
          [printable.left, want.minX, "left"],
          [printable.right, want.maxX, "right"],
          [-printable.bottom, want.minY, "bottom"],
          [-printable.top, want.maxY, "top"],
        ] as const) {
          expect(got, `the windows' ${side} edge on the paper`).toBeCloseTo(exp, 9);
        }
        const iconArea = union(icon);
        const paperH = sheet.paper.height;
        const onPaper = {
          left: printable.left / sheet.paper.width,
          right: printable.right / sheet.paper.width,
          top: (paperH + printable.top) / paperH,
          bottom: (paperH + printable.bottom) / paperH,
        };
        const [onIcon] = normalised([iconArea], sheetEdges);
        for (const side of ["left", "right", "top", "bottom"] as const) {
          const px = side === "left" || side === "right" ? sw : sh;
          expect(Math.abs(onIcon![side] - onPaper[side]) * px, `the printable area's ${side} edge`).toBeLessThanOrEqual(1);
        }

        // And each window, as a fraction of the area they divide.
        const wantN = normalised(made, printable);
        const got = normalised(icon, iconArea);
        const aw = iconArea.right - iconArea.left;
        const ah = iconArea.bottom - iconArea.top;
        wantN.forEach((w, i) => {
          const g = got[i]!;
          for (const side of ["left", "right"] as const) {
            expect(Math.abs(g[side] - w[side]) * aw, `window ${i + 1}'s ${side} edge, in icon pixels`).toBeLessThanOrEqual(1);
          }
          for (const side of ["top", "bottom"] as const) {
            expect(Math.abs(g[side] - w[side]) * ah, `window ${i + 1}'s ${side} edge, in icon pixels`).toBeLessThanOrEqual(1);
          }
        });
      });
    }
  });
}
