import type { DockviewApi } from "dockview-react";

/**
 * **The document area: where drawings live in the dock, kept there whatever a
 * saved layout says** (fix/108, 2026-10-30).
 *
 * ⛔⛔ **WHAT WENT WRONG.** A test build opened a drawing that had been saved by
 * 0.6.5, and the dock came up TOP-TO-BOTTOM: every side panel across the full
 * width at the top, the drawing squeezed into the bottom group beside Selection
 * filter and Properties. Measured by instrumenting the shell (DRIVE fix/108):
 *
 *   1. OPEN applies the DRAWING's own layout (§11.7's per-drawing layout,
 *      `workspace:apply`). That layout names the document panel the drawing had
 *      when it was SAVED — `d5`.
 *   2. Document ids are minted per session, never reused, so this session's
 *      `garage` is `d1`. Nothing in the restored grid is `d1`, there is no
 *      sibling drawing, and `fromJSON` had replaced the start panel — so the
 *      reconciler added `d1` with NO position, and dockview put it in the ACTIVE
 *      group: Selection filter / Properties.
 *   3. The reconciler then removed `d5`, whose group was the whole left column;
 *      dockview collapsed the root to the remaining column — VERTICAL.
 *
 * 0.6.5 only escaped it by luck: its templates used up `d1`…`d4`, so the drawing
 * was `d5` both when saved and when reopened, and the saved panel matched. Any
 * drawing opened in a different order — or saved by a build that numbers
 * differently — met the same fall. **The broken shape was then SAVED** (to
 * `lastLayout`, and into the drawing by its next SAVE), so it outlived the
 * session that made it.
 *
 * So three rules, one per failure:
 *
 *   (a) `withDocumentArea` — a saved layout's document panels are taken out
 *       before `dockview` reads it, and the group that held them keeps its place
 *       holding the START panel (or the drawings named in it that ARE open now).
 *       The reconciler then docks every open drawing onto that placeholder, so the
 *       drawing area is exactly where it was saved, **whatever the saved ids**.
 *   (b) `documentPosition` — a drawing panel is NEVER added without a position.
 *       With no drawing and no start panel to dock onto, it opens a new group at
 *       the LEFT of the grid, never in whichever side group happens to be active.
 *   (c) The same pass HEALS a layout already saved broken: a drawing tabbed in
 *       with side panels is taken out of their group, and when no group of its
 *       own is left, one is put back on the LEFT of the side column.
 *
 * ⚠ Pure over the SERIALISED layout (plain JSON this shell owns), the same
 * approach as `withCurrentPanelConstraints`: no dockview internals, and testable
 * by handing the result to a real dockview.
 */

/**
 * §11.9's start panel id (moved here from `App.tsx`, which imports it).
 *
 * ⚠ Not a drawing id, and it must never collide with one: drawing ids are
 * `d<n>`, so a name with a hyphen and two words cannot be one.
 */
export const START_PANEL = "start-screen";

/** The content components that ARE the document area: a drawing, or the start panel. */
const DOCUMENT_COMPONENTS: ReadonlySet<string> = new Set(["drawing", "start"]);

/** A grid node as `dockview`'s `toJSON` writes it. */
type Leaf = {
  type: "leaf";
  size: number;
  visible?: boolean;
  data: { id: string; views: string[]; activeView?: string } & Record<string, unknown>;
};
type Branch = { type: "branch"; size: number; visible?: boolean; data: Node[] };
type Node = Leaf | Branch;

type Grid = { root: Branch; orientation: string; width: number; height: number };
type Serialised = {
  grid: Grid;
  panels: Record<string, Record<string, unknown>>;
  activeGroup?: string;
  floatingGroups?: { data: Leaf["data"] }[];
  popoutGroups?: { data: Leaf["data"] }[];
} & Record<string, unknown>;

/** The share of the dock's width a document area put back by (c) opens at. */
export const HEALED_DOCUMENT_SHARE = 0.6;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function isNode(n: unknown): n is Node {
  if (!isObject(n)) return false;
  if (n.type === "leaf") return isObject(n.data) && Array.isArray((n.data as { views?: unknown }).views);
  if (n.type === "branch") return Array.isArray(n.data) && (n.data as unknown[]).every(isNode);
  return false;
}

function isSerialised(layout: unknown): layout is Serialised {
  if (!isObject(layout) || !isObject(layout.panels) || !isObject(layout.grid)) return false;
  const grid = layout.grid as Record<string, unknown>;
  return isNode(grid.root) && (grid.root as Node).type === "branch";
}

function leaves(node: Node, out: Leaf[] = []): Leaf[] {
  if (node.type === "leaf") out.push(node);
  else for (const child of node.data) leaves(child, out);
  return out;
}

/** Scale `nodes`' sizes so they sum to `total`, keeping their proportions. */
function rescale(nodes: Node[], total: number): void {
  const sum = nodes.reduce((s, n) => s + n.size, 0);
  if (nodes.length === 0) return;
  if (!(sum > 0)) {
    for (const n of nodes) n.size = Math.round(total / nodes.length);
    return;
  }
  let given = 0;
  nodes.forEach((n, i) => {
    n.size = i === nodes.length - 1 ? total - given : Math.round((n.size * total) / sum);
    given += n.size;
  });
}

/**
 * Drop the leaves in `gone` from `branch`, giving their room to their siblings.
 * A branch left with one child is replaced by it, as dockview itself collapses
 * one: a leaf takes the branch's place, a branch's children join the parent.
 * Returns the nodes that stand where `branch` stood (none, one, or several).
 */
function prune(branch: Branch, gone: ReadonlySet<Leaf>): Node[] {
  const total = branch.data.reduce((s, n) => s + n.size, 0);
  const kept: Node[] = [];
  for (const child of branch.data) {
    if (child.type === "leaf") {
      if (!gone.has(child)) kept.push(child);
      continue;
    }
    const stand = prune(child, gone);
    if (stand.length === 1 && stand[0]!.type === "leaf") {
      stand[0]!.size = child.size;
      kept.push(stand[0]!);
    } else if (stand.length === 1) {
      // A branch of ONE branch: that inner branch runs the same way as `branch`,
      // so its children belong here directly, sharing the room `child` had.
      const inner = (stand[0] as Branch).data;
      rescale(inner, child.size);
      kept.push(...inner);
    } else if (stand.length > 1) kept.push({ ...child, data: stand });
  }
  rescale(kept, total);
  branch.data = kept;
  return kept;
}

const flip = (orientation: string) => (orientation === "VERTICAL" ? "HORIZONTAL" : "VERTICAL");

/** An id for a new group, unlike any group id already in the layout. */
function freshGroupId(layout: Serialised): string {
  const used = new Set<string>([
    ...leaves(layout.grid.root).map((l) => l.data.id),
    ...(layout.floatingGroups ?? []).map((g) => g.data.id),
    ...(layout.popoutGroups ?? []).map((g) => g.data.id),
  ]);
  let n = used.size + 1;
  while (used.has(String(n))) n++;
  return String(n);
}

/**
 * **(a) and (c): the saved layout with its document area made fit for THIS
 * session**, ready for `fromJSON`.
 *
 * - The FIRST group that held only documents is the document area. It keeps its
 *   place and size, and holds the saved drawings that are `open` now (their
 *   panels kept, with their params — a 3D pane stays 3D), or else the start panel
 *   for the reconciler to dock onto.
 * - Every other document panel comes out: a document-only group is removed (its
 *   room goes to its neighbours); a group mixing documents with side panels keeps
 *   the side panels (c).
 * - With no document-only group in the saved grid (c), a new one is put at the
 *   LEFT of the whole grid, beside the side column — the shipped arrangement.
 *
 * ⚠ Anything that does not look like a dockview layout is returned unchanged:
 * `fromJSON` then decides, and its failure path (§13.1) is already the caller's.
 */
export function withDocumentArea<T>(layout: T, open: readonly string[], startTitle: string): T {
  if (!isSerialised(layout)) return layout;
  const out = JSON.parse(JSON.stringify(layout)) as Serialised;
  const isDocument = (id: string) => {
    const component = out.panels[id]?.contentComponent;
    return typeof component === "string" && DOCUMENT_COMPONENTS.has(component);
  };
  const stillOpen = new Set(open);

  // Which saved documents come back as themselves: open now, in saved order.
  const keep: string[] = [];
  const all = [
    ...leaves(out.grid.root).map((l) => l.data),
    ...(out.floatingGroups ?? []).map((g) => g.data),
    ...(out.popoutGroups ?? []).map((g) => g.data),
  ];
  for (const group of all) {
    for (const id of group.views) if (isDocument(id) && stillOpen.has(id) && !keep.includes(id)) keep.push(id);
  }
  const homeViews = keep.length ? keep : [START_PANEL];

  let home: Leaf | null = null;
  const gone = new Set<Leaf>();
  for (const leaf of leaves(out.grid.root)) {
    const views = leaf.data.views;
    const documents = views.filter(isDocument);
    if (documents.length === 0) continue;
    const others = views.filter((id) => !isDocument(id));
    if (others.length === 0) {
      if (home) {
        gone.add(leaf);
        continue;
      }
      home = leaf;
      const active = leaf.data.activeView;
      leaf.data.views = [...homeViews];
      leaf.data.activeView = active && homeViews.includes(active) ? active : homeViews[0]!;
    } else {
      // (c): a document tabbed in with side panels is taken out of their group.
      leaf.data.views = others;
      if (!leaf.data.activeView || !others.includes(leaf.data.activeView)) leaf.data.activeView = others[0]!;
    }
  }
  if (gone.size) {
    const stand = prune(out.grid.root, gone);
    if (stand.length === 1 && stand[0]!.type === "branch") {
      // The root collapsed onto one branch: that branch becomes the root, and
      // the grid runs its way.
      out.grid.root = { ...stand[0]!, size: out.grid.root.size };
      out.grid.orientation = flip(out.grid.orientation);
    }
  }

  // Floating and popped-out groups give their documents up too; one left empty goes.
  for (const key of ["floatingGroups", "popoutGroups"] as const) {
    const groups = out[key];
    if (!groups) continue;
    for (const g of groups) {
      g.data.views = g.data.views.filter((id) => !isDocument(id));
      if (g.data.activeView && !g.data.views.includes(g.data.activeView)) g.data.activeView = g.data.views[0];
    }
    out[key] = groups.filter((g) => g.data.views.length > 0);
  }

  if (!home) {
    // (c): no group of its own survived — put one back on the LEFT.
    const root = out.grid.root;
    const id = freshGroupId(out);
    if (out.grid.orientation === "HORIZONTAL") {
      const width = root.data.reduce((s, n) => s + n.size, 0) || out.grid.width;
      const docWidth = Math.round(width * HEALED_DOCUMENT_SHARE);
      rescale(root.data, width - docWidth);
      home = { type: "leaf", size: docWidth, data: { id, views: [...homeViews], activeView: homeViews[0]! } };
      root.data.unshift(home);
    } else {
      // A VERTICAL root is the broken shape itself: the side panels stacked
      // across the whole width. It becomes the right-hand COLUMN of a new
      // horizontal root, with the document area to its left.
      const width = root.size || out.grid.width;
      const height = root.data.reduce((s, n) => s + n.size, 0) || out.grid.height;
      const docWidth = Math.round(width * HEALED_DOCUMENT_SHARE);
      home = { type: "leaf", size: docWidth, data: { id, views: [...homeViews], activeView: homeViews[0]! } };
      out.grid.root = {
        type: "branch",
        size: height,
        data: [home, { type: "branch", size: width - docWidth, data: root.data }],
      };
      out.grid.orientation = "HORIZONTAL";
    }
  }

  // The panels record follows the grid: documents not coming back are dropped,
  // and the start panel is described when it stands in for them.
  for (const id of Object.keys(out.panels)) {
    if (isDocument(id) && !keep.includes(id)) delete out.panels[id];
  }
  if (!keep.length) out.panels[START_PANEL] = { id: START_PANEL, contentComponent: "start", title: startTitle };

  const groupIds = new Set([
    ...leaves(out.grid.root).map((l) => l.data.id),
    ...(out.floatingGroups ?? []).map((g) => g.data.id),
    ...(out.popoutGroups ?? []).map((g) => g.data.id),
  ]);
  if (!out.activeGroup || !groupIds.has(out.activeGroup)) out.activeGroup = home.data.id;
  return out as T;
}

/**
 * **(b): where a drawing's panel goes when it is added** — onto another open
 * drawing, else onto the start panel standing in for one, else a new group at
 * the LEFT of the grid.
 *
 * ⛔ **Never "no position".** `addPanel` without one means "the ACTIVE group",
 * and with no drawing and no start panel in the grid the active group is a side
 * group — that is how `garage` opened tabbed beside Properties.
 */
export function documentPosition(
  api: Pick<DockviewApi, "getPanel" | "panels">,
  id: string,
  open: readonly string[],
):
  | { position: { referencePanel: string; direction: "within" } }
  | { position: { direction: "left" } }
  | Record<string, never> {
  const beside = open.find((d) => d !== id && api.getPanel(d));
  if (beside) return { position: { referencePanel: beside, direction: "within" } };
  if (api.getPanel(START_PANEL)) return { position: { referencePanel: START_PANEL, direction: "within" } };
  // An EMPTY grid has no side group to fall into; a positioned add there is
  // the one form dockview does not need.
  return api.panels.length ? { position: { direction: "left" } } : {};
}

/** An open document as the reconciler needs it: its id and its tab's title. */
export interface OpenDocumentTab {
  readonly id: string;
  readonly title: string;
}

/**
 * **The open documents ARE the dock's document tabs** — a panel per drawing,
 * reconciled whenever the set changes (moved here from `App.tsx`'s effect so a
 * real dockview can be driven through it in a test).
 *
 * ⚠⚠ **The start panel is removed AFTER the add loop rather than before**: it is
 * the reference a first drawing docks onto (`documentPosition`), and it has to be
 * gone before anybody sees "Start | Drawing1" in one strip.
 */
export function reconcileDocumentPanels(
  api: DockviewApi,
  open: readonly OpenDocumentTab[],
  activeId: string | null,
  startTitle: string,
): void {
  const ids = open.map((d) => d.id);
  for (const doc of open) {
    if (api.getPanel(doc.id)) continue;
    api.addPanel({
      id: doc.id,
      component: "drawing",
      title: doc.title,
      params: { documentId: doc.id },
      ...documentPosition(api, doc.id, ids),
    });
  }
  // A panel whose document has gone — closed from the command line rather
  // than by its own tab.
  for (const panel of [...api.panels]) {
    if (panel.api.component !== "drawing") continue;
    if (!ids.includes(panel.id)) api.removePanel(panel);
  }
  /**
   * §11.9's start screen, reconciled in the same pass: the thing left in the
   * document area when the last drawing goes.
   *
   * ⚠⚠ **Docked to the LEFT of the grid when there is nothing to dock it onto.**
   * `addPanel` with no position handed it to whichever group was active, and it
   * opened tabbed beside History (found by driving).
   */
  const startPanel = api.getPanel(START_PANEL);
  if (!open.length && !startPanel) {
    api.addPanel({
      id: START_PANEL,
      component: "start",
      title: startTitle,
      ...(api.panels.length ? { position: { direction: "left" as const } } : {}),
    });
  } else if (open.length && startPanel) {
    api.removePanel(startPanel);
  }
  if (activeId) api.getPanel(activeId)?.api.setActive();
}
