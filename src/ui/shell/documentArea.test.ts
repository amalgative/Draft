// @vitest-environment jsdom
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDockview, type DockviewApi } from "dockview-core";
import {
  START_PANEL,
  documentPosition,
  reconcileDocumentPanels,
  withDocumentArea,
} from "./documentArea";

/**
 * ⛔ **Drawings live in the document area, whatever a saved layout says** (fix/108).
 *
 * A test build opened a drawing saved by 0.6.5 and the dock came up top-to-bottom:
 * the side panels across the full width, the drawing tabbed beside Selection
 * filter and Properties. `documentArea.ts` has the mechanism. These drive a REAL
 * dockview (jsdom lays nothing out, but dockview's grid is its own arithmetic over
 * the sizes it is given, so the TREE and its sizes are what it really builds).
 *
 * The layouts are the shapes from the report: `NORMAL` is what 0.6.5 saved
 * (`[d5 | [side panels / filter, properties]]`), `BROKEN` what the test build
 * saved after the fall (VERTICAL, the drawing in the bottom group).
 */

const realRO = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = realRO;
});

const W = 1246;
const H = 432;

function dock(): DockviewApi {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const api = createDockview(el, {
    createComponent: () => ({ element: document.createElement("div"), init() {} }),
  });
  api.layout(W, H);
  return api;
}

/** The grid as `orientation [groups…]`, each group its panel ids joined by commas. */
function shape(api: DockviewApi): string {
  const j = api.toJSON() as unknown as { grid: { orientation: string; root: unknown } };
  const walk = (n: { type: string; data: unknown }): unknown =>
    n.type === "leaf" ? (n.data as { views: string[] }).views.join(",") : (n.data as { type: string; data: unknown }[]).map(walk);
  return `${j.grid.orientation} ${JSON.stringify(walk(j.grid.root as { type: string; data: unknown }))}`;
}

const SIDE = ["layers", "views", "underlays", "nodegraph", "libraries", "blocks", "assistant"];
const side = (id: string) => ({ id, contentComponent: id, title: id });
const drawing = (id: string, mode = "2d") => ({
  id,
  contentComponent: "drawing",
  title: "garage",
  params: { documentId: id, mode },
});
const panels = (...extra: Record<string, unknown>[]): Record<string, Record<string, unknown>> =>
  Object.fromEntries([
    ...[...SIDE, "filter", "properties"].map((id): [string, Record<string, unknown>] => [id, side(id)]),
    ...extra.map((p): [string, Record<string, unknown>] => [p.id as string, p]),
  ]);

/** 0.6.5's layout: the drawing on the left, the side column on the right. */
const NORMAL = {
  grid: {
    root: {
      type: "branch",
      size: H,
      data: [
        { type: "leaf", size: 554, data: { id: "1", views: ["d5"], activeView: "d5" } },
        {
          type: "branch",
          size: 692,
          data: [
            { type: "leaf", size: 314, data: { id: "2", views: SIDE, activeView: "layers" } },
            { type: "leaf", size: 118, data: { id: "3", views: ["filter", "properties"], activeView: "properties" } },
          ],
        },
      ],
    },
    width: W,
    height: H,
    orientation: "HORIZONTAL",
  },
  panels: panels(drawing("d5")),
  activeGroup: "1",
};

/** The test build's saved fall: VERTICAL, the drawing tabbed in with Properties. */
const BROKEN = {
  grid: {
    root: {
      type: "branch",
      size: W,
      data: [
        { type: "leaf", size: 295, data: { id: "2", views: SIDE, activeView: "layers" } },
        { type: "leaf", size: 111, data: { id: "3", views: ["filter", "properties", "d1"], activeView: "d1" } },
      ],
    },
    width: W,
    height: 406,
    orientation: "VERTICAL",
  },
  panels: panels(drawing("d1")),
  activeGroup: "3",
};

const COLUMN = `${JSON.stringify(SIDE.join(","))},"filter,properties"`;
const tabs = (...ids: string[]) => ids.map((id) => ({ id, title: id }));

/** Restore as the shell does, then reconcile against what is open. */
function restore(api: DockviewApi, layout: unknown, open: string[], prepare = true) {
  api.fromJSON((prepare ? withDocumentArea(layout, open, "Start") : layout) as Parameters<DockviewApi["fromJSON"]>[0]);
  reconcileDocumentPanels(api, tabs(...open), open[0] ?? null, "Start");
}

const widthOf = (api: DockviewApi, panelId: string) => api.getPanel(panelId)!.group.width;

describe("(a) a saved layout restores with the drawing area where it was, whatever the saved ids", () => {
  it("⛔ the report's case: a drawing saved as d5 reopens as d1 on the LEFT, the column untouched", () => {
    const api = dock();
    restore(api, NORMAL, ["d1"]);
    expect(shape(api)).toBe(`HORIZONTAL ["d1",[${COLUMN}]]`);
    // ⚠ In the SAVED group, at its saved width — not a new column of dockview's choosing.
    expect(widthOf(api, "d1")).toBe(554);
  });

  it("⛔ with nothing open, the start panel takes the saved drawing's place", () => {
    const api = dock();
    restore(api, NORMAL, []);
    expect(shape(api)).toBe(`HORIZONTAL ["${START_PANEL}",[${COLUMN}]]`);
    expect(widthOf(api, START_PANEL)).toBe(554);
  });

  it("⛔ a document area in the MIDDLE stays in the middle (a fix that only docks left would move it)", () => {
    const middle = {
      grid: {
        root: {
          type: "branch",
          size: H,
          data: [
            { type: "leaf", size: 300, data: { id: "1", views: ["layers"], activeView: "layers" } },
            { type: "leaf", size: 646, data: { id: "2", views: ["d5", "d6"], activeView: "d6" } },
            { type: "leaf", size: 300, data: { id: "3", views: ["properties"], activeView: "properties" } },
          ],
        },
        width: W,
        height: H,
        orientation: "HORIZONTAL",
      },
      panels: { layers: side("layers"), properties: side("properties"), d5: drawing("d5"), d6: drawing("d6") },
      activeGroup: "3",
    };
    const api = dock();
    restore(api, middle, ["d1", "d2"]);
    expect(shape(api)).toBe(`HORIZONTAL ["layers","d1,d2","properties"]`);
    // The same layout handed over raw: the drawings no longer go where they were.
    const raw = dock();
    restore(raw, middle, ["d1", "d2"], false);
    expect(shape(raw)).not.toBe(`HORIZONTAL ["layers","d1,d2","properties"]`);
  });

  it("⛔ OPEN's per-drawing layout (the path the report took): applied over a live dock, the drawing stays on the left", () => {
    const api = dock();
    restore(api, NORMAL, []); // the boot
    reconcileDocumentPanels(api, tabs("d1"), "d1", "Start"); // OPEN mints d1
    expect(shape(api)).toBe(`HORIZONTAL ["d1",[${COLUMN}]]`);
    // …and then applies the layout stored IN the drawing, which names d5.
    api.fromJSON(withDocumentArea(NORMAL, ["d1"], "Start") as unknown as Parameters<DockviewApi["fromJSON"]>[0]);
    reconcileDocumentPanels(api, tabs("d1"), "d1", "Start");
    expect(shape(api)).toBe(`HORIZONTAL ["d1",[${COLUMN}]]`);
  });

  it("a saved drawing that IS open now comes back as itself, its params kept (a 3D pane stays 3D)", () => {
    const layout = { ...NORMAL, panels: panels(drawing("d5", "3d")) };
    const out = withDocumentArea(layout, ["d5"], "Start") as typeof NORMAL;
    expect(out.grid.root.data[0]).toMatchObject({ data: { views: ["d5"], activeView: "d5" } });
    expect(out.panels.d5).toMatchObject({ params: { documentId: "d5", mode: "3d" } });
    expect(out.panels[START_PANEL]).toBeUndefined();
  });

  it("only the FIRST document group is kept; another is removed and its room given to its neighbours", () => {
    const split = {
      grid: {
        root: {
          type: "branch",
          size: H,
          data: [
            {
              type: "branch",
              size: 600,
              data: [
                { type: "leaf", size: 216, data: { id: "1", views: ["d5"] } },
                { type: "leaf", size: 216, data: { id: "4", views: ["d6"] } },
              ],
            },
            { type: "leaf", size: 646, data: { id: "2", views: ["layers"], activeView: "layers" } },
          ],
        },
        width: W,
        height: H,
        orientation: "HORIZONTAL",
      },
      panels: { layers: side("layers"), d5: drawing("d5"), d6: drawing("d6") },
      activeGroup: "4",
    };
    const api = dock();
    restore(api, split, ["d1"]);
    expect(shape(api)).toBe(`HORIZONTAL ["d1","layers"]`);
    const out = withDocumentArea(split, [], "Start") as unknown as { activeGroup: string; panels: Record<string, unknown> };
    // The active group was the one removed: the document area takes over.
    expect(out.activeGroup).toBe("1");
    expect(Object.keys(out.panels).sort()).toEqual(["layers", START_PANEL]);
  });

  it("a floating group gives its drawing up, and goes when that leaves it empty", () => {
    const floating = {
      ...NORMAL,
      panels: panels(drawing("d5"), drawing("d6")),
      floatingGroups: [
        { data: { id: "9", views: ["d6"], activeView: "d6" }, position: { left: 10, top: 10, width: 200, height: 200 } },
      ],
    };
    const out = withDocumentArea(floating, [], "Start") as unknown as { floatingGroups: unknown[] };
    expect(out.floatingGroups).toEqual([]);
  });

  it("leaves what is not a dockview layout alone (fromJSON and §13.1's fallback decide)", () => {
    for (const odd of [null, 7, "x", [], {}, { grid: {}, panels: {} }, { grid: { root: { type: "leaf" } }, panels: {} }]) {
      expect(withDocumentArea(odd, [], "Start")).toBe(odd);
    }
  });

  it("does not change the layout it is handed", () => {
    const before = JSON.stringify(BROKEN);
    withDocumentArea(BROKEN, ["d1"], "Start");
    expect(JSON.stringify(BROKEN)).toBe(before);
  });
});

describe("(b) opening a drawing ALWAYS lands it in the document area", () => {
  /** The side column alone, its Properties group ACTIVE — no drawing, no start panel. */
  function sideOnly(): DockviewApi {
    const api = dock();
    api.addPanel({ id: "layers", component: "layers", title: "Layers" });
    api.addPanel({ id: "properties", component: "properties", title: "Properties", position: { referencePanel: "layers", direction: "below" } });
    api.getPanel("properties")!.api.setActive();
    return api;
  }

  it("⛔ with nothing to dock onto, a drawing opens in a NEW group on the LEFT — never the active side group", () => {
    const api = sideOnly();
    reconcileDocumentPanels(api, tabs("d1"), "d1", "Start");
    expect(shape(api)).toBe(`HORIZONTAL ["d1",["layers","properties"]]`);
    expect(api.getPanel("properties")!.group.panels.map((p) => p.id)).toEqual(["properties"]);
  });

  it("⛔ the report's mechanism, through a RAW restore: no panel this session knows, the drawing still goes left", () => {
    const api = dock();
    restore(api, NORMAL, ["d1"], false);
    expect(shape(api)).toBe(`HORIZONTAL ["d1",[${COLUMN}]]`);
  });

  it("docks onto another open drawing, else onto the start panel", () => {
    const api = sideOnly();
    expect(documentPosition(api, "d1", ["d1"])).toEqual({ position: { direction: "left" } });
    reconcileDocumentPanels(api, tabs("d1"), "d1", "Start");
    expect(documentPosition(api, "d2", ["d1", "d2"])).toEqual({ position: { referencePanel: "d1", direction: "within" } });
    reconcileDocumentPanels(api, [], null, "Start");
    expect(documentPosition(api, "d3", ["d3"])).toEqual({ position: { referencePanel: START_PANEL, direction: "within" } });
    const empty = dock();
    expect(documentPosition(empty, "d1", ["d1"])).toEqual({});
  });
});

describe("(c) a layout already saved broken is HEALED on load", () => {
  it("⛔ the owner's saved fall, nothing open: the start panel on the LEFT of the side column, horizontal", () => {
    const api = dock();
    restore(api, BROKEN, []);
    expect(shape(api)).toBe(`HORIZONTAL ["${START_PANEL}",[${COLUMN}]]`);
  });

  it("⛔ …and with the very drawing it names open (same id): out of the Properties group, into its own on the left", () => {
    const api = dock();
    restore(api, BROKEN, ["d1"]);
    expect(shape(api)).toBe(`HORIZONTAL ["d1",[${COLUMN}]]`);
    // Without the healing, that drawing's panel is simply restored where it was saved.
    const raw = dock();
    restore(raw, BROKEN, ["d1"], false);
    expect(shape(raw)).toBe(`VERTICAL [${JSON.stringify(SIDE.join(","))},"filter,properties,d1"]`);
  });

  it("the side column keeps its stacking and its groups, and the active group stays active", () => {
    const out = withDocumentArea(BROKEN, [], "Start") as unknown as {
      grid: { orientation: string; root: { size: number; data: { size: number; data: unknown }[] } };
      activeGroup: string;
    };
    expect(out.grid.orientation).toBe("HORIZONTAL");
    expect(out.grid.root.size).toBe(406);
    const [docs, column] = out.grid.root.data;
    expect(docs!.size + column!.size).toBe(W);
    expect(column!.data).toEqual([
      { type: "leaf", size: 295, data: { id: "2", views: SIDE, activeView: "layers" } },
      { type: "leaf", size: 111, data: { id: "3", views: ["filter", "properties"], activeView: "filter" } },
    ]);
    // The active group was the Properties group, which survives: it stays active.
    expect(out.activeGroup).toBe("3");
  });

  it("a horizontal grid with the drawing tabbed into a side group gets a document group put back at its left", () => {
    const mixed = {
      grid: {
        root: {
          type: "branch",
          size: H,
          data: [
            { type: "leaf", size: 600, data: { id: "1", views: ["layers"], activeView: "layers" } },
            { type: "leaf", size: 646, data: { id: "2", views: ["properties", "d3"], activeView: "d3" } },
          ],
        },
        width: W,
        height: H,
        orientation: "HORIZONTAL",
      },
      panels: { layers: side("layers"), properties: side("properties"), d3: drawing("d3") },
    };
    const api = dock();
    restore(api, mixed, ["d1"]);
    expect(shape(api)).toBe(`HORIZONTAL ["d1","layers","properties"]`);
  });
});

/** The shell's source, read as text (`activeTabVisible.test.ts`'s form). */
const SHELL = import.meta.glob("../App.tsx", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

describe("the shell uses them (a rule nothing calls fixes nothing)", () => {
  const app = Object.values(SHELL)[0]!.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

  it("⛔ EVERY `fromJSON` the shell makes reads a layout through `withDocumentArea`", () => {
    const calls = [...app.matchAll(/\.fromJSON\(([\s\S]*?)\)\s*as Parameters/g)];
    expect(calls.length).toBeGreaterThanOrEqual(2);
    for (const [, arg] of calls) expect(arg).toMatch(/withDocumentArea\(/);
    // …and no `fromJSON` escapes that form.
    expect(app.match(/\.fromJSON\(/g)!.length).toBe(calls.length);
  });

  it("⛔ the document reconciler is `reconcileDocumentPanels`, and the shell adds no drawing panel of its own without a position", () => {
    expect(app).toMatch(/\breconcileDocumentPanels\(/);
    expect(app).not.toMatch(/component:\s*"drawing"[^}]*\.\.\.\(reference/);
  });
});
