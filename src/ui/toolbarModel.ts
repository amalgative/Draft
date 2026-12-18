import { COMMAND_GROUPS } from "../commands/groups";
import { registry } from "../commands/registry";
import type { CommandCategory } from "../commands/categories";
import type { StringKey } from "../i18n/catalog";
import { useSettingsStore } from "../state/settingsStore";
import type { RibbonDock } from "./ribbonLayout";
import {
  DEFAULT_TOOLBAR_EDGE_LINES,
  DEFAULT_TOOLBAR_FLOAT,
  DEFAULT_TOOLBAR_ORDER,
  TOOLBAR_IDS,
  type FloatAt,
  type ToolbarId,
  type ToolbarLines,
  type ToolbarPlace,
  type ToolbarSize,
} from "./toolbarIds";

/**
 * ⛔⛔ **ONE TOOLBAR PER RIBBON TAB — fix/112, 2026-10-31.** The owner: *"you
 * should be able to turn on/off different toolbars currently it looks like it is
 * only draw and modify, you should be able to have options for annotate,
 * structure and model with the ability to have the different toolbars in
 * different places in the ui"*. He chose one toolbar per tab.
 *
 * ⛔ **Still no toolbar-specific command list** (spec.md §11.6): a toolbar is a
 * few of its tab's `groups.ts` groups, named by TITLE, and its buttons are those
 * groups' commands, read from `COMMAND_GROUPS` — so a toolbar cannot drift from
 * the ribbon or the menu. `toolbarModel.test.ts` fails if one lists a command.
 *
 * ⚠ Pure apart from the two store writes at the bottom, so which buttons a
 * toolbar holds is a table of assertions.
 */

export { TOOLBAR_IDS, type ToolbarId } from "./toolbarIds";

export interface ToolbarDef {
  readonly id: ToolbarId;
  readonly category: CommandCategory;
  /** Group titles from `groups.ts`, in order — deliberately few: a strip, not the tab. */
  readonly groups: readonly string[];
  /** Its name, as menus and Settings show it. */
  readonly nameKey: StringKey;
  /** fix/121: its ribbon tab's name, for a joined palette's title ("Draw · Modify"). */
  readonly shortKey: StringKey;
}

/**
 * Which groups each tab's toolbar carries. ⚠ The choices are recorded with
 * their reasons in spec.md §11.6:
 *
 *   · Draw: Lines, Curves — unchanged; the geometry a plan is drawn with.
 *   · Modify: Transform, Trim and join — unchanged; §1.7's "hard ones".
 *   · Annotate: Dimensions — what a drafter places over and over; the style
 *     and annotative settings are set once, on the ribbon.
 *   · Structure: Layers, Groups — the organising a drafter does WHILE drawing;
 *     Blocks (16, half of them authoring), References and Sheets are visits.
 *   · Model: Primitives, From profiles, Booleans — how a solid is made; its
 *     Edit, node graph and system groups are the ribbon's.
 */
export const TOOLBAR_DEFS: Readonly<Record<ToolbarId, ToolbarDef>> = {
  draw: { id: "draw", category: "Draw", groups: ["Lines", "Curves"], nameKey: "toolbar.name.draw", shortKey: "category.Draw" },
  modify: { id: "modify", category: "Modify", groups: ["Transform", "Trim and join", "Constraints"], nameKey: "toolbar.name.modify", shortKey: "category.Modify" },
  annotate: { id: "annotate", category: "Annotate", groups: ["Dimensions"], nameKey: "toolbar.name.annotate", shortKey: "category.Annotate" },
  structure: { id: "structure", category: "Structure", groups: ["Layers", "Groups"], nameKey: "toolbar.name.structure", shortKey: "category.Structure" },
  model: {
    id: "model",
    category: "Model",
    groups: ["Primitives", "From profiles", "Booleans"],
    nameKey: "toolbar.name.model",
    shortKey: "category.Model",
  },
  surfaces: {
    id: "surfaces",
    category: "Surfaces",
    groups: ["Create", "SubD"],
    nameKey: "toolbar.name.surfaces",
    shortKey: "category.Surfaces",
  },
  parametric: {
    id: "parametric",
    category: "Parametric",
    groups: ["System"],
    nameKey: "toolbar.name.parametric",
    shortKey: "category.Parametric",
  },
  output: {
    id: "output",
    category: "Output",
    groups: ["Plot & Setup", "Suite"],
    nameKey: "toolbar.name.output",
    shortKey: "category.Output",
  },
  visualize: {
    id: "visualize",
    category: "Visualize",
    groups: ["Materials", "Render & Lighting"],
    nameKey: "toolbar.name.visualize",
    shortKey: "category.Visualize",
  },
  cam: {
    id: "cam",
    category: "CAM",
    groups: ["Toolpaths"],
    nameKey: "toolbar.name.cam",
    shortKey: "category.CAM",
  },
  bim: {
    id: "bim",
    category: "BIM",
    groups: ["Datum", "Walls & Openings", "Structure"],
    nameKey: "toolbar.name.bim",
    shortKey: "category.BIM",
  },
};

/** A toolbar's buttons, group by group: its groups' commands, as `groups.ts` lists them. */
export function toolbarGroups(id: ToolbarId): { title: string; commands: string[] }[] {
  const def = TOOLBAR_DEFS[id];
  return COMMAND_GROUPS[def.category]
    .filter((g) => def.groups.includes(g.title))
    .map((g) => ({ title: g.title, commands: g.commands.filter((c) => registry.get(c) !== undefined) }))
    .filter((g) => g.commands.length > 0);
}

/** Every command a toolbar shows, in order. */
export const toolbarCommands = (id: ToolbarId): string[] => toolbarGroups(id).flatMap((g) => g.commands);

/** The per-toolbar settings, as `DraftingSettings` holds them. */
export interface ToolbarSettings {
  readonly showToolbars: boolean;
  readonly toolbarShown: Readonly<Record<ToolbarId, boolean>>;
  readonly toolbarDock: Readonly<Record<ToolbarId, ToolbarPlace>>;
  readonly toolbarFloat?: Readonly<Record<ToolbarId, FloatAt>>;
  /** fix/123: one icon size for every toolbar. */
  readonly toolbarIconSize: ToolbarSize;
  readonly toolbarOrder?: readonly ToolbarId[];
  readonly toolbarLines?: Readonly<Record<ToolbarId, ToolbarLines>>;
  readonly toolbarEdgeLines?: Readonly<Record<RibbonDock, ToolbarLines>>;
  readonly toolbarPalette?: Readonly<Record<ToolbarId, string>>;
}

/**
 * fix/113: the stored order, made whole — unknown ids dropped, missing ones
 * appended in the tabs' order — so a hand-edited or older settings file still
 * places every toolbar exactly once.
 */
export function toolbarOrder(s: Pick<ToolbarSettings, "toolbarOrder">): ToolbarId[] {
  const seen = new Set<ToolbarId>();
  const out: ToolbarId[] = [];
  for (const id of [...(s.toolbarOrder ?? DEFAULT_TOOLBAR_ORDER), ...TOOLBAR_IDS]) {
    if ((TOOLBAR_IDS as readonly string[]).includes(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/**
 * fix/113: dock `id` at `edge`, BEFORE the toolbar that is `index`th on that edge
 * (not counting `id` itself) — or at the edge's end. One write, order and edge
 * together, so the store's "docked from a menu goes to the end" rule does not fire.
 */
export function placeToolbar(s: ToolbarSettings, id: ToolbarId, edge: RibbonDock, index: number): Partial<ToolbarSettings> {
  const order = toolbarOrder(s).filter((x) => x !== id);
  const there = order.filter((x) => toolbarVisible(s, x) && (s.toolbarDock[x] ?? "top") === edge);
  const before = there[index];
  const at = before === undefined ? (there.length ? order.indexOf(there[there.length - 1]!) + 1 : order.length) : order.indexOf(before);
  order.splice(at, 0, id);
  return { toolbarDock: { ...s.toolbarDock, [id]: edge }, toolbarOrder: order };
}

/** Is this toolbar on screen? The master switch AND its own. */
export const toolbarVisible = (s: ToolbarSettings, id: ToolbarId): boolean =>
  s.showToolbars && s.toolbarShown[id] === true;

/**
 * The toolbars on one edge, in the stored ORDER (fix/113). ⚠ Since fix/113 they
 * share a band, side by side along the edge, and wrap inward only when they do
 * not fit.
 */
export const toolbarsOnEdge = (s: ToolbarSettings, edge: RibbonDock): ToolbarId[] =>
  toolbarOrder(s).filter((id) => toolbarVisible(s, id) && (s.toolbarDock[id] ?? "top") === edge);

/**
 * Show or hide ONE toolbar — the write every door shares (the Window menu, the
 * right-click menus, Settings and `TOOLBAR`). ⚠ Showing one also turns the
 * master switch on: a toggle that lit with nothing appearing would read as broken.
 */
export function setToolbarShown(id: ToolbarId, shown: boolean): void {
  const st = useSettingsStore.getState();
  // ⚠ Showing one turns the master on too — `setDrafting` does that for every door.
  st.setDrafting({ toolbarShown: { ...st.drafting.toolbarShown, [id]: shown } });
}

/*
 * A toolbar's DOCK and SIZE go through `barDrag.tsx`'s `dockBar` / `sizeBar`
 * (`toolbar:<id>`), the same writes the ribbon and the properties bar use.
 */

/** fix/114: the FLOATING toolbars, in the stored order. */
export const floatingToolbars = (s: ToolbarSettings): ToolbarId[] =>
  toolbarOrder(s).filter((id) => toolbarVisible(s, id) && s.toolbarDock[id] === "float");

/** fix/114: a floating toolbar's place, as stored (or its default). */
export const floatAt = (s: ToolbarSettings, id: ToolbarId): FloatAt =>
  s.toolbarFloat?.[id] ?? DEFAULT_TOOLBAR_FLOAT[id];

/**
 * fix/114: FLOAT `id` with its top-left at `at` (fractions of the drawing area,
 * kept within 0..1). One write, the place and the position together.
 */
export function floatToolbar(s: ToolbarSettings, id: ToolbarId, at?: FloatAt): Partial<ToolbarSettings> {
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  const p = at ?? floatAt(s, id);
  return {
    toolbarDock: { ...s.toolbarDock, [id]: "float" },
    toolbarFloat: { ...(s.toolbarFloat ?? DEFAULT_TOOLBAR_FLOAT), [id]: { x: clamp(p.x), y: clamp(p.y) } },
    // ⛔ fix/121: ALONE — a palette of its own, never a stale old one.
    toolbarPalette: { ...paletteMap(s), [id]: freshPalette(s, id) },
  };
}

// ---------------------------------------------------------------------------
// ⛔ fix/121 (2026-10-31) — rows per EDGE, palettes, and "turn on beside".
// ---------------------------------------------------------------------------

const paletteMap = (s: ToolbarSettings): Record<ToolbarId, string> =>
  ({ ...Object.fromEntries(TOOLBAR_IDS.map((id) => [id, id])), ...(s.toolbarPalette ?? {}) }) as Record<ToolbarId, string>;

/** The palette `id` is in, when it floats. */
export const paletteOf = (s: ToolbarSettings, id: ToolbarId): string => s.toolbarPalette?.[id] ?? id;

/**
 * A palette name no OTHER toolbar is using — the toolbar's own id when free, else
 * `<id>-2`, `<id>-3` … Deterministic, so a reload names the same palettes.
 */
function freshPalette(s: ToolbarSettings, id: ToolbarId): string {
  const taken = new Set(TOOLBAR_IDS.filter((x) => x !== id).map((x) => paletteOf(s, x)));
  if (!taken.has(id)) return id;
  for (let n = 2; ; n++) if (!taken.has(`${id}-${n}`)) return `${id}-${n}`;
}

export interface Palette {
  /** Its name — `toolbarPalette`'s value for every member. */
  readonly key: string;
  /** Its toolbars, in the stored order. */
  readonly members: readonly ToolbarId[];
}

/** The floating palettes, each with its toolbars in the stored order. */
export function palettes(s: ToolbarSettings): Palette[] {
  const out = new Map<string, ToolbarId[]>();
  for (const id of floatingToolbars(s)) {
    const k = paletteOf(s, id);
    out.set(k, [...(out.get(k) ?? []), id]);
  }
  return [...out].map(([key, members]) => ({ key, members }));
}

/** The members of the palette `id` floats in (just `id` when it is docked). */
export function paletteMembers(s: ToolbarSettings, id: ToolbarId): ToolbarId[] {
  if (s.toolbarDock[id] !== "float") return [id];
  return palettes(s).find((p) => p.members.includes(id))?.members.slice() ?? [id];
}

/**
 * ⛔ fix/121: the rows (top/bottom) or columns (sides) `id` lays its buttons in —
 * its EDGE's count when docked, its PALETTE's (the first member's) when floating.
 */
export function linesFor(s: ToolbarSettings, id: ToolbarId): ToolbarLines {
  const place = s.toolbarDock[id] ?? "top";
  if (place !== "float") return (s.toolbarEdgeLines ?? DEFAULT_TOOLBAR_EDGE_LINES)[place] ?? 1;
  const first = paletteMembers(s, id)[0] ?? id;
  return s.toolbarLines?.[first] ?? 1;
}

/**
 * ⛔ fix/121: set the rows / columns where `id` is — the whole EDGE when docked
 * (every toolbar there follows), the whole PALETTE when floating. The one write
 * the menu, Settings and the inner-edge drag share.
 */
export function linesPatch(s: ToolbarSettings, id: ToolbarId, n: ToolbarLines): Partial<ToolbarSettings> {
  const place = s.toolbarDock[id] ?? "top";
  if (place !== "float") return { toolbarEdgeLines: { ...(s.toolbarEdgeLines ?? DEFAULT_TOOLBAR_EDGE_LINES), [place]: n } };
  const lines = { ...(s.toolbarLines ?? {}) } as Record<ToolbarId, ToolbarLines>;
  for (const m of paletteMembers(s, id)) lines[m] = n;
  return { toolbarLines: lines };
}

/** Insert `ids` (in their order) into the stored order just before `before`, or after `after`. */
function orderWith(s: ToolbarSettings, ids: readonly ToolbarId[], where: { before?: ToolbarId; after?: ToolbarId }): ToolbarId[] {
  const order = toolbarOrder(s).filter((x) => !ids.includes(x));
  let at = order.length;
  if (where.before !== undefined && order.includes(where.before)) at = order.indexOf(where.before);
  else if (where.after !== undefined && order.includes(where.after)) at = order.indexOf(where.after) + 1;
  order.splice(at, 0, ...ids);
  return order;
}

/**
 * ⛔ fix/121: put `ids` into palette `key`, at `index` among its OTHER toolbars —
 * one palette, its toolbars side by side, sharing its place and its rows.
 */
export function joinPalette(s: ToolbarSettings, ids: readonly ToolbarId[], key: string, index: number): Partial<ToolbarSettings> {
  const host = palettes(s).find((p) => p.key === key);
  const others = (host?.members ?? []).filter((m) => !ids.includes(m));
  const lead = others[0] ?? ids[0]!;
  const at = floatAt(s, lead);
  const lines = linesFor(s, lead);
  const dock = { ...s.toolbarDock };
  const float = { ...(s.toolbarFloat ?? DEFAULT_TOOLBAR_FLOAT) };
  const pal = paletteMap(s);
  const lin = { ...(s.toolbarLines ?? {}) } as Record<ToolbarId, ToolbarLines>;
  for (const id of ids) {
    dock[id] = "float";
    float[id] = at;
    pal[id] = key;
    lin[id] = lines;
  }
  const before = others[index];
  const order = before !== undefined ? orderWith(s, ids, { before }) : orderWith(s, ids, { after: others[others.length - 1] });
  return { toolbarDock: dock, toolbarFloat: float, toolbarPalette: pal, toolbarLines: lin, toolbarOrder: order };
}

/** ⛔ fix/121: move a whole palette — every member's place, written together. */
export function movePalette(s: ToolbarSettings, members: readonly ToolbarId[], at: FloatAt): Partial<ToolbarSettings> {
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  const float = { ...(s.toolbarFloat ?? DEFAULT_TOOLBAR_FLOAT) };
  for (const m of members) float[m] = { x: clamp(at.x), y: clamp(at.y) };
  return { toolbarFloat: float };
}

/** ⛔ fix/121: dock several toolbars (a palette's, in order) at `edge`, at `index`. */
export function placeToolbars(s: ToolbarSettings, ids: readonly ToolbarId[], edge: RibbonDock, index: number): Partial<ToolbarSettings> {
  const there = toolbarsOnEdge(s, edge).filter((x) => !ids.includes(x));
  const before = there[index];
  const order = before !== undefined ? orderWith(s, ids, { before }) : orderWith(s, ids, { after: there[there.length - 1] });
  const dock = { ...s.toolbarDock };
  for (const id of ids) dock[id] = edge;
  return { toolbarDock: dock, toolbarOrder: order };
}

/**
 * ⛔ fix/121: turn `id` ON beside `from` — the toolbar whose right-click menu it
 * was turned on from. The owner: *"if you turn on a toolbar it should go to the
 * location of the current toolbar that you selected the right click from"*. Same
 * edge, right after it; or into its floating palette, right after it.
 */
export function showBeside(s: ToolbarSettings, id: ToolbarId, from: ToolbarId): Partial<ToolbarSettings> {
  const shown = { toolbarShown: { ...s.toolbarShown, [id]: true } };
  const place = s.toolbarDock[from] ?? "top";
  if (place === "float") {
    const key = paletteOf(s, from);
    const members = paletteMembers(s, from).filter((m) => m !== id);
    return { ...joinPalette(s, [id], key, members.indexOf(from) + 1), ...shown };
  }
  return {
    toolbarDock: { ...s.toolbarDock, [id]: place },
    toolbarOrder: orderWith(s, [id], { after: from }),
    ...shown,
  };
}
