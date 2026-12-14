import type { DockviewApi } from "dockview-react";
import { panelMinWidth } from "../../commands/panels";
import type { Quadrant } from "../../engine/render3d/viewports";
import type { Drawing } from "../../engine/scene/drawing";
import { tabLabel } from "../../state/documents";
import { useSettingsStore } from "../../state/settingsStore";
import { panelTitleById } from "../shellText";
import { defaultColumnSplit } from "./columnSplit";
import { START_PANEL } from "./documentArea";
import { openingWidth } from "./sideWidths";

/**
 * A drawing's TAB title — its label (marked for a `.amsys` system definition,
 * `tabLabel`), plus the dot when it has unsaved work.
 *
 * ⚠⚠ **One function because there were two callers and they DISAGREED.** The
 * reconciler titled a new panel without the mark and the retitle effect added
 * it afterwards, which was invisible for as long as every panel-add came with a
 * change to the document set. A REFUSED close does not change that set — so
 * nothing fired retitle, and a drawing with unsaved work sat under a tab
 * claiming it was saved, in the one moment a drafter is deciding whether to
 * save it. Found by driving the ✕.
 *
 * ⚠ `documentLabel` on its own stays correct elsewhere: the updater names
 * documents inside a sentence, where a dot is noise rather than information.
 *
 * ⛔⛔ **AND `buildDefaultLayout` MUST USE THIS, NOT `documentLabel`.** It was
 * handed the dot-less label, so `WSRESET` rebuilt the strip and a tab holding
 * unsaved work came back looking saved — *the same defect as above, at a
 * different site, after the same fix.* Driven 2026-09-10: the dot vanished on
 * reset while `QUIT` still answered *"… would be lost"*.
 *
 * ⚠ **Two producers of one string is how it came back.** Everything that titles
 * a document tab goes through here; a third site that appends its own dot would
 * be the same bug waiting for a third trigger.
 */
export const tabTitle = (drawing: Drawing): string =>
  `${tabLabel(drawing)}${drawing.modified ? " •" : ""}`;

/**
 * The three panes a four-up adds (spec.md §16.18). The DRAWING pane is never one
 * of them — it is the Top view, and a configuration that could close it would be
 * one that turns the product off.
 */
export const EXTRA_PANES = [
  "view3d:topLeft",
  "view3d:topRight",
  "view3d:bottomLeft",
  "view3d:bottomRight",
];

/** The quadrant in the same row, other column. */
export const flipColumn = (q: Quadrant): Quadrant =>
  (q.endsWith("Left") ? q.replace("Left", "Right") : q.replace("Right", "Left")) as Quadrant;

/** The quadrant in the same column, other row. */
export const flipRow = (q: Quadrant): Quadrant =>
  (q.startsWith("top") ? q.replace("top", "bottom") : q.replace("bottom", "top")) as Quadrant;

/**
 * ⛔⛔ **A PANEL'S WIDTH FLOOR IS SERIALISED INTO THE LAYOUT, so the number in
 * `panels.ts` reaches only NEWLY CREATED panels.** `dockview`'s `toJSON` writes
 * each panel's `minimumWidth` and its deserializer reads it back, so a drafter
 * with a saved arrangement keeps whatever was frozen when the panel was first
 * made — **and no source change ever reaches them.**
 *
 * ⚠⚠ Found by DRIVING a change to it: `minWidth` went 400 → 432, the build was
 * green, and the dock still measured 400 because `"minimumWidth": 400` was
 * sitting in `settings.json`. **The inventory's comment claimed to be the single
 * source of truth and was not.**
 *
 * ⛔⛔ **THE FIRST FIX FOR THIS WAS A NO-OP THAT COMPILED.** Calling
 * `api.getPanel(id)?.api.setConstraints({ minimumWidth })` after the restore
 * typechecks, ships, and does nothing: `setConstraints` belongs to
 * `GridviewPanelApi`, a `DockviewPanel`'s `minimumWidth` is a **getter with no
 * setter**, and the only writers are its constructor and `updateFromStateModel`.
 * **It was green in every harness and measured 402 in the app.**
 *
 * ⚠ So the correction happens to the LAYOUT, before `dockview` ever sees it —
 * plain data we own, no library internals, and the deserializer then reads the
 * current number. A stale floor is migrated UP or REMOVED, so the inventory is
 * authoritative in both directions.
 *
 * ⚠⚠ **AN EXISTING LAYOUT NARROWER THAN THE FLOOR WIDENS ONCE ON NEXT LAUNCH,
 * AND THAT IS INTENDED.** Measured: a saved dock size of 300 with the floor
 * migrated to 432 rendered at **432** — `dockview` clamps a restored size up to
 * the panel's minimum. **It is a one-time visible change**, and it is written
 * down here because a panel that moves on its own with no explanation reads as
 * the app rearranging a drafter's workspace behind their back.
 */
export function withCurrentPanelConstraints<T>(layout: T): T {
  const saved = layout as { panels?: Record<string, Record<string, unknown>> } | null;
  if (!saved?.panels) return layout;
  const panels: Record<string, Record<string, unknown>> = {};
  for (const [id, state] of Object.entries(saved.panels)) {
    // `panelMinWidth`, not the inventory directly: §7.5a's `library:<id>` panels
    // have a floor too (2026-09-29) and are not rows of it.
    const min = panelMinWidth(id);
    if (min === undefined) {
      // No floor today: drop a stale one rather than leave it governing.
      const { minimumWidth: _drop, ...rest } = state;
      panels[id] = rest;
    } else {
      panels[id] = { ...state, minimumWidth: min };
    }
  }
  return { ...(layout as object), panels } as T;
}

/**
 * Where a side panel opened from the rail, the Window menu or its command lands.
 *
 * With a reference panel open it TABS beside it (`within`), so it takes that
 * column's width. **With none open it docks as a new column on the RIGHT, at its
 * opening width** (decided 2026-09-29, §11.4) — its floor, or the width the drafter
 * last dragged it to.
 *
 * ⚠⚠ That second branch used to be *no position at all*, which `dockview` reads as
 * "the ACTIVE group" — the drawing's. A drafter who had closed Layers, Properties
 * and History and then opened any panel got it tabbed over the canvas, at the
 * canvas's width. The comment at the call site already called that default wrong;
 * it simply had no branch for the case where it applied.
 */
export function sidePlacement(
  host: string | undefined,
  id: string,
):
  | { position: { referencePanel: string; direction: "within" } }
  | { position: { direction: "right" }; initialWidth?: number } {
  if (host) return { position: { referencePanel: host, direction: "within" } };
  const width = openingWidth(id, useSettingsStore.getState().drafting.panelWidths);
  return { position: { direction: "right" }, ...(width ? { initialWidth: width } : {}) };
}

/**
 * The shipped arrangement: the drawing, Layers to its right, Properties and
 * History tabbed below.
 *
 * Its own function because §11.7 made it one of TWO ways the workspace can be
 * built, and a restore that fell through into it inline was the bug that blanked
 * the window.
 */
export function buildDefaultLayout(api: DockviewApi, drawingId: string | null, drawingName: string) {
  /**
   * ⚠⚠ **The centre is §11.9's start panel when NOTHING is open.** Seeding a
   * `drawing` panel here regardless would give the SHELL document a tab — a
   * drawing that is never saved, never listed and never counted, sitting in the
   * strip as though it were one.
   *
   * ⚠ `params` names WHICH document a drawing panel draws. Without it the panel
   * rendered nothing at all — found by driving: the first drawing's tab was a
   * blank canvas while the Layers panel beside it counted its objects.
   */
  const centre = drawingId ?? START_PANEL;
  api.addPanel(
    drawingId
      ? {
          id: drawingId,
          component: "drawing",
          title: drawingName,
          params: { documentId: drawingId },
        }
      : { id: START_PANEL, component: "start", title: drawingName },
  );
  // Layers docks to the right of the drawing, which is where every CAD tool
  // puts it and therefore where a drafter looks first.
  api.addPanel({
    id: "layers",
    component: "layers",
    title: panelTitleById("layers"),
    position: { referencePanel: centre, direction: "right" },
    /**
     * ⚠⚠ **400 RATHER THAN 240, AND THE OLD REASONING IS WHY IT HAD TO
     * MOVE.** It read: *"240 rather than 300. The column holds a layer NAME
     * and five glyph columns; **the name is the only part that wants room**,
     * and 300 was giving the rest padding out of the drawing's width."*
     * ⛔ **The linetype and lineweight columns refute that premise** — the
     * name is no longer the only part that wants room, and at 240 it came out
     * NEGATIVE.
     *
     * ⚠⚠ **THE COST, so the next person meets it rather than discovers it:
     * this takes ~160 px off the drawing area on FIRST RUN**, for every
     * drafter including those who never look at linetype. The old comment was
     * making that same argument and it was right when it was written; the
     * trade was taken on 2026-09-10 with the cost stated.
     *
     * ⚠ Opening width and floor are deliberately the SAME number — the panel
     * opens at exactly the width it needs — and `minWidth` on the panel
     * inventory carries the derivation. The splitter still drags, down to the
     * floor.
     */
    /**
     * ⚠⚠ **The column OPENS at the widest opening width of the panels in it**
     * (decided 2026-09-29, §11.4): each panel's floor, or the width the drafter
     * dragged it to. On a fresh profile that is Layers' 432 — Properties' 280
     * shares the column and cannot make it narrower. `sideWidths.ts` keeps it
     * there afterwards, because `dockview` rescales every column
     * proportionally when the window does.
     */
    initialWidth: Math.max(
      openingWidth("layers", useSettingsStore.getState().drafting.panelWidths) ?? 0,
      openingWidth("properties", useSettingsStore.getState().drafting.panelWidths) ?? 0,
    ),
    minimumWidth: panelMinWidth("layers"),
  });
  // Properties sits BELOW Layers rather than beside it: both are reference
  // surfaces for the same selection, and a drafter reads down the right-hand
  // column. §14 gap 8.
  api.addPanel({
    id: "properties",
    component: "properties",
    title: panelTitleById("properties"),
    position: { referencePanel: "layers", direction: "below" },
    minimumWidth: panelMinWidth("properties"),
  });
  // History TABS with Properties rather than taking more of the column:
  // both answer questions about what has just happened, and a drafter looks
  // at one or the other rather than both at once (§11.4, §14 gap 9).
  api.addPanel({
    id: "history",
    component: "history",
    title: panelTitleById("history"),
    position: { referencePanel: "properties", direction: "within" },
    minimumWidth: panelMinWidth("history"),
  });
  // ⚠ The column's split is DECIDED, not dockview's even one, which left the
  // stack 232 px of a 463 px dock at 1436 × 771 (`columnSplit.ts`). Read from
  // the dock as it is now; a dock not laid out yet (0) keeps dockview's split.
  const split = defaultColumnSplit(api.height);
  const stack = api.getPanel("properties")?.group;
  if (split && stack) stack.api.setSize({ height: split.stack });
  api.getPanel("properties")?.api.setActive();
}
