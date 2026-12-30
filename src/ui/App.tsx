import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { CONSTRAINT, gripIsHot } from "../commands/draw3d/solidGripCommand";
import { toggleGripFrame } from "../commands/draw3d/gripGizmo";
import { windowOwnsEscape } from "./escapeRouting";
import { DockviewReact, type DockviewApi, type DockviewReadyEvent, type IDockviewPanelProps } from "dockview-react";
import { DrawingView } from "./DrawingView";
import { BlockEditBanner } from "./BlockEditBanner";
import { SettingsNotices } from "./SettingsNotices";
import { WebUpdateNotice } from "./WebUpdateNotice";
import { LayersPanel } from "./panels/LayersPanel";
import { PropertiesPanel } from "./panels/PropertiesPanel";
const HistoryPanel = lazy(() =>
  import("./panels/HistoryPanel").then((m) => ({ default: m.HistoryPanel })),
);
import { StatusBar } from "./StatusBar";
import type { HelpDialogKind } from "../licensing/ui/HelpDialogs";
import { UpdatePanel } from "../updater/ui/UpdatePanel";
import { useUpdaterStore } from "../state/updaterStore";
import { reopenAfterUpdate } from "../updater/reopenOnLaunch";
import { saveBlockEditOnClose } from "../commands/block/blockEditCommands";
import { blockEditFor } from "../commands/block/blockEditSession";
import { getBimCanvasHooks } from "../state/bimCanvasHooks";
import { guardUnsavedClose, allowDiscard, unsavedBecause } from "../commands/file/closeGuard";
import { whyNotQuit, allowQuit } from "../commands/file/quitGuard";
import {
  performCloseChoice,
  tabAuthoriser,
  windowAuthoriser,
} from "../commands/file/closeDecision";
import { UnsavedCloseDialog } from "./UnsavedCloseDialog";
import { handleBeforeUnload } from "../commands/file/unloadGuard";
import { saveCommand } from "../commands/file/fileCommands";
import { hasTauri, allowNextClose, takeLaunchFiles } from "../ipc/commands";
import { listen } from "@tauri-apps/api/event";
import { useLanguage } from "../i18n/useLanguage";
import { languageMeta } from "../i18n/localeMeta";
import { applySavedCustomOverlays } from "../i18n/customOverlay";
import { isImeComposing } from "./ime";
import { draftHost } from "../licensing/draftHost";
import { NewFileDialog } from "./NewFileDialog";
import { NewBimDialog } from "./NewBimDialog";
import { NewSystemDialog } from "./NewSystemDialog";
import { FirstBootDialog } from "./FirstBootDialog";
const DesignCenterDialog = lazy(() =>
  import("./DesignCenterDialog").then((m) => ({ default: m.DesignCenterDialog })),
);
import { usePlotPreview } from "./plotPreviewState";
import { useModelPlot } from "./modelPlotState";
import { SpaceTabs } from "./SpaceTabs";
import { TooltipLayer } from "./common/TooltipLayer";
import { CommandLine } from "./CommandLine";
import {
  appendLog,
  historyToPersist,
  logLines,
  seedInputs,
  resetLog,
  subscribeLog,
} from "../state/commandLog";
import { applyTheme, resolveTheme } from "../theme/themes";
import { applyViewportColors } from "../theme/viewportColors";
import { useSettingsStore } from "../state/settingsStore";
import { isActivityPanelId, panelTitleById } from "./shellText";

const SettingsPanel = lazy(() => import("./SettingsPanel").then((m) => ({ default: m.SettingsPanel })));
const SunVisualDialog = lazy(() => import("./SunVisualDialog").then((m) => ({ default: m.SunVisualDialog })));
const ShortcutsCheatSheetModal = lazy(() => import("./ShortcutsCheatSheetModal").then((m) => ({ default: m.ShortcutsCheatSheetModal })));
const DimStyleDialog = lazy(() => import("./DimStyleDialog").then((m) => ({ default: m.DimStyleDialog })));
const TextStyleDialog = lazy(() => import("./TextStyleDialog").then((m) => ({ default: m.TextStyleDialog })));
const HatchDialog = lazy(() => import("./HatchDialog").then((m) => ({ default: m.HatchDialog })));
const ArrayDialog = lazy(() => import("./ArrayDialog").then((m) => ({ default: m.ArrayDialog })));
const HelpDialog = lazy(() => import("../licensing/ui/HelpDialogs").then((m) => ({ default: m.HelpDialog })));
const PlotPreview = lazy(() => import("./PlotPreview").then((m) => ({ default: m.PlotPreview })));
const ModelPlotDialog = lazy(() => import("./ModelPlotDialog").then((m) => ({ default: m.ModelPlotDialog })));
const PublishWindow = lazy(() => import("./PublishWindow").then((m) => ({ default: m.PublishWindow })));
import { measurementFormatter } from "../engine/units/units";
import { createDrawing } from "../engine/scene/drawing";
import { t } from "../i18n/t";
import { failureText } from "../failureText";
import {
  activeDocument,
  activeDocumentId,
  activeWorkspaceMode,
  closeDocument,
  cycleDocument,
  documentKindOf,
  documentLabel,
  documents,
  modeOf,
  setActiveDocument,
  serveDocuments,
  shellDocument,
  serveBeforeClose,
  subscribeDocuments,
  subscribeWorkspaceMode,
  unitsOf,
  type DraftDocument,
} from "../state/documents";

const LazyBimWorkspaceSidebar = lazy(() => import("../bim/ui/BimWorkspaceSidebar"));
const LazyBimViewportChrome = lazy(() => import("../bim/ui/BimViewportChrome"));
const LazyCoordinationPanel = lazy(() =>
  import("./panels/CoordinationPanel").then((m) => ({ default: m.CoordinationPanel })),
);
const LazyMillworkPanel = lazy(() =>
  import("./panels/MillworkPanel").then((m) => ({ default: m.MillworkPanel })),
);
const LazySitePanel = lazy(() =>
  import("./panels/SitePanel").then((m) => ({ default: m.SitePanel })),
);
const LazyMepPanel = lazy(() =>
  import("./panels/MepPanel").then((m) => ({ default: m.MepPanel })),
);
const LazySpecsPanel = lazy(() =>
  import("./panels/SpecsPanel").then((m) => ({ default: m.SpecsPanel })),
);
const LazyCamPanel = lazy(() =>
  import("./panels/CamPanel").then((m) => ({ default: m.CamPanel })),
);
const LazyRenderPanel = lazy(() =>
  import("./panels/RenderPanel").then((m) => ({ default: m.RenderPanel })),
);
import { showCurrentBarForMode, workspaceMode, type WorkspaceModeId } from "../engine/workspaceModes";
import { syncModePanels } from "./shell/modePanels";
import { SPLIT_3D_PANEL_ID, syncModeViewport } from "./shell/modeViewport";
import { WorkspaceModeBar, workspaceModeBarHost } from "./WorkspaceModeBar";
import { useNativeMenuBar } from "./nativeMenu";
import { CommandSession } from "../commands/session";
import { registry } from "../commands/registry";
import { carriesFiles, droppedFrom, handDropped } from "./fileDrop";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { pathExtension, REFERENCE_EXTENSIONS } from "../commands/file/openFormats";
import { UNDERLAY_EXTENSIONS } from "../io/imageUnderlay";
import { preselectUnderlayAttach } from "../commands/xref/underlayCommands";
import { clearPreselectedXrefAction, preselectXrefAction } from "../commands/xref/xrefCommands";
import { queueLaunched } from "../commands/file/launchFiles";
import { queueDeepLink, resolveDeepLinkSettingsPatch } from "../net/deepLinkRouter";
import { submitLine } from "../commands/submitLine";
import { abortReplay, start } from "../commands/macroReplay";
import { startProposal } from "../assistant/proposalSession";
import { bus } from "../ipc/bus";
import { isUsableLayout, resolveChrome, type ChromeState } from "../engine/workspace";
import { MenuBar } from "./MenuBar";
import { PropertiesBar } from "./PropertiesBar";
import { Ribbon } from "./Ribbon";
import { EdgeBars, FloatingToolbars, ToolbarEdge } from "./Toolbars";
import { ActivityBar } from "./panels/ActivityBar";
import { ACTIVITY_PANELS, isPanelEnabled, panelMinWidth } from "../commands/panels";
import { MODEL_SPACE } from "../engine/scene/layout";
import { togglePaperSpaceViewport3d } from "../commands/layout/paperSpace3d";
import { SheetPanelAuto } from "./panels/sheetPanelAuto";
import {
  recordDrag,
  sideColumns,
  widthsFromLayout,
  type GroupBox,
} from "./shell/sideWidths";
import {
  EXTRA_PANES,
  buildDefaultLayout,
  flipColumn,
  flipRow,
  sidePlacement,
  tabTitle,
  withCurrentPanelConstraints,
} from "./shell/defaultLayout";
export { withCurrentPanelConstraints } from "./shell/defaultLayout";
import { keepActiveTabsVisible } from "./shell/activeTabVisible";
import { reconcileDocumentPanels, START_PANEL, withDocumentArea } from "./shell/documentArea";
const BlockLibrariesPanel = lazy(() =>
  import("./panels/BlockLibrariesPanel").then((m) => ({ default: m.BlockLibrariesPanel })),
);
const ViewsPanel = lazy(() =>
  import("./panels/ViewsPanel").then((m) => ({ default: m.ViewsPanel })),
);
const BlocksPanel = lazy(() =>
  import("./panels/BlocksPanel").then((m) => ({ default: m.BlocksPanel })),
);
const XrefsPanel = lazy(() =>
  import("./panels/XrefsPanel").then((m) => ({ default: m.XrefsPanel })),
);
const UnderlaysPanel = lazy(() =>
  import("./panels/UnderlaysPanel").then((m) => ({ default: m.UnderlaysPanel })),
);
const MaterialsPanel = lazy(() =>
  import("./panels/MaterialsPanel").then((m) => ({ default: m.MaterialsPanel })),
);
const ParametersPanel = lazy(() =>
  import("./panels/ParametersPanel").then((m) => ({ default: m.ParametersPanel })),
);
const SheetPanel = lazy(() =>
  import("./panels/SheetPanel").then((m) => ({ default: m.SheetPanel })),
);
const BlockLibraryPanel = lazy(() =>
  import("./panels/BlockLibraryPanel").then((m) => ({ default: m.BlockLibraryPanel })),
);
const FilterPanel = lazy(() =>
  import("./panels/FilterPanel").then((m) => ({ default: m.FilterPanel })),
);
const AssistantPanel = lazy(() =>
  import("./panels/AssistantPanel").then((m) => ({ default: m.AssistantPanel })),
);
const CollabPanel = lazy(() =>
  import("./panels/CollabPanel").then((m) => ({ default: m.CollabPanel })),
);
import { flipToggle } from "../commands/settings/toggleCommands";
import { chordOf, lookupBinding } from "../commands/keybindings";
import { activeBindings } from "../commands/settings/keybindCommand";
import { setLayoutSource } from "../state/layoutAccess";
import { presetLabel, type PresetView } from "../engine/render3d/views";
import { ucsForPane, vportLayout, type Quadrant } from "../engine/render3d/viewports";
import { editingElsewhere } from "./editingElsewhere";
import { useActiveDocument, useDocument } from "./useActiveDocument";
import { noteBridgeEcho } from "../bridge/live";
import { useMcpBridge } from "../bridge/useMcpBridge";
import { usePluginHost } from "../plugins/usePluginHost";
import { setUnsaved } from "../ipc/commands";
import { ContextMenu } from "./common/ContextMenu";
import { dockHostContextMenu, framePanelComponents, tabMenuItems } from "./shell/panelMenus";
import { RailSlot } from "./panels/RailSlot";
import { railHost } from "./panels/railPlacement";
import { presetFor, themeChoice, useSystemPrefersDark } from "../theme/themeChoice";
import { Corner3D } from "./Corner3D";
const GraphPane = lazy(() =>
  import("./GraphPane").then((m) => ({ default: m.GraphPane })),
);
const SheetWorkspaceViewport = lazy(() =>
  import("./viewports/SheetWorkspaceViewport").then((m) => ({ default: m.SheetWorkspaceViewport })),
);
const SpecWorkspaceViewport = lazy(() =>
  import("./viewports/SpecWorkspaceViewport").then((m) => ({ default: m.SpecWorkspaceViewport })),
);
const SchedulesWorkspaceViewport = lazy(() =>
  import("./viewports/SchedulesWorkspaceViewport").then((m) => ({
    default: m.SchedulesWorkspaceViewport,
  })),
);
const CamWorkspaceViewport = lazy(() =>
  import("./viewports/CamWorkspaceViewport").then((m) => ({ default: m.CamWorkspaceViewport })),
);
const RenderWorkspaceViewport = lazy(() =>
  import("./viewports/RenderWorkspaceViewport").then((m) => ({
    default: m.RenderWorkspaceViewport,
  })),
);
const CoordinationWorkspaceViewport = lazy(() =>
  import("./viewports/CoordinationWorkspaceViewport").then((m) => ({
    default: m.CoordinationWorkspaceViewport,
  })),
);
const SiteWorkspaceViewport = lazy(() =>
  import("./viewports/SiteWorkspaceViewport").then((m) => ({
    default: m.SiteWorkspaceViewport,
  })),
);
const MillworkWorkspaceViewport = lazy(() =>
  import("./viewports/MillworkWorkspaceViewport").then((m) => ({
    default: m.MillworkWorkspaceViewport,
  })),
);
const MepWorkspaceViewport = lazy(() =>
  import("./viewports/MepWorkspaceViewport").then((m) => ({
    default: m.MepWorkspaceViewport,
  })),
);
import { StartScreen } from "./StartScreen";
import { RecoveryOffer } from "./RecoveryOffer";
import { startAutosave } from "../recovery/autosaveRuntime";
import { recoveryPlatform } from "../recovery/platform";
import { ensureShippedTemplates } from "../commands/file/ensureShippedTemplates";

/**
 * The 3D pane, loaded on FIRST USE (plan.md A3/A4).
 *
 * three.js is ~1.2 MB of the bundle and only `View3D` imports it, so a static
 * import makes every 2D drafter — which is every drafter today — download a 3D
 * engine to open a line drawing. A lazy import puts the whole of it in a chunk
 * that is fetched when the `3D` command first opens the pane, which is also
 * exactly when §16.5 says the WebGL context should be paid for.
 */
const View3D = lazy(() => import("./View3D").then((m) => ({ default: m.View3D })));

/**
 * The application shell: a dockview workspace with the drawing view at its
 * centre, the command line beneath it, and the status bar at the foot.
 */

/**
 * The chrome around a drawing — ribbon, docks, canvas, command line, status bar.
 *
 * ⚠⚠ **Mounted ONLY while a document is open**, which is what lets the store
 * publish an empty window (decided 2026-09-02). Every `useActiveDocument()` in the
 * app is inside this component or a panel it mounts, and all of them are
 * non-null by contract; that contract holds because nothing here exists when
 * nothing is open. The alternative — a `?.` on every use of the drawing — would
 * put the empty case in three hundred places to describe a state one component
 * can simply not be in.
 */
function Workspace({
  prompt,
  promptSeq,
  busy,
}: {
  prompt: string;
  promptSeq: number;
  busy: boolean;
}) {
  const theme = useSettingsStore((s) => s.theme);
  const drafting = useSettingsStore((s) => s.drafting);
  /** fix/124: where the activity bar is drawn — `null` while it is turned off (`railHost`). */
  const railAt = railHost(drafting.showActivityBar, drafting.activityBarPosition, drafting.showMenuBar);
  const nativeBar = useNativeMenuBar();
  const modeBarHost = workspaceModeBarHost({
    showMenuBar: drafting.showMenuBar,
    nativeMenuBar: nativeBar,
    railAtTop: railAt === "menubar" || railAt === "strip",
    showRibbon: drafting.showRibbon,
    ribbonDock: drafting.ribbonDock,
  });
  const setDrafting = useSettingsStore((s) => s.setDrafting);
  const toggleOrtho = useSettingsStore((s) => s.toggleOrtho);
  const togglePolar = useSettingsStore((s) => s.togglePolar);

  /**
   * ⚠ **The log is the STORE's now, and this only reads it** (spec.md §10.4).
   *
   * It lived here, in React state, which is why nothing could copy it to the
   * clipboard, persist it, or cut a macro from it — three §10.4 clauses with one
   * cause. `commandLog.ts` says the rest.
   */
  const log = useSyncExternalStore(subscribeLog, logLines);
  const inputRef = useRef<HTMLInputElement | null>(null);

  /**
   * §7.4a's block editor writes its definition back when the TAB closes, not
   * only when BCLOSE runs — otherwise the ✕ discards what the command saves.
   *
   * ⚠⚠ **The message goes to a tab that will SURVIVE the close.** The obvious
   * target — the closing document's own session — is a command line that is
   * about to unmount, so "Saved doorsymbol" would be written and never seen. The
   * host drawing is the natural reader anyway: it is the drawing whose
   * references just changed.
   *
   * ⚠ `[]`, and safe: everything it needs is read at CALL time from the store
   * rather than captured, so the hook cannot go stale as tabs come and go.
   */
  /**
   * ⚠⚠ **The window-close guard is in RUST — see `src-tauri/src/closeguard.rs`.**
   * It used to be here, registering `onCloseRequested`, and on 2026-08-20 that
   * was found to be **dead**: the listener attaches (the registration reports
   * success) and the callback is NEVER called, in `tauri dev` and in the
   * AppImage alike. An unconditional `preventDefault()` inside it still let the
   * window die, taking unsaved work with it.
   *
   * ⚠ **Removed rather than left in place.** A registration that provably never
   * fires is worse than no registration: it reads as the guard, so the next
   * person to look finds one and stops looking. What replaced it pushes a single
   * boolean to Rust (`setUnsaved`, from the retitle watcher below) and lets Rust
   * decide, because that is where the event is known to arrive.
   *
   * ⚠ What remains here is the SENTENCE, not the decision. Rust refuses the
   * close and emits `draft://close-refused`; this says why. If the event never
   * arrives the window still refuses correctly and `QUIT` still works — the
   * message is the only thing at stake, which is the whole point of keeping it
   * off the safety path.
   */
  /**
   * The refused close the drafter is being asked about. `null` = nothing asked.
   *
   * ⛔⛔ **IT CARRIES WHICH DOOR, because there are two and they have different
   * guards.** The TAB's ✕ was hit after the window's was fixed — *closing
   * a drawing with its ✕ should ask whether to save it* — because the dialog was wired
   * to the window event alone. A window close asks about every unsaved
   * document; a tab ✕ asks about one, and authorises a different guard.
   */
  const [closeAsk, setCloseAsk] = useState<
    | { readonly kind: "window"; readonly names: string[]; readonly notes: string[] }
    | { readonly kind: "tab"; readonly id: string; readonly names: string[]; readonly notes: string[] }
    | null
  >(null);

  useEffect(() => {
    if (!hasTauri()) return;
    let stop: (() => void) | undefined;
    let dropped = false;
    void listen("draft://close-refused", () => {
          /**
           * ⚠⚠ **IT ASKS NOW, rather than only explaining.** The ✕ was
           * clicked five times for five red lines and no way to act; the refusal
           * named `QUIT`, a command the drafter would then have to type. The echo
           * STAYS — the command line is where a drafter looks for what just
           * happened — but the dialog is what lets them answer.
           */
          const unsaved = documents()
            .map((d) => d.drawing)
            .filter((d) => d.modified);
          const why = whyNotQuit(documents().map((d) => d.drawing));
          if (why) activeDocument()?.session.echo(why, "error");
          if (unsaved.length)
            setCloseAsk({
              kind: "window",
              names: unsaved.map((d) => documentLabel(d)),
              notes: unsaved.flatMap((d) => unsavedBecause(d, documentLabel(d)) ?? []),
            });
        })
      .then((off) => {
        if (dropped) off();
        else stop = off;
      })
      .catch(() => {
        // ⚠ Deliberately silent. A drafter cannot act on "the explanation
        // channel failed", and the refusal itself is unaffected.
      });
    return () => {
      dropped = true;
      stop?.();
    };
  }, []);

  /**
   * ⚠⚠ **Two answers to one question, and they are OPPOSITE on purpose.**
   * Closing a block-edit tab SAVES the definition; closing an ordinary drawing
   * with unsaved work REFUSES. Found by use: the ✕ used to destroy a dirty,
   * never-saved drawing without asking, which made the block editor the safer
   * of the two surfaces — see `closeGuard.ts`.
   *
   * ⚠ **The echo target differs with the outcome, which is why this is not one
   * call.** A saved block edit's tab is unmounting, so its message has to go to
   * a survivor; a REFUSED close leaves the tab open, so that message belongs to
   * the document itself — sending it to a survivor would put the explanation in
   * a different tab from the drawing that would not close.
   */
  useEffect(
    () =>
      serveBeforeClose((id) => {
        if (blockEditFor(id)) {
          return saveBlockEditOnClose(id, (text, kind) => {
            const survivor = documents().find((d) => d.drawing.id !== id);
            survivor?.session.echo(text, kind);
          });
        }
        if (getBimCanvasHooks()?.onBeforeCloseTab?.(id)) {
          return true;
        }
        const doc = documents().find((d) => d.drawing.id === id);
        if (!doc) return true;
        return guardUnsavedClose(doc.drawing, (text) => doc.session.echo(text, "error"));
      }),
    [],
  );

  /**
   * ⚠ **The ACTIVE document, re-read whenever the strip changes.** The shell
   * used to hold the one drawing it made; now it renders whichever tab is
   * current, which is what makes switching a tab change what is on screen.
   */
  /**
   * ⚠⚠ **Through the HOOK, which falls back to the SHELL document** (§11.9).
   * This read `activeDocument()!` directly, and with no drawing open that `!`
   * was a lie: the shell rendered, read `.drawing` off null, and React unmounted
   * the tree — the blank window §11.7 already records, reached a fourth way.
   * **Found by driving the empty state; every test passed, because a store with
   * no React attached never renders.**
   *
   * ⚠ The `!` was correct for as long as the store refilled the window. A
   * non-null assertion is a claim about an invariant somewhere else, and it goes
   * stale silently when that invariant is deliberately removed.
   */
  const active = useActiveDocument();
  const drawing = active.drawing;
  const session = active.session;
  const activeMode = useSyncExternalStore(subscribeWorkspaceMode, activeWorkspaceMode);

  /**
   * ⚠⚠ **The MCP bridge dials from here, and until 2026-09-06 nothing dialled
   * at all.** `MCPBRIDGE` stored an endpoint and echoed "AI bridge on" while
   * `startBridge` had no caller anywhere in the app — a switch that reported
   * success and turned nothing on. One line, because the logic belongs in the
   * hook rather than in this file.
   */
  useMcpBridge(active);
  usePluginHost(active);

  /**
   * The greeting, seeded into the store rather than held as initial state.
   *
   * ⚠ Guarded on the log being EMPTY, not run unconditionally: the store outlives
   * this component, so a remount — which StrictMode does on purpose — would
   * otherwise wipe a session's transcript to say hello again.
   */
  useEffect(() => {
    if (!logLines().length) {
      resetLog([
        { text: t("shell.banner"), kind: "info" },
      ]);
      // §10.4: "history is saved to the workspace session and restored on
      // reopen". Seeded AFTER the reset, which clears the buffer — and only on
      // the first mount, for the same reason the greeting is.
      seedInputs(useSettingsStore.getState().drafting.commandHistory);
    }
  }, []);

  /**
   * The shipped templates, put where a drafter can start from them (§13).
   *
   * ⚠ **At startup rather than the first time TEMPLATE runs.** A drafter opens
   * the template picker expecting to CHOOSE, and a picker that populates itself
   * on the way to being opened is a picker that is empty exactly once — on the
   * one visit where the drafter concludes there are no templates.
   *
   * ⚠ **Never awaited into the render path and never throws** — it reports on
   * the command line when it did something and says nothing when it did not.
   * Most launches are the second kind.
   */
  useEffect(() => {
    void ensureShippedTemplates().then((said) => {
      if (said) appendLog({ text: said, kind: "info" });
    });
  }, []);

  /**
   * Write the input buffer back, so it survives a restart (§10.4).
   *
   * ⚠ **On the log's own change signal, not on a timer.** The settings cascade
   * already debounces its file write at 400 ms and stores only the diff from the
   * shipped defaults, so this costs one array comparison per line typed and no
   * extra IO — and a timer would be a second clock to reason about.
   *
   * ⚠ **Compared before writing.** `setDrafting` notifies every subscriber, and
   * writing an identical array on every prompt echo would repaint the settings
   * panel while a drafter is drawing.
   */
  useEffect(
    () =>
      subscribeLog(() => {
        const next = historyToPersist();
        const prev = useSettingsStore.getState().drafting.commandHistory;
        if (next.length === prev.length && next.every((v, i) => v === prev[i])) return;
        useSettingsStore.getState().setDrafting({ commandHistory: next });
      }),
    [],
  );

  /**
   * ⛔ fix/125: the drafter's THEME (`drafting.uiTheme`, saved) picks the palette the
   * engine draws with — `setTheme` had no caller before this, so the app was Dark for
   * everyone. System resolves through the desktop's preference, live where the
   * webview reports a change.
   */
  const prefersDark = useSystemPrefersDark();
  const wantedPreset = presetFor(themeChoice(drafting.uiTheme), prefersDark);
  useEffect(() => {
    if (useSettingsStore.getState().theme.preset !== wantedPreset) {
      useSettingsStore.getState().setTheme({ preset: wantedPreset });
    }
  }, [wantedPreset]);

  useEffect(() => {
    applyTheme(resolveTheme(theme));
    applyViewportColors(theme.preset, drafting);
    bus.emit("theme:changed", undefined);
  }, [
    theme,
    drafting.viewportBg2d,
    drafting.viewportBg3d,
    drafting.sheetBackdropColor,
    drafting.gridMinorColor,
    drafting.gridMajorColor,
    drafting.axisXColor,
    drafting.axisYColor,
    drafting.axisZColor,
    drafting.triadXColor,
    drafting.triadYColor,
    drafting.triadZColor,
    drafting.visualStyleBackgrounds,
  ]);

  /**
   * `cli:output` — a surface saying something at the command line.
   *
   * **The event existed from the fork and NOTHING LISTENED**, which is the fifth
   * time this project has found that shape, and the first time it was found by
   * emitting into it: the ViewCube's snap reported "Top." to an empty room. A
   * command has `ctx.echo`; a widget inside a pane has no session, and this is
   * how it reaches the log without one being threaded through three components
   * that do not otherwise need it.
   *
   * Capped like the session's own echo, for the same §10.4 reason.
   */
  /**
   * §10.4's macro replay. The shell owns the session, so this is where a
   * `MACRO Run` lands — see `bus.ts` on why a command asks by event.
   */
  useEffect(() => bus.on("macro:run", ({ name, lines }) => start(session, name, lines)), [session]);
  /**
   * ⚠ ONE LINE, calling a tested function — `macro:run`'s shape exactly. Nothing
   * in this file is reached by vitest or by the browser preview, so the listener
   * holds no decision: `startProposal` is where the behaviour and its tests are.
   */
  useEffect(
    () =>
      bus.on("assistant:propose", ({ provider, proposal, followUp, captureViewport }) => {
        // ⚠⚠ CAUGHT, not voided. `startProposal` reports every outcome itself,
        // so a rejection here is a BUG — and a bug that reached a floating
        // promise would leave the drafter's question answered by nothing at all.
        startProposal(
          session,
          provider,
          proposal,
          followUp || captureViewport ? { followUp, captureViewport } : undefined,
        ).catch((err: unknown) => {
          session.echo(failureText(err), "error");
        });
      }),
    [session],
  );

  useEffect(
    () => bus.on("cli:output", ({ text, kind }) =>
      appendLog({ text, kind: kind === "prompt" ? "info" : kind }),
    ),
    [],
  );

  /**
   * ⚠ The RULE moved to `commands/submitLine.ts` and this only calls it. §10.4's
   * macro replay is a second caller, and two copies of "what does this line mean"
   * would let a replayed macro diverge from typing the same thing by hand.
   */
  const submit = useCallback((text: string) => submitLine(session, text), [session]);

  /**
   * Global keys, resolved through §11.1's BINDING TABLE (`keybindings.ts`).
   *
   * This was a hand-written switch — the thing docs/keymap.md described as "written
   * by hand in App.tsx until the keybinding registry lands". Every branch of it
   * is now a row of `DEFAULT_KEYBINDINGS`, merged with the drafter's own
   * overrides, so the same chords a person could not change are data that KEYBIND
   * rewrites and the menu reads.
   *
   * **Escape stays hand-written, and that is a decision rather than a leftover.**
   * `session.cancel()` has no command id because running it would mean starting a
   * command while another is running, which §10 has no answer for — a cancel that
   * had to be *dispatched* through the thing it cancels. It is noted in §11.1.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isImeComposing(e)) return;
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === "Escape") {
        // ⚠ **NOT unconditionally.** `CommandLine` has its own Escape handler,
        // and `preventDefault()` there does not stop a listener bound to
        // `window` — so one keypress used to call `session.cancel()` TWICE,
        // which exits any command that LOOPS and throws away the prompt when a
        // drafter only meant to clear a typo. `windowOwnsEscape` is the rule and
        // §10.2 carries the argument.
        // ⚠ **A running MACRO is stopped FIRST, and unconditionally.** §10.4's
        // replay is a queue behind the session, so cancelling the command it is
        // mid-way through only lets the NEXT line start — the drafter presses
        // Escape, something keeps drawing, and they press it again. Aborting the
        // queue is what they meant; the `windowOwnsEscape` rule still decides
        // whether the SESSION is cancelled as well, which is a separate question
        // about who owns the key (§10.2).
        abortReplay();
        if (windowOwnsEscape(e, inputRef.current)) session.cancel();
        return;
      }

      /**
       * ⚠⚠ **Ctrl+Tab switches documents, and it is handled HERE rather than
       * through `keybindings.ts`.** That table dispatches COMMANDS, and a
       * document switch is not one: it does not touch the drawing, must not
       * enter the undo history, and has to work while a command is mid-prompt —
       * which is exactly when a drafter looks at the other drawing.
       *
       * ⚠ **`preventDefault` matters more than usual.** The webview owns
       * Ctrl+Tab for its own tab cycling, so a handler that only added
       * behaviour would switch the drawing AND move the host.
       *
       * ⚠⚠ **`e.code` as well as `e.key`, and driving is the only reason that
       * is here.** Forwards worked and BACKWARDS silently did nothing: with
       * Shift held, X delivers `ISO_Left_Tab` and WebKitGTK does not report
       * `e.key === "Tab"` for it. `code` is the physical key and is not
       * rewritten by modifiers, which is what a chord should have matched on
       * in the first place.
       */
      /**
       * §6.11's hot-grip MODE CYCLE: Space on an EMPTY line, at a prompt whose
       * empty answer is a keyword (a solid's grip, `solidGripCommand`). Space on
       * an empty line otherwise commits nothing (`spaceCommits`), so this is the
       * one place it answers — read from the prompt, and only with nothing typed.
       * ⚠ At the window, on the way up from the command line, so the space the
       * input would have inserted is prevented rather than removed afterwards.
       */
      if (
        e.key === " " &&
        !mod &&
        session.pendingEmptyKeyword !== null &&
        (inputRef.current?.value ?? "") === "" &&
        (document.activeElement === inputRef.current || !editingElsewhere())
      ) {
        e.preventDefault();
        session.submitText("");
        return;
      }

      /**
       * §16.13's GRIP GIZMO frame toggle (owner's ruling 2, 2026-09-30): TAB flips
       * a hot grip's gizmo between the FACE's frame and the world/UCS, and the
       * prompt is asked again under the flipped axes. Only while a grip is hot —
       * otherwise Tab is the webview's and the document switcher's (Ctrl+Tab,
       * below). docs/keymap.md records it.
       */
      if ((e.key === "Tab" || e.code === "Tab") && !mod && !e.altKey && gripIsHot()) {
        e.preventDefault();
        toggleGripFrame();
        session.answerKeyword(CONSTRAINT);
        return;
      }

      if (mod && (e.key === "Tab" || e.code === "Tab")) {
        e.preventDefault();
        cycleDocument(e.shiftKey ? -1 : 1);
        return;
      }

      const typing =
        document.activeElement === inputRef.current && (inputRef.current?.value ?? "") !== "";
      const docKind = documentKindOf(drawing);
      const modeCtx = workspaceMode(modeOf(drawing)).keyContext;
      const hit = lookupBinding(
        activeBindings(),
        chordOf(e),
        {
          commandActive: session.isBusy,
          selection: drawing.selected.size > 0,
          typing,
          cadDoc: docKind !== "ambd",
          bimDoc: docKind === "ambd",
          [modeCtx]: true,
        },
        (id) => registry.get(id) !== undefined,
      );
      if (hit) {
        // preventDefault for every hit, not only for Ctrl+P: the webview owns a
        // print dialog, a save dialog and a browser find, and a shortcut that
        // ran the command AND opened the browser's own thing is worse than one
        // that did neither.
        e.preventDefault();
        // A drafting toggle FLIPS rather than prompting, which is what the F-key
        // and the status bar button both do — the command must not be the one
        // surface where the same action means something else. `flipToggle`
        // returns null for anything that is not a toggle, which is how this stays
        // one branch instead of a second table.
        if (flipToggle(hit.command) === null) {
          const def = registry.get(hit.command);
          if (def) void session.run(def);
        }
        return;
      }
      /**
       * Transparent keystroke capture: typing anywhere focuses the command line
       * (spec.md §10.1). Only bare printable keys, so shortcuts still work.
       *
       * ⚠⚠ **UNLESS THE DRAFTER IS ALREADY TYPING SOMEWHERE ELSE.** This
       * excluded only the command input itself, so every OTHER text field in the
       * app lost its keystrokes to the command line: the file chooser's path
       * box, its filename and New Folder fields, and the settings panel's search
       * and number inputs. Typing `ZZZ` into the chooser's path put `ZZZ` on the
       * command line and left the box untouched — found by driving, and
       * invisible to every test because nothing else focuses a field and types.
       *
       * ⚠ **The RULE is unchanged and still §10.1's**: a drafter typing at the
       * drawing must land in the command line without having to click it. What
       * changes is that a focused field is now treated as somewhere the keys
       * already belong — which is what "typing ANYWHERE" always meant.
       */
      if (!mod && !e.altKey && e.key === "?" && !editingElsewhere()) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (!mod && !e.altKey && e.key.length === 1 && !editingElsewhere()) {
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drafting, setDrafting, toggleOrtho, togglePolar, session, drawing]);

  /**
   * §11.7's automatic half: remember the arrangement.
   *
   * DEBOUNCED, because dockview fires on every drag frame and writing the
   * settings store on each would be a store write per pixel. 400 ms is long
   * enough to be one write per gesture and short enough that a drafter who
   * rearranges and immediately quits keeps it.
   *
   * Named workspaces are NOT written here. Auto-saving over one would mean a
   * drafter who drags a single panel has silently redefined "Drafting".
   */
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = bus.on("layout:changed", () => {
      const api = apiRef.current;
      if (!api) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        useSettingsStore.getState().setDrafting({ lastLayout: api.toJSON() });
      }, 400);
    });
    return () => {
      clearTimeout(timer);
      off();
    };
  }, []);

  /**
   * **Files dropped on the window OPEN or IMPORT, in the browser build** (WEB_SCOPE W1, W3).
   *
   * ⚠⚠ **`preventDefault` on EVERY file drag, not only on the canvas** — a
   * file dropped anywhere a page does not claim makes the browser NAVIGATE to
   * it, and navigating away throws the drafter's unsaved drawing out with the
   * page. Window-level also covers the start screen, which has no canvas.
   *
   * ⚠ Desktop is left alone: Tauri's webview handles file drops itself and
   * never delivers them to the DOM (`fileDrop.ts`).
   */
  useEffect(() => {
    if (hasTauri()) return;
    const onDragOver = (e: DragEvent) => {
      if (!carriesFiles(e.dataTransfer?.types)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const onDrop = (e: DragEvent) => {
      if (!carriesFiles(e.dataTransfer?.types)) return;
      e.preventDefault();
      // ⚠ Read NOW, inside the event — the handles cannot be asked for later.
      const files = droppedFrom(e.dataTransfer);
      const importDef = registry.get("file.import");
      const openDef = registry.get("file.open");
      if (!importDef || !openDef || files.length === 0) return;
      handDropped(files, {
        open: () => session.run(openDef),
        import: () => session.run(importDef),
      }).catch((err: unknown) => {
        // ⚠ Said, not swallowed: `session.run` never rejects, so reaching here
        // is a fault in the drop itself and the drafter should see it.
        session.echo(failureText(err), "error");
      });
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
    };
  }, [session]);

  useEffect(() => {
    if (!hasTauri()) return;
    let disposed = false;
    let off: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent((ev) => {
        if (ev.payload.type !== "drop" || ev.payload.paths.length === 0) return;
        const dpr = window.devicePixelRatio || 1;
        const x = ev.payload.position.x / dpr;
        const y = ev.payload.position.y / dpr;
        const hit = document
          .elementsFromPoint(x, y)
          .find((el) => el.hasAttribute("data-drop-target"));
        const target = hit?.getAttribute("data-drop-target");
        if (target === "underlays") {
          const path = ev.payload.paths.find((p) =>
            (UNDERLAY_EXTENSIONS as readonly string[]).includes(pathExtension(p)),
          );
          if (!path) {
            session.echo(
              t("underlaysPanel.drop.unsupported", { extensions: UNDERLAY_EXTENSIONS.join(", ") }),
              "error",
            );
            return;
          }
          const def = registry.get("underlay.attach");
          if (!def) return;
          preselectUnderlayAttach({ path });
          session
            .run(def)
            .catch((err: unknown) => session.echo(failureText(err), "error"))
            .finally(() => preselectUnderlayAttach(null));
        } else if (target === "xrefs") {
          const path = ev.payload.paths.find((p) =>
            (REFERENCE_EXTENSIONS as readonly string[]).includes(pathExtension(p)),
          );
          if (!path) {
            session.echo(
              t("xrefsPanel.drop.unsupported", { extensions: REFERENCE_EXTENSIONS.join(", ") }),
              "error",
            );
            return;
          }
          const def = registry.get("xref.manage");
          if (!def) return;
          preselectXrefAction("Attach", { path });
          session
            .run(def)
            .catch((err: unknown) => session.echo(failureText(err), "error"))
            .finally(() => clearPreselectedXrefAction());
        }
      })
      .then((unlisten) => {
        if (disposed) unlisten();
        else off = unlisten;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      off?.();
    };
  }, [session]);

  /**
   * **The files Draft was STARTED with, and the ones a second launch hands over**
   * — a double-click, Open With, `amalgative-draft plan.amdr` (2026-10-19).
   *
   * ⚠⚠ **Listen FIRST, then take.** Rust queues the files (`launch.rs`) because
   * the first ones exist before this page does; the event only says "take
   * again". Taking once after the listener is up catches everything that came
   * before it, and the listener everything after — nothing falls between.
   *
   * ⚠ Each file goes through its command's door (`launchFiles.ts`), on the
   * session in front of the drafter, as a drop does. `[session]` re-registers
   * when the active document changes, so a later handoff runs there; a take
   * with nothing queued does nothing, so re-registering is harmless.
   */
  useEffect(() => {
    if (!hasTauri()) return;
    let stop: (() => void) | undefined;
    let dropped = false;
    const take = () => {
      void takeLaunchFiles().then((paths) => {
        if (!paths.length) return;
        const openDef = registry.get("file.open");
        const importDef = registry.get("file.import");
        const templateDef = registry.get("file.template");
        if (!openDef || !importDef || !templateDef) return;
        return queueLaunched(
          paths,
          {
            open: () => session.run(openDef),
            import: () => session.run(importDef),
            template: () => session.run(templateDef),
            connect: async (serverUrl) => {
              useSettingsStore.getState().setDrafting({ collabServerUrl: serverUrl });
              const collabDef = registry.get("panel.collab");
              if (collabDef) await session.run(collabDef);
            },
            openResource: async (resource) => {
              const patch = resolveDeepLinkSettingsPatch(resource);
              if (Object.keys(patch).length > 0) {
                useSettingsStore.getState().setDrafting(patch);
              }
              queueDeepLink(resource);
              bus.emit("deeplink:open", resource);
              const collabDef = registry.get("panel.collab");
              if (collabDef) await session.run(collabDef);
            },
          },
          session.echo.bind(session),
        ).catch((err: unknown) => {
          // ⚠ Said, not swallowed: `session.run` never rejects, so reaching here
          // is a fault in the handoff itself.
          session.echo(failureText(err), "error");
        });
      });
    };
    void listen("draft://launch-files", take)
      .then((off) => {
        // ⚠ A dropped effect takes nothing: its session may no longer be the
        // one in front of the drafter, and the effect that replaced it takes.
        if (dropped) off();
        else {
          stop = off;
          take();
        }
      })
      .catch(() => {
        // ⚠ No listener means no LATER handoffs; the files Draft started with are
        // still in the queue, so take them anyway.
        if (!dropped) take();
      });
    return () => {
      dropped = true;
      stop?.();
    };
  }, [session]);

  /**
   * **The tab-close guard — the browser build's** (WEB_SCOPE W2).
   *
   * ⚠ Its recovery half moved OUT of here when the desktop's and the browser's
   * recovery became one design: autosave (with W2's copy-when-hidden rule), the
   * retired slot's migration and the offer all run from `App` for both builds
   * (`recovery/platform.ts`, `recovery/autosaveRuntime.ts`, `RecoveryOffer`).
   * What is left is the one browser-only listener, NAMED and removed
   * (`wiring.test.ts`).
   */
  useEffect(() => {
    if (hasTauri()) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      handleBeforeUnload(e, documents().map((d) => d.drawing));
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, []);

  /** §11.7's explicit half: save and restore a NAMED workspace. */
  useEffect(() => {
    const offSave = bus.on("workspace:save", ({ name, chrome }) => {
      const api = apiRef.current;
      if (!api) return;
      const store = useSettingsStore.getState();
      store.setDrafting({
        workspaces: { ...store.drafting.workspaces, [name]: { name, layout: api.toJSON(), chrome } },
      });
    });
    /**
     * Apply a workspace: the CHROME first, then the layout.
     *
     * That order is load-bearing rather than tidy — restoring the grid into a
     * window whose height is about to change would leave every pane sized for
     * the wrong viewport.
     *
     * One function for both callers, because a workspace from the settings store
     * and a workspace out of a `.amdr` are the same thing applied the same way;
     * two copies of this would be two places for the ordering to be got wrong.
     */
    const apply = (
      layout: unknown,
      chrome: Partial<ChromeState> | undefined,
      what: string,
    ) => {
      const api = apiRef.current;
      if (!api) return;
      const resolved = resolveChrome(chrome);
      useSettingsStore.getState().setDrafting({
        showMenuBar: resolved.menuBar,
        showRibbon: resolved.ribbon,
        showToolbars: resolved.toolbars,
        showPropertiesBar: resolved.propertiesBar,
        showActivityBar: resolved.activityBar,
      });
      if (!isUsableLayout(layout)) return;
      /**
       * §11.4: a named workspace brings its side widths with it — read from the
       * SAVED JSON, because once restored `dockview` has already scaled them to
       * this window (`widthsFromLayout`). Merged over the remembered ones, so a
       * panel the workspace does not show keeps the drafter's width.
       */
      const saved = widthsFromLayout(layout);
      if (Object.keys(saved).length) {
        const store = useSettingsStore.getState();
        store.setDrafting({ panelWidths: { ...store.drafting.panelWidths, ...saved } });
      }
      /**
       * ⚠⚠ **The same guard as WSRESET, for the same reason.** `fromJSON`
       * removes the existing panels before it builds the saved ones, so
       * restoring a named workspace would close every open drawing — the
       * defect driving found on the reset path, on a path a drafter reaches
       * far more often.
       */
      rearranging.current = true;
      try {
        // The floor travels IN the layout, so a stale one is corrected before
        // dockview reads it. See `withCurrentPanelConstraints`.
        // ⛔ And its DOCUMENT AREA made fit for this session (fix/108): the ids
        // it names are another session's. See `withDocumentArea`.
        api.fromJSON(
          withCurrentPanelConstraints(
            withDocumentArea(layout, documents().map((d) => d.drawing.id), t("start.tab")),
          ) as Parameters<typeof api.fromJSON>[0],
        );
      } catch {
        console.warn(`${what} has a layout this build cannot read.`);
      } finally {
        rearranging.current = false;
      }
      // A saved layout names the documents that were open when it was SAVED,
      // which are not the ones open now. The reconciler settles that.
      syncDocumentPanels.current?.();
    };
    const offRestore = bus.on("workspace:restore", (name) => {
      const ws = useSettingsStore.getState().drafting.workspaces[name];
      if (!ws) return;
      apply(ws.layout, ws.chrome, `Workspace "${name}"`);
    });
    /**
     * WSRESET (§11.7) — rebuild the SHIPPED arrangement.
     *
     * ⚠⚠ **`clear()` first, and it is the whole reason this works when nothing
     * else does.** The failure this recovers from is a stored layout that
     * cannot be applied; `fromJSON` into a grid that already has panels hits
     * duplicate ids and throws, and a throw here unmounts the tree — the blank
     * window §11.7 already records. Clearing means the rebuild starts from
     * nothing, which is the one starting state that cannot conflict.
     *
     * ⚠ **The chrome is reset too.** A drafter who cannot find the panels is
     * usually also missing the toolbar that would have opened them, and
     * `resolveChrome(undefined)` is the shipped answer by construction rather
     * than a second list of defaults here.
     */
    const offReset = bus.on("workspace:reset", () => {
      const api = apiRef.current;
      if (!api) return;
      const resolved = resolveChrome(undefined);
      useSettingsStore.getState().setDrafting({
        showMenuBar: resolved.menuBar,
        showRibbon: resolved.ribbon,
        showToolbars: resolved.toolbars,
        showPropertiesBar: resolved.propertiesBar,
        showActivityBar: resolved.activityBar,
        // §11.4: the SHIPPED arrangement includes shipped widths. Remembered ones
        // would re-apply over the rebuilt default, and a reset that left Layers at
        // 700 would not be a reset.
        panelWidths: {},
      });
      /**
       * ⚠ **Which document the drafter is ON survives the reset**, and it took
       * driving to notice it did not: `addPanel` makes the new panel active, so
       * rebuilding walked the active document along to whichever tab was added
       * last. A command that rearranges panels must not also change the drawing
       * being worked on.
       */
      const wasActive = activeDocumentId();
      rearranging.current = true;
      try {
        api.clear();
        // ⚠ The FIRST document, not the active one, so the rebuilt strip keeps
        // the order the tabs were in — the default layout seeds one panel and
        // the reconciler appends the rest in document order behind it.
        const first = documents()[0];
        // ⚠ Rebuilt even with NOTHING open (§11.9), where the centre is the
        // start panel: a WSRESET that bailed out here would leave the grid
        // cleared and empty, which looks exactly like the blank window §11.7
        // records and is reached by a command that only claims to move panels.
        buildDefaultLayout(
          api,
          first ? first.drawing.id : null,
          first ? tabTitle(first.drawing) : t("start.tab"),
        );
      } finally {
        // ⚠ Restored before the reconciler runs, and in a `finally`: a throw
        // mid-rebuild that left this set would make every later tab close
        // silently do nothing, which is a worse failure than the one it
        // guards against and would look nothing like its cause.
        rearranging.current = false;
      }
      // ⚠ And the OTHER open drawings, which the default layout knows nothing
      // about — it builds one drawing panel, and a reset that stopped there
      // would leave every other document without a tab.
      syncDocumentPanels.current?.();
      if (wasActive) {
        setActiveDocument(wasActive);
        api.getPanel(wasActive)?.api.setActive();
      }
    });
    const offApply = bus.on("workspace:apply", ({ layout, chrome }) =>
      apply(layout, chrome, "This drawing"),
    );
    /**
     * §11.4's panels. The LOGIC moved here from the rail's onClick, because the
     * rail is no longer the only caller — the Window menu and a typed
     * `LAYERSPANEL` reach the same three intentions.
     *
     * Already in front? Close it. Open but behind? Bring it forward. Those are
     * different intentions and one gesture has to tell them apart, or opening a
     * panel becomes a way to make panels disappear.
     */
    const offHelp = bus.on("help:open", (e) => setHelpDialog(e.kind));
    const offShortcuts = bus.on("ui:shortcuts", (e) => setShortcutsOpen(e?.open ?? true));
    const offUpdate = bus.on("updater:open", () => setUpdateOpen(true));
    const offSunVisual = bus.on("dialog:sunVisual", () => setSunVisualOpen(true));
    const offDimStyle = bus.on("dialog:dimStyle", () => setDimStyleOpen(true));
    const offTextStyle = bus.on("dialog:textStyle", () => setTextStyleOpen(true));
    const offHatchDialog = bus.on("dialog:hatch", () => setHatchDialogOpen(true));
    const offArrayDialog = bus.on("dialog:array", () => setArrayDialogOpen(true));
    const offSettings = bus.on("settings:open", (e) => {
      // The GROUP is what makes DS more than an alias of SETTINGS (§15): it
      // opens on Drafting, not on wherever the modal was left.
      if (e?.group) setSettingsGroup({ group: e.group, at: Date.now() });
      setSettingsOpen(true);
    });
    /**
     * ⚠ `closeInFront` is the one difference between the two events: a rail
     * click on the panel in front closes it (`panel:toggle`); asking for a panel
     * by any other route (`panel:show` — a backtick line asking the Assistant)
     * only ever opens it or brings it forward.
     */
    const showPanel = (id: string, closeInFront: boolean) => {
      const api = apiRef.current;
      if (!api) return;
      const def = ACTIVITY_PANELS.find((p) => p.id === id);
      if (!def) return;
      const existing = api.getPanel(id);
      if (existing) {
        if (!existing.api.isActive) existing.api.setActive();
        else if (closeInFront) existing.api.close();
        return;
      }
      // ⚠ WHERE it lands matters, and the default is wrong. `addPanel` with no
      // position drops the panel into the ACTIVE group — which is the drawing —
      // so opening the Selection filter tabbed it over the canvas it exists to
      // describe. Every activity-bar panel is a reference surface for the
      // drawing, so they all belong in the right-hand column beside Layers.
      const host = [
        "layers",
        "properties",
        "bim",
        "cam",
        "render",
        "coordination",
        "millwork",
        "site",
        "mep",
        "sheet",
        "materials",
        "views",
        "history",
      ].find((r) => api.getPanel(r));
      api.addPanel({
        id,
        component: id,
        // ⚠ `panelTitleById`, the one every other activity tab takes — the
        // default layout's and the language retitle's — so a PREVIEW panel's
        // tab is marked however it was opened (DRIVE ND1).
        title: panelTitleById(def.id),
        // `within` tabs it beside an existing reference panel rather than
        // splitting the column further; a drafter with six panels open wants
        // tabs, not six slivers.
        ...sidePlacement(host, id),
        // ⚠ A REOPENED panel needs the same floor as one the default layout
        // made. Without this the constraint would hold on first run and vanish
        // the moment a drafter closed the panel and clicked the rail again.
        ...(def.minWidth ? { minimumWidth: def.minWidth } : {}),
      });
    };
    const offPanel = bus.on("panel:toggle", (id) => showPanel(id, true));
    const offPanelShow = bus.on("panel:show", (id) => showPanel(id, false));
    // fix/116: the rail menu's Closed — the shell owns dockview, so it closes.
    const offPanelClose = bus.on("panel:close", (id) => apiRef.current?.getPanel(id)?.api.close());

    /**
     * §7.5a's block libraries: one panel per library, created on demand.
     *
     * ⚠ Its own handler rather than a branch inside `panel:toggle`, because a
     * library panel is not in `ACTIVITY_PANELS` — it cannot be, since the list
     * is a fixed inventory and libraries are the drafter's. The dockview id is
     * namespaced so it can never collide with a component name.
     */
    const offLibrary = bus.on("panel:library", (libraryId) => {
      const api = apiRef.current;
      if (!api) return;
      const lib = useSettingsStore.getState().drafting.libraries.find((l) => l.id === libraryId);
      if (!lib) return;
      const id = `library:${lib.id}`;
      const existing = api.getPanel(id);
      if (existing) {
        // Same gesture as every other rail button: the panel in front closes.
        if (existing.api.isActive) existing.api.close();
        else existing.api.setActive();
        return;
      }
      const host = [
        "layers",
        "properties",
        "bim",
        "cam",
        "render",
        "coordination",
        "millwork",
        "site",
        "mep",
        "sheet",
        "materials",
        "views",
        "history",
      ].find((r) => api.getPanel(r));
      api.addPanel({
        id,
        component: "blocklibrary",
        title: lib.name,
        params: { libraryId: lib.id },
        ...sidePlacement(host, id),
        minimumWidth: panelMinWidth(id),
      });
    });

    return () => {
      offSave();
      offLibrary();
      offRestore();
      offReset();
      offApply();
      offPanel();
      offPanelShow();
      offPanelClose();
      offHelp();
      offShortcuts();
      offUpdate();
      offSunVisual();
      offDimStyle();
      offTextStyle();
      offHatchDialog();
      offArrayDialog();
      offSettings();
    };
  }, []);

  /**
   * `updates.md` §5's silent check — *"App start, then every 4 h."*
   *
   * ⚠⚠ **A TICKER that asks the policy, not a four-hour `setInterval`.** The
   * naive version is wrong twice. A four-hour timer never fires at all in a
   * session shorter than four hours, which is most of them — so "every 4 h"
   * would in practice mean "once, at start". And `setInterval` does not run
   * while a laptop is asleep, so a machine closed at five and opened at nine has
   * a timer that thinks four hours have not passed. Asking `shouldCheck` with a
   * fresh wall-clock reading answers both: it compares TIMESTAMPS, so sleep is
   * simply time that went by.
   *
   * ⚠ The switch and the interval are both read at TICK time rather than
   * captured. A drafter who turns automatic checks off gets the next tick off,
   * not the next restart — and `[]` keeps the ticker from being torn down and
   * rebuilt on every settings change, which would restart the minute.
   *
   * ⚠ It cannot put anything on screen. `runCheck` settles store state, the
   * status bar reads it, and the panel opens only from a click — §5's "notify;
   * the user picks the moment" is enforced by the absence of a route rather
   * than by remembering not to take one.
   */
  /**
   * `updates.md` §5 — the drawings an update restart closed.
   *
   * ⚠ On mount and once. `reopenAfterUpdate` clears the list before it opens
   * anything, so a second run is a no-op even under StrictMode's double-invoke,
   * which is what makes this safe without a ref to guard it.
   */
  useEffect(() => {
    void reopenAfterUpdate(session.echo.bind(session));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const tick = () => {
      void useUpdaterStore
        .getState()
        .runCheck(Date.now(), useSettingsStore.getState().drafting.autoUpdateCheck);
    };
    tick();
    const id = window.setInterval(tick, 60_000);
    return () => window.clearInterval(id);
  }, []);

  /**
   * Push §11.1's alias overrides into the registry whenever they change.
   *
   * The registry holds them rather than reading the settings store itself, so
   * that `registry.ts` stays usable from a test with no store in the room — so
   * the shell is what connects the two, once, here.
   */
  useEffect(() => {
    registry.setAliasOverrides(drafting.aliasOverrides);
  }, [drafting.aliasOverrides]);

  const components = useMemo(
    () => ({
      /**
       * The drawing pane is the CANVAS plus §9's space tabs at its foot.
       *
       * ⚠ The canvas host is `position: absolute; inset: 0`, so it fills whatever
       * it is given — a column with the strip below it, here. Putting the tabs in
       * a §11.4 panel instead was refused: that inventory is palettes ABOUT the
       * drawing, and a closable one would make every sheet unreachable the moment
       * somebody closed it.
       */
      /**
       * ⚠⚠ **ONE PANEL PER OPEN DRAWING, in dockview's own tab group.** The
       * reason: a strip of drawing tabs inside the drawing panel put a tab bar on
       * top of a tab bar. The documents ARE the group below the properties bar
       * now, which also means a tab can be dragged out to put two drawings side
       * by side — that falls out of dockview and is the main reason to have two
       * open at all.
       *
       * ⚠ **It reads the document its PARAMS name, not the active one.** Every
       * other panel follows the active tab; this one IS a tab, and a panel
       * showing the active document would draw the same drawing twice when two
       * are side by side.
       */
      drawing: (props: {
        params?: {
          documentId?: string;
          mode?:
            | "2d"
            | "3d"
            | "graph"
            | "sheets"
            | "specs"
            | "schedules"
            | "cam"
            | "render"
            | "coordination"
            | "site"
            | "millwork"
            | "mep";
        };
      }) => {
        /**
         * ⚠ **Falls back to the ACTIVE document when the panel names none.** A
         * layout saved before documents had panels restores a `drawing` panel
         * with no params, and §11.7's whole promise is that a stored arrangement
         * keeps working — a blank canvas would be the worst possible way to
         * break it.
         */
        const named = useDocument(props.params?.documentId);
        const active = useActiveDocument();
        const doc = named ?? (props.params?.documentId ? null : active);
        const activeSpace = useSyncExternalStore(
          (cb) => (doc ? doc.drawing.subscribe(cb) : () => {}),
          () => (doc ? doc.drawing.activeSpace : MODEL_SPACE),
        );
        if (!doc) return null;
        const { drawing, session } = doc;
        /**
         * 2D or 3D, for THIS document's pane (§16.5). Anything unrecognised
         * reads as 2D, which is what every layout saved before this existed
         * holds — §11.7's promise is that a stored arrangement keeps working.
         */
        const raw = props.params?.mode;
        const mode =
          raw === "3d" ||
          raw === "graph" ||
          raw === "sheets" ||
          raw === "specs" ||
          raw === "schedules" ||
          raw === "cam" ||
          raw === "render" ||
          raw === "coordination" ||
          raw === "site" ||
          raw === "millwork" ||
          raw === "mep"
            ? raw
            : "2d";
        const effectiveMode = mode === "3d" && activeSpace !== MODEL_SPACE ? "2d" : mode;
        const showDrawingChrome =
          effectiveMode === "2d" || effectiveMode === "3d" || effectiveMode === "graph";
        return (
        <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column" }}>
          <div style={{ position: "relative", flex: 1, minHeight: 0 }}>
            {effectiveMode === "2d" ? (
              <DrawingView drawing={drawing} session={session} />
            ) : effectiveMode === "graph" ? (
              <Suspense fallback={null}>
                <GraphPane drawing={drawing} session={session} />
              </Suspense>
            ) : effectiveMode === "sheets" ? (
              <Suspense fallback={null}>
                <SheetWorkspaceViewport drawing={drawing} session={session} />
              </Suspense>
            ) : effectiveMode === "specs" ? (
              <Suspense fallback={null}>
                <SpecWorkspaceViewport drawing={drawing} session={session} />
              </Suspense>
            ) : effectiveMode === "schedules" ? (
              <Suspense fallback={null}>
                <SchedulesWorkspaceViewport drawing={drawing} session={session} />
              </Suspense>
            ) : effectiveMode === "cam" ? (
              <Suspense fallback={null}>
                <CamWorkspaceViewport drawing={drawing} session={session} />
              </Suspense>
            ) : effectiveMode === "render" ? (
              <Suspense fallback={null}>
                <RenderWorkspaceViewport drawing={drawing} session={session} />
              </Suspense>
            ) : effectiveMode === "coordination" ? (
              <Suspense fallback={null}>
                <CoordinationWorkspaceViewport drawing={drawing} session={session} />
              </Suspense>
            ) : effectiveMode === "site" ? (
              <Suspense fallback={null}>
                <SiteWorkspaceViewport drawing={drawing} session={session} />
              </Suspense>
            ) : effectiveMode === "millwork" ? (
              <Suspense fallback={null}>
                <MillworkWorkspaceViewport drawing={drawing} session={session} />
              </Suspense>
            ) : effectiveMode === "mep" ? (
              <Suspense fallback={null}>
                <MepWorkspaceViewport drawing={drawing} session={session} />
              </Suspense>
            ) : (
              <Suspense
                fallback={
                  <div style={{ padding: 12, color: "var(--text-dim)" }}>{t("shell.loading3d")}</div>
                }
              >
                <View3D drawing={drawing} session={session} paneId={`drawing3d:${drawing.id}`} />
              </Suspense>
            )}
            {showDrawingChrome && (
              <Corner3D drawing={drawing} session={session} mode={effectiveMode} />
            )}
          </div>
          {showDrawingChrome && <SpaceTabs drawing={drawing} session={session} />}
        </div>
        );
      },
      layers: () => {
        const { drawing, session } = useActiveDocument();
        return <LayersPanel drawing={drawing} session={session} />;
      },
      /**
       * §11.9's start screen, in the DOCUMENT area rather than instead of the
       * shell (decided 2026-09-02).
       *
       * ⚠ A dockview panel, not an overlay. An absolutely-positioned card over
       * the dock would cover the Layers and Properties panels docked beside the
       * drawing — and the ruling that the whole UI stays visible is exactly what it
       * would break. As a panel it occupies the space a drawing's tab occupies, which
       * is the space that is genuinely empty.
       */
      start: () => <StartScreen />,
      properties: () => {
        const { drawing, session } = useActiveDocument();
        return <PropertiesPanel drawing={drawing} session={session} />;
      },
      history: () => {
        const { drawing, session } = useActiveDocument();
        return (
          <Suspense fallback={null}>
            <HistoryPanel session={session} drawing={drawing} />
          </Suspense>
        );
      },
      libraries: () => (
        <Suspense fallback={null}>
          <BlockLibrariesPanel session={useActiveDocument().session} />
        </Suspense>
      ),
      views: () => {
        const { drawing, session } = useActiveDocument();
        return (
          <Suspense fallback={null}>
            <ViewsPanel drawing={drawing} session={session} />
          </Suspense>
        );
      },
      /**
       * §17.7's node editor DOCKED (added 2026-09-10) — the third position, beside
       * the pane mode and the floating window rather than instead of either.
       *
       * ⚠⚠ **The same `GraphPane` all three use.** A docked graph with its own
       * renderer would be the second implementation §17.7 exists to forbid, and
       * this is the third caller rather than a new one.
       *
       * ⚠ It follows the ACTIVE document, like every other panel here — unlike the
       * `drawing` component, which reads the document its params name because it
       * IS a tab. A graph panel is a palette about whichever drawing is in front.
       *
       * ⛔ It wants 700 px, and the reason is measured at its `minWidth` in
       * `panels.ts`. The floor reaches it through the activity-rail creation path,
       * which is the only one that makes this panel.
       */
      nodegraph: () => {
        const { drawing, session } = useActiveDocument();
        return (
          <Suspense fallback={null}>
            <GraphPane drawing={drawing} session={session} />
          </Suspense>
        );
      },
      blocks: () => {
        const { drawing, session } = useActiveDocument();
        return (
          <Suspense fallback={null}>
            <BlocksPanel drawing={drawing} session={session} />
          </Suspense>
        );
      },
      xrefs: () => {
        const { drawing, session } = useActiveDocument();
        return (
          <Suspense fallback={null}>
            <XrefsPanel drawing={drawing} session={session} />
          </Suspense>
        );
      },
      underlays: () => {
        const { drawing, session } = useActiveDocument();
        return (
          <Suspense fallback={null}>
            <UnderlaysPanel drawing={drawing} session={session} />
          </Suspense>
        );
      },
      // `docs/internal/MATERIALS_SCOPE.md` §9 — the material table, edited; still not drawn.
      materials: () => {
        const { drawing, session } = useActiveDocument();
        return (
          <Suspense fallback={null}>
            <MaterialsPanel drawing={drawing} session={session} />
          </Suspense>
        );
      },
      // *System Definition Spec* §3.3 — a system's parameters, flexed in place.
      parameters: () => {
        const { drawing, session } = useActiveDocument();
        return (
          <Suspense fallback={null}>
            <ParametersPanel drawing={drawing} session={session} />
          </Suspense>
        );
      },
      // Paper space's panel (added 2026-10-06) — opens by itself on a sheet.
      sheet: () => {
        const { drawing, session } = useActiveDocument();
        return (
          <Suspense fallback={null}>
            <SheetPanel drawing={drawing} session={session} />
          </Suspense>
        );
      },
      /**
       * §7.5a. Reads the library its PARAMS name, like `drawing` does — every
       * other panel follows the active tab, and two library panels open side by
       * side must show two folders rather than the same one twice.
       */
      blocklibrary: (props: { params?: { libraryId?: string } }) => {
        const { drawing, session } = useActiveDocument();
        const libs = useSettingsStore((st) => st.drafting.libraries);
        const lib = libs.find((l) => l.id === props.params?.libraryId);
        // ⚠ A library REMOVED while its panel is open. Saying so beats an empty
        // box: §11.7 restores layouts, so this also covers a stored arrangement
        // naming a folder the drafter has since forgotten.
        if (!lib) return <div className="palette-empty">{t("library.refuse.none")}</div>;
        return (
          <Suspense fallback={null}>
            <BlockLibraryPanel library={lib} drawing={drawing} session={session} />
          </Suspense>
        );
      },
      filter: () => {
        const { drawing, session } = useActiveDocument();
        return (
          <Suspense fallback={null}>
            <FilterPanel drawing={drawing} session={session} />
          </Suspense>
        );
      },
      // ⚠ SESSION only: the panel drives §7.3 by typing into it, exactly as a
      // drafter does, and reads no drawing state of its own.
      assistant: () => (
        <Suspense fallback={null}>
          <AssistantPanel session={useActiveDocument().session} promptSeq={promptSeq} />
        </Suspense>
      ),
      collab: () => {
        const { drawing, session } = useActiveDocument();
        return (
          <Suspense fallback={null}>
            <CollabPanel drawing={drawing} session={session} />
          </Suspense>
        );
      },
      bim: () => {
        const { drawing, session } = useActiveDocument();
        return (
          <Suspense fallback={<div style={{ padding: 12, color: "var(--text-dim)" }}>{t("bim.panel.loading")}</div>}>
            <LazyBimWorkspaceSidebar drawing={drawing} session={session} />
          </Suspense>
        );
      },
      cam: () => {
        const doc = useActiveDocument();
        return (
          <Suspense fallback={null}>
            <LazyCamPanel drawing={doc.drawing} session={doc.session} />
          </Suspense>
        );
      },
      render: () => {
        const doc = useActiveDocument();
        return (
          <Suspense fallback={null}>
            <LazyRenderPanel drawing={doc.drawing} session={doc.session} />
          </Suspense>
        );
      },
      coordination: () => {
        const doc = useActiveDocument();
        return (
          <Suspense fallback={null}>
            <LazyCoordinationPanel drawing={doc.drawing} session={doc.session} />
          </Suspense>
        );
      },
      millwork: () => {
        const doc = useActiveDocument();
        return (
          <Suspense fallback={null}>
            <LazyMillworkPanel drawing={doc.drawing} session={doc.session} />
          </Suspense>
        );
      },
      site: () => {
        const doc = useActiveDocument();
        return (
          <Suspense fallback={null}>
            <LazySitePanel drawing={doc.drawing} session={doc.session} />
          </Suspense>
        );
      },
      mep: () => {
        const doc = useActiveDocument();
        return (
          <Suspense fallback={null}>
            <LazyMepPanel drawing={doc.drawing} session={doc.session} />
          </Suspense>
        );
      },
      specs: () => {
        const doc = useActiveDocument();
        return (
          <Suspense fallback={null}>
            <LazySpecsPanel drawing={doc.drawing} session={doc.session} />
          </Suspense>
        );
      },
      view3d: (props: { params?: { paneId?: string; initialView?: PresetView } }) => {
        const { drawing, session } = useActiveDocument();
        return (
        <Suspense
          fallback={
            <div style={{ padding: 12, color: "var(--text-dim)" }}>{t("shell.loading3d")}</div>
          }
        >
          <View3D
            drawing={drawing}
            session={session}
            paneId={props.params?.paneId}
            initialView={props.params?.initialView}
          />
        </Suspense>
        );
      },
    }),
    // ⚠ EMPTY, and that is the point: the map must be stable, because dockview
    // mounts a panel with the component it had at mount time. Each panel reads
    // the active document itself through `useActiveDocument`.
    [],
  );
  /**
   * ⛔⛔ fix/122: every §11.4 panel inside `PanelFrame`, ONCE, here — so each
   * panel's existing right-click menu gains the panel group's rows after its own,
   * and a right-click on nothing in particular opens those rows. The DRAWINGS and
   * the start panel are the document area, not panels, and are left alone.
   */
  const framedComponents = useMemo(
    () => framePanelComponents(components as unknown as Record<string, React.FunctionComponent<IDockviewPanelProps>>),
    [components],
  );


  /**
   * The dockview api as STATE as well as a ref.
   *
   * The ref is what the callbacks below need and is explained there. The rail
   * needs the same object as state, because it renders from it: set only on the
   * ref, `onReady` would never trigger a re-render and the rail would hold a
   * null api for the life of the app — every button dead, silently.
   */
  const [dockApi, setDockApi] = useState<DockviewApi | null>(null);
  /** fix/124: the activity bar as a ROW, for the menu bar (Top) or the status bar (Bottom). */
  const railRow = <RailSlot api={dockApi} session={session} />;


  /**
   * ⚠⚠ **Re-title every activity panel's dock tab when the language changes —
   * and the persisted layout is WHY this cannot be left to the render.**
   *
   * A dock tab's title is imperative state inside dockview, not JSX, so nothing
   * re-reads it when the language does change. Worse, `api.toJSON()` writes the
   * title text into `lastLayout`, which goes to `settings.json`: a workspace
   * saved in English carries the word *"Layers"* on disk and `fromJSON` puts it
   * straight back on the tab. **A drafter who switched to French and restarted
   * got a French menu bar, a French ribbon and English tabs, for ever.**
   *
   * That is the same freeze this seam has met twice — a string resolved once
   * and kept — but in a third place: not module load and not a component's
   * `useState` cache, but a FILE. It cannot be fixed by resolving later,
   * because the stale copy outlives the process.
   *
   * So the id is the identity and the title is derived from it here, on every
   * language change and after every restore. Whatever `lastLayout` happens to
   * hold is then irrelevant, which is the property worth having: old settings
   * files on drafters' machines already contain the wrong text.
   *
   * ⚠ Only `ACTIVITY_PANELS` ids. A drawing's tab carries its DOCUMENT name and
   * a viewport preset carries its own; overwriting those would rename a
   * drafter's file on screen.
   */
  const language = useLanguage();
  useEffect(() => {
    const tag = useSettingsStore.getState().drafting.language;
    const meta = languageMeta(tag);
    document.documentElement.lang = tag;
    document.documentElement.dir = meta.dir ?? "ltr";
    document.documentElement.dataset.script = meta.script ?? "latin";
  }, [language]);
  useEffect(() => {
    applySavedCustomOverlays();
  }, []);
  useEffect(() => {
    if (!dockApi) return;
    const retitle = () => {
      for (const panel of dockApi.panels) {
        if (panel.id === START_PANEL) {
          panel.api.setTitle(t("start.tab"));
          continue;
        }
        if (isActivityPanelId(panel.id)) {
          panel.api.setTitle(panelTitleById(panel.id));
          continue;
        }
        // ⚠⚠ The 3D panes were NOT re-derived, and their tabs froze in English.
        // `api.toJSON()` writes tab TEXT into `lastLayout` → `settings.json`, so
        // a 2×2 arranged in English kept "SW Isometric" on its tab for ever —
        // the same freeze the activity tabs had, in a place the fix did not
        // reach. Their id carries the QUADRANT, not the view, so the preset
        // comes from the params the pane was created with.
        // ⚠ The param is still called `initialView` and is no longer only the
        // initial one: since 2026-08-31 a preset click or a `VIEW` command writes
        // the pane's CURRENT view back to it (see the effect below), so this pass
        // re-derives the right label in the right language after a restore. The
        // name is kept because it is the key already in every drafter's stored
        // `lastLayout`; renaming it would drop the view from every saved four-up.
        const initial = (panel.params as { initialView?: PresetView } | undefined)?.initialView;
        if (panel.id.startsWith("view3d:") && initial) {
          panel.api.setTitle(presetLabel(initial));
        }
      }
    };
    retitle();
    // ⚠ `layout:changed` covers the restore paths — WSRESTORE, WSRESET and the
    // boot `fromJSON` all emit it — so a layout that arrives later than this
    // effect still gets its tabs re-derived rather than keeping the text that
    // was serialised beside it.
    return bus.on("layout:changed", retitle);
  }, [dockApi, language]);

  /**
   * A viewport pane REMEMBERS the view it was put on (&sect;16.18).
   *
   * ⚠⚠ **Until 2026-08-31 the tab lied.** Changing a quadrant's view from its own
   * preset buttons retitled nothing and wrote nothing back, so a pane showing
   * Top sat under a tab saying "Front", and a reload put it back to Front. The
   * comment on the retitle above recorded that as a known limitation; this is
   * the limitation being lifted rather than re-documented.
   *
   * ⚠ The param keeps the name `initialView`, which is now a misnomer, and that
   * is deliberate: it is the key already written into every `lastLayout` on
   * every drafter's machine, and §11.7's promise is that a stored arrangement
   * keeps working. Renaming it would silently drop the view from every existing
   * four-up. Read it as "the view this pane is on", whose FIRST value is the one
   * the arrangement gave it.
   *
   * ⚠ `updateParameters` is what puts it in `lastLayout` — dockview serialises
   * params, and the layout is saved on `onDidLayoutChange`. `setTitle` is
   * separate and immediate, because the retitle pass above only runs on a
   * language change or a layout event, and a drafter clicking Top wants the tab
   * to agree NOW.
   */
  useEffect(() => {
    if (!dockApi) return;
    return bus.on("view3d:preset", ({ view, paneId }) => {
      // ⚠⚠ BOTH DOORS. A widget click carries the pane's id; a COMMAND carries
      // none and `View3D.applyPreset` reads that as "every pane" — so `VIEW Top`
      // with the four-up open turns all three, and all three tabs have to
      // follow. Handling only the id'd case would have left the command door
      // retitling nothing, which is this very defect through the other opening.
      const panels = dockApi.panels.filter(
        (p) => p.id.startsWith("view3d:") && (paneId === undefined || p.id === paneId),
      );
      for (const panel of panels) {
        panel.api.updateParameters({ ...(panel.params ?? {}), initialView: view });
        panel.api.setTitle(presetLabel(view));
      }
      // ⚠⚠ WITHOUT THIS THE TAB IS RIGHT AND THE FILE IS WRONG. `lastLayout` is
      // written by the debounced listener on Draft's OWN `layout:changed` event,
      // and dockview does not raise a layout change for a parameter update — so
      // the retitle above was visibly correct while `settings.json` still held
      // the old view, and a reload put the pane back. Caught by reloading rather
      // than by looking at the tab, which had already told me it worked.
      if (panels.length) bus.emit("layout:changed", undefined);
    });
  }, [dockApi]);

  /**
   * A document's pane remembers whether it is showing 2D or 3D (&sect;16.5).
   *
   * ⚠ The panel's PARAMS, for the same reason the viewport view above uses them:
   * dockview serialises params into `lastLayout`, so the mode survives a restart
   * without a settings field, a settings row or a command — and it is per
   * DOCUMENT, so two open drawings can be in different modes.
   *
   * ⚠⚠ And the same `layout:changed` emit, for the same reason: dockview raises
   * no layout change for a parameter update, so without it the pane would swap
   * on screen and `settings.json` would still say 2D. That defect was found by
   * reloading, an hour before this was written; it is not a guess.
   */
  useEffect(() => {
    if (!dockApi) return;
    return bus.on("pane:mode", ({ documentId, mode }) => {
      const panel = dockApi.getPanel(documentId);
      if (!panel) return;
      // ⚠ `toggle` resolved HERE because the current mode is in the panel's
      // params, which only the shell can read — see the note on the event.
      const stored = (panel.params as { mode?: string } | undefined)?.mode;
      const current =
        stored === "3d" ||
        stored === "graph" ||
        stored === "sheets" ||
        stored === "specs" ||
        stored === "schedules" ||
        stored === "cam" ||
        stored === "render" ||
        stored === "coordination" ||
        stored === "site" ||
        stored === "millwork" ||
        stored === "mep"
          ? stored
          : "2d";
      // ⚠ `3D` toggles between 2D and 3D and NEVER lands in graph mode — the
      // command is named for the pair it swaps. From graph mode it goes to 2D,
      // so the toggle a drafter already knows is always a way OUT rather than a
      // no-op they cannot explain.
      const next = mode === "toggle" ? (current === "2d" ? "3d" : "2d") : mode;
      const doc = documents().find((d) => d.drawing.id === documentId);
      if (next === "3d" && doc && doc.drawing.activeSpace !== MODEL_SPACE) {
        if (current !== "2d") {
          panel.api.updateParameters({ ...(panel.params ?? {}), mode: "2d" });
          bus.emit("layout:changed", undefined);
        }
        const res = togglePaperSpaceViewport3d(doc.drawing);
        bus.emit("cli:output", { text: res.message, kind: res.changed ? "info" : "error" });
        return;
      }
      if (
        next === "sheets" ||
        next === "specs" ||
        next === "schedules" ||
        next === "cam" ||
        next === "render" ||
        next === "coordination" ||
        next === "site" ||
        next === "millwork" ||
        next === "mep"
      ) {
        const split = dockApi.getPanel(SPLIT_3D_PANEL_ID);
        if (split) split.api.close();
      }
      panel.api.updateParameters({ ...(panel.params ?? {}), mode: next });
      bus.emit("layout:changed", undefined);
    });
  }, [dockApi]);
  useEffect(() => {
    if (!dockApi) return;
    return bus.on("pane:split3d", ({ documentId, action }) => {
      const existing = dockApi.getPanel(SPLIT_3D_PANEL_ID);
      if (action === "close") {
        if (existing) existing.api.close();
        return;
      }
      if (action === "toggle" && existing) {
        existing.api.close();
        return;
      }
      if (existing) return;
      const hostPanel = dockApi.getPanel(documentId);
      if (!hostPanel) return;
      dockApi.addPanel({
        id: SPLIT_3D_PANEL_ID,
        component: "view3d",
        title: presetLabel("se"),
        params: { paneId: SPLIT_3D_PANEL_ID, initialView: "se" },
        position: { referencePanel: documentId, direction: "right" },
      });
    });
  }, [dockApi]);
  /** §11.1's Settings modal. The SETTINGS command asks; the shell owns it. */
  const plotPreview = usePlotPreview();
  const modelPlot = useModelPlot();
  /**
   * PUBLISH's window (added 2026-10-06). ⚠ The listener IS the window route:
   * `publishCommand` asks `bus.hasListeners("publish:open")`, so a headless
   * run with no shell takes the typed route instead.
   */
  const [publishOpen, setPublishOpen] = useState(false);
  useEffect(() => bus.on("publish:open", () => setPublishOpen(true)), []);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sunVisualOpen, setSunVisualOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [dimStyleOpen, setDimStyleOpen] = useState(false);
  const [textStyleOpen, setTextStyleOpen] = useState(false);
  const [hatchDialogOpen, setHatchDialogOpen] = useState(false);
  const [arrayDialogOpen, setArrayDialogOpen] = useState(false);
  const [helpDialog, setHelpDialog] = useState<HelpDialogKind | null>(null);
  /** `updates.md` §5's update panel. Opened by the drafter, never by a check. */
  const [updateOpen, setUpdateOpen] = useState(false);
  /**
   * Which group the next OPEN should land on, or undefined for "wherever it was".
   *
   * A counter travels with it so that opening on the SAME group twice in a row
   * still moves the panel: without one, a drafter who wandered to Interface and
   * typed DS again would be told nothing changed.
   */
  const [settingsGroup, setSettingsGroup] = useState<{ group: string; at: number } | undefined>();

  /**
   * The right-click menu for a dockview TAB — a document's, or a panel's.
   *
   * ⚠⚠ **Through dockview's own `getTabContextMenuItems`, which returns `[]` so
   * dockview shows nothing and Draft renders its OWN `ContextMenu`.** The other
   * two routes were both worse: a custom `tabComponents` means reproducing the
   * title, the dirty dot and the ✕ by hand, and a DOM listener on `.dv-tab`
   * means mapping an element back to a panel by walking the tree. This hands the
   * panel over already identified, and it is a typed public API rather than a
   * bet on dockview's markup.
   *
   * ⚠ `documentId` is what tells the two apart — a drawing panel carries one in
   * its params and a §11.4 panel does not.
   */
  const [tabMenu, setTabMenu] = useState<{
    x: number;
    y: number;
    /** Absent for the EMPTY part of a tab row (fix/122) — the group's rows alone. */
    panelId?: string;
    documentId?: string;
  } | null>(null);

  /** The live dockview api. A ref, for the reason spelled out below. */
  const apiRef = useRef<DockviewApi | null>(null);
  /**
   * The document-panel reconciler, held so WSRESET can call it.
   *
   * ⚠ **A ref rather than lifting the function out**, because it closes over
   * nothing but the api ref and the store — and a reset that re-implemented
   * "add a panel per open document" would be the second copy of the rule this
   * whole restructure existed to remove. `buildDefaultLayout` gives the ACTIVE
   * document a panel; every other open drawing needs one too, and only one
   * place knows how to make them.
   */
  const syncDocumentPanels = useRef<(() => void) | null>(null);
  /**
   * True while the SHELL is rearranging panels rather than the drafter.
   *
   * ⚠⚠ **Found by driving WSRESET, and it destroyed work.** `api.clear()` and
   * `fromJSON` both remove every panel, and `onDidRemovePanel` cannot tell that
   * from a drafter clicking a tab's ×. So resetting the workspace CLOSED both
   * open drawings — disposing their sessions and releasing their undo stacks —
   * and the last-tab policy then handed back an empty `Drawing3`. A drafter
   * would have lost two drawings to a command that only claims to move panels.
   *
   * ⚠ **A flag rather than unsubscribing**, because the removals arrive
   * synchronously inside `clear()`: there is no gap to unsubscribe in, and a
   * handler that has to distinguish two callers is exactly what a flag is for.
   */
  const rearranging = useRef(false);

  /**
   * §11.4's side widths (decided 2026-09-29): a side panel opens at its floor, or at
   * the width the drafter dragged it to — and STAYS there when the window changes.
   * The rules are in `shell/sideWidths.ts`; this is the measuring and the one call.
   *
   * ⛔ `dockview` rescales every column proportionally on any container resize and
   * offers no switch for it, so a width set once at build time does not hold —
   * measured: 432 at 1000 px became 790 at 1800. Hence a RE-APPLY on every event
   * that can have rescaled or re-fronted a column, coalesced to one frame.
   */
  const dockHostRef = useRef<HTMLDivElement | null>(null);
  const sashDragging = useRef(false);
  const sideFrame = useRef(0);
  const measureGroups = useCallback((api: DockviewApi) => {
    // Grid groups only: a FLOATING or popped-out group has its own size, which is
    // not a column and is not the dock's to set.
    const groups = api.groups.filter((g) => g.api.location.type === "grid");
    const boxes: GroupBox[] = groups.map((g) => {
      const r = g.element.getBoundingClientRect();
      return {
        left: r.left,
        top: r.top,
        width: r.width,
        height: r.height,
        panelIds: g.panels.map((p) => p.id),
        activeId: g.activePanel?.id,
      };
    });
    return { groups, boxes };
  }, []);
  const scheduleSideWidths = useCallback(() => {
    cancelAnimationFrame(sideFrame.current);
    sideFrame.current = requestAnimationFrame(() => {
      const api = apiRef.current;
      // ⚠ Never mid-drag: the drafter is choosing a width, and the pointer-up
      // records it (below) before anything re-applies.
      if (!api || sashDragging.current) return;
      const { groups, boxes } = measureGroups(api);
      const remembered = useSettingsStore.getState().drafting.panelWidths;
      for (const col of sideColumns(boxes, remembered)) {
        if (Math.abs(col.width - col.target) < 1) continue;
        // One group resizes the whole column: dockview hands a width change on a
        // stacked group up to the branch that holds it.
        groups[col.members[0]!]!.api.setSize({ width: col.target });
      }
    });
  }, [measureGroups]);

  useEffect(() => {
    const host = dockHostRef.current;
    if (!host) return;
    /**
     * A DRAG on the dock's splitter is the drafter choosing a width, so it is
     * recorded per panel (`recordDrag`) and becomes the width that panel opens at.
     *
     * ⚠ On the DOM rather than a dockview event, because dockview has no public
     * "sash moved" event — its sash-end fires `onDidLayoutChange`, which also fires
     * for adds, removes, activations and restores, and none of those are a choice
     * of width. A pointer that went down ON a sash is the one unambiguous signal.
     *
     * ⚠⚠ **It also saves `lastLayout`, which a splitter drag never did.**
     * `layout:changed` was emitted for adds, removes and activations only, so a
     * dragged column survived a reload only if something else happened to be
     * clicked afterwards.
     */
    let before: GroupBox[] | null = null;
    const onUp = () => {
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
      requestAnimationFrame(() => {
        sashDragging.current = false;
        const api = apiRef.current;
        const was = before;
        before = null;
        if (!api || !was) return;
        const store = useSettingsStore.getState();
        const next = recordDrag(was, measureGroups(api).boxes, store.drafting.panelWidths);
        if (next !== store.drafting.panelWidths) store.setDrafting({ panelWidths: { ...next } });
        bus.emit("layout:changed", undefined);
      });
    };
    const onDown = (e: PointerEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      const api = apiRef.current;
      if (!api || !el?.closest(".dv-sash")) return;
      before = measureGroups(api).boxes;
      sashDragging.current = true;
      window.addEventListener("pointerup", onUp, true);
      window.addEventListener("pointercancel", onUp, true);
    };
    host.addEventListener("pointerdown", onDown, true);
    // A WIDTH change of the dock's area — window resize, maximise, the rail or a
    // side-docked ribbon toggling — is exactly when dockview rescales the columns.
    let lastWidth = host.clientWidth;
    const ro = new ResizeObserver(() => {
      if (host.clientWidth === lastWidth) return;
      lastWidth = host.clientWidth;
      scheduleSideWidths();
    });
    ro.observe(host);
    return () => {
      host.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
      ro.disconnect();
      cancelAnimationFrame(sideFrame.current);
    };
  }, [measureGroups, scheduleSideWidths]);

  /**
   * ⚠⚠ **The open documents ARE the dockview tab group.** A panel per drawing,
   * reconciled whenever the set changes, so `NEW` and `OPEN` put a tab in the
   * strip below the properties bar rather than in a second strip of our own.
   *
   * ⚠ **Reconciled rather than added at the call site**, because a document can
   * arrive from a command, a macro or a restored session, and a shell that
   * added the panel in `NEW` would need the same line in every other door.
   */
  useEffect(() => {
    /**
     * ⚠⚠ **The rules live in `shell/documentArea.ts`** (`reconcileDocumentPanels`)
     * so a real dockview can be driven through them in a test — the day a drawing
     * opened tabbed beside Properties (fix/108) no test could see a group.
     *
     * ⛔ A drawing's panel is NEVER added without a position (`documentPosition`):
     * onto another drawing, onto the start panel standing in for one, or a new
     * group at the LEFT — never "the active group", which is a side group as soon
     * as a restored layout holds no document panel this session knows.
     */
    const sync = () => {
      const api = apiRef.current;
      if (!api) return;
      reconcileDocumentPanels(
        api,
        documents().map((d) => ({ id: d.drawing.id, title: tabTitle(d.drawing) })),
        activeDocumentId(),
        t("start.tab"),
      );
    };
    sync();
    syncDocumentPanels.current = sync;
    const offStore = subscribeDocuments(sync);

    /**
     * ⚠ **Titles follow the drawing**, or a tab keeps the name the document had
     * when it opened: saving an untitled drawing renames it, and a dirty dot has
     * to appear as soon as a drafter draws. Re-subscribed on every change so a
     * document that arrives later is watched too.
     */
    let offTitles: (() => void)[] = [];
    const retitle = () => {
      const api = apiRef.current;
      if (!api) return;
      for (const doc of documents()) {
        const panel = api.getPanel(doc.drawing.id);
        panel?.api.setTitle(tabTitle(doc.drawing));
      }
    };
    /**
     * ⚠⚠ **The window-close guard's one input.** `retitle` already runs on
     * exactly the changes that can make a drawing dirty — that is what the tab's
     * dot needs — so the flag Rust decides on is pushed from the same place
     * rather than from a second subscription that could drift from it.
     */
    const pushUnsaved = () => void setUnsaved(documents().some((d) => d.drawing.modified));
    const watch = () => {
      for (const off of offTitles) off();
      offTitles = documents().map((d) => d.drawing.subscribe(() => { retitle(); pushUnsaved(); }));
      retitle();
      pushUnsaved();
    };
    watch();
    const offWatch = subscribeDocuments(watch);
    /**
     * ⚠⚠ **A tab's title is set when its panel is ADDED, and at that moment the
     * drawing has no `filePath` yet** — `OPEN` mints the document, the reconciler
     * gives it a panel titled `DrawingN`, and only then is the file read. What
     * corrects it today is that `set filePath` happens to call `repaint()`, which
     * happens to be what `subscribe` listens to.
     *
     * That is a chain of three coincidences holding up every opened tab's name,
     * with nothing naming the dependency. `drawing:opened` is emitted at exactly
     * the moment the path is known, so retitling on it says the thing out loud
     * and survives anyone deciding that setting a path is not a repaint.
     *
     * ⚠ Belt AND braces on purpose: this does not replace the subscription, it
     * removes the subscription's monopoly. A tab was seen reading `Drawing2` for
     * a file that had opened, twice, and nobody could reproduce it once
     * the day's other fixes had landed.
     */
    const offOpened = bus.on("drawing:opened", retitle);

    return () => {
      offStore();
      offWatch();
      offOpened();
      for (const off of offTitles) off();
    };
  }, []);

  const prevModeRef = useRef<WorkspaceModeId | null>(null);
  const modePanelMemoryRef = useRef(new Map<WorkspaceModeId, string[]>());
  useEffect(() => {
    if (!dockApi) return;
    if (prevModeRef.current === null && activeMode === "drafting") {
      prevModeRef.current = activeMode;
      return;
    }
    rearranging.current = true;
    try {
      syncModePanels(dockApi, prevModeRef.current, activeMode, modePanelMemoryRef.current, (id) =>
        bus.emit("panel:show", id),
      );
      syncModeViewport({
        api: dockApi,
        drawing,
        prevMode: prevModeRef.current,
        nextMode: activeMode,
      });
    } finally {
      rearranging.current = false;
    }
    prevModeRef.current = activeMode;
  }, [dockApi, activeMode]);

  /**
   * The Sheet panel OPENS BY ITSELF on a sheet and HIDES in model space, and a
   * close on a sheet is remembered (decided 2026-10-06). The rules are in
   * `panels/sheetPanelAuto.ts`, tested without a dock; this is the dock and the
   * subscriptions that tell it which space the active drawing is in.
   *
   * ⚠ It OPENS through `panel:toggle` — the rail's own door — so the panel
   * lands where every reference panel lands, at the drafter's remembered width,
   * rather than through a second copy of that placement here.
   */
  useEffect(() => {
    const api = dockApi;
    if (!api) return;
    const sheetDef = ACTIVITY_PANELS.find((p) => p.id === "sheet");
    const auto = new SheetPanelAuto(
      {
        isOpen: () => api.getPanel("sheet") !== undefined,
        open: () => bus.emit("panel:toggle", "sheet"),
        close: () => api.getPanel("sheet")?.api.close(),
      },
      {
        get: () => useSettingsStore.getState().drafting.sheetPanelAuto,
        set: (on) => useSettingsStore.getState().setDrafting({ sheetPanelAuto: on }),
      },
      () => sheetDef !== undefined && isPanelEnabled(sheetDef),
    );
    const offAdd = api.onDidAddPanel((p) => {
      if (p.id === "sheet") auto.added(rearranging.current);
    });
    const offRemove = api.onDidRemovePanel((p) => {
      if (p.id === "sheet") auto.removed(rearranging.current);
    });
    let offDrawing: () => void = () => {};
    const check = () => {
      const doc = activeDocument();
      auto.spaceIs(doc !== null && doc.drawing.activeSpace !== MODEL_SPACE);
    };
    // Re-subscribed whenever the active document changes, so switching from a
    // drawing on a sheet to one in model space hides it too.
    const watch = () => {
      offDrawing();
      const doc = activeDocument();
      offDrawing = doc ? doc.drawing.subscribe(check) : () => {};
      check();
    };
    watch();
    const offDocs = subscribeDocuments(watch);
    return () => {
      offAdd.dispose();
      offRemove.dispose();
      offDocs();
      offDrawing();
    };
  }, [dockApi]);

  const onReady = useCallback(
    (event: DockviewReadyEvent) => {
      const api: DockviewApi = event.api;
      apiRef.current = api;
      setDockApi(api);

      // Nothing emitted `layout:changed` before this, and TWO surfaces were
      // already listening for it — the menu bar's rebuild and the activity
      // rail's open marker. Both were subscribed to an event that never fired,
      // which is invisible until the marker is simply always wrong.
      // SAVE has to write the layout a drafter is LOOKING at, and `lastLayout`
      // is 400 ms behind by design — a drag followed straight away by Ctrl+S
      // would store the arrangement from before the drag (spec.md §11.7).
      setLayoutSource(() => api.toJSON());

      api.onDidAddPanel(() => bus.emit("layout:changed", undefined));
      // §11.4's side widths: anything that can re-front, add, remove, move or
      // rebuild a column may have changed the width it should have.
      api.onDidAddPanel(scheduleSideWidths);
      api.onDidRemovePanel(scheduleSideWidths);
      api.onDidMovePanel(scheduleSideWidths);
      api.onDidActivePanelChange(scheduleSideWidths);
      api.onDidLayoutFromJSON(scheduleSideWidths);
      // ⛔ A strip that changes width keeps its ACTIVE tab on screen — dockview
      // scrolls to it only on activation (DRIVE ND1; `shell/activeTabVisible.ts`).
      keepActiveTabsVisible(api);
      api.onDidRemovePanel((panel) => {
        bus.emit("layout:changed", undefined);
        // ⚠ Closing a drawing's TAB closes the drawing. The store is the one
        // place that knows what that costs — it disposes the session and
        // releases the undo stack — so the panel does not do any of it here.
        // ⚠⚠ **Only when the DRAFTER closed it.** `clear()` and `fromJSON`
        // remove every panel to rebuild the grid, and a document closed by a
        // rearrangement is a drawing lost to a command that moves panels.
        if (rearranging.current) return;
        // ⚠ Closing the LAST tab does not empty the window: the store refills
        // it before it tells anyone, because `useActiveDocument()` is non-null
        // by contract and a single render with nothing active took the whole
        // tree down. The shell does not need a line for that — see
        // `closeDocument`.
        /**
         * ⚠⚠ **A REFUSED close has to put the tab BACK.** `onDidRemovePanel` is
         * a NOTIFICATION — dockview has already taken the panel out of the
         * strip by the time it arrives — so the store's veto on unsaved work
         * left the document alive and completely unreachable: no tab, no
         * canvas, and a command line talking to a drawing nobody could see.
         * **Found by driving the ✕, not by any test**; the veto itself was
         * correct and every unit test of it passed.
         *
         * ⚠ Reconciling is how it comes back, rather than a bespoke re-add:
         * `sync` already adds a panel for every open document, and a second
         * copy of that rule is what the reconciler exists to prevent.
         *
         * ⚠ In a MICROTASK, because dockview is still inside its own removal
         * when this fires and re-entering it synchronously to add a panel is
         * asking it to mutate a list it is walking.
         */
        if (panel.api.component === "drawing" && !closeDocument(panel.id)) {
          queueMicrotask(() => {
            syncDocumentPanels.current?.();
            apiRef.current?.getPanel(panel.id)?.api.setActive();
            /**
             * ⛔⛔ **AND THEN ASK, which this path never did.** The veto put the
             * tab back and echoed a refusal naming `CLOSE` — a command the
             * drafter would have to go and type. It was met after the WINDOW
             * ✕ was fixed, because the dialog was wired to the window event
             * alone: *a correct component, correctly wired, reached by one of
             * two doors.*
             *
             * ⚠ **After the restore, not before.** `onDidRemovePanel` is a
             * NOTIFICATION — dockview has already pulled the panel — so there
             * is no "before" to ask in. Suppressing the restore until an answer
             * arrives would avoid the blink, and would also mean holding a
             * document alive with no tab, which is the exact state the note
             * above records as "alive and completely unreachable". The blink
             * already happens today; the dialog is the part that was missing.
             */
            const still = documents().find((x) => x.drawing.id === panel.id)?.drawing;
            if (still?.modified) {
              setCloseAsk({
                kind: "tab",
                id: panel.id,
                names: [documentLabel(still)],
                notes: [still].flatMap((d) => unsavedBecause(d, documentLabel(d)) ?? []),
              });
            }
          });
        }
      });
      api.onDidActivePanelChange(() => {
        bus.emit("layout:changed", undefined);
        const panel = api.activePanel;
        // ⚠ Only a DRAWING panel changes which document is active. Clicking
        // Layers or Properties fronts a panel too, and treating that as a
        // document switch would make the active drawing follow the last thing
        // clicked anywhere in the shell.
        if (!rearranging.current && panel?.api.component === "drawing") setActiveDocument(panel.id);
      });

      /**
       * §11.7: restore the LAST layout, which is what makes the panels stable.
       * Every reload rebuilt the default before this and threw away any
       * arranging a drafter had done.
       *
       * **Restoring REPLACES the default build rather than following it**, and
       * getting that wrong took the whole app down: `fromJSON` into a dockview
       * that already has panels hits duplicate ids, throws, and React unmounts
       * the tree — a blank window with the error only in the console. Driving it
       * is the only reason that was found.
       *
       * A failed restore CLEARS before falling back, because `fromJSON` can fail
       * half-applied and leave a grid that throws on the next render. That is
       * §13.1's forward-compatibility rule applied to something that is not
       * geometry: a layout this build cannot read costs a drafter their
       * arrangement, never their session.
       */
      const saved = useSettingsStore.getState().drafting.lastLayout;
      if (isUsableLayout(saved)) {
        try {
          /**
           * ⛔⛔ **The document area is re-made for THIS session before dockview
           * reads it** (fix/108). The saved drawing panels belong to the session
           * that saved them; their group keeps its place holding the start panel,
           * and a layout already saved with a drawing tabbed in among the side
           * panels is HEALED here — see `withDocumentArea`.
           */
          api.fromJSON(
            withCurrentPanelConstraints(
              withDocumentArea(saved, documents().map((d) => d.drawing.id), t("start.tab")),
            ) as Parameters<typeof api.fromJSON>[0],
          );
          return;
        } catch {
          console.warn("Saved layout could not be restored; using the default.");
          api.clear();
        }
      }

      /**
       * ⚠⚠ **`documents()`, not `drawing`.** With nothing open, `drawing` is the
       * SHELL document (§11.9) — seeding a tab for it would put a drawing in the
       * strip that is never saved and never listed.
       */
      const first = documents()[0];
      buildDefaultLayout(
        api,
        first ? first.drawing.id : null,
        first ? tabTitle(first.drawing) : t("start.tab"),
      );
    },
    [drawing],
  );

  /**
   * The 3D pane is opened on demand, not at startup (spec.md §16.5): it costs a
   * WebGL context and a geometry upload, and a drafter working in 2D — which is
   * every drafter today — should pay for neither.
   *
   * Subscribed HERE rather than inside `onReady`, and through a ref. StrictMode
   * mounts, unmounts and remounts in development, so `onReady` runs twice: a
   * handler registered there closes over the FIRST dockview api, which by then
   * is disposed, and calling addPanel on it throws "Invalid grid element". A ref
   * plus a cleaned-up effect always reaches the live api and leaves no
   * duplicate listener behind.
   */
  useEffect(() => {
    /**
     * ⚠ **`3D` no longer adds a TAB.** It used to open a dockview panel `within`
     * the drawing's group, which was fine while that group held one drawing and
     * wrong once it held the open DOCUMENTS — a strip mixing "Drawing1",
     * "stair core" and "3D" asks a drafter to tell a document from a view of
     * one. `Corner3D` listens for the same event and floats over the drawing it
     * belongs to; nothing here needs to know it exists.
     */
  }, []);

  /**
   * §16.18's viewport configurations.
   *
   * The three elevation/isometric panes are ordinary dockview panels, arranged
   * rather than owned — so a drafter can drag them afterwards, and `VPORTS 1`
   * means "close the three" rather than "restore a layout".
   *
   * The DRAWING pane is never created or destroyed here: it is the Top view
   * (§16.1) and the only pane §5–§8 can draw in, so a configuration that could
   * close it would be a configuration that turns the product off.
   */
  useEffect(
    () =>
      bus.on("vports:apply", ({ count, arrangement, onlyIfOpen }) => {
        const api = apiRef.current;
        if (!api) return;
        const extras = EXTRA_PANES.map((id) => api.getPanel(id));
        const anyOpen = extras.some(Boolean);
        if (onlyIfOpen && !anyOpen) return;

        for (const p of extras) p?.api.close();
        if (count === 1) return;

        // A true 2×2 needs each pane placed against the RIGHT NEIGHBOUR, not all
        // three against the drawing pane — dockview splits relative to a
        // reference, so referencing the same panel three times nests them into a
        // column beside it instead of forming a grid. Driving it showed exactly
        // that: two elevations stacked on the left and one full-height isometric.
        const layout = vportLayout(arrangement);
        const home = (Object.keys(layout) as Quadrant[]).find((q) => layout[q] === "drawing")!;
        const beside = flipColumn(home);
        const under = flipRow(home);
        const diagonal = flipRow(beside);

        const add = (q: Quadrant, ref: string, direction: "left" | "right" | "above" | "below") => {
          const view = layout[q] as PresetView;
          const id = `view3d:${q}`;
          api.addPanel({
            id,
            component: "view3d",
            title: presetLabel(view),
            params: { paneId: id, initialView: view },
            position: { referencePanel: ref, direction },
          });
          return id;
        };

        // 1. The pane sharing the drawing pane's ROW splits it sideways.
        const besideId = add(beside, drawing.id, home.endsWith("Left") ? "right" : "left");
        // 2. The pane sharing its COLUMN splits it vertically.
        add(under, drawing.id, home.startsWith("top") ? "below" : "above");
        // 3. The far corner splits the pane BESIDE, not the drawing pane — this
        //    is the one that makes it a grid rather than a column.
        add(diagonal, besideId, home.startsWith("top") ? "below" : "above");
      }),
    [drawing],
  );

  /**
   * §16.18: pointing at an ORTHOGRAPHIC pane sets the construction plane to the
   * plane it looks at, so drawing there does what it looks like it does.
   *
   * Through `Drawing.setUcs`, which is not an undoable step — a frame that
   * pushed a step every time the pointer crossed a pane would fill the undo
   * stack with things nobody did. An ISOMETRIC pane implies no plane and leaves
   * the frame alone, which is why `ucsForPane` returns null rather than guessing.
   */
  useEffect(
    () =>
      bus.on("vports:active", (paneId) => {
        const q = paneId.startsWith("view3d:") ? (paneId.slice(7) as Quadrant) : null;
        if (!q) return;
        const arrangement = useSettingsStore.getState().drafting.vportArrangement;
        const view = vportLayout(arrangement)[q];
        const ucs = ucsForPane(view);
        if (ucs) drawing.setUcs(ucs);
      }),
    [drawing],
  );

  // Built once and placed once, so the four slots below cannot drift into four
  // slightly different ribbons.
  const ribbon = drafting.showRibbon ? (
    <Ribbon
      session={session}
      trailing={modeBarHost === "ribbon" ? <WorkspaceModeBar /> : undefined}
    />
  ) : null;
  // §11.6's properties bar, built once and placed into one of four slots below —
  // the same shape as `ribbon` directly above, and for the same reason.
  // ⚠ The SESSION travels with it since §11.6c: the running command decides
  //   which controls its second row offers.
  const propBar =
    drafting.showPropertiesBar && (showCurrentBarForMode(activeMode) || drawing.selected.size > 0) ? (
      <PropertiesBar drawing={drawing} session={session} />
    ) : null;

  /**
   * §10.5's dock is a MOVE, and a move re-mounts the input — so the drafter's
   * cursor lands on `document.body` and the next thing they type goes nowhere
   * until §10.1's capture catches a printable key.
   *
   * Found by driving: after `CMDDOCK Floating` the caret was simply gone. The
   * command they ran to move it was typed AT it, so having it lose focus as a
   * result is the one outcome nobody would predict.
   */
  useEffect(() => {
    inputRef.current?.focus();
  }, [drafting.commandLineDock]);

  /**
   * ⚠⚠ **A PROMPT PUTS THE CARET WHERE ITS ANSWER IS TYPED.**
   *
   * §10.1's capture only forwards keys of length one, so after anything that
   * takes focus away — a dialog closing is the common one — the caret sits on
   * `document.body` and **Enter does nothing**. Found by driving `VOPEN`: the
   * chooser closed, "Open at which version <revised stair core>" appeared, and
   * pressing Enter to take the default was silently ignored. Typing a letter
   * "fixed" it, which is why this survives casual use — the drafters who would
   * notice are the ones who accept a default, which is most of them.
   *
   * ⚠ **Not a wider key capture.** Forwarding Enter through the window handler
   * cannot work: focusing an input does not re-deliver the keystroke that is
   * already in flight. The caret has to be there BEFORE the key, which is what
   * the arrival of a prompt is the signal for.
   *
   * ⚠ **Yields to a field the drafter is already in** — the same rule §10.1's
   * capture follows, from the same function, so a prompt echoing while somebody
   * renames a layer cannot yank them out of the box mid-word.
   */
  useEffect(() => {
    if (!prompt || editingElsewhere()) return;
    inputRef.current?.focus();
    // ⚠ `promptSeq`, not `prompt`. A command that loops asks the same question
    // repeatedly and the string never changes; depending on the text meant the
    // caret was restored for the FIRST point of a LINE and never again.
  }, [prompt, promptSeq]);

  const commandLine = (
    <CommandLine
      session={session}
      log={log}
      prompt={prompt}
      busy={busy}
      onSubmit={submit}
      onCancel={() => session.cancel()}
      inputRef={inputRef}
    />
  );

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        // 100% (chaining from #root, which tokens.css pins to 100%) rather than
        // 100vh — vh units disagree with the real client area inside a Tauri
        // window with custom chrome, and leave a scrollbar-sized overflow.
        height: "100%",
        background: "var(--bg-app)",
        color: "var(--text)",
        font: "13px/1.4 system-ui, -apple-system, Segoe UI, sans-serif",
      }}
    >
      {/*
        ⛔ fix/124: the activity bar's place (`activityBarPosition`). Top: a row centred
        in the menu bar — or, with the menu bar hidden, in a strip of the menu bar's
        height of its own, because the drafter chose Top and the rail is the only door
        to a closed panel. Bottom: centred in the status bar. Left / Right: the strip.
      */}
      {drafting.showMenuBar ? (
        <MenuBar
          session={session}
          middle={railAt === "menubar" ? railRow : undefined}
          trailing={modeBarHost === "menubar" ? <WorkspaceModeBar /> : undefined}
        />
      ) : railAt === "strip" || modeBarHost === "menubar" ? (
        <div className="menubar rail-strip">
          {railAt === "strip" ? railRow : <span className="menubar-spacer" />}
          {modeBarHost === "menubar" && <WorkspaceModeBar />}
        </div>
      ) : null}
      {/*
        ⚠ Rendered in `Workspace` because the listener that opens it is here.
        Putting the state in one component and the dialog in another is what the
        first attempt did, and `tsc` said so immediately.
      */}
      {closeAsk && (
        <UnsavedCloseDialog
          names={closeAsk.names}
          notes={closeAsk.notes}
          onChoose={(choice) => {
            setCloseAsk(null);
            const ask = closeAsk;
            void performCloseChoice(choice, {
              /**
               * ⚠ A window close is about EVERY unsaved document; a tab ✕ is
               * about the one whose ✕ was clicked. `performCloseChoice` takes
               * the list, so the same tested function serves both.
               */
              unsaved:
                ask.kind === "tab"
                  ? documents()
                      .map((d) => d.drawing)
                      .filter((d) => d.id === ask.id && d.modified)
                  : documents()
                      .map((d) => d.drawing)
                      .filter((d) => d.modified),
              /**
               * ⚠ Runs the real `SAVE` on that document's own session, so a
               * never-saved drawing gets its file picker and every rule SAVE
               * already enforces applies unchanged.
               *
               * ⚠⚠ **Success is read from `modified`, not from a return value.**
               * `session.run` reports a refusal, not whether bytes reached
               * disk — and `modified` means exactly *"the bytes a save would
               * write have changed"*, which is what a save clears. A cancelled
               * picker leaves it set, which is the answer this needs.
               */
              saveEach: async (d) => {
                const doc = documents().find((x) => x.drawing === d);
                if (!doc) return false;
                await doc.session.run(saveCommand);
                return !d.modified;
              },
              authorise:
                ask.kind === "tab"
                  ? tabAuthoriser(allowDiscard, ask.id)
                  : windowAuthoriser(allowQuit, allowNextClose),
              reissue:
                ask.kind === "tab"
                  ? async () => {
                      // ⚠ The tab was RESTORED by the veto, so closing it again
                      // needs the reconciler to take the panel back out — which
                      // it does: `sync` removes any panel with no open document.
                      closeDocument(ask.id);
                      syncDocumentPanels.current?.();
                    }
                  : async () => {
                      // ⛔ A RETURN, not a `desktopOnly()` throw, and the
                      //   difference is the honest one: a browser tab has no OS
                      //   window to close, so there is nothing to refuse. This
                      //   branch only runs when a WINDOW close was vetoed and
                      //   re-issued — which a browser build cannot reach, since
                      //   the tab path above is the one it takes. Throwing here
                      //   would turn "nothing to do" into an error dialog.
                      if (!hasTauri()) return;
                      const { getCurrentWindow } = await import("@tauri-apps/api/window");
                      await getCurrentWindow().close();
                    },
            });
          }}
        />
      )}
      {/* §11.3's docking. The ribbon renders in ONE of four slots, and the two
          side docks sit inside the row below rather than above it — a ribbon
          down the left of the whole window would put a strip of drawing tools
          beside the command line and the status bar, which it does not
          govern. */}
      {/*
        §11.6's docking. The bar renders in ONE of four slots, exactly as the
        ribbon above does, and the two SIDE docks sit inside the row below rather
        than above it — a bar down the left of the window must not push the rail,
        the sheet tabs and the status bar inward.

        ⚠ `propBar` is built ONCE and placed, rather than written out four times:
        four copies would be four chances for one of them to drift, and React
        would remount the bar on every dock change either way.
      */}
      {/*
        ⛔ fix/112: each edge's bars in ONE order, from the window's edge inward —
        the ribbon, the properties bar, then the toolbars docked there
        (`EDGE_STACK`) — and the drawing shrinks to make room, never covered.
      */}
      <EdgeBars
        edge="top"
        parts={{
          ribbon: ribbon && drafting.ribbonDock === "top" ? ribbon : null,
          propbar: propBar && drafting.propertiesBarDock === "top" ? propBar : null,
          toolbars: <ToolbarEdge session={session} edge="top" />,
        }}
      />
      {/* The rail sits BESIDE the dock rather than above it, because it launches
          panels into that dock — a rail that spanned the window would imply it
          governs the command line and the status bar too. */}
      {/*
        §10.5's three positions, from ONE element. Rendered where the setting
        says rather than three times conditionally: a second copy would have its
        own input, its own focus and its own history index, and the two would
        disagree the moment anything was typed into one of them.
      */}
      {drafting.commandLineDock === "top" && commandLine}
      <div style={{ flex: 1, minHeight: 0, display: "flex" }}>
        {railAt === "left" && <ActivityBar api={dockApi} session={session} />}
        <EdgeBars
          edge="left"
          parts={{
            ribbon: ribbon && drafting.ribbonDock === "left" ? ribbon : null,
            propbar: propBar && drafting.propertiesBarDock === "left" ? propBar : null,
            toolbars: <ToolbarEdge session={session} edge="left" />,
          }}
        />
        {/*
          `position: relative` is what the FLOATING command line is positioned
          against, and this wrapper is the right ancestor for it: it is the area
          the drawing occupies, so "overlays the canvas" means over the drawing
          and not over the ribbon or the status bar.

          ⚠ It has to be THIS div rather than dockview's own content container,
          which is `position: static` — the trap the Tool palette hit, where
          `inset: 0` escaped all the way out to the groupview including its tab
          bar.
        */}
        <div ref={dockHostRef}
          style={{ flex: 1, minWidth: 0, position: "relative" }}
          /*
            ⛔⛔ fix/122 — the owner right-clicked the EMPTY part of a panel
            group's tab row and got nothing: dockview reports a right-click on a
            TAB (`getTabContextMenuItems`, below) and on nothing else in its
            header. So the row itself is answered here, with the panel group's
            rows. A tab is left to dockview's route; anything already claimed
            (`defaultPrevented` — a panel's own menu, `PanelFrame`) is left alone.
          */
          onContextMenu={dockHostContextMenu(setTabMenu)}
        >
        <DockviewReact
          className="dockroot dockview-theme-abyss"
          components={framedComponents}
          onReady={onReady}
          /**
           * ⚠ Returning `[]` SUPPRESSES dockview's own popup — its documented
           * meaning for this option — so the menu a drafter sees is the same
           * `ContextMenu` the canvas, the sheet tabs, the ribbon and the panels
           * all use. Two menu widgets in one app is the thing this avoids.
           */
          getTabContextMenuItems={(p) => {
            const documentId = (p.panel.params as { documentId?: string } | undefined)
              ?.documentId;
            setTabMenu({
              x: p.event.clientX,
              y: p.event.clientY,
              panelId: p.panel.id,
              ...(documentId ? { documentId } : {}),
            });
            return [];
          }}
        />
        {/* fix/114: floating TOOLBARS, over the drawing area and only it. */}
        <FloatingToolbars session={session} />
        {drafting.commandLineDock === "floating" && commandLine}
        </div>
        <EdgeBars
          edge="right"
          parts={{
            toolbars: <ToolbarEdge session={session} edge="right" />,
            propbar: propBar && drafting.propertiesBarDock === "right" ? propBar : null,
            ribbon: ribbon && drafting.ribbonDock === "right" ? ribbon : null,
          }}
        />
        {/* fix/124: Right — outermost on its side, as Left is on its. */}
        {railAt === "right" && <ActivityBar api={dockApi} session={session} />}
      </div>
      <EdgeBars
        edge="bottom"
        parts={{
          toolbars: <ToolbarEdge session={session} edge="bottom" />,
          propbar: propBar && drafting.propertiesBarDock === "bottom" ? propBar : null,
          ribbon: ribbon && drafting.ribbonDock === "bottom" ? ribbon : null,
        }}
      />
      {drafting.commandLineDock === "bottom" && commandLine}
      {tabMenu &&
        (() => {
          /**
           * ⚠ Built at RENDER time, not when the menu opened: a document that
           * has been saved since shows its new path, and the item list is a
           * pure function of the tab.
           */
          /**
           * ⛔⛔ fix/122: a PANEL's tab — and the empty part of any tab row
           * (`panelId` absent) — carries the panel group's rows: the panel's own
           * commands FIRST, unchanged, then Close / Position / every panel / the
           * toolbars / Reset workspace (`panelGroupMenu.tsx`). A drawing's tab
           * keeps its document menu.
           */
          const items = tabMenuItems(tabMenu, apiRef.current, session);
          /**
           * ⚠⚠ **NOTHING AT ALL when there is nothing to say** — the rule the
           * canvas menu already follows. ~~Properties is deliberately silent
           * (every row is a field), so its tab must not pop an empty box.~~
           * fix/122: every panel's tab now has the group's rows (Properties'
           * own BODY rows stay silent — its fields keep the native menu), so
           * this is reached only before dockview is ready.
           */
          if (items.length === 0) return null;
          return (
            <ContextMenu
              x={tabMenu.x}
              y={tabMenu.y}
              items={items}
              onClose={() => setTabMenu(null)}
            />
          );
        })()}
      <StatusBar drawing={drawing} session={session} middle={railAt === "statusbar" ? railRow : undefined} />
      {/*
        ⚠ `returnFocus` is where the keyboard goes when the dialog closes and whatever opened it
        has gone. Help ▸ About is a MENU ROW, unmounted with its menu by the time the dialog
        closes. (A typed `ABOUT` needs no fallback: the command line it was typed at is still
        there.) Draft's keyboard home is the command line, the same place a prompt's arrival
        puts the caret.
      */}
      {helpDialog && (
        <Suspense fallback={null}>
          <HelpDialog
            kind={helpDialog}
            host={draftHost}
            onClose={() => setHelpDialog(null)}
            returnFocus={() => inputRef.current}
          />
        </Suspense>
      )}
      {updateOpen && <UpdatePanel onClose={() => setUpdateOpen(false)} />}
      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsPanel
            open={settingsOpen}
            openGroup={settingsGroup}
            onClose={() => setSettingsOpen(false)}
            session={session}
          />
        </Suspense>
      )}
      <BlockEditBanner drawing={drawing} session={session} />
      {(documentKindOf(drawing) === "ambd" || Boolean(getBimCanvasHooks()?.isFamilyEditTab?.(drawing.id))) && (
        <Suspense fallback={null}>
          <LazyBimViewportChrome drawing={drawing} session={session} />
        </Suspense>
      )}
      {sunVisualOpen && (
        <Suspense fallback={null}>
          <SunVisualDialog open={sunVisualOpen} session={session} onClose={() => setSunVisualOpen(false)} />
        </Suspense>
      )}
      {shortcutsOpen && (
        <Suspense fallback={null}>
          <ShortcutsCheatSheetModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
        </Suspense>
      )}
      {dimStyleOpen && (
        <Suspense fallback={null}>
          <DimStyleDialog
            open={dimStyleOpen}
            drawing={drawing}
            session={session}
            onClose={() => setDimStyleOpen(false)}
          />
        </Suspense>
      )}
      {textStyleOpen && (
        <Suspense fallback={null}>
          <TextStyleDialog
            open={textStyleOpen}
            drawing={drawing}
            session={session}
            onClose={() => setTextStyleOpen(false)}
          />
        </Suspense>
      )}
      {hatchDialogOpen && (
        <Suspense fallback={null}>
          <HatchDialog
            open={hatchDialogOpen}
            drawing={drawing}
            session={session}
            onClose={() => setHatchDialogOpen(false)}
          />
        </Suspense>
      )}
      {arrayDialogOpen && (
        <Suspense fallback={null}>
          <ArrayDialog
            open={arrayDialogOpen}
            drawing={drawing}
            session={session}
            onClose={() => setArrayDialogOpen(false)}
          />
        </Suspense>
      )}
      {/*
        §14 gap 4's plot preview. A MODAL beside Settings rather than a §11.4
        panel: §11.4's inventory is things worth keeping open, and a preview is
        the look taken at the moment of issue.
      */}
      {plotPreview.open && (
        <Suspense fallback={null}>
          <PlotPreview
            open={plotPreview.open}
            drawing={drawing}
            layoutId={plotPreview.layoutId}
            ink={plotPreview.ink}
            window={plotPreview.window}
            outPath={plotPreview.outPath}
            onClose={plotPreview.close}
          />
        </Suspense>
      )}
      {/*
        The plot dialog's MODEL surface (added 2026-10-06) — PLOT in model space
        opens this rather than the sheet dialog. Its "Pick window" runs PLOT
        again, which takes two corners on the drawing while this hides.
      */}
      {modelPlot.open && (
        <Suspense fallback={null}>
          <ModelPlotDialog
            open={modelPlot.open}
            drawing={drawing}
            ink={modelPlot.ink}
            outPath={modelPlot.outPath}
            onPickWindow={async () => {
              const def = registry.get("layout.plot");
              // `session.run` never rejects (sessionRunNeverRejects.test.ts).
              if (def) await session.run(def);
            }}
            onClose={modelPlot.close}
          />
        </Suspense>
      )}
      {publishOpen && (
        <Suspense fallback={null}>
          <PublishWindow drawing={drawing} onClose={() => setPublishOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}

/**
 * The window — a workspace when a drawing is open, a start screen when none is
 * (decided 2026-09-02: *there should be a state where no drawing is
 * open*).
 *
 * ⚠⚠ **This outer half exists so the store can publish an EMPTY window.** The
 * store used to conjure a fresh drawing rather than ever go to zero, because
 * every `useActiveDocument()` is non-null by contract and one render with
 * nothing active took the whole tree down. That was a fix for a shell problem
 * applied in the store. The shell's answer is this split: `Workspace` holds
 * every one of those calls and is simply **not mounted** when nothing is open,
 * so the contract holds by construction rather than by refilling.
 *
 * ⚠⚠ **What lives out here is what must OUTLIVE the last drawing**, and the list
 * is short and load-bearing:
 *
 * - **The document factory.** `NEW` and `OPEN` go through `serveDocuments`, so a
 *   factory mounted inside `Workspace` would be unserved exactly when the start
 *   screen needs it — the window would empty and never fill again.
 * - **The prompt, busy and sequence state**, because `buildDocument` closes over
 *   their setters. They are passed down rather than read here: `Workspace` is
 *   the only thing that displays them.
 * - **`NewFileDialog`**, which is how the start screen's New button finishes its
 *   work. A dialog mounted inside the workspace would open behind nothing at all.
 * - **`TooltipLayer`**, for the same reason it was mounted once to begin with.
 *
 * ⛔ **`FileDialog` is NOT here any more — it is one level further out, in
 * `AppRoot`, beside the licence gate** (decided 2026-10-07: the chooser sits above
 * the gate). The gate does not render this component until the agreement is
 * accepted, so a chooser mounted here did not exist on first run and the gate's
 * "Save a copy…" did nothing at all. `AppRoot` says why it lives there.
 *
 * ⚠ **The first drawing is still made at startup.** The complaint was about
 * CLOSING, and a start screen on launch is a separate decision — Draft opens
 * onto a blank sheet as every CAD tool does, and reaches the start screen by
 * being emptied.
 */
export default function App() {
  const [prompt, setPrompt] = useState("");
  /**
   * Bumped on EVERY prompt arrival, including one whose text is identical.
   *
   * ⚠⚠ **A LOOPING COMMAND RE-ASKS THE SAME QUESTION, and string state cannot
   * see that.** `LINE` prompts "Specify next point or" on every iteration, so
   * `setPrompt` wrote the value it already held, React bailed out, and the
   * refocus effect never ran again after the first segment. Clicking a point
   * blurs the command line — the canvas only calls `preventDefault` for the
   * MIDDLE button — so from the second point onwards the caret sat on
   * `document.body` and **Enter did nothing**, which is exactly the failure that
   * effect was written to fix and could not see.
   */
  const [promptSeq, setPromptSeq] = useState(0);
  const [busy, setBusy] = useState(false);

  /**
   * Build a document — a drawing and the session bound to it.
   *
   * ⚠ **The pair is the unit** (`state/documents.ts`): the session owns §18's
   * log and is constructed around one drawing, so a shell that kept a list of
   * drawings and one session would write every document's history into the
   * first one's log.
   *
   * ⚠ **The formatter reads the units at CALL time**, so a units change is
   * picked up without re-creating the drawing — the engine stays free of UI
   * state (`plan.md` §3.2).
   *
   * ⚠⚠ **THIS drawing's units, not the session's** (fix/076, 2026-10-20). It
   * read the session, so a drawing in a background tab — plotted by PUBLISH —
   * drew its dimensions in whichever drawing's format was current.
   */
  const buildDocument = useCallback((scaffolding = false, name?: string): DraftDocument => {
    const made = createDrawing(
      measurementFormatter(() => unitsOf(made)),
      scaffolding,
      // A document named after a file or a block takes no `DrawingN` (DRIVE 10-19).
      name,
      // ⚠ Its first sheet in the units it is about to take on: a new document
      // keeps the session's when it becomes active (`followActiveUnits`), and
      // NEW re-sizes the sheet if the drafter chose others (DRIVE nd1).
      useSettingsStore.getState().units.baseUnit,
    );
    const madeSession: CommandSession = new CommandSession(made, {
      onRepaint: () => bus.emit("session:repaint", undefined),
      onPromptChange: () => {
        // Read through a microtask so the session has settled its pending
        // request before we sample `prompt`/`isBusy`.
        queueMicrotask(() => {
          setPrompt(madeSession.prompt);
          setBusy(madeSession.isBusy);
          bus.emit("session:state", { busy: madeSession.isBusy });
          // ⚠ A counter, not the prompt text — see `promptSeq`. The whole point
          // is to fire when the text has NOT changed.
          setPromptSeq((n) => n + 1);
        });
      },
      onEcho: (text, kind) => {
        // Capped so a long session cannot grow the log without bound
        // (spec.md §10.4).
        appendLog({ text, kind });
        // ⚠⚠ The bridge's SECOND seam. `BridgeDriver.note` carries the comment
        // "the app calls this from its own onEcho" and nothing called it, so a
        // connected bridge attributed nothing: every command's output reached
        // the log and the run that caused it reported empty. A no-op when no
        // bridge is running, which is almost always.
        noteBridgeEcho(text, kind);
      },
    });
    return { drawing: made, session: madeSession };
  }, []);

  /**
   * ⚠⚠ **Draft opens with NO DRAWING** (decided 2026-09-02). It used to create one
   * here, before the first render finished, so `Workspace` always had something
   * to draw. It no longer needs one: `useActiveDocument()` falls back to the
   * SHELL document, so the chrome and the panels render either way, and the
   * document area shows §11.9's start screen until a drawing arrives.
   *
   * ⚠ The factory is still served below, and that is the load-bearing half —
   * `newDocument()` is how `NEW` and `OPEN` build the first real one.
   */

  /**
   * ⚠⚠ **Served DURING the render that first mounts `Workspace`, not in an
   * effect, and getting that wrong blanked the window.** `useActiveDocument()`
   * falls back to `shellDocument()`, which BUILDS from this factory — so with
   * the factory served in an effect the first render found none, handed the
   * shell a null, and React unmounted the tree on
   * *"Cannot read properties of null (reading 'drawing')"*. **Found by driving;
   * every test passed, because a store with no React attached never renders.**
   *
   * The `useMemo` is the same device the old `addDocument` here used, and for
   * the same reason: the shell has to exist before anything below asks for it.
   */
  useMemo(() => {
    serveDocuments(buildDocument);
    shellDocument();
  }, [buildDocument]);

  // ⚠ The shell SERVES document creation, so `NEW` can open a tab without the
  // command knowing what a session's callbacks are — the shape `requestNewFile`
  // and `requestFilePath` already use. The EFFECT is what unserves it on
  // unmount; the memo above is what makes it available in time.
  useEffect(() => serveDocuments(buildDocument), [buildDocument]);

  /**
   * §13.3's recovery copies — every few minutes of unsaved work, a copy kept
   * apart from the drafter's file (`recovery/autosave.ts` holds every rule).
   *
   * ⚠ Here, at the top, because it watches EVERY open document, not the one on
   * screen; and it returns its stop, so StrictMode's double mount runs one.
   */
  useEffect(() => {
    const { store, autosave } = recoveryPlatform();
    return startAutosave(store, autosave);
  }, []);

  return (
    <>
      {/*
        ⚠⚠ **ALWAYS mounted** (decided 2026-09-02: *on start-up the whole UI
        should be visible, with simply no drawing present*). The first
        version of §11.9 swapped the whole shell for the start screen, which hid
        the ribbon, the panels and the command line along with the drawing. What
        is empty is the DOCUMENT, so what changes is the document AREA: the
        reconciler puts a `start` panel where a drawing's tab would be, and
        everything around it renders against the shell document.
      */}
      <Workspace prompt={prompt} promptSeq={promptSeq} busy={busy} />
      {/*
        Hover hints for every control (§11.6). ⚠ Mounted ONCE, at the top, and it
        is the whole route: `Tooltip.tsx` had been built for Tauri's missing native
        `title` tooltips and wired to one control, so nothing else showed a hint.
      */}
      <TooltipLayer />
      {/* ⛔ Draft's own Open/Save chooser is NOT mounted here: it is in
          `AppRoot`, outside the licence gate, so it exists before the agreement
          is accepted. Mounting a second one here would replace that listener
          (`serveFileDialog` keeps ONE) and unmount it with the app. */}
      <NewFileDialog />
      <NewBimDialog />
      <NewSystemDialog />
      <FirstBootDialog />
      <Suspense fallback={null}>
        <DesignCenterDialog />
      </Suspense>
      {/* §11.1's settings notices -- outside Workspace, so no dock layout can
          unmount the only thing that can say a recovery happened. */}
      <SettingsNotices />
      {/* §13.3 — drawings a crash left recovery copies of, offered once at
          launch. Outside Workspace for the reason the line above gives. */}
      <RecoveryOffer />
      {/* ⚠ Web build only, and OUTSIDE Workspace for the same reason as the line
          above: no dock layout may unmount the only thing that can say the tab is
          running code the server has replaced. It renders null on desktop. */}
      <WebUpdateNotice />
    </>
  );
}
