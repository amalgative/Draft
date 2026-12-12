import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n/t";
import { useSettingsStore } from "../state/settingsStore";
import { RIBBON_ICON_SIZES, type RibbonDock, type RibbonIconSize } from "./ribbonLayout";
import type { ToolbarId, ToolbarSize } from "./toolbarIds";

/**
 * ⛔⛔ **DRAG A BAR TO AN EDGE, AND DRAG ITS INNER EDGE TO SIZE IT — fix/111,
 * 2026-10-31.** The owner: *"is the toolbars suppose to be movable? also it has
 * not right click options"*, and *"you should be able to scale the size of the
 * tool bar somehow"*; he chose a right-click menu AND dragging, and sizes by
 * edge drag AND by menu.
 *
 * ⚠⚠ **ONE path into the store for every door.** A drag, the right-click menu,
 * the Settings row and the typed command (`RIBBONDOCK`, `PROPBARDOCK`,
 * `RIBBONICONS`, `PROPBARSIZE`) all write the same drafting field
 * (`dockBar`, `sizeBar` below), so the four cannot disagree and every one
 * persists.
 *
 * ⛔ **The ribbon and the properties bar never FLOAT** (spec.md §11.6). Their
 * drag lands on one of the four edges or nowhere: let go away from every edge,
 * or press Escape, and nothing changes.
 *
 * ⛔⛔ **A TOOLBAR can (fix/114, 2026-10-31 — the owner's ruling, reversing
 * §11.6's "Draft ships no FLOATING toolbars" for the five toolbars only).** Its
 * grip passes `place.float`, so a release away from every edge floats it there;
 * Escape still cancels.
 */

/** The bars this module drags — and, since fix/112, each of the five toolbars. */
export type DraggableBar = "ribbon" | "propbar" | `toolbar:${ToolbarId}`;

/** The three named sizes — the ribbon's icon sizes, and the properties bar's sizes since fix/111. */
export const BAR_SIZES = RIBBON_ICON_SIZES;
export type BarSize = RibbonIconSize;

/** Dock a bar — the one write every door shares. */
export function dockBar(bar: DraggableBar, dock: RibbonDock): void {
  const { setDrafting, drafting } = useSettingsStore.getState();
  if (bar === "ribbon") setDrafting({ ribbonDock: dock });
  else if (bar === "propbar") setDrafting({ propertiesBarDock: dock });
  else setDrafting({ toolbarDock: { ...drafting.toolbarDock, [toolbarOf(bar)]: dock } });
  // ⚠ A toolbar's "float" is not an edge — `floatToolbar` (toolbarModel.ts) writes it.
}

/** Size a bar — the one write every door shares. */
export function sizeBar(bar: DraggableBar, size: ToolbarSize): void {
  const { setDrafting } = useSettingsStore.getState();
  // ⚠ fix/121: a toolbar has five sizes; the ribbon and properties bar keep three,
  //   so a size they do not have is refused here rather than stored.
  const barSize = (BAR_SIZES as readonly string[]).includes(size) ? (size as BarSize) : null;
  if (bar === "ribbon") {
    if (barSize) setDrafting({ ribbonIconSize: barSize });
  } else if (bar === "propbar") {
    if (barSize) setDrafting({ propBarSize: barSize });
  } else setDrafting({ toolbarIconSize: size }); // ⛔ fix/123: every toolbar — one size
}

/** The toolbar a `toolbar:<id>` bar names. */
const toolbarOf = (bar: `toolbar:${ToolbarId}`): ToolbarId => bar.slice("toolbar:".length) as ToolbarId;

/**
 * How near an edge, as a share of the window's extent across it, a release must
 * be to dock there. ⚠ A share AND a ceiling: a quarter of a 4K window is far
 * from any edge to the eye, so 160 px caps it.
 */
const EDGE_SHARE = 0.25;
const EDGE_MAX_PX = 160;

/**
 * The edge a pointer at (x, y) would dock a bar to, in a `w`×`h` window — or
 * `null` in the middle, where a release CANCELS rather than guessing.
 *
 * ⚠ The NEAREST edge wins, measured as a share of the window's extent across
 * it, so a tall narrow window does not favour its left and right edges.
 */
export function nearestEdge(x: number, y: number, w: number, h: number): RibbonDock | null {
  const zone = (extent: number) => Math.min(EDGE_MAX_PX, extent * EDGE_SHARE);
  const candidates: [RibbonDock, number, number][] = [
    ["top", y, zone(h)],
    ["bottom", h - y, zone(h)],
    ["left", x, zone(w)],
    ["right", w - x, zone(w)],
  ];
  const inside = candidates.filter(([, d, z]) => d <= z);
  if (!inside.length) return null;
  inside.sort((a, b) => a[1] / a[2] - b[1] / b[2]);
  return inside[0]![0];
}

/** How far a pointer must move before a press on a grip becomes a drag. */
const DRAG_START_PX = 4;

/**
 * The DOCK GRIP: the dotted handle at a bar's leading end. Drag it to an edge
 * of the window; the edge it would dock to is shown while dragging, and a
 * release there docks the bar through `dockBar`. Escape, or a release in the
 * middle, changes nothing.
 *
 * ⚠ Pointer CAPTURE, as the ribbon's stacking handle does, so the drag survives
 * leaving a 10px grip on its first pixel. ⚠ The keyboard's route is the bar's
 * right-click menu (its Dock row), as the tooltip says — a grip has no sensible
 * arrow-key meaning across four edges.
 */
export function DockGrip({
  bar,
  vertical,
  place,
  className,
  title,
  onMove,
  onContextMenu,
  children,
}: {
  bar: DraggableBar;
  vertical: boolean;
  /**
   * fix/113: where among the bars already on `edge` a drop at (x, y) lands, and
   * the marker to draw there — for a TOOLBAR, which shares its edge's band. A
   * release then calls `drop` instead of `dockBar`. Absent for the ribbon and the
   * properties bar, which have an edge to themselves.
   */
  place?: {
    at: (edge: RibbonDock, x: number, y: number) => Insertion;
    drop: (edge: RibbonDock, index: number) => void;
    /**
     * ⛔ fix/114: a release AWAY from every edge FLOATS the toolbar there — at
     * pointer (x, y), the drag having moved it by (dx, dy). Absent for the ribbon
     * and the properties bar, for which a release in the middle still cancels.
     */
    float?: (x: number, y: number, dx: number, dy: number) => void;
    /**
     * ⛔ fix/121: a floating PALETTE under the pointer, if any — and where among
     * its toolbars a release would put this one. Asked BEFORE the edges: a
     * palette near the top of the drawing sits inside the top edge's zone, and
     * a drafter dropping onto it means the palette.
     */
    over?: (x: number, y: number) => (Insertion & { readonly key: string }) | null;
    /** fix/121: released over palette `key`, at `index` — join it. */
    join?: (key: string, index: number) => void;
  };
  /** fix/114: a FLOATING toolbar's title strip is its grip — its own class and text. */
  className?: string;
  title?: string;
  /** fix/114: the drag's offset so far, so a floating palette can follow the pointer; (0, 0) when it ends. */
  onMove?: (dx: number, dy: number) => void;
  /** fix/121: a floating palette's title strip opens the PALETTE's menu. */
  onContextMenu?: (e: React.MouseEvent) => void;
  children?: React.ReactNode;
}) {
  /**
   * ⚠⚠ fix/121: `moved` is a REF set the moment the drag passes its threshold,
   * and the release reads IT — not `dragging`, which is render state. Measured in
   * WebKitGTK: a release arriving before React had re-rendered the last move (a
   * quick flick, or a scripted drag) read `dragging` as false, so a drop onto a
   * palette, an edge or the drawing did nothing. The ref cannot be stale.
   */
  const start = useRef<{ x: number; y: number; id: number; moved?: boolean } | null>(null);
  const [target, setTarget] = useState<RibbonDock | null | undefined>(undefined);
  const [insert, setInsert] = useState<Insertion | null>(null);
  const dragging = target !== undefined;

  const end = (el: Element | null) => {
    const s = start.current;
    if (s && el && "releasePointerCapture" in el) {
      try {
        (el as HTMLElement).releasePointerCapture(s.id);
      } catch {
        // Already released — the capture was lost, which ends the drag anyway.
      }
    }
    start.current = null;
    setTarget(undefined);
    setInsert(null);
    onMove?.(0, 0);
  };

  // Escape cancels a drag in progress.
  useEffect(() => {
    if (!dragging) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        start.current = null;
        setTarget(undefined);
        setInsert(null);
        onMove?.(0, 0);
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [dragging, onMove]);

  const down = (e: ReactPointerEvent<HTMLSpanElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const move = (e: ReactPointerEvent<HTMLSpanElement>) => {
    const s = start.current;
    if (!s) return;
    if (!s.moved && Math.hypot(e.clientX - s.x, e.clientY - s.y) < DRAG_START_PX) return;
    s.moved = true;
    const pal = place?.over?.(e.clientX, e.clientY) ?? null;
    const edge = pal ? null : nearestEdge(e.clientX, e.clientY, window.innerWidth, window.innerHeight);
    setTarget(edge);
    setInsert(pal ?? (edge && place ? place.at(edge, e.clientX, e.clientY) : null));
    onMove?.(e.clientX - s.x, e.clientY - s.y);
  };
  const up = (e: ReactPointerEvent<HTMLSpanElement>) => {
    const s = start.current;
    if (!s) return;
    const moved = s.moved === true;
    const pal = moved ? (place?.over?.(e.clientX, e.clientY) ?? null) : null;
    const edge = moved && !pal ? nearestEdge(e.clientX, e.clientY, window.innerWidth, window.innerHeight) : null;
    const wasDragging = moved;
    end(e.currentTarget);
    if (pal) {
      place?.join?.(pal.key, pal.index);
      return;
    }
    if (!edge) {
      // fix/114: a TOOLBAR released away from every edge floats there.
      if (wasDragging && place?.float) place.float(e.clientX, e.clientY, e.clientX - s.x, e.clientY - s.y);
      return;
    }
    if (place) place.drop(edge, place.at(edge, e.clientX, e.clientY).index);
    else dockBar(bar, edge);
  };

  const cls = className ?? (vertical ? "bar-dockgrip bar-dockgrip-vertical" : "bar-dockgrip");
  return (
    <>
      <span
        className={dragging ? `${cls} dragging` : cls}
        data-bar={bar}
        aria-label={t("chrome.dockGrip.aria")}
        title={title ?? t(place?.float ? "chrome.dockGrip.tipToolbar" : "chrome.dockGrip.tip")}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={(e) => end(e.currentTarget)}
        /*
          ⛔⛔ fix/120: only a PALETTE's strip handles the right-click itself (fix/121's
          `onContextMenu`). A plain grip has no menu of its own, and it used to
          `stopPropagation` so its bar's menu would not open — which stopped the
          NATIVE event before `document`, where the suppressor
          (`nativeContextMenu.ts`) is all that cancels the webview's menu. Driven in
          WebKitGTK, a right-click on any bar's grip showed Back / Forward / Stop /
          Reload. Every grip sits inside its bar, so the event now goes on to the
          bar's own menu. `nativeMenuReach.test.tsx` holds it.
        */
        onContextMenu={onContextMenu}
      >
        {children}
      </span>
      {dragging &&
        createPortal(
          <div className={`bar-dockdrop${target ? ` bar-dockdrop-${target}` : " bar-dockdrop-none"}`} data-edge={target ?? ""}>
            {target && <span className="bar-dockdrop-label">{t(DOCK_EDGE_LABEL[target])}</span>}
          </div>,
          document.body,
        )}
      {dragging &&
        insert?.marker &&
        createPortal(
          // fix/113: WHERE among the toolbars already there the drop lands.
          <div
            className="bar-insertmark"
            data-index={insert.index}
            style={{ left: insert.marker.x, top: insert.marker.y, width: insert.marker.w, height: insert.marker.h }}
          />,
          document.body,
        )}
    </>
  );
}

/** fix/113: a drop's place among the bars on an edge, and the marker to draw there. */
export interface Insertion {
  readonly index: number;
  readonly marker: { x: number; y: number; w: number; h: number } | null;
}

export interface BarRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * ⛔ fix/113: where a drop at (x, y) lands among the bars on `edge`, given their
 * rects IN ORDER. Bars share BANDS along the edge (side by side), so a bar's
 * place is (its band, its position along the band); the pointer's band is the
 * one whose cross extent it is in, else the nearest. The index is how many bars
 * come before the pointer; the marker is a thin line at that place, across the
 * band.
 */
export function insertionAt(rects: readonly BarRect[], edge: RibbonDock, x: number, y: number): Insertion {
  if (!rects.length) return { index: 0, marker: null };
  const horizontal = edge === "top" || edge === "bottom";
  const main = (r: BarRect): [number, number] => (horizontal ? [r.left, r.left + r.width] : [r.top, r.top + r.height]);
  const cross = (r: BarRect): [number, number] => (horizontal ? [r.top, r.top + r.height] : [r.left, r.left + r.width]);
  const pm = horizontal ? x : y;
  const pc = horizontal ? y : x;
  // Bands: bars whose cross starts agree, in the order they come.
  const bands: number[][] = [];
  rects.forEach((r, i) => {
    const b = bands.find((band) => Math.abs(cross(rects[band[0]!]!)[0] - cross(r)[0]) < 2);
    if (b) b.push(i);
    else bands.push([i]);
  });
  const spanOf = (band: number[]) => [
    Math.min(...band.map((i) => cross(rects[i]!)[0])),
    Math.max(...band.map((i) => cross(rects[i]!)[1])),
  ];
  let bi = bands.findIndex((band) => {
    const [a, b] = spanOf(band);
    return pc >= a! && pc <= b!;
  });
  if (bi < 0) {
    const dist = bands.map((band) => {
      const [a, b] = spanOf(band);
      return pc < a! ? a! - pc : pc - b!;
    });
    bi = dist.indexOf(Math.min(...dist));
  }
  const band = bands[bi]!;
  const before = band.filter((i) => {
    const [a, b] = main(rects[i]!);
    return (a + b) / 2 < pm;
  });
  const index = bands.slice(0, bi).reduce((n, bd) => n + bd.length, 0) + before.length;
  const [ca, cb] = spanOf(band);
  const at = before.length ? main(rects[before[before.length - 1]!]!)[1] : main(rects[band[0]!]!)[0];
  const marker = horizontal
    ? { x: at - 1, y: ca!, w: 3, h: cb! - ca! }
    : { x: ca!, y: at - 1, w: cb! - ca!, h: 3 };
  return { index, marker };
}

/** The edge names the drop indicator shows — the same keys as the Dock rows. */
export const DOCK_EDGE_LABEL = {
  top: "interface.dock.top",
  bottom: "interface.dock.bottom",
  left: "interface.dock.left",
  right: "interface.dock.right",
} as const satisfies Record<RibbonDock, string>;

/**
 * Which way is TOWARD THE DRAWING from each dock, as a sign on the drag axis —
 * a side dock drags along x and a top or bottom one along y. The ribbon's
 * stacking handle reads the drag the same way.
 */
export const TOWARD_DRAWING: Record<RibbonDock, 1 | -1> = { left: 1, right: -1, top: 1, bottom: -1 };

/** Pixels of drag per size step. */
export const SIZE_STEP_PX = 24;

/**
 * The size a drag of `delta` px TOWARD the drawing snaps to, from `from`.
 * ⚠ Rounded to the nearest step and clamped at Small and Large — a drag past
 * the end stays at the end rather than wrapping.
 */
export function sizeForDrag<S extends string>(from: S, delta: number, sizes: readonly S[] = BAR_SIZES as readonly string[] as readonly S[]): S {
  const i = sizes.indexOf(from) + Math.round(delta / SIZE_STEP_PX);
  return sizes[Math.max(0, Math.min(sizes.length - 1, i))]!;
}

/**
 * The SIZE GRIP: a thin handle on a bar's INNER edge — the one facing the
 * drawing. Dragging it resizes the bar live (`onPreview`), and the release
 * snaps to one of the three sizes through `sizeBar`. Escape cancels, back to
 * the size the drag started at.
 */
export function SizeGrip({
  bar,
  dock,
  size,
  onPreview,
  lines,
  sizes = BAR_SIZES,
}: {
  bar: DraggableBar;
  dock: RibbonDock;
  size: ToolbarSize;
  onPreview: (s: ToolbarSize | null) => void;
  /** fix/121: the sizes a Shift-drag snaps between — a toolbar's five; the bars' three by default. */
  sizes?: readonly ToolbarSize[];
  /**
   * fix/113: a TOOLBAR's rows or columns. With it, a plain drag adds or removes
   * a line of buttons — the ribbon's inner edge, which the owner approved — and
   * Shift+drag sizes the bar instead. Without it (the properties bar, which has
   * no lines) a plain drag sizes.
   */
  lines?: { value: number; max: number; step: number; set: (n: number) => void };
}) {
  const drag = useRef<{ from: number; start: ToolbarSize; id: number; lines?: number } | null>(null);
  const [active, setActive] = useState(false);
  const side = dock === "left" || dock === "right";
  const at = (e: { clientX: number; clientY: number }) => (side ? e.clientX : e.clientY);

  useEffect(() => {
    if (!active) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        const d = drag.current;
        // ⚠ A lines drag writes as it goes, as the ribbon's does — so Escape
        //   puts the line count back.
        if (d?.lines !== undefined) lines?.set(d.lines);
        drag.current = null;
        setActive(false);
        onPreview(null);
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [active, onPreview, lines]);

  return (
    <div
      className={`bar-sizegrip bar-sizegrip-${dock}${active ? " dragging" : ""}`}
      data-bar={bar}
      role="separator"
      aria-orientation={side ? "vertical" : "horizontal"}
      aria-label={t("chrome.sizeGrip.aria")}
      title={t(lines ? (side ? "chrome.toolbarGrip.columns" : "chrome.toolbarGrip.rows") : "chrome.sizeGrip.tip")}
      data-mode={lines ? "lines" : "size"}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        drag.current = {
          from: at(e),
          start: size,
          id: e.pointerId,
          ...(lines && !e.shiftKey ? { lines: lines.value } : {}),
        };
        e.currentTarget.setPointerCapture?.(e.pointerId);
        setActive(true);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const delta = (at(e) - d.from) * TOWARD_DRAWING[dock];
        if (d.lines !== undefined && lines) {
          const n = Math.max(1, Math.min(lines.max, d.lines + Math.round(delta / lines.step)));
          if (n !== lines.value) lines.set(n);
          return;
        }
        onPreview(sizeForDrag(d.start, delta, sizes));
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        if (!d) return;
        drag.current = null;
        setActive(false);
        onPreview(null);
        if (d.lines !== undefined) return;
        sizeBar(bar, sizeForDrag(d.start, (at(e) - d.from) * TOWARD_DRAWING[dock], sizes));
      }}
      onPointerCancel={() => {
        drag.current = null;
        setActive(false);
        onPreview(null);
      }}
    />
  );
}
