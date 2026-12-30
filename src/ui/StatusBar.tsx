import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ContextMenu, type ContextMenuItem } from "./common/ContextMenu";
import { useAppStore } from "../state/appStore";
import { useSettingsStore } from "../state/settingsStore";
import { activeWorkspaceMode, subscribeWorkspaceMode } from "../state/documents";
import { getCamSetup, subscribeCamSetup } from "../state/camSetupStore";
import { workspaceMode } from "../engine/workspaceModes";
import { POST_PROCESSORS } from "../engine/cam/postProcessors";
import { getLightingState, lightingPresetLabel, subscribeLightingState, type LightingRigState } from "../engine/render3d/lightingRig";
import { MODEL_SPACE } from "../engine/scene/layout";
import { formatLength } from "../engine/units/units";
import type { Drawing } from "../engine/scene/drawing";
import { isWorldUcs, planToPlane, toUcs, WORLD_UCS } from "../engine/scene/ucs";
import { isEdgeOn } from "../engine/geometry/plane";
import { openPaneCount } from "../engine/render3d/currentView";
import { paneStyle, styleRefusedFor2d, styleTarget } from "../engine/render3d/paneStyle";
import {
  VISUAL_STYLES,
  visualStyleLabel,
  type VisualStyle,
} from "../engine/render3d/visualStyle";
import { applyVisualStyle } from "../commands/view/visualStyleCommands";
import { DRAFTING_TOGGLES, flipToggle } from "../commands/settings/toggleCommands";
import { CHROME_SURFACES, flipChrome } from "../commands/settings/chromeCommands";
import { STATUS_WIDGET_MENU } from "./statusWidgetMenu";
import { Select } from "./common/Select";
import { applyAnnotationScale } from "../commands/annotate/annotativeCommands";
import { historyFor } from "../engine/commands/historyFor";
import { ModifyEntitiesCommand } from "../engine/commands/entityCommands";
import {
  formatScale,
  scaleLabel,
  scaleSystemOf,
  scaleOptions,
} from "../engine/scene/layout";
import { bridgeConnected, liveConnectionId } from "../bridge/socket";
import { drawingApproved } from "../bridge/geometry";
import { SNAP_CATALOG, SNAP_TIER_ORDER } from "../engine/snap/snapCatalog";
import { isoplaneName } from "../engine/snap/isometric";
import { commandItem } from "./panels/panelMenu";
import { registry } from "../commands/registry";
import { canonicalAlias } from "../commands/aliases";
import type { CommandSession } from "../commands/session";
import { bus } from "../ipc/bus";
import { GearIcon } from "./icons";
import { RAIL_KEEP_BUTTONS, fitToggles, toggleRoom } from "./statusOverflow";
import { RAIL_BUTTON_PX, RAIL_GAP_PX } from "./panels/RailSlot";
import { useUpdaterStore } from "../state/updaterStore";
import { indicatorLabel, prominence } from "../updater/core/policy";
import { updaterText } from "../updater/updaterText";
import { commandTitle } from "../commands/commandTitle";
import type { StringKey } from "../i18n/catalog";
import { t, tPlural } from "../i18n/t";

function WorkspaceContextChip({ drawing }: { drawing: Drawing }) {
  const modeId = useSyncExternalStore(
    subscribeWorkspaceMode,
    activeWorkspaceMode,
    activeWorkspaceMode,
  );
  const camPost = useSettingsStore((s) => s.drafting.camPost);
  const camTools = useSettingsStore((s) => s.drafting.camTools);
  const camSetup = useSyncExternalStore(
    subscribeCamSetup,
    () => getCamSetup(drawing),
    () => getCamSetup(drawing),
  );
  const [rig, setRig] = useState<LightingRigState>(() => getLightingState());
  useEffect(() => subscribeLightingState(setRig), []);

  if (modeId === "drafting") return null;

  let text = "";
  if (modeId === "cam") {
    const postName = POST_PROCESSORS[camPost].name;
    const tool = camTools.find((tl) => tl.id === camSetup.activeToolId) ?? camTools[0];
    text = tool ? `${postName} · ${tool.name}` : postName;
  } else if (modeId === "render") {
    const proj = t(
      rig.projection === "perspective" ? "status.workspace.persp" : "status.workspace.ortho",
    );
    text = `${lightingPresetLabel(rig.preset)} · ${proj}`;
  } else if (modeId === "sheets") {
    const layout =
      drawing.activeSpace !== MODEL_SPACE
        ? drawing.layouts().find((l) => l.id === drawing.activeSpace)
        : drawing.layouts()[0];
    text = layout ? `${layout.name} (${layout.paper.width}×${layout.paper.height})` : t("workspace.mode.sheets.short");
  } else {
    const def = workspaceMode(modeId);
    const count = [...drawing.all()].length;
    text = `${t(def.shortLabelKey as StringKey)} · ${tPlural("status.workspace.objects", count, {
      count: String(count),
    })}`;
  }

  return (
    <span
      data-sb-workspace-chip={modeId}
      style={{
        padding: "1px 7px",
        borderRadius: 3,
        border: "1px solid var(--border)",
        color: "var(--text-dim)",
        fontSize: 11,
        whiteSpace: "nowrap",
      }}
    >
      {text}
    </span>
  );
}

/**
 * The CAD status bar (spec.md §2, §11): coordinate readout on the left, drafting
 * toggles on the right. The toggles are the F-key set — SNAP/GRID/ORTHO/POLAR/
 * OSNAP — and their state here is the same state the constraint pipeline reads.
 */
/**
 * The readout speaks the drawing's units (spec.md §8.1), so an architectural
 * drawing reads `1'-2 1/2"` here and accepts the same string back at any prompt.
 * A hardcoded `toFixed(4)` would make the status bar and the command line two
 * different languages.
 */

/**
 * A settings-menu row with a reserved tick column, and optionally the command
 * that does the same thing.
 *
 * ⚠ **The `"✓ "` / `"  "` string pair this replaces never aligned**, and it had
 * been in the right-click rows since they shipped: HTML collapses runs of
 * whitespace, so the two spaces standing in for an absent tick rendered as one,
 * and every unchecked row sat a character to the left of every checked one. It
 * only became obvious with five more rows above them. A fixed-width span is the
 * fix, because the column has to hold its width whether or not it has a glyph.
 *
 * The ALIAS is dimmed rather than parenthesised — it is a second thing to read,
 * not a qualification of the first, and this menu is where a drafter finds out
 * the command exists at all.
 */
const checkRow = (on: boolean, text: string, alias?: string) => (
  <>
    <span style={{ display: "inline-block", width: "1.3em" }}>{on ? "✓" : ""}</span>
    {text}
    {alias && <span style={{ opacity: 0.55, marginLeft: "0.75em" }}>{alias}</span>}
  </>
);

/** fix/125: one of the bar's toggles — its chip, and its row behind the » when it does not fit. */
interface StatusEntry {
  readonly key: string;
  readonly node: ReactNode;
  readonly items: ContextMenuItem[];
}

function Toggle({
  label,
  on,
  hint,
  onClick,
  onContextMenu,
}: {
  label: string;
  on: boolean;
  hint: string;
  onClick: () => void;
  /**
   * ⚠ The WIDGET's own menu. Without `stopPropagation` in the handler this
   * would also reach the bar's background handler and be replaced by the chrome
   * menu — the same collision the Layers panel's rows hit.
   */
  onContextMenu?: (e: React.MouseEvent) => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      {...(onContextMenu ? { onContextMenu } : {})}
      // fix/125: the key the bar measures this chip by (`statusOverflow.ts`).
      data-sb-toggle={label}
      title={hint}
      style={{
        font: "inherit",
        padding: "2px 8px",
        borderRadius: 3,
        border: "1px solid",
        borderColor: on ? "var(--accent)" : "transparent",
        background: on ? "var(--accent)" : "transparent",
        color: on ? "var(--accent-fg)" : "var(--text-dim)",
        cursor: "pointer",
      }}
    >
      {label}
    </button>
  );
}

/**
 * `updates.md` §5's update indicator — *"a quiet indicator in the status bar:
 * Update available — 0.5.0. **No modal.**"*
 *
 * ⚠⚠ **It renders NOTHING unless there is something to say**, which is §5's
 * first row: "silent check. Nothing on screen if there is nothing." A check that
 * found no update, a check in flight and a FAILED check are all silent here —
 * `indicatorLabel` returns null for each, and the reason is written down beside
 * it: a failed background check is not the drafter's problem to solve, and Help
 * ▸ Check for Updates… is where somebody who asked gets told either way.
 *
 * ⚠ **Both the wording and the loudness come from `core/policy.ts`.** The seven-
 * day escalation is a rule a test moves time through; a `Date.now()` in here
 * would be a second copy of it that nothing could exercise. `now` is read once
 * per render and handed in.
 */
function UpdateIndicator() {
  const state = useUpdaterStore();
  // ⚠ Built per render rather than memoised. `StatusBar` is in `App`'s tree,
  // which re-renders on a language change, so `t()` resolving here is what keeps
  // the indicator in step — the same reason `plotModelText` is not memoised.
  const label = indicatorLabel(state, updaterText());
  if (label === null) return null;
  const loud = prominence(Date.now(), state) === "prominent";
  return (
    <button
      type="button"
      // The ACCESSIBLE NAME is the title, so it is the sentence rather than a
      // restatement of the label — the rule the GROUPS OFF chip already follows.
      title={t("status.update.available", { label })}
      onClick={() => bus.emit("updater:open", {})}
      style={{
        font: "inherit",
        // Quiet is the DEFAULT and it looks like the rest of the bar. Prominent
        // borrows the accent the other chips use for a mode worth noticing —
        // §5 escalates by making it noticeable, and is explicit that it stays
        // "still not modal".
        color: loud ? "var(--accent)" : "var(--text-dim)",
        background: "transparent",
        border: "1px solid",
        borderColor: loud ? "var(--accent)" : "transparent",
        borderRadius: 3,
        padding: "2px 7px",
        cursor: "pointer",
      }}
    >
      {label}
    </button>
  );
}

/**
 * §7.3's rule on the status bar: an AI client driving this drawing is visible.
 *
 * ⚠⚠ **NOTHING AT ALL WHEN THE BRIDGE IS OFF.** §16.3 makes the same argument
 * for the UCS icon — an indicator that is always present is one people stop
 * seeing, and the whole value here is being noticed on the day it appears.
 *
 * ⚠⚠ **TWO STATES, because CONNECTED and ALLOWED are different and the
 * difference is the entire safety property.** A client that is connected can
 * run commands and draw; a client that is allowed can read the drawing. A
 * single indicator collapsing them would tell a drafter their plan was being
 * read when it was not, or — far worse — the reverse.
 *
 * ⚠ Polled rather than subscribed. The socket's state is module-level and has
 * no listener, and a chip that updates within a second is worth more than an
 * event system invented for one caller. **If a second consumer ever needs it,
 * that is when the subscription earns itself.**
 */
function AiBridgeChip({ drawing }: { drawing: Drawing }): React.ReactElement | null {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  void tick;

  const url = liveConnectionId();
  if (!url || !bridgeConnected()) return null;
  const allowed = drawingApproved(url, drawing.id);
  return (
    <span
      // ⚠ The ACCESSIBLE NAME is the sentence, not the label — the rule the
      // update chip and the GROUPS OFF chip already follow.
      title={
        allowed
          ? t("status.aiBridge.tooltip.allowed", { url })
          : t("status.aiBridge.tooltip.connected", { url })
      }
      style={{ color: allowed ? "var(--accent)" : "var(--text-dim)", marginLeft: "0.75em" }}
    >
      {allowed ? t("status.aiBridge.reading") : t("status.aiBridge.connected")}
    </span>
  );
}

export function StatusBar({
  drawing,
  session,
  middle,
}: {
  /** fix/124: the activity bar's row, centred between the readouts and the toggles (Bottom). */
  middle?: ReactNode;
  drawing: Drawing;
  /**
   * ⚠ For the per-widget right-click menus, whose rows RUN commands
   * (`settings.osnaps`, `settings.polarang`) rather than flipping a flag. The
   * chrome menu never needed one — `flipChrome` is a direct setter — which is
   * why the status bar had no session until now.
   */
  session?: CommandSession;
}) {
  // The current layer is the one piece of drawing state the status bar shows, and
  // a drafter checks it constantly — drawing onto the wrong layer is the most
  // common self-inflicted CAD mistake.
  const [, bump] = useState(0);
  useEffect(() => drawing.subscribe(() => bump((n) => n + 1)), [drawing]);
  const layer = drawing.layer(drawing.activeLayer);

  const cursor = useAppStore((s) => s.cursor);
  /**
   * The 3D pane's reading, which WINS when there is one (spec.md §16.2, §16.6).
   *
   * ⚠⚠ **This pane had no readout at all until 2026-09-01** — `setCursor` is
   * called from `DrawingView` alone, so a drafter using §16.6's point input in
   * three dimensions, with typed coordinates, ortho, polar and object snap all
   * working, was given no numbers whatsoever.
   *
   * It wins rather than merging because the two are different quantities and
   * only one pane has the cursor: `cursor` is a PLAN point needing the drop onto
   * the construction plane below, and this one is already in that plane's frame
   * and carries a Z the 2D pane cannot state. Each pane nulls its own on leave
   * and on unmount, so the live one owns the line.
   */
  const cursor3d = useAppStore((s) => s.cursor3d);
  /** Not the world frame — the readout says so by colour as well as by number. */
  const local = !isWorldUcs(drawing.ucs.current);
  // The cursor is a PLAN point; the readout is in the UCS, so on a tilted plane
  // it has to be dropped onto the construction plane first (§16.1) — the same
  // two-step conversion the constraint pipeline makes. Edge-on there is nothing
  // to report, and a blank readout is the honest answer to a plane the cursor
  // cannot land on (§16.3).
  const onPlane = cursor
    ? planToPlane(drawing.ucs.current, drawing.currentElevation, cursor)
    : null;
  // ⚠ The 3D pick is ALREADY in the construction plane's frame, so it needs
  // `toUcs` and not the drop above — that step is what converts a plan point,
  // and applying it to a point that never was one would move it.
  const readout = cursor3d
    ? toUcs(drawing.ucs.current, cursor3d.point)
    : onPlane
      ? toUcs(drawing.ucs.current, onPlane)
      : null;
  /**
   * The Z the line reports.
   *
   * §16.2's rule, and the one `answerPoint` follows when it composes the very
   * coordinate this line is previewing: **an absent Z means the current
   * elevation.** A 3D pick that landed on the construction plane states none,
   * because there is nothing to state; an object snap ten units above it states
   * ten, and the readout says so rather than flattening it to where the drafter
   * happens to be drafting.
   */
  const readoutZ = cursor3d?.z ?? drawing.currentElevation;
  /**
   * THIS drawing's 2D camera — the bar is rendered for the active document.
   *
   * ⛔ Read by drawing id, never "the camera": a tab whose pane is in 3D
   * publishes no 2D camera on a switch, and a single shared one showed the tab
   * the drafter had just left (`appStore.ts`, `hiddenTabViews.test.tsx`).
   * Undefined until this drawing has been shown in 2D — a tab opened straight
   * into 3D — and the readout then says `—`, as the coordinates do with no
   * cursor, rather than borrowing another drawing's zoom.
   */
  const camera = useAppStore((s) => s.cameras[drawing.id]);
  const d = useSettingsStore((s) => s.drafting);
  const units = useSettingsStore((s) => s.units);
  const fmt = (n: number) => formatLength(n, units);

  /**
   * Whether a toggle COMMAND is currently on.
   *
   * ⚠ Read through `DRAFTING_TOGGLES`' own getter rather than by naming a
   * settings field here: Ortho and Polar are mutually exclusive (§2.4) and the
   * toggle table is where that lives. A second reader indexing `d` directly is
   * how the tick and the aid end up disagreeing.
   */
  const isOn = (id: string) => DRAFTING_TOGGLES.find((x) => x.id === id)?.get(d) ?? false;

  /**
   * Open a widget's own menu.
   *
   * ⚠⚠ `stopPropagation` is load-bearing: the bar's background answers a
   * right-click too, so without it every widget menu would be built and then
   * immediately replaced by the chrome menu as the same event bubbled on.
   */
  const openWidget = (label: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setWidgetMenu({ x: e.clientX, y: e.clientY, label });
  };

  /**
   * The settings menu. The status bar is the only always-visible chrome Draft
   * has until §11.4's panels land, so it is where a setting with no home goes —
   * and the right-click setting in particular CANNOT live only on the canvas
   * menu, since in the default Enter mode that menu never opens.
   */
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  /**
   * ⛔ fix/125: how many toggles fit (`null`: all), and the »'s menu. Measured from the
   * bar itself — the readouts' end, the free middle's minimum, the gear — by
   * `toggleRoom` / `fitToggles` (`statusOverflow.ts`). Each chip's width is cached
   * when it is on screen, so a hidden one is still known when the bar widens again.
   */
  const barRef = useRef<HTMLDivElement>(null);
  const chipWidths = useRef(new Map<string, number>());
  const [toggleFit, setToggleFit] = useState<number | null>(null);
  const [moreAt, setMoreAt] = useState<{ x: number; y: number } | null>(null);
  const uiScale = useSettingsStore((st) => st.theme.uiScale) || 1;
  /** §16.7's style picker, opened from the chip below. */
  const [styleMenu, setStyleMenu] = useState<{ x: number; y: number } | null>(null);
  /**
   * The menu for ONE widget on the strip — the ruling applied per widget
   * rather than once for the whole bar. `label` is the widget's own text, which
   * is what `STATUS_WIDGET_MENU` is keyed by.
   */
  const [widgetMenu, setWidgetMenu] = useState<{ x: number; y: number; label: string } | null>(
    null,
  );

  /**
   * §16.7's style, for the ACTIVE pane, and how many panes there are to have one.
   *
   * Subscribed to the two events that can change either: a style set anywhere
   * (`view3d:style`), and a pane opening, closing or becoming active
   * (`vports:active`). Read through the same `styleTarget()` the `VS` command
   * reads, so the chip and the command cannot disagree about which pane they mean.
   */
  const [styleTick, bumpStyle] = useState(0);
  useEffect(() => {
    const offStyle = bus.on("view3d:style", () => bumpStyle((n) => n + 1));
    const offActive = bus.on("vports:active", () => bumpStyle((n) => n + 1));
    return () => {
      offStyle();
      offActive();
    };
  }, []);
  void styleTick;
  const panes = openPaneCount();
  const style: VisualStyle = paneStyle(styleTarget(drawing.id)) ?? d.visualStyle;
  /** ⚠ The 2D pane has the border: the chip refuses as `VS` does (`styleRefusedFor2d`). */
  const styleRefused = styleRefusedFor2d(drawing.id);

  /**
   * §16.3's edge-on construction plane — the state that makes §2.3's grid, its
   * axes and the UCS icon all vanish at once.
   *
   * ⚠ **This chip exists because that state was INVISIBLE once it had been
   * saved.** `UCS` warns as the plane is set, and a warning is the right thing
   * at that moment — but the frame travels with the drawing (§16.3), so a
   * drawing REOPENED on an edge-on plane says nothing at all: no lattice, no
   * axes, a degenerate icon, and every point pick refused. That is the trap
   * §16.11's SOURCE EDIT chip and §7.7's GROUPS OFF chip are both here to avoid,
   * in the one place a drafter is already looking.
   */
  const edgeOn = isEdgeOn(drawing.ucs.current.normal);

  /**
   * Show Z only once the drawing is actually three-dimensional (spec.md §16.1):
   * a purely 2D drawing must not grow a permanent `0.0000` that means nothing.
   * The `bump` subscription above already re-runs this on every drawing change.
   *
   * A non-world UCS counts, which is §16.1's own first condition: once a frame
   * has an origin or a plane of its own, the two numbers beside the Z are no
   * longer world coordinates and the drafter has to be able to see the third.
   */
  const showZ =
    // ⚠ ALWAYS in the 3D pane, whatever the drawing looks like. The conditions
    // below ask "could this drawing have a third dimension worth reporting"; a
    // pane whose whole purpose is the third dimension has already answered yes,
    // and a 3D readout that dropped to two numbers on a flat drawing would hide
    // exactly the height a drafter opened that pane to work in.
    cursor3d !== null || local || drawing.currentElevation !== 0 || drawing.hasElevatedGeometry();

  /**
   * §11's chrome menu — the items the ⚙ builds, and now ALSO what a right-click
   * on the bar's background answers.
   *
   * ⚠⚠ **One builder, not two lists.** §11.1's rule is that a surface never
   * becomes a second implementation, and this is the exact shape that rule is
   * about: a gear menu and a right-click menu offering "the same" five toggles
   * would drift the first time one gained a row.
   */
  const chromeItems = (close: () => void): ContextMenuItem[] => [
    // §11.1's Settings, at the TOP and its own separator: it is the surface the
    // rest of this menu is a shortcut into, so burying it under five checkboxes
    // would be the wrong way round.
    {
      label: checkRow(false, "Settings…", "SETTINGS"),
      onClick: () => {
        bus.emit("settings:open", {});
        close();
      },
    },
    // §11's chrome, because this menu is the only way back once the menu bar
    // and the ribbon are both hidden — and the status bar is the one strip that
    // cannot hide itself. A drafter who turns both off otherwise has to already
    // know that RIBBON exists, which is the trap §11.3 refuses one level down:
    // "every right-click menu carries the way BACK, and that is not politeness".
    //
    // The alias rides in the LABEL rather than a tooltip: this menu is where a
    // drafter learns the command exists, and ContextMenu has no hint field.
    ...CHROME_SURFACES.map((surface, i) => ({
      // ⚠ `labelKey`, not `label`: the raw field is the canonical fallback and
      // this menu is the one place a drafter READS it. `alias` stays canonical —
      // it is the command they type.
      label: checkRow(Boolean(d[surface.key]), t(surface.labelKey), surface.alias),
      separatorBefore: i === 0,
      onClick: () => {
        // Through the shared entry point, not `setDrafting` — §11.1's rule that
        // a surface never becomes a second implementation.
        flipChrome(surface.key);
        close();
      },
    })),
  ];

  /**
   * A widget's own menu: its toggle as a TICKED row, then the settings that
   * shape it.
   *
   * ⚠ The toggle row is built by hand rather than with `commandItem` because it
   * carries the ✓ — the row shape the gear menu established. The rows below it
   * are ordinary `commandItem`s, so they run through the session exactly as a
   * panel menu's do.
   */
  const widgetItems = (label: string, close: () => void): ContextMenuItem[] => {
    const spec = STATUS_WIDGET_MENU[label];
    if (!spec || !session) return [];
    const overrides = useSettingsStore.getState().drafting.aliasOverrides;
    const def = registry.get(spec.toggle);
    if (!def) return [];
    const items: ContextMenuItem[] = [
      {
        label: checkRow(isOn(spec.toggle), commandTitle(def), canonicalAlias(def, overrides).toUpperCase()),
        onClick: () => {
          flipToggle(spec.toggle);
          close();
        },
      },
    ];
    /**
     * The per-type snaps, ticked and flippable without leaving the menu.
     *
     * ⚠⚠ **The master toggle above stays the master.** A type turned on here
     * still does nothing while OSNAP is off, which is §2.5's design and not a
     * bug to paper over — so the rows say so rather than silently doing
     * nothing, the same sentence `OSNAPS` prints for the same reason.
     *
     * ⚠ A NEW object rather than a mutation, matching `OSNAPS`: the store
     * compares by reference to decide what re-renders, and editing the existing
     * set in place flips the flag without the canvas noticing.
     */
    for (const id of spec.leadExtras ?? []) {
      items.push(commandItem(session, id, {}));
    }
    if (spec.snapTypes) {
      const snaps = useSettingsStore.getState().drafting.snaps;
      for (const [i, kind] of SNAP_TIER_ORDER.entries()) {
        items.push({
          /**
           * ⚠⚠ **No per-row "off" marker when the master is off, and the first
           * version had one.** It rendered `✓ Endpoint off` — a tick and the
           * word "off" on the same row, saying the opposite of each other,
           * twelve times over. The master toggle is the row DIRECTLY ABOVE and
           * it is unticked; a menu does not need to repeat that on every line,
           * and repeating it in the tick column's own language broke the column.
           *
           * ⚠ Found by opening the menu with OSNAP off and reading it, not by
           * any test — the states differ only in a string nothing asserts.
           */
          label: checkRow(snaps[kind], SNAP_CATALOG[kind].label, ""),
          ...(i === 0 ? { separatorBefore: true } : {}),
          onClick: () => {
            useSettingsStore
              .getState()
              .setDrafting({ snaps: { ...snaps, [kind]: !snaps[kind] } });
            close();
          },
        });
      }
    }
    for (const [i, id] of (spec.extras ?? []).entries()) {
      items.push(commandItem(session, id, i === 0 ? { separatorBefore: true } : {}));
    }
    return items;
  };


  /**
   * ⛔⛔ fix/125: the toggles as ENTRIES — each a chip, and the »'s On / Off row when it
   * does not fit (`statusOverflow.ts`). Same labels, hints, commands and right-click
   * widgets as before; only where they are drawn changed.
   */
  /*
        §16.5's grid, on its OWN switch. ⚠ Shown only when a 3D pane is open,
        which is the rule the visual-style button below already follows: a
        control for a pane nobody has opened is a control whose effect cannot be
        seen. `panes` is the count of open 3D panes (§16.18).
  */
  /*
        §2.3's ISOMETRIC mode. ⚠ It was the ONE drafting mode with no indicator,
        and it is the most visible of them: one F5 turns a square grid into a
        triangular lattice, it persists across restarts, and nothing said so.
        Driving found a drafter's app in exactly that state.
  */
  const chip = (label: string, on: boolean, hint: string, run: () => void): StatusEntry => ({
    key: label,
    node: <Toggle key={label} label={label} onContextMenu={openWidget(label)} on={on} hint={hint} onClick={run} />,
    items: [
      {
        label,
        onClick: () => {},
        choices: [false, true].map((want) => ({
          label: t(want ? "propBar.menu.on" : "propBar.menu.off"),
          checked: want === on,
          onClick: () => {
            if (want !== on) run();
          },
        })),
      },
    ],
  });
  const toggleEntries: StatusEntry[] = [
    chip("SNAP", d.gridSnap, t("status.snap.hint"), () => flipToggle("settings.snap")),
    chip("GRID", d.gridVisible, t("status.grid.hint"), () => flipToggle("settings.grid")),
    ...(panes > 0 ? [chip("GRID3D", d.grid3dVisible, t("status.grid3d.hint"), () => flipToggle("settings.grid3d"))] : []),
    chip("AXES", d.axesVisible, t("status.axes.hint"), () => flipToggle("settings.axes")),
    chip(
      "ISO",
      d.isometric,
      d.isometric ? t("status.iso.hint.plane", { plane: isoplaneName(d.isoplane) }) : t("status.iso.hint"),
      () => flipToggle("settings.isometric"),
    ),
    chip("ORTHO", d.ortho, t("status.ortho.hint"), () => flipToggle("settings.ortho")),
    chip("POLAR", d.polar, t("status.polar.hint"), () => flipToggle("settings.polar")),
    chip("OSNAP", d.osnap, t("status.osnap.hint"), () => flipToggle("settings.osnap")),
    chip("OTRACK", d.otrack, t("status.otrack.hint"), () => flipToggle("settings.otrack")),
    chip("DYNUCS", d.dynamicUcs, t("status.dynucs.hint"), () => flipToggle("settings.dynucs")),
    chip("DYN", d.dynamicInput, t("status.dyninput.hint"), () => flipToggle("settings.dyninput")),
    chip("LWT", d.showLineweights, t("status.lwt.hint"), () => flipToggle("settings.lineweightdisplay")),
    ...(panes > 0
      ? [
          {
            key: "VS",
            node: (
        <button
          key="VS"
          type="button"
          data-sb-toggle="VS"
          aria-label={t("status.vs.hint")}
          title={
            styleRefused
              ? t("visualStyle.refuse.drawingPane")
              : t(panes > 1 ? "visualStyle.status.titleMulti" : "visualStyle.status.title", {
                  style: visualStyleLabel(style),
                })
          }
          onClick={(e) => {
            // ⚠ The command's refusal, in the command's words, where VS says it.
            if (styleRefused) {
              bus.emit("cli:output", { text: t("visualStyle.refuse.drawingPane"), kind: "error" });
              return;
            }
            const r = e.currentTarget.getBoundingClientRect();
            setStyleMenu({ x: r.left, y: r.top });
          }}
          style={{
            font: "inherit",
            padding: "2px 8px",
            borderRadius: 3,
            border: "1px solid var(--border)",
            background: "transparent",
            color: "var(--text-dim)",
            cursor: "pointer",
          }}
        >
          {visualStyleLabel(style)}
        </button>
            ),
            // Behind the »: the style menu, opened where the » is.
            items: [
              {
                label: visualStyleLabel(style),
                onClick: () => {
                  if (styleRefused) {
                    bus.emit("cli:output", { text: t("visualStyle.refuse.drawingPane"), kind: "error" });
                    return;
                  }
                  if (moreAt) setStyleMenu(moreAt);
                },
              },
            ],
          },
        ]
      : []),
  ];
  const toggleKeys = toggleEntries.map((e) => e.key).join(",");
  const hasMiddle = middle !== undefined && middle !== null;
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const measure = () => {
      bar.querySelectorAll<HTMLElement>("[data-sb-toggle]").forEach((el) => {
        if (el.offsetWidth > 0) chipWidths.current.set(el.dataset.sbToggle ?? "", el.offsetWidth);
      });
      const br = bar.getBoundingClientRect();
      // ⚠ Unmeasured (no layout yet): every toggle, as before.
      if (br.width === 0) return setToggleFit(null);
      const cs = getComputedStyle(bar);
      const gap = parseFloat(cs.columnGap) || 0;
      const middleEl = bar.querySelector<HTMLElement>("[data-sb-middle], .rail-slot");
      const before = middleEl?.previousElementSibling as HTMLElement | null;
      const room = toggleRoom({
        barInnerRight: br.width - (parseFloat(cs.paddingRight) || 0),
        gearWidth: bar.querySelector<HTMLElement>(".sb-gear")?.offsetWidth ?? 0,
        readoutsEnd: before ? before.getBoundingClientRect().right - br.left : 0,
        middleMin: hasMiddle ? (RAIL_KEEP_BUTTONS + 1) * (RAIL_BUTTON_PX + RAIL_GAP_PX) * uiScale : 0,
        gap,
      });
      const widths = toggleKeys.split(",").map((k) => chipWidths.current.get(k) ?? 0);
      const n = fitToggles(widths, room, gap, (RAIL_BUTTON_PX + RAIL_GAP_PX) * uiScale);
      setToggleFit(n >= widths.length ? null : n);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(bar);
    return () => ro.disconnect();
  }, [toggleKeys, hasMiddle, uiScale]);
  const shownToggles = toggleFit === null ? toggleEntries : toggleEntries.slice(0, toggleFit);
  const hiddenToggles = toggleEntries.slice(shownToggles.length);

  return (
    <div
      ref={barRef}
      /**
       * ⚠ The BACKGROUND of the strip — the readouts, the gaps, the layer chip.
       * A widget with a menu of its own stops the event before it gets here; a
       * click on anything else is asking about the window's chrome, which is
       * what the ⚙ answers, so it gets the same items.
       */
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        height: 26,
        padding: "0 10px",
        borderTop: "1px solid var(--border)",
        background: "var(--bg-panel)",
        color: "var(--text-dim)",
        font: "12px/1 ui-monospace, SFMono-Regular, Menlo, monospace",
        userSelect: "none",
      }}
    >
      {/* READ IN THE CURRENT UCS (spec.md §16.3). The readout is what a drafter
          checks a coordinate against before typing one, so showing world
          numbers while typed input is read in the frame would make the two
          disagree — the exact confusion §16.3's "never have to test which frame"
          rule is about. Identity while the UCS is World. */}
      <span
        style={{ minWidth: 190, color: local ? "var(--accent)" : undefined }}
        title={
          local
            ? t("status.readout.ucs")
            : showZ
              ? t("status.readout.z")
              : "X, Y"
        }
      >
        {readout
          ? showZ
            ? `${fmt(readout.x)}, ${fmt(readout.y)}, ${fmt(readoutZ)}`
            : `${fmt(readout.x)}, ${fmt(readout.y)}`
          : "—"}
      </span>
      {/* fix/125: no extra opacity on the already-dim strip — it took the zoom and
          the "Scale" label to 3.1:1 in Light and 4.0:1 in Dark. */}
      <span data-testid="status-zoom">
        {camera ? <>{Math.round(camera.scale * 100) / 100}×</> : "—"}
      </span>
      {layer && (
        <span
          title={t("status.layer.current")}
          style={{ display: "flex", alignItems: "center", gap: 5, opacity: 0.9 }}
        >
          <span
            aria-hidden
            style={{
              width: 9,
              height: 9,
              background: layer.color,
              border: "1px solid var(--border)",
              display: "inline-block",
            }}
          />
          {layer.name}
        </span>
      )}

      {/*
        ⛔⛔ **§8.8's CANNOSCALE, here because it was asked for at the bottom.**
        It was on the PROPERTIES bar, which is the wrong surface for it under the
        standing ruling: *the status bar sets the global for the drawing and all new
        things drawn; properties can override per entity.* The per-entity
        override is `annotative` in the properties palette and stays there; THIS
        is the drawing's scale, so it belongs beside the current layer — the only
        other piece of drawing state this strip shows.

        ⚠ **MOVED, not duplicated.** Two controls for one fact is the thing
        §11.6a forbids in the same breath as it forbids a short list here and a
        fuller one elsewhere.

        ⚠⚠ **Through `applyAnnotationScale`, never `drawing.annotationScale = x`.**
        Setting the field is one line; what a control that only did that line
        would skip is ANNOAUTOSCALE — a real, undoable edit — and the drafter
        would find out from a viewport that had quietly stopped showing a label.
        *The reason travels with the code rather than staying behind in a file
        that no longer does the thing.*

        ⚠ **The CURRENT scale is always an option**, even when it is not a
        standard one: `CANNOSCALE` takes anything `parseScale` understands, and a
        select that silently showed the nearest listed value would misreport the
        drawing.

        ⚠⚠ **NO right-click menu, deliberately.** `statusWidgetMenu.ts` records
        that *"a widget with no `extras` is not an oversight"* — ORTHO and AXES
        are on or off and have nothing further to set. **This is the opposite
        case reaching the same answer**: a chip's menu exists to reach values a
        binary cannot express, and a dropdown already expresses all of them.
        ⛔ `ANNOAUTOSCALE` was the candidate and is a DIFFERENT fact — a separate
        behaviour, not a further setting for this value — and putting it here
        would rebuild the three-command directory that file records cutting back
        from OSNAP. There is no `SCALELISTEDIT` in this product to offer.

        ⚠ **Imperial notation where there is one** (`scaleLabel`), which diverges
        from what the plot report and the sheet tabs print for the same number —
        A deliberate decision, recorded in §8.8. The ratio is in the hint, so the two
        names are one hover apart.
      */}
      <span>{t("status.label.scale")}</span>
      <Select
        ariaLabel={t("status.aria.annoScale")}
        className="status-sel"
        title={t("status.tip.annoScale", { scale: formatScale(drawing.annotationScale) })}
        value={String(drawing.annotationScale)}
        options={scaleOptions(
          drawing.annotationScale,
          scaleSystemOf(useSettingsStore.getState().units.baseUnit),
        ).map((sc) => ({ value: String(sc), label: scaleLabel(sc) }))}
        onChange={(v) => {
          const scale = Number(v);
          if (!Number.isFinite(scale) || scale <= 0) return;
          for (const line of applyAnnotationScale(drawing, scale, (b, a, label) =>
            historyFor(drawing).execute(new ModifyEntitiesCommand(drawing, b, a, label)),
          )) {
            bus.emit("cli:output", { text: line, kind: "info" });
          }
          bus.emit("theme:changed", undefined);
        }}
      />
      {edgeOn && (
        /**
         * §16.3's edge-on plane, announced where it can be SEEN.
         *
         * A drafter who reopens a drawing saved on an edge-on plane loses §2.3's
         * lattice, both axis lines and every point pick at once, with nothing on
         * screen connecting the three. `UCS` warns as the plane is SET, which is
         * right at that moment and says nothing a week later — the frame travels
         * with the drawing (§16.3). Clicking returns the frame to World, which is
         * the one action that brings all three back: the same shape as §16.11's
         * SOURCE EDIT ✕ and §7.7's GROUPS OFF.
         */
        <button
          type="button"
          title={t("status.plane.edgeOn")}
          onClick={() => drawing.setUcs(WORLD_UCS)}
          style={{
            font: "inherit",
            color: "var(--danger)",
            background: "transparent",
            border: "1px solid var(--danger)",
            borderRadius: 3,
            padding: "2px 7px",
            cursor: "pointer",
          }}
        >
          PLANE EDGE-ON ✕
        </button>
      )}
      {!drawing.groupSelection && (
        /**
         * §7.7: group selection OFF is a mode, and a mode with no sign of being
         * in it is a trap — clicking one line of a group and getting one line is
         * indistinguishable from a group that has silently come apart. Announced
         * beside SOURCE EDIT because both answer "why is the drawing not
         * behaving as I remember".
         *
         * Clicking writes the same drawing state PICKSTYLE writes, through the
         * same method — the arrangement `flipToggle` already makes for the six
         * F-key toggles, and the reason that one exists: the action HAS an id
         * (`group.pickstyle`), and the button is a second door onto it rather
         * than a second implementation. Running the command instead would leave
         * a drafter who wanted one click parked on an ON/OFf prompt.
         */
        <button
          type="button"
          // Short, like its neighbours' — the ACCESSIBLE NAME of a button with
          // a title is that title, and a two-sentence one is read out in full
          // and then truncated by anything listing controls.
          title={t("status.pickstyle.off")}
          onClick={() => drawing.setGroupSelection(true)}
          style={{
            font: "inherit",
            color: "var(--accent)",
            background: "transparent",
            border: "1px solid var(--accent)",
            borderRadius: 3,
            padding: "2px 7px",
            cursor: "pointer",
          }}
        >
          GROUPS OFF
        </button>
      )}
      {drawing.activeViewport && (
        /**
         * §9's SPACE ACTIVATION is a MODE, and the third one announced here for
         * the reason the other two are: a click that edits the model instead of
         * the sheet looks exactly like a click that edits the sheet until
         * something moves. The heavy frame round the window says WHERE; this
         * says WHAT, and is the way out.
         *
         * Clicking calls the same `Drawing` method PSPACE calls, which is the
         * arrangement the F-key toggles and SOURCE EDIT ✕ already use: the
         * action has an id, and the button is a second door onto it rather than
         * a second implementation.
         */
        <button
          type="button"
          title={t("status.mspace")}
          onClick={() => drawing.deactivateViewport()}
          style={{
            font: "inherit",
            color: "var(--accent)",
            background: "transparent",
            border: "1px solid var(--accent)",
            borderRadius: 3,
            padding: "2px 7px",
            cursor: "pointer",
          }}
        >
          MODEL ✕
        </button>
      )}
      {drawing.sourceEdit && (
        /**
         * Source edit is a MODE, and a mode with no sign of being in it is a
         * trap: the drafter sees an extra outline on top of a solid and has no
         * way to know why it is there or how to make it stop. Announced in the
         * one place that already reports which state the drawing is in, and
         * clickable, because the way out should not be a command you have to
         * remember (§16.11).
         */
        <button
          type="button"
          title={t("status.editingSource")}
          onClick={() => {
            drawing.openSourceEdit(null);
            drawing.setSelection([]);
          }}
          style={{
            font: "inherit",
            color: "var(--accent)",
            background: "transparent",
            border: "1px solid var(--accent)",
            borderRadius: 3,
            padding: "2px 7px",
            cursor: "pointer",
          }}
        >
          SOURCE EDIT ✕
        </button>
      )}
      {/*
        §5's indicator, on the LEFT half beside the other chips that report a
        state rather than flip one. It is not a drafting toggle and must not sit
        among them: the F-key row is eight controls that all mean "click me to
        change a mode", and an update notice reading as a ninth would invite
        exactly the click §5 spends its whole table avoiding.
      */}
      <WorkspaceContextChip drawing={drawing} />
      <AiBridgeChip drawing={drawing} />
      <UpdateIndicator />
      {/* fix/124: the free middle — the activity bar's row when it sits at the Bottom. */}
      {middle ?? <span data-sb-middle style={{ flex: 1 }} />}
      {/*
        Through the COMMAND table, like the F-keys (spec.md §11.1). These used to
        call `setDrafting` directly, which made the status bar a third
        implementation of six actions that already had two — and left them with
        no command id at all.
      */}
      {/*
        ⚠⚠ **THE CHIP LABELS ARE CANONICAL IN EVERY LANGUAGE — ruled
        2026-08-21. This is a DECISION, not an oversight. Do not "migrate" them.**

        The question was put during the i18n work with both options costed. The
        argument that decided it is the one that settled command NAMES: a chip is
        the command a drafter types. `OSNAP` on the strip and `OSNAP` at the
        command line are the same word on purpose, and translating the chip would
        break that correspondence with nowhere on a one-line strip to show both.
        Other CAD programs keep them too.

        ⚠ It is deliberately NOT the same category as a command TITLE, which does
        translate (the ribbon says *Ligne*, not *LINE*). The distinction is that a
        ribbon button shows a NAME FOR the command while a chip shows the command.

        ⚠ An unrecorded ruling reads as a defect to the next reader and gets
        undone — which is why this is written here rather than only in a handoff.
      */}
      {shownToggles.map((e) => e.node)}
      {hiddenToggles.length > 0 && (
        <button
          type="button"
          data-sb-more
          aria-label={t("status.more")}
          title={t("status.more")}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMoreAt({ x: r.left, y: r.top });
          }}
          style={{
            font: "inherit",
            padding: "2px 8px",
            border: "1px solid transparent",
            background: "transparent",
            color: "var(--text-dim)",
            cursor: "pointer",
          }}
        >
          {"\u00bb"}
        </button>
      )}
      <button
        type="button"
        data-testid="status-bar-shortcuts-btn"
        aria-label={t("shortcuts.triggerTitle")}
        title={t("shortcuts.triggerTitle")}
        onClick={() => bus.emit("ui:shortcuts", { open: true })}
        style={{
          font: "inherit",
          fontWeight: 600,
          fontSize: 11,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          lineHeight: 1,
          padding: "2px 6px",
          border: "1px solid transparent",
          background: "transparent",
          color: "var(--text-dim)",
          cursor: "pointer",
        }}
      >
        ?
      </button>
      <button
        type="button"
        aria-label={t("shell.aria.settings")}
        title={t("shell.aria.settings")}
        // Anchored to the BUTTON's rect, not the cursor: activating it from the
        // keyboard reports a click at 0,0, which would throw the menu into the
        // opposite corner of the window. ContextMenu flips it back inside the
        // viewport from here, so it lands above the gear.
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu({ x: r.left, y: r.top });
        }}
        className="sb-gear"
        style={{
          font: "inherit",
          // ⚠ Reported 2026-09-10: the gear icon in the lower right was
          // hard to read. It inherited the bar's 12px and measured 7x7 px of
          // ink against 20x9 for the LWT chip beside it. Contrast was not the
          // problem — 6.04:1, above WCAG's 4.5:1 — so this is size only.
          // ⛔⛔ Reported AGAIN 2026-10-31 (fix/110): the 17px `⚙` that answered
          //   it MEASURED 9x8 px of ink in WebKitGTK — the monospace face draws
          //   U+2699 at about half its em, so the font size was never the size.
          //   A drawn gear (`GearIcon`) is 16x16 px of ink at 16px, whatever
          //   font the machine has. 16px + 3px padding + 1px border each side =
          //   24px tall (the ⚙'s box was 23), inside the bar's 26px, so the bar
          //   does not grow and the hit area does not shrink.
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          lineHeight: 1,
          padding: "3px 6px",
          border: "1px solid transparent",
          background: "transparent",
          color: "var(--text-dim)",
          cursor: "pointer",
        }}
      >
        <GearIcon size={16} />
      </button>
      {styleMenu && (
        <ContextMenu
          x={styleMenu.x}
          y={styleMenu.y}
          onClose={() => setStyleMenu(null)}
          items={VISUAL_STYLES.map((v) => ({
            // The tick says which is current, in the row shape the gear menu
            // uses — and `VS` rides in the label because this menu is where a
            // drafter finds out the command exists.
            label: checkRow(v === style, visualStyleLabel(v), v === style ? "VS" : undefined),
            onClick: () => {
              // Through the command's own setter, which targets the ACTIVE pane
              // and emits the event the panes rebuild on.
              applyVisualStyle(v, styleTarget(drawing.id));
              setStyleMenu(null);
            },
          }))}
        />
      )}
      {moreAt && (
        <ContextMenu
          x={moreAt.x}
          y={moreAt.y}
          onClose={() => setMoreAt(null)}
          items={hiddenToggles.flatMap((e) => e.items)}
        />
      )}
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={chromeItems(() => setMenu(null))}
        />
      )}
      {widgetMenu && (
        <ContextMenu
          x={widgetMenu.x}
          y={widgetMenu.y}
          onClose={() => setWidgetMenu(null)}
          items={widgetItems(widgetMenu.label, () => setWidgetMenu(null))}
        />
      )}
    </div>
  );
}

/**
 * ⚠ MOVED to `engine/scene/layout.ts` (2026-10-06) when the Sheet panel became
 * its second consumer — a panel importing the status bar for one function would
 * pull the whole bar in. Re-exported so this file's callers and tests stand.
 */
export { scaleOptions } from "../engine/scene/layout";
