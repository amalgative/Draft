import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { registry } from "../commands/registry";
import { useLanguage } from "../i18n/useLanguage";
import { useAvailability } from "./useAvailability";
import { COMMAND_CATEGORIES, type CommandCategory } from "../commands/categories";
import type { CommandGroup } from "../commands/groups";
import { ribbonTabsForMode, workspaceMode } from "../engine/workspaceModes";
import { activeDocument, activeWorkspaceMode, subscribeDocuments, subscribeWorkspaceMode } from "../state/documents";
import { canonicalAlias, shorthandAlias } from "../commands/aliases";
import { CommandIcon } from "./commandIcons";
import type { CommandSession } from "../commands/session";
import type { HiddenRibbon } from "./ribbonCustom";
import {
  BUTTON_GAP,
  BUTTON_PX,
  FLYOUT_PAD_PX,
  ICON_PX,
  MAX_RIBBON_LINES,
  MIN_CANVAS_PX,
  RIBBON_DOCKS,
  RIBBON_ICON_SIZES,
  collapseGlyph,
  collapsedPanelGlyph,
  effectiveLines,
  fitPanels,
  horizontalFlyoutPlace,
  isVertical,
  labelsThatCollide,
  linesForDrag,
  linesToFit,
  maxLines,
  sideDockWidth,
  sideFlyoutPlace,
  type LabelSpan,
  type MeasuredPanel,
  type RibbonDock,
  type RibbonIconSize,
} from "./ribbonLayout";
import type { StringKey } from "../i18n/catalog";
import { ContextMenu, type ContextMenuItem } from "./common/ContextMenu";
import { DockGrip, TOWARD_DRAWING, sizeBar, sizeForDrag } from "./barDrag";
import { useSettingsStore } from "../state/settingsStore";
import {
  PINNED_GROUP_TITLE,
  bringGroupForward,
  bringToolForward,
  collapseGroup,
  groupKey,
  hiddenCount,
  hideGroup,
  hideTool,
  isGroupCollapsed,
  isGroupPromoted,
  isToolPromoted,
  reorderedCount,
  resetRibbonOrder,
  sendGroupBack,
  sendToolBack,
  showEverything,
  visibleCommands,
  visibleGroups,
} from "./ribbonCustom";
import { commandTitle } from "../commands/commandTitle";
import { dispatchUiCommand } from "./dialogFirst";
import { t, tPlural } from "../i18n/t";
import { categoryTitle, commandGroupTitle } from "./shellText";

/**
 * The ribbon (spec.md §11.3).
 *
 * **Data-driven from the command registry**, which §11.3 requires in as many
 * words: "the layout comes from a schema reading the command registry, not from
 * hardcoded markup". TABS are `categories.ts` and PANELS are `groups.ts` — the
 * same two files the menu bar reads, so the two surfaces cannot disagree about
 * what Draft can draw or how it is grouped. There is no ribbon-specific layout
 * table, and adding a command puts it in both surfaces at once.
 *
 * **It waited for icons rather than shipping without them**, which `plan.md` C.2
 * recorded as the reason: a ribbon of text buttons is a menu laid sideways. A
 * command with no glyph still renders — label only — so the surface degrades
 * rather than breaking, and §12's plugins get a working button without shipping
 * art.
 */
/**
 * The margin between panels, which a measurement has to add.
 *
 * `getBoundingClientRect` already includes each panel's own border and padding;
 * only the 4px margin sits outside it. Charged to every panel including the
 * first, which over-reserves by 4px — a conservative error, and the direction to
 * be wrong in: reserving slightly too much drops a panel one pixel early, where
 * reserving too little makes the last one overhang the window.
 */
const PANEL_GAP = 4;

/**
 * ⚠ Explicit maps rather than keys built by template — a templated key is
 * invisible to the orphan sweep (`ribbonDockCommand.ts`). The SETTINGS window's
 * own words, so the menu and the Settings row cannot name one choice twice.
 */
const SIZE_LABEL: Record<RibbonIconSize, StringKey> = {
  small: "interface.iconSize.small",
  medium: "interface.iconSize.medium",
  large: "interface.iconSize.large",
};
const DOCK_LABEL: Record<RibbonDock, StringKey> = {
  top: "interface.dock.top",
  bottom: "interface.dock.bottom",
  left: "interface.dock.left",
  right: "interface.dock.right",
};

type BimRibbonSubId = "build" | "spacesStructure" | "documentation" | "coordSpecs" | "allMenus";
interface BimRibbonSubDef {
  readonly id: BimRibbonSubId;
  readonly labelKey: StringKey;
  readonly groupTitles?: readonly string[];
  readonly asSubmenus?: boolean;
}
const BIM_RIBBON_SUBCATEGORIES: readonly BimRibbonSubDef[] = [
  {
    id: "build",
    labelKey: "ribbon.bimSub.build",
    groupTitles: ["Datum", "Walls & Openings", "Floors & Roofs"],
  },
  {
    id: "spacesStructure",
    labelKey: "ribbon.bimSub.spacesStructure",
    groupTitles: ["Circulation & Massing", "Structure"],
  },
  {
    id: "documentation",
    labelKey: "ribbon.bimSub.documentation",
    groupTitles: ["Views & Callouts", "Sheets & Tags"],
  },
  {
    id: "coordSpecs",
    labelKey: "ribbon.bimSub.coordSpecs",
    groupTitles: ["Phasing & Coordination", "IFC Exchange", "Specs"],
  },
  { id: "allMenus", labelKey: "ribbon.bimSub.allMenus", asSubmenus: true },
];

/*
 * Which way is TOWARD THE DRAWING from each dock: `TOWARD_DRAWING`, shared with
 * the properties bar's size grip since fix/111 (`barDrag.tsx`). Dragging the
 * inner edge toward the drawing adds a line; dragging it back takes one away.
 */

/**
 * Where a hint opens from each dock: toward the drawing, which is the one
 * direction guaranteed to have room and the one that never covers a neighbour
 * in the strip (`TooltipLayer.requestedSide`).
 */
const TIP_SIDE: Record<RibbonDock, string> = {
  top: "bottom",
  bottom: "top",
  left: "right",
  right: "left",
};

/** `--ui-scale` as the stylesheet sets it, or 1 where nothing does (jsdom). */
function uiScale(): number {
  if (typeof getComputedStyle === "undefined") return 1;
  const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ui-scale"));
  return Number.isFinite(v) && v > 0 ? v : 1;
}

/**
 * What one tab measured, at one line count, in one direction: each panel's
 * extent as the overflow charges it, and its parts for predicting another count.
 */
interface TabMeasure {
  readonly extents: readonly number[];
  readonly panels: readonly MeasuredPanel[];
}

/**
 * A panel's parts along the scarce axis (`ribbonLayout.MeasuredPanel`).
 *
 * Down a side the caption is STACKED under the buttons, so it is part of the
 * fixed height. Across the top it sits under them too, but the panel is as wide
 * as the WIDER of the two — so a panel whose buttons fold into fewer columns
 * than its caption is long stops narrowing at the caption, and that floor has to
 * be measured rather than assumed or a fit would promise room that is not there.
 */
function measurePanel(p: HTMLElement, vertical: boolean): MeasuredPanel {
  const along = (r: DOMRect) => (vertical ? r.height : r.width);
  const extent = along(p.getBoundingClientRect());
  const body = p.querySelector<HTMLElement>(":scope > .ribbon-panel-body");
  if (!body) return { fixed: extent, items: [] };
  const items = [...body.querySelectorAll<HTMLElement>(":scope > .ribbon-btn")].map((b) =>
    along(b.getBoundingClientRect()),
  );
  const bodyExt = along(body.getBoundingClientRect());
  if (vertical) return { fixed: extent - bodyExt, items };
  const title = p.querySelector<HTMLElement>(":scope > .ribbon-panel-title");
  let floor = 0;
  if (title && typeof document.createRange === "function") {
    const range = document.createRange();
    range.selectNodeContents(title);
    floor = range.getBoundingClientRect?.().width ?? 0;
  }
  const content = Math.max(bodyExt, floor);
  return { fixed: extent - content, items, floor };
}

export function Ribbon({ session }: { session: CommandSession }) {
  const dock = useSettingsStore((st) => st.drafting.ribbonDock);
  const vertical = isVertical(dock);
  const iconSize = useSettingsStore((st) => st.drafting.ribbonIconSize);
  const align = useSettingsStore((st) => st.drafting.ribbonAlign);
  const showLabels = useSettingsStore((st) => st.drafting.ribbonShowLabels);
  const showAllTabs = useSettingsStore((st) => st.drafting.showAllRibbonTabs);
  const modeId = useSyncExternalStore(subscribeWorkspaceMode, activeWorkspaceMode);
  const visibleTabs = ribbonTabsForMode(modeId, showAllTabs, COMMAND_CATEGORIES);
  const [tab, setTab] = useState<CommandCategory>(() => workspaceMode(modeId).defaultRibbonTab);
  const [bimSub, setBimSub] = useState<BimRibbonSubId>("build");
  const lastModeRef = useRef(modeId);
  useEffect(() => {
    if (lastModeRef.current !== modeId) {
      lastModeRef.current = modeId;
      setTab(workspaceMode(modeId).defaultRibbonTab);
      setFlyout(false);
      return;
    }
    if (!visibleTabs.includes(tab)) {
      setTab(visibleTabs[0] ?? "Draw");
      setFlyout(false);
    }
  }, [modeId, visibleTabs, tab]);
  /**
   * §11.3's "minimize to tabs only", PERSISTED since 2026-10-07 — see
   * `ribbonMinimized`. Named `collapsed` here still, because every branch below
   * already reads it and the meaning has not changed, only its lifetime.
   */
  const collapsed = useSettingsStore((st) => st.drafting.ribbonMinimized);
  const [flyout, setFlyout] = useState(false);
  /**
   * Stacked lines: columns down a side, rows across the top or bottom.
   *
   * `wanted` is what the drafter set for THIS dock; `cap` is what the window
   * affords right now (settled against the layout below), and the strip shows
   * the lesser. ⚠ The cap is
   * never written back: a drafter who widens the ribbon on a big monitor and
   * opens Draft on a laptop gets it back when they return to the monitor.
   */
  const storedLines = useSettingsStore((st) => st.drafting.ribbonLines);
  const wanted = effectiveLines(storedLines?.[dock], dock, iconSize);
  const [cap, setCap] = useState(MAX_RIBBON_LINES);
  const lines = Math.min(wanted, cap);
  const [scale] = useState(uiScale);
  const rootRef = useRef<HTMLDivElement>(null);

  const unavailable = useAvailability(session);

  const run = (id: string) => {
    dispatchUiCommand(id, session);
  };

  // Track active selection for the context-sensitive Ribbon strip.
  const activeDoc = useSyncExternalStore(subscribeDocuments, activeDocument, activeDocument);
  const activeDrawing = activeDoc?.drawing;
  const [, setSelTick] = useState(0);
  useEffect(() => {
    if (!activeDrawing) return;
    return activeDrawing.subscribe(() => setSelTick((n) => n + 1));
  }, [activeDrawing]);
  const selectedIds = activeDrawing?.selected;
  const contextStrip = (() => {
    if (!activeDrawing || !selectedIds || selectedIds.size === 0) return null;
    const kinds = new Set<string>();
    for (const id of selectedIds) {
      const e = activeDrawing.get(id);
      if (e) kinds.add(e.type);
    }
    if (kinds.size === 0) return null;
    const pick = (): { labelKey: StringKey; commands: readonly string[] } => {
      if (kinds.size === 1 && kinds.has("hatch")) {
        return { labelKey: "ribbon.context.hatch", commands: ["annotate.hatchedit", "modify.move", "modify.copy"] };
      }
      if ([...kinds].every((k) => k === "text" || k === "mtext")) {
        return { labelKey: "ribbon.context.text", commands: ["modify.textedit", "draw.style", "modify.move"] };
      }
      if (kinds.size === 1 && kinds.has("dimension")) {
        return { labelKey: "ribbon.context.dimension", commands: ["annotate.dimstyle", "annotate.dimoverride", "modify.move"] };
      }
      if ([...kinds].every((k) => k === "solid" || k === "mesh" || k === "brep")) {
        return { labelKey: "ribbon.context.solid", commands: ["draw3d.union", "draw3d.subtract", "draw3d.shell"] };
      }
      if (kinds.size === 1 && kinds.has("viewport")) {
        return { labelKey: "ribbon.context.viewport", commands: ["layout.vplock", "layout.vpclip", "view.vports"] };
      }
      if (kinds.size === 1 && kinds.has("blockref")) {
        return { labelKey: "ribbon.context.block", commands: ["block.edit", "block.explode", "modify.move"] };
      }
      return { labelKey: "ribbon.context.selection", commands: ["modify.move", "modify.copy", "modify.rotate", "modify.array"] };
    };
    const info = pick();
    return {
      heading: t(info.labelKey),
      count: selectedIds.size,
      commands: info.commands.filter((id) => registry.get(id) !== undefined),
    };
  })();

  const hidden = useSettingsStore((st) => st.drafting.hiddenRibbon);
  const order = useSettingsStore((st) => st.drafting.ribbonOrder);
  const collapsedGroups = useSettingsStore((st) => st.drafting.collapsedRibbon);
  /**
   * A stable signature of what is collapsed, for the cache below. A string
   * rather than the array because the array identity changes on every store
   * read, and an effect keyed on identity would clear the cache every render.
   */
  const collapsedSig = [...collapsedGroups].sort().join("\u0000");
  const orderSig = order.groups.join("\u0000") + "\u0001" + order.tools.join("\u0000");
  const setDrafting = useSettingsStore((st) => st.setDrafting);
  const known = (id: string) => registry.get(id) !== undefined;
  const rawGroups = visibleGroups(tab, hidden, known, order);
  const activeBimSub =
    tab === "BIM"
      ? (BIM_RIBBON_SUBCATEGORIES.find((s) => s.id === bimSub) ?? BIM_RIBBON_SUBCATEGORIES[0]!)
      : null;
  const groups =
    activeBimSub && !activeBimSub.asSubmenus && activeBimSub.groupTitles
      ? rawGroups.filter(
          (g) => g.title === PINNED_GROUP_TITLE || activeBimSub.groupTitles!.includes(g.title),
        )
      : rawGroups;
  const measureKey = tab === "BIM" ? `BIM:${bimSub}` : tab;

  const panelLabel = (category: CommandCategory, title: string): string =>
    title === PINNED_GROUP_TITLE ? t("ribbon.group.pinned") : commandGroupTitle(category, title);

  /**
   * §11.3's right-click customisation.
   *
   * **Every menu carries the way BACK**, and that is not politeness. A drafter
   * who hides a panel cannot right-click it to bring it back — it is gone — so
   * "Show everything" has to be reachable from whatever is left, including from
   * the empty strip when a whole tab has been hidden. A customisation with no
   * way out is a trap, and this one can hide its own escape.
   */
  const [menu, setMenu] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null);

  const restoreItem = (): ContextMenuItem[] => {
    const n = hiddenCount(hidden);
    const r = reorderedCount(order);
    const items: ContextMenuItem[] = [];
    if (n > 0) {
      items.push({
        // ⚠⚠ Found by DRIVING, 2026-08-27: the ONLY English left in this
        // menu, sitting directly beside `ribbon.hideTool` and
        // `ribbon.hideGroup`, which are keyed. A French drafter read
        // *"Masquer le panneau Lignes"* and *"Show everything hidden (1)"*
        // one line apart. ⚠ `tPlural` — the count is IN the sentence.
        label: tPlural("ribbon.showEverything", n),
        separatorBefore: true,
        onClick: () => setDrafting({ hiddenRibbon: showEverything() }),
      });
    }
    if (r > 0) {
      items.push({
        label: t("ribbon.resetOrder"),
        separatorBefore: n === 0,
        onClick: () => setDrafting({ ribbonOrder: resetRibbonOrder() }),
      });
    }
    return items;
  };

  const openMenu = (e: React.MouseEvent, items: ContextMenuItem[]) => {
    e.preventDefault();
    e.stopPropagation();
    const all = [...items, ...restoreItem(), ...appearanceItems()];
    setMenu({ x: e.clientX, y: e.clientY, items: all });
  };

  /**
   * §11.3's overflow: how many panels are shown, the rest in a flyout.
   *
   * **Widths are MEASURED ONCE PER TAB and cached**, which is the only way this
   * can work: a hidden panel measures zero, so measuring on every resize would
   * read the widths of a layout that has already been narrowed and never widen
   * again.
   *
   * ⚠⚠ **THIS USED TO SAY a panel's natural width "depends on how many buttons
   * it holds and nothing else — it does not change with the window", and §11.3a's
   * per-panel collapse made that false.** A collapsed panel is its caption and
   * nothing else, so its natural width now depends on the drafter's collapsed
   * set as well. **The cache is therefore cleared when that set changes**, in the
   * same effect that clears it for a re-dock or an icon-size change, and for the
   * same reason: a measurement taken under different conditions cannot decide
   * this one.
   *
   * ⛔ Clearing it is not bookkeeping, it is the FEATURE. Collapsing a panel
   * frees width, so the panels that were overflowing must come back out of the
   * `»` flyout — **a drafter who collapses a group to make room and gets no more
   * room has been handed a gesture that does nothing.**
   *
   * `Infinity` is the pre-measurement state, and it renders EVERY panel: that is
   * what makes the first pass measurable at all.
   */
  const bodyRef = useRef<HTMLDivElement>(null);
  /**
   * ⚠ Per tab, and holding each panel's PARTS as well as its extent: the
   * handle's double-click predicts the extents at every other line count from
   * them (`linesToFit`), and the panels the `»` is holding are not on screen to
   * be measured then — this pass, with everything rendered, is the one chance.
   */
  const widths = useRef(new Map<string, TabMeasure>());
  const [shown, setShown] = useState<number>(Infinity);

  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el || collapsed) return;

    const measure = () => {
      const cached = widths.current.get(measureKey);
      if (cached) {
        setShown(fitPanels(cached.extents, vertical ? el.clientHeight : el.clientWidth));
        return;
      }
      // `:scope >` matters: the flyout renders the same `.ribbon-panel` markup
      // INSIDE this element, and counting those would make the count match
      // while half the panels sat in a popover.
      const panels = [...el.querySelectorAll<HTMLElement>(":scope > .ribbon-panel")];
      if (panels.length !== groups.length) {
        // Not everything is on screen, so nothing measured here would be a
        // natural width. Show them all and come back — `shown` is in the deps
        // below precisely so that this returns.
        setShown(Infinity);
        return;
      }
      const w = panels.map(
        (p) => (vertical ? p.getBoundingClientRect().height : p.getBoundingClientRect().width) + PANEL_GAP,
      );
      widths.current.set(measureKey, { extents: w, panels: panels.map((p) => measurePanel(p, vertical)) });
      setShown(fitPanels(w, vertical ? el.clientHeight : el.clientWidth));
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
    // `shown` IS a dependency, and that is the mechanism rather than a mistake:
    // measuring needs every panel rendered, so the miss path widens the ribbon
    // and this effect has to run again to read it. Driving it is what showed the
    // version without it — a reset in a plain `useEffect` ran AFTER this layout
    // effect on mount, put `shown` back to Infinity, and the observer never
    // fired again because the size had not changed.
    // `vertical` is a dependency because the SCARCE AXIS changes with the dock,
    // and so do the natural sizes — a panel is wide and short across the top and
    // tall and narrow down the side. The cache is cleared with it below.
    // `lines` for the same reason as `iconSize`: a panel stacked in two columns
    // is a different height from the same panel in three.
  }, [tab, bimSub, measureKey, collapsed, groups.length, shown, vertical, iconSize, lines, showLabels, orderSig]);

  // Measured widths belong to a DIRECTION, not just a tab. Keeping them across a
  // re-dock would fit vertical panels against horizontal measurements, which is
  // wrong by roughly the aspect ratio of a panel.
  useEffect(() => {
    widths.current.clear();
    setShown(Infinity);
    // ICON SIZE belongs here as much as the direction does: a large-icon panel
    // is wider than a small-icon one, so a cached measurement taken at one size
    // would decide the overflow at another.
    // COLLAPSING is the third thing that invalidates a measurement, and the one
    // that is a feature rather than a correction: the freed width has to be
    // handed back to the panels that were overflowing.
    // STACKED LINES are the fourth, and the whole point of the handle: a wider
    // strip makes every panel shorter, and the panels the `»` was holding come
    // back out as it widens.
  }, [vertical, iconSize, collapsedSig, lines, showLabels, orderSig, bimSub]);

  // Click away or press Escape to close the flyout, which any popover has to do
  // or the first stray click leaves it floating over the drawing.
  useEffect(() => {
    if (!flyout) return;
    const close = () => setFlyout(false);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFlyout(false);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", key);
    };
  }, [flyout]);

  /**
   * One line's worth of the strip along the axis it grows: a button's width
   * plus the gap down a side, a button row's height across the top.
   *
   * MEASURED from a button on screen where there is one — the strip's width is
   * computed from `BUTTON_PX`, but a row's height depends on how many of its
   * labels wrap to two lines, which only the layout knows. The fallbacks are
   * for a tab whose every panel is collapsed.
   */
  const pitchNow = (): number => {
    const btns = bodyRef.current
      ? [...bodyRef.current.querySelectorAll<HTMLElement>(":scope > .ribbon-panel .ribbon-btn")]
      : [];
    if (vertical) {
      const w = btns[0]?.getBoundingClientRect().width;
      return (w && w > 0 ? w : BUTTON_PX[iconSize] * scale) + BUTTON_GAP;
    }
    const h = Math.max(0, ...btns.map((b) => b.getBoundingClientRect().height));
    return (h > 0 ? h : (ICON_PX[iconSize] + 30) * scale) + BUTTON_GAP;
  };

  /**
   * How far the drawing reaches along the axis the strip grows into, as the
   * layout WOULD give it: the parent's extent less every in-flow sibling but the
   * drawing's own area. Or `null` when nothing is laid out.
   *
   * ⚠⚠ **Not the drawing area's own rect**, and the first version read that. The
   * area is `min-width: 0`, so a strip already too wide for the window squeezes
   * it to ZERO — which read as "no layout yet", lifted the cap, and left a 12-
   * column ribbon covering the whole drawing (measured: 0 px of drawing at 900 px
   * wide). Computed from the parent, an overflow is a NEGATIVE number, which says
   * how far over it is.
   *
   * ⚠ A parent that measures nothing means there is no layout at all — jsdom, or
   * a preview pane that is not being painted — and is not read as a window too
   * small for the ribbon. Capping on it would fold every side dock to one column
   * wherever nothing is painted, which includes every test.
   */
  const drawingExtent = (): number | null => {
    const el = rootRef.current;
    const parent = el?.parentElement;
    if (!el || !parent) return null;
    const along = (r: DOMRect) => (vertical ? r.width : r.height);
    const total = along(parent.getBoundingClientRect());
    if (!(total > 0)) return null;
    let area: Element | null = null;
    let others = 0;
    for (const c of parent.children) {
      if (!(c instanceof HTMLElement)) continue;
      const cs = getComputedStyle(c);
      if (cs.position === "absolute" || cs.position === "fixed" || cs.display === "none") continue;
      if (!area && c !== el && parseFloat(cs.flexGrow) > 0) {
        area = c;
        continue;
      }
      others += along(c.getBoundingClientRect());
    }
    return area ? total - others : null;
  };
  const minDrawing = vertical ? MIN_CANVAS_PX.width : MIN_CANVAS_PX.height;

  /**
   * The most lines a DRAG or a key may ask for: the model's estimate from the
   * room the drawing has now (`maxLines`). Exact down a side, where every column
   * is one button wide; across the top a row can cost less than a pitch, so it is
   * a conservative answer there — and the cap below settles what actually fits.
   */
  const affordable = (): number => {
    const drawing = drawingExtent();
    return drawing === null ? MAX_RIBBON_LINES : maxLines(lines, pitchNow(), drawing - minDrawing);
  };

  /**
   * The drawing keeps its minimum: the cap, settled ONE LINE AT A TIME against
   * the layout as it is, after every render and every resize.
   *
   * ⚠⚠ **Measured, not modelled.** Across the top a row costs only what its
   * tallest button costs, and nothing at all past the biggest panel's button
   * count — so "each line costs one pitch" over-promised there, and the first
   * version left 75 px of drawing on a 640 px window with 12 rows asked for.
   *
   * ⚠ It cannot oscillate: it LOWERS only while the drawing is under its
   * minimum, and RAISES only when a whole pitch is spare — and no line costs
   * more than a pitch, so a raise never lands under the minimum.
   */
  const [resized, bumpResized] = useState(0);
  useLayoutEffect(() => {
    const parent = rootRef.current?.parentElement;
    if (!parent) return;
    const ro = new ResizeObserver(() => bumpResized((n) => n + 1));
    ro.observe(parent);
    return () => ro.disconnect();
  }, [dock]);
  useLayoutEffect(() => {
    if (collapsed) return;
    const drawing = drawingExtent();
    if (drawing === null) {
      if (cap !== MAX_RIBBON_LINES) setCap(MAX_RIBBON_LINES);
      return;
    }
    if (drawing < minDrawing && lines > 1) setCap(lines - 1);
    else if (cap < wanted && drawing - pitchNow() >= minDrawing) setCap(cap + 1);
  }, [resized, lines, cap, wanted, dock, iconSize, collapsed, tab]);

  const setLines = (n: number) => {
    if (n === lines) return;
    setDrafting({ ribbonLines: { ...storedLines, [dock]: n } });
  };

  /**
   * The handle's double-click: the fewest lines that show every panel of this
   * tab, or — if no count the drawing can afford does — the fewest that show the
   * most (`linesToFit`).
   *
   * ⚠ From the MEASURED parts of every panel, including the ones the `»` is
   * holding, which is why the measurement pass records them.
   */
  const fitAll = () => {
    const el = bodyRef.current;
    const m = widths.current.get(measureKey);
    if (!el || !m) return;
    const available = vertical ? el.clientHeight : el.clientWidth;
    setLines(linesToFit(m.panels, available, affordable(), PANEL_GAP));
  };

  /**
   * Dragging the handle. ⚠ Pointer CAPTURE rather than window listeners, so the
   * drag survives the pointer leaving a 5px handle — which it does on the first
   * pixel — without anything to remove afterwards.
   */
  // ⚠ `size` set: a SHIFT-drag (fix/111) — the icon size, not the line count.
  const drag = useRef<{ from: number; start: number; pitch: number; max: number; size?: RibbonIconSize } | null>(null);
  const [dragging, setDragging] = useState(false);
  const gripDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    drag.current = {
      from: vertical ? e.clientX : e.clientY,
      start: lines,
      pitch: pitchNow(),
      // ⚠ Taken ONCE, at the press: measured mid-drag it would shrink with every
      // column the drag had already added.
      max: affordable(),
      /**
       * ⛔ fix/111 (2026-10-31): the owner asked to size the bars by dragging
       * their inner edge. This edge already adds and removes LINES (§11.3b), a
       * shipped gesture; holding SHIFT makes the same drag snap the ICON SIZE
       * instead, through `sizeBar` — the write `RIBBONICONS`, the menu and
       * Settings make. The tooltip says so.
       */
      ...(e.shiftKey ? { size: iconSize } : {}),
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDragging(true);
  };
  const gripMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const delta = ((vertical ? e.clientX : e.clientY) - d.from) * TOWARD_DRAWING[dock];
    if (d.size) {
      const next = sizeForDrag(d.size, delta);
      if (next !== iconSize) sizeBar("ribbon", next);
      return;
    }
    setLines(linesForDrag(d.start, delta, d.pitch, d.max));
  };
  const gripUp = () => {
    drag.current = null;
    setDragging(false);
  };
  /**
   * The keyboard's way to the same thing: the arrow TOWARD the drawing adds a
   * line and the one away from it takes one off; Enter fits.
   */
  const gripKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step: Record<string, number> = vertical
      ? { ArrowRight: 1, ArrowLeft: -1 }
      : { ArrowDown: 1, ArrowUp: -1 };
    if (e.key === "Enter") {
      e.preventDefault();
      fitAll();
    } else if (step[e.key] !== undefined) {
      e.preventDefault();
      setLines(Math.max(1, Math.min(affordable(), lines + step[e.key]! * TOWARD_DRAWING[dock])));
    }
  };

  /**
   * ⛔ The ribbon's own appearance, on every right-click menu it opens (added
   * 2026-10-07). Icon size and dock had shipped in 0.6.5 and were reachable
   * only by typing `RIBBONICONS` and `RIBBONDOCK` or by finding the Settings
   * window's Ribbon tab — so the drafter who asked for them did not know they
   * existed. The menu a drafter opens ON the ribbon is where they look.
   *
   * ⚠ The same store writes the two commands make, so this is a third view of
   * one setting rather than a second implementation of it.
   */
  const appearanceItems = (): ContextMenuItem[] => [
    {
      label: t("interface.ribbonIconSize.label"),
      separatorBefore: true,
      onClick: () => {},
      choices: RIBBON_ICON_SIZES.map((s) => ({
        label: t(SIZE_LABEL[s]),
        checked: s === iconSize,
        onClick: () => setDrafting({ ribbonIconSize: s }),
      })),
    },
    {
      label: t("interface.ribbonDock.label"),
      onClick: () => {},
      choices: RIBBON_DOCKS.map((d) => ({
        label: t(DOCK_LABEL[d]),
        checked: d === dock,
        onClick: () => setDrafting({ ribbonDock: d }),
      })),
    },
    {
      label: t("ribbon.menu.showLabels"),
      onClick: () => {},
      choices: [
        {
          label: t("propBar.menu.on"),
          checked: showLabels,
          onClick: () => setDrafting({ ribbonShowLabels: true }),
        },
        {
          label: t("propBar.menu.off"),
          checked: !showLabels,
          onClick: () => setDrafting({ ribbonShowLabels: false }),
        },
      ],
    },
    {
      label: t("ribbon.menu.showAllTabs"),
      onClick: () => {},
      choices: [
        {
          label: t("propBar.menu.on"),
          checked: showAllTabs,
          onClick: () => setDrafting({ showAllRibbonTabs: true }),
        },
        {
          label: t("propBar.menu.off"),
          checked: !showAllTabs,
          onClick: () => setDrafting({ showAllRibbonTabs: false }),
        },
      ],
    },
    ...(collapsed
      ? []
      : [{ label: t("ribbon.menu.fit"), onClick: fitAll }]),
    {
      label: t(collapsed ? "ribbon.aria.expand" : "ribbon.aria.collapse"),
      onClick: () => setDrafting({ ribbonMinimized: !collapsed }),
    },
    {
      label: t("ribbon.menu.hide"),
      onClick: () => setDrafting({ showRibbon: false }),
    },
    // ~~fix/112: which of the five toolbars are on, on every bar's menu.~~
    // ⛔ fix/123 (2026-10-31), the owner: "right clicking on non toolbar items
    //   shouldn't bring up toolbar items … like right clicking on ribbon should
    //   bring up ribbon options". The ribbon's menu is the RIBBON's only; the
    //   toolbar rows live on the toolbars' own menus.
  ];

  const panelProps = (g: CommandGroup, index: number, inOverflow: boolean) => {
    const isPinned = g.title === PINNED_GROUP_TITLE;
    const key = groupKey(tab, g.title);
    const caption = panelLabel(tab, g.title);
    const promotedGroup = !isPinned && isGroupPromoted(order, key);
    const canBringGroupForward = !isPinned && !promotedGroup && (inOverflow || index > 0);
    return {
      group: g,
      // ⚠ The CATEGORY travels with the group because the caption's key needs
      // both halves — `Edit` is a group in Modify and in Model. Same two parts
      // as `groupKey`, which is what `hiddenRibbon` persists.
      category: tab,
      run,
      unavailable,
      known,
      hidden,
      collapsed:
        Boolean(tab === "BIM" && activeBimSub?.asSubmenus && !isPinned) ||
        isGroupCollapsed(collapsedGroups, key),
      size: ICON_PX[iconSize],
      dock,
      onBringGroupForward:
        inOverflow && !isPinned && !promotedGroup
          ? () => setDrafting({ ribbonOrder: bringGroupForward(order, key) })
          : undefined,
      onContext: (e: React.MouseEvent, id?: string) => {
        const toolDef = id ? registry.get(id) : undefined;
        const toolItems: ContextMenuItem[] =
          id && toolDef
            ? [
                isToolPromoted(order, id)
                  ? {
                      label: t("ribbon.sendToolBack", { name: commandTitle(toolDef) }),
                      onClick: () => setDrafting({ ribbonOrder: sendToolBack(order, id) }),
                    }
                  : {
                      label: t("ribbon.bringToolForward", { name: commandTitle(toolDef) }),
                      onClick: () => setDrafting({ ribbonOrder: bringToolForward(order, id) }),
                    },
                {
                  label: t("ribbon.hideTool", { name: commandTitle(toolDef) }),
                  onClick: () => setDrafting({ hiddenRibbon: hideTool(hidden, id) }),
                },
              ]
            : [];
        const groupOrderItems: ContextMenuItem[] = isPinned
          ? []
          : promotedGroup
            ? [
                {
                  label: t("ribbon.sendGroupBack", { name: caption }),
                  onClick: () => setDrafting({ ribbonOrder: sendGroupBack(order, key) }),
                },
              ]
            : canBringGroupForward
              ? [
                  {
                    label: t("ribbon.bringGroupForward", { name: caption }),
                    onClick: () => setDrafting({ ribbonOrder: bringGroupForward(order, key) }),
                  },
                ]
              : [];
        openMenu(e, [
          ...toolItems,
          ...groupOrderItems,
          {
            label: t(
              isGroupCollapsed(collapsedGroups, key)
                ? "ribbon.expandGroup"
                : "ribbon.collapseGroup",
              { name: caption },
            ),
            onClick: () =>
              setDrafting({
                collapsedRibbon: collapseGroup(
                  collapsedGroups,
                  key,
                  !isGroupCollapsed(collapsedGroups, key),
                ),
              }),
          },
          ...(isPinned
            ? []
            : [
                {
                  label: t("ribbon.hideGroup", { name: caption }),
                  onClick: () => setDrafting({ hiddenRibbon: hideGroup(hidden, key) }),
                },
              ]),
        ]);
      },
    };
  };

  /**
   * ⛔ fix/115: a label that would run into a neighbour breaks inside its button
   * (`markCollidingLabels`). Re-run whenever what is on the strip, or its words,
   * can have changed — not on every render, since it reads every button's rect.
   */
  const language = useLanguage();
  useLayoutEffect(() => {
    markCollidingLabels(bodyRef.current, vertical);
  }, [tab, bimSub, shown, vertical, iconSize, lines, collapsed, collapsedSig, hidden, language, showLabels, orderSig]);

  const visible = groups.slice(0, shown);
  // Named for what it is rather than "hidden": these panels are OVERFLOWED,
  // which is a different thing from §11.3's hiding and shares the strip with it.
  const overflowed = groups.slice(shown === Infinity ? groups.length : shown);
  const flyoutOpen = flyout && overflowed.length > 0;

  return (
    <div
      ref={rootRef}
      className={`ribbon dock-${dock} icons-${iconSize} align-${align}${showLabels ? "" : " no-labels"}`}
      role="toolbar"
      aria-label={t("shell.aria.ribbon")}
      data-tip-side={TIP_SIDE[dock]}
      data-lines={lines}
      style={
        vertical
          ? ({
              width: sideDockWidth(lines, iconSize, scale),
              // The flyouts open beside the strip and hold the same panels, so
              // they take its width and wrap the buttons at the same column.
              // ⚠ A bare NUMBER — React writes a custom property as given, and
              // the stylesheet multiplies it by 1px.
              "--ribbon-side-w": sideDockWidth(lines, iconSize, scale),
            } as React.CSSProperties)
          : ({ "--ribbon-rows": lines } as React.CSSProperties)
      }
    >
      {/*
        The strip's TAB row is a right-click target too: it is where a drafter
        reaches for the ribbon's own options, and on a minimised ribbon it is
        all there is to click.
      */}
      {/*
        ⛔ fix/115: down a side the tabs are a VERTICAL list, one per row (the
        stylesheet's grid), so the tablist says so to a screen reader.
      */}
      <div
        className="ribbon-tabs"
        role="tablist"
        aria-orientation={vertical ? "vertical" : "horizontal"}
        onContextMenu={(e) => openMenu(e, [])}
      >
        {/* fix/111: drag to dock at another edge of the window — never floating. */}
        <DockGrip bar="ribbon" vertical={vertical} />
        {visibleTabs.map((c) => (
          <button
            key={c}
            type="button"
            role="tab"
            aria-selected={tab === c && !collapsed}
            className={`ribbon-tab${tab === c && !collapsed ? " active" : ""}`}
            // ⚠ The whole name as a hint: one column of small icons is narrower
            // than "Structure", and the stylesheet cuts it to an ellipsis there.
            title={categoryTitle(c)}
            // Clicking the ACTIVE tab collapses, which is §11.3's "minimize to
            // tabs only" and the gesture every ribbon uses for it. Clicking a
            // different tab while collapsed opens that one, rather than merely
            // switching an invisible panel.
            onClick={() => {
              if (tab === c) setDrafting({ ribbonMinimized: !collapsed });
              else {
                setTab(c);
                if (collapsed) setDrafting({ ribbonMinimized: false });
              }
            }}
          >
            {categoryTitle(c)}
          </button>
        ))}
        <span className="ribbon-spacer" />
        {contextStrip && !vertical && (
          <div
            className="ribbon-context-strip"
            data-testid="ribbon-context-strip"
            aria-label={contextStrip.heading}
          >
            <span className="ribbon-context-label">
              {contextStrip.heading} ({contextStrip.count})
            </span>
            {contextStrip.commands.map((id) => {
              const def = registry.get(id)!;
              const why = unavailable(id);
              return (
                <button
                  key={id}
                  type="button"
                  className="ribbon-context-btn"
                  disabled={why !== null}
                  title={why ?? commandTitle(def)}
                  onClick={() => run(id)}
                >
                  {commandTitle(def)}
                </button>
              );
            })}
          </div>
        )}
        <button
          type="button"
          className="ribbon-collapse"
          aria-label={t(collapsed ? "ribbon.aria.expand" : "ribbon.aria.collapse")}
          title={t(collapsed ? "ribbon.tooltip.expand" : "ribbon.tooltip.collapse")}
          onClick={() => setDrafting({ ribbonMinimized: !collapsed })}
        >
          {collapseGlyph(dock, collapsed)}
        </button>
      </div>

      {tab === "BIM" && !collapsed && (
        <div
          className="ribbon-subtabs"
          data-testid="ribbon-bim-subcategories"
          role="tablist"
          aria-label={t("ribbon.bimSub.aria")}
        >
          {BIM_RIBBON_SUBCATEGORIES.map((sub) => (
            <button
              key={sub.id}
              type="button"
              role="tab"
              aria-selected={bimSub === sub.id}
              className={`ribbon-subtab${bimSub === sub.id ? " active" : ""}`}
              onClick={() => {
                setBimSub(sub.id);
                setFlyout(false);
              }}
            >
              {t(sub.labelKey)}
            </button>
          ))}
        </div>
      )}

      {!collapsed && (
        <div
          className="ribbon-panels"
          role="tabpanel"
          ref={bodyRef}
          // The strip itself is a right-click target, so "Show everything" stays
          // reachable when a drafter has hidden every panel in the tab and there
          // is no button left to click.
          onContextMenu={(e) => openMenu(e, [])}
        >
          {visible.map((g, index) => (
            <AnyPanel key={g.title} {...panelProps(g, index, false)} />
          ))}
          {overflowed.length > 0 && (
            <div className="ribbon-overflow">
              <button
                type="button"
                className="ribbon-more"
                aria-label={t("ribbon.morePanels")}
                aria-expanded={flyoutOpen}
                // ⚠ The TOOLTIP lists what is hidden behind the button, so it
                // takes the display names; the panels themselves keep their
                // canonical titles for `hiddenRibbon`.
                title={overflowed.map((g) => panelLabel(tab, g.title)).join(", ")}
                // Stopped, or the window-level close below would fire on the
                // same gesture that opened it and nothing would ever appear.
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setFlyout((v) => !v)}
              >
                »
              </button>
              {flyoutOpen && (
                // The flyout holds the WHOLE panel, not a list of names. A
                // drafter who reaches past the edge of a narrow window is
                // looking for a tool, and a menu of group titles would make
                // them guess which group it is in before they can see it.
                <RibbonFlyout dock={dock} fullWidth onClose={() => setFlyout(false)}>
                  {/*
                    ⛔ A collapsed panel stays collapsed INSIDE the flyout. It is
                    the same panel in a different container, and expanding it
                    here would make the flyout disagree with the ribbon about a
                    state the drafter set.
                  */}
                  {overflowed.map((g, index) => (
                    <AnyPanel key={g.title} {...panelProps(g, visible.length + index, true)} />
                  ))}
                </RibbonFlyout>
              )}
            </div>
          )}
        </div>
      )}

      {/*
        The handle on the strip's INNER edge — the one facing the drawing. Drag
        toward the drawing for another column (or row), back for one fewer;
        double-click to fit every panel of this tab. Not on a minimised ribbon:
        there are no buttons to stack.
      */}
      {tab === "BIM" && !collapsed && (
        <div
          className="ribbon-subtabs"
          data-testid="ribbon-bim-subcategories"
          role="tablist"
          aria-label={t("ribbon.bimSub.aria")}
        >
          {BIM_RIBBON_SUBCATEGORIES.map((sub) => (
            <button
              key={sub.id}
              type="button"
              role="tab"
              aria-selected={bimSub === sub.id}
              className={`ribbon-subtab${bimSub === sub.id ? " active" : ""}`}
              onClick={() => {
                setBimSub(sub.id);
                setFlyout(false);
              }}
            >
              {t(sub.labelKey)}
            </button>
          ))}
        </div>
      )}

      {!collapsed && (
        <div
          className={"ribbon-grip" + (dragging ? " dragging" : "")}
          role="separator"
          tabIndex={0}
          aria-orientation={vertical ? "vertical" : "horizontal"}
          aria-label={t("ribbon.grip.aria")}
          aria-valuenow={lines}
          aria-valuemin={1}
          aria-valuemax={Math.max(lines, Math.min(cap, MAX_RIBBON_LINES))}
          title={t(vertical ? "ribbon.grip.columnsSize" : "ribbon.grip.rowsSize")}
          onPointerDown={gripDown}
          onPointerMove={gripMove}
          onPointerUp={gripUp}
          onPointerCancel={gripUp}
          onLostPointerCapture={gripUp}
          onDoubleClick={fitAll}
          onKeyDown={gripKey}
        />
      )}

      {menu && (
        <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />
      )}
    </div>
  );
}

/**
 * One panel. Extracted because the flyout renders the SAME thing — a panel that
 * looked different once it overflowed would make a drafter re-learn it at every
 * window width.
 */
function Panel({
  group,
  category,
  run,
  unavailable,
  known,
  hidden,
  onContext,
  size,
  onBringGroupForward,
}: {
  group: CommandGroup;
  category: CommandCategory;
  run: (id: string) => void;
  unavailable: (id: string) => string | null;
  known: (id: string) => boolean;
  hidden: HiddenRibbon;
  onContext: (e: React.MouseEvent, id?: string) => void;
  size: number;
  onBringGroupForward?: () => void;
  /**
   * The ribbon's dock, which a collapsed panel's flyout needs: it decides which
   * way the flyout opens and which way hints open from it. Optional so a panel
   * rendered on its own (a test) needs no dock — it then opens as across the top.
   */
  dock?: RibbonDock;
}) {
  const live = visibleCommands(group, hidden, known);
  if (!live.length) return null;
  const caption =
    group.title === PINNED_GROUP_TITLE
      ? t("ribbon.group.pinned")
      : commandGroupTitle(category, group.title);
  return (
    <div className="ribbon-panel" onContextMenu={(e) => onContext(e)}>
      <div className="ribbon-panel-body">
        {live.map((id) => {
          const def = registry.get(id)!;
          const o = registry.aliasOverrides();
          const short = shorthandAlias(def, o) || canonicalAlias(def, o);
          // Why it cannot run, or null. When it cannot, the REASON replaces the
          // alias in the tooltip: a drafter looking at a greyed button wants to
          // know what to do, not what to type.
          const why = unavailable(id);
          return (
            <button
              key={id}
              type="button"
              className="ribbon-btn"
              // The tooltip carries what a drafter types, which is the same
              // thing the menu teaches and the reason both show an alias rather
              // than a keybinding (§11.5).
              title={why ?? `${commandTitle(def)} (${short.toUpperCase()})`}
              disabled={why !== null}
              onClick={() => run(id)}
              // On the BUTTON as well as the panel, because a disabled button
              // still takes a contextmenu event where it takes no click — the
              // one tool a drafter cannot use today is one they may well want
              // out of the way.
              onContextMenu={(e) => onContext(e, id)}
            >
              <CommandIcon id={id} size={size} />
              <span className="ribbon-btn-label">{commandTitle(def)}</span>
            </button>
          );
        })}
      </div>
      {/* The group name under the panel, as every ribbon puts it — it labels a
          region rather than heading a list, so it reads below rather than
          above. */}
      {/* ⚠⚠ DISPLAY only. `group.title` stays canonical because
          `hiddenRibbon` persists `groupKey(category, group.title)`; a caption
          translated in place would unhide every panel a drafter had hidden the
          moment they changed language. See `shellText.ts`. */}
      {onBringGroupForward ? (
        <div className="ribbon-panel-title ribbon-panel-title-row">
          <span>{caption}</span>
          <button
            type="button"
            className="ribbon-panel-promote"
            title={t("ribbon.bringGroupForward", { name: caption })}
            aria-label={t("ribbon.bringGroupForward", { name: caption })}
            onClick={(e) => {
              e.stopPropagation();
              onBringGroupForward();
            }}
          >
            ⇤
          </button>
        </div>
      ) : (
        <div className="ribbon-panel-title">{caption}</div>
      )}
    </div>
  );
}

type PanelProps = Parameters<typeof Panel>[0];

/**
 * Which of the two a group renders as. Extracted so the ribbon strip and the
 * overflow flyout cannot disagree — both map through this, so a panel the
 * drafter collapsed is collapsed in either container.
 */
export function AnyPanel({ collapsed, ...rest }: PanelProps & { collapsed: boolean }) {
  return collapsed ? <CollapsedPanel {...rest} /> : <Panel {...rest} />;
}

/**
 * A COLLAPSED panel (spec.md §11.3a): the group's caption as a button, with the
 * whole panel behind it in the same flyout the overflow uses.
 *
 * ⛔⛔ **COLLAPSED IS NOT HIDDEN, and this is what makes that visible.** The
 * group keeps its place in the strip, keeps its name, and its tools are one
 * click away — which is the whole of the difference from `hideGroup`, and the
 * only place a drafter can see it.
 *
 * ⚠ It renders `.ribbon-panel` like an expanded one ON PURPOSE: the overflow
 * measurement counts `:scope > .ribbon-panel` and refuses to measure unless it
 * finds one per group, so a collapsed panel that dropped the class would make
 * the ribbon show everything and never measure again. The nested panel inside
 * the flyout is not a direct child, so it is not counted — the same reason the
 * overflow flyout can reuse `Panel`.
 *
 * ⚠ **Collapsing EVERY group is allowed**, which the overflow's "at least one
 * panel always shows" rule does not reach: that rule exists because a ribbon
 * rendered as a single `»` is indistinguishable from a broken one, and a strip
 * of labelled collapsed groups is legible. Considered, not overlooked.
 */
export function CollapsedPanel(props: PanelProps) {
  const { group, category, onContext, hidden, known } = props;
  const [open, setOpen] = useState(false);
  const label =
    group.title === PINNED_GROUP_TITLE
      ? t("ribbon.group.pinned")
      : commandGroupTitle(category, group.title);

  // Click away or Escape, the same contract the overflow flyout keeps — a
  // popover that survives a stray click floats over the drawing.
  /**
   * ⚠⚠ **THE HANDLERS ARE NAMED DIFFERENTLY FROM THE OVERFLOW FLYOUT'S ON
   * PURPOSE.** `wiring.test.ts` proves every listener is removable by collecting
   * `"event→handler"` pairs into a SET — so two effects in one file using
   * `close`/`key` for two different popovers collapse to one pair, the add count
   * exceeds it, and **correctly-removed listeners are reported as un-removable.**
   * Distinct names make this file's wiring legible to that gate and to a reader.
   * ⛔ The wrong fix is widening the gate's expected count, which its own comment
   * already warns against: that would make it weaker rather than smarter.
   */
  useEffect(() => {
    if (!open) return;
    const closePanel = () => setOpen(false);
    const escapePanel = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", closePanel);
    window.addEventListener("keydown", escapePanel);
    return () => {
      window.removeEventListener("pointerdown", closePanel);
      window.removeEventListener("keydown", escapePanel);
    };
  }, [open]);

  // Same rule as `Panel`: a group emptied by hiding does not render a caption.
  if (!visibleCommands(group, hidden, known).length) return null;

  return (
    <div className="ribbon-panel ribbon-panel-collapsed" onContextMenu={(e) => onContext(e)}>
      <button
        type="button"
        className="ribbon-collapsed-btn"
        aria-expanded={open}
        aria-haspopup="true"
        title={label}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        <span className="ribbon-collapsed-label">{label}</span>
        <span aria-hidden="true">{collapsedPanelGlyph(props.dock)}</span>
      </button>
      {open && (
        <RibbonFlyout dock={props.dock} onClose={() => setOpen(false)}>
          <Panel {...props} />
        </RibbonFlyout>
      )}
    </div>
  );
}

/**
 * A ribbon flyout — the `»` overflow's and a collapsed panel's — placed where
 * the dock needs it.
 *
 * ⛔⛔ **DOWN A SIDE IT IS `position: fixed`, and before this it was INVISIBLE.**
 * A side dock is `overflow: hidden` (its strip is a fixed width and must not
 * spill over the drawing), and an absolutely-positioned flyout inside it is
 * clipped by that box however far out it is placed — so `left: calc(100% + 6px)`
 * put it exactly where it could not be seen. Measured headless on 2026-10-07:
 * the point at the flyout's centre hit the CANVAS, in every side-dock case,
 * before this branch's widening as well as after it. A fixed element escapes
 * an ancestor's clip, so the flyout is placed in viewport terms instead: beside
 * the strip on the drawing's side, level with what opened it, and pulled up so
 * its foot stays on screen.
 *
 * ⚠ Across the top or bottom the stylesheet places it — downward from a top
 * dock and UPWARD from a bottom one, which until 2026-10-07 also opened downward
 * and covered the command line.
 *
 * ⚠ It is its own surface for hints (`data-tip-side`): it hangs outside the
 * strip, so a hint placed off the strip's edge would land on the flyout.
 */
/**
 * A label's NATURAL width — unbroken, as it renders without `data-break` —
 * keyed by its text and font size, so marking a label does not change the
 * width the next pass decides from (it would unmark itself and flicker).
 */
const naturalLabelWidth = new WeakMap<HTMLElement, { text: string; size: string; w: number }>();
function naturalWidth(label: HTMLElement): number {
  const text = label.textContent ?? "";
  const size = getComputedStyle(label).fontSize;
  const cached = naturalLabelWidth.get(label);
  if (cached && cached.text === text && cached.size === size) return cached.w;
  const marked = label.hasAttribute("data-break");
  if (marked) label.removeAttribute("data-break");
  const w = label.getBoundingClientRect().width;
  if (marked) label.setAttribute("data-break", "");
  naturalLabelWidth.set(label, { text, size, w });
  return w;
}

/**
 * ⛔ fix/115: set `data-break` on each label in `container` (the strip's panel
 * row, or a flyout) that would run into a neighbouring label, its panel's
 * divider or the edge — `labelsThatCollide` decides, the stylesheet breaks it.
 * In every dock: down a side the "edge" is the column's, which cut German
 * labels to "mgrenzun" until this held them.
 *
 * ⚠ Written straight to the DOM rather than through state: it is a function of
 * the layout, and a re-render to apply it would re-run the measurement that
 * produced it. A container that measures nothing (jsdom, an unpainted pane)
 * marks nothing.
 */
function markCollidingLabels(container: HTMLElement | null, vertical: boolean): void {
  if (!container) return;
  const panels = [...container.querySelectorAll<HTMLElement>(":scope > .ribbon-panel")];
  const labels = (p: HTMLElement) =>
    [...p.querySelectorAll<HTMLElement>(":scope > .ribbon-panel-body > .ribbon-btn")]
      .map((b) => [b, b.querySelector<HTMLElement>(".ribbon-btn-label")] as const)
      .filter((x): x is readonly [HTMLElement, HTMLElement] => x[1] !== null);
  const c = container.getBoundingClientRect();
  if (!(c.width > 0)) return;
  const rows = new Map<number, { label: HTMLElement; span: LabelSpan }[]>();
  panels.forEach((p, i) => {
    const pr = p.getBoundingClientRect();
    // Across the top: from this panel's divider (or the strip's start) to
    // whatever follows it — the next panel's divider, the `»`, or the strip's
    // end. Down a side the panels are stacked, so a label's room is the
    // column's full width.
    const after = p.nextElementSibling as HTMLElement | null;
    const room: [number, number] = vertical
      ? [c.left, c.right]
      : [i === 0 ? c.left : pr.left, after ? after.getBoundingClientRect().left : c.right];
    for (const [b, label] of labels(p)) {
      const br = b.getBoundingClientRect();
      const w = naturalWidth(label);
      const mid = (br.left + br.right) / 2;
      const top = Math.round(br.top);
      const row = rows.get(top) ?? [];
      row.push({ label, span: { box: [br.left, br.right], ink: [mid - w / 2, mid + w / 2], room } });
      rows.set(top, row);
    }
  });
  for (const row of rows.values()) {
    row.sort((a, b) => a.span.box[0] - b.span.box[0]);
    const hit = labelsThatCollide(row.map((r) => r.span));
    row.forEach((r, i) => {
      if (hit[i]) r.label.setAttribute("data-break", "");
      else r.label.removeAttribute("data-break");
    });
  }
}

function RibbonFlyout({
  dock,
  fullWidth,
  onClose,
  children,
}: {
  dock: RibbonDock | undefined;
  fullWidth?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const side = dock !== undefined && isVertical(dock);
  const [place, setPlace] = useState<React.CSSProperties | null>(null);
  // fix/115: a flyout's labels are held like the strip's.
  useLayoutEffect(() => markCollidingLabels(ref.current, side));
  useLayoutEffect(() => {
    const updatePlace = () => {
      const el = ref.current;
      const anchor = el?.parentElement;
      const strip = el?.closest(".ribbon");
      if (!el || !anchor || !strip) return;
      const a = anchor.getBoundingClientRect();
      const s = strip.getBoundingClientRect();
      const f = el.getBoundingClientRect();
      if (side) {
        /**
         * ⚠ The scrollbar's width, because the engine draws it INSIDE the box
         * (fix/115). Zero where scrollbars overlay, and in jsdom.
         *
         * ⛔ Measured on a throwaway PROBE, not by forcing a scrollbar onto the
         * flyout and taking it off again: WebKitGTK laid the panels out for the
         * narrower box and did not lay them out again when the scrollbar went, so
         * a collapsed panel's flyout opened twice its height, mostly empty. The
         * scrollbar is styled globally (`::-webkit-scrollbar`), so a probe measures
         * the same one.
         */
        const scrollbar = (() => {
          if (f.height <= window.innerHeight - 2 * FLYOUT_PAD_PX) return 0;
          const probe = document.createElement("div");
          probe.style.cssText =
            "position:fixed;top:0;left:0;width:100px;height:50px;overflow-y:scroll;visibility:hidden";
          document.body.appendChild(probe);
          const sb = probe.offsetWidth - probe.clientWidth;
          probe.remove();
          return Math.max(0, sb);
        })();
        const p = sideFlyoutPlace(
          dock === "right" ? "right" : "left",
          a.top,
          s,
          f,
          { width: window.innerWidth, height: window.innerHeight },
          scrollbar,
        );
        setPlace({
          position: "fixed",
          top: p.top,
          left: p.left,
          right: "auto",
          bottom: "auto",
          maxHeight: p.maxHeight,
          overflowY: p.scrolls ? "auto" : undefined,
          // ⚠ Widened by the scrollbar so the panels keep the strip's columns.
          ...(p.extraWidth > 0 ? { width: f.width + p.extraWidth } : {}),
        });
        return;
      }

      if (!(window.innerWidth > 0) || !(s.width > 0)) {
        setPlace(fullWidth ? { position: "fixed", left: 0, right: 0 } : {});
        return;
      }

      const p = horizontalFlyoutPlace(
        dock === "bottom" ? "bottom" : "top",
        a,
        s,
        f,
        { width: window.innerWidth, height: window.innerHeight },
        Boolean(fullWidth),
      );
      setPlace({
        position: "fixed",
        left: p.left,
        right: fullWidth ? 0 : "auto",
        top: p.top ?? "auto",
        bottom: p.bottom ?? "auto",
        maxWidth: p.maxWidth,
        maxHeight: p.maxHeight,
        overflowY: "auto",
        ...(p.width !== null ? { width: p.width } : {}),
      });
    };

    updatePlace();
    const repositionFlyout = () => updatePlace();
    window.addEventListener("resize", repositionFlyout);
    return () => window.removeEventListener("resize", repositionFlyout);
  }, [side, dock, fullWidth]);
  return (
    <div
      ref={ref}
      className={fullWidth && !side ? "ribbon-flyout ribbon-flyout-full" : "ribbon-flyout"}
      data-tip-side={dock ? TIP_SIDE[dock] : undefined}
      // Measured hidden on the first frame, then placed: no flash before the fixed
      // coordinates are known.
      style={
        place ?? {
          position: "fixed",
          top: 0,
          left: 0,
          ...(fullWidth && !side ? { right: 0 } : {}),
          visibility: "hidden",
        }
      }
      onPointerDown={(e) => e.stopPropagation()}
      onClick={onClose}
    >
      {children}
    </div>
  );
}
