import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { registry } from "../commands/registry";
import { dispatchUiCommand } from "./dialogFirst";
import { useAvailability } from "./useAvailability";
import { canonicalAlias, shorthandAlias } from "../commands/aliases";
import { CommandIcon } from "./commandIcons";
import type { CommandSession } from "../commands/session";
import { commandTitle } from "../commands/commandTitle";
import { t } from "../i18n/t";
import type { StringKey } from "../i18n/catalog";
import { useSettingsStore } from "../state/settingsStore";
import { ContextMenu, type ContextMenuItem } from "./common/ContextMenu";
import { DOCK_EDGE_LABEL, DockGrip, SizeGrip, dockBar, insertionAt, sizeBar, type Insertion } from "./barDrag";
import { RIBBON_DOCKS, isVertical, type RibbonDock } from "./ribbonLayout";
import {
  TOOLBAR_ICON_PX,
  TOOLBAR_LINES,
  TOOLBAR_SIZES,
  type ToolbarLines,
  type ToolbarPlace,
  type ToolbarSize,
} from "./toolbarIds";
import {
  TOOLBAR_DEFS,
  TOOLBAR_IDS,
  floatAt,
  floatToolbar,
  joinPalette,
  linesFor,
  linesPatch,
  movePalette,
  palettes,
  placeToolbar,
  placeToolbars,
  setToolbarShown,
  showBeside,
  toolbarGroups,
  toolbarVisible,
  toolbarsOnEdge,
  type ToolbarId,
} from "./toolbarModel";

/**
 * Docked toolbars (spec.md §11.6).
 *
 * **§11.6 decided AGAINST these, and the decision is reversed rather than
 * quietly ignored** — the section now records both sides. The original argument
 * was that "a toolbar is a ribbon panel with different chrome", and as an
 * argument about MARKUP that is correct. What it missed is the difference a
 * drafter feels: **the ribbon is tabbed and a toolbar is not.** Someone drawing
 * a plan alternates LINE, TRIM and OFFSET hundreds of times across two ribbon
 * tabs, and a tab switch between every pair of commands is the cost the ribbon
 * cannot remove. An always-visible strip of twenty is a different affordance,
 * not a second copy of the same one.
 *
 * **What keeps it from being a second surface is that it is the SAME schema.**
 * A toolbar is a few `groups.ts` groups rendered as a strip — no toolbar-specific
 * list of commands exists, so one cannot drift from the ribbon or the menu
 * (`toolbarModel.ts`).
 *
 * ⛔⛔ **fix/112 (2026-10-31): FIVE toolbars, one per ribbon tab**, each on or
 * off on its own and docked to its own edge, sized Small / Medium / Large, with
 * the same dock grip, inner-edge size drag and right-click menu as the ribbon
 * and the properties bar (`barDrag.tsx`). Several on one edge stack, in the
 * tabs' order. ~~Still no floating.~~
 *
 * ⛔⛔ **fix/114 (2026-10-31): a toolbar can FLOAT** — the owner's ruling, for
 * these five only, inside the window over the drawing area (`FloatingToolbars`
 * below; spec §11.6 records the reversal). The ribbon and the properties bar
 * stay docked.
 */

/**
 * The menu rows that turn each toolbar on and off — on EVERY bar's right-click menu.
 *
 * ⛔ fix/121: `from` is the TOOLBAR whose menu this is. A toolbar turned ON from
 * it lands beside it — same edge, right after it, or in its floating palette
 * (`showBeside`). From any other surface (`from` absent) it goes to its own
 * saved place, as before.
 */
export function toolbarToggleItems(from?: ToolbarId): ContextMenuItem[] {
  const s = useSettingsStore.getState().drafting;
  return TOOLBAR_IDS.map((id, i) => {
    const on = toolbarVisible(s, id);
    return {
      label: t(TOOLBAR_DEFS[id].nameKey),
      separatorBefore: i === 0,
      onClick: () => {},
      choices: [false, true].map((want) => ({
        label: t(want ? "propBar.menu.on" : "propBar.menu.off"),
        checked: want === on,
        onClick: () => {
          if (want === on) return;
          if (want && from && from !== id) {
            const st = useSettingsStore.getState();
            st.setDrafting(showBeside(st.drafting, id, from));
          } else setToolbarShown(id, want);
        },
      })),
    };
  });
}

const SIZE_NAME: Record<ToolbarSize, StringKey> = {
  small: "interface.iconSize.small",
  medium: "interface.iconSize.medium",
  large: "interface.iconSize.large",
  // fix/121: the two larger toolbar sizes.
  xlarge: "toolbar.size.xlarge",
  xxlarge: "toolbar.size.xxlarge",
};

/** A toolbar's own Dock, Size and Rows / Columns rows, for its right-click menu. */
function toolbarOwnItems(id: ToolbarId, dock: ToolbarPlace, size: ToolbarSize, lines: ToolbarLines): ContextMenuItem[] {
  return [
    {
      label: t("interface.ribbonDock.label"),
      separatorBefore: true,
      onClick: () => {},
      choices: [
        ...RIBBON_DOCKS.map((d) => ({
          label: t(DOCK_EDGE_LABEL[d]),
          checked: d === dock,
          onClick: () => dockBar(`toolbar:${id}`, d),
        })),
        // ⛔ fix/114: FLOATING, over the drawing area, at its last floating place.
        {
          label: t("interface.dock.float"),
          checked: dock === "float",
          onClick: () => {
            const st = useSettingsStore.getState();
            st.setDrafting(floatToolbar(st.drafting, id));
          },
        },
      ],
    },
    {
      label: t("propBar.menu.size"),
      onClick: () => {},
      choices: TOOLBAR_SIZES.map((sz) => ({
        label: t(SIZE_NAME[sz]),
        checked: sz === size,
        onClick: () => sizeBar(`toolbar:${id}`, sz),
      })),
    },
    {
      // ⛔ fix/113: ROWS docked top or bottom, COLUMNS docked left or right —
      //   one setting, and the label says which it is here.
      label: t(dock !== "float" && isVertical(dock) ? "toolbar.menu.columns" : "toolbar.menu.rows"),
      onClick: () => {},
      choices: TOOLBAR_LINES.map((n) => ({
        label: String(n),
        checked: n === lines,
        onClick: () => setToolbarLines(id, n),
      })),
    },
    namesItem(),
  ];
}

/**
 * ⛔ fix/123: the toolbars' names beside their grips — On/Off, one setting for
 * all, on every toolbar surface's menu.
 */
function namesItem(): ContextMenuItem {
  const on = useSettingsStore.getState().drafting.toolbarShowNames === true;
  return {
    label: t("toolbar.menu.names"),
    onClick: () => {},
    choices: [false, true].map((want) => ({
      label: t(want ? "propBar.menu.on" : "propBar.menu.off"),
      checked: want === on,
      onClick: () => useSettingsStore.getState().setDrafting({ toolbarShowNames: want }),
    })),
  };
}

/**
 * fix/113: a toolbar's rows or columns — the write the menu, the inner-edge drag
 * and Settings share. ⛔ fix/121: for its whole EDGE (or floating palette).
 */
export function setToolbarLines(id: ToolbarId, n: ToolbarLines): void {
  const st = useSettingsStore.getState();
  const patch = linesPatch(st.drafting, id, n);
  // ⚠ Two LITERAL writes rather than one spread, so `settable.test.ts` sees both
  //   fields written (docked: the edge's count; floating: the palette's).
  if (patch.toolbarEdgeLines) st.setDrafting({ toolbarEdgeLines: patch.toolbarEdgeLines });
  else if (patch.toolbarLines) st.setDrafting({ toolbarLines: patch.toolbarLines });
}

/**
 * Icon px per size. ⚠ Medium is 18 — the toolbar as it shipped (an 18 px icon in
 * a 22 px button) — not the ribbon's 20, whose buttons carry a label too.
 */
const TOOLBAR_ICON = TOOLBAR_ICON_PX;
const BUTTON_PAD = 2;

function ToolbarStrip({
  id,
  session,
  grip,
}: {
  id: ToolbarId;
  session: CommandSession;
  /**
   * fix/121: the grip at its start. Absent: the docked grip. `null`: none (a
   * palette of one, whose title strip is its grip). A node: that grip (a toolbar
   * in a palette of several, pulled out by its own).
   */
  grip?: ReactNode | null;
}) {
  const unavailable = useAvailability(session);
  const place = useSettingsStore((st) => st.drafting.toolbarDock[id] ?? "top");
  const floating = place === "float";
  // ⚠ A floating toolbar lays out as a TOP one does — its lines are rows.
  const dock: RibbonDock = floating ? "top" : place;
  // ⛔ fix/123: the ONE toolbar icon size, not this toolbar's own.
  const stored = useSettingsStore((st) => st.drafting.toolbarIconSize ?? "medium");
  // ⛔ fix/121: the EDGE's count (or the palette's), not this toolbar's own.
  const lines = useSettingsStore((st) => linesFor(st.drafting, id));
  const [preview, setPreview] = useState<ToolbarSize | null>(null);
  const size = preview ?? stored;
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const vertical = isVertical(dock);
  const icon = TOOLBAR_ICON[size];
  // ⛔ fix/123: the name beside the grip. It lives in the DOCKED grip only — a
  //   floating toolbar never renders that grip (its palette's title strip names
  //   it), so no floating check is needed here; a teeth check showed one dead.
  const showName = useSettingsStore((st) => st.drafting.toolbarShowNames === true);
  const name = t(TOOLBAR_DEFS[id].shortKey);

  const run = (cmd: string) => dispatchUiCommand(cmd, session);

  return (
    <div
      className={`toolbar toolbar-${floating ? "float" : dock}${vertical ? " toolbar-vertical" : ""}`}
      role="toolbar"
      data-toolbar={id}
      data-size={size}
      data-lines={lines}
      aria-label={t(TOOLBAR_DEFS[id].nameKey)}
      // ⚠ Bare NUMBERS: the stylesheet multiplies by px, and `--toolbar-lines`
      //   is a grid's row (or column) count.
      style={
        { "--toolbar-btn": icon + 2 * BUTTON_PAD, "--toolbar-lines": lines, "--toolbar-name-px": TOOLBAR_NAME_PX[size] } as React.CSSProperties
      }
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      {grip !== undefined ? grip : (
        <DockGrip
          bar={`toolbar:${id}`}
          vertical={vertical}
          // ⛔ fix/113: a toolbar SHARES its edge, so a drop lands at the pointer's
          //   place among the toolbars already there; ⛔ fix/114: released away
          //   from every edge, it FLOATS there.
          place={toolbarPlace(id)}
          // ⛔ fix/123: with names on, the NAME is part of the handle — a drag on it
          //   moves the toolbar, a right-click on it opens the toolbar's menu —
          //   and the full name is the grip's hint (it may be hidden down a side).
          {...(showName
            ? {
                className: `bar-dockgrip toolbar-grip-named${vertical ? " bar-dockgrip-vertical" : ""}`,
                title: t("toolbar.grip.named", { name, tip: t("chrome.dockGrip.tipToolbar") }),
              }
            : {})}
        >
          {showName && <ToolbarName text={name} vertical={vertical} lines={lines} size={size} />}
        </DockGrip>
      )}
      {toolbarGroups(id).map((g) => (
        // ⚠ Spoken, never seen — the shape a sighted sweep never catches.
        <div className="toolbar-group" key={g.title}>
          {g.commands.map((cmd) => {
            const def = registry.get(cmd)!;
            const o = registry.aliasOverrides();
            const short = shorthandAlias(def, o) || canonicalAlias(def, o);
            const why = unavailable(cmd);
            return (
              <button
                key={cmd}
                type="button"
                className="toolbar-btn"
                aria-label={commandTitle(def)}
                // An icon-only button has no room to explain itself, so the
                // tooltip is the only place the reason can go.
                title={why ?? `${commandTitle(def)} (${short.toUpperCase()})`}
                disabled={why !== null}
                onClick={() => run(cmd)}
              >
                <CommandIcon id={cmd} size={icon} />
              </button>
            );
          })}
        </div>
      ))}
      {!floating && (
      <SizeGrip
        bar={`toolbar:${id}`}
        dock={dock}
        size={stored}
        onPreview={setPreview}
        sizes={TOOLBAR_SIZES}
        // ⛔ fix/113: a plain drag adds or removes a row (column), as the ribbon's
        //   inner edge does; Shift+drag sizes. One button's pitch per line.
        lines={{ value: lines, max: TOOLBAR_LINES.length, step: icon + 2 * BUTTON_PAD, set: (n) => setToolbarLines(id, n as ToolbarLines) }}
      />
      )}
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={[...toolbarToggleItems(id), ...toolbarOwnItems(id, place, stored, lines)]}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

/**
 * ⛔⛔ The toolbars docked to ONE edge — fix/113, the owner: *"i should be able to
 * stack the toolbars next to each other if docked to the top and on top/bottom if
 * docked to the sides"*. They share a BAND, side by side ALONG the edge in the
 * stored order (left to right on the top and bottom, top to bottom on the sides),
 * and wrap to a new band further INWARD only when they do not fit — the
 * stylesheet's `flex-wrap` (`wrap-reverse` on the bottom and right, whose inward
 * is up and left). A band is as thick as its thickest toolbar.
 */
export function ToolbarEdge({ session, edge }: { session: CommandSession; edge: RibbonDock }) {
  const s = useSettingsStore((st) => st.drafting);
  const ids = toolbarsOnEdge(s, edge);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  if (!ids.length) return null;
  const last = ids[ids.length - 1]!;
  return (
    <div
      className={`toolbars toolbars-${edge}`}
      role="group"
      aria-label={t("shell.aria.toolbars")}
      data-edge={edge}
      // ⛔ fix/123: the band's BLANK space — beside the last toolbar, the rest of the
      //   strip — is a toolbar surface too (the owner: "the blank space on the
      //   toolbar should bring up toolbar right click options"). A toolbar's own
      //   right-click stops at the toolbar, so only the blank band reaches here.
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      {ids.map((id) => (
        <ToolbarStrip key={id} id={id} session={session} />
      ))}
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={[...toolbarToggleItems(last), ...bandOwnItems(edge, last, s.toolbarIconSize ?? "medium", linesFor(s, last))]}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

/**
 * ⛔ fix/123: the BAND's own rows — what belongs to the whole edge rather than to
 * one toolbar: the one icon size and the edge's rows or columns. (A toolbar's Dock
 * is its own, so it is on the toolbar's menu, not here.) A toolbar turned on from
 * here lands at the END of this edge — beside the last one.
 */
function bandOwnItems(edge: RibbonDock, last: ToolbarId, size: ToolbarSize, lines: ToolbarLines): ContextMenuItem[] {
  return [
    {
      label: t("propBar.menu.size"),
      separatorBefore: true,
      onClick: () => {},
      choices: TOOLBAR_SIZES.map((sz) => ({
        label: t(SIZE_NAME[sz]),
        checked: sz === size,
        onClick: () => sizeBar(`toolbar:${last}`, sz),
      })),
    },
    {
      label: t(isVertical(edge) ? "toolbar.menu.columns" : "toolbar.menu.rows"),
      onClick: () => {},
      choices: TOOLBAR_LINES.map((n) => ({
        label: String(n),
        checked: n === lines,
        onClick: () => setToolbarLines(last, n),
      })),
    },
    namesItem(),
  ];
}

/**
 * ⛔⛔ **WHERE EACH BAR SITS ON AN EDGE — fix/112.** From the window's edge
 * inward: the ribbon, then the properties bar, then the toolbars, and then the
 * drawing — which SHRINKS to make room rather than being covered, because every
 * one of these is a flex item beside it, never an overlay. Listed in DOM order,
 * so the bottom and right edges read inward-last.
 */
export const EDGE_STACK: Readonly<Record<RibbonDock, readonly ("ribbon" | "propbar" | "toolbars")[]>> = {
  top: ["ribbon", "propbar", "toolbars"],
  left: ["ribbon", "propbar", "toolbars"],
  bottom: ["toolbars", "propbar", "ribbon"],
  right: ["toolbars", "propbar", "ribbon"],
};

/** One edge's bars, in `EDGE_STACK` order. */
export function EdgeBars({
  edge,
  parts,
}: {
  edge: RibbonDock;
  parts: Partial<Record<"ribbon" | "propbar" | "toolbars", ReactNode>>;
}) {
  return (
    <>
      {EDGE_STACK[edge].map((p) => (
        <EdgePart key={p}>{parts[p] ?? null}</EdgePart>
      ))}
    </>
  );
}

/** A keyed passthrough, so React keeps each bar's identity across a re-dock. */
function EdgePart({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

/**
 * fix/113: the on-screen rects of the toolbars on `edge`, in their order, leaving
 * out `except` — the one being dragged, which must not be its own neighbour.
 */
function toolbarRects(edge: RibbonDock, except: ToolbarId | readonly ToolbarId[]) {
  const skip: readonly string[] = typeof except === "string" ? [except] : except;
  return [...document.querySelectorAll<HTMLElement>(`.toolbars-${edge} .toolbar[data-toolbar]`)]
    .filter((el) => !skip.includes(el.dataset.toolbar ?? ""))
    .map((el) => el.getBoundingClientRect());
}

/**
 * ⛔ fix/121: the floating PALETTE under (x, y) — not `skipKey`'s — and where
 * among its toolbars (other than `moving`) a drop would land, with the marker
 * drawn INSIDE the palette, between its toolbars.
 */
function paletteUnder(x: number, y: number, moving: readonly ToolbarId[], skipKey?: string): (Insertion & { key: string }) | null {
  for (const el of document.querySelectorAll<HTMLElement>(".toolbar-palette[data-palette]")) {
    const key = el.dataset.palette!;
    if (key === skipKey) continue;
    const r = el.getBoundingClientRect();
    if (x < r.left || x > r.left + r.width || y < r.top || y > r.top + r.height) continue;
    const rects = [...el.querySelectorAll<HTMLElement>(".toolbar[data-toolbar]")]
      .filter((tb) => !moving.includes(tb.dataset.toolbar as ToolbarId))
      .map((tb) => tb.getBoundingClientRect());
    const ins = insertionAt(rects, "top", x, y);
    return { ...ins, key };
  }
  return null;
}

/** The drawing area's box, which floating places are fractions of. */
const floatHost = () => document.querySelector<HTMLElement>("[data-toolbar-float-host]")?.getBoundingClientRect() ?? null;

/**
 * fix/113 + fix/114: what a toolbar's grip — docked, or a floating palette's
 * title strip — does on release: at an edge, it docks among the toolbars there
 * at the pointer; anywhere else over the window, it floats.
 */
function toolbarPlace(id: ToolbarId) {
  return {
    at: (edge: RibbonDock, x: number, y: number) => insertionAt(toolbarRects(edge, id), edge, x, y),
    drop: (edge: RibbonDock, index: number) => {
      const st = useSettingsStore.getState();
      st.setDrafting(placeToolbar(st.drafting, id, edge, index));
    },
    // ⛔ fix/121: over a floating palette (its own included: a reorder) — join it.
    over: (x: number, y: number) => paletteUnder(x, y, [id]),
    join: (key: string, index: number) => {
      const st = useSettingsStore.getState();
      st.setDrafting(joinPalette(st.drafting, [id], key, index));
    },
    float: (x: number, y: number, dx: number, dy: number) => {
      const h = floatHost();
      if (!h) return;
      const st = useSettingsStore.getState();
      // ⚠ fix/121: only a palette of ONE moves by its offset; a toolbar pulled out
      //   of a palette of several lands with its top-left at the pointer.
      const alone = st.drafting.toolbarDock[id] === "float" && palettes(st.drafting).some((p) => p.members.length === 1 && p.members[0] === id);
      const wasFloating = alone;
      // A palette dragged by its strip keeps its offset from the pointer; a docked
      // toolbar dropped in the middle puts its top-left at the pointer.
      const from = wasFloating ? floatAt(st.drafting, id) : null;
      const px = from ? from.x * h.width + dx : x - h.left;
      const py = from ? from.y * h.height + dy : y - h.top;
      st.setDrafting(
        floatToolbar(st.drafting, id, {
          x: h.width > 0 ? px / h.width : 0,
          y: h.height > 0 ? py / h.height : 0,
        }),
      );
    },
  };
}

/**
 * ⛔⛔ **FLOATING TOOLBARS — fix/114, 2026-10-31.** The owner: *"option to undock
 * the tool bars should be a thing"*; he ruled: float INSIDE the window, the five
 * toolbars only. They live in a layer over the DRAWING AREA — which is where this
 * renders (`App.tsx`, inside the drawing area's own box) — so they never cover
 * the ribbon, the properties bar or a docked command line.
 *
 * ⚠ The layer passes the pointer through (`pointer-events: none`); only the
 * palettes take it. The drawing is the layer's SIBLING, never its ancestor, so a
 * click on a palette runs its command and never reaches the drawing, and a click
 * beside one reaches the drawing untouched.
 */
export function FloatingToolbars({ session }: { session: CommandSession }) {
  const s = useSettingsStore((st) => st.drafting);
  const list = palettes(s);
  const hostRef = useRef<HTMLDivElement>(null);
  const [front, setFront] = useState<string[]>([]);
  const [, bump] = useState(0);
  // ⚠ Re-clamp when the drawing area changes size — a window shrinking, a panel opening.
  useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => bump((n) => n + 1));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const z = (key: string) => {
    const i = front.indexOf(key);
    return i < 0 ? 0 : i + 1;
  };
  return (
    <div className="toolbar-floats" ref={hostRef} data-toolbar-float-host="1">
      {list.map((p) => (
        <FloatingPalette
          key={p.key}
          paletteKey={p.key}
          members={p.members}
          session={session}
          z={z(p.key)}
          raise={() => setFront((f) => [...f.filter((x) => x !== p.key), p.key])}
        />
      ))}
    </div>
  );
}

/** ⛔ fix/121: a palette of several — Dock (all of them, in order) and Rows (shared). */
function paletteOwnItems(members: readonly ToolbarId[], lines: ToolbarLines, size: ToolbarSize): ContextMenuItem[] {
  return [
    {
      label: t("interface.ribbonDock.label"),
      separatorBefore: true,
      onClick: () => {},
      choices: [
        ...RIBBON_DOCKS.map((d) => ({
          label: t(DOCK_EDGE_LABEL[d]),
          checked: false,
          onClick: () => {
            const st = useSettingsStore.getState();
            st.setDrafting(placeToolbars(st.drafting, members, d, toolbarsOnEdge(st.drafting, d).length));
          },
        })),
        { label: t("interface.dock.float"), checked: true, onClick: () => {} },
      ],
    },
    // ⛔ fix/123: the toolbars' ONE icon size — from a palette's menu as from any toolbar's.
    {
      label: t("propBar.menu.size"),
      onClick: () => {},
      choices: TOOLBAR_SIZES.map((sz) => ({
        label: t(SIZE_NAME[sz]),
        checked: sz === size,
        onClick: () => sizeBar(`toolbar:${members[0]!}`, sz),
      })),
    },
    {
      label: t("toolbar.menu.rows"),
      onClick: () => {},
      choices: TOOLBAR_LINES.map((n) => ({
        label: String(n),
        checked: n === lines,
        onClick: () => setToolbarLines(members[0]!, n),
      })),
    },
    namesItem(),
  ];
}

/**
 * ⛔ fix/121: what a palette's TITLE STRIP does on release — it carries every
 * toolbar in the palette: onto an edge, they dock there in order; onto another
 * palette, they join it; anywhere else, the palette moves.
 */
function palettePlace(key: string, members: readonly ToolbarId[]) {
  return {
    at: (edge: RibbonDock, x: number, y: number) => insertionAt(toolbarRects(edge, members), edge, x, y),
    drop: (edge: RibbonDock, index: number) => {
      const st = useSettingsStore.getState();
      st.setDrafting(placeToolbars(st.drafting, members, edge, index));
    },
    over: (x: number, y: number) => paletteUnder(x, y, members, key),
    join: (to: string, index: number) => {
      const st = useSettingsStore.getState();
      st.setDrafting(joinPalette(st.drafting, members, to, index));
    },
    float: (_x: number, _y: number, dx: number, dy: number) => {
      const h = floatHost();
      if (!h || !members.length) return;
      const st = useSettingsStore.getState();
      const from = floatAt(st.drafting, members[0]!);
      st.setDrafting(
        movePalette(st.drafting, members, {
          x: h.width > 0 ? (from.x * h.width + dx) / h.width : 0,
          y: h.height > 0 ? (from.y * h.height + dy) / h.height : 0,
        }),
      );
    },
  };
}

function FloatingPalette({
  paletteKey,
  members,
  session,
  z,
  raise,
}: {
  paletteKey: string;
  members: readonly ToolbarId[];
  session: CommandSession;
  z: number;
  raise: () => void;
}) {
  const lead = members[0]!;
  const at = useSettingsStore((st) => floatAt(st.drafting, lead));
  const leadSize = useSettingsStore((st) => st.drafting.toolbarIconSize ?? "medium");
  const lines = useSettingsStore((st) => linesFor(st.drafting, lead));
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState({ dx: 0, dy: 0 });
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  // ⚠ And when the PALETTE changes size — Large, more rows, another language —
  //   which re-renders only the strip inside it, not this.
  const [, bump] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => bump((n) => n + 1));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // ⛔ CLAMPED on screen, every render: the stored place is a fraction, the
  //   palette must stay wholly inside the drawing area whatever its size now.
  useLayoutEffect(() => {
    // ⚠ The LAYER is the palette's parent. Not the layer's ref: on the first
    //   mount a child's layout effect runs before its parent's ref is attached.
    const p = ref.current;
    const h = p?.parentElement;
    if (!h || !p) return;
    const w = h.clientWidth;
    const hh = h.clientHeight;
    const pw = p.offsetWidth;
    const ph = p.offsetHeight;
    const left = Math.max(0, Math.min(at.x * w, w - pw));
    const top = Math.max(0, Math.min(at.y * hh, hh - ph));
    if (left !== pos.left || top !== pos.top) setPos({ left, top });
  });
  const several = members.length > 1;
  // ⛔ fix/121: one toolbar — its full name; several — their tabs' names, joined.
  const name = several ? members.map((m) => t(TOOLBAR_DEFS[m].shortKey)).join(" · ") : t(TOOLBAR_DEFS[lead].nameKey);
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <div
      ref={ref}
      className="toolbar-palette"
      data-floating={lead}
      data-palette={paletteKey}
      data-members={members.join(" ")}
      style={{ left: pos.left + drag.dx, top: pos.top + drag.dy, zIndex: 1 + z }}
      // ⛔ Nothing on a palette reaches the drawing beneath it. The drawing is a
      //   SIBLING of this layer, never an ancestor, so a press, click or release
      //   cannot bubble into it; the hover, wheel and double-click are stopped
      //   here as well so no listener up the tree reads them as the drawing's.
      //   ⚠ A PRESS is deliberately not stopped: the menus' click-away listeners
      //   on the window must still see it and close.
      onPointerDownCapture={raise}
      onPointerMove={stop}
      onDoubleClick={stop}
      onWheel={stop}
    >
      <DockGrip
        bar={`toolbar:${lead}`}
        vertical={false}
        className="toolbar-palette-title"
        title={t("toolbar.float.titleTip")}
        place={palettePlace(paletteKey, members)}
        onMove={(dx, dy) => setDrag({ dx, dy })}
        // ⛔ fix/121: the title strip's menu is the PALETTE's — one toolbar's own
        //   menu when it holds one; when it holds several, Dock and Rows for all.
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setMenu({ x: e.clientX, y: e.clientY });
        }}
      >
        <span className="toolbar-palette-name">{name}</span>
        <button
          type="button"
          className="toolbar-palette-close"
          aria-label={t("toolbar.float.close", { name })}
          title={t("toolbar.float.close", { name })}
          // ⚠ Not a drag: the strip's pointerdown would start one.
          onPointerDown={(e) => e.stopPropagation()}
          // ⛔ fix/121: the strip's × closes EVERY toolbar in the palette.
          onClick={() => {
            const st = useSettingsStore.getState();
            const shown = { ...st.drafting.toolbarShown };
            for (const m of members) shown[m] = false;
            st.setDrafting({ toolbarShown: shown });
          }}
        >
          {/* A drawn cross, not a text glyph: the name is in aria-label and title. */}
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M2 2 L8 8 M8 2 L2 8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </button>
      </DockGrip>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={[
            ...toolbarToggleItems(lead),
            ...(several ? paletteOwnItems(members, lines, leadSize) : toolbarOwnItems(lead, "float", leadSize, lines)),
          ]}
          onClose={() => setMenu(null)}
        />
      )}
      <div className="toolbar-palette-body">
        {members.map((m) => (
          <ToolbarStrip
            key={m}
            id={m}
            session={session}
            // ⛔ fix/121: in a palette of several each toolbar keeps its OWN grip,
            //   to pull it out; a palette of one is moved by its title strip.
            grip={several ? <DockGrip bar={`toolbar:${m}`} vertical={false} place={toolbarPlace(m)} /> : null}
          />
        ))}
      </div>
    </div>
  );
}

/** fix/123: a name's px per toolbar size — it scales with the icons, never past the button pitch. */
const TOOLBAR_NAME_PX: Record<ToolbarSize, number> = { small: 10, medium: 11, large: 12, xlarge: 14, xxlarge: 16 };

/**
 * ⛔ fix/123: a docked toolbar's name, beside its grip (top/bottom) or under it
 * (sides). ONE LINE always — the owner: *"Don't do name wrap, that will look
 * bad."* Along the top or bottom the toolbar is as wide as it needs, so it always
 * shows. Down a side it never WIDENS the column (the Columns setting decides the
 * width — the owner: *"In vertical mode if you have to have 2, 3 or 4 columns set
 * to see the name that is fine"*): it is MEASURED, and shown only when the full
 * name fits — hidden otherwise, never cut or ellipsised; the grip's hint carries
 * the full name either way.
 */
function ToolbarName({ text, vertical, lines, size }: { text: string; vertical: boolean; lines: number; size: ToolbarSize }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [fits, setFits] = useState<boolean | null>(vertical ? null : true);
  // Re-measure whenever what decides the fit changes.
  useLayoutEffect(() => setFits(vertical ? null : true), [text, vertical, lines, size]);
  useLayoutEffect(() => {
    if (fits !== null) return;
    const el = ref.current;
    if (!el) return;
    setFits(el.scrollWidth <= el.clientWidth + 0.5);
  });
  return (
    <span ref={ref} className="toolbar-name" data-fits={fits === null ? "measuring" : String(fits)}>
      {text}
    </span>
  );
}
