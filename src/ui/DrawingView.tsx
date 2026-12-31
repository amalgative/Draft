import { t, tPlural } from "../i18n/t";
import type { StringKey } from "../i18n/catalog";
import { useLanguage } from "../i18n/useLanguage";
import { useEffect, useRef, useState } from "react";
import { ContextMenu } from "./common/ContextMenu";
import { rightClickMenu, type RightClickItem } from "../commands/rightClick";
import { assignSelectionToNodeGraph } from "./assignToNodeGraph";
import { ParametricHudOverlay } from "./ParametricHudOverlay";
import { collectSelectedParametricPoints } from "../engine/graph/parametricRig";
import { nodeParameterizeCommand } from "../commands/graph/nodeCommands";
import { runGesture } from "../commands/gesture";
import { exportSelectionAsAmfam } from "./exportSelectionAsAmfam";
import { getBlockSelectionContextActions } from "./blockContextActions";
import { preselectBlockToEdit } from "../commands/block/blockEditCommands";
import { snapOverrideMenu } from "../commands/snapOverride";
import { armOverride, currentOverride } from "../engine/snap/armedOverride";
import { CanvasStack } from "../engine/render/CanvasStack";
import { resolvePerformanceProfile } from "../engine/performanceMode";
import { activeLimits, drawGrid, type GridStyle } from "../engine/render/grid";
import {
  DEFAULT_STYLE,
  drawEntities,
  drawSelection,
  GRIP_PX,
  type GripState,
} from "../engine/render/entityRenderer";
import {
  applyGripMode,
  gripModeLabel,
  modeNeedsReference,
  cyclesGripMode,
  nextGripMode,
  classifyGripEdit,
  typedGripGesture,
  type GripEditState,
  type GripMode,
} from "../engine/geometry/gripMode";
import { registerHotGrip } from "../commands/hotGripInput";
import { gripRoles, gripStretchLabel } from "../engine/geometry/gripEdit";
import { solveConstrainedGripDrag } from "../engine/constraints/gripSolve";
import { ModifyEntitiesCommand } from "../engine/commands/entityCommands";
import { historyFor } from "../engine/commands/historyFor";
import { entityBounds, gripPoints, type Entity } from "../engine/scene/entity";
import { onProposalHighlightChange, proposalHighlightFor } from "../assistant/proposalHighlight";
import { computePaperSnapGuides, type PaperSnapGuide } from "../engine/scene/sheetOrganizer";
import { previewContext, previewPaths } from "../engine/render/previewGeometry";
import { projectToPlan } from "../engine/scene/project";
import { planToPlane, planeToPlan, toUcs } from "../engine/scene/ucs";
import { overlapsExactlyAt } from "../engine/geometry/exactOverlap";
import { gripsAt, type GripCandidate, type GripTarget } from "../engine/geometry/gripPick";
import { constraintBase } from "./constraintBase";
import { drawExtensionLead, drawSnapMarker, drawTrackingVector } from "../engine/render/snapMarker";
import { drawDynamicInputHud, formatDynamicInputHud } from "../engine/render/dynamicInputHud";
import { drawConstraints } from "../engine/render/constraintRenderer";
import {
  getBimCanvasHooks,
  type BimGestureHandle,
  type BimGesturePreview,
  type BimInferenceResult,
} from "../state/bimCanvasHooks";
import { drawCamPreview, getCamPreview, subscribeCamPreview } from "../engine/cam/camPreviewStore";
import {
  appendMepRoutePoint,
  clearWorkspaceCanvasTool,
  getWorkspaceCanvasTool,
  rotateMillworkTool,
  setSitePadFirstCorner,
  subscribeWorkspaceCanvasTool,
} from "../state/workspaceCanvasTool";
import { MEP_SYSTEM_COLORS } from "../engine/workspaces/mepSystems";
import { buildCabinetFootprintPreview } from "../engine/workspaces/millwork";
import { drawPaperSpaceIcon, drawUcsIcon } from "../engine/render/ucsIcon";
import { constrain, type ConstraintSettings } from "../engine/snap/constrain";
import { acquire, type Acquisition } from "../engine/snap/extension";
import { acquireOtrack, type OtrackPoint, type OtrackRay } from "../engine/snap/otrack";
import { acquireParallel, directionAt, type ParallelRef } from "../engine/snap/parallel";
import type { SnapCandidate } from "../engine/snap/snap";
import {
  type CameraState,
  fitBounds,
  pan,
  screenToWorld,
  screenToWorldDist,
  visibleBounds,
  worldToScreen,
  zoomAt,
  zoomTo,
  viewWindow,
  windowCamera,
  zoomWindowThrough,
  zoomCenterThrough,
  type Point,
} from "../engine/viewport/camera";
import { wheelZoomFactor, zoomFactorFor } from "../engine/viewport/zoomSpeed";
import {
  pinchZoomScaleFactor,
  shouldIgnoreCtrlWheelForSafariGesture,
  TrackpadStickyDetector,
} from "../engine/render3d/trackpadNav";
import {
  traceViewport,
  viewportCamera,
  viewportFromCamera,
  viewportScreenRect,
} from "../engine/render/layoutRenderer";
import {
  formatScale,
  insideViewportLoop,
  MODEL_SPACE,
  viewportArea,
} from "../engine/scene/layout";
import type { ViewportEntity } from "../engine/scene/entity";
import { cssVar } from "./common/cssVar";
import { gripColors } from "./gripColors";
import { paintPeerPresence } from "./collabOverlay";
import { currentPeers, currentShare, onPresenceChange, publishLocalPresence } from "../commands/version/shareCommands";
import { gripUnder, paintSolidGrips, selectedSolidGrips } from "./solidGripOverlay";
import { solidGripCommand } from "../commands/draw3d/solidGripCommand";
import { cvGripUnder, paintSurfaceCvGrips, selectedSurfaceCvGrips } from "./surfaceCvGripOverlay";
import { surfaceCvGripCommand } from "../commands/draw3d/surfaceCvGripCommand";
import {
  DRAWING_PANE,
  activeViewport,
  setActivePane,
  open2dPane,
  drawingPaneRectKey,
  setPaneRect,
  setCurrentWindow,
} from "../engine/render3d/currentView";
import type { Drawing } from "../engine/scene/drawing";
import { useDrawingPaneBordered } from "./useActiveViewport";
import type { CommandSession } from "../commands/session";
import { registry } from "../commands/registry";
import { documentKindOf } from "../state/documents";
import { useAppStore } from "../state/appStore";
import { InPlaceTextEditor } from "./InPlaceTextEditor";
import { OpeningView } from "../engine/viewport/openingView";
import {
  WHEEL_SETTLE_MS,
  forgetViewHistory,
  historyKey,
  paneCamera,
  paneView,
  viewHistoryFor,
  viewNow,
  viewportView,
  type SavedView,
  type ViewRun,
} from "../engine/viewport/viewHistory";
import {
  RealtimeDrag,
  realtimeEnd,
  realtimeRunning,
  type KeyedView,
} from "../engine/viewport/realtimeZoom";
import { paneViewAnswer, paneViewGate } from "../engine/viewport/paneViewGate";
import { activeDocumentId, subscribeDocuments } from "../state/documents";
import type { EditTextRequest } from "../commands/types";
import { useSettingsStore } from "../state/settingsStore";
import { resolveAutoStroke } from "../theme/viewportColors";
import { bus } from "../ipc/bus";
import { onUnderlayPaintReady } from "../io/underlayHost";
import { spellHasNoDictionary } from "./spellHost";
import { suppressesNativeMenu } from "./nativeContextMenu";
import { effectiveLanguage, languageMeta } from "../i18n/localeMeta";

// ⚠ The wheel step is `zoomSpeed.ts`'s now, and a SETTING — it was a hard-coded
// 1.1 here AND a second one in `View3D`, so the two panes could disagree.
/** Direct-pick tolerance in screen px (spec.md §3.1 pickbox). */
const PICKBOX_PX = 5;
/**
 * Drag distance, in screen px, before a press becomes a marquee rather than a
 * click. Without it every click would resolve as a zero-area window selection.
 */
const MARQUEE_MIN_PX = 4;

/**
 * One drawing view: a camera over world space, painted onto a CanvasStack.
 *
 * The camera lives in a ref, not React state — it changes on every wheel notch
 * and pan frame, and routing that through a render would put React in the hot
 * path (plan.md §5). The store copy is a throttled mirror for the chrome.
 */
export function DrawingView({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  // ⚠ dockview mounts this outside App's tree, so a language switch does not
  // re-render it — `readersResolveKeys` names it.
  useLanguage();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stackRef = useRef<CanvasStack | null>(null);
  const camRef = useRef<CameraState>({ scale: 1, offsetX: 0, offsetY: 0 });
  const panRef = useRef<{ x: number; y: number } | null>(null);
  /** In-progress marquee, in world space. Null when not dragging a selection. */
  const marqueeRef = useRef<{ start: Point; current: Point; screenStart: Point } | null>(null);
  /** Where the last pick landed, and what it has already cycled through. */
  const cycleRef = useRef<{
    at: Point;
    seen: Set<string>;
    /** The entity the cycle BEGAN on — where it returns once it has been round. */
    first: string;
    /** The entity the last click picked, and whether that click left it selected. */
    last: string;
    selected: boolean;
  } | null>(null);
  /** The snap the cursor is currently locked to, for marker feedback. */
  const snapRef = useRef<SnapCandidate | null>(null);
  /** Ortho/polar tracking direction, with the base point it emanates from. */
  const trackRef = useRef<{ base: Point; angle: number } | null>(null);
  /**
   * §2.5's EXTENSION acquisitions — endpoints a snap has landed on this pick.
   *
   * In the VIEW rather than in the snap engine, deliberately: it is the only
   * state object snapping has, and keeping it here leaves `findSnap` a pure
   * function of its arguments. Cleared when a pick completes or is cancelled,
   * because an extension surviving its command would fire on some unrelated
   * later pick with nothing on screen to explain why — the same rule §2.5 gives
   * for the armed snap override.
   */
  const acquiredRef = useRef<readonly Acquisition[]>([]);
  /** Object Snap Tracking (F11) acquired snap points and active rays. */
  const otrackPointsRef = useRef<readonly OtrackPoint[]>([]);
  const otrackRaysRef = useRef<readonly OtrackRay[]>([]);
  /** Latest constrained plan point and screen position for the F12 Dynamic Input HUD. */
  const lastHudCursorRef = useRef<{ screen: Point; plan: Point } | null>(null);
  const listeningDimRectsRef = useRef<
    { id: string; label: string; x: number; y: number; w: number; h: number }[]
  >([]);
  const [editingListeningDim, setEditingListeningDim] = useState<{
    id: string;
    x: number;
    y: number;
    value: string;
  } | null>(null);
  /**
   * §2.5's PARALLEL references, acquired by HOVER (ruled 2026-09-01).
   *
   * ⚠ Beside `acquiredRef` and cleared with it, because both are per-pick memory
   * and for the same reason: a reference that outlived its command would offer a
   * track through some later base point with nothing on screen explaining where
   * the direction came from.
   */
  const parallelRefsRef = useRef<readonly ParallelRef[]>([]);
  /** Whether shift is held — it inverts ortho on CAD drawings (spec.md §2.4). */
  const shiftRef = useRef(false);
  /** Whether alt is held — it inverts ortho on `.ambd` BIM models (keeping Shift for inference lock). */
  const altRef = useRef(false);
  /** Latest BIM canvas inference guide/point on `.ambd` models. */
  const bimInferenceRef = useRef<BimInferenceResult | null>(null);
  /** Active direct BIM canvas drag (wall endpoint drag, wall face push, mass face push). */
  const bimGestureRef = useRef<{
    handle: BimGestureHandle;
    press: { x: number; y: number };
    startWorld: Point;
    tol: number;
    preview: BimGesturePreview | null;
  } | null>(null);
  /** Grip under the cursor, and the grip being edited. */
  const gripRef = useRef<GripState>({ hover: null, hot: null });
  /**
   * A hot grip's original entity plus whether the pointer is still down.
   * `dragging` distinguishes the two conventional idioms: press-drag-release, and
   * click-to-heat then click-to-place.
   */
  /** Where a press on a SOLID's grip began, so a drag's release can answer it. */
  const solidGripDragRef = useRef<{ x: number; y: number } | null>(null);
  /** Where an empty-space press began for a `dragRelease` point prompt (e.g. TRIM crossing). */
  const pointDragRef = useRef<{ x: number; y: number } | null>(null);
  const gripEditRef = useRef<{
    /**
     * Every entity being edited, with its own hot grip indices.
     *
     * ⚠ **A LIST, because a grip drag can span entities.** It held one entity
     * until 2026-08-01, so two lines drawn to a common endpoint and both
     * selected moved only ONE when that endpoint was dragged — the drag found
     * the first grip within tolerance and stopped, tearing open the corner the
     * drafter was trying to move. Which coincident grips join is decided by
     * their ROLES, in `gripPick.ts`.
     *
     * The FIRST target's first index is the primary: the grip actually under the
     * cursor, whose position `base` records.
     */
    targets: { original: Entity; indices: number[] }[];
    dragging: boolean;
    mode: GripMode;
    /** World position of the dragged grip when it went hot. */
    base: Point;
    /**
     * Where the PRESS landed, in client px — what a release is measured from to
     * tell a click from a drag (`endGripDrag`).
     *
     * ⛔⛔ It was measured from `base`, the grip's CENTRE. The grip answers a
     * press up to `GRIP_PX` (8) away and a click is anything under
     * `MARQUEE_MIN_PX` (4), so a perfectly still click 4–8 px off-centre was
     * read as a 4–8 px DRAG: the grip jumped to the cursor and cooled, where the
     * drafter had asked only to heat it (reported 2026-10-07).
     */
    press: { x: number; y: number };
    /** Cursor when the current mode was entered — Rotate and Scale need it. */
    reference: Point | null;
  } | null>(null);
  const setCamera = useAppStore((s) => s.setCamera);
  const setCursor = useAppStore((s) => s.setCursor);
  const drafting = useSettingsStore((s) => s.drafting);

  const draftingRef = useRef(drafting);
  draftingRef.current = drafting;
  // The base unit, for a sheet's quarter-INCH hardware frame (fix/066-small-five).
  const units = useSettingsStore((s) => s.units);
  const unitsRef = useRef(units);
  unitsRef.current = units;

  /** Open canvas context menu, when the right button is set to Menu (§4.6). */
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    items: (
      | RightClickItem
      | { kind: "assignGraph"; label: string; separatorBefore?: boolean }
      | { kind: "parameterize"; label: string; separatorBefore?: boolean }
    )[];
  } | null>(null);
  // §16.18: the active-viewport border on this pane — `useDrawingPaneBordered`.
  const bordered = useDrawingPaneBordered(drawing.id);
  /** Open Shift+right-click object-snap override menu (§2.5). */
  const [snapMenu, setSnapMenu] = useState<{ x: number; y: number } | null>(null);
  /**
   * The in-place text editor's request, when one is open (spec.md §14 gap 11).
   *
   * Sampled off the session's repaint signal rather than pushed: the session
   * already tells the view when its preview changed, and `pendingTextEdit`
   * returns the same object for the life of the request, so the common case —
   * every cursor move, with no editor open — sets `null` over `null` and React
   * bails out without re-rendering.
   */
  const [textEdit, setTextEdit] = useState<EditTextRequest | null>(null);
  const textEditRef = useRef(false);
  textEditRef.current = textEdit !== null;
  const camera = useAppStore((s) => s.cameras[drawing.id]);

  /**
   * Publish what this pane is showing, so a COMMAND can read it (spec.md
   * §16.4's Save). The camera itself lives in a ref for the reason above; this
   * is its throttled mirror, which is at most a frame stale — and a frame is
   * not a distance a drafter can see in a saved view.
   */
  useEffect(() => {
    const size = stackRef.current?.cssSize;
    if (!size || !camera) return;
    // ⚠ The store camera is the ACTIVE pane's, so only that pane may measure it
    // against its own size — a second visible pane would publish the active
    // camera through ITS dimensions (`paneViewGate.ts`).
    if (paneViewAnswer(drawing.id, activeDocumentId(), size.w, size.h) !== "act") return;
    // ⚠ With the ASPECT: a model plot of DISPLAY needs the view's width too.
    setCurrentWindow({ ...viewWindow(camera, size.w, size.h), aspect: size.w / size.h });
  }, [camera, drawing]);

  /**
   * Say that a 2D pane is showing this drawing, for as long as it is mounted.
   *
   * ZOOM reads it (`has2dPane`) because this pane is the only thing that applies
   * any ZOOM option, and with the document's pane swapped to 3D or the graph
   * there is nothing to apply it — the command refuses rather than prompting
   * for an answer nobody will act on.
   */
  useEffect(() => open2dPane(drawing.id), [drawing]);

  useEffect(
    () => bus.on("session:repaint", () => setTextEdit(session.pendingTextEdit)),
    [session],
  );

  /**
   * ⛔⛔ **§11.1's FOUR SETTINGS NOTICES USED TO BE HERE, and the comment above
   * them said "this pane is always mounted".** It is not. `App` renders
   * `StartScreen` INSTEAD of this component when no drawing is open, and the 3D
   * and graph panes swap it out in place — so a settings recovery was silent in
   * three situations, two of them measured in the shipped app on 2026-09-08.
   * The worst was STARTUP, where the emits happen before React renders at all
   * and no relocation could have helped; that needed a held queue.
   *
   * **They live in `SettingsNotices`, mounted unconditionally by `App`.**
   * ⚠ Deleted rather than moved-and-left: a copy here would double every line.
   *
   * ## ⛔⛔ And their COMMENTS were moved-and-left, which is the same mistake
   *
   * The four notices went; **forty-two lines documenting them stayed**, and one
   * of those lines still read *"This pane is always mounted"* — the exact
   * sentence this block was written to refute, sitting thirty lines above the
   * refutation. A reader of the first comment concluded the opposite of a
   * measured fact, and the sentence was load-bearing: it justified keeping a
   * notice HERE rather than in the Settings panel.
   *
   * ⚠⚠ **Deleting code is not deleting the claim.** Every argument in those
   * lines had in fact survived the move — the `info`/`error` choices are in
   * `settingsNoticeText.ts` beside the code that makes them, and the "last
   * clause is load-bearing" reasoning is in `catalog.ts` beside the string it is
   * about. **They were redundant AND wrong**, which is the worst combination,
   * because the redundancy is what made them look harmless.
   *
   * ⚠ Found 2026-09-09 by auditing "cannot happen" claims across the UI layer
   * after two of them turned out false elsewhere. A claim's refutation landing
   * nearby does not retract it.
   */

  /**
   * §358: the checker is ON but the drafter's dictionary is not installed.
   *
   * ⚠⚠ **Said when the EDITOR OPENS, because that is the moment it matters** —
   * the drafter is about to type, they would see no squiggles, and nothing on
   * screen distinguishes "no dictionary" from "no mistakes". Without this they
   * conclude the feature is broken and never mention it.
   *
   * ⚠ **Once per session.** It is a fact about their machine, not about this
   * text, so repeating it on every label they edit would make it noise — and a
   * message a drafter learns to skip costs them the ones that matter.
   *
   * ⚠ The other moment — turning the switch ON — is the SPELLCHECK command's,
   * which has the command line already. Between them, every way in is covered.
   */
  /**
   * ⚠⚠ Latched on the LANGUAGE rather than on a boolean, and the first version
   * used a boolean. A drafter who is told about the missing French dictionary,
   * switches to German and finds THAT one missing too would never hear about it
   * — **the second silence would look exactly like the feature working.**
   */
  const saidNoDictionaryFor = useRef<string | null>(null);
  useEffect(() => {
    const language = effectiveLanguage(drafting.language);
    if (!textEdit || saidNoDictionaryFor.current === language) return;
    if (!spellHasNoDictionary()) return;
    saidNoDictionaryFor.current = language;
    session.echo(
      t("spell.echo.dictionaryMissing", {
        // ⚠ The language's ENDONYM, which is how Draft names languages
        // everywhere else a drafter reads one.
        language: languageMeta(language).endonym,
      }),
      "info",
    );
    // ⚠⚠ The WHOLE drafting object, not `drafting.language` — `wiring.test.ts`
    // gates that, and its reason applies here rather than merely catching me:
    // a hand-listed subset is how a seventh field changed a setting and nothing
    // re-ran. **What this effect reads through `spellHasNoDictionary()` is not
    // visible to a dependency array at all.**
  }, [textEdit, session, drafting]);
  /**
   * §2.5's armed one-shot override lives in `engine/snap/armedOverride`, not in
   * this pane.
   *
   * It was a ref here while there was one place to arm it from. §16.6 gave the 3D
   * pane point input and therefore its own Shift+right-click, and two refs would be
   * two answers to "what is armed" — a drafter arming Midpoint in one pane and
   * picking in the other would get whatever the global toggles say.
   */

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const initPerf = resolvePerformanceProfile(
      useSettingsStore.getState().drafting.performanceMode,
    );
    const stack = new CanvasStack(host, initPerf.maxDpr);
    stackRef.current = stack;

    // ⚠⚠ What the pane shows when a drawing is OPENED, and until the drafter
    // moves the camera — the saved view, else the extents, else the origin for
    // a brand-new drawing (decided 2026-10-02: reopen the saved view). Decided
    // in `openingView.ts`, which is where it is tested: this component is not
    // executable in the suite. Re-applied on every resize until a move, because
    // dockview lays out after mount and the first ResizeObserver callback
    // reports a placeholder size — latching onto "the first usable size" would
    // strand the view near the top-left.
    const opening = new OpeningView(drawing);
    opening.refresh();

    /**
     * ZOOM Previous's history (spec.md §2.2) — `viewHistory.ts`, where it is
     * tested. Looked up on every use rather than held, because OPEN's new
     * contents forget it (`forgetViewHistory`) and a held one would be the old.
     */
    const history = () => viewHistoryFor(drawing.id);

    /**
     * ⛔⛔ **Is this pane the one a view command is FOR?** One pane is mounted per
     * open drawing and a background tab's stays mounted with no pixels, so
     * without this every hidden tab fitted the active tab's ZOOM into nothing,
     * wrote it to the readout, and saved it as the drawing's view on its return
     * (`paneViewGate.ts`, measured in `hiddenTabViews.test.tsx`). EVERY `view:`
     * listener below goes through `gated`, and `paneViewGate.test.ts` reads this
     * file to hold that.
     */
    const gate = paneViewGate(drawing.id, () => stack.cssSize, activeDocumentId);
    const gated = gate.gated;
    /** The readout's camera — written only by the active pane, with a size. */
    const publish = () => {
      if (gate.publishes()) setCamera(drawing.id, camRef.current);
    };
    /**
     * A tab fronted says what IT is showing: the readout held the last pane to
     * write, which after a switch is the tab the drafter just left.
     */
    const offDocuments = subscribeDocuments(publish);

    /**
     * ZOOM's REAL-TIME mode (spec.md §2.2), while it is on: the view it started
     * from, and the left-drag in progress. Null when the mode is off. While on,
     * NOTHING is recorded for ZOOM Previous — the mode's end records the whole
     * of it as one change (`realtimeEnd`).
     */
    let realtime: (KeyedView & { drag: RealtimeDrag | null }) | null = null;
    /**
     * Is the mode on — asked of the COMMAND, not only of this pane's memory.
     *
     * ⛔ A ZOOM that ended while another tab was in front sent its end event to a
     * pane that ignored it (`realtimeRunning` says why), and this pane stayed in
     * the mode with nothing running: every left press was a zoom drag. A mode
     * whose command has gone is dropped here, at the moment it would matter.
     */
    const realtimeOn = (): boolean => {
      if (realtime && !realtimeRunning(drawing.id)) realtime = null;
      return realtime !== null;
    };

    let staticFrame = 0;
    let overlayFrame = 0;

    // §9's SPACE ACTIVATION, the two halves every painter and every handler
    // below needs: which viewport is being edited through, and the camera that
    // reads a pointer through it. The rest of the machinery is under
    // "the second camera", after the painters.

    /** The viewport being edited through, or null in paper space. */
    const activeVp = (): ViewportEntity | null => drawing.activeViewportEntity();

    /** The camera a POINTER is read through — the second one, when active. */
    const icam = (): CameraState => {
      const v = activeVp();
      return v ? viewportCamera(camRef.current, v) : camRef.current;
    };

    const paintStatic = () => {
      staticFrame = 0;
      const cam = camRef.current;
      const d = draftingRef.current;
      stack.withLayer("static", (ctx, size) => {
        // §2.3's two halves are separate toggles: the LATTICE is a measuring
        // aid a drafter turns off the moment it competes with the drawing, and
        // the AXES say where the current frame is — worth keeping precisely
        // when the lattice is not.
        const gridStyle: GridStyle = {
          spacing: d.gridSpacing,
          majorEvery: d.gridMajorEvery,
          minMinorPx: 8,
          // §2.3's isometric lattice. Passed rather than read inside the
          // renderer for the reason every other drafting setting is: the
          // renderer takes a STYLE and has no store to consult, which is what
          // keeps it testable without one.
          isometric: d.isometric,
          // §2.3's GRID LIMITS. ⚠ Read from the DRAWING rather than from the
          // drafting settings beside it, and that asymmetry is the design: every
          // other field here is a preference that travels with the drafter, and
          // a limits rectangle is two points in THIS drawing's coordinates.
          // `on: false` keeps the rectangle and stops confining, so the style
          // simply carries nothing.
          limits: activeLimits(drawing.gridLimits),
        };
        const gridColors = {
          minor: cssVar("--grid-minor", "#232830"),
          major: cssVar("--grid-major", "#333b47"),
          axisX: cssVar("--grid-axis-x", "#8c4444"),
          axisY: cssVar("--grid-axis-y", "#3f8c56"),
          axisZ: cssVar("--grid-axis-z", "#3f6f8c"),
        };
        const gridParts = { lattice: d.gridVisible, axes: d.axesVisible };
        /**
         * ⚠⚠ **NO GRID ON PAPER.** The model lattice was drawn across the whole
         * canvas in paper space, so a sheet sat on graph paper that ran over its
         * own edges — and the grid is spaced in MODEL units, which on a sheet
         * measured in inches means a lattice that is about nothing.
         *
         * ⚠ The setting is untouched, deliberately: `GRID` is a model-space
         * drafting aid (§2.3), and turning it off here to make the sheet read
         * would leave it off when the drafter went back to the model. **A view
         * that suppresses is not a view that changes the state it suppresses.**
         */
        const onPaper = drawing.activeSpace !== MODEL_SPACE;
        if (!onPaper && (d.gridVisible || d.axesVisible)) {
          drawGrid(
            ctx,
            cam,
            size.w,
            size.h,
            gridColors,
            gridStyle,
            drawing.ucs.current,
            drawing.currentElevation,
            gridParts,
          );
        }
        const activeBg = cssVar("--canvas-bg", "#14161a");
        const autoStroke = resolveAutoStroke(activeBg);
        const perfProfile = resolvePerformanceProfile(d.performanceMode);
        stack.setMaxDpr(perfProfile.maxDpr);
        drawEntities(
          ctx,
          cam,
          drawing,
          visibleBounds(cam, size.w, size.h),
          {
            defaultStroke: autoStroke,
            selection: cssVar("--selection", "#a78bfa"),
            ...gripColors(),
            // §8.2's mask matches the surface it is drawn on, and on screen
            // that surface is the canvas.
            canvasBackground: activeBg,
          },
          {
            // §7.2's LTSCALE is the DRAWING's, not a preference — see
            // `Drawing.ltscale`. `d` here is the drafting settings.
            ltscale: drawing.ltscale,
            showLineweights: d.showLineweights,
            continuousPolylinePattern: d.continuousPolylinePattern,
            pointStyle: d.pointStyle,
            pointSize: d.pointSize,
            paperUnit: unitsRef.current.baseUnit,
            ...(perfProfile.minEntityPx2d > 0 ? { minEntityPx: perfProfile.minEntityPx2d } : {}),
            // §9: the same settings again, for the renderer to draw INSIDE the
            // active window. Passed unconditionally — the toggles are inside
            // `parts`, so a drafter with both off gets `drawGrid`'s own early
            // out rather than a second copy of the condition to keep in step.
            windowGrid: {
              // ⚠ **The PAPER palette, not the canvas one.** The grid inside a
              // window is drawn on the sheet, and the tokens above are near-black
              // because the canvas is — on white paper they read heavier than the
              // drawing, which is the noise §9's note wanted gone. Driving is what
              // showed it; the arithmetic was right and the picture was wrong.
              colors: {
                minor: cssVar("--paper-grid-minor", "#dcdfe4"),
                major: cssVar("--paper-grid-major", "#c2c7cf"),
                axisX: cssVar("--paper-grid-axis-x", "#d9a3a3"),
                axisY: cssVar("--paper-grid-axis-y", "#a3cfb2"),
                axisZ: cssVar("--paper-grid-axis-z", "#a3bcd0"),
              },
              style: gridStyle,
              parts: gridParts,
              size: { w: size.w, h: size.h },
            },
          },
        );
        if (!onPaper && d.showConstraintBadges && drawing.constraints().length > 0) {
          drawConstraints(ctx, cam, drawing, {
            bg: cssVar("--bg-panel", "#16181d"),
            border: cssVar("--border", "#384152"),
            text: cssVar("--text", "#e6e8ec"),
            accent: cssVar("--accent", "#a78bfa"),
            redundant: cssVar("--lane-2", "#d6a13a"),
            conflict: cssVar("--danger", "#ef5350"),
          });
        }
      });
    };

    const paintOverlay = () => {
      overlayFrame = 0;
      // EVERYTHING on these two layers is interaction — a selection highlight, a
      // grip, a marquee, a command's rubber band, a snap marker — so all of it
      // is drawn through the camera the pointer is read by, and clipped to the
      // window when that is a §9 viewport. Ungated, a rubber band anchored in
      // the model would be stroked across the title block.
      const cam = icam();
      const vp = activeVp();
      const clipped = (ctx: CanvasRenderingContext2D, body: () => void) => {
        if (!vp) {
          body();
          return;
        }
        ctx.save();
        // The same path the renderer clips the model with and the frame is
        // stroked from (§9's boundary) — three uses, one shape.
        traceViewport(ctx, camRef.current, vp);
        ctx.clip();
        body();
        ctx.restore();
      };
      const activeBg = cssVar("--canvas-bg", "#14161a");
      const colors = {
        defaultStroke: resolveAutoStroke(activeBg),
        // ⚠ One colour for every selection, a command's pending pick included
        // (`selectionHighlight.ts`). The CANVAS beside it is the surface the
        // highlight is measured against in model space; a sheet's is its paper.
        selection: cssVar("--selection", "#a78bfa"),
        canvasBackground: activeBg,
        ...gripColors(),
      };
      const { gripSizePx: gripPx, gripStyle, gripLineWidthPx: gripLinePx } = useSettingsStore.getState().drafting;
      stack.withLayer("dynamic", (ctx) =>
        clipped(ctx, () => {
          // The point style goes to the HIGHLIGHT too: it traces the same symbol,
          // and the default would draw a cross over a square (§5.7).
          drawSelection(ctx, cam, drawing, colors, { ...gripRef.current, hidden: session.isBusy }, {
            ...DEFAULT_STYLE,
            pointStyle: useSettingsStore.getState().drafting.pointStyle,
            pointSize: useSettingsStore.getState().drafting.pointSize,
            gripSizePx: gripPx,
            gripStyle,
            gripLineWidthPx: gripLinePx,
          });
          const propHl = proposalHighlightFor(drawing);
          if (propHl) {
            ctx.save();
            ctx.setLineDash([6, 4]);
            ctx.lineWidth = 2;
            const paintIds = (ids: ReadonlySet<string>, stroke: string, fill: string) => {
              ctx.strokeStyle = stroke;
              ctx.fillStyle = fill;
              for (const id of ids) {
                const ent = drawing.get(id);
                if (!ent || !drawing.visible(ent)) continue;
                const b = entityBounds(ent);
                const s0 = worldToScreen(cam, b.minX, b.maxY);
                const s1 = worldToScreen(cam, b.maxX, b.minY);
                const x = Math.min(s0.x, s1.x) - 4;
                const y = Math.min(s0.y, s1.y) - 4;
                const w = Math.max(8, Math.abs(s1.x - s0.x) + 8);
                const h = Math.max(8, Math.abs(s1.y - s0.y) + 8);
                ctx.fillRect(x, y, w, h);
                ctx.strokeRect(x, y, w, h);
              }
            };
            paintIds(propHl.created, "#22c55e", "rgba(34, 197, 94, 0.12)");
            paintIds(propHl.modified, "#f59e0b", "rgba(245, 158, 11, 0.12)");
            ctx.restore();
          }
        }),
      );
      stack.withLayer("interaction", (ctx) => clipped(ctx, () => {
        // The marquee is view state, not command state, so it is painted here
        // rather than pushed through the session's ghost buffer — which a
        // command preview clears on every pointer move.
        // §6.11's grips on a selected SOLID, in plan: its side faces, top
        // corners and radius (`solidGripOverlay.ts`). Idle only.
        paintSolidGrips(
          ctx,
          selectedSolidGrips(drawing, session.isBusy, true),
          (p) => worldToScreen(cam, p.x, p.y),
          gripColors().grip,
          screenToWorldDist(cam, 18),
          gripPx,
          gripStyle,
          gripLinePx,
        );
        paintSurfaceCvGrips(
          ctx,
          selectedSurfaceCvGrips(drawing, session.isBusy),
          (p) => worldToScreen(cam, p.x, p.y),
          gripColors().grip,
          cssVar("--text-dim", "#9aa0ab"),
          gripPx,
          gripStyle,
          gripLinePx,
        );
        listeningDimRectsRef.current = [];
        if (!session.isBusy && drawing.selected.size > 0) {
          const paramPts = collectSelectedParametricPoints(
            drawing.nodeGraph(),
            drawing.selected,
            (id) => drawing.get(id),
          );
          if (paramPts.length > 0) {
            const half = Math.max(5, gripPx / 2 + 1.5);
            ctx.save();
            ctx.lineWidth = 1.5;
            for (const pp of paramPts) {
              const s = worldToScreen(cam, pp.point.x, pp.point.y);
              ctx.beginPath();
              ctx.moveTo(s.x, s.y - half);
              ctx.lineTo(s.x + half, s.y);
              ctx.lineTo(s.x, s.y + half);
              ctx.lineTo(s.x - half, s.y);
              ctx.closePath();
              ctx.fillStyle = pp.locked ? "rgba(167, 139, 250, 0.35)" : "#a78bfa";
              ctx.strokeStyle = "#f5f3ff";
              ctx.fill();
              ctx.stroke();
            }
            ctx.restore();
          }
        }
        if (!session.isBusy && documentKindOf(drawing) === "ambd") {
          const bimGrips = getBimCanvasHooks()?.getSelectedGrips(drawing, drawing.selected) ?? [];
          if (bimGrips.length > 0) {
            const half = Math.max(3, gripPx / 2);
            const gColor = gripColors().grip;
            ctx.save();
            ctx.lineWidth = Math.max(1, gripLinePx);
            ctx.strokeStyle = gColor;
            ctx.fillStyle = gColor;
            for (const g of bimGrips) {
              const s = worldToScreen(cam, g.point.x, g.point.y);
              ctx.beginPath();
              if (g.shape === "circle") {
                ctx.arc(s.x, s.y, half, 0, Math.PI * 2);
              } else if (g.shape === "diamond") {
                ctx.moveTo(s.x, s.y - half - 1);
                ctx.lineTo(s.x + half + 1, s.y);
                ctx.lineTo(s.x, s.y + half + 1);
                ctx.lineTo(s.x - half - 1, s.y);
                ctx.closePath();
              } else {
                ctx.rect(s.x - half, s.y - half, half * 2, half * 2);
              }
              if (gripStyle === "hollow") {
                ctx.fillStyle = cssVar("--canvas-bg", "#14161a");
                ctx.fill();
                ctx.stroke();
              } else {
                ctx.fillStyle = gColor;
                ctx.fill();
              }
            }
            ctx.restore();
          }
          const listeningDims =
            drawing.selected.size > 0
              ? (getBimCanvasHooks()?.getListeningDims?.(drawing, drawing.selected) ?? [])
              : [];
          if (listeningDims.length > 0) {
            ctx.save();
            ctx.font = '11px "IBM Plex Mono", ui-monospace, monospace';
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            for (const ld of listeningDims) {
              const p1 = worldToScreen(cam, ld.from.x, ld.from.y);
              const p2 = worldToScreen(cam, ld.to.x, ld.to.y);
              ctx.strokeStyle = "#38bdf8";
              ctx.lineWidth = 1.2;
              ctx.setLineDash([4, 3]);
              ctx.beginPath();
              ctx.moveTo(p1.x, p1.y);
              ctx.lineTo(p2.x, p2.y);
              ctx.stroke();
              ctx.setLineDash([]);
              const mx = (p1.x + p2.x) / 2;
              const my = (p1.y + p2.y) / 2;
              const tw = ctx.measureText(ld.label).width;
              const bw = tw + 12;
              const bh = 18;
              ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
              ctx.strokeStyle = "#38bdf8";
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.roundRect(mx - bw / 2, my - bh / 2, bw, bh, 4);
              ctx.fill();
              ctx.stroke();
              ctx.fillStyle = "#e0f2fe";
              ctx.fillText(ld.label, mx, my);
              listeningDimRectsRef.current.push({
                id: ld.id,
                label: ld.label,
                x: mx - bw / 2,
                y: my - bh / 2,
                w: bw,
                h: bh,
              });
            }
            ctx.restore();
          }
        }
        if (session.isBusy && documentKindOf(drawing) === "ambd" && lastHudCursorRef.current) {
          const ghost = getBimCanvasHooks()?.getPlacementGhost?.(
            drawing,
            lastHudCursorRef.current.plan,
            session.pendingBasePoint,
          );
          if (ghost) {
            ctx.save();
            ctx.fillStyle = "rgba(56, 189, 248, 0.18)";
            ctx.strokeStyle = "#38bdf8";
            ctx.lineWidth = 1.5;
            for (const poly of ghost.polygons) {
              if (poly.length < 2) continue;
              ctx.beginPath();
              const s0 = worldToScreen(cam, poly[0]!.x, poly[0]!.y);
              ctx.moveTo(s0.x, s0.y);
              for (let i = 1; i < poly.length; i++) {
                const si = worldToScreen(cam, poly[i]!.x, poly[i]!.y);
                ctx.lineTo(si.x, si.y);
              }
              ctx.closePath();
              ctx.fill();
              ctx.stroke();
            }
            for (const [a, b] of ghost.lines) {
              const sa = worldToScreen(cam, a.x, a.y);
              const sb = worldToScreen(cam, b.x, b.y);
              ctx.beginPath();
              ctx.moveTo(sa.x, sa.y);
              ctx.lineTo(sb.x, sb.y);
              ctx.stroke();
            }
            for (const arc of ghost.arcs) {
              const sc = worldToScreen(cam, arc.center.x, arc.center.y);
              const sr = Math.abs(worldToScreen(cam, arc.center.x + arc.radius, arc.center.y).x - sc.x);
              ctx.beginPath();
              ctx.arc(sc.x, sc.y, sr, -arc.startAngle, -arc.endAngle, true);
              ctx.stroke();
            }
            ctx.font = '11px "IBM Plex Mono", ui-monospace, monospace';
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            for (const lbl of ghost.labels) {
              const sp = worldToScreen(cam, lbl.point.x, lbl.point.y);
              const tw = ctx.measureText(lbl.text).width;
              const bw = tw + 10;
              const bh = 16;
              ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
              ctx.strokeStyle = "#38bdf8";
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.roundRect(sp.x - bw / 2, sp.y - bh / 2, bw, bh, 4);
              ctx.fill();
              ctx.stroke();
              ctx.fillStyle = "#e0f2fe";
              ctx.fillText(lbl.text, sp.x, sp.y);
            }
            ctx.restore();
          }
        }
        const m = marqueeRef.current;
        if (m) {
          const a = worldToScreen(cam, m.start.x, m.start.y);
          const b = worldToScreen(cam, m.current.x, m.current.y);
          const crossing = m.current.x < m.start.x;
          ctx.save();
          ctx.setLineDash(crossing ? [5, 4] : []);
          ctx.strokeStyle = crossing ? "#3cc85a" : cssVar("--selection", "#a78bfa");
          ctx.fillStyle = crossing
            ? cssVar("--selection-crossing", "rgba(60,200,90,0.12)")
            : cssVar("--selection-window", "rgba(0,122,255,0.12)");
          const x = Math.min(a.x, b.x);
          const y = Math.min(a.y, b.y);
          ctx.fillRect(x, y, Math.abs(b.x - a.x), Math.abs(b.y - a.y));
          ctx.strokeRect(x, y, Math.abs(b.x - a.x), Math.abs(b.y - a.y));
          ctx.restore();
        }
        /**
         * The snap colour, in ONE place.
         *
         * ⚠ `SNAPCOLOR` overrides the theme and an empty setting DEFERS to it —
         * so this is `setting || cssVar(...)`, never a value copied into the
         * store at startup. A drafter who has not chosen follows the theme
         * through a light/dark switch; one who has, does not.
         *
         * ⚠⚠ Read here rather than at each of the three call sites below,
         * because they were three separate `cssVar("--snap-marker", …)` calls
         * and a setting added to two of them would have left the extension
         * lead-line, or the ghost, drawing in the old colour — visible only
         * while an extension snap is live, which is the hardest case to notice.
         */
        const camPreview = getCamPreview();
        if (camPreview) drawCamPreview(ctx, cam, camPreview);
        const snapColor =
          useSettingsStore.getState().drafting.snapMarkerColor || cssVar("--snap-marker", "#ffd24a");
        session.paintGhost(ctx, cam, {
          ghost: cssVar("--accent", "#a78bfa"),
          marker: snapColor,
          window: cssVar("--selection", "#a78bfa"),
          windowFill: cssVar("--selection-window", "rgba(0,122,255,0.12)"),
          crossing: "#3cc85a",
          crossingFill: cssVar("--selection-crossing", "rgba(60,200,90,0.12)"),
        });

        // Tracking vector under the marker, so a snap glyph is never obscured.
        const tr = trackRef.current;
        if (tr) drawTrackingVector(ctx, cam, tr.base, tr.angle, cssVar("--accent", "#a78bfa"));
        for (const ray of otrackRaysRef.current) {
          drawTrackingVector(ctx, cam, ray.base, ray.angle, "#3cc85a");
          const sb = worldToScreen(cam, ray.base.x, ray.base.y);
          ctx.save();
          ctx.strokeStyle = "#3cc85a";
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(sb.x - 4, sb.y);
          ctx.lineTo(sb.x + 4, sb.y);
          ctx.moveTo(sb.x, sb.y - 4);
          ctx.lineTo(sb.x, sb.y + 4);
          ctx.stroke();
          ctx.restore();
        }
        const sn = snapRef.current;
        // §2.5's EXTENSION lead-line, under the marker for the same reason: the
        // point is out in empty space, and the dashed line back to the acquired
        // endpoint is the only thing on screen that says where it came from.
        if (sn?.kind === "extension") {
          const from = acquiredRef.current.find((a) => a.entityId === sn.entityId);
          if (from) drawExtensionLead(ctx, cam, from.at, sn.point, snapColor);
        }
        if (sn) {
          drawSnapMarker(
            ctx,
            cam,
            sn,
            snapColor,
            true,
            useSettingsStore.getState().drafting.snapMarkerSizePx,
          );
        }
        const bimInf = bimInferenceRef.current;
        if (bimInf) {
          const sp = worldToScreen(cam, bimInf.point.x, bimInf.point.y);
          ctx.save();
          ctx.strokeStyle = cssVar("--accent", "#a78bfa");
          ctx.lineWidth = bimInf.locked ? 1.5 : 1;
          if (bimInf.guide) {
            const [gA, gB] = bimInf.guide;
            const sA = worldToScreen(cam, gA.x, gA.y);
            const sB = worldToScreen(cam, gB.x, gB.y);
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(sA.x, sA.y);
            ctx.lineTo(sB.x, sB.y);
            ctx.stroke();
            ctx.setLineDash([]);
          }
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 4, 0, Math.PI * 2);
          ctx.stroke();
          if (bimInf.label) {
            ctx.font = "11px sans-serif";
            const textW = ctx.measureText(bimInf.label).width;
            const px = sp.x + 10;
            const py = sp.y - 10;
            ctx.fillStyle = cssVar("--bg-panel", "#1e222a");
            ctx.strokeStyle = cssVar("--border", "#3a404d");
            ctx.fillRect(px, py - 14, textW + 8, 16);
            ctx.strokeRect(px, py - 14, textW + 8, 16);
            ctx.fillStyle = cssVar("--text", "#e6e9ef");
            ctx.fillText(bimInf.label, px + 4, py - 2);
          }
          ctx.restore();
        }
        const bimPreview = bimGestureRef.current?.preview;
        if (bimPreview && lastHudCursorRef.current) {
          const { x: sx, y: sy } = lastHudCursorRef.current.screen;
          const badge = bimPreview.refused || bimPreview.typeWarning || bimPreview.label;
          if (badge) {
            ctx.save();
            ctx.font = "11px sans-serif";
            const textW = ctx.measureText(badge).width;
            const bx = sx + 14;
            const by = sy + 18;
            ctx.fillStyle = cssVar("--bg-panel", "#1e222a");
            ctx.strokeStyle = bimPreview.refused
              ? cssVar("--danger", "#ef4444")
              : bimPreview.typeWarning
                ? cssVar("--grip", "#f59e0b")
                : cssVar("--accent", "#a78bfa");
            ctx.fillRect(bx, by, textW + 10, 18);
            ctx.strokeRect(bx, by, textW + 10, 18);
            ctx.fillStyle = cssVar("--text", "#e6e9ef");
            ctx.fillText(badge, bx + 5, by + 13);
            ctx.restore();
          }
        }

        const wsTool = getWorkspaceCanvasTool();
        if (wsTool && wsTool.drawingId === drawing.id) {
          const curWorld = lastHudCursorRef.current?.plan ?? null;
          ctx.save();
          if (wsTool.kind === "mepRoute") {
            const col = MEP_SYSTEM_COLORS[wsTool.system];
            const pts = wsTool.points;
            if (pts.length > 0) {
              const all = curWorld ? [...pts, curWorld] : pts;
              const swathPx = Math.max(
                2,
                Math.abs(worldToScreen(cam, wsTool.sizeMm, 0).x - worldToScreen(cam, 0, 0).x),
              );
              ctx.strokeStyle = col;
              ctx.globalAlpha = 0.25;
              ctx.lineWidth = swathPx;
              ctx.lineCap = "round";
              ctx.lineJoin = "round";
              ctx.beginPath();
              all.forEach((p, idx) => {
                const sp = worldToScreen(cam, p.x, p.y);
                if (idx === 0) ctx.moveTo(sp.x, sp.y);
                else ctx.lineTo(sp.x, sp.y);
              });
              ctx.stroke();
              ctx.globalAlpha = 1;
              ctx.lineWidth = 2;
              ctx.setLineDash([6, 4]);
              ctx.stroke();
              ctx.setLineDash([]);
              for (const p of pts) {
                const sp = worldToScreen(cam, p.x, p.y);
                ctx.fillStyle = col;
                ctx.beginPath();
                ctx.arc(sp.x, sp.y, 4, 0, Math.PI * 2);
                ctx.fill();
              }
              if (curWorld) {
                const last = pts[pts.length - 1]!;
                const segLen = Math.hypot(curWorld.x - last.x, curWorld.y - last.y);
                const sc = worldToScreen(cam, curWorld.x, curWorld.y);
                const badge = [Math.round(segLen), "mm"].join(" ");
                ctx.font = "600 11px ui-monospace, monospace";
                const tw = ctx.measureText(badge).width;
                ctx.fillStyle = cssVar("--bg-panel", "#1e222a");
                ctx.strokeStyle = col;
                ctx.fillRect(sc.x + 12, sc.y - 22, tw + 10, 18);
                ctx.strokeRect(sc.x + 12, sc.y - 22, tw + 10, 18);
                ctx.fillStyle = cssVar("--text", "#e6e9ef");
                ctx.fillText(badge, sc.x + 17, sc.y - 9);
              }
            }
          } else if (wsTool.kind === "sitePad" && wsTool.firstCorner && curWorld) {
            const a = worldToScreen(cam, wsTool.firstCorner.x, wsTool.firstCorner.y);
            const b = worldToScreen(cam, curWorld.x, curWorld.y);
            const rx = Math.min(a.x, b.x);
            const ry = Math.min(a.y, b.y);
            const rw = Math.abs(b.x - a.x);
            const rh = Math.abs(b.y - a.y);
            ctx.fillStyle = "rgba(34, 197, 94, 0.14)";
            ctx.strokeStyle = "#22c55e";
            ctx.lineWidth = 1.5;
            ctx.setLineDash([6, 4]);
            ctx.fillRect(rx, ry, rw, rh);
            ctx.strokeRect(rx, ry, rw, rh);
            ctx.setLineDash([]);
            const areaM2 =
              (Math.abs(curWorld.x - wsTool.firstCorner.x) / 1000) *
              (Math.abs(curWorld.y - wsTool.firstCorner.y) / 1000);
            const badge = [areaM2.toFixed(1), "m\u00b2"].join(" ");
            ctx.font = "600 11px ui-monospace, monospace";
            const tw = ctx.measureText(badge).width;
            ctx.fillStyle = cssVar("--bg-panel", "#1e222a");
            ctx.fillRect(rx + 4, ry + 4, tw + 10, 18);
            ctx.fillStyle = "#22c55e";
            ctx.fillText(badge, rx + 9, ry + 17);
          } else if (wsTool.kind === "siteSpot" && curWorld) {
            const sc = worldToScreen(cam, curWorld.x, curWorld.y);
            ctx.strokeStyle = "#22c55e";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(sc.x - 8, sc.y);
            ctx.lineTo(sc.x + 8, sc.y);
            ctx.moveTo(sc.x, sc.y - 8);
            ctx.lineTo(sc.x, sc.y + 8);
            ctx.stroke();
            const badge = `Z=${wsTool.elevation}`;
            ctx.font = "600 11px ui-monospace, monospace";
            const tw = ctx.measureText(badge).width;
            ctx.fillStyle = cssVar("--bg-panel", "#1e222a");
            ctx.fillRect(sc.x + 10, sc.y - 20, tw + 8, 17);
            ctx.fillStyle = "#22c55e";
            ctx.fillText(badge, sc.x + 14, sc.y - 8);
          } else if (wsTool.kind === "millworkPlace" && curWorld) {
            const preview = buildCabinetFootprintPreview(wsTool.spec, curWorld, wsTool.rotationDeg);
            const corners = preview.corners.map((p) => worldToScreen(cam, p.x, p.y));
            ctx.fillStyle = "rgba(167, 139, 250, 0.16)";
            ctx.strokeStyle = cssVar("--accent", "#a78bfa");
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            corners.forEach((p, idx) => {
              if (idx === 0) ctx.moveTo(p.x, p.y);
              else ctx.lineTo(p.x, p.y);
            });
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            const f0 = worldToScreen(cam, preview.frontEdge[0].x, preview.frontEdge[0].y);
            const f1 = worldToScreen(cam, preview.frontEdge[1].x, preview.frontEdge[1].y);
            ctx.strokeStyle = "#f59e0b";
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.moveTo(f0.x, f0.y);
            ctx.lineTo(f1.x, f1.y);
            ctx.stroke();
            const badge = `${wsTool.rotationDeg}\u00b0`;
            const sc = worldToScreen(cam, curWorld.x, curWorld.y);
            ctx.font = "600 11px ui-monospace, monospace";
            const tw = ctx.measureText(badge).width;
            ctx.fillStyle = cssVar("--bg-panel", "#1e222a");
            ctx.fillRect(sc.x + 10, sc.y - 20, tw + 8, 17);
            ctx.fillStyle = cssVar("--text", "#e6e9ef");
            ctx.fillText(badge, sc.x + 14, sc.y - 8);
          }
          ctx.restore();
        }

        if (
          draftingRef.current.dynamicInput &&
          (session.pickIsAnswer || gripEditRef.current) &&
          lastHudCursorRef.current
        ) {
          const { screen, plan } = lastHudCursorRef.current;
          const ucs = drawing.ucs.current;
          const elev = drawing.currentElevation;
          const onPlane = planToPlane(ucs, elev, plan);
          if (onPlane) {
            const ptUcs = toUcs(ucs, onPlane);
            const rawBase = constraintBase(gripEditRef.current?.base, session.pendingBasePoint);
            const baseUcs = rawBase ? toUcs(ucs, rawBase) : null;
            const hudText = formatDynamicInputHud({
              pointUcs: ptUcs,
              basePointUcs: baseUcs,
              units: useSettingsStore.getState().units,
            });
            drawDynamicInputHud(ctx, screen, hudText, stack.cssSize, {
              bg: cssVar("--bg-panel", "#1e222a"),
              border: cssVar("--border", "#3a404d"),
              fg: cssVar("--text", "#e6e9ef"),
            });
          }
        }

        if (draftingRef.current.collabShowCursors && drawing.activeSpace === MODEL_SPACE) {
          paintPeerPresence(ctx, cam, drawing, currentPeers());
        }

        // The UCS icon last, so it reads over everything (spec.md §16.3). On the
        // INTERACTION layer rather than the static one because it follows the
        // camera on every pan, and it is chrome — screen-space, like a grip.
        /**
         * ⚠ **One SETTING, two icons — because there are two frames.** In paper
         * space the model's icon was drawn at a MODEL coordinate, floating off
         * the paper in the grey and describing an origin that is not the sheet's.
         * Suppressing it stopped the lie and answered nothing: §16.3's rule is
         * that a drafter must never have to TEST which frame they are typing
         * into, and on a sheet that frame is the PAPER's, with its own 0,0.
         *
         * `UCSICON` governs both, because "show me where the origin is" is one
         * preference and a drafter who turned it off did not mean "except on
         * sheets".
         */
        if (draftingRef.current.ucsIcon) {
          const { w, h } = stack.cssSize;
          if (drawing.activeSpace === MODEL_SPACE) {
            drawUcsIcon(ctx, cam, drawing.ucs.current, w, h, {
              idle: cssVar("--text-dim", "#8b93a1"),
              active: cssVar("--accent", "#a78bfa"),
              background: cssVar("--canvas-bg", "#14161a"),
              axisX: cssVar("--triad-x", "") || undefined,
              axisY: cssVar("--triad-y", "") || undefined,
            });
          } else {
            /**
             * ⚠ **The ACCENT, not paper ink** — the icon straddles the page edge
             * wherever it stands, because the paper origin is a CORNER. See
             * `drawPaperSpaceIcon`, where two rounds of looking settled it.
             */
            drawPaperSpaceIcon(ctx, cam, w, h, {
              ink: cssVar("--accent", "#a78bfa"),
              background: cssVar("--sheet-backdrop", "#14161a"),
            });
          }
        }
      }),
      );
    };

    const scheduleAll = () => {
      if (!staticFrame) staticFrame = requestAnimationFrame(paintStatic);
      if (!overlayFrame) overlayFrame = requestAnimationFrame(paintOverlay);
    };
    const scheduleOverlay = () => {
      if (!overlayFrame) overlayFrame = requestAnimationFrame(paintOverlay);
    };

    scheduleAll();

    /**
     * §7.5b's underlay paint arrives asynchronously and the painter is
     * synchronous, so the first frame after an attach necessarily draws the
     * placeholder.
     *
     * ⚠ Without this the page would appear only on the next unrelated repaint —
     * **a drafter who attaches an underlay and does not move the mouse would
     * watch a placeholder indefinitely**, which reads as a failed attach.
     */
    const offUnderlay = onUnderlayPaintReady(scheduleAll);

    /**
     * A restored view (spec.md §16.4) waiting for the pane to have a size.
     *
     * Found by driving the app: restoring a view while the 3D pane was in front
     * left the 2D pane at a zoom of zero, because a hidden dock panel reports a
     * size of nothing and a window fitted into no pixels is not a camera. The
     * request is HELD instead and applied when the pane next has somewhere to
     * draw — which is the moment the drafter looks at it.
     */
    let pendingWindow: { centre: Point; halfHeight: number } | null = null;
    /**
     * ZOOM Previous's pane view, held for a size as `pendingWindow` is — a
     * window fitted into a hidden panel's zero pixels is not a camera.
     */
    let pendingShow: { centre: Point; halfHeight: number } | null = null;
    const applyPendingShow = () => {
      if (!pendingShow) return false;
      const { w, h } = stack.cssSize;
      if (w < 2 || h < 2) return false;
      const want = pendingShow;
      pendingShow = null;
      // ⚠ Straight onto the PANE's camera, not through `applyView`: the entry is
      // the space's own view (a viewport's are restored on the entity by the
      // command), and `applyView` would both aim it through an activated window
      // and RECORD it — and Previous must not push.
      camRef.current = paneCamera({ kind: "pane", ...want }, w, h);
      opening.moved = true;
      publish();
      opening.record(camRef.current, w, h);
      scheduleAll();
      return true;
    };

    const applyPendingWindow = () => {
      if (!pendingWindow) return false;
      const { w, h } = stack.cssSize;
      if (w < 2 || h < 2) return false;
      const want = pendingWindow;
      pendingWindow = null;
      // Through the activated viewport when there is one: a named view restored
      // while editing the model through a window re-aims THAT window, which is
      // the same thing every other navigation gesture does here (§9).
      applyView((_cam, region) => windowCamera(want.centre, want.halfHeight, region.w, region.h));
      return true;
    };

    const ro = new ResizeObserver(() => {
      stack.resize();
      // Where this pane sits on screen — "All four" tiles by it (`setPaneRect`).
      setPaneRect(drawingPaneRectKey(drawing.id), host.getBoundingClientRect());
      const { w, h } = stack.cssSize;
      const settled = opening.settle(w, h);
      if (settled) {
        camRef.current = settled;
      } else {
        // A moved camera keeps its scale and offset through a resize, so what
        // the pane SHOWS changed — and that is what the next SAVE should write.
        opening.record(camRef.current, w, h);
      }
      applyPendingWindow();
      applyPendingShow();
      // A view asked of the active tab before it had pixels lands now.
      gate.flush();
      // ⚠ A resize also publishes: dockview may lay the fronted tab out AFTER
      // the switch, and the switch's own publish then had no size to publish.
      publish();
      scheduleAll();
    });
    ro.observe(host);

    /**
     * Geometry or selection changed — or the drawing was handed new contents.
     *
     * ⚠⚠ **The second is how an OPEN reaches this pane.** OPEN mints the tab
     * before it reads the file, so the pane is usually already showing the empty
     * drawing when `adoptFrom` fills it; `refresh` notices the new opening and
     * the camera is framed on what arrived. A pane that mounts AFTER the
     * contents frames them at mount instead, through the same `refresh`.
     */
    const offDrawing = drawing.subscribe(() => {
      if (opening.refresh()) {
        // A named view restore still waiting for a size was asked of the OLD
        // contents — and so was every view ZOOM Previous could go back to.
        pendingWindow = null;
        pendingShow = null;
        gate.drop();
        forgetViewHistory(drawing.id);
        const { w, h } = stack.cssSize;
        const settled = opening.settle(w, h);
        if (settled) {
          camRef.current = settled;
          publish();
        }
      }
      scheduleAll();
    });

    // --- §9's SPACE ACTIVATION: the second camera ---------------------------
    //
    // The pane PAINTS through `camRef` — the sheet, its title block, its
    // windows. With a viewport activated it READS through a second camera,
    // `viewportCamera(paper, v)`, which is the very camera the renderer already
    // draws that window's model geometry with. That is the whole of "commands
    // and coordinates operate on the model": one camera for the paint, another
    // for the pointer, and they are the same function.
    //
    // Derived on every use rather than cached, for the reason the drawing
    // camera itself is a ref: the paper camera changes on every wheel notch and
    // pan frame, and a cached model camera would be a frame stale exactly while
    // the drafter is moving — which is where a point pick lands wrong.

    /** A pane-screen point in PAPER coordinates, whatever is activated. */
    const paperAt = (e: { clientX: number; clientY: number }): Point => {
      const r = host.getBoundingClientRect();
      return screenToWorld(camRef.current, e.clientX - r.left, e.clientY - r.top);
    };

    /**
     * Is this PAPER point inside the viewport's window?
     *
     * Through §9's LOOP, so a double-click in the corner a circular window does
     * not cover falls through to the sheet — "clipped to that shape" has to mean
     * the same thing for the pointer as it does for the ink.
     */
    const insideViewport = (v: ViewportEntity, p: Point): boolean =>
      insideViewportLoop(v, p);

    /**
     * The viewport under a paper point, if the pane is showing a sheet.
     *
     * The SMALLEST containing window wins rather than the first found, because
     * entity order is a Map's insertion order and a drafter pointing into a
     * detail window drawn over an overall one means the detail. Deterministic
     * either way, which the iteration order is not.
     */
    const viewportUnder = (p: Point): ViewportEntity | null => {
      let best: ViewportEntity | null = null;
      const box = { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y };
      for (const e of drawing.queryDisplayVisible(box)) {
        if (e.type !== "viewport" || !insideViewport(e, p)) continue;
        // By AREA, not `width × height`: a circular window drawn inside a big
        // rectangular one has the same bounding box as the rectangle it fits in.
        if (!best || viewportArea(e) < viewportArea(best)) best = e;
      }
      return best;
    };

    /**
     * A pane region a camera gesture applies to, in pane-screen px: the whole
     * pane in paper space, the activated window inside it.
     */
    type Region = { x: number; y: number; w: number; h: number };

    /** Which viewport a lock refusal has already been reported for. */
    let lockWarned: string | null = null;

    /**
     * How a view change is RECORDED for ZOOM Previous: one change (`"step"`, a
     * ZOOM option or a named view), part of a continuous gesture (a run — the
     * wheel, a middle-drag), or not at all (`"none"`).
     */
    type ViewRecord = "step" | "none" | Omit<ViewRun, "now">;

    /**
     * Pan, zoom or frame — through the activated viewport when there is one
     * (spec.md §9).
     *
     * `fn` receives a camera whose offsets are LOCAL to the region, so
     * `fitBounds` and `windowCamera` centre on the window rather than on the
     * pane, and a cursor anchor is localised by subtracting `r.x`/`r.y`. The
     * result is translated back, and — inside a viewport — inverted into the
     * two fields the entity stores.
     *
     * ⚠ **A LOCKED viewport refuses, and the gesture falls back to the sheet.**
     * That refusal is the first behaviour VPLOCK has ever had: `locked` reached
     * only the frame's dash pattern before this, because until model space could
     * be activated through a window there was no pan or zoom that could destroy
     * its scale. A gesture that did NOTHING would read as a broken wheel, and
     * moving the paper camera changes no drawing state, so it cannot be the
     * accident §9 wants prevented.
     */
    const applyView = (
      fn: (cam: CameraState, r: Region) => CameraState,
      how: ViewRecord = "step",
      skipStatic = false,
    ): void => {
      const { w, h } = stack.cssSize;
      const v = activeVp();
      // ⚠ The camera BEFORE, for the history: `camRef.current` is replaced,
      // never mutated, so this is the view the change started from.
      const beforeCam = camRef.current;
      const record = (key: string, before: SavedView, after: SavedView) => {
        if (how === "none" || realtimeOn()) return;
        history().note(key, before, after, how === "step" ? undefined : { ...how, now: performance.now() });
      };
      const rect = v ? viewportScreenRect(camRef.current, v) : null;
      const region: Region = rect
        ? { x: rect.x, y: rect.y, w: rect.width, h: rect.height }
        : { x: 0, y: 0, w, h };
      const cam = v ? viewportCamera(camRef.current, v) : camRef.current;
      const local = { ...cam, offsetX: cam.offsetX - region.x, offsetY: cam.offsetY - region.y };
      const moved = fn(local, region);
      const next = {
        ...moved,
        offsetX: moved.offsetX + region.x,
        offsetY: moved.offsetY + region.y,
      };

      if (v) {
        const { target, scale } = viewportFromCamera(camRef.current, v, next);
        const before = viewportView(v);
        if (drawing.setViewportWindow(v.id, target, scale)) {
          record(historyKey(drawing.activeSpace, v.id), before, viewportView({ id: v.id, target, scale }));
          scheduleAll();
          return;
        }
        if (lockWarned !== v.id) {
          lockWarned = v.id;
          session.echo(t("viewport.echo.locked"));
        }
        // Fall through: the gesture moves the SHEET's camera.
        const paperLocal = {
          ...camRef.current,
          offsetX: camRef.current.offsetX - region.x,
          offsetY: camRef.current.offsetY - region.y,
        };
        const paperMoved = fn(paperLocal, region);
        camRef.current = {
          ...paperMoved,
          offsetX: paperMoved.offsetX + region.x,
          offsetY: paperMoved.offsetY + region.y,
        };
      } else {
        camRef.current = next;
      }
      // The PANE's camera moved — the sheet's inside a locked window, which is
      // why `historyKeyFor` files a locked window's changes under the sheet.
      record(historyKey(drawing.activeSpace, null), paneView(beforeCam, w, h), paneView(camRef.current, w, h));
      opening.moved = true;
      publish();
      // What the next SAVE writes — a document setting, never an edit, so the
      // drawing is not marked modified by looking at it (`Drawing.savedView`).
      opening.record(camRef.current, w, h);
      if (skipStatic) scheduleOverlay();
      else scheduleAll();
    };

    // --- input -------------------------------------------------------------
    const worldAt = (e: { clientX: number; clientY: number }) => {
      const r = host.getBoundingClientRect();
      return screenToWorld(icam(), e.clientX - r.left, e.clientY - r.top);
    };

    /**
     * Run the raw cursor through the constraint pipeline, and record what the
     * pipeline decided so the interaction layer can show it.
     *
     * The aperture is converted from screen px to world units here, which is what
     * keeps snap reach constant at any zoom (spec.md §2.5).
     */
    const constrained = (raw: Point, force = false): Point => {
      // Snapping only applies while a command is asking for a coordinate, or
      // while placing a hot grip. When idle, a click SELECTS — showing a snap
      // marker there would promise a precision pick that is not going to happen,
      // and the markers flickering under an idle cursor are pure noise.
      //
      // WHICH requests a coordinate answers is the session's to say
      // (`pickIsAnswer`), not this pane's: the two lists disagreed, and the
      // disagreement is what left an angle prompt previewing a rotation it could
      // not commit.
      if (!force && !session.pickIsAnswer) {
        snapRef.current = null;
        trackRef.current = null;
        otrackRaysRef.current = [];
        bimInferenceRef.current = null;
        return raw;
      }
      const d = draftingRef.current;
      // The APERTURE is a screen distance, so it converts through whichever
      // camera the pointer is being read by — inside a §9 viewport at 1:48 the
      // same ten pixels are a much larger reach in model units, which is exactly
      // what keeps snap feel constant (§2.5).
      const cam = icam();
      const settings: ConstraintSettings = {
        gridSnap: d.gridSnap,
        snapSpacing: d.snapSpacing,
        // §2.3: the SAME two settings reach the lattice and the constraint
        // pipeline, so what a drafter sees and what the cursor does cannot
        // disagree about which grid is in force.
        isometric: d.isometric,
        isoplane: d.isoplane,
        ortho: d.ortho,
        polar: d.polar,
        // §1.1's angle override, for the point being picked right now. It
        // outranks both modes above — see `ConstraintSettings.angleLock`.
        angleLock: session.pendingAngleLock,
        polarIncrement: d.polarIncrement,
        polarThreshold: d.polarThreshold,
        osnap: d.osnap,
        snaps: d.snaps,
        // The frame grid snap rounds to and the axes Ortho locks to (§16.3),
        // and the elevation that offsets its plane along its own normal (§16.8).
        ucs: drawing.ucs.current,
        elevation: drawing.currentElevation,
        acquired: acquiredRef.current,
        parallelRefs: parallelRefsRef.current,
        otrack: d.otrack && d.osnap,
        otrackPoints: otrackPointsRef.current,
      };
      /**
       * ⚠ **A HOT GRIP IS ITS OWN BASE POINT**, and without this line Ortho and
       * Polar did nothing at all during a grip edit.
       *
       * Both are constraints RELATIVE to somewhere: Ortho locks the cursor to the
       * axes through the base, Polar to increments of angle from it. The only base
       * on offer here was `session.pendingBasePoint` — the point an active COMMAND
       * is measuring from — and a grip drag has no active command, so the base was
       * null and the pipeline had nothing to constrain against. Ortho looked
       * broken because it was inert. Reported in use.
       *
       * The grip's own base is the right answer and the obvious one: §6.11 says a
       * grip edit is targeted, and `edit.base` is where the grip was when it went
       * hot — which is exactly the point a drafter is dragging away from.
       */
      const base = constraintBase(gripEditRef.current?.base, session.pendingBasePoint);
      const r = constrain(
        drawing,
        raw,
        screenToWorldDist(cam, d.aperturePx),
        settings,
        base,
        documentKindOf(drawing) === "ambd" ? altRef.current : shiftRef.current,
        currentOverride(),
      );
      snapRef.current = r.snap;
      // §2.5's EXTENSION acquires here, and this is the whole of the gesture:
      // an ENDPOINT snap that actually fired is remembered, so moving out along
      // that entity afterwards finds its continuation. No dwell timer, because
      // the snap engine is a pure function of a cursor position and a timer
      // would make it a function of time — and no new gesture to explain,
      // because passing over the end of a wall is what a drafter already does.
      if (r.snap && r.snap.kind === "endpoint" && r.snap.entityId) {
        acquiredRef.current = acquire(acquiredRef.current, {
          at: r.snap.point,
          entityId: r.snap.entityId,
        });
      }
      if (
        d.otrack &&
        r.snap &&
        r.snap.kind !== "nearest" &&
        r.snap.kind !== "extension" &&
        r.snap.kind !== "parallel"
      ) {
        otrackPointsRef.current = acquireOtrack(otrackPointsRef.current, {
          at: r.snap.point,
          entityId: r.snap.entityId,
        });
      }
      otrackRaysRef.current = r.otrackRays ?? [];
      /**
       * §2.5's PARALLEL acquires here, and its gesture is a HOVER rather than
       * Extension's fired snap — see `parallel.ts` for why neither a dwell nor
       * Extension's own rule would do.
       *
       * ⚠ The entity under the PICKBOX, which is the same question a click asks,
       * so what a drafter acquires is what they would have selected had they
       * clicked. A curve gives no direction and acquires nothing.
       *
       * ⚠⚠ Only while a point is WANTED. Hovering the drawing with nothing asking
       * would fill the references with whatever the cursor crossed on its way to
       * the command line, and the first parallel track of the next command would
       * come from a wall the drafter had forgotten passing.
       */
      if (settings.osnap && d.snaps.parallel && session.pickIsAnswer) {
        const over = drawing.pick(raw, screenToWorldDist(cam, d.aperturePx));
        const dir = over ? directionAt(drawing.displayed(over), raw) : null;
        if (over && dir) {
          parallelRefsRef.current = acquireParallel(parallelRefsRef.current, {
            dir,
            entityId: over.id,
          });
        }
      }
      // The base comes back from the pipeline in PLAN, projected there beside
      // the angle it is drawn with — a command's own base point is a
      // construction-plane coordinate and would draw the vector from the wrong
      // place on a tilted plane (§16.1).
      trackRef.current =
        r.trackingBase && r.trackingAngle !== null
          ? { base: r.trackingBase, angle: r.trackingAngle }
          : null;
      if (documentKindOf(drawing) === "ambd" && !r.snap) {
        const bimInf = getBimCanvasHooks()?.infer(
          drawing,
          raw,
          screenToWorldDist(cam, d.aperturePx),
          base,
          shiftRef.current,
        );
        bimInferenceRef.current = bimInf ?? null;
        if (bimInf) return bimInf.point;
      } else {
        bimInferenceRef.current = null;
      }
      return r.point;
    };

    /**
     * Every selected-entity grip at a screen position — a corner, not one line's
     * end (spec.md §6.11).
     *
     * The candidate list is built here because "which entities have grips at all"
     * is a question about the drawing; WHICH of the coincident ones join is
     * `gripsAt`'s decision, and it is made on the grips' roles.
     */
    const gripAt = (raw: Point): GripTarget[] => {
      const tol = screenToWorldDist(
        icam(),
        Math.max(GRIP_PX, useSettingsStore.getState().drafting.gripSizePx),
      );
      const candidates: GripCandidate[] = [];
      for (const id of drawing.selected) {
        const source = drawing.get(id);
        if (!source || !drawing.visible(source)) continue;
        if (!drawing.grippable(source)) continue;
        // Resolved (§8.8), so a grip is where it is DRAWN — the renderer's
        // selection pass does the same, and the two agreeing is the whole
        // reason both go through `displayed`.
        const shown = drawing.displayed(source);
        // Hit-tested in WORLD units converted from the grip's SCREEN size, so
        // the target stays the same number of pixels at any zoom (spec.md §6.11).
        // §17.6: the block table, so a component's parameter handles are
        // pickable. The renderer DRAWS with the same lookup; the two lists must
        // be the same or a diamond on screen answers to a different parameter.
        const blocks = (bid: string) => drawing.block(bid);
        candidates.push({
          entityId: id,
          points: gripPoints(shown, blocks),
          roles: gripRoles(shown, blocks),
        });
      }
      // ⚠ Grips JOIN when they are within one PIXEL of the nearest one, not
      // within the grip's 8 px reach of the cursor (`gripsAt`).
      return gripsAt(candidates, raw, tol, screenToWorldDist(icam(), 1));
    };

    /**
     * The dropped point in the frame an ENTITY's coordinates live in (§16.1).
     *
     * ⚠⚠ `constrain` returns a PLAN point — its `out()` ends in
     * `planeToPlan(...)` — while `applyGripMode` works on an entity whose
     * vertices are two numbers in its own plane. On the world plane those are
     * the same numbers, which is why a grip edit has always worked without this
     * and why nothing caught it: the conversion was the identity for every
     * drawing that never left the plan.
     *
     * ⚠ Null when the plane is EDGE-ON (§16.3), where the pane has no answer to
     * give. The caller does nothing rather than inventing one.
     */
    const gripPointOnPlane = (to: Point): Point | null =>
      planToPlane(drawing.ucs.current, drawing.currentElevation, to);

    const snapPaperViewportPoint = (
      edit: { targets: { original: Entity; indices: number[] }[]; mode: GripMode; base: Point; reference: Point | null },
      at: Point,
    ): { at: Point; guides: readonly PaperSnapGuide[] } => {
      const layout = drawing.layout(drawing.activeSpace);
      if (!layout || edit.targets.length !== 1 || edit.targets[0]!.original.type !== "viewport") {
        return { at, guides: [] };
      }
      const orig = edit.targets[0]!.original;
      const moved = applyGripMode(
        orig,
        { mode: edit.mode, base: edit.base, reference: edit.reference, indices: edit.targets[0]!.indices },
        at,
        (bid) => drawing.block(bid),
        drawing.annotationScale,
      );
      if (!moved || moved.type !== "viewport") return { at, guides: [] };
      const movingRect = {
        minX: moved.center.x - moved.width / 2,
        minY: moved.center.y - moved.height / 2,
        maxX: moved.center.x + moved.width / 2,
        maxY: moved.center.y + moved.height / 2,
      };
      const peers = [...layout.space.all()]
        .filter((e): e is ViewportEntity => e.type === "viewport" && e.id !== orig.id)
        .map((v) => ({
          minX: v.center.x - v.width / 2,
          minY: v.center.y - v.height / 2,
          maxX: v.center.x + v.width / 2,
          maxY: v.center.y + v.height / 2,
        }));
      const minDim = Math.min(layout.paper.width, layout.paper.height);
      const m = Math.max(0.25, minDim * 0.025);
      const printable = { minX: m, minY: m, maxX: layout.paper.width - m, maxY: layout.paper.height - m };
      const thresh = Math.max(minDim * 0.012, 8 / Math.max(1e-6, icam().scale));
      const snap = computePaperSnapGuides(movingRect, peers, printable, thresh);
      if (snap.guides.length === 0) return { at, guides: [] };
      return {
        at: { x: at.x + snap.dx, y: at.y + snap.dy },
        guides: snap.guides,
      };
    };

    /** Preview the hot grip's edit on the ghost layer. */
    const previewGrip = (to: Point): void => {
      const edit = gripEditRef.current;
      if (!edit) return;
      const rawAt = gripPointOnPlane(to);
      if (!rawAt) return;
      const paperSnap = snapPaperViewportPoint(edit, rawAt);
      const at = paperSnap.at;
      session.ghost.clear();
      for (const g of paperSnap.guides) {
        if (g.axis === "x") session.ghost.line({ x: g.at, y: g.from }, { x: g.at, y: g.to });
        else session.ghost.line({ x: g.from, y: g.at }, { x: g.to, y: g.at });
      }
      const tol = 0.33 / icam().scale;
      const constrainedDrag =
        edit.mode === "stretch" && edit.targets.length > 0 && drawing.constraints().length > 0
          ? solveConstrainedGripDrag(drawing, edit.targets[0].original, edit.targets[0].indices[0], at)
          : null;
      if (constrainedDrag) {
        const ctx = previewContext(drawing, tol);
        for (const next of constrainedDrag.after) {
          for (const span of previewPaths(projectToPlan(next), tol, ctx)) {
            session.ghost.polyline(span);
          }
        }
      } else {
        // Every target previewed, so a corner shows BOTH lines following the
        // cursor — the picture is half of what makes the gesture legible.
        for (const t of edit.targets) {
          const next = applyGripMode(t.original, { ...edit, indices: t.indices }, at, (bid) =>
            drawing.block(bid),
          // ⚠⚠ The SCALE the drop was measured at. A table's grips are derived
          // from `colWidths`/`rowHeights`, which `atScale` scales, so an
          // annotative table's edge sits somewhere the authored numbers do not
          // know about — without this a column landed at twice the distance it
          // was dragged. ⚠ Both call sites, and they must stay the same one: a
          // commit that landed anywhere other than where the ghost showed would
          // be the worst of both.
          drawing.annotationScale,
          );
          // ⚠ PROJECTED before it is drawn. The edited entity is still in its own
          // plane; the ghost layer paints in the pane's plan. Without this a
          // tilted preview drew at the entity's raw ordinates — somewhere else
          // entirely — while the committed result landed correctly.
          // ⚠⚠ The PREVIEW seam, not `flatten`. A table's grips are exactly what
          // the note above is about, and `flatten` returns nothing for a table —
          // so dragging a column edge previewed NOTHING while the commit landed
          // correctly. `flatten` answers what TRIM may cut; this asks what the
          // entity looks like. ⚠ The same `tol` on both sides of the seam: the
          // context's tolerance governs the annotation half.
          if (next) {
            const ctx = previewContext(drawing, tol);
            for (const span of previewPaths(projectToPlan(next), tol, ctx)) {
              session.ghost.polyline(span);
            }
          }
        }
      }
      // Rotate and Scale are relative gestures, so show what they measure from.
      // ⚠ Both of these are construction-plane points and the ghost is drawn in
      // the plan, so both are projected — the marker sat at the wrong place on a
      // tilted plane for the same reason the preview did.
      const basePlan = planeToPlan(drawing.ucs.current, drawing.currentElevation, edit.base);
      if (modeNeedsReference(edit.mode) && edit.reference) {
        session.ghost.line(
          basePlan,
          planeToPlan(drawing.ucs.current, drawing.currentElevation, edit.reference),
        );
      }
      session.ghost.marker(basePlan);
    };

    /** Commit the hot grip's edit as one undoable step, then cool it. */
    /**
     * Consume the one-shot snap override (spec.md §2.5: "for the next pick").
     *
     * Called at the moment a point is COMMITTED, never from `constrained()` —
     * that runs on every cursor move to draw the preview, so clearing there
     * would burn the override before the user ever clicked, and the marker would
     * show the forced type for exactly one frame.
     */
    const consumeOverride = (): void => {
      armOverride(null);
      // §2.5's EXTENSION acquisitions go at the same moment and for the same
      // reason the override does: "an override that outlived its command would
      // fire on some unrelated later pick with nothing on screen to explain
      // why." An extension ray is worse, because it is invisible until the
      // cursor happens to cross it. Both are per-pick memory, so both are
      // forgotten by the same call — including on Escape, which routes here.
      acquiredRef.current = [];
      parallelRefsRef.current = [];
      otrackPointsRef.current = [];
      otrackRaysRef.current = [];
    };

    const commitGrip = (to: Point): void => {
      // ⚠ Same conversion as the preview, and it must be the SAME one: a commit
      // that landed anywhere other than where the ghost showed would be the
      // worst of both.
      const at = gripPointOnPlane(to);
      if (!at) return;
      commitGripOnPlane(at);
    };

    /**
     * The commit itself, from a point ALREADY on the construction plane — what a
     * typed answer is (`hotGripInput.ts`: the session resolves it there), so it
     * comes in here rather than through the plan-point door above.
     *
     * `gesture` replaces the mode's state where a typed answer says more than a
     * point does — a typed angle or factor is its own reference
     * (`typedGripGesture`).
     */
    const commitGripOnPlane = (rawAt: Point, gesture?: GripEditState): void => {
      const live = gripEditRef.current;
      if (!live) return;
      const edit = gesture ? { ...live, ...gesture } : live;
      const at = gesture ? rawAt : snapPaperViewportPoint(edit, rawAt).at;
      consumeOverride();
      const before: Entity[] = [];
      // ⚠ A SET, and reported once for the whole gesture: moving eight
      // annotative dimensions is one thing the drafter did, and eight
      // identical sentences would bury the one that matters.
      const refusals = new Set<StringKey>();
      const after: Entity[] = [];
      const constrainedDrag =
        !gesture &&
        edit.mode === "stretch" &&
        edit.targets.length > 0 &&
        drawing.constraints().length > 0
          ? solveConstrainedGripDrag(drawing, edit.targets[0].original, edit.targets[0].indices[0], at)
          : null;
      if (constrainedDrag) {
        before.push(...constrainedDrag.before);
        after.push(...constrainedDrag.after);
      } else {
        for (const t of edit.targets) {
          const next = applyGripMode(t.original, { ...edit, indices: t.indices }, at, (bid) =>
            drawing.block(bid),
          // ⚠⚠ The SCALE the drop was measured at. A table's grips are derived
          // from `colWidths`/`rowHeights`, which `atScale` scales, so an
          // annotative table's edge sits somewhere the authored numbers do not
          // know about — without this a column landed at twice the distance it
          // was dragged. ⚠ Both call sites, and they must stay the same one: a
          // commit that landed anywhere other than where the ghost showed would
          // be the worst of both.
          drawing.annotationScale,
          );
          // ⚠ Per target rather than all-or-nothing: a corner whose second line
          // would become degenerate must not stop the first from moving. Each
          // entity's own `applyGripMode` already refuses its own degenerate case.
          if (next) {
            /**
             * ⚠⚠ **§8.8's PER-SCALE POSITION IS AUTHORED HERE AND NOWHERE ELSE.**
             *
             * The format owner's documented rule is the design: *"you can only
             * modify the representation that matches the current annotation scale
             * with grip editing. Standard editing commands, such as MOVE and SCALE,
             * cannot be used to modify representations of an annotative object."*
             * So this seam is the whole of it, and `translateEntity`'s twelve other
             * callers keep moving whole objects, which is what they are for.
             *
             * ⚠ Both entities handed over DISPLAYED, because that is the grip the
             * drafter grabbed: `classifyGripEdit` subtracts displayed from displayed,
             * so an existing nudge is not folded into the new one and doubled.
             */
            const outcome = classifyGripEdit(
              t.original,
              drawing.displayed(t.original),
              drawing.displayed(next),
              { ...edit, indices: t.indices },
              drawing.annotationScale,
              (bid) => drawing.block(bid),
            );
            if (outcome.kind === "refused") refusals.add(outcome.key);
            before.push(t.original);
            after.push(outcome.kind === "nudge" ? outcome.entity : next);
          }
        }
      }
      gripEditRef.current = null;
      gripRef.current = { ...gripRef.current, hot: null };
      session.ghost.clear();
      if (before.length) {
        // §6.10: a parameter grip names itself. "Stretch" is what the MODE is
        // called and what every other grip does — nothing is stretched when a
        // count changes, and the History panel is read to find a step to go back
        // to. Found by driving, in the panel.
        //
        // ⚠ Named from the PRIMARY target, and ONE step for all of them: moving a
        // corner is one thing the drafter did, so one Undo must put it back.
        const primary = edit.targets[0];
        const label =
          (edit.mode === "stretch" &&
            gripStretchLabel(primary.original, primary.indices[0], (bid) => drawing.block(bid))) ||
          gripModeLabel(edit.mode);
        historyFor(drawing).execute(new ModifyEntitiesCommand(drawing, before, after, label));
      }
      // ⚠ AFTER the history step, so the sentence follows the edit it
      // describes rather than arriving before it in the command line.
      for (const key of refusals) session.echo(t(key), "info");
      scheduleAll();
    };

    const trackpadDetector2d = new TrackpadStickyDetector();
    let gesturePrevScale = 1;
    let lastGestureChangeMs = 0;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      opening.moved = true;
      const r = host.getBoundingClientRect();
      const gesture = trackpadDetector2d.classify2d(e, draftingRef.current.trackpadNav3d);
      if (gesture.kind === "pan") {
        applyView(
          (cam) => pan(cam, -gesture.dx, -gesture.dy),
          { id: "wheelPan", idleMs: WHEEL_SETTLE_MS },
        );
        return;
      }
      if (
        gesture.kind === "pinchZoom" &&
        shouldIgnoreCtrlWheelForSafariGesture(performance.now(), lastGestureChangeMs)
      ) {
        return;
      }
      // ⚠ The event's SIZE is used, not just its sign: a trackpad nudge and a
      // full detent used to zoom identically. `deltaMode` is read too, because a
      // line-mode wheel reports ±3 where a pixel-mode one reports ±120.
      const factor =
        gesture.kind === "pinchZoom"
          ? pinchZoomScaleFactor(e.deltaY, draftingRef.current.zoomSpeed)
          : wheelZoomFactor(e.deltaY, e.deltaMode, draftingRef.current.zoomSpeed);
      if (factor === 1) return;
      // ⚠ A RUN: a spin is twenty notches and ONE change to ZOOM Previous.
      applyView(
        (cam, region) =>
          zoomAt(cam, e.clientX - r.left - region.x, e.clientY - r.top - region.y, factor),
        { id: "wheel", idleMs: WHEEL_SETTLE_MS },
      );
    };

    type WebKitGestureEvent = Event & { scale?: number; clientX?: number; clientY?: number };
    const onGestureStart = (e: WebKitGestureEvent) => {
      e.preventDefault();
      gesturePrevScale = typeof e.scale === "number" && e.scale > 0 ? e.scale : 1;
    };
    const onGestureChange = (e: WebKitGestureEvent) => {
      e.preventDefault();
      lastGestureChangeMs = performance.now();
      opening.moved = true;
      const nextScale = typeof e.scale === "number" && e.scale > 0 ? e.scale : gesturePrevScale;
      const factor = Math.max(0.5, Math.min(2.0, nextScale / gesturePrevScale));
      gesturePrevScale = nextScale;
      if (factor === 1) return;
      const r = host.getBoundingClientRect();
      const cx = typeof e.clientX === "number" ? e.clientX : r.left + r.width / 2;
      const cy = typeof e.clientY === "number" ? e.clientY : r.top + r.height / 2;
      applyView(
        (cam, region) => zoomAt(cam, cx - r.left - region.x, cy - r.top - region.y, factor),
        { id: "wheel", idleMs: WHEEL_SETTLE_MS },
      );
    };
    const onGestureEnd = (e: WebKitGestureEvent) => {
      e.preventDefault();
      gesturePrevScale = 1;
    };

    /**
     * The next entity under the cursor that EXACTLY OVERLAPS `of` there (§3.2,
     * `overlapsExactlyAt`), skipping `seen` — or null when there is none.
     *
     * ⚠ Walks the pick STACK, not just its next entry: a line crossing a pair of
     * duplicates may sit between them in draw order, and stopping at it would
     * hide the duplicate the cycle exists to reach.
     */
    const exactTwin = (
      of: Entity,
      at: Point,
      tol: number,
      seen: ReadonlySet<string>,
    ): Entity | null => {
      const pixel = screenToWorldDist(icam(), 1);
      const hitOf = (x: Entity) => (p: Point, t: number) => drawing.hitsAt(x, p, t);
      const skip = new Set(seen);
      for (let next = drawing.pick(at, tol, skip); next; next = drawing.pick(at, tol, skip)) {
        if (overlapsExactlyAt(hitOf(of), hitOf(next), at, tol, pixel)) return next;
        skip.add(next.id);
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      // ⚠ Pointing at the 2D pane makes IT the active viewport (decided
      // 2026-10-06): it takes the border, VIEW Save records its window, and a
      // model plot's "Current viewport" plots it. Announced only on a CHANGE —
      // this fires on every click of a drawing session.
      if (activeViewport(drawing.id) !== DRAWING_PANE) {
        setActivePane(DRAWING_PANE, drawing.id);
        bus.emit("vports:active", DRAWING_PANE);
      }
      // Middle button pans — transparently. The session is untouched, so a
      // command parked on `await getPoint` simply resumes afterwards against the
      // new camera (spec.md §2.1, §4.3).
      if (e.button === 1) {
        e.preventDefault();
        // Double-click is ZOOM EXTENTS (spec.md §2.2). Routed through the
        // registry rather than emitting `view:command` directly, so the gesture,
        // the typed `ZE` and a menu item are one code path with one log echo —
        // the same rule App.tsx follows for Ctrl+Z vs typed `U`. The first click
        // of the pair has already armed a pan; it ends on pointerup having moved
        // nothing, which is why this needs no unwinding.
        if (e.detail === 2) {
          const def = registry.get("view.zoomExtents");
          if (def) void session.run(def);
          return;
        }
        opening.moved = true;
        panRef.current = { x: e.clientX, y: e.clientY };
        panRun = `pan${++panSeq}`;
        host.setPointerCapture(e.pointerId);
        return;
      }
      if (e.button !== 0) return;

      // ⚠ A NEW left press while a drag is still "in progress" means its release
      // was never delivered — the press cannot happen otherwise. Abandoned here
      // as the platform's cancel would have done (`abandonGestures`), so one
      // lost release cannot make every later click do nothing.
      if (gripEditRef.current?.dragging || marqueeRef.current) abandonGestures();

      // ZOOM's REAL-TIME mode: a left press starts a zoom drag, and is not a
      // pick, a grip or a marquee. ⚠ Before the caret rule's `preventDefault`
      // only by position — it prevents the same blur, for the same reason.
      if (realtimeOn() && realtime) {
        e.preventDefault();
        realtime.drag = new RealtimeDrag(e.clientY, stack.cssSize.h);
        host.setPointerCapture(e.pointerId);
        return;
      }

      // Active workspace canvas tool (MEP click-to-route, Site pad/spot, Millwork place).
      const wsToolNow = getWorkspaceCanvasTool();
      if (wsToolNow && wsToolNow.drawingId === drawing.id) {
        e.preventDefault();
        const r = host.getBoundingClientRect();
        const pt = screenToWorld(icam(), e.clientX - r.left, e.clientY - r.top);
        if (wsToolNow.kind === "mepRoute") {
          if (e.detail >= 2 && wsToolNow.points.length >= 2) {
            const pts = wsToolNow.points;
            clearWorkspaceCanvasTool();
            wsToolNow.onCommit(pts);
          } else {
            appendMepRoutePoint(pt);
          }
        } else if (wsToolNow.kind === "sitePad") {
          if (!wsToolNow.firstCorner) {
            setSitePadFirstCorner(pt);
          } else {
            const a = wsToolNow.firstCorner;
            clearWorkspaceCanvasTool();
            wsToolNow.onCommit(
              Math.min(a.x, pt.x),
              Math.min(a.y, pt.y),
              Math.max(a.x, pt.x),
              Math.max(a.y, pt.y),
            );
          }
        } else if (wsToolNow.kind === "siteSpot") {
          wsToolNow.onPlace(pt.x, pt.y);
        } else if (wsToolNow.kind === "millworkPlace") {
          wsToolNow.onPlace(pt.x, pt.y, wsToolNow.rotationDeg);
        }
        return;
      }

      /**
       * ⚠⚠ **KEEP THE CARET IN THE COMMAND LINE.** Without this, mousedown's
       * default action moves focus off the input and onto `document.body`, and
       * from that moment **Enter does nothing** — so `LINE`, pick, pick, Enter
       * left the command running with no way to end it but Escape. Found by
       * doing exactly that.
       *
       * ⚠ **Restoring focus afterwards does NOT work and was tried first.** The
       * pick resolves here, the prompt re-arrives, and the effect in `App.tsx`
       * calls `focus()` — and then mousedown's default action runs and blurs it
       * again. The fix has to stop the blur, not race it.
       *
       * ⚠ `preventDefault` on pointerdown suppresses the focus change and the
       * text-selection drag; it does NOT suppress pointer events, so capture,
       * panning, window selection and grip drags are all unaffected. The middle
       * button already does this a few lines above for the same reason.
       */
      e.preventDefault();

      // The click that CLOSES an in-place editor is consumed by closing it.
      // The textarea's own blur has already committed the text by the time this
      // runs; letting the same click also select whatever is underneath would
      // make finishing a label a two-effect gesture, and the selection is
      // rarely the one wanted. A ref rather than the state above because this
      // handler is installed once and never re-created.
      if (textEditRef.current) {
        textEditRef.current = false;
        /**
         * ⛔⛔ **"The textarea's own blur has already committed the text" was
         * false from 2026-08-19**, when the caret rule above began calling
         * `preventDefault` on this very event — whose whole stated purpose is to
         * stop a press MOVING FOCUS. The textarea kept the caret, never blurred,
         * never committed, and this branch spent the click "closing" an editor
         * that stayed open: click-away-to-finish, which the prompt names, did
         * nothing (reported 2026-10-07: a click did nothing). Blurred HERE,
         * explicitly, so the editor's own `onBlur` commits exactly as before —
         * and where the press did move focus, it has already gone and this
         * finds nothing to blur.
         */
        const focused = document.activeElement;
        if (focused instanceof HTMLTextAreaElement && host.parentElement?.contains(focused)) {
          focused.blur();
        }
        return;
      }

      /**
       * §9's SPACE ACTIVATION, which is a DOUBLE-CLICK and nothing else:
       * "double-clicking inside a viewport activates model space through that
       * viewport … double-clicking outside returns to paper space".
       *
       * Before the text editor's double-click, because on a sheet the two would
       * otherwise race for the same gesture: a double-click inside a window
       * would open whatever model text happened to be under it instead of
       * entering the model. Inside the window that is ALREADY active it falls
       * through, so a second double-click on a label edits the label — which is
       * exactly the sequence a drafter uses.
       *
       * Only when idle: mid-command a double click is two clicks, and stealing
       * the second would abandon whatever was being drawn.
       */
      if (e.detail === 2 && !session.isBusy && drawing.activeSpace !== MODEL_SPACE) {
        const paper = paperAt(e);
        const under = viewportUnder(paper);
        const active = activeVp();
        if (under && under.id !== active?.id) {
          if (drawing.activateViewport(under.id)) {
            lockWarned = null;
            session.echo(
              t("viewport.echo.enterModel", { scale: formatScale(under.scale) }),
            );
          } else {
            // Named rather than silent: a double-click that appears to do
            // nothing is indistinguishable from a missed one.
            session.echo(
              t(under.on ? "viewport.refuse.directed" : "viewport.refuse.off"),
              "error",
            );
          }
          return;
        }
        if (!under && active) {
          drawing.deactivateViewport();
          session.echo(t("viewport.echo.backToSheet"));
          return;
        }
      }

      // A click OUTSIDE the activated window is not a coordinate in the model
      // and must not become one: the sheet is locked (§9), so there is nothing
      // there to select either. Ignored rather than passed to paper space, which
      // would edit the sheet from inside model space.
      const activeWindow = activeVp();
      if (activeWindow && !insideViewport(activeWindow, paperAt(e))) return;

      const world = worldAt(e);
      const tol = screenToWorldDist(icam(), PICKBOX_PX);

      // DOUBLE-CLICK ON TEXT opens the in-place editor (spec.md §14 gap 11).
      // The reflex every editor has, and the one gesture that makes editing a
      // label feel like editing rather than like running a command.
      //
      // Routed through the REGISTRY, like the middle-button zoom above: the
      // gesture, the typed `ED` and a future menu item are then one code path
      // with one log echo. It selects first because TEXTEDIT is
      // selection-first, which is also what puts the entity in the properties
      // palette while the editor is open.
      //
      // Only when idle: mid-command a double click is two clicks, and stealing
      // the second would abandon whatever was being drawn.
      if (e.detail === 2 && !session.isBusy) {
        const under = drawing.pick(world, tol);
        if (under?.type === "text") {
          drawing.setSelection([under.id]);
          const def = registry.get("modify.textedit");
          if (def) void session.run(def);
          return;
        }
        // §8.12: a double-click opens the CELL under the cursor in §8.2's
        // in-place editor.
        //
        // ⚠ **The gesture RUNS the command rather than reimplementing it.**
        // `TABLECELL` opens with a point prompt, so the click that started this
        // is handed straight to it as that point — which means the pointer route
        // and the typed route are the same code from the pick onward, and the
        // editor cannot end up placed by one rule when driven one way and by
        // another when driven the other. `MSPACE` and §9's activation
        // double-click are the same pairing.
        if (under?.type === "table") {
          const def = registry.get("modify.tablecell");
          if (def) {
            void session.run(def); // void-safe: session.run — see sessionRunNeverRejects.test.ts
            session.pointerPick(world, under.id, false);
          }
          return;
        }
        if (under?.type === "blockref") {
          const def = drawing.block(under.definitionId);
          if (def) {
            drawing.setSelection([under.id]);
            const cmd = registry.get("block.edit");
            if (cmd) {
              preselectBlockToEdit(def.name);
              void session.run(cmd).catch(() => {});
            }
          }
          return;
        }
      }

      // Mid-`getPoint`, a click is a COORDINATE and nothing else — no marquee, no
      // selection. Only an idle app or a pending selection step treats empty
      // space as the start of a drag. An ANGLE prompt is one of these too, and
      // was not: see `pickIsAnswer`.
      if (session.pickIsAnswer) {
        const hit = drawing.pick(world, tol);
        if (!hit && session.pendingDragRelease) {
          pointDragRef.current = { x: e.clientX, y: e.clientY };
          consumeOverride();
          session.pointerPick(world, null, e.shiftKey);
          return;
        }
        // The command receives the SNAPPED coordinate, never the raw cursor
        // (spec.md §2.5) — that is the entire promise of object snap.
        const picked = constrained(world);
        consumeOverride();
        session.pointerPick(picked, hit?.id ?? null, e.shiftKey);
        return;
      }

      // A hot grip awaiting placement: this click IS the destination.
      if (gripEditRef.current && !gripEditRef.current.dragging) {
        commitGrip(constrained(world, true));
        return;
      }

      // Grips beat both picking and the marquee — a click on a grip is an edit,
      // not a reselection. ⚠ Only with no command running: grips are not DRAWN
      // then (§6.11, `GripState.hidden`), and an invisible grip that still
      // caught clicks made EXTRUDE's height prompt start a grip STRETCH.
      // A SOLID's parameter grip RUNS its edit as a command (`solidGripCommand`):
      // the live preview, typed values and snaps are that prompt's, not a copy.
      // Checked before the ordinary grips, which a solid has only one of.
      if (!session.isBusy) {
        const r = host.getBoundingClientRect();
        const cam = icam();
        const hitPx = Math.max(GRIP_PX, useSettingsStore.getState().drafting.gripSizePx);
        const hit = gripUnder(
          selectedSolidGrips(drawing, false, true),
          (p) => worldToScreen(cam, p.x, p.y),
          { x: e.clientX - r.left, y: e.clientY - r.top },
          hitPx,
        );
        if (hit) {
          solidGripDragRef.current = { x: e.clientX, y: e.clientY };
          // Caught, not claimed `void-safe` — see the same call in `View3D`.
          session
            .run(solidGripCommand(hit.solidId, hit.grip.id))
            .catch((err: unknown) => reportError(err));
          return;
        }
        const cvHit = cvGripUnder(
          selectedSurfaceCvGrips(drawing, false).grips,
          (p) => worldToScreen(cam, p.x, p.y),
          { x: e.clientX - r.left, y: e.clientY - r.top },
          hitPx,
        );
        if (cvHit) {
          solidGripDragRef.current = { x: e.clientX, y: e.clientY };
          session
            .run(
              surfaceCvGripCommand(
                cvHit.surfaceId,
                cvHit.grip.faceIndex,
                cvHit.grip.uIndex,
                cvHit.grip.vIndex,
              ),
            )
            .catch((err: unknown) => reportError(err));
          return;
        }
      }

      const picked = session.isBusy ? [] : gripAt(world);
      if (picked.length) {
        // The PRIMARY is the grip under the cursor — the NEAREST hit, which
        // `gripsAt` puts first — and it is what the transform measures from and
        // what the History step is named for.
        const g = { entityId: picked[0].entityId, index: picked[0].indices[0] };
        const target = drawing.get(g.entityId);
        if (target) {
          const existing = gripEditRef.current;
          // Shift ADDS to the hot set, so several grips move in unison
          // (spec.md §6.11). Only grips on the same entity can be combined.
          // ⚠ And never a PARAMETER grip (§6.10): multi-grip stretch moves every
          // hot grip by one delta, which is meaningless for a handle that stands
          // for a number. Refused on BOTH sides — the new grip and the ones
          // already hot — because either half would produce the same incoherent
          // gesture.
          const roles = gripRoles(target, (bid) => drawing.block(bid));
          const existingPrimary = existing?.targets[0];
          const combining =
            e.shiftKey &&
            existingPrimary !== undefined &&
            existing!.targets.length === 1 &&
            existingPrimary.original.id === target.id &&
            roles[g.index] !== "parameter" &&
            existingPrimary.indices.every((i) => roles[i] !== "parameter");
          const indices = combining
            ? [...new Set([g.index, ...existingPrimary!.indices])]
            : [g.index];
          /**
           * ⚠⚠ **THE DISPLAYED ENTITY, because that is the grip the drafter grabbed**
           * — and this line was the odd one out of three readers.
           *
           * The renderer paints grips from `drawing.displayed(source)` and the hit test
           * above picks from `drawing.displayed(source)`; this read the AUTHORED entity.
           * For anything whose two forms differ the base was recorded somewhere the
           * drafter never clicked, and **every relative gesture measures from `base`** —
           * move, rotate, scale, mirror and a multi-grip stretch are all off by that
           * difference.
           *
           * ⚠ Measured in `gripsAtScale.test.ts`: an annotative TABLE at 1:2 has boundary
           * grips more than a unit from their authored positions, because `atScale`
           * scales `colWidths` and `rowHeights`. A non-annotative table is the control
           * and agrees exactly.
           */
          const gripWorld = gripPoints(drawing.displayed(target), (bid) => drawing.block(bid))[
            g.index
          ];
          /**
           * ⚠ **Shift-combining and a shared CORNER are different gestures**, and
           * combining wins when both could apply. Shift means "these grips of
           * THIS entity move together" (§6.11); a corner means "this point of
           * several entities moves". Applying both at once would silently make a
           * Shift-click add every coincident grip on every selected entity, which
           * is not what the modifier has ever meant.
           */
          const targets = combining
            ? [{ original: existingPrimary!.original, indices }]
            : picked
                // ⚠ `g`, not `t` — `t` is the translator, resolved in this file now.
                .map((g) => ({ original: drawing.get(g.entityId), indices: g.indices }))
                .filter((g): g is { original: Entity; indices: number[] } => Boolean(g.original));
          gripEditRef.current = {
            targets,
            dragging: true,
            mode: combining ? existing!.mode : "stretch",
            base: { ...gripWorld },
            press: { x: e.clientX, y: e.clientY },
            reference: null,
          };
          // Every hot grip is drawn hot, which is how a drafter sees that a
          // corner is about to move rather than one line's end.
          gripRef.current = {
            hover: g,
            hot: targets.map((g) => ({ entityId: g.original.id, indices: g.indices })),
          };
          host.setPointerCapture(e.pointerId);
          previewGrip(constrained(world, true));
          scheduleAll();
          return;
        }
      }

      if (
        !session.isBusy &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        documentKindOf(drawing) === "ambd"
      ) {
        const rect = host.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const dimHit = listeningDimRectsRef.current.find(
          (r) => sx >= r.x && sx <= r.x + r.w && sy >= r.y && sy <= r.y + r.h,
        );
        if (dimHit) {
          setEditingListeningDim({
            id: dimHit.id,
            x: dimHit.x + dimHit.w / 2,
            y: dimHit.y + dimHit.h / 2,
            value: dimHit.label,
          });
          return;
        }
        const gHandle = getBimCanvasHooks()?.beginGesture(drawing, world, tol);
        if (gHandle) {
          bimGestureRef.current = {
            handle: gHandle,
            press: { x: e.clientX, y: e.clientY },
            startWorld: world,
            tol,
            preview: null,
          };
          host.setPointerCapture(e.pointerId);
          scheduleOverlay();
          return;
        }
      }

      // Selection cycling (spec.md §3.2): repeated clicks in the same spot walk
      // through overlapping entities instead of re-picking the topmost forever.
      //
      // ⛔ **A cycle resumes only from the selection it made.** It used to
      // survive anything that changed the set in between — Esc, a command, a
      // marquee elsewhere — so click, Esc, click at the same spot selected the
      // entity UNDER the one just picked, which is the half of the 2026-10-07
      // report about an object being selected that the drafter did not intend. The previous click's
      // own effect on its entity is recorded below, and a set that no longer
      // shows it means somebody else has been here: the cycle starts over.
      //
      // ⛔ **And it steps ONLY to an entity that EXACTLY OVERLAPS the one picked**
      // (ruled 2026-10-07 — §3.2's own word, and the conventional rule). It
      // stepped to anything else within the pickbox, so a second click on a
      // selected line near where another CROSSED it selected the other line.
      // "Exactly overlaps" is `overlapsExactlyAt`'s, asked through the picker's
      // own hit test; with no such twin, the repeat click keeps what it has.
      const c = cycleRef.current;
      const sameSpot =
        c !== null &&
        Math.hypot(world.x - c.at.x, world.y - c.at.y) <= tol &&
        drawing.selected.has(c.last) === c.selected;
      let hit: Entity | null;
      let seen: { at: Point; seen: Set<string>; first: string } | null;
      const lastEntity = sameSpot ? drawing.get(c.last) : undefined;
      if (sameSpot && lastEntity) {
        const twin = exactTwin(lastEntity, world, tol, c.seen);
        if (twin) {
          hit = twin;
          seen = { at: c.at, seen: new Set([...c.seen, twin.id]), first: c.first };
        } else {
          // Round the whole stack, or no stack at all: back to where the cycle
          // began — which, with no twin, is the very entity already picked.
          hit = drawing.get(c.first) ?? lastEntity;
          seen = { at: c.at, seen: new Set([hit.id]), first: hit.id };
        }
      } else {
        hit = drawing.pick(world, tol);
        seen = hit ? { at: world, seen: new Set([hit.id]), first: hit.id } : null;
      }

      if (hit) {
        if (session.pendingKind === "selection") {
          if (e.shiftKey) session.pointerUnpickMany([hit.id]);
          else session.pointerPickMany([hit.id]);
        } else if (e.shiftKey) drawing.removeFromSelection([hit.id]);
        else if (e.ctrlKey || e.metaKey) drawing.addToSelection([hit.id]);
        else drawing.setSelection([hit.id]);
        // ⚠ Read AFTER the click has acted, so whatever it did — select, add,
        // remove, or nothing at all under a selection filter — is what the next
        // click expects to find.
        cycleRef.current = seen && {
          ...seen,
          last: hit.id,
          selected: drawing.selected.has(hit.id),
        };
        return;
      }
      cycleRef.current = null;

      // Empty space: begin a marquee. Which kind it becomes depends on the drag
      // direction, which is not known until the pointer moves.
      if (gripEditRef.current) return;
      const r = host.getBoundingClientRect();
      marqueeRef.current = {
        start: world,
        current: world,
        screenStart: { x: e.clientX - r.left, y: e.clientY - r.top },
      };
      host.setPointerCapture(e.pointerId);
    };

    /** The middle-drag in progress, as a history run — see `onPointerMove`. */
    let panSeq = 0;
    let panRun = "pan0";
    let panBlitTimer: ReturnType<typeof setTimeout> | null = null;
    let lastPresenceSent = 0;

    const onPointerMove = (e: PointerEvent) => {
      // ZOOM's REAL-TIME drag: about the centre of what the drag moves — the
      // pane, or the activated window — and recorded at the mode's END.
      const rt = realtime?.drag;
      if (rt) {
        const ratio = rt.step(e.clientY);
        if (ratio !== 1) {
          applyView((cam, region) => zoomAt(cam, region.w / 2, region.h / 2, ratio), "none");
        }
        return;
      }
      const p = panRef.current;
      if (p) {
        const dx = e.clientX - p.x;
        const dy = e.clientY - p.y;
        // On dense drawings or Low-Power mode, shift the cached static bitmap
        // immediately for 60 fps panning and debounce the full vector repaint.
        const d = useSettingsStore.getState().drafting;
        const wantBlit =
          !activeVp() &&
          (drawing.modelSpace().count >= 400 ||
            resolvePerformanceProfile(d.performanceMode).tier === "lowPower");
        const didBlit =
          wantBlit && stack.blitStatic(dx, dy, cssVar("--canvas-bg", "#14161a"));
        applyView((cam) => pan(cam, dx, dy), { id: panRun, idleMs: Infinity }, didBlit);
        if (didBlit) {
          if (panBlitTimer) clearTimeout(panBlitTimer);
          panBlitTimer = setTimeout(() => {
            panBlitTimer = null;
            scheduleAll();
          }, 70);
        }
        panRef.current = { x: e.clientX, y: e.clientY };
      }
      const raw = worldAt(e);
      const m = marqueeRef.current;
      if (m) m.current = raw;
      shiftRef.current = e.shiftKey;
      altRef.current = e.altKey;

      if (bimGestureRef.current) {
        const g = bimGestureRef.current;
        const to = constrained(raw, true);
        g.preview = getBimCanvasHooks()?.previewGesture(drawing, g.handle, to) ?? null;
        setCursor(to);
        {
          const rect = host.getBoundingClientRect();
          lastHudCursorRef.current = {
            screen: { x: e.clientX - rect.left, y: e.clientY - rect.top },
            plan: to,
          };
        }
        session.pointerMove(to);
        scheduleOverlay();
        return;
      }

      // Editing a grip: preview against the snapped destination.
      if (gripEditRef.current) {
        const edit = gripEditRef.current;
        const to = constrained(raw, true);
        // Rotate and Scale are RELATIVE gestures, so they need a starting
        // direction and distance. Capture it on the first move that clears the
        // grip by a usable margin: at the grip itself there is no direction, and a
        // one-pixel reference would be pure noise that offsets the whole gesture.
        if (edit.reference === null && modeNeedsReference(edit.mode)) {
          const minGap = screenToWorldDist(
            icam(),
            Math.max(GRIP_PX, useSettingsStore.getState().drafting.gripSizePx) * 2,
          );
          if (Math.hypot(to.x - edit.base.x, to.y - edit.base.y) > minGap) {
            edit.reference = { ...to };
          }
        }
        previewGrip(to);
        setCursor(to);
        {
          const rect = host.getBoundingClientRect();
          lastHudCursorRef.current = {
            screen: { x: e.clientX - rect.left, y: e.clientY - rect.top },
            plan: to,
          };
        }
        // ⚠ The SESSION hears the cursor too, though no command is running: a
        // bare `10` typed at the hot grip is DIRECT DISTANCE along it
        // (`hotGripInput.ts`), and the session's cursor is what that direction
        // is read from. It stood wherever the pointer was before the grip went
        // hot, so a typed distance ran off in a stale direction.
        session.pointerMove(to);
        scheduleOverlay();
        return;
      }

      // Otherwise track which grip the cursor is over, for hover feedback.
      if (!session.activeCommand) {
        // ⚠ HOVER is still ONE grip — the one under the cursor — where a DRAG is
        // every coincident one. The feedback answers "what would I grab", and at
        // a shared corner the answer is a single place on screen; lighting two
        // entities' grips on hover would say a corner exists before the drafter
        // had asked for anything.
        const primary = gripAt(raw)[0];
        const g = primary ? { entityId: primary.entityId, index: primary.indices[0] } : null;
        const prev = gripRef.current.hover;
        if (g?.entityId !== prev?.entityId || g?.index !== prev?.index) {
          gripRef.current = { ...gripRef.current, hover: g };
          scheduleOverlay();
        }
      }
      // A marquee or drag-release crossing is a screen gesture, not a coordinate, so it must not be
      // snapped — otherwise the selection box jumps to nearby geometry.
      const world = m || pointDragRef.current ? raw : constrained(raw);
      setCursor(world);
      {
        const rect = host.getBoundingClientRect();
        lastHudCursorRef.current = {
          screen: { x: e.clientX - rect.left, y: e.clientY - rect.top },
          plan: world,
        };
      }
      session.pointerMove(world);
      if (currentShare()) {
        const now = Date.now();
        if (now - lastPresenceSent >= 80) {
          lastPresenceSent = now;
          publishLocalPresence(world, [...drawing.selected]);
        }
      }
      scheduleOverlay();
    };

    /** A real-time zoom drag's release: the mode stays on until Enter or Esc. */
    const endRealtimeDrag = (e: PointerEvent) => {
      if (!realtime?.drag) return;
      realtime.drag = null;
      if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId);
    };

    const endPan = (e: PointerEvent) => {
      if (!panRef.current) return;
      panRef.current = null;
      if (panBlitTimer) {
        clearTimeout(panBlitTimer);
        panBlitTimer = null;
        scheduleAll();
      }
      history().endRun();
      if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId);
    };

    /**
     * A solid grip DRAGGED rather than clicked: the release is the answer to the
     * prompt the press opened, at the snapped point — the gesture a drafter makes
     * with a grip, landing on the same `pointerPick` a second click would.
     */
    const endSolidGripDrag = (e: PointerEvent) => {
      const from = solidGripDragRef.current;
      if (!from) return;
      solidGripDragRef.current = null;
      if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < MARQUEE_MIN_PX) return;
      if (!session.pickIsAnswer) return;
      const r = host.getBoundingClientRect();
      const raw = screenToWorld(icam(), e.clientX - r.left, e.clientY - r.top);
      consumeOverride();
      session.pointerPick(constrained(raw), null);
    };

    const endPointDrag = (e: PointerEvent) => {
      const from = pointDragRef.current;
      if (!from) return;
      pointDragRef.current = null;
      if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < MARQUEE_MIN_PX) return;
      if (!session.pickIsAnswer) return;
      const r = host.getBoundingClientRect();
      const raw = screenToWorld(icam(), e.clientX - r.left, e.clientY - r.top);
      consumeOverride();
      session.pointerPick(raw, null, e.shiftKey);
    };

    const endGripDrag = (e: PointerEvent) => {
      const edit = gripEditRef.current;
      if (!edit || !edit.dragging) return;
      const r = host.getBoundingClientRect();
      const raw = screenToWorld(icam(), e.clientX - r.left, e.clientY - r.top);
      // ⚠ Measured from where the PRESS landed, not from the grip's centre —
      // see `press`. Both are client px, so no camera is involved.
      const moved = Math.hypot(e.clientX - edit.press.x, e.clientY - edit.press.y);
      if (moved < MARQUEE_MIN_PX) {
        // Barely moved: treat it as a click that HEATED the grip, and wait for a
        // second click to place it (spec.md §6.11).
        edit.dragging = false;
        return;
      }
      commitGrip(constrained(raw, true));
    };

    const endBimGesture = (e: PointerEvent) => {
      const g = bimGestureRef.current;
      if (!g) return;
      bimGestureRef.current = null;
      if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId);
      const moved = Math.hypot(e.clientX - g.press.x, e.clientY - g.press.y);
      if (moved < MARQUEE_MIN_PX) {
        const pickedEl = drawing.pick(g.startWorld, g.tol);
        if (pickedEl) drawing.setSelection([pickedEl.id]);
        else if (!e.shiftKey) drawing.clearSelection();
        scheduleOverlay();
        return;
      }
      const r = host.getBoundingClientRect();
      const raw = screenToWorld(icam(), e.clientX - r.left, e.clientY - r.top);
      const to = constrained(raw, true);
      getBimCanvasHooks()?.commitGesture(drawing, g.handle, to, session.echo);
      scheduleAll();
    };

    const endMarquee = (e: PointerEvent) => {
      const m = marqueeRef.current;
      if (!m) return;
      marqueeRef.current = null;
      if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId);

      const r = host.getBoundingClientRect();
      const dragPx = Math.hypot(
        e.clientX - r.left - m.screenStart.x,
        e.clientY - r.top - m.screenStart.y,
      );
      // Below the threshold this was a click on empty space, not a drag: clear
      // the selection (or leave a pending selection step alone).
      if (dragPx < MARQUEE_MIN_PX) {
        if (session.pendingKind !== "selection" && !e.shiftKey) drawing.clearSelection();
        scheduleOverlay();
        return;
      }

      // Left-to-right is WINDOW (fully enclosed only); right-to-left is CROSSING
      // (enclosed or touched). The direction is read from world x, which the
      // camera never mirrors (spec.md §3.1).
      const crossing = m.current.x < m.start.x;
      const box = {
        minX: Math.min(m.start.x, m.current.x),
        minY: Math.min(m.start.y, m.current.y),
        maxX: Math.max(m.start.x, m.current.x),
        maxY: Math.max(m.start.y, m.current.y),
      };
      const found = crossing ? drawing.pickCrossing(box) : drawing.pickWindow(box);
      const ids = found.map((x) => x.id);

      if (session.pendingKind === "selection") {
        if (e.shiftKey) session.pointerUnpickMany(ids);
        else session.pointerPickMany(ids, { box, crossing });
      } else if (e.shiftKey) {
        drawing.removeFromSelection(ids);
      } else {
        // ⚠ The WINDOW is kept with the selection, so a STRETCH typed next
        // stretches by what was dragged here (§6.6's noun-verb half).
        drawing.setSelection(ids, [{ box, crossing }]);
      }
      cycleRef.current = null;
      scheduleOverlay();
    };
    /**
     * ⛔⛔ **A gesture the platform ENDED WITHOUT A RELEASE — abandoned, never
     * completed.**
     *
     * Only `pointerup` ended a grip drag, so a `pointercancel`, a capture lost
     * to something else (a native menu, a drag the compositor took) or the
     * window losing focus mid-drag left `gripEditRef` `dragging` for good: the
     * ghost followed the cursor, and a click on empty space did NOTHING, because
     * the marquee refuses to start while a grip edit exists (reported 2026-10-07:
     * sometimes a click did nothing). A marquee was the opposite fault —
     * `pointercancel` COMPLETED it, selecting by a window the drafter never
     * released.
     *
     * ⚠ ABANDONED rather than committed, every one of them: the platform taking a
     * gesture away is not the drafter dropping it, and an edit nobody released
     * is exactly the unintended edit that report described. A grip already HOT from a click is
     * not a gesture in progress and stays hot — Esc is what cools it.
     *
     * ⚠ `lostpointercapture` also follows every ORDINARY release that held
     * capture, after the `pointerup` handlers have run; by then each of them has
     * cleared its own state, so this finds nothing and does nothing.
     */
    const abandonGestures = (e?: PointerEvent): void => {
      let changed = false;
      if (gripEditRef.current?.dragging) {
        gripEditRef.current = null;
        gripRef.current = { ...gripRef.current, hot: null };
        session.ghost.clear();
        changed = true;
      }
      solidGripDragRef.current = null;
      pointDragRef.current = null;
      if (bimGestureRef.current) {
        bimGestureRef.current = null;
        changed = true;
      }
      getBimCanvasHooks()?.clearInference(drawing);
      bimInferenceRef.current = null;
      if (marqueeRef.current) {
        marqueeRef.current = null;
        changed = true;
      }
      if (panRef.current) {
        panRef.current = null;
        if (panBlitTimer) {
          clearTimeout(panBlitTimer);
          panBlitTimer = null;
        }
        changed = true;
        history().endRun();
      }
      if (realtime?.drag) realtime.drag = null;
      if (e && host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId);
      if (changed) scheduleAll();
    };
    const onPointerCancel = (e: PointerEvent) => abandonGestures(e);
    const onWindowBlur = () => abandonGestures();

    const onLeave = () => {
      setCursor(null);
      snapRef.current = null;
      trackRef.current = null;
      otrackRaysRef.current = [];
      bimInferenceRef.current = null;
      getBimCanvasHooks()?.clearInference(drawing);
      lastHudCursorRef.current = null;
      scheduleOverlay();
    };
    const onAuxClick = (e: MouseEvent) => {
      if (e.button === 1) e.preventDefault();
    };
    // Right-click ends the current command, per CAD convention.
    // The right button is a SETTING (spec.md §4.6), read fresh from the ref so
    // changing it takes effect without re-binding the listener.
    const onContextMenu = (e: MouseEvent) => {
      /**
       * ⛔⛔ **AN EDITABLE FIELD'S RIGHT-CLICK IS NOT THE PANE'S, and this guard is
       * the whole of §358's second half.**
       *
       * The in-place text editor is a `<textarea>` rendered INSIDE this host, so a
       * right-click on it bubbles here — and this handler did two things to it:
       * `preventDefault()` suppressed WebKit's spelling menu, and §4.6's
       * *right-click ends the command* committed the edit out from under the
       * drafter. **Found by driving the real build: right-clicking a misspelled
       * word turned the text into drawing text and opened Draft's own `Repeat`
       * menu, where a list of corrections had been asked for.**
       *
       * ⚠ A LEFT click at the same pixel behaved correctly, which is what said it
       * was this handler rather than focus being stolen generally.
       *
       * ⚠⚠ It reuses `suppressesNativeMenu` rather than testing the tag here:
       * `nativeContextMenu.ts` already owns *"where the native menu is still the
       * RIGHT answer"* and is tested on it. **A second copy of that selector would
       * be a second answer to one question**, and the two would drift the first
       * time a field type was added.
       */
      if (!suppressesNativeMenu(e.target as unknown as { closest(s: string): unknown } | null)) {
        return;
      }
      e.preventDefault();
      // Shift+right-click is the object-snap override menu (spec.md §2.5) and is
      // INDEPENDENT of §4.6's setting — checked first, so it works whichever
      // behaviour the plain right button has been given.
      if (e.shiftKey) {
        setSnapMenu({ x: e.clientX, y: e.clientY });
        return;
      }
      const wsToolMenu = getWorkspaceCanvasTool();
      if (
        wsToolMenu?.kind === "mepRoute" &&
        wsToolMenu.drawingId === drawing.id &&
        wsToolMenu.points.length >= 2
      ) {
        const pts = wsToolMenu.points;
        clearWorkspaceCanvasTool();
        wsToolMenu.onCommit(pts);
        return;
      }
      /**
       * ⚠⚠ **The canvas answers for itself — ruled 2026-08-19.** This
       * was a switch on a global `drafting.rightClick` mode that defaulted to
       * Enter, so the canvas replied to right-click with nothing a drafter could
       * SEE while every panel beside it opened a real menu. The request: *right
       * click should be panel-specific; there was nothing at the time.*
       *
       * ⚠ Enter did not lose anything: `rightClickMenu` leads with it whenever a
       * command is running, so ending a step without the keyboard is now
       * right-click, click — and the first item is still Enter.
       *
       * ⚠ An EMPTY list opens no menu at all. On a drawing with nothing selected
       * and no command yet there is nothing contextual to offer, and a popup
       * holding one dead line teaches less than no popup.
       */
      const items: (
        | RightClickItem
        | { kind: "assignGraph"; label: string; separatorBefore?: boolean }
        | { kind: "parameterize"; label: string; separatorBefore?: boolean }
      )[] = rightClickMenu({
        busy: session.isBusy,
        keywords: session.keywords,
        lastCommandTitle: session.lastCommandTitle,
        selectionCount: drawing.selected.size,
      });
      if (items.length && !session.isBusy && drawing.selected.size > 0) {
        const deselectIdx = items.findIndex((it) => it.kind === "deselect");
        const assignItem = {
          kind: "assignGraph" as const,
          label: t("vpMenu.assignNodeGraph"),
          separatorBefore: true,
        };
        const hasPlainSelected = [...drawing.selected].some((id) => {
          const ent = drawing.get(id);
          return ent && !ent.generatedBy;
        });
        const extra = hasPlainSelected
          ? [
              assignItem,
              {
                kind: "parameterize" as const,
                label: t("vpMenu.parameterizeSelection"),
              },
            ]
          : [assignItem];
        if (deselectIdx >= 0) items.splice(deselectIdx, 0, ...extra);
        else items.push(...extra);
      }
      if (items.length) setMenu({ x: e.clientX, y: e.clientY, items });
      else if (!session.isBusy) {
        const isBim = documentKindOf(drawing) === "ambd";
        setMenu({
          x: e.clientX,
          y: e.clientY,
          items: [
            { kind: "command", label: t("vpMenu.zoomExtents"), id: "view.zoomExtents" },
            ...(isBim
              ? [
                  { kind: "command" as const, label: t("vpMenu.smartRoof"), id: "bim.roofGen", separatorBefore: true },
                  { kind: "command" as const, label: t("vpMenu.topoSite"), id: "bim.topoSite" },
                  { kind: "command" as const, label: t("vpMenu.autoSection"), id: "bim.autoSection" },
                ]
              : []),
            { kind: "command", label: t("vpMenu.sceneAudit"), id: "tools.sceneAudit", separatorBefore: !isBim },
            { kind: "command", label: t("vpMenu.toggleGrid"), id: "settings.grid", separatorBefore: true },
            { kind: "command", label: t("vpMenu.toggleAxes"), id: "settings.axes" },
            { kind: "command", label: t("vpMenu.viewportColors"), id: "settings.panel", separatorBefore: true },
          ],
        });
      }
    };

    host.addEventListener("wheel", onWheel, { passive: false });
    host.addEventListener("gesturestart", onGestureStart as EventListener, { passive: false });
    host.addEventListener("gesturechange", onGestureChange as EventListener, { passive: false });
    host.addEventListener("gestureend", onGestureEnd as EventListener, { passive: false });
    host.addEventListener("pointerdown", onPointerDown);
    host.addEventListener("pointermove", onPointerMove);
    host.addEventListener("pointerup", endPan);
    host.addEventListener("pointerup", endRealtimeDrag);
    host.addEventListener("pointerup", endGripDrag);
    host.addEventListener("pointerup", endBimGesture);
    host.addEventListener("pointerup", endSolidGripDrag);
    host.addEventListener("pointerup", endPointDrag);
    host.addEventListener("pointerup", endMarquee);
    // ⚠ Every way a gesture can end WITHOUT a release — `abandonGestures`.
    host.addEventListener("pointercancel", onPointerCancel);
    host.addEventListener("lostpointercapture", onPointerCancel);
    window.addEventListener("blur", onWindowBlur);
    host.addEventListener("pointerleave", onLeave);
    host.addEventListener("auxclick", onAuxClick);
    host.addEventListener("contextmenu", onContextMenu);

    /**
     * Escape cools a hot grip first; only once nothing is hot does it fall
     * through to the session (cancel a command) and then to clearing the
     * selection. That ordering is the spec.md §6.11 behaviour — "Esc cools any
     * hot grips, Esc again clears the selection".
     */
    const onKeyDown = (ev: KeyboardEvent) => {
      const edit = gripEditRef.current;

      // Esc disarms a snap override along with everything else it cancels. An
      // override that outlived the command it was armed for would fire on some
      // unrelated later pick, and nothing on screen would explain why.
      if (ev.key === "Escape") consumeOverride();

      // ⚠ The listener is on the WINDOW, so a background tab's pane hears every
      // keystroke too — and a grip left hot there would steal Enter from the
      // command line of the tab the drafter is typing in, or swallow its Esc.
      // Only the active document's pane answers for its grips.
      if (drawing.id !== activeDocumentId()) return;

      const wsToolKey = getWorkspaceCanvasTool();
      if (wsToolKey && wsToolKey.drawingId === drawing.id) {
        if (ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          clearWorkspaceCanvasTool();
          return;
        }
        if (ev.key === "Enter" && wsToolKey.kind === "mepRoute" && wsToolKey.points.length >= 2) {
          ev.preventDefault();
          ev.stopPropagation();
          const pts = wsToolKey.points;
          clearWorkspaceCanvasTool();
          wsToolKey.onCommit(pts);
          return;
        }
        const inInput =
          ev.target instanceof HTMLInputElement || ev.target instanceof HTMLTextAreaElement;
        if (!inInput && wsToolKey.kind === "millworkPlace" && (ev.key === "r" || ev.key === "R")) {
          ev.preventDefault();
          ev.stopPropagation();
          rotateMillworkTool(90);
          return;
        }
      }

      // Space OR ENTER cycles the hot grip's mode (spec.md §6.11). Intercepted
      // in the capture phase and stopped, because both otherwise submit the
      // command line — the meanings collide and the grip one wins while a grip
      // is hot AND the line is empty.
      //
      // ⚠ The emptiness check is what makes stealing Enter safe: typing `MOVE`
      // at a hot grip must still run MOVE. The text is CommandLine's local
      // state and not observable from here, so it is read off the focused
      // element — which is where the keystroke came from.
      const typed =
        ev.target instanceof HTMLInputElement || ev.target instanceof HTMLTextAreaElement
          ? ev.target.value
          : "";
      if (edit && cyclesGripMode(ev.key, true, typed)) {
        ev.preventDefault();
        ev.stopPropagation();
        edit.mode = nextGripMode(edit.mode);
        // Reference is captured LAZILY — see the pointer-move handler. Taking it
        // at the keypress would usually capture the cursor still sitting ON the
        // grip, where there is no meaningful direction or distance, and the
        // rotation/scale would jump as soon as the pointer moved.
        edit.reference = null;
        // ⚠ `gripModeLabel` was checked for a parser twin before being keyed — it
        // has none, unlike `PRESET_LABELS`, which had to be split.
        session.echo(t("grip.echo.mode", { mode: gripModeLabel(edit.mode).toUpperCase() }));
        const cur = useAppStore.getState().cursor;
        if (cur) previewGrip(cur);
        scheduleAll();
        return;
      }

      if (ev.key !== "Escape") return;
      if (edit) {
        ev.stopPropagation();
        gripEditRef.current = null;
        gripRef.current = { ...gripRef.current, hot: null };
        session.ghost.clear();
        scheduleAll();
        return;
      }
      // ⚠ A WINDOW being dragged is abandoned by Esc too, as a grip drag is: it
      // used to survive the key and select on the release anyway. One Esc, one
      // thing — the command and the selection are the NEXT Esc's, as they are
      // after a hot grip.
      if (marqueeRef.current) {
        ev.stopPropagation();
        marqueeRef.current = null;
        scheduleOverlay();
      }
    };
    // Capture phase so this runs before App's window-level Escape handler.
    window.addEventListener("keydown", onKeyDown, true);

    /**
     * §6.11's TYPED answer at a hot grip — `@10,0` at a hot Move, `45` at a hot
     * Rotate (`hotGripInput.ts`). This pane says what its hot grip is when a
     * line is submitted, and commits the answer down the same path a dropped
     * drag takes: one undo step, the grip cooled after.
     *
     * ⚠ The active document's pane only, for the key handler's reason above: a
     * grip left hot in a background tab must not take a coordinate typed into
     * the tab the drafter is looking at.
     */
    const offHotGrip = registerHotGrip((s) => {
      const edit = gripEditRef.current;
      if (s !== session || !edit || drawing.id !== activeDocumentId()) return null;
      return {
        mode: edit.mode,
        base: { ...edit.base },
        commit: (answer) => {
          const current = gripEditRef.current;
          if (!current) return;
          const gesture = typedGripGesture(
            { indices: current.targets[0]?.indices ?? [], mode: current.mode, base: current.base, reference: current.reference },
            answer,
          );
          commitGripOnPlane(gesture.to, gesture.state);
        },
        cancel: () => {
          if (!gripEditRef.current) return;
          gripEditRef.current = null;
          gripRef.current = { ...gripRef.current, hot: null };
          session.ghost.clear();
          scheduleAll();
        },
      };
    });

    /**
     * ⚠ **A drafting toggle flipped MID-DRAG has to re-run the preview.**
     *
     * `theme:changed` is the repaint signal every toggle command emits, and
     * repainting alone is not enough here: the ghost holds the geometry computed
     * at the last pointer position, so pressing F8 with a grip hot repainted the
     * same unconstrained rubber band and Ortho appeared to do nothing until the
     * mouse moved. The keystroke is the drafter saying "from here on, square" —
     * and they are looking at the preview when they say it.
     *
     * Same lazy-cursor source the Space handler uses, for the same reason: the
     * pointer has not moved, so the last position is the current one.
     */
    const offTheme = bus.on("theme:changed", () => {
      if (gripEditRef.current) {
        const cur = useAppStore.getState().cursor;
        if (cur) previewGrip(constrained(cur, true));
      }
      scheduleAll();
    });
    // PAN by a displacement (spec.md §2.1). The CONTENT moves by the vector, so
    // the camera offset moves by it scaled — and in screen Y, which points down
    // where world Y points up.
    const offPan = bus.on("view:panBy", gated(({ dx, dy }) => {
      applyView((cam) => pan(cam, dx * cam.scale, -dy * cam.scale));
    }));
    const offView = bus.on("view:command", gated((cmd) => {
      // ⚠ `extents` reads `drawing.extents()`, which is the EDIT space — so
      // inside an activated viewport ZOOM EXTENTS frames the MODEL in the
      // window, not the sheet in the pane. That falls out of §9 rather than
      // being arranged: the whole feature is that commands mean the model.
      if (cmd === "extents") {
        const b = drawing.extents();
        if (!b) return;
        applyView((cam, region) => fitBounds(cam, b, region.w, region.h));
        /**
         * §13.2 at the view: a loss is reported where it is observable.
         *
         * ⛔⛔ **Three `blockref`s in a real DWG carried a misread Y of
         * -5.2e173.** It is FINITE, so the guard `extents()` already had let it
         * through, the box came out 10^173 tall, and every real object fell
         * below a pixel — **the drawing came up blank and no amount of zooming
         * brought it back.** Reported 2026-09-09; the same failure the
         * `xline` guard was written for, one step further out.
         *
         * ⚠ **AFTER the zoom, not instead of it.** The framing is now correct
         * for everything else, which is the fix; this says what is missing from
         * it. Refusing the zoom would leave the drafter unable to see their
         * drawing, which was the complaint.
         *
         * ⚠ Asked only when a zoom is actually requested — `extents()` is on the
         * pick path and a second walk per pick to build a message nobody asked
         * for is not free.
         */
        const left = drawing.implausible();
        if (left.length) {
          session.echo(tPlural("view.note.implausibleCoords", left.length), "info");
        }
      } else if (cmd === "zoomIn" || cmd === "zoomOut") {
        // The same dial the wheel uses: ZOOM In from a menu and one notch of the
        // wheel should not be two different distances.
        const step = zoomFactorFor(draftingRef.current.zoomSpeed);
        applyView((cam, region) =>
          zoomAt(cam, region.w / 2, region.h / 2, cmd === "zoomIn" ? step : 1 / step),
        );
      }
    }));
    /**
     * Restore a named view (spec.md §16.4).
     *
     * The 2D pane is a fixed top view (§3.1), so it takes the WINDOW and
     * ignores the direction — VIEW says so at the command line rather than
     * leaving a drafter to notice that half of what they restored did nothing.
     * Instantaneous, as §16.4 requires: there is no orientation to lose your
     * bearings in.
     */
    const offRestore = bus.on("view:restore", gated((v) => {
      opening.moved = true;
      pendingWindow = { centre: { x: v.target.x, y: v.target.y }, halfHeight: v.halfHeight };
      applyPendingWindow();
    }));
    const offSetZoom = bus.on("view:setZoom", gated((scale) => {
      applyView((cam, region) => zoomTo(cam, region.w / 2, region.h / 2, scale));
    }));
    /**
     * ZOOM Window (spec.md §2.2). The corners arrive in the space the pointer
     * was READ in, so they are handed back through the same camera, `icam()` —
     * see `zoomWindowThrough` for why that makes a locked viewport's fallback
     * frame the sheet under the rectangle instead of flying off. Read ONCE,
     * before `applyView`, because the fallback calls `fn` a second time after
     * the viewport refused.
     */
    const offZoomWindow = bus.on("view:zoomWindow", gated((b) => {
      const read = icam();
      applyView((cam, region) => zoomWindowThrough(read, b, cam, region) ?? cam);
    }));
    /**
     * ZOOM `nX` (spec.md §2.2): the current magnification times `n`, about the
     * pane's centre — the anchor ZOOM In and Out use, so `2X` and an In that
     * happened to step by two are the same zoom.
     */
    const offZoomBy = bus.on("view:zoomBy", gated((factor) => {
      applyView((cam, region) => zoomAt(cam, region.w / 2, region.h / 2, factor));
    }));
    /**
     * ZOOM All and Object (spec.md §2.2): EXTENTS' fit, handed a box. The same
     * call as the `extents` branch above, so the three options cannot come to
     * frame with different margins.
     */
    const offFitBounds = bus.on("view:fitBounds", gated((b) => {
      applyView((cam, region) => fitBounds(cam, b, region.w, region.h));
    }));
    /**
     * ZOOM Center (spec.md §2.2). Read through `icam()` ONCE, for the reason
     * `view:zoomWindow` gives: the centre was picked through that camera, and a
     * locked viewport's fallback calls `fn` again with the sheet's.
     */
    const offZoomCenter = bus.on("view:zoomCenter", gated(({ centre, mag }) => {
      const read = icam();
      applyView((cam, region) => zoomCenterThrough(read, centre, mag, cam, region) ?? cam);
    }));
    /** ZOOM Previous's pane view — see `applyPendingShow`. */
    const offShowView = bus.on("view:showView", gated((v) => {
      pendingShow = { centre: { x: v.centre.x, y: v.centre.y }, halfHeight: v.halfHeight };
      applyPendingShow();
    }));
    /**
     * ZOOM's REAL-TIME mode (spec.md §2.2): on at `start`, and at its end either
     * kept (Enter, recorded as ONE change) or undone (Esc) — `realtimeEnd`
     * decides, and leaves both alone if the drafter has left the space or
     * window the mode began in.
     */
    const offRealtime = bus.on("view:realtime", gated((phase) => {
      const { w, h } = stack.cssSize;
      if (phase === "start") {
        realtime = { ...viewNow(drawing, camRef.current, w, h), drag: null };
        return;
      }
      const started = realtime;
      realtime = null;
      if (!started) return;
      const end = realtimeEnd(started, viewNow(drawing, camRef.current, w, h), phase === "keep");
      if (end.record) history().note(end.record.key, end.record.before, end.record.after);
      const back = end.restore;
      if (back?.kind === "viewport") {
        drawing.setViewportWindow(back.id, back.target, back.scale);
      } else if (back) {
        pendingShow = { centre: back.centre, halfHeight: back.halfHeight };
        applyPendingShow();
      }
    }));
    const offRepaint = bus.on("session:repaint", scheduleOverlay);
    const offPresence = onPresenceChange(scheduleOverlay);
    // Grips come and go with the COMMAND (`GripState.hidden`), and starting one
    // changes no geometry, so nothing else would repaint them.
    const offState = bus.on("session:state", scheduleOverlay);
    const offCamPreview = subscribeCamPreview(scheduleOverlay);
    const offWsTool = subscribeWorkspaceCanvasTool(scheduleOverlay);
    const offPropHl = onProposalHighlightChange(scheduleOverlay);

    return () => {
      ro.disconnect();
      setPaneRect(drawingPaneRectKey(drawing.id), null);
      offDocuments();
      offDrawing();
      offUnderlay();
      offState();
      offCamPreview();
      offWsTool();
      offPropHl();
      if (panBlitTimer) {
        clearTimeout(panBlitTimer);
        panBlitTimer = null;
      }
      if (staticFrame) cancelAnimationFrame(staticFrame);
      if (overlayFrame) cancelAnimationFrame(overlayFrame);
      host.removeEventListener("wheel", onWheel);
      host.removeEventListener("gesturestart", onGestureStart as EventListener);
      host.removeEventListener("gesturechange", onGestureChange as EventListener);
      host.removeEventListener("gestureend", onGestureEnd as EventListener);
      host.removeEventListener("pointerdown", onPointerDown);
      host.removeEventListener("pointermove", onPointerMove);
      host.removeEventListener("pointerup", endPan);
      host.removeEventListener("pointerup", endRealtimeDrag);
      host.removeEventListener("pointerup", endGripDrag);
      host.removeEventListener("pointerup", endBimGesture);
      host.removeEventListener("pointerup", endSolidGripDrag);
      host.removeEventListener("pointerup", endPointDrag);
      host.removeEventListener("pointerup", endMarquee);
      host.removeEventListener("pointercancel", onPointerCancel);
      host.removeEventListener("lostpointercapture", onPointerCancel);
      window.removeEventListener("blur", onWindowBlur);
      host.removeEventListener("pointerleave", onLeave);
      host.removeEventListener("auxclick", onAuxClick);
      host.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown, true);
      offHotGrip();
      offTheme();
      offView();
      offPan();
      offRestore();
      offSetZoom();
      offZoomWindow();
      offZoomBy();
      offFitBounds();
      offZoomCenter();
      offShowView();
      offRealtime();
      offRepaint();
      offPresence();
      stack.destroy();
      stackRef.current = null;
    };
  }, [drawing, session, setCamera, setCursor]);

  // ⚠ **THE WHOLE `drafting` OBJECT, not a hand-listed subset — and the list it
  // replaces was a latent defect generator.** It named six fields that affect
  // what is painted, so a SEVENTH arriving anywhere in the app changed the
  // setting, updated the ref the painters read, and never asked for a repaint:
  // the drafter sees the old picture until something unrelated forces a redraw.
  //
  // §2.3's isometric grid is exactly how this was found — the ISOPLANE command
  // reported the change, the store held it, and the grid stayed square. Nothing
  // in the type system connects "a painter reads this field" to "this list".
  //
  // Depending on the object costs an occasional redundant repaint for a setting
  // that paints nothing (the right-button mode, the current text style). That is
  // one frame, against a class of bug that is invisible until someone drives it.
  useEffect(() => {
    bus.emit("theme:changed", undefined);
    // `units` too: a sheet's hardware frame is drawn in them.
  }, [drafting, units]);

  return (
    <>
      <div
        ref={hostRef}
        style={{
          // `inset: 0` rather than width/height 100%: dockview's content wrapper
          // does not always give the panel a resolvable height, and a percentage
          // against an auto-height parent collapses the pane to its intrinsic size.
          position: "absolute",
          inset: 0,
          overflow: "hidden",
          background:
            drawing.activeSpace === MODEL_SPACE
              ? "var(--canvas-bg, #14161a)"
              : "var(--sheet-backdrop, var(--canvas-bg, #14161a))",
          cursor: "crosshair",
        }}
      />
      {/*
        §16.18's ACTIVE-VIEWPORT border, on the 2D pane too (added 2026-10-06):
        the 3D panes' own inset, drawn when this pane is the active viewport and
        a 3D pane of the drawing is open beside it — so the pane VIEW Save
        records and "Current viewport" plots is always the one that is framed.
      */}
      {bordered && (
        <div
          aria-label={t("view3d.aria.activeViewport")}
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            boxShadow: "inset 0 0 0 2px var(--accent, #a78bfa)",
          }}
        />
      )}
      <ParametricHudOverlay drawing={drawing} session={session} />
      {editingListeningDim && (
        <input
          type="number"
          autoFocus
          data-testid="bim-listening-dim-input"
          value={editingListeningDim.value}
          onChange={(e) =>
            setEditingListeningDim((prev) => (prev ? { ...prev, value: e.target.value } : null))
          }
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              const val = Number(editingListeningDim.value);
              if (Number.isFinite(val) && val >= 0) {
                getBimCanvasHooks()?.commitListeningDim?.(drawing, editingListeningDim.id, val);
              }
              setEditingListeningDim(null);
            } else if (e.key === "Escape") {
              setEditingListeningDim(null);
            }
          }}
          onBlur={() => setEditingListeningDim(null)}
          style={{
            position: "absolute",
            left: Math.max(8, editingListeningDim.x - 42),
            top: Math.max(8, editingListeningDim.y - 13),
            width: 84,
            padding: "2px 6px",
            fontSize: 12,
            fontFamily: '"IBM Plex Mono", ui-monospace, monospace',
            background: "#0f172a",
            color: "#e0f2fe",
            border: "1.5px solid #38bdf8",
            borderRadius: 4,
            textAlign: "center",
          }}
        />
      )}
      {textEdit && (
        <InPlaceTextEditor
          // Keyed by the entity so switching from one text to another remounts
          // rather than carrying the previous one's caret and value across.
          key={textEdit.entity.id}
          entity={textEdit.entity}
          style={drawing.textStyle(textEdit.entity.styleId)}
          camera={camera}
          onCommit={(v) => session.submitTextEdit(v)}
          onCancel={() => session.cancel()}
        />
      )}
      {snapMenu && (
        <ContextMenu
          x={snapMenu.x}
          y={snapMenu.y}
          onClose={() => setSnapMenu(null)}
          items={snapOverrideMenu({
            current: currentOverride(),
            hasBasePoint: session.pendingBasePoint !== null,
          }).map((item) => ({
            label: `${item.checked ? "✓ " : "  "}${item.label}`,
            disabled: item.disabled,
            separatorBefore: item.separatorBefore,
            onClick: () => {
              armOverride(item.kind);
              setSnapMenu(null);
            },
          }))}
        />
      )}
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            ...menu.items.map((item) => ({
              label: item.label,
              separatorBefore: item.separatorBefore,
              onClick: () => {
                setMenu(null);
                if (item.kind === "cancel") session.cancel();
                else if (item.kind === "submit") session.submitText(item.text);
                else if (item.kind === "deselect") drawing.clearSelection();
                else if (item.kind === "assignGraph") {
                  void assignSelectionToNodeGraph(drawing, session).catch(() => {});
                } else if (item.kind === "parameterize") {
                  void runGesture(session, nodeParameterizeCommand, []).catch(() => {});
                } else {
                  // ⚠ Through the registry by id, so the menu runs the SAME
                  // command the palette and the command line do.
                  const def = registry.get(item.id);
                  if (def) void session.run(def);
                }
              },
            })),
            ...(documentKindOf(drawing) === "ambd" && drawing.selected.size > 0
              ? (getBimCanvasHooks()?.getBimContextActions?.(drawing, drawing.selected, session) ?? []).map(
                  (act) => ({
                    label: act.label,
                    separatorBefore: act.separatorBefore,
                    onClick: () => {
                      setMenu(null);
                      act.run();
                    },
                  }),
                )
              : documentKindOf(drawing) !== "ambd" && drawing.selected.size > 0
                ? [
                    ...getBlockSelectionContextActions(drawing, session).map((act) => ({
                      label: act.label,
                      separatorBefore: act.separatorBefore,
                      onClick: () => {
                        setMenu(null);
                        act.onClick();
                      },
                    })),
                    {
                      label: t("bim.familyCanvas.exportSelectionBtn"),
                      separatorBefore: true,
                      onClick: () => {
                        setMenu(null);
                        void exportSelectionAsAmfam(drawing).catch(() => {});
                      },
                    },
                  ]
                : []),
          ]}
        />
      )}
    </>
  );
}
