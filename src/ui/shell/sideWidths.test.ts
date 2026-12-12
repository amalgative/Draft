import { describe, expect, it } from "vitest";
import {
  isSidePanelId,
  openingWidth,
  recordDrag,
  sideColumns,
  widthsFromLayout,
  type GroupBox,
} from "./sideWidths";
import { ACTIVITY_PANELS, LIST_PANEL_FLOOR, panelMinWidth } from "../../commands/panels";
import { useSettingsStore } from "../../state/settingsStore";
import { applyFiles, filesFor } from "../../state/settingsPersistence";

/**
 * §11.4's side widths (decided 2026-09-29): a docked side panel opens at its FLOOR
 * until the drafter drags it, and at their width afterwards.
 *
 * ⚠ Asserted against the inventory rather than literals where the number is not
 * the point, so a re-measured floor moves the test with it.
 */

const LAYERS = panelMinWidth("layers")!;
const PROPS = panelMinWidth("properties")!;

/** The shipped arrangement at 1440 x 900: drawing | Layers over Properties+History. */
const shippedBoxes = (col = LAYERS): GroupBox[] => [
  { left: 34, top: 180, width: 1406 - col, height: 574, panelIds: ["d1"], activeId: "d1" },
  { left: 1440 - col, top: 180, width: col, height: 287, panelIds: ["layers"], activeId: "layers" },
  {
    left: 1440 - col,
    top: 467,
    width: col,
    height: 287,
    panelIds: ["properties", "history"],
    activeId: "properties",
  },
];

describe("every docked side panel has a floor — which is its opening width", () => {
  it("each panel in the inventory declares one", () => {
    for (const p of ACTIVITY_PANELS) expect(p.minWidth, `${p.id} has no floor`).toBeTypeOf("number");
  });

  it("the measured ones: Properties 280, the list panels 240; Layers and the node graph keep theirs", () => {
    expect(PROPS).toBe(280);
    expect(LIST_PANEL_FLOOR).toBe(240);
    expect(LAYERS).toBe(432);
    expect(panelMinWidth("nodegraph")).toBe(700);
    for (const id of ["history", "libraries", "blocks", "xrefs", "underlays", "views", "filter"]) {
      expect(panelMinWidth(id), id).toBe(LIST_PANEL_FLOOR);
    }
  });

  it("§7.5a's library panels are side panels too; a drawing, the start panel and a 3D pane are not", () => {
    expect(isSidePanelId("library:abc")).toBe(true);
    for (const id of ["d1", "start-screen", "view3d:topRight"]) expect(isSidePanelId(id), id).toBe(false);
  });
});

describe("openingWidth", () => {
  it("never resized → the floor", () => {
    expect(openingWidth("properties", {})).toBe(PROPS);
  });

  it("resized → the drafter's width", () => {
    expect(openingWidth("properties", { properties: 360 })).toBe(360);
  });

  it("⚠ a remembered width under a RAISED floor opens at the floor", () => {
    // Layers' floor rose 400 → 432 once already; a width remembered under the old
    // one must not reopen the panel too narrow for its columns.
    expect(openingWidth("layers", { layers: 300 })).toBe(LAYERS);
  });

  it("⚠ a hand-edited junk value is ignored, not trusted (the map is user-keyed)", () => {
    expect(openingWidth("properties", { properties: "wide" })).toBe(PROPS);
    expect(openingWidth("properties", { properties: -5 })).toBe(PROPS);
    expect(openingWidth("properties", { properties: Number.NaN })).toBe(PROPS);
  });

  it("a panel that is not a side panel has none", () => {
    expect(openingWidth("d1", { d1: 500 })).toBeUndefined();
  });
});

describe("sideColumns — which column to size, and to what", () => {
  it("a fresh profile's column wants Layers' floor, and the drawing's column is never touched", () => {
    const cols = sideColumns(shippedBoxes(), {});
    expect(cols).toHaveLength(1);
    expect(cols[0]!.members).toEqual([1, 2]);
    expect(cols[0]!.target).toBe(LAYERS);
  });

  it("⛔ a column STRETCHED by the window (the measured 432 → 790) is pulled back", () => {
    const [col] = sideColumns(shippedBoxes(790), {});
    expect(col!.width).toBe(790);
    expect(col!.target, "the proportional stretch survived").toBe(LAYERS);
  });

  it("a column the drafter dragged keeps their width", () => {
    const [col] = sideColumns(shippedBoxes(520), { layers: 520, properties: 520, history: 520 });
    expect(col!.target).toBe(520);
  });

  it("the column takes the WIDEST front panel — Properties alone may be narrower than with Layers", () => {
    const alone: GroupBox[] = [
      { left: 34, top: 180, width: 1126, height: 574, panelIds: ["d1"], activeId: "d1" },
      { left: 1160, top: 180, width: 280, height: 574, panelIds: ["properties"], activeId: "properties" },
    ];
    expect(sideColumns(alone, {})[0]!.target).toBe(PROPS);
    expect(sideColumns(shippedBoxes(), {})[0]!.target, "Properties narrowed the Layers column").toBe(LAYERS);
  });

  it("⚠ a group docked BELOW the drawing is a row, not a column, and is left alone", () => {
    // Split in two, so each half has a left edge and width of its OWN — the case
    // the full-height rule exists for. (Unsplit, it would share the drawing's
    // edges and be excluded for holding a drawing, which proves nothing here.)
    const boxes: GroupBox[] = [
      { left: 34, top: 180, width: 1406, height: 400, panelIds: ["d1"], activeId: "d1" },
      { left: 34, top: 580, width: 703, height: 174, panelIds: ["history"], activeId: "history" },
      { left: 737, top: 580, width: 703, height: 174, panelIds: ["views"], activeId: "views" },
    ];
    expect(sideColumns(boxes, {}), "a row under the drawing was sized as a column").toEqual([]);
  });

  it("⚠ a column that holds a drawing is not a side column even beside side panels", () => {
    const boxes: GroupBox[] = [
      { left: 34, top: 180, width: 900, height: 574, panelIds: ["d1", "layers"], activeId: "layers" },
      { left: 934, top: 180, width: 506, height: 574, panelIds: ["views"], activeId: "views" },
    ];
    const cols = sideColumns(boxes, {});
    expect(cols.map((c) => c.members)).toEqual([[1]]);
  });
});

describe("recordDrag — a drag on the splitter is a choice, and is kept", () => {
  it("records every panel in each group whose width changed, front tab and behind", () => {
    const out = recordDrag(shippedBoxes(), shippedBoxes(520), {});
    expect(out).toEqual({ layers: 520, properties: 520, history: 520 });
  });

  it("the drawing is never recorded", () => {
    expect("d1" in recordDrag(shippedBoxes(), shippedBoxes(520), {})).toBe(false);
  });

  it("returns the SAME object when nothing moved, so the caller can skip the write", () => {
    const remembered = { layers: 500 };
    expect(recordDrag(shippedBoxes(), shippedBoxes(), remembered)).toBe(remembered);
  });

  it("keeps widths remembered for panels the drag did not touch", () => {
    const out = recordDrag(shippedBoxes(), shippedBoxes(520), { filter: 300 });
    expect(out.filter).toBe(300);
  });
});

describe("the remembered widths persist (§11.1's cascade)", () => {
  it("⚠⚠ a dragged width survives a restart — `panelWidths` is user-keyed", () => {
    const d = useSettingsStore.getInitialState().drafting;
    const f = filesFor(d, { ...d, panelWidths: { layers: 520, "library:x": 300 } });
    expect(applyFiles(d, f.settings, f.keybindings).panelWidths).toEqual({ layers: 520, "library:x": 300 });
  });

  it("a fresh profile remembers nothing, so every side panel opens at its floor", () => {
    expect(useSettingsStore.getInitialState().drafting.panelWidths).toEqual({});
  });
});

describe("widthsFromLayout — a named workspace's widths, read from the JSON", () => {
  const leaf = (views: string[], size: number) => ({ type: "leaf", data: { views, id: "g" }, size });
  const layout = (children: unknown[], orientation = "HORIZONTAL") => ({
    grid: { root: { type: "branch", data: children, size: 900 }, width: 1400, height: 900, orientation },
    panels: {},
  });

  it("a side column's saved size is its width, for every panel in it", () => {
    const out = widthsFromLayout(
      layout([
        leaf(["d1"], 900),
        { type: "branch", data: [leaf(["layers"], 450), leaf(["properties", "history"], 450)], size: 500 },
      ]),
    );
    expect(out).toEqual({ layers: 500, properties: 500, history: 500 });
  });

  it("the drawing's column yields nothing", () => {
    expect(widthsFromLayout(layout([leaf(["d1", "layers"], 1400)]))).toEqual({});
  });

  it("anything it does not recognise yields nothing, rather than throwing", () => {
    expect(widthsFromLayout(null)).toEqual({});
    expect(widthsFromLayout({ grid: {} })).toEqual({});
    expect(widthsFromLayout(layout([leaf(["layers"], 400)], "VERTICAL"))).toEqual({});
  });
});
