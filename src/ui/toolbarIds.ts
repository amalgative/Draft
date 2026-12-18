import type { RibbonDock, RibbonIconSize } from "./ribbonLayout";

/**
 * fix/112's five toolbars — one per ribbon tab — and their shipped settings.
 *
 * ⚠ A module of its own, importing nothing but types, so `settingsStore` can
 * take the defaults without importing the command registry (`toolbarModel.ts`
 * reads `groups.ts`, and the registry's commands import the store).
 */
export const TOOLBAR_IDS = [
  "draw",
  "modify",
  "annotate",
  "structure",
  "model",
  "surfaces",
  "parametric",
  "output",
  "visualize",
  "cam",
  "bim",
] as const;
export type ToolbarId = (typeof TOOLBAR_IDS)[number];

/**
 * ⚠ All OFF: a drafter turns on the ones they want. The old single switch's two
 * strips come back through `settingsStore`'s `withToolbarRules`: the master
 * turned on with none chosen shows Draw and Modify, at the top — which is also
 * how a profile saved with `TOOLBAR 1` before fix/112 opens unchanged.
 */
export const DEFAULT_TOOLBAR_SHOWN: Record<ToolbarId, boolean> = {
  draw: false,
  modify: false,
  annotate: false,
  structure: false,
  model: false,
  surfaces: false,
  parametric: false,
  output: false,
  visualize: false,
  cam: false,
  bim: false,
};
export const DEFAULT_TOOLBAR_DOCK: Record<ToolbarId, ToolbarPlace> = {
  draw: "top",
  modify: "top",
  annotate: "top",
  structure: "top",
  model: "top",
  surfaces: "top",
  parametric: "top",
  output: "top",
  visualize: "top",
  cam: "top",
  bim: "top",
};
/**
 * ⛔ fix/121 (2026-10-31): a TOOLBAR's sizes — the ribbon's three and two larger.
 * The owner: *"i think the toolbar size icons should have 2 more larger sizes"*.
 * Toolbars only: the ribbon and the properties bar keep `RIBBON_ICON_SIZES`.
 */
export const TOOLBAR_SIZES = ["small", "medium", "large", "xlarge", "xxlarge"] as const satisfies readonly (
  | RibbonIconSize
  | string
)[];
export type ToolbarSize = (typeof TOOLBAR_SIZES)[number];
/** Icon px per size. ⚠ Medium is 18 — the toolbar as it shipped; Large was 24, then +8 each. */
export const TOOLBAR_ICON_PX: Record<ToolbarSize, number> = { small: 14, medium: 18, large: 24, xlarge: 32, xxlarge: 40 };

/**
 * ⛔ fix/123 (2026-10-31): ONE icon size for every toolbar. The owner: *"if you
 * set a size of toolbar icons it would be universal"*. Medium is the toolbar as
 * it shipped. (fix/112–121 kept one per toolbar, `toolbarSize`.)
 */
export const DEFAULT_TOOLBAR_ICON_SIZE: ToolbarSize = "medium";

/**
 * fix/113: how many ROWS a toolbar's buttons lie in when docked top or bottom,
 * or COLUMNS when docked left or right — one setting read by orientation, as the
 * ribbon's `ribbonLines` is. 1 to 4.
 */
export const TOOLBAR_LINES = [1, 2, 3, 4] as const;
export type ToolbarLines = (typeof TOOLBAR_LINES)[number];
export const DEFAULT_TOOLBAR_LINES: Record<ToolbarId, ToolbarLines> = {
  draw: 1,
  modify: 1,
  annotate: 1,
  structure: 1,
  model: 1,
  surfaces: 1,
  parametric: 1,
  output: 1,
  visualize: 1,
  cam: 1,
  bim: 1,
};

/**
 * fix/113: the toolbars' ORDER along their edges — one list, read per edge
 * (`toolbarsOnEdge` keeps the ones docked there, in this order). A drag drops a
 * toolbar at the pointer's place in it; docking from a menu or Settings moves
 * it to the end.
 */
export const DEFAULT_TOOLBAR_ORDER: readonly ToolbarId[] = TOOLBAR_IDS;

/**
 * ⛔ fix/114 (2026-10-31): where a toolbar is — one of the four edges, or
 * FLOATING over the drawing area. The owner: *"option to undock the tool bars
 * should be a thing"*, ruled for the five toolbars only; the ribbon and the
 * properties bar stay docked.
 */
export type ToolbarPlace = RibbonDock | "float";

/**
 * Where a floating toolbar sits: its top-left as a FRACTION of the drawing
 * area's width and height, so it keeps its place when the window is resized;
 * it is clamped on screen when drawn. Staggered so two floated by a menu do not
 * land on each other.
 */
export interface FloatAt {
  readonly x: number;
  readonly y: number;
}
export const DEFAULT_TOOLBAR_FLOAT: Record<ToolbarId, FloatAt> = {
  draw: { x: 0.05, y: 0.05 },
  modify: { x: 0.05, y: 0.2 },
  annotate: { x: 0.05, y: 0.35 },
  structure: { x: 0.05, y: 0.5 },
  model: { x: 0.05, y: 0.65 },
  surfaces: { x: 0.12, y: 0.12 },
  parametric: { x: 0.12, y: 0.27 },
  output: { x: 0.12, y: 0.42 },
  visualize: { x: 0.12, y: 0.57 },
  cam: { x: 0.18, y: 0.18 },
  bim: { x: 0.18, y: 0.33 },
};

/**
 * ⛔ fix/121: ROWS (top/bottom) or COLUMNS (sides) belong to the EDGE. The
 * owner: *"if you set the number of rows on a toolbar that is docked in a
 * location, all of the other toolbars that are docked in the location should
 * also go to that number of rows"*. A toolbar moved to another edge takes that
 * edge's count. (`toolbarLines`, per toolbar, now holds a floating PALETTE's.)
 */
export const DEFAULT_TOOLBAR_EDGE_LINES: Record<RibbonDock, ToolbarLines> = { top: 1, bottom: 1, left: 1, right: 1 };

/**
 * ⛔ fix/121: which floating PALETTE each toolbar is in — toolbars floating with
 * the same value are one palette. The owner: *"if you undock a tool bar and have
 * it floating in window space you should be able to dock it to other toolbars in
 * space"* — he chose JOIN ONE PALETTE. Each starts in its own, named for itself.
 */
export const DEFAULT_TOOLBAR_PALETTE: Record<ToolbarId, string> = {
  draw: "draw",
  modify: "modify",
  annotate: "annotate",
  structure: "structure",
  model: "model",
  surfaces: "surfaces",
  parametric: "parametric",
  output: "output",
  visualize: "visualize",
  cam: "cam",
  bim: "bim",
};

const EDGES: readonly RibbonDock[] = ["top", "bottom", "left", "right"];

/**
 * ⛔ fix/121 MIGRATION, applied when settings are read: a profile saved with the
 * old per-toolbar rows and no per-edge ones gets, for each edge, the LARGEST
 * count among the toolbars SHOWN at that edge (or among all docked there when
 * none is shown) — so no toolbar a drafter can see gets fewer rows than it had.
 * An edge with no toolbar keeps 1. Pure, and typed loosely because it reads a
 * file.
 */
export function migrateEdgeLines(saved: unknown, merged: {
  readonly showToolbars: boolean;
  readonly toolbarShown: Readonly<Record<ToolbarId, boolean>>;
  readonly toolbarDock: Readonly<Record<ToolbarId, ToolbarPlace>>;
  readonly toolbarLines: Readonly<Record<ToolbarId, ToolbarLines>>;
}): Record<RibbonDock, ToolbarLines> | null {
  const raw = saved as { toolbarEdgeLines?: unknown; toolbarLines?: unknown } | null;
  if (!raw || typeof raw !== "object" || raw.toolbarEdgeLines !== undefined || raw.toolbarLines === undefined) return null;
  const out = { ...DEFAULT_TOOLBAR_EDGE_LINES };
  for (const edge of EDGES) {
    const docked = TOOLBAR_IDS.filter((id) => (merged.toolbarDock[id] ?? "top") === edge);
    const shown = docked.filter((id) => merged.showToolbars && merged.toolbarShown[id]);
    const from = shown.length ? shown : docked;
    if (from.length) out[edge] = Math.max(...from.map((id) => merged.toolbarLines[id] ?? 1)) as ToolbarLines;
  }
  return out;
}

/**
 * ⛔ fix/123 MIGRATION, applied when settings are read: a profile saved with the
 * old per-toolbar sizes (`toolbarSize`) and no universal one gets the LARGEST of
 * them among the toolbars SHOWN (or among all five when none is shown) — the
 * owner's pick, and the one that never shrinks a toolbar a drafter can see. A
 * value that is not one of the five sizes is ignored. Pure; typed loosely
 * because it reads a file.
 */
export function migrateToolbarIconSize(saved: unknown, merged: {
  readonly showToolbars: boolean;
  readonly toolbarShown: Readonly<Record<ToolbarId, boolean>>;
}): ToolbarSize | null {
  const raw = saved as { toolbarIconSize?: unknown; toolbarSize?: unknown } | null;
  if (!raw || typeof raw !== "object" || raw.toolbarIconSize !== undefined) return null;
  const old = raw.toolbarSize;
  if (!old || typeof old !== "object") return null;
  const sizes = old as Record<string, unknown>;
  const shown = TOOLBAR_IDS.filter((id) => merged.showToolbars && merged.toolbarShown[id]);
  const from = shown.length ? shown : TOOLBAR_IDS;
  let best = -1;
  for (const id of from) {
    const i = (TOOLBAR_SIZES as readonly unknown[]).indexOf(sizes[id] ?? DEFAULT_TOOLBAR_ICON_SIZE);
    if (i > best) best = i;
  }
  return best < 0 ? null : TOOLBAR_SIZES[best]!;
}
