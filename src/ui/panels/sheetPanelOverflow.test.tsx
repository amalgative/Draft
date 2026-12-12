// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SheetPanel } from "./SheetPanel";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { DEFAULT_APPEARANCE, makeLine, type ViewportEntity } from "../../engine/scene/entity";
import { makeViewportFields } from "../../engine/scene/layout";
import { pt } from "../../engine/geometry/vec";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";
import { boundedTrack, givesWay, rigidTables, tracks } from "../../testing/narrowDock";

/**
 * ⛔ **The Sheet panel never scrolls SIDEWAYS** (drive of 2026-10-19).
 *
 * In the ~270 px top dock group, less the 10 px styled scrollbar `tokens.css` gives every
 * panel, the panel showed a horizontal scrollbar and moved sideways. Measured in WebKitGTK
 * (and Chromium) at 260 px: the print setup grid stood 293 px wide, the viewports table 281,
 * and the overrides grid 346 with one long layer name. Each was sized by its contents'
 * MINIMUM width, and a `Select`'s minimum is its whole label (`.uisel` never wraps):
 *
 * - a plain `1fr` track is `minmax(auto, 1fr)`, so the value column grew to the widest label,
 *   "None — the built-in settings";
 * - a table column is never narrower than the widest thing in it, so the scale column held
 *   `1/4" = 1'-0"` and the layer column held `Annotation_Existing_Walls`.
 *
 * The fix gives each of them a column whose minimum is ZERO, so the column narrows and its
 * contents ellipsize (a `Select`) or wrap (a name) instead of pushing the panel wider.
 *
 * ⚠ jsdom lays nothing out, so this cannot measure a width. It pins the property whose ABSENCE
 * was measured to overflow — the same way `dockStacking.test.ts` pins the scrollbar rule —
 * and it reads every grid and every table the panel renders rather than the three it has
 * today, so a new section built the old way fails here too. What it cannot see: a column of
 * FIXED-width things (toggles, a colour well) wider than the panel by themselves.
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

/** A sheet with two viewports, one CHOSEN so the overrides grid shows, and a long layer name. */
function render(): HTMLElement {
  setLanguageSource(() => "en-US");
  const drawing = new Drawing("d", "D");
  drawing.setLayers([
    ...defaultLayers(),
    { ...defaultLayers()[0]!, id: "A-WALL", name: "Annotation_Existing_Walls", color: "#00ff00", lineweight: 0.5 },
  ]);
  drawing.add(makeLine("m1", pt(0, 0), pt(480, 240), "A-WALL"));
  const layout = drawing.addLayout("Sheet1", { width: 36, height: 24 });
  drawing.setActiveSpace(layout.id);
  const vp = (id: string, x: number): ViewportEntity => ({
    id,
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(pt(x, 12), 14, 20, { target: pt(240, 120), scale: 1 / 48 }),
  });
  drawing.add(vp("v1", 10));
  drawing.add(vp("v2", 27));
  drawing.setSelection(["v1"]);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<SheetPanel drawing={drawing} />));
  return host;
}

describe("⛔ nothing in the Sheet panel is wider than the dock gives it", () => {
  it("every CSS grid's tracks have a minimum that is a length or zero, never its contents'", () => {
    const el = render();
    const grids = [...el.querySelectorAll<HTMLElement>("*")].filter((n) => n.style.display === "grid");
    // ⚠ The print setup grid at least, or this proves nothing; the scale cells' wrappers too.
    expect(grids.some((g) => g.querySelector('[aria-label="Paper"]'))).toBe(true);
    const unbounded = grids.flatMap((g) =>
      tracks(g.style.gridTemplateColumns)
        .filter((tr) => !boundedTrack(tr))
        .map((tr) => `${tr} in "${g.style.gridTemplateColumns}"`),
    );
    expect(unbounded).toEqual([]);
  });

  it("every table has a column that gives way, in every row", () => {
    const el = render();
    const tables = [...el.querySelectorAll("table")];
    // The viewports table and the chosen viewport's overrides grid.
    expect(tables).toHaveLength(2);
    expect(rigidTables(el)).toEqual([]);
  });

  it("the column that gives way is the SCALE in the viewports list and the LAYER in the overrides", () => {
    const el = render();
    const scale = el.querySelector('tr[data-viewport="v1"] [aria-label="Scale of viewport 1"]');
    expect(scale).not.toBeNull();
    expect(givesWay(scale!.closest("td")!)).toBe(true);
    const layer = el.querySelector<HTMLTableCellElement>('tr[data-layer="A-WALL"] td');
    expect(layer?.textContent).toBe("Annotation_Existing_Walls");
    expect(givesWay(layer!)).toBe(true);
  });
});
