import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { t } from "../i18n/t";
import { useLanguage } from "../i18n/useLanguage";
import { bus } from "../ipc/bus";
import { activeDocumentId } from "../state/documents";
import { activeDocumentOnly } from "../engine/viewport/paneViewGate";
import { DEFAULT_VIEW } from "../engine/render3d/views";
import { MODEL_SPACE } from "../engine/scene/layout";
import type { Drawing } from "../engine/scene/drawing";
import { togglePaperSpaceViewport3d } from "../commands/layout/paperSpace3d";
import type { CommandSession } from "../commands/session";
import { useSettingsStore } from "../state/settingsStore";
import { CORNER3D_DEFAULT, CORNER3D_INSET, CORNER3D_TITLE_PX, clampCorner3dSize, fitCorner3d } from "./corner3dSize";
import { ContextMenu, type ContextMenuItem } from "./common/ContextMenu";
import { ContextMenuTailContext } from "./SurfaceMenu";
import { suppressesNativeMenu } from "./nativeContextMenu";
import { GraphWindow } from "./GraphWindow";
import { windowMenuItems } from "./FloatingWindow";
import { GRAPH_TOOLBAR_WIDTH } from "./GraphToolbar";
import { registry } from "../commands/registry";
import { preselectBlockToEdit } from "../commands/block/blockEditCommands";
import {
  DEFAULT_ARRANGEMENT,
  VPORT_ARRANGEMENTS,
  type VportArrangement,
} from "../engine/render3d/viewports";
import type { StringKey } from "../i18n/catalog";

const View3D = lazy(() => import("./View3D").then((m) => ({ default: m.View3D })));

/**
 * ⚠ Keys, resolved at call time — a `Record<…, string>` built here would freeze
 * the language at module load, which is the trap `panelCommands` and
 * `vportsCommand` both record. The SAME three keys `VPORTS` reads, deliberately:
 * two lists of arrangement names would be two things to translate and one to
 * forget.
 */
const ARRANGEMENT_KEY: Record<VportArrangement, StringKey> = {
  "third-angle": "vports.arrangement.thirdAngle",
  "first-angle": "vports.arrangement.firstAngle",
  reading: "vports.arrangement.reading",
};

/**
 * What the 3D button's right-click menu offers.
 *
 * ⚠⚠ **A pure function, and separate from the component for that reason.** The
 * component cannot be rendered in the suite — it lazy-loads three.js — so the
 * menu's CONTENTS, its checkmarks and which item is disabled are the part that
 * can be wrong and the part that is therefore tested. `Corner3D` only places it.
 *
 * ⚠ A FLAT menu, because `ContextMenu` has no submenus and giving it one for
 * three arrangements is more machinery than the problem. The `"✓ "` prefix is
 * the idiom `View3D`'s snap menu already uses, so a drafter meets one shape.
 */
export function modeMenuItems({
  mode,
  open,
  arrangement,
  documentId,
  setOpen,
  graphOpen,
  paperSpace = false,
}: {
  mode: "2d" | "3d" | "graph";
  open: boolean;
  /**
   * §17.7's node-graph window (added 2026-09-02) — whether it is showing, for
   * the tick. The row EMITS `graph:window` rather than calling a setter, so the
   * menu and `NODEWINDOW` are one action and cannot drift apart.
   */
  graphOpen: boolean;
  arrangement: VportArrangement;
  documentId: string;
  setOpen: (next: boolean) => void;
  paperSpace?: boolean;
}): ContextMenuItem[] {
  /**
   * ⚠⚠ **An ARRAY, not a template string, and that is not a style choice.**
   * `label` is a `ReactNode`, so `[tick, text]` renders identically — and a
   * template literal here would put four more rows in the drafter-facing census
   * tail. The text in them IS keyed; the census cannot see that through a
   * `${...}${...}`, so it counts the whole thing as unmeasured surface and the
   * ratchet grows for strings that are already translated.
   *
   * ⚠ `View3D`'s snap menu builds its ticked labels the template way and sits in
   * that tail as a result (`View3D.tsx:2051`). Following it would have been the
   * precedented choice and the wrong one; the cheaper fix was available here.
   */
  const tick = (on: boolean) => (on ? "\u2713 " : "\u2002\u2002");
  return [
    {
      label: [tick(mode === "2d"), t("corner3d.menu.2d")],
      onClick: () => bus.emit("pane:mode", { documentId, mode: "2d" }),
    },
    {
      label: paperSpace
        ? [tick(false), t("corner3d.menu.paperViewport3d")]
        : [tick(mode === "3d"), t("corner3d.menu.3d")],
      onClick: () => bus.emit("pane:mode", { documentId, mode: "3d" }),
    },
    {
      // §17.7's node editor, beside the two view modes rather than under a
      // separate door: it is a mode of this pane, and this menu is where a
      // drafter already comes to change what the pane shows.
      label: [tick(mode === "graph"), t("corner3d.menu.graph")],
      onClick: () => bus.emit("pane:mode", { documentId, mode: "graph" }),
    },
    {
      label: [tick(open && mode === "2d"), t("corner3d.menu.cornerWindow")],
      /**
       * ⚠⚠ **These two rows used to be DISABLED outside 2D, and use showed what
       * that cost**: in graph mode the other options did not work. The old note
       * argued that a window over a pane showing the same thing would be "a
       * small view of the same thing in front of itself" — true of the STATE,
       * and the wrong conclusion. A drafter picking "Node graph window" from a
       * graph pane means *put this in a window instead*, which is never
       * redundant; it just needs the pane switched back first.
       *
       * So the rows are always live, and they take the pane to 2D on the way.
       * The label is then true from wherever it is picked, which is the whole
       * job of a menu item.
       */
      onClick: () => {
        if (mode !== "2d") bus.emit("pane:mode", { documentId, mode: "2d" });
        setOpen(!open || mode !== "2d");
      },
      separatorBefore: true,
    },
    {
      /**
       * §17.7's node editor as a floating WINDOW, beside §16.5's — one was
       * requested on 2026-09-02, movable and resizable over the drawing.
       *
       * ⚠ It sits next to the corner 3D window rather than next to the graph
       * PANE MODE above, because what it has in common with its neighbour is
       * being a WINDOW: the rows above choose what the pane shows, these two
       * choose what floats over it.
       *
       * ⚠ Greyed while the pane IS the graph, on the same argument the row
       * above makes about 3D — a small view of the same thing, in front of
       * itself.
       */
      label: [tick(graphOpen && mode !== "graph"), t("corner3d.menu.graphWindow")],
      // ⚠ EMITS rather than calling a setter, so this row, the Window menu's
      // item and `NODEWINDOW` are ONE action. Taking the pane out of graph mode
      // is the handler's job, not this row's — see the note on the subscription.
      onClick: () => bus.emit("graph:window", { documentId, open: !graphOpen || mode === "graph" }),
    },
    {
      label: t("corner3d.menu.fourViewports"),
      onClick: () => bus.emit("vports:apply", { count: 4, arrangement, onlyIfOpen: false }),
      separatorBefore: true,
    },
    {
      label: t("corner3d.menu.singleViewport"),
      onClick: () => bus.emit("vports:apply", { count: 1, arrangement, onlyIfOpen: false }),
    },
    ...VPORT_ARRANGEMENTS.map((a, i) => ({
      label: [tick(a === arrangement), t(ARRANGEMENT_KEY[a])],
      // ⚠ `onlyIfOpen`, exactly as `VPORTS Arrangement` does: choosing an
      // arrangement is setting a preference, not an instruction to split the
      // window. It re-lays out a four-up that is already open and does nothing
      // otherwise.
      onClick: () => {
        useSettingsStore.getState().setDrafting({ vportArrangement: a });
        bus.emit("vports:apply", { count: 4, arrangement: a, onlyIfOpen: true });
      },
      separatorBefore: i === 0,
    })),
  ];
}

/**
 * §16.5's 3D view, floating in the corner of the drawing it belongs to.
 *
 * ⚠⚠ **Decided 2026-08-12.** It used to be a dockview panel opened `within`
 * the drawing's group — which was fine while there was one drawing, and became
 * wrong the moment the group held the open DOCUMENTS: a tab strip mixing
 * "Drawing1", "stair core" and "3D" asks a drafter to tell a document from a
 * view of one. Floating keeps it attached to the drawing it shows, costs no tab,
 * and sits with the view cube and preset buttons already in that corner.
 *
 * ⚠ **Per DRAWING, not per application.** Two drawings side by side each get
 * their own, because "show me this in 3D" is a question about one of them.
 *
 * ⚠ **`3D` toggles it**, which is what a drafter means by pressing it twice —
 * the old panel version raised an existing pane instead, because a tab that
 * closed itself would have been a way to lose the view by accident. A corner
 * panel is always one click from coming back.
 *
 * ⚠⚠ **AND THERE IS A TOGGLE IN THE CORNER, because there was not** (reported
 * 2026-08-12: there was no 3D toggle in the viewport corner). The
 * panel had an `×` that closed it and NOTHING that opened it: the only ways in
 * were typing `3D` or finding View ▸ 3D Pane. A control that can be switched
 * off from the drawing and only on from a menu is half a switch — the same
 * shape as `NEW` having a whole window and no door, which this repo has already
 * paid for once. The button is the switch now, and the `×` stays because it is
 * where a drafter looks to dismiss a floating thing.
 */
export function Corner3D({
  drawing,
  session,
  mode,
}: {
  drawing: Drawing;
  session: CommandSession;
  /**
   * What the pane this button sits in is currently showing.
   *
   * ⚠ Passed in rather than read here, because the pane OWNS it — the mode is
   * serialised into that panel's dockview params, and a second copy in this
   * component would be the two-sources-of-truth shape §11.7 already pays for
   * elsewhere.
   */
  mode: "2d" | "3d" | "graph";
}) {
  // ⚠⚠ `useLanguage()` because dockview mounts this OUTSIDE App's tree, so a
  // language switch does not re-render it — it would keep its last render and
  // sit there in the previous language. `readersResolveKeys` names it.
  useLanguage();
  const isPaperSpace = useSyncExternalStore(
    (cb) => drawing.subscribe(cb),
    () => drawing.activeSpace !== MODEL_SPACE,
  );
  const [open, setOpen] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  /**
   * §17.7's window, opened by `NODEWINDOW` from anywhere — the Window menu, a
   * keybinding, a macro, an agent driving the registry.
   *
   * ⚠ Filtered by `documentId`: the window belongs to a drawing, so two
   * documents open side by side each toggle their own rather than both.
   */
  useEffect(
    () =>
      bus.on("graph:window", (e) => {
        if (e.documentId !== drawing.id) return;
        const next = e.open === "toggle" ? !graphOpen : e.open;
        /**
         * ⚠⚠ **Asking for the window while the pane IS the graph takes the pane
         * back to 2D**, and the rule lives HERE rather than at each door.
         *
         * It was in the menu row first, and `NODEWINDOW` typed at the prompt
         * therefore toggled a flag and showed nothing — the window is suppressed
         * over a graph pane, so the drafter got silence from a command that had
         * plainly run. One rule at the point the request arrives means every
         * door behaves the same: the menu, the corner row, a keybinding, a
         * macro, anything driving the registry.
         */
        if (next && mode === "graph") bus.emit("pane:mode", { documentId: drawing.id, mode: "2d" });
        setGraphOpen(next);
      }),
    [drawing.id, graphOpen, mode],
  );
  /**
   * §7.4a's edit tab, opened by whatever asked for it — `COMPNEW`, the Graphs
   * rail, a macro. The shell runs the command because it holds the session.
   *
   * ⚠ The PRESELECTION is set immediately before the run and is consumed on
   * read, so a name left in the slot cannot open the wrong block on some
   * unrelated later `BEDIT` — which is the reason that slot works that way.
   */
  useEffect(
    () =>
      bus.on("block:edit", (e) => {
        if (e.documentId !== drawing.id) return;
        const def = registry.get("block.edit");
        if (!def) return;
        preselectBlockToEdit(e.name);
        void session.run(def); // void-safe: session.run — see sessionRunNeverRejects.test.ts
      }),
    [drawing.id, session],
  );

  /** Where the right-click menu was opened, or null when it is closed. */
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const arrangement =
    useSettingsStore((st) => st.drafting.vportArrangement) ?? DEFAULT_ARRANGEMENT;

  useEffect(() => {
    // ⚠ Only the drawing being LOOKED at. Without this, `3D` typed once would
    // open a corner view on every open document at the same time. The SAME rule
    // as every view command's (`paneViewGate.ts`), not a second copy of it, and
    // `paneViewGate.test.ts` reads this file to hold that.
    const gated = activeDocumentOnly(drawing.id, activeDocumentId);
    return bus.on("pane:open3d", gated(() => setOpen((was) => !was)));
  }, [drawing]);

  return (
    <>
      {/*
        ⚠ **A button rather than `ui/common/Toggle`**, which is a full-width
        switch ROW built for a panel — this is a floating control over a canvas.
        `aria-pressed` is what makes it a switch to a screen reader, and the
        title names the command, as every surface in Draft does.
      */}
      <button
        aria-label={t("corner3d.aria.mode")}
        // ⚠ PRESSED in any mode but 2D, and the title names where the click
        // goes rather than what the pane holds. Written as `=== "3d"` while
        // there were two modes, where the two readings cannot differ; the graph
        // is what tells them apart, and a button that read "not pressed" while
        // the pane showed a graph would be describing the wrong thing.
        aria-pressed={mode !== "2d"}
        title={t(
          mode !== "2d"
            ? "corner3d.tip.to2d"
            : isPaperSpace
              ? "corner3d.tip.paperViewport3d"
              : "corner3d.tip.to3d",
        )}
        // ⚠ The button SWAPS THE PANE (decided 2026-08-31), where it used to open
        // the floating corner window.
        //
        // ⚠⚠ **It names WHAT YOU ARE LOOKING AT, not where clicking takes you**
        // — ruled 2026-09-01, reversing the label this button shipped
        // with. In 3D it reads `3D`.
        //
        // The old form named the destination, which is the ordinary convention
        // for a button that DOES something. It was wrong here because this
        // control is not only a button: `aria-pressed` already reports it as a
        // switch, and the fill already goes accent-coloured in 3D — so the
        // label was the one part of the control disagreeing with the other two,
        // and it sat over a viewport whose mode is otherwise easy to lose track
        // of. Label, fill and `aria-pressed` now all answer "which mode is
        // this", and the TITLE carries what clicking does, which is where an
        // action belongs on a control that reads as state.
        //
        // ⚠⚠ The corner window is NOT gone and is NOT unreachable — the `3D`
        // command still toggles it. Its proper door is the right-click menu on
        // this button, which is the next piece; until that lands this button and
        // that command deliberately do DIFFERENT things, which is worth knowing
        // rather than reading as a defect.
        onClick={() => {
          if (mode === "2d" && isPaperSpace) {
            const res = togglePaperSpaceViewport3d(drawing);
            bus.emit("cli:output", { text: res.message, kind: res.changed ? "info" : "error" });
            return;
          }
          // ⚠ From the GRAPH the click lands on 2D, not 3D: this button is the
          // way back to the drawing, and the same rule the `3D` command follows.
          bus.emit("pane:mode", { documentId: drawing.id, mode: mode === "2d" ? "3d" : "2d" });
        }}
        // ⚠ RIGHT-CLICK offers the modes the button cannot: the corner window,
        // and §16.18's four-up with its arrangement (added 2026-08-31). The
        // click is the fast path to the one you use; the menu is where the rest
        // live, which is the same division the snap button on the status bar
        // already makes.
        onContextMenu={(e) => {
          e.preventDefault();
          setMenuAt({ x: e.clientX, y: e.clientY });
        }}
        style={{
          position: "absolute",
          /**
           * ⛔ **Over a GRAPH pane it stands clear of the node palette** (DRIVE ND1).
           * The palette runs down the pane's right edge with `Delete node` pinned
           * at its foot, and this button at `right: 12` sat on top of it at every
           * width — measured in WebKitGTK at 600, 900 and 1200 px, the button
           * covered the right half of `Delete node` and took its clicks. Moved
           * left by the palette's width, it sits at the CANVAS's corner, which is
           * where it sits over a 2D or 3D pane.
           */
          right: mode === "graph" ? GRAPH_TOOLBAR_WIDTH + 12 : 12,
          bottom: 12,
          zIndex: 6,
          height: 24,
          padding: "0 10px",
          fontSize: 11,
          lineHeight: "24px",
          cursor: "pointer",
          border: "1px solid var(--border, #2a2d33)",
          borderRadius: 3,
          // fix/119: `--bg-panel`, the token `--panel-bg` never was.
          background: mode !== "2d" ? "var(--accent, #3b6ea5)" : "var(--bg-panel)",
          color: mode !== "2d" ? "#ffffff" : "var(--text-dim, #9aa0a6)",
        }}
      >
        {mode === "3d" ? "3D" : mode === "graph" ? t("corner3d.button.graph") : "2D"}
      </button>
      {menuAt && (
        <ContextMenu
          x={menuAt.x}
          y={menuAt.y}
          items={modeMenuItems({
            mode,
            open,
            graphOpen,
            arrangement,
            documentId: drawing.id,
            setOpen,
            paperSpace: isPaperSpace,
          })}
          onClose={() => setMenuAt(null)}
        />
      )}
      {/* ⚠ No floating 3D window over a pane that IS 3D — it would be a small
          view of the same thing, in front of itself. The button stays either
          way, because it is the way back. */}
      {open && mode === "2d" && (
        <Corner3DPane drawing={drawing} session={session} onClose={() => setOpen(false)} />
      )}
      {/* ⚠ Not over a pane that IS the graph — the same rule as the 3D window
          one line up, for the same reason. */}
      {graphOpen && mode !== "graph" && (
        <GraphWindow drawing={drawing} session={session} onClose={() => setGraphOpen(false)} />
      )}
    </>
  );
}

/** The floating view itself — lazy, so a 2D session never pays for WebGL. */
export function Corner3DPane({
  drawing,
  session,
  onClose,
}: {
  drawing: Drawing;
  session: CommandSession;
  onClose: () => void;
}) {
  const showCube = useSettingsStore((st) => st.drafting.showViewCube);
  const storedW = useSettingsStore((st) => st.drafting.corner3dWidth);
  const storedH = useSettingsStore((st) => st.drafting.corner3dHeight);
  /**
   * The size mid-drag, or `null` when no drag is running.
   *
   * ⚠ Local state rather than writing the store on every pointer move, which is
   * the shape `CommandLine`'s strip already settled: a store write per frame
   * makes a resize drag lag the pointer, and it would also put a settings-file
   * write behind every one of them.
   */
  const [dragSize, setDragSize] = useState<{ width: number; height: number } | null>(null);
  const dragFrom = useRef<{ x: number; y: number; width: number; height: number } | null>(null);
  /**
   * The last size the pointer asked for, kept in a REF as well as in state.
   *
   * ⚠⚠ **`onPointerUp` cannot read `dragSize`**, and this is not a style
   * preference. The handler closes over the state from the render it was
   * attached in, so a `pointerup` delivered before React has committed the last
   * `pointermove`'s `setDragSize` sees a STALE size — and that stale size is what
   * would be written to the settings file, permanently. Caught by driving: the
   * panel settled at one size on screen and the store had a different one.
   *
   * The state drives the render, the ref decides what is stored. They are set
   * together and never separately.
   */
  const dragLatest = useRef<{ width: number; height: number } | null>(null);
  /** fix/116: the title strip's right-click menu. */
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);

  // ⚠⚠ Clamped on READ, not just at the end of a drag — turning the ViewCube on
  // raises the floor under a panel nobody is touching. See `corner3dSize.ts`.
  const size = clampCorner3dSize(
    dragSize ? dragSize.width : storedW,
    dragSize ? dragSize.height : storedH,
    showCube,
  );
  /**
   * ⛔⛔ fix/122: the PANE this window hangs in, measured, so the window never
   * runs off its top (`fitCorner3d`). `null` until measured — and in a harness
   * with no layout — which means "do not cap".
   */
  const rootRef = useRef<HTMLDivElement>(null);
  const [pane, setPane] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    const host = rootRef.current?.parentElement;
    if (!host) return;
    const read = () => setPane({ width: host.clientWidth, height: host.clientHeight });
    read();
    // ⚠ A host with no ResizeObserver (a test harness) still gets the one read.
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(host);
    return () => ro.disconnect();
  }, []);
  // ⚠ What is SHOWN, never what is stored: the drafter's size comes back with the room.
  const fit = fitCorner3d(size, pane, showCube);

  /** fix/116 + fix/122: the window's rows — its title strip's menu, and the tail of the 3D view's. */
  const cornerMenuItems = (): ContextMenuItem[] =>
    windowMenuItems({
            // The 3D view's two places: this corner window, or the drawing's
            // own pane in 3D — the corner menu's "3D in this pane".
            places: [
              { key: "window.menu.place.corner", current: true, go: () => {} },
              {
                key: "window.menu.place.pane",
                current: false,
                go: () => {
                  setMenuAt(null);
                  onClose();
                  bus.emit("pane:mode", { documentId: drawing.id, mode: "3d" });
                },
              },
            ],
            // ⚠ SIZE only: the corner window is anchored, it has no position to reset.
            resetKey: "window.menu.resetSize",
            onReset: () => {
              useSettingsStore
                .getState()
                .setDrafting({ corner3dWidth: CORNER3D_DEFAULT.width, corner3dHeight: CORNER3D_DEFAULT.height });
              setMenuAt(null);
            },
            onClose: () => {
              setMenuAt(null);
              onClose();
            },
          });

  return (
    <div
      ref={rootRef}
      data-corner3d
      // ⛔ fix/122: a right-click nothing inside claims opens the window's menu.
      onContextMenu={(e) => {
        if (e.defaultPrevented) return;
        if (!suppressesNativeMenu(e.target as Element)) return;
        e.preventDefault();
        setMenuAt({ x: e.clientX, y: e.clientY });
      }}
      style={{
        position: "absolute",
        right: CORNER3D_INSET.right,
        // ⚠ ABOVE the toggle, not over it. A switch that the thing it switches
        // covers up is a switch a drafter cannot find to turn off.
        bottom: CORNER3D_INSET.bottom,
        /**
         * ⚠ **Dragged, remembered, and floored by what the overlay needs.**
         *
         * The size a drafter left it at, clamped by `corner3dSize.ts`. That
         * module carries the reasoning this comment used to: at 320×240 the
         * ViewCube pushed the preset widget to y=120 and the bottom row of
         * presets fell off the pane, so the floor tracks the CUBE rather than
         * being a constant — hidden, the same contents fit in 112px less.
         *
         * ⚠ The old note here estimated "~235px under the title bar". Measured
         * on 2026-08-31 it is 272 with the cube shown, which is why the numbers
         * now live in one module that says where each came from.
         */
        width: fit.width,
        height: fit.height,
        display: "flex",
        flexDirection: "column",
        border: "1px solid var(--border, #2a2d33)",
        background: "var(--canvas-bg, #14161a)",
        // Above the canvas and its overlays, below any modal.
        zIndex: 5,
      }}
    >
      {/*
        §16.5's panel, resizable — the same gesture `CommandLine`'s strip uses,
        and deliberately the same mechanics: pointer CAPTURE rather than window
        listeners, so a fast drag that leaves the handle keeps resizing and
        releasing outside the window still ends the drag.

        ⚠⚠ **The TOP-LEFT corner, because the panel is anchored bottom-right.**
        Its right and bottom edges cannot move — they are pinned 12 and 44 from
        the viewport — so those two are the edges a handle must not be on. This
        is the same reasoning that flipped `CommandLine`'s strip to the edge the
        log GROWS ACROSS: a handle on a fixed edge drags the pointer one way and
        moves the panel the other.

        ⚠ Both dimensions at once. A corner grip is the one handle that does not
        need a second one, and it is what a floating panel anchored at a corner
        affords: away from the anchor is bigger, on both axes, with no sign to
        get wrong.

        14px square: bigger than `CommandLine`'s 5px strip because a corner is
        hit in two dimensions rather than one, and small enough not to swallow
        the orbit drags that start near the pane's edge.
      */}
      <div
        role="separator"
        aria-label={t("corner3d.aria.resize")}
        title={t("corner3d.tip.resize")}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          // ⚠ From the size SHOWN (fit), or a capped window would jump on the first move.
          dragFrom.current = { x: e.clientX, y: e.clientY, width: fit.width, height: fit.height };
          dragLatest.current = { width: fit.width, height: fit.height };
          setDragSize({ width: fit.width, height: fit.height });
        }}
        onPointerMove={(e) => {
          const from = dragFrom.current;
          if (!from) return;
          // Up and to the LEFT is bigger: the panel hangs off its bottom-right
          // anchor, so travel away from that corner is growth on both axes.
          const next = {
            width: from.width + (from.x - e.clientX),
            height: from.height + (from.y - e.clientY),
          };
          dragLatest.current = next;
          setDragSize(next);
        }}
        onPointerUp={() => {
          const last = dragLatest.current;
          if (dragFrom.current && last) {
            // ⚠ The CLAMPED size is what gets stored, not the raw drag. Writing
            // the raw one would put a below-floor number in the settings file
            // that every later read has to clamp again — and a settings file is
            // hand-editable, so what it holds should be a size that is legal.
            const settled = clampCorner3dSize(last.width, last.height, showCube);
            useSettingsStore
              .getState()
              .setDrafting({ corner3dWidth: settled.width, corner3dHeight: settled.height });
          }
          dragFrom.current = null;
          dragLatest.current = null;
          setDragSize(null);
        }}
        style={{
          position: "absolute",
          top: -3,
          left: -3,
          width: 14,
          height: 14,
          cursor: "nwse-resize",
          // Above the pane's own overlays, or the 3D canvas takes the drag.
          zIndex: 6,
        }}
      />
      <div
        data-window-title
        // ⛔ fix/116: the floating windows' title-strip menu (`windowMenuItems`).
        //   Only the STRIP: the 3D view below keeps its own right-click.
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setMenuAt({ x: e.clientX, y: e.clientY });
        }}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          height: CORNER3D_TITLE_PX,
          padding: "0 4px 0 8px",
          fontSize: 11,
          // ⛔ fix/119: the floating windows' title strip — `--bg-elev` under
          //   `--text`. It had no background of its own, so its THEMED dim text
          //   sat on the always-dark canvas: 2.98:1 in the light theme.
          background: "var(--bg-elev)",
          color: "var(--text)",
          borderBottom: "1px solid var(--border, #2a2d33)",
        }}
      >
        <span>3D</span>
        <button
          aria-label={t("corner3d.aria.close")}
          title={t("corner3d.tip.close")}
          onClick={onClose}
          style={{
            border: "none",
            background: "transparent",
            color: "inherit",
            cursor: "pointer",
            font: "inherit",
            padding: "0 4px",
          }}
        >
          ×
        </button>
      </div>
      {menuAt && (
        <ContextMenu
          x={menuAt.x}
          y={menuAt.y}
          onClose={() => setMenuAt(null)}
          items={cornerMenuItems()}
        />
      )}
      <div style={{ position: "relative", flex: 1, minHeight: 0 }}>
        {/* ⛔ fix/122: a menu the 3D view opens (its own items first) ends with this window's rows. */}
        <ContextMenuTailContext.Provider value={cornerMenuItems}>
        <Suspense fallback={<div style={{ padding: 8, fontSize: 11 }}>{t("shell.loading3d")}</div>}>
          <View3D
            drawing={drawing}
            session={session}
            paneId={`corner3d:${drawing.id}`}
            initialView={DEFAULT_VIEW}
            overlayScale={fit.scale}
          />
        </Suspense>
        </ContextMenuTailContext.Provider>
      </div>
    </div>
  );
}

