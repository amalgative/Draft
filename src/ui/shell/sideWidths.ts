import { panelMinWidth } from "../../commands/panels";

/**
 * The width a docked SIDE panel opens at, and how a drafter's own width is kept
 * (decided 2026-09-29 — spec.md §11.4).
 *
 *   never resized  → the panel's floor (`minWidth` on the inventory)
 *   resized        → the width the drafter dragged it to (`drafting.panelWidths`)
 *
 * ⛔⛔ **WHY THIS EXISTS AT ALL — `dockview` LAYS OUT PROPORTIONALLY, AND IT IS
 * HARDCODED.** `DockviewComponent`'s constructor passes `proportionalLayout: true`
 * with no option to turn it off, so every time the dock's container changes width
 * — a window resize, a maximise, a restore from `lastLayout` into a window of a
 * different size — every column keeps its SHARE rather than its pixels. **Measured
 * on 2026-09-29**: a fresh profile built at 1000 px wide put Layers at its 432 floor,
 * and resizing the window to 1800 took it to **790**. A saved layout restored into a
 * wider window did the same. That is how the side panels ended up wide without
 * anybody asking for it, and why the default layout's `initialWidth` alone never
 * held.
 *
 * ⚠ So the shell RE-APPLIES the intended width whenever the dock may have scaled
 * it: after a layout is built or restored, when the container's width changes,
 * and when a side panel is fronted, opened or closed. Nothing here fights a drag —
 * a drag is RECORDED (`recordDrag`) and becomes the intended width.
 *
 * ⚠ Everything below is pure, over plain boxes, so it is testable without a
 * dockview; `App.tsx` does the measuring and the one `setSize` call.
 */

/** A panel that belongs in a side column — anything with a width floor. */
export const isSidePanelId = (id: string): boolean => panelMinWidth(id) !== undefined;

/**
 * A remembered width, or `undefined` if the stored value is not a usable one.
 *
 * ⚠ `panelWidths` is USER-KEYED (`settingsPersistence.ts`), so the cascade does not
 * shape-check its values: a hand-edited `"layers": "wide"` arrives as it is. It is
 * read defensively here rather than trusted.
 */
function rememberedWidth(
  remembered: Readonly<Record<string, unknown>>,
  id: string,
): number | undefined {
  const w = remembered[id];
  return typeof w === "number" && Number.isFinite(w) && w > 0 ? Math.round(w) : undefined;
}

/**
 * The width panel `id` opens at: the drafter's, else its floor.
 *
 * ⚠ A remembered width BELOW the floor is raised to it. A floor is what the panel
 * needs to show its content (`panels.ts`), and it can rise in a later build — the
 * 400 → 432 correction to Layers did exactly that — so a width remembered under
 * the old floor must not reopen a panel too narrow for the new one.
 */
export function openingWidth(
  id: string,
  remembered: Readonly<Record<string, unknown>>,
): number | undefined {
  const floor = panelMinWidth(id);
  if (floor === undefined) return undefined;
  return Math.max(floor, rememberedWidth(remembered, id) ?? floor);
}

/** One dockview group as measured on screen. */
export interface GroupBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly panelIds: readonly string[];
  readonly activeId: string | undefined;
}

/** A side COLUMN that wants a width: the groups in it, and the width it wants. */
export interface SideColumn {
  /** Indexes into the boxes passed in. Any one of them resizes the column. */
  readonly members: readonly number[];
  readonly width: number;
  readonly target: number;
}

const near = (a: number, b: number, slack = 2): boolean => Math.abs(a - b) <= slack;

/**
 * The side columns among `boxes`, each with the width it should have.
 *
 * A column is a set of groups sharing one left edge and one width, and it counts as
 * a SIDE column only when:
 *
 * - **every panel in every one of its groups is a side panel.** A column holding the
 *   drawing, the start panel or a 3D pane is the drafter's work area; sizing it to a
 *   panel floor would crush the canvas.
 * - **it runs the FULL HEIGHT of the dock.** A group docked BELOW the drawing shares
 *   the drawing's column and is sized by the rows, not by a width, and setting a
 *   width on it would resize the drawing's whole column. Requiring the full height is
 *   what tells a column beside the drawing from a row under it.
 *
 * The target is the widest opening width among the groups' FRONT panels — the column
 * has one width, and it must fit whichever panel needs most. Behind-tabs do not
 * count: fronting the node graph (700) widens its column, and fronting Layers again
 * gives the room back, which is what "a panel opens at its width" means.
 */
export function sideColumns(
  boxes: readonly GroupBox[],
  remembered: Readonly<Record<string, unknown>>,
): SideColumn[] {
  if (!boxes.length) return [];
  const gridTop = Math.min(...boxes.map((b) => b.top));
  const gridBottom = Math.max(...boxes.map((b) => b.top + b.height));
  const buckets = new Map<string, number[]>();
  boxes.forEach((b, i) => {
    const key = `${Math.round(b.left)}:${Math.round(b.width)}`;
    buckets.set(key, [...(buckets.get(key) ?? []), i]);
  });
  const out: SideColumn[] = [];
  for (const members of buckets.values()) {
    const col = members.map((i) => boxes[i]!);
    if (!col.every((b) => b.panelIds.length > 0 && b.panelIds.every(isSidePanelId))) continue;
    const top = Math.min(...col.map((b) => b.top));
    const bottom = Math.max(...col.map((b) => b.top + b.height));
    // Slack for the sashes between stacked groups, which take no height of their own
    // in dockview but can round a pixel each way.
    const slack = 2 + col.length;
    if (!near(top, gridTop, slack) || !near(bottom, gridBottom, slack)) continue;
    const targets = col
      .map((b) => (b.activeId ? openingWidth(b.activeId, remembered) : undefined))
      .filter((w): w is number => w !== undefined);
    if (!targets.length) continue;
    out.push({ members, width: col[0]!.width, target: Math.max(...targets) });
  }
  return out;
}

/**
 * The drafter's widths after a drag on the dock's splitter.
 *
 * Every side panel in a group whose width CHANGED across the drag is recorded at
 * the new width — the front tab AND the ones behind it, because the drafter sized
 * the group, not one tab of it, and a remembered Properties next to a floor-width
 * History would make the column jump the first time History was fronted.
 *
 * ⚠ Matched by FRONT panel, not by index: a drag cannot reorder groups, but it can
 * be the pointer-up of something else (a tab dragged between groups), and a group
 * whose front panel changed is not the same group resized.
 *
 * Returns the SAME object when nothing changed, so a caller can skip the write.
 */
export function recordDrag(
  before: readonly GroupBox[],
  after: readonly GroupBox[],
  remembered: Readonly<Record<string, number>>,
): Readonly<Record<string, number>> {
  let next: Record<string, number> | undefined;
  for (const a of after) {
    if (!a.activeId || !a.panelIds.every(isSidePanelId)) continue;
    const b = before.find((x) => x.activeId === a.activeId);
    if (!b || Math.round(b.width) === Math.round(a.width)) continue;
    next ??= { ...remembered };
    for (const id of a.panelIds) next[id] = Math.round(a.width);
  }
  return next ?? remembered;
}

/**
 * The side widths a SERIALISED layout carries — for restoring a named workspace
 * (§11.7) at the widths it was saved with.
 *
 * ⚠⚠ **Read from the JSON, never from the screen.** By the time a restored layout is
 * on screen `dockview` has already scaled it to the current window (see the note at
 * the top), so a width measured after the restore is the proportional stretch, not
 * the drafter's. The serialised root is a HORIZONTAL branch whose children carry
 * their width as `size`; a child whose every leaf holds only side panels is a side
 * column, and that `size` is its width.
 *
 * ⚠ Anything that is not that shape — a vertical root, a layout from a build that
 * serialised differently — yields nothing, and the panels then open at their floors.
 */
export function widthsFromLayout(layout: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  const grid = (layout as { grid?: { root?: unknown; orientation?: unknown } } | null)?.grid;
  if (!grid || grid.orientation !== "HORIZONTAL") return out;
  const root = grid.root as { type?: unknown; data?: unknown } | undefined;
  if (root?.type !== "branch" || !Array.isArray(root.data)) return out;
  const leafViews = (node: unknown): string[] | null => {
    const n = node as { type?: unknown; data?: unknown };
    if (n?.type === "leaf") {
      const views = (n.data as { views?: unknown } | undefined)?.views;
      return Array.isArray(views) && views.every((v) => typeof v === "string") ? views : null;
    }
    if (n?.type === "branch" && Array.isArray(n.data)) {
      const all: string[] = [];
      for (const child of n.data) {
        const v = leafViews(child);
        if (!v) return null;
        all.push(...v);
      }
      return all;
    }
    return null;
  };
  for (const child of root.data) {
    const size = (child as { size?: unknown }).size;
    if (typeof size !== "number" || !Number.isFinite(size) || size <= 0) continue;
    const views = leafViews(child);
    if (!views?.length || !views.every(isSidePanelId)) continue;
    for (const id of views) out[id] = Math.round(size);
  }
  return out;
}
