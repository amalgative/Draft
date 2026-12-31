import { t } from "../i18n/t";
import { useLanguage } from "../i18n/useLanguage";
import { isImeComposing } from "./ime";
import type { StringKey } from "../i18n/catalog";
import { useEffect, useRef, useState } from "react";
import { onProposalHighlightChange, proposalHighlightFor } from "../assistant/proposalHighlight";
import { Select } from "./common/Select";
import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  type Camera,
  Color,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  FrontSide,
  Group,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NoColorSpace,
  OrthographicCamera,
  PerspectiveCamera,
  RepeatWrapping,
  RGBAFormat,
  Scene,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  Vector3,
  WebGLRenderer,
} from "three";
import { buildWireframe, silhouetteOf, type Bounds3, type Point3, type Wireframe } from "../engine/render3d/wireframe";
import {
  adaptiveTessellationTolerance,
  mergeFaceMeshes,
  partitionInstancedBlockRefs,
  partitionInstancedSolids,
} from "../engine/render3d/batchMesh";
import {
  effectiveDevicePixelRatio,
  resolvePerformanceProfile,
} from "../engine/performanceMode";
import { SustainedFpsMonitor } from "../engine/perfHint";
import { getCoordinationStudioState } from "../state/workspaceStudiosStore";
import { zipStore, type ZipEntry } from "../io/zipStore";
import {
  createFpWalkState,
  createWalkRecorder,
  DEFAULT_WALK_SETTINGS,
  EMPTY_GAMEPAD_EDGE,
  fpForwardVector,
  fpStateToCameraBookmark,
  jumpToFloor,
  moveWalkKeyframe,
  projectMinimapPose,
  projectMinimapRects,
  recordWalkSample,
  removeWalkKeyframe,
  sampleGamepads,
  sampleWalkPath,
  stepFpWalkthrough,
  triggerGamepadRumble,
  unitsPerMeter,
  type FpWalkMode,
  type FpWalkState,
  type GamepadEdgeState,
  type MinimapPose,
  type MinimapRect,
  type WalkFloorSurface,
  type WalkPathRecorder,
  type WalkPlaybackMode,
  type WalkSettings,
} from "../engine/render3d/fpWalkthrough";
import {
  pinchZoomFactor,
  shouldIgnoreCtrlWheelForSafariGesture,
  trackpadOrbitDeltas,
  TrackpadStickyDetector,
} from "../engine/render3d/trackpadNav";
import { listCameraBookmarks, saveCameraBookmark, type CameraBookmark } from "../engine/render3d/cameraBookmarks";
import { solidPlanBounds } from "../engine/scene/solid";
/**
 * §16.7's lineweight. ⚠ These ship INSIDE the installed three — nothing is added
 * to `package.json`. §16.7's note called the obstacle "a real chunk of code and
 * bundle"; the actual obstacle is that `LineMaterial.linewidth` is a single
 * uniform while lineweight varies per entity, which is what `groupByWidth` is for.
 */
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { groupByWidth } from "../engine/render3d/wireWidthGroups";
import {
  applyLightingPreset,
  getLightingState,
  LIGHTING_PRESET_IDS,
  lightingPresetLabel,
  resolveUvTransform,
  SHADOW_MAP_SIZES,
  subscribeLightingState,
  sunDirectionFromAngles,
  updateLightingState,
  updateSceneLight,
  type LightingPresetId,
  type ShadowMapSize,
} from "../engine/render3d/lightingRig";
import {
  applySectionBoxHandleDrag,
  hitSceneLight,
  hitScreenHandle,
  sceneLightMarkerSegments,
  sectionBoxHandles,
  sectionBoxWireframeEdges,
  spotLightConeSegments,
  type SectionBoxAxis,
} from "../engine/render3d/renderGizmos";
import { createLightingController, guardOrthographicBackground } from "./view3d/setupLighting";
import { computeAspectCropRect, compositionGuideSegments } from "../engine/render3d/compositionGuides";
import {
  extractPbrProps,
  generateBoxUVs,
  generateProceduralTextureData,
  isProceduralTexturePath,
  uvScaleForBaseUnit,
  resolveEntityMaterial,
} from "../engine/render3d/pbrMaterials";
import {
  registerRender3DCapture,
  registerRender3DSceneProvider,
} from "../engine/render3d/renderCapture";
import { getCamPreview, subscribeCamPreview } from "../engine/cam/camPreviewStore";
import { sampleCamSimulation } from "../engine/cam/camSimulation";
import { currentPeers, onPresenceChange, publishLocalPresence } from "../commands/version/shareCommands";
import { heightmapToMeshData } from "../engine/cam/heightmapSim";
import { analyzeCamStock } from "../engine/cam/stockAnalysis";
import { materialAssignMessage } from "../commands/material/materialAssignCommand";
import { capture3DViewportPng } from "./view3d/capture3d";
import type { Material as SceneMaterial, MaterialTexture } from "../engine/scene/material";
import { readFileBytes } from "../ipc/commands";
import type { Entity } from "../engine/scene/entity";
import type { SelectionWindow } from "../engine/scene/selectionWindow";
import { placeEntities } from "../commands/draw3d/alignCommands";
import { gizmoOperands } from "../commands/operands";
import { historyFor } from "../engine/commands/historyFor";
import { ModifyEntitiesCommand } from "../engine/commands/entityCommands";
import {
  dragPlacement,
  gizmoHandlePoints,
  hitHandle,
  nextGizmoMode,
  GIZMO_MODE_LABEL,
  type GizmoFrame,
  type GizmoHandle,
  type GizmoMode,
} from "../engine/render3d/gizmo";
import {
  compareSubobjectHits,
  cycleSubobject,
  pickSubobjects,
  refindSubobject,
  solidTopology,
  subobjectHighlight,
  subobjectKey,
  type SubobjectKind,
} from "../engine/render3d/subobject";
import {
  keepSubobjectOn,
  setSubobjectSelection,
} from "../engine/render3d/subobjectSelection";
import { hasHistory, meshEdit } from "../engine/scene/meshEdit";
import {
  gizmoAnchorOf,
  resolveSelectedSubobject,
  severWarning,
  type SelectedSubobject,
} from "../commands/draw3d/subobjectEdit";
import { place as placePoint } from "../engine/geometry/rigid";
import type { SolidEntity } from "../engine/scene/entity";
import { cycle3d, pick3d, pickWindow3d, type Projector } from "../engine/render3d/pick3d";
import { findSnap3d, type Snap3dCandidate } from "../engine/snap/snap3d";
import { pickSolidEdge } from "../engine/render3d/edgePick";
import { lockToUcsAxis, polarInPlane, UCS_AXIS_LABEL, type AxisLock } from "../engine/snap/ortho3d";
import { drawSnapMarkerAt, drawTrackingVectorAt } from "../engine/render/snapMarker";
import { frozenProjector, paneProjector, paneRay } from "./paneRay";
import { dynamicUcsAt } from "../engine/render3d/dynamicUcs";
import { gripUnder, paintSolidGrips, selectedSolidGrips } from "./solidGripOverlay";
import { CONSTRAINT, solidGripCommand } from "../commands/draw3d/solidGripCommand";
import { cvGripUnder, paintSurfaceCvGrips, selectedSurfaceCvGrips } from "./surfaceCvGripOverlay";
import { surfaceCvGripCommand } from "../commands/draw3d/surfaceCvGripCommand";
import { paintSubdCageGrips, selectedSubdCageGrips, subdGripUnder } from "./subdCageGripOverlay";
import { subdVertexGripCommand } from "../commands/draw3d/subdVertexGripCommand";
import {
  armHandle,
  constrainPoint,
  constrainedPoint,
  frameOf,
  gizmoRings,
  gripGizmo,
  hitRing,
  ringPoint,
  type GripGizmoKind,
} from "../commands/draw3d/gripGizmo";
import { gripColors } from "./gripColors";
import { getBimCanvasHooks } from "../state/bimCanvasHooks";
import {
  constructionElevation,
  fromUcs,
  rayToPlane,
  toUcs,
  ucsPlane,
  worldToPlane,
} from "../engine/scene/ucs";
// Aliased: this file has its own `place`, which puts the CAMERA where the orbit
// says. Two things named after the same verb, and only one of them is geometry.
import { nearestOnLineToRay, place as placeOnPlane } from "../engine/geometry/plane";
import type { CommandSession, PlanePick } from "../commands/session";
import { buildFaces, hasFaces, unionBounds3, type FaceMesh } from "../engine/render3d/faces";
import {
  DEFAULT_VIEW,
  presetLabel,
  PRESET_VIEWS,
  type PresetView,
  type ViewAngles,
} from "../engine/render3d/views";
import {
  VISUAL_STYLES,
  visualStyleLabel,
  VISUAL_STYLE_TRAITS,
  type VisualStyle,
} from "../engine/render3d/visualStyle";
import { cssVar } from "./common/cssVar";
import { activeLimits, type GridColors, type GridStyle } from "../engine/render/grid";
import { grid3d } from "../engine/render3d/grid3d";
import { activeRefPlaneId, onActiveRefPlaneChange, resolveReferencePlanes } from "../engine/system/referencePlanes";
import {
  buildRefPlaneVisuals,
  snapPointOnReferencePlane,
  type RefPlaneVisual,
} from "../engine/render3d/refPlaneVisuals";
import { srgbToLinearInPlace } from "../engine/render3d/colorSpace";
import {
  MAIN_3D_PANE,
  setActivePane,
  setCurrentView,
  setPaneAspect,
  setPaneRect,
} from "../engine/render3d/currentView";
import type { NamedView } from "../engine/scene/namedView";
import { useActiveViewport } from "./useActiveViewport";
import { applyVisualStyle } from "../commands/view/visualStyleCommands";
import { forgetPaneStyle, initPaneStyle } from "../engine/render3d/paneStyle";
import { ViewCube } from "./ViewCube";
import { bus } from "../ipc/bus";
import { activeDocumentOnly } from "../engine/viewport/paneViewGate";
import { activeDocumentId, documentKindOf, unitsOf } from "../state/documents";
import { ContextMenu } from "./SurfaceMenu";
import { snapOverrideMenu } from "../commands/snapOverride";
import { armOverride, consumeOverride, currentOverride } from "../engine/snap/armedOverride";
import { direction3At, outwardAt, type Acquisition3, type ParallelRef3 } from "../engine/snap/track3";
import { useAppStore } from "../state/appStore";
import { resolveAppearance } from "../engine/scene/appearance";
import { blockPartColours } from "../engine/render3d/partColours";
import { useSettingsStore } from "../state/settingsStore";
import { suppressesNativeMenu } from "./nativeContextMenu";
import { resolve3dViewportBg } from "../theme/viewportColors";
import { assignSelectionToNodeGraph } from "./assignToNodeGraph";
import { ParametricHudOverlay } from "./ParametricHudOverlay";
import { nodeParameterizeCommand } from "../commands/graph/nodeCommands";
import { runGesture } from "../commands/gesture";
import { exportSelectionAsAmfam } from "./exportSelectionAsAmfam";
import { getBlockSelectionContextActions } from "./blockContextActions";
import { wheelZoomFactor } from "../engine/viewport/zoomSpeed";
import type { Drawing } from "../engine/scene/drawing";
import type { Point } from "../engine/geometry/vec";

/**
 * The object-snap colour: `SNAPCOLOR` if the drafter has chosen one, otherwise
 * the theme's.
 *
 * ⚠ A function, not a constant — it is read inside the draw loop so a change
 * lands on the next frame rather than at the next reload.
 */
function snapColor(): string {
  return useSettingsStore.getState().drafting.snapMarkerColor || cssVar("--snap-marker", "#ffd24a");
}

/**
 * The 3D pane (plan.md Phase 4.1, spec.md §16.5).
 *
 * A second VIEW onto the same drawing, not a second drawing: it reads the same
 * entity store, the same layer table and the same selection, and every command
 * still runs through the one session. Erasing in 2D erases here.
 *
 * The geometry itself is built by `engine/render3d/wireframe`, which returns
 * plain arrays — so the question "what does the 3D view contain" is answerable
 * and testable without a WebGL context. All this file adds is a renderer, a
 * camera and the navigation grammar.
 */

// ⚠ The wheel step is `zoomSpeed.ts`'s now, and shared with the 2D pane — this
// file carried its own `const ZOOM_STEP = 1.1` beside an identical one there.
/** The pane's background, and therefore what Hidden paints its faces with. */
const BACKGROUND = 0x14161a;
const MIN_HALF_HEIGHT = 1e-4;
/** The pickbox, in pane pixels — a screen-space quantity (spec.md §16.6, §3.1). */
const PICKBOX_PX = 6;
/** Below this a left-drag is a CLICK, not a marquee. Matches the 2D pane. */
const MARQUEE_MIN_PX = 4;
const MAX_HALF_HEIGHT = 1e9;

/** Spherical camera state. Z is UP (spec.md §16.1), so elevation is off the XY plane. */
interface Orbit {
  target: Vector3;
  /** Radians from the XY plane, clamped just shy of the poles. */
  elevation: number;
  /** Radians about world Z. */
  azimuth: number;
  /** Half the vertical extent of the orthographic frustum, in world units. */
  halfHeight: number;
  /**
   * Rotation about the view axis (spec.md §16.5's free orbit). Zero is
   * constrained orbit, which is the default and what every gesture but one
   * produces.
   */
  roll: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The signed turn from `a` to `b` the short way round, in (−π, π]. */
function shortestTurn(a: number, b: number): number {
  const TAU = Math.PI * 2;
  return ((((b - a) % TAU) + TAU * 1.5) % TAU) - Math.PI;
}

/**
 * Place the camera from its spherical state.
 *
 * Constrained orbit (spec.md §16.5): world +Z stays up, so the model cannot end
 * up subtly rolled. The elevation clamp is what enforces it — at exactly ±90°
 * the up-vector and the view direction are parallel and the view flips wildly.
 */
function place(cam: OrthographicCamera, o: Orbit, aspect: number): void {
  const e = clamp(o.elevation, -Math.PI / 2 + 1e-3, Math.PI / 2 - 1e-3);
  const cosE = Math.cos(e);
  // Distance is arbitrary under a parallel projection — it only has to keep the
  // scene inside the near/far planes, so it tracks the frustum size.
  const dist = Math.max(o.halfHeight * 100, 1000);
  cam.position.set(
    o.target.x + dist * cosE * Math.cos(o.azimuth),
    o.target.y + dist * cosE * Math.sin(o.azimuth),
    o.target.z + dist * Math.sin(e),
  );
  /**
   * The up-vector, ROLLED about the view axis (spec.md §16.5).
   *
   * World +Z with no roll, which is what makes constrained orbit constrained.
   * With a roll it is that vector turned about the direction the camera looks —
   * Rodrigues on the two terms that survive when the vector being turned is
   * perpendicular to the axis, which world up is not in general, so the axial
   * component is kept and the rest turned.
   */
  if (o.roll) {
    const dir = new Vector3().subVectors(o.target, cam.position).normalize();
    const up = new Vector3(0, 0, 1);
    const along = dir.clone().multiplyScalar(up.dot(dir));
    const perp = up.clone().sub(along);
    const side = new Vector3().crossVectors(dir, perp);
    cam.up
      .copy(along)
      .addScaledVector(perp, Math.cos(o.roll))
      .addScaledVector(side, Math.sin(o.roll));
  } else {
    cam.up.set(0, 0, 1);
  }
  cam.lookAt(o.target);

  const halfW = o.halfHeight * aspect;
  cam.left = -halfW;
  cam.right = halfW;
  cam.top = o.halfHeight;
  cam.bottom = -o.halfHeight;
  cam.near = 0.01;
  cam.far = dist * 4;
  cam.updateProjectionMatrix();
}

/** Frame a 3D box, the 3D counterpart of ZOOM EXTENTS (spec.md §16.5). */
function frame(o: Orbit, b: Bounds3, aspect: number): void {
  o.target.set((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
  const dx = b.maxX - b.minX;
  const dy = b.maxY - b.minY;
  const dz = b.maxZ - b.minZ;
  // The diagonal, so the box stays inside the frustum from ANY orbit angle —
  // framing the axis-aligned extent alone clips the model as soon as it turns.
  const span = Math.max(Math.hypot(dx, dy, dz), 1e-6);
  o.halfHeight = clamp((span / 2) * 1.15, MIN_HALF_HEIGHT, MAX_HALF_HEIGHT);
  void aspect;
}

/**
 * A 3D pane (spec.md §16.5), one of possibly four (§16.18).
 *
 * `paneId` is what makes more than one of these correct rather than merely
 * possible: it is the key a pane publishes its camera under, the filter on
 * preset events, and what `setActivePane` names. Defaulted, so the single-pane
 * case is unchanged and every existing caller keeps working.
 */
/**
 * A subobject kind as a drafter reads it.
 *
 * ⚠ An explicit map, not `` t(`subobject.kind.${k}`) `` — a templated key is
 * invisible to the orphan sweep (`booleanCommands.ts`).
 */
const SUBOBJECT_KIND: Record<SubobjectKind, StringKey> = {
  face: "subobject.kind.face",
  edge: "subobject.kind.edge",
  vertex: "subobject.kind.vertex",
};

/**
 * The fastest the Wireframe SILHOUETTE is rebuilt while the view turns, in ms —
 * about 30 a second. Rebuilding walks every smooth edge of every solid, which a
 * large model can make the slowest thing in an orbit frame; the camera itself
 * still moves every frame, and the outline catches up at the end of the drag.
 */
const SILHOUETTE_MS = 33;

/** A GRIP GIZMO's rotate rings, as a fraction of the gizmo's size (§16.13). */
const RING_SCALE = 0.7;

export function View3D({
  drawing,
  session,
  paneId = MAIN_3D_PANE,
  initialView,
  overlayScale = 1,
}: {
  drawing: Drawing;
  /**
   * The one session both panes run against (spec.md §16.5).
   *
   * Needed for §16.6's point input: a click here has to be able to ANSWER a
   * running command's point prompt, which until now only `DrawingView` could do —
   * so every §16 command had to be driven from the pane where its geometry is
   * invisible.
   */
  session: CommandSession;
  paneId?: string;
  initialView?: PresetView;
  /**
   * ⛔ fix/122: the ViewCube and the preset buttons drawn at this scale, anchored
   * to the pane's top-right. The corner 3D window passes < 1 when its pane is too
   * short for them at full size, so they shrink rather than fall off the bottom.
   */
  overlayScale?: number;
}) {
  // ⚠⚠ `useLanguage()` because dockview mounts this OUTSIDE App's tree, so a
  // language switch does not re-render it — it would keep its last render and
  // sit there in the previous language. `readersResolveKeys` names it.
  useLanguage();
  /** Redrawn when this pane becomes active, to move §16.18's border. */
  /**
   * ⚠ From the ONE record of the active viewport (`useActiveViewport`), which
   * the 2D pane reads too — so exactly one pane of this drawing has the border.
   * It re-renders when a pane registers, which is what made the first-draw
   * `setIsActive` this used to need (a single pane showed no cube until it was
   * clicked) unnecessary.
   */
  const isActive = useActiveViewport(drawing.id) === paneId;
  /**
   * The cube and the preset widget: on the active pane — and ALWAYS on a pane
   * that is not one of the four-up's, the corner 3D view or the document's own
   * 3D mode. Those are the only 3D pane there is; clicking the 2D pane beside
   * the corner view makes the 2D pane active and must not take the corner
   * view's own controls away.
   */
  const showsControls = isActive || !paneId.startsWith("view3d:");
  const hostRef = useRef<HTMLDivElement>(null);
  const dropMaterialRef = useRef<((clientX: number, clientY: number, matId: string) => void) | null>(null);
  /**
   * The selection marquee, in pane pixels (spec.md §16.6, §3.1).
   *
   * React state rather than a ref, because unlike the camera it is not in the
   * hot path: it changes only while a drag is in progress, and repainting one
   * absolutely positioned box per pointer move costs nothing.
   */
  const [marqueeRect, setMarqueeRect] = useState<{ start: Point; current: Point } | null>(null);
  /**
   * §2.5's Shift+right-click override menu, in THIS pane (spec.md §16.6).
   *
   * The 2D pane has had one since object snap shipped; this pane could snap and
   * could not force a type, which is the half of §2.5 that exists for the case
   * where the global toggles are giving a drafter the wrong answer. What is armed
   * is shared module state, so a type forced here is forced for the next pick
   * wherever it happens.
   */
  const [snapMenu, setSnapMenu] = useState<{ x: number; y: number } | null>(null);
  const [vpMenu, setVpMenu] = useState<{ x: number; y: number } | null>(null);
  const [cubeAngles, setCubeAngles] = useState<ViewAngles>(PRESET_VIEWS[DEFAULT_VIEW]);
  /**
   * §16.13's gizmo, in SCREEN coordinates.
   *
   * Drawn as an SVG overlay rather than into the WebGL scene, for the reason the
   * marquee already gives: a manipulator is CHROME. It is also what lets the
   * hit-test be the analytic one `gizmo.ts` tests, instead of a second raycast
   * that could disagree with it.
   */
  const [gizmo, setGizmo] = useState<{
    o: { x: number; y: number };
    tips: { x: number; y: number }[];
    corners: { x: number; y: number }[];
    /**
     * Present only for §16.13's GRIP GIZMO: what the handles do in the grip's
     * mode (arrows, rings, a cube), the RINGS to draw for a rotate, and the
     * handle that is ARMED — the constraint a drag is held to.
     */
    grip?: {
      kind: GripGizmoKind;
      rings: { x: number; y: number }[][];
      armed: GizmoHandle;
    };
  } | null>(null);
  const [gizmoMode, setGizmoMode] = useState<GizmoMode>("move");
  /**
   * §16.13's selected face, edge or vertex, in SCREEN coordinates.
   *
   * SVG chrome beside the gizmo rather than geometry in the WebGL scene, for the
   * same reason the marquee is: a highlight is not part of the model, and drawing
   * it here means it is projected by the very projector the hit-test used, so
   * what is outlined and what a click finds cannot disagree.
   */
  const [subHighlight, setSubHighlight] = useState<{
    kind: SubobjectKind;
    segments: [{ x: number; y: number }, { x: number; y: number }][];
    points: { x: number; y: number }[];
  } | null>(null);
  /**
   * The mode the DRAG reads, as a ref.
   *
   * The effect below is built once and closes over its variables; a state value
   * captured there would be whatever it was when the pane mounted, so every drag
   * would be a Move however many times Space had been pressed.
   */
  const modeRef = useRef<GizmoMode>("move");
  const [walkHud, setWalkHud] = useState<{
    active: boolean;
    mode: FpWalkMode;
    collision: boolean;
    speedMps: number;
    gamepadLabel: string | null;
    pointerLocked: boolean;
    recording: boolean;
    recordedCount: number;
    playing: boolean;
    levels: readonly { readonly id: string; readonly name: string; readonly elevation: number }[];
    minimapPose: MinimapPose;
    minimapRects: readonly MinimapRect[];
    clashRects: readonly MinimapRect[];
  }>({
    active: false,
    mode: "walk",
    collision: true,
    speedMps: 3.5,
    gamepadLabel: null,
    pointerLocked: false,
    recording: false,
    recordedCount: 0,
    playing: false,
    levels: [],
    minimapPose: { nx: 0.5, ny: 0.5, headingRad: 0 },
    minimapRects: [],
    clashRects: [],
  });
  const [walkSettingsOpen, setWalkSettingsOpen] = useState(false);
  const [walkSettings, setWalkSettings] = useState<WalkSettings>(DEFAULT_WALK_SETTINGS);
  const walkSettingsRef = useRef<WalkSettings>(DEFAULT_WALK_SETTINGS);
  walkSettingsRef.current = walkSettings;
  const [walkKeyframes, setWalkKeyframes] = useState<{ id: string; name: string; durationSec: number }[]>([]);
  const walkDurationsRef = useRef<Record<string, number>>({});
  const [perfBadge, setPerfBadge] = useState<{ fps: number; drawCalls: number } | null>(null);
  const [showLowPowerHint, setShowLowPowerHint] = useState(false);
  const fpsMonitorRef = useRef<SustainedFpsMonitor>(new SustainedFpsMonitor());
  const perfModeSetting = useSettingsStore((s) => s.drafting.performanceMode);
  const walkApiRef = useRef<{
    toggle: (mode?: FpWalkMode) => void;
    stop: () => void;
    setMode: (mode: FpWalkMode) => void;
    toggleCollision: () => void;
    requestLock: () => void;
    captureShot: () => void;
    toggleRecord: () => void;
    togglePlay: () => void;
    exportFrames: () => Promise<void>;
    jumpLevel: (elevation: number) => void;
    syncKeyframes: () => void;
    moveKeyframe: (index: number, dir: -1 | 1) => void;
    removeKeyframe: (index: number) => void;
  } | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: WebGLRenderer;
    try {
      const initTier = resolvePerformanceProfile(
        useSettingsStore.getState().drafting.performanceMode,
      ).tier;
      renderer = new WebGLRenderer({ antialias: initTier !== "lowPower", stencil: true });
    } catch {
      // A machine or a test environment with no WebGL must not take the app
      // down — the 2D pane is the product, and this one is additive.
      // ⚠⚠ A FIFTH shape: assigned to `textContent`, not rendered by React at
      // all. No guard in this repo sees a DOM assignment, and the census reads
      // it as `assigned` prose only if it clears the three-word bar.
      host.textContent = t("view3d.noWebGL");
      host.style.padding = "12px 16px";
      host.style.color = "var(--text-dim, #9aa0a6)";
      host.style.fontSize = "12px";
      return;
    }
    let interacting = false;
    let interactSettleTimer: ReturnType<typeof setTimeout> | null = null;
    let appliedDpr = effectiveDevicePixelRatio(
      useSettingsStore.getState().drafting.performanceMode,
      false,
    );
    renderer.setPixelRatio(appliedDpr);
    const syncPerformanceDpr = (isInteracting: boolean) => {
      const nextDpr = effectiveDevicePixelRatio(
        useSettingsStore.getState().drafting.performanceMode,
        isInteracting,
      );
      if (Math.abs(nextDpr - appliedDpr) > 0.01) {
        appliedDpr = nextDpr;
        renderer.setPixelRatio(nextDpr);
      }
    };
    const markInteracting = (redrawAfterSettle = true) => {
      interacting = true;
      syncPerformanceDpr(true);
      if (interactSettleTimer) clearTimeout(interactSettleTimer);
      interactSettleTimer = setTimeout(() => {
        interactSettleTimer = null;
        if (disposed) return;
        interacting = false;
        syncPerformanceDpr(false);
        if (redrawAfterSettle) draw();
      }, 140);
    };
    host.appendChild(renderer.domElement);
    renderer.domElement.style.display = "block";

    /**
     * The CHROME layer: a 2D canvas over the WebGL one (spec.md §16.6, §2.5).
     *
     * §16.6's snap marker is drawn here rather than in the scene, for the reason
     * the marquee and the gizmo already give — a marker is not part of the model.
     * A canvas rather than SVG so it is the SAME drawing code the 2D pane uses:
     * `drawSnapMarkerAt` takes a screen position, and the glyph vocabulary cannot
     * drift between panes because there is only one of it.
     *
     * `pointerEvents: none` — the pane's own handlers own every gesture.
     */
    const overlay = document.createElement("canvas");
    overlay.style.cssText =
      "position:absolute; inset:0; display:block; pointer-events:none;";
    host.appendChild(overlay);

    const resolveBgHex = () =>
      resolve3dViewportBg(
        useSettingsStore.getState().theme.preset,
        useSettingsStore.getState().drafting,
        initPaneStyle(paneId, useSettingsStore.getState().drafting.visualStyle),
      );
    const resolveBgNum = () => {
      const hex = resolveBgHex().replace("#", "");
      const n = parseInt(hex, 16);
      return Number.isFinite(n) ? n : BACKGROUND;
    };

    const scene = new Scene();
    scene.background = new Color(resolveBgNum());
    const camera = new OrthographicCamera();
    const perspCamera = new PerspectiveCamera(45, 1, 0.1, 100000);
    const activeCamera = (): Camera =>
      getLightingState().projection === "perspective" ? perspCamera : camera;
    let lastSceneBounds: { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number } | null = null;
    type RenderGizmoDrag =
      | { kind: "light"; id: string; startX: number; startY: number; startPos: { x: number; y: number; z: number } }
      | { kind: "spotTarget"; id: string; startX: number; startY: number; startPos: { x: number; y: number; z: number } }
      | { kind: "section"; axis: SectionBoxAxis; sign: -1 | 1; startX: number; startY: number; startBox: ReturnType<typeof getLightingState>["sectionBox"] }
      | {
          kind: "bim3d";
          handleId: string;
          axis: "z" | "xy";
          startX: number;
          startY: number;
          startAt: { x: number; y: number; z: number };
          lastWorld?: { x: number; y: number; z: number };
          readout?: string;
        };
    const renderGizmoDragRef: { current: RenderGizmoDrag | null } = { current: null };
    const lighting = createLightingController({
      scene,
      renderer,
      background: BACKGROUND,
      getBackground: resolveBgNum,
      getBasePbrMaterials: () => [solidPbr, surfacePbr],
      getClippedMaterials: () => [solidShade, solidPbr, surfaceShade, surfacePbr, xray, occlude],
      getLineMaterials: () => [...edges, ...silhouettes].map((m) => m.material),
      getCustomPbrMaterials: () => customPbrMeshes.map((e) => e.mat),
      getSceneBounds: () => lastSceneBounds,
      getSolidMeshes: () => [
        ...(solidMesh ? [solidMesh] : []),
        ...customPbrMeshes.map((e) => e.mesh),
      ],
      getAllowShadows: () =>
        resolvePerformanceProfile(
          useSettingsStore.getState().drafting.performanceMode,
        ).allowShadows,
      onAsyncEnvLoaded: () => {
        if (!disposed) {
          lighting.apply(getLightingState());
          draw();
        }
      },
    });
    type AoComposerHandle = {
      composer: { render: () => void; setSize: (w: number, h: number) => void; dispose?: () => void };
      ssaoPass: { kernelRadius: number; minDistance: number; maxDistance: number; camera: Camera; setSize: (w: number, h: number) => void };
      renderPass: { camera: Camera };
    };
    let aoHandle: AoComposerHandle | null = null;
    let aoLastW = 0;
    let aoLastH = 0;
    let fpState: FpWalkState | null = null;
    let fpPrevProjection: "orthographic" | "perspective" | null = null;
    let fpRafId = 0;
    let fpLastTime = 0;
    let fpRightDrag: { x: number; y: number } | null = null;
    let fpPendingLookYaw = 0;
    let fpPendingLookPitch = 0;
    let fpGamepadEdge: GamepadEdgeState = EMPTY_GAMEPAD_EDGE;
    let fpBookmarkIndex = -1;
    let fpObstacles: { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number }[] = [];
    let fpFloors: WalkFloorSurface[] = [];
    let fpRecorder: WalkPathRecorder | null = null;
    let fpLastRecorded: CameraBookmark[] = [];
    let fpPlayRaf = 0;
    let fpPlayStart = 0;
    let fpShotCounter = 0;
    let perfEmaFps = 60;
    let perfLastFrameMs = 0;
    let perfLastPublishMs = 0;
    const fpKeys = new Set<string>();
    let aoLoading = false;
    let aoFailed = false;
    const ensureAoComposer = () => {
      if (aoHandle || aoLoading || aoFailed) return;
      aoLoading = true;
      void Promise.all([
        import("three/examples/jsm/postprocessing/EffectComposer.js"),
        import("three/examples/jsm/postprocessing/RenderPass.js"),
        import("three/examples/jsm/postprocessing/SSAOPass.js"),
        import("three/examples/jsm/postprocessing/OutputPass.js"),
      ])
        .then(([{ EffectComposer }, { RenderPass }, { SSAOPass }, { OutputPass }]) => {
          if (disposed) return;
          const { w, h } = size();
          const composer = new EffectComposer(renderer);
          const renderPass = new RenderPass(scene, activeCamera());
          const ssaoPass = new SSAOPass(scene, activeCamera(), w, h);
          ssaoPass.kernelRadius = 16;
          ssaoPass.minDistance = 0.005;
          ssaoPass.maxDistance = 0.1;
          const outputPass = new OutputPass();
          composer.addPass(renderPass);
          composer.addPass(ssaoPass);
          composer.addPass(outputPass);
          aoHandle = { composer, ssaoPass, renderPass };
          draw();
        })
        .catch(() => {
          aoFailed = true;
        })
        .finally(() => {
          aoLoading = false;
        });
    };
    let camSimGroup: Group | null = null;
    const disposeCamSimGroup = () => {
      if (!camSimGroup) return;
      scene.remove(camSimGroup);
      camSimGroup.traverse((obj) => {
        const anyObj = obj as { geometry?: BufferGeometry; material?: Material | Material[] };
        if (anyObj.geometry) anyObj.geometry.dispose();
        if (anyObj.material) {
          if (Array.isArray(anyObj.material)) {
            for (const m of anyObj.material) m.dispose();
          } else {
            anyObj.material.dispose();
          }
        }
      });
      camSimGroup = null;
    };
    let fdmPreviewGroup: Group | null = null;
    const disposeFdmGroup = () => {
      if (!fdmPreviewGroup) return;
      scene.remove(fdmPreviewGroup);
      fdmPreviewGroup.traverse((obj) => {
        const mesh = obj as LineSegments;
        if (mesh.geometry) mesh.geometry.dispose();
        if (mesh.material) {
          if (Array.isArray(mesh.material)) {
            for (const m of mesh.material) m.dispose();
          } else {
            mesh.material.dispose();
          }
        }
      });
      fdmPreviewGroup = null;
    };
    const syncFdmPreview = () => {
      disposeFdmGroup();
      const pv = getCamPreview()?.fdmPreview;
      if (!pv || pv.layers.length === 0) return;
      const group = new Group();
      // Build plate outline & subtle grid at Z=0 + build-volume bounds.
      const bx = pv.bedX;
      const by = pv.bedY;
      const bz = pv.bedZ;
      const plateVerts: number[] = [
        0, 0, 0, bx, 0, 0, bx, 0, 0, bx, by, 0, bx, by, 0, 0, by, 0, 0, by, 0, 0, 0, 0,
        0, 0, bz, bx, 0, bz, bx, 0, bz, bx, by, bz, bx, by, bz, 0, by, bz, 0, by, bz, 0, 0, bz,
        0, 0, 0, 0, 0, bz, bx, 0, 0, bx, 0, bz, bx, by, 0, bx, by, bz, 0, by, 0, 0, by, bz,
      ];
      const gridStep = 25;
      for (let gx = gridStep; gx < bx; gx += gridStep) {
        plateVerts.push(gx, 0, 0, gx, by, 0);
      }
      for (let gy = gridStep; gy < by; gy += gridStep) {
        plateVerts.push(0, gy, 0, bx, gy, 0);
      }
      const plateGeo = new BufferGeometry();
      plateGeo.setAttribute("position", new BufferAttribute(new Float32Array(plateVerts), 3));
      const plateMat = new LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.45 });
      group.add(new LineSegments(plateGeo, plateMat));

      const limit = Math.max(1, Math.min(pv.layers.length, pv.maxLayer));
      let segCount = 0;
      for (let i = 0; i < limit; i++) segCount += pv.layers[i]!.segments.length;
      if (segCount > 0) {
        const pos = new Float32Array(segCount * 6);
        const col = new Float32Array(segCount * 6);
        const tmpColor = new Color();
        let o = 0;
        for (let i = 0; i < limit; i++) {
          const layer = pv.layers[i]!;
          const z = layer.zMm;
          const isTop = i === limit - 1;
          for (const s of layer.segments) {
            if (s.role === "wallOuter") tmpColor.setHex(isTop ? 0xfdba74 : 0xf97316);
            else if (s.role === "wallInner") tmpColor.setHex(0xeab308);
            else if (s.role === "infill") tmpColor.setHex(0x06b6d4);
            else if (s.role === "brim") tmpColor.setHex(0x22c55e);
            else tmpColor.setHex(0xa855f7);
            pos[o] = s.x1;
            pos[o + 1] = s.y1;
            pos[o + 2] = z;
            pos[o + 3] = s.x2;
            pos[o + 4] = s.y2;
            pos[o + 5] = z;
            col[o] = tmpColor.r;
            col[o + 1] = tmpColor.g;
            col[o + 2] = tmpColor.b;
            col[o + 3] = tmpColor.r;
            col[o + 4] = tmpColor.g;
            col[o + 5] = tmpColor.b;
            o += 6;
          }
        }
        const tpGeo = new BufferGeometry();
        tpGeo.setAttribute("position", new BufferAttribute(pos, 3));
        tpGeo.setAttribute("color", new BufferAttribute(srgbToLinearInPlace(col), 3));
        const tpMat = new LineBasicMaterial({ vertexColors: true });
        group.add(new LineSegments(tpGeo, tpMat));
      }
      fdmPreviewGroup = group;
      scene.add(fdmPreviewGroup);
    };
    const syncCamStockMesh = () => {
      const pv = getCamPreview();
      disposeCamSimGroup();
      if (!pv?.simulation || !pv.show3dStock) return;

      const { timeline, progress } = pv.simulation;
      const stockT = timeline.stock.thickness;
      const analysis = analyzeCamStock(timeline, progress, { maxGrid: 96 });
      const data = heightmapToMeshData(analysis.heightmap);

      const group = new Group();

      // 1. Carved stock mesh
      const geo = new BufferGeometry();
      geo.setAttribute("position", new BufferAttribute(data.positions, 3));
      geo.setAttribute("normal", new BufferAttribute(data.normals, 3));
      geo.setAttribute("color", new BufferAttribute(srgbToLinearInPlace(data.colors), 3));
      geo.setIndex(new BufferAttribute(data.indices, 1));
      const mat = new MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.65,
        metalness: 0.1,
      });
      group.add(new Mesh(geo, mat));

      // 2. Live 3D cutter, shank & collet holder
      const snap = sampleCamSimulation(timeline, progress);
      const toolR = Math.max(0.5, snap.toolDiameter * 0.5);
      const fluteH = Math.max(12, snap.toolDiameter * 4);
      const holderR = Math.max(9, snap.toolDiameter * 1.5);
      const holderH = Math.max(18, snap.toolDiameter * 2.5);
      const tipZ = stockT + snap.z;

      const cutterGeo = new CylinderGeometry(toolR, toolR, fluteH, 20);
      cutterGeo.rotateX(Math.PI / 2);
      const cutterMat = new MeshStandardMaterial({
        color: snap.moveKind === "rapid" ? 0xf59e0b : 0xcbd5e1,
        metalness: 0.85,
        roughness: 0.25,
      });
      const cutterMesh = new Mesh(cutterGeo, cutterMat);
      cutterMesh.position.set(snap.x, snap.y, tipZ + fluteH * 0.5);
      group.add(cutterMesh);

      const holderGeo = new CylinderGeometry(holderR, holderR * 0.85, holderH, 20);
      holderGeo.rotateX(Math.PI / 2);
      const holderMat = new MeshStandardMaterial({
        color: 0x334155,
        metalness: 0.65,
        roughness: 0.4,
      });
      const holderMesh = new Mesh(holderGeo, holderMat);
      holderMesh.position.set(snap.x, snap.y, tipZ + fluteH + holderH * 0.5);
      group.add(holderMesh);

      // 3. 3D toolpath line overlay above stock
      if (timeline.segments.length > 0) {
        const pathPos: number[] = [];
        const pathCol: number[] = [];
        for (const seg of timeline.segments) {
          pathPos.push(
            seg.from.x,
            seg.from.y,
            stockT + seg.from.z + 0.15,
            seg.to.x,
            seg.to.y,
            stockT + seg.to.z + 0.15,
          );
          const isRapid = seg.kind === "rapid" || seg.kind === "retract";
          const isPlunge = seg.kind === "plunge";
          const r = isRapid ? 0.96 : isPlunge ? 0.22 : 0.55;
          const g = isRapid ? 0.62 : isPlunge ? 0.74 : 0.36;
          const b = isRapid ? 0.04 : isPlunge ? 0.97 : 0.96;
          pathCol.push(r, g, b, r, g, b);
        }
        const pathGeo = new BufferGeometry();
        pathGeo.setAttribute("position", new BufferAttribute(new Float32Array(pathPos), 3));
        pathGeo.setAttribute("color", new BufferAttribute(srgbToLinearInPlace(new Float32Array(pathCol)), 3));
        const pathMat = new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.75 });
        group.add(new LineSegments(pathGeo, pathMat));
      }

      // 4. Red 3D collision cross markers
      if (analysis.collisions.length > 0) {
        const mPos: number[] = [];
        const arm = Math.max(4, Math.min(18, Math.max(timeline.stock.width, timeline.stock.height) * 0.03));
        for (const col of analysis.collisions) {
          const cx = col.point.x;
          const cy = col.point.y;
          const cz = stockT + col.point.z + 0.4;
          mPos.push(
            cx - arm, cy, cz, cx + arm, cy, cz,
            cx, cy - arm, cz, cx, cy + arm, cz,
            cx, cy, cz - arm, cx, cy, cz + arm,
          );
        }
        const markerGeo = new BufferGeometry();
        markerGeo.setAttribute("position", new BufferAttribute(new Float32Array(mPos), 3));
        const markerMat = new LineBasicMaterial({ color: 0xef4444 });
        group.add(new LineSegments(markerGeo, markerMat));
      }

      camSimGroup = group;
      scene.add(camSimGroup);
    };
    const offCamPreview = subscribeCamPreview(() => {
      if (disposed) return;
      syncCamStockMesh();
      syncFdmPreview();
      draw();
    });

    let peerMarkersGroup: Group | null = null;
    const disposePeerMarkers = () => {
      if (!peerMarkersGroup) return;
      scene.remove(peerMarkersGroup);
      peerMarkersGroup.traverse((obj) => {
        const ls = obj as LineSegments;
        if (ls.geometry) ls.geometry.dispose();
        if (ls.material) {
          if (Array.isArray(ls.material)) {
            for (const m of ls.material) m.dispose();
          } else {
            ls.material.dispose();
          }
        }
      });
      peerMarkersGroup = null;
    };
    const syncPeerMarkers = () => {
      disposePeerMarkers();
      const peers = currentPeers();
      if (peers.length === 0) return;
      const group = new Group();
      const pos: number[] = [];
      const col: number[] = [];
      const tmpColor = new Color();
      const pushSeg = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) => {
        pos.push(x1, y1, z1, x2, y2, z2);
        col.push(tmpColor.r, tmpColor.g, tmpColor.b, tmpColor.r, tmpColor.g, tmpColor.b);
      };
      for (const peer of peers) {
        tmpColor.set(peer.presence.color || "#3b82f6");
        const cur = peer.presence.cursor;
        if (cur) {
          const cz = cur.z ?? 0;
          const arm = 0.6;
          pushSeg(cur.x - arm, cur.y, cz, cur.x + arm, cur.y, cz);
          pushSeg(cur.x, cur.y - arm, cz, cur.x, cur.y + arm, cz);
          pushSeg(cur.x, cur.y, cz, cur.x, cur.y, cz + 1.5);
        }
        const selIds = peer.presence.selection;
        if (selIds && selIds.length > 0) {
          for (const id of selIds) {
            const ent = drawing.get(id);
            if (!ent) continue;
            const b = drawing.drawnBounds(ent);
            if (!b) continue;
            const z0 = ent.elevation ?? 0;
            const z1 = z0 + 1;
            pushSeg(b.minX, b.minY, z0, b.maxX, b.minY, z0);
            pushSeg(b.maxX, b.minY, z0, b.maxX, b.maxY, z0);
            pushSeg(b.maxX, b.maxY, z0, b.minX, b.maxY, z0);
            pushSeg(b.minX, b.maxY, z0, b.minX, b.minY, z0);
            pushSeg(b.minX, b.minY, z1, b.maxX, b.minY, z1);
            pushSeg(b.maxX, b.minY, z1, b.maxX, b.maxY, z1);
            pushSeg(b.maxX, b.maxY, z1, b.minX, b.maxY, z1);
            pushSeg(b.minX, b.maxY, z1, b.minX, b.minY, z1);
            pushSeg(b.minX, b.minY, z0, b.minX, b.minY, z1);
            pushSeg(b.maxX, b.minY, z0, b.maxX, b.minY, z1);
            pushSeg(b.maxX, b.maxY, z0, b.maxX, b.maxY, z1);
            pushSeg(b.minX, b.maxY, z0, b.minX, b.maxY, z1);
          }
        }
      }
      if (pos.length > 0) {
        const geo = new BufferGeometry();
        geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
        geo.setAttribute("color", new BufferAttribute(srgbToLinearInPlace(new Float32Array(col)), 3));
        const mat = new LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.9 });
        group.add(new LineSegments(geo, mat));
        peerMarkersGroup = group;
        scene.add(peerMarkersGroup);
      }
    };
    const offPeers3d = onPresenceChange(() => {
      if (disposed) return;
      syncPeerMarkers();
      draw();
    });
    /**
     * §16.7's edges, as one batch per SCREEN WIDTH.
     *
     * ⚠⚠ Not one mesh any more: WebGL ignores `gl.lineWidth`, so honouring
     * lineweight needs screen-space quads (`LineSegments2`) — and a `LineMaterial`
     * carries ONE width. With LWT off every segment is hairline, so this collapses
     * to a single batch, which is exactly what the pane drew before.
     *
     * ⚠ Each batch owns its material, so both are disposed together — a material
     * left behind keeps its shader program and its resolution uniform alive.
     */
    let edges: LineSegments2[] = [];
    const clearEdges = () => {
      for (const m of edges) {
        scene.remove(m);
        m.geometry.dispose();
        m.material.dispose();
      }
      edges = [];
    };

    /**
     * Line meshes for a built wireframe, one per lineweight — shared by the
     * drawing's EDGES and the Wireframe SILHOUETTE, so both draw with the same
     * materials, colours and widths. The caller adds them to the scene.
     */
    const lineMeshes = (wire: Wireframe): LineSegments2[] => {
      const out: LineSegments2[] = [];
      if (wire.segmentCount > 0) {
        const lwt = useSettingsStore.getState().drafting.showLineweights;
        for (const g of groupByWidth(wire, lwt)) {
          const geom = new LineSegmentsGeometry();
          geom.setPositions(g.positions);
          // ⚠ The same conversion, and this is the one that reaches every entity
          // in the drafting default. See `colorSpace.ts`.
          geom.setColors(srgbToLinearInPlace(g.colors));
          const mat = new LineMaterial({
            vertexColors: true,
            // ⚠ SCREEN pixels, so `worldUnits` stays false: §7.3's rule is that a
            // lineweight keeps its apparent thickness at every zoom. World units
            // here would be the classic bug — lines ballooning as you zoom in.
            worldUnits: false,
            linewidth: g.widthPx,
          });
          mat.clippingPlanes = lighting.getActiveClipPlanes();
          /*
           * ⚠⚠ **NO `mat.resolution.set(...)` HERE, AND THAT IS MEASURED.**
           *
           * The quad shader divides by a resolution uniform, so the obvious
           * reading is that an unset one renders nothing — and that is what the
           * first version of this code asserted, in a ⛔⛔ comment, from general
           * knowledge rather than from this version of three.
           *
           * ⛔ It is FALSE for r0.185: `LineSegments2.onBeforeRender` calls
           * `renderer.getViewport()` and sets the uniform itself before every
           * render of a visible object, and `LineMaterial`'s own doc says so.
           * Measured on a real GPU before deleting anything — a material that was
           * never given a resolution went in at (0, 0), came out at (200, 120),
           * and drew its full 10 pixels.
           *
           * ⚠ So an explicit set here, and a loop over `edges` on every resize,
           * were both dead code held in place by a frightening comment. Re-add
           * them only if an upgrade removes that callback — and measure first.
           */
          const m = new LineSegments2(geom, mat);
          out.push(m);
        }
      }
      return out;
    };

    /**
     * §16.7's WIREFRAME SILHOUETTE — the outline of a body's SMOOTH faces as seen
     * from the camera (`silhouetteOf`), so a filleted solid, a cylinder's sides
     * and a sphere read in Wireframe (owner, 2026-09-29: a committed fillet was
     * INVISIBLE there, having no crease edge at all).
     *
     * ⚠ A SEPARATE layer from `edges`, because it depends on the camera and the
     * edges do not: `sync` rebuilds on a change to the drawing, this on a change
     * to the VIEW — throttled (`SILHOUETTE_MS`), and skipped when the view
     * direction has not moved. Only the Wireframe style draws it; the shaded
     * styles show the surface itself.
     */
    let silhouettes: LineSegments2[] = [];
    let silhouetteSource: {
      solids: Entity[];
      opts: Omit<Parameters<typeof buildWireframe>[1], "paths">;
    } | null = null;
    let silhouetteKey: string | null = null;
    let silhouetteAt = 0;
    let silhouetteTimer: ReturnType<typeof setTimeout> | null = null;
    const clearSilhouettes = () => {
      for (const m of silhouettes) {
        scene.remove(m);
        m.geometry.dispose();
        m.material.dispose();
      }
      silhouettes = [];
    };
    /** Rebuild the silhouette for the camera as it stands, if it has turned. */
    const refreshSilhouettes = () => {
      if (!silhouetteSource) {
        if (silhouettes.length) clearSilhouettes();
        silhouetteKey = null;
        return;
      }
      camera.updateMatrixWorld();
      const look = new Vector3();
      camera.getWorldDirection(look);
      const toward = { x: -look.x, y: -look.y, z: -look.z };
      // A thousandth of a radian of turn changes no pixel worth redrawing.
      const key = [toward.x, toward.y, toward.z].map((v) => v.toFixed(3)).join(",");
      if (key === silhouetteKey) return;
      const now = performance.now();
      if (now - silhouetteAt < SILHOUETTE_MS) {
        // THROTTLED, with a trailing rebuild so the outline is right once the
        // orbit rests rather than stuck at the last throttled frame.
        if (!silhouetteTimer) {
          silhouetteTimer = setTimeout(() => {
            silhouetteTimer = null;
            draw();
          }, SILHOUETTE_MS - (now - silhouetteAt));
        }
        return;
      }
      silhouetteAt = now;
      silhouetteKey = key;
      clearSilhouettes();
      const { solids, opts } = silhouetteSource;
      silhouettes = lineMeshes(
        // `colouredParts` named, not only spread: `partColours.test.ts` reads every
        // `buildWireframe(` call here for it, and the silhouette takes part colours
        // exactly as the edges do.
        buildWireframe(solids, {
          ...opts,
          colouredParts: opts.colouredParts,
          paths: (e) => silhouetteOf(e, opts.tolerance, toward),
        }),
      );
      for (const m of silhouettes) scene.add(m);
    };

    // --- §16.7's ONE FIXED LIGHTING SETUP ----------------------------------
    // There are no lights in Draft (§16.17): these are not scene objects a user
    // can place or edit, they are how "shaded" is defined.
    //
    // It tracks the camera, because a world-fixed light leaves whole sides of a
    // model in flat black as you orbit. But it is deliberately OFF the view
    // axis, and that is not a taste decision: in a true isometric all three
    // visible faces of a box make the SAME angle with the view direction, so a
    // pure headlight shades them identically and the form does not read at all —
    // in the one projection a drafter uses most.
    /** How far off the view axis, as a fraction of the camera distance. */
    const LIGHT_OFFSET = { right: 0.55, up: 0.4 };

    /** Faces of closed BODIES: outward-wound, so back faces are culled. */
    const solidShade = new MeshLambertMaterial({ vertexColors: true, side: FrontSide });
    const solidPbr = new MeshStandardMaterial({
      vertexColors: true,
      side: FrontSide,
      roughness: 0.45,
      metalness: 0.15,
    });
    /**
     * Faces of §16.8's SURFACES: no volume, both sides visible. The material is
     * where that difference becomes visible, which is the point — a closed
     * polyline with thickness looks like a box and is not one.
     */
    const surfaceShade = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
    const surfacePbr = new MeshStandardMaterial({
      vertexColors: true,
      side: DoubleSide,
      roughness: 0.45,
      metalness: 0.15,
    });

    /**
     * Hidden-line removal. The faces are painted in the BACKGROUND colour, so
     * they are never seen; all they do is write depth, and edges behind them
     * fail the depth test. `polygonOffset` pushes them a hair further away so an
     * edge lying exactly ON its own face still wins — without it a box's own
     * silhouette z-fights and stipples.
     */
    const occlude = new MeshBasicMaterial({
      color: BACKGROUND,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    /**
     * X-Ray. `depthWrite` off so translucent faces do not occlude each other in
     * whatever order they happen to be drawn, which is what makes interior
     * geometry stay visible while the form still reads (§16.7).
     */
    const xray = new MeshLambertMaterial({
      vertexColors: true,
      side: DoubleSide,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });

    let lastAppliedLighting = getLightingState();
    let syncSectionPoche: () => void = () => {};
    const applyLightingRig = () => {
      const rig = getLightingState();
      lastAppliedLighting = rig;
      lighting.apply(rig);
      syncSectionPoche();
    };

    let solidMesh: Mesh | null = null;
    let surfaceMesh: Mesh | null = null;
    const customPbrMeshes: { mesh: Mesh; mat: MeshStandardMaterial }[] = [];
    const instancedMeshes: InstancedMesh[] = [];
    const textureCache = new Map<string, Texture>();
    const pendingTextureLoads = new Set<string>();
    const texLoader = new TextureLoader();
    let disposed = false;

    const clearCustomPbrMeshes = () => {
      for (const entry of customPbrMeshes) {
        scene.remove(entry.mesh);
        entry.mesh.geometry.dispose();
        entry.mat.dispose();
      }
      customPbrMeshes.length = 0;
      for (const im of instancedMeshes) {
        scene.remove(im);
        im.geometry.dispose();
      }
      instancedMeshes.length = 0;
    };

    const resolveThreeTexture = (
      tex: MaterialTexture | null,
      isColor: boolean,
      role: "diffuse" | "bump" | "roughness" | "scalar",
      materialKey?: string,
    ): Texture | null => {
      if (!tex || !tex.enabled || !tex.path.trim()) return null;
      const { uvScale, uvRotationDeg: uvRot } = resolveUvTransform(getLightingState(), materialKey);
      const cacheKey = `${tex.path}|${role}|${tex.repeat.u},${tex.repeat.v}|${tex.offset.u},${tex.offset.v}|${tex.rotation}|${uvScale}|${uvRot}`;
      const cached = textureCache.get(cacheKey);
      if (cached) return cached;

      const configure = (tObj: Texture): Texture => {
        tObj.wrapS = RepeatWrapping;
        tObj.wrapT = RepeatWrapping;
        tObj.repeat.set((tex.repeat.u || 1) * uvScale, (tex.repeat.v || 1) * uvScale);
        tObj.offset.set(tex.offset.u || 0, tex.offset.v || 0);
        tObj.rotation = (((tex.rotation || 0) + uvRot) * Math.PI) / 180;
        tObj.colorSpace = isColor ? SRGBColorSpace : NoColorSpace;
        tObj.needsUpdate = true;
        return tObj;
      };

      const procKind = isProceduralTexturePath(tex.path);
      if (procKind) {
        const gen = generateProceduralTextureData(procKind, 256);
        const pixels =
          role === "bump" ? gen.bump : role === "roughness" ? gen.roughness : gen.diffuse;
        const dt = new DataTexture(pixels, gen.size, gen.size, RGBAFormat);
        dt.generateMipmaps = true;
        dt.minFilter = LinearMipmapLinearFilter;
        dt.magFilter = LinearFilter;
        dt.anisotropy = Math.min(8, renderer.capabilities?.getMaxAnisotropy?.() ?? 4);
        configure(dt);
        textureCache.set(cacheKey, dt);
        return dt;
      }

      if (pendingTextureLoads.has(cacheKey)) return null;
      pendingTextureLoads.add(cacheKey);

      const finishUrl = (url: string, revoke: boolean) => {
        texLoader.load(
          url,
          (loaded) => {
            if (revoke) URL.revokeObjectURL(url);
            if (disposed) {
              loaded.dispose();
              return;
            }
            textureCache.set(cacheKey, configure(loaded));
            sync();
          },
          undefined,
          () => {
            if (revoke) URL.revokeObjectURL(url);
          },
        );
      };

      if (/^(https?:|data:|blob:)/i.test(tex.path)) {
        finishUrl(tex.path, false);
      } else {
        void readFileBytes(tex.path)
          .then((bytes) => {
            if (disposed) return;
            const blob = new Blob([bytes]);
            finishUrl(URL.createObjectURL(blob), true);
          })
          .catch(() => {
            /* Missing external texture path degrades cleanly to flat PBR color */
          });
      }
      return null;
    };

    applyLightingRig();

    // §16.18: a four-up's panes each open at their own preset. Defaulted so the
    // single pane still opens where it always did.
    const start = PRESET_VIEWS[initialView ?? DEFAULT_VIEW];
    const orbit: Orbit = {
      target: new Vector3(0, 0, 0),
      elevation: start.elevation,
      roll: start.roll ?? 0,
      azimuth: start.azimuth,
      halfHeight: 100,
    };
    let framed = false;

    const size = () => ({
      w: Math.max(1, host.clientWidth),
      h: Math.max(1, host.clientHeight),
    });

    /**
     * Tessellation tolerance from the current frustum, so curves stay smooth
     * when close and do not over-subdivide when the whole model is in view.
     *
     * Shared with PICKING rather than recomputed there: a picker working to a
     * different tolerance than the renderer would test against a rounder or
     * coarser circle than the one on screen, and a click near a curve would
     * land on the wrong side of it.
     */
    const toleranceOf = () => Math.max(orbit.halfHeight / 500, 1e-6);

    /**
     * §16.3's grid, on the construction plane (spec.md §16.3, §16.5, §2.3).
     *
     * ⚠ **The pane drew NO grid at all**, though §16.3 and §16.6 both say the
     * grid is drawn on the construction plane — so the pane was an empty
     * background with nothing to orient against, which is what a drafter reports
     * as the grid being hard to read.
     *
     * Rebuilt only when its INPUTS change, not every frame. The extent and the
     * interval both follow the camera, so an orbit that only turns the view
     * reuses the same buffers and a zoom rebuilds once — `key` is what decides,
     * and it is why this is not in `sync` (which watches the drawing) nor
     * unconditional (which would rebuild sixty times a second while orbiting).
     */
    let gridMesh: LineSegments | null = null;
    let gridKey = "";
    const gridMaterial = new LineBasicMaterial({ vertexColors: true });

    const syncGrid = (h: number) => {
      const d = useSettingsStore.getState().drafting;
      const rig = getLightingState();
      // Hide harsh dark lattice/axes during studio presentation renders with environment backdrop + shadow catcher.
      const hideLatticeForRender =
        Boolean(rig.clean3dPresentation) ||
        (rig.pbrEnabled && rig.environmentBackground && rig.groundPlane);
      // ⚠ `grid3dVisible`, NOT `gridVisible`: this pane's grid is its own switch
      // (GRID3D). Reading the 2D pane's meant that turning the lattice off to
      // read a dense plan also took the ground plane away here, which is not
      // what either gesture means. The AXES stay shared — "where is the origin
      // and which way is Z" is one question about the drawing.
      const parts = {
        lattice: d.grid3dVisible && !hideLatticeForRender,
        axes: d.axesVisible && !hideLatticeForRender,
      };
      // The lattice is centred on what the camera is LOOKING AT, in the frame's
      // own coordinates — so panning across a site carries the grid with it
      // rather than leaving it behind at the world origin.
      const centreWorld = { x: orbit.target.x, y: orbit.target.y };
      const centre = toUcs(drawing.ucs.current, centreWorld);
      // Three half-heights, so the lattice still fills the view when the camera
      // looks along the plane and the far edge is well outside the frustum.
      const extent = orbit.halfHeight * 3;
      // ⚠ But the FADE completes inside the view, which is a different number —
      // faded over the whole extent it never visibly happens and the lattice
      // reads as a uniform wall. See `Grid3DRequest.fadeRadius`.
      const fadeRadius = orbit.halfHeight;
      // Pixels per world unit, which is what §2.3's interval rule wants. The
      // camera is orthographic, so this is exact rather than a depth average.
      const scale = h / (2 * orbit.halfHeight);
      const style: GridStyle = {
        // ⚠ `gridSpacing`, NOT `snapSpacing` — the two are different settings and
        // taking the wrong one made this pane's lattice twice the 2D pane's
        // density for the same drawing. The snap interval is where the cursor
        // rounds to; the grid interval is where a line is drawn.
        spacing: d.gridSpacing,
        majorEvery: d.gridMajorEvery,
        minMinorPx: 8,
        // ⚠ §2.3's ISOMETRIC lattice is deliberately NOT passed. It is drawing
        // on isometric PAPER — a 2D convention for faking a 3D view — and in a
        // pane that has a real camera it would be a second, disagreeing
        // projection laid over the true one.
        limits: activeLimits(drawing.gridLimits),
      };
      // ⚠ The 3D pane's OWN palette, not the 2D pane's — the third set of grid
      // tokens, on the argument §9's paper set already records: a colour has to
      // match the surface it is drawn on and the job it does there. Here the
      // axes are the only orientation cue in an empty scene, and the 2D tokens
      // read as three shades of grey. `tokens.css` carries the full reasoning.
      const colors: GridColors = {
        minor: cssVar("--grid3d-minor", "#262c35"),
        major: cssVar("--grid3d-major", "#39424f"),
        axisX: cssVar("--grid3d-axis-x", "#d9615f"),
        axisY: cssVar("--grid3d-axis-y", "#56c07a"),
        axisZ: cssVar("--grid3d-axis-z", "#5aa6e0"),
      };
      const bgHex = resolveBgHex();
      const key = JSON.stringify([
        parts,
        Math.round(fadeRadius * 1e3),
        Math.round(centre.x * 1e3),
        Math.round(centre.y * 1e3),
        Math.round(extent * 1e3),
        Math.round(scale * 1e6),
        style,
        drawing.ucs.current,
        drawing.currentElevation,
        colors,
        bgHex,
      ]);
      if (key === gridKey) return;
      gridKey = key;

      if (gridMesh) {
        scene.remove(gridMesh);
        gridMesh.geometry.dispose();
        gridMesh = null;
      }
      if (!parts.lattice && !parts.axes) return;

      const g = grid3d({
        scale,
        extent,
        fadeRadius,
        center: centre,
        ucs: drawing.ucs.current,
        elevation: drawing.currentElevation,
        colors,
        // The pane's own background, passed in rather than looked up — the fade
        // moves a line towards the surface it is drawn on, and this module is
        // not the authority on what that surface is.
        background: bgHex,
        style,
        parts,
      });
      if (g.positions.length === 0) return;
      const geom = new BufferGeometry();
      geom.setAttribute("position", new BufferAttribute(g.positions, 3));
      // ⚠ Converted to the renderer's LINEAR working space, or the authored
      // token and the drawn colour are different colours — see
      // `srgbToLinearInPlace`. This is what makes the axes actually red, green
      // and blue rather than three shades of pale grey.
      geom.setAttribute("color", new BufferAttribute(srgbToLinearInPlace(g.colors), 3));
      gridMesh = new LineSegments(geom, gridMaterial);
      // Drawn FIRST and never depth-writing, so the model always wins where the
      // two overlap — a floor that z-fights with geometry lying on it is worse
      // than no floor.
      gridMesh.renderOrder = -1;
      gridMaterial.depthWrite = false;
      scene.add(gridMesh);
    };

    const refPlaneGroup = new Group();
    refPlaneGroup.renderOrder = -1;
    scene.add(refPlaneGroup);
    const sectionPocheGroup = new Group();
    sectionPocheGroup.userData.noPathTrace = true;
    scene.add(sectionPocheGroup);
    let pocheMat: MeshBasicMaterial | null = null;
    const clearSectionPoche = () => {
      while (sectionPocheGroup.children.length > 0) {
        const child = sectionPocheGroup.children.pop()!;
        sectionPocheGroup.remove(child);
      }
      if (pocheMat) {
        pocheMat.dispose();
        pocheMat = null;
      }
    };
    syncSectionPoche = () => {
      clearSectionPoche();
      const clips = lighting.getActiveClipPlanes();
      if (!clips || clips.length === 0) return;
      const pocheHex = getLightingState().sectionPocheColor ?? 0x262b33;
      pocheMat = new MeshBasicMaterial({
        color: pocheHex,
        side: BackSide,
        clippingPlanes: clips,
        depthWrite: true,
      });
      const sources: Mesh[] = [];
      if (solidMesh && solidMesh.visible) sources.push(solidMesh);
      for (const entry of customPbrMeshes) {
        if (entry.mesh.visible) sources.push(entry.mesh);
      }
      for (const src of sources) {
        const clone = new Mesh(src.geometry, pocheMat);
        clone.position.copy(src.position);
        clone.rotation.copy(src.rotation);
        clone.scale.copy(src.scale);
        clone.castShadow = false;
        clone.receiveShadow = false;
        clone.userData.noPathTrace = true;
        sectionPocheGroup.add(clone);
      }
    };
    let refPlaneVisuals: RefPlaneVisual[] = [];
    let refPlaneKey = "";
    const clearRefPlanes = () => {
      while (refPlaneGroup.children.length > 0) {
        const child = refPlaneGroup.children.pop()!;
        if ("geometry" in child && child.geometry && typeof (child.geometry as BufferGeometry).dispose === "function") {
          (child.geometry as BufferGeometry).dispose();
        }
        if ("material" in child && child.material && typeof (child.material as Material).dispose === "function") {
          (child.material as Material).dispose();
        }
        refPlaneGroup.remove(child);
      }
    };
    const syncRefPlanes = () => {
      const sys = drawing.system;
      const activeId = activeRefPlaneId(drawing.id);
      const resolved = sys ? resolveReferencePlanes(sys) : [];
      const extent = Math.max(orbit.halfHeight * 0.85, 25);
      const accentHex = cssVar("--accent", "#8b5cf6");
      const key = JSON.stringify([activeId, Math.round(extent), accentHex, resolved]);
      if (key === refPlaneKey) return;
      refPlaneKey = key;
      clearRefPlanes();
      refPlaneVisuals = buildRefPlaneVisuals(resolved, activeId, extent);
      for (const vis of refPlaneVisuals) {
        const [c0, c1, c2, c3] = vis.corners;
        const qPos = new Float32Array([
          c0.x, c0.y, c0.z, c1.x, c1.y, c1.z, c2.x, c2.y, c2.z,
          c0.x, c0.y, c0.z, c2.x, c2.y, c2.z, c3.x, c3.y, c3.z,
        ]);
        const quadGeo = new BufferGeometry();
        quadGeo.setAttribute("position", new BufferAttribute(qPos, 3));
        const quadMat = new MeshBasicMaterial({
          color: vis.active ? accentHex : "#7c8696",
          transparent: true,
          opacity: vis.active ? 0.14 : 0.05,
          side: DoubleSide,
          depthWrite: false,
        });
        refPlaneGroup.add(new Mesh(quadGeo, quadMat));

        const lineFloats = new Float32Array(vis.borderSegments.length + vis.normalSegment.length);
        lineFloats.set(vis.borderSegments, 0);
        lineFloats.set(vis.normalSegment, vis.borderSegments.length);
        const lineGeo = new BufferGeometry();
        lineGeo.setAttribute("position", new BufferAttribute(lineFloats, 3));
        const lineMat = new LineBasicMaterial({
          color: vis.active ? accentHex : "#7c8696",
          transparent: true,
          opacity: vis.active ? 0.85 : 0.45,
          depthWrite: false,
        });
        refPlaneGroup.add(new LineSegments(lineGeo, lineMat));
      }
    };

    /**
     * Repaint the chrome canvas — assigned once `drawOverlay` exists below. A
     * forward reference rather than a call, because `draw` runs during setup
     * before `drawOverlay` is defined.
     */
    let redrawChrome = () => {};
    const draw = () => {
      const { w, h } = size();
      syncGrid(h);
      syncRefPlanes();
      // The ViewCube shows the same orientation the camera has, so it reads what
      // the camera IS rather than what it was last asked for — an orbit drag
      // moves both without either telling the other.
      setCubeAngles({ azimuth: orbit.azimuth, elevation: orbit.elevation, roll: orbit.roll });
      publishGizmo();
      // Published so a COMMAND can read it: §16.14's FLATSHOT projects "the
      // current 3D view", and the camera lives in this closure where nothing
      // outside the pane could otherwise reach it.
      setCurrentView({
        azimuth: orbit.azimuth,
        elevation: orbit.elevation,
        roll: orbit.roll,
        halfHeight: orbit.halfHeight,
        // Plain numbers: the engine must not be handed a three.js Vector3, and
        // spreading one would carry whatever else it owns into a saved file.
        target: { x: orbit.target.x, y: orbit.target.y, z: orbit.target.z },
        // ⚠ And WHICH DRAWING: this pane stays mounted, and may stay the active
        // pane, while its tab is in the background — a command in the tab in
        // front asks by its own drawing (`currentView.ts`, `paneDrawing`).
      }, paneId, drawing.id);
      // ⚠ Its width over its height beside it: a camera is a half-HEIGHT, and a
      // model plot of this pane needs to know how wide it is (`paneRegion`).
      setPaneAspect(paneId, h > 0 ? w / h : null);
      place(camera, orbit, w / h);
      // The headlight follows the camera, offset up and to the right in the
      // camera's OWN basis so the offset survives orbiting. A directional light
      // points from its position toward its target, so this lights the model
      // from over the viewer's shoulder at every angle.
      const right = new Vector3();
      const up = new Vector3();
      camera.matrixWorld.extractBasis(right, up, new Vector3());
      const reach = camera.position.distanceTo(orbit.target);
      const rig = getLightingState();
      if (rig.preset === "draft") {
        lighting.headlight.position
          .copy(camera.position)
          .addScaledVector(right, reach * LIGHT_OFFSET.right)
          .addScaledVector(up, reach * LIGHT_OFFSET.up);
        lighting.headlight.target.position.copy(orbit.target);
        lighting.headlight.target.updateMatrixWorld();
      } else {
        const keyAz = rig.preset === "night" ? rig.moonAzimuth : rig.sunAzimuth;
        const keyEl = rig.preset === "night" ? rig.moonElevation : rig.sunElevation;
        const [dx, dy, dz] = sunDirectionFromAngles(keyAz, keyEl);
        const sunDist = Math.max(reach * 2, 100);
        lighting.headlight.position.set(
          orbit.target.x + dx * sunDist,
          orbit.target.y + dy * sunDist,
          orbit.target.z + dz * sunDist,
        );
        lighting.headlight.target.position.copy(orbit.target);
        lighting.headlight.target.updateMatrixWorld();
        lighting.fillLight.position.set(
          orbit.target.x - dx * sunDist * 0.7,
          orbit.target.y - dy * sunDist * 0.7,
          orbit.target.z + sunDist * 0.35,
        );
        lighting.fillLight.target.position.copy(orbit.target);
        lighting.fillLight.target.updateMatrixWorld();
      }
      refreshSilhouettes();
      if (fpState?.active) {
        const aspect = h > 0 ? w / h : 1;
        perspCamera.fov = rig.fov;
        perspCamera.aspect = aspect;
        perspCamera.clearViewOffset();
        const fwd = fpForwardVector(fpState.yaw, fpState.pitch);
        const lookDist = Math.max(fpState.eyeHeight * 2, 10);
        perspCamera.position.set(fpState.position.x, fpState.position.y, fpState.position.z);
        perspCamera.up.set(0, 0, 1);
        perspCamera.near = Math.max(fpState.eyeHeight * 0.03, 0.05);
        perspCamera.far = Math.max(fpState.eyeHeight * 1500, 100000);
        perspCamera.lookAt(
          fpState.position.x + fwd.x * lookDist,
          fpState.position.y + fwd.y * lookDist,
          fpState.position.z + fwd.z * lookDist,
        );
        perspCamera.updateMatrixWorld();
        perspCamera.updateProjectionMatrix();
      } else if (rig.projection === "perspective") {
        const aspect = h > 0 ? w / h : 1;
        perspCamera.fov = rig.fov;
        perspCamera.aspect = aspect;
        const dist = Math.max(orbit.halfHeight / Math.tan((rig.fov * Math.PI) / 360), 1e-3);
        const dir = camera.position.clone().sub(orbit.target);
        if (dir.lengthSq() > 0) dir.normalize();
        else dir.set(0, 0, 1);

        const horizLen = Math.hypot(dir.x, dir.y);
        if (rig.twoPointPerspective && horizLen > 0.15) {
          perspCamera.position.set(
            orbit.target.x + (dir.x / horizLen) * dist,
            orbit.target.y + (dir.y / horizLen) * dist,
            orbit.target.z,
          );
          perspCamera.up.set(0, 0, 1);
          const shiftY = -Math.tan(Math.max(-0.6, Math.min(0.6, orbit.elevation))) * h * 0.45;
          perspCamera.setViewOffset(w, h, 0, shiftY, w, h);
        } else {
          perspCamera.clearViewOffset();
          perspCamera.position.copy(orbit.target).addScaledVector(dir, dist);
          perspCamera.up.copy(camera.up);
        }
        perspCamera.near = Math.max(dist * 0.002, 1e-3);
        perspCamera.far = Math.max(dist * 50, 10000);
        perspCamera.lookAt(orbit.target);
        perspCamera.updateMatrixWorld();
        perspCamera.updateProjectionMatrix();
      } else {
        perspCamera.clearViewOffset();
      }
      const activeCam = fpState?.active ? perspCamera : activeCamera();
      // Sync global lighting state if it changed while this pane was inactive
      // (so background panes never hold a stale projection/backdrop), and guard
      // against Three.js WebGLBackground's 1x1x1 skybox cube in orthographic view.
      if (getLightingState() !== lastAppliedLighting) {
        applyLightingRig();
      }
      if (guardOrthographicBackground(scene, activeCam, resolveBgNum())) {
        applyLightingRig();
        guardOrthographicBackground(scene, activeCam, resolveBgNum());
      }
      const perfProfile = resolvePerformanceProfile(
        useSettingsStore.getState().drafting.performanceMode,
        interacting || Boolean(fpState?.active),
      );
      if (rig.aoEnabled && perfProfile.allowAo && !aoFailed) {
        ensureAoComposer();
        if (aoHandle) {
          const { w: cw, h: ch } = size();
          if (cw !== aoLastW || ch !== aoLastH) {
            aoLastW = cw;
            aoLastH = ch;
            aoHandle.composer.setSize(cw, ch);
            aoHandle.ssaoPass.setSize(cw, ch);
          }
          aoHandle.renderPass.camera = activeCam;
          aoHandle.ssaoPass.camera = activeCam;
          aoHandle.ssaoPass.kernelRadius = 8 + rig.aoIntensity * 14;
          aoHandle.composer.render();
        } else {
          renderer.render(scene, activeCam);
        }
      } else {
        renderer.render(scene, activeCam);
      }
      // The chrome follows the camera: a solid's grips (§6.11) sit on its faces.
      redrawChrome();
      const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (perfLastFrameMs > 0) {
        const dtMs = nowMs - perfLastFrameMs;
        if (dtMs > 0 && dtMs < 2000) {
          perfEmaFps = perfEmaFps * 0.85 + (1000 / dtMs) * 0.15;
        }
      }
      perfLastFrameMs = nowMs;
      const isAuto = useSettingsStore.getState().drafting.performanceMode === "auto";
      if (fpsMonitorRef.current.sample(perfEmaFps, nowMs, isAuto)) {
        setShowLowPowerHint(true);
      }
      if (
        (!isAuto || Boolean(fpState?.active)) &&
        nowMs - perfLastPublishMs >= 400
      ) {
        perfLastPublishMs = nowMs;
        setPerfBadge({
          fps: Math.max(1, Math.round(perfEmaFps)),
          drawCalls: renderer.info?.render?.calls ?? 0,
        });
      }
    };

    /** Swap a face mesh for a freshly built one. `null` data drops it. */
    const setFaceMesh = (
      current: Mesh | null,
      data: FaceMesh | null,
      mat: Material,
    ): Mesh | null => {
      if (current) {
        scene.remove(current);
        current.geometry.dispose();
      }
      if (!data || data.triangleCount === 0) return null;
      const geom = new BufferGeometry();
      geom.setAttribute("position", new BufferAttribute(data.positions, 3));
      geom.setAttribute("normal", new BufferAttribute(data.normals, 3));
      // ⚠ sRGB → linear, or every shaded face is drawn paler than its own
      // colour in the 2D pane. See `colorSpace.ts`.
      geom.setAttribute("color", new BufferAttribute(srgbToLinearInPlace(data.colors), 3));
      const m = new Mesh(geom, mat);
      const shadows = getLightingState().shadowsEnabled;
      m.castShadow = shadows;
      m.receiveShadow = shadows;
      scene.add(m);
      return m;
    };

    /** Rebuild the geometry from the drawing, for the current visual style. */
    let syncRafId = 0;
    const scheduleSync = () => {
      if (syncRafId || typeof requestAnimationFrame !== "function") {
        if (!syncRafId) sync();
        return;
      }
      syncRafId = requestAnimationFrame(() => {
        syncRafId = 0;
        if (!disposed) sync();
      });
    };
    const sync = () => {
      // §16.13's sub-selection cannot outlive its body's selection — see
      // `keepSubobjectOn`. Checked here because this runs on every change to
      // the drawing, including the one Escape makes.
      keepSubobjectOn(drawing.selected);
      // THIS pane's style (§16.7, §16.18), not the app's — the four-up exists so
      // that the elevations can be Wireframe while the isometric is Shaded.
      const style = initPaneStyle(paneId, useSettingsStore.getState().drafting.visualStyle);
      occlude.color.setHex(resolveBgNum());
      const traits = VISUAL_STYLE_TRAITS[style];
      const defaults = { color: "#d8dce3", lineweight: 0.25 };
      // Selected geometry draws in the selection colour, which is the whole of
      // what a highlight is here: `buildWireframe` already resolves a colour per
      // entity, so showing a selection costs one branch rather than a second
      // pass over the scene. Read fresh each rebuild, since a theme change and a
      // selection change both come through the same repaint.
      // ⚠ ONE colour for every selection, a command's pending pick included —
      // the 2D pane's rule (`selectionHighlight.ts`). It was grey mid-command,
      // and reported 2026-10-30 as "just slightly gray".
      const selectionColor = cssVar("--selection", "#a78bfa");
      const selected = drawing.selected;
      const propHl = proposalHighlightFor(drawing);
      const colorOf = (e: Parameters<typeof hasFaces>[0]) =>
        selected.has(e.id)
          ? selectionColor
          : propHl?.created.has(e.id)
            ? "#22c55e"
            : propHl?.modified.has(e.id)
              ? "#f59e0b"
              : resolveAppearance(e, drawing.layer(e.layerId), defaults).color;
      /**
       * §16.7's lineweight, in MILLIMETRES and through the same resolver as the
       * colour beside it — so ByLayer means here what it means in the 2D pane.
       * The conversion to pixels needs LWT, a fact about the VIEW, and happens in
       * `groupByWidth`.
       */
      /**
       * ⛔ A block reference's parts in their own colours, as the 2D pane and
       * the plot draw them (§7.4) — see `blockPartColours`. A SELECTED
       * reference answers null, so it takes the parent path and the selection
       * colour whole.
       */
      const colouredParts = (e: Parameters<typeof hasFaces>[0]) =>
        selected.has(e.id)
          ? null
          : blockPartColours(e, (id) => drawing.block(id), (id) => drawing.layer(id), defaults);
      const widthOf = (e: Parameters<typeof hasFaces>[0]) =>
        resolveAppearance(e, drawing.layer(e.layerId), defaults).lineweight;
      const baseTolerance = toleranceOf();

      // Filtered, because `all()` bypasses the visibility hook that the 2D
      // renderer gets for free through `queryVisible`: a frozen layer's geometry
      // and a CONSUMED profile (§16.11) must be as absent here as they are there.
      const shown = [...drawing.modelSpace().all()].filter((e) => drawing.visible(e));
      const isLowPower =
        resolvePerformanceProfile(useSettingsStore.getState().drafting.performanceMode).tier ===
        "lowPower";
      const tolerance = adaptiveTessellationTolerance(shown.length, baseTolerance, isLowPower);
      const useInstancing = shown.length >= 40;
      const unselectedShown = shown.filter((e) => !selected.has(e.id));
      const batch = useInstancing
        ? partitionInstancedSolids(unselectedShown, 2)
        : null;
      const blockRefBatch = partitionInstancedBlockRefs(
        unselectedShown,
        (id) => drawing.block(id),
        4,
      );
      const instancedIdSet =
        (batch && batch.instanced.length > 0) || blockRefBatch.instanced.length > 0
          ? new Set<string>([
              ...(batch ? batch.instanced.flatMap((g) => g.instances.map((i) => i.id)) : []),
              ...blockRefBatch.instanced.flatMap((g) => g.instances.map((i) => i.id)),
            ])
          : null;
      const faceSourceAll = instancedIdSet
        ? shown.filter((e) => !instancedIdSet.has(e.id))
        : shown;
      const rig = getLightingState();
      const wire = buildWireframe(shown, {
        tolerance,
        colorOf,
        widthOf,
        /**
         * ⚠⚠ **Without this a block reference and an array drew NOTHING here.**
         * The 2D renderer expands composites before it strokes them; this pane
         * passed raw entities, and `flatten` answers `[]` for both. See
         * `Drawing.parts3d`.
         */
        parts: (e) => drawing.parts3d(e),
        colouredParts,
        // Geometry with no faces draws in EVERY style — a shaded view of a
        // drawing still contains its lines and arcs. Only the edges of things
        // that shade are suppressed (§16.7). In Clean 3D Presentation mode,
        // 2D-only linework is suppressed for clean architectural renders.
        include: traits.edges
          ? undefined
          : rig.clean3dPresentation
            ? () => false
            : (e) => !hasFaces(e),
      });
      const usePbr = rig.pbrEnabled;
      const shadePerMat = traits.faces === "shade" && usePbr;

      const unassigned: Entity[] = [];
      const byMat = new Map<string, { sceneMat: SceneMaterial; entities: Entity[] }>();
      if (shadePerMat) {
        for (const e of faceSourceAll) {
          const mat = !selected.has(e.id) ? resolveEntityMaterial(e, drawing) : null;
          if (!mat) {
            unassigned.push(e);
          } else {
            let bucket = byMat.get(mat.id);
            if (!bucket) {
              bucket = { sceneMat: mat, entities: [] };
              byMat.set(mat.id, bucket);
            }
            bucket.entities.push(e);
          }
        }
      }

      const faces =
        traits.faces === "none"
          ? null
          : byMat.size === 0
            ? buildFaces(faceSourceAll, {
                tolerance,
                colorOf,
                // ⚠ The same expansion the wireframe uses, or a block draws its
                // edges here and shades nothing — see `buildFaces`.
                parts: (e) => drawing.parts3d(e),
                colouredParts,
              })
            : buildFaces(unassigned, {
                tolerance,
                colorOf,
                parts: (e) => drawing.parts3d(e),
                colouredParts,
              });

      clearEdges();
      edges = lineMeshes(wire);
      for (const m of edges) scene.add(m);
      // The silhouette's inputs, for `refreshSilhouettes` on every view change.
      // Wireframe only, and solids only: nothing else has smooth faces to outline.
      silhouetteSource =
        traits.faces === "none"
          ? {
              solids: shown.filter((e) => e.type === "solid"),
              opts: { tolerance, colorOf, widthOf, parts: (e) => drawing.parts3d(e), colouredParts },
            }
          : null;
      silhouetteKey = null;

      // Bodies cull their back faces and surfaces do not — §16.8's distinction,
      // made visible. In Hidden and X-Ray both take the one material, because
      // occluding and see-through are properties of the STYLE rather than of
      // whether the thing has volume.
      const body =
        traits.faces === "occlude"
          ? occlude
          : traits.translucent
            ? xray
            : usePbr
              ? solidPbr
              : solidShade;
      const skin =
        traits.faces === "occlude"
          ? occlude
          : traits.translucent
            ? xray
            : usePbr
              ? surfacePbr
              : surfaceShade;
      solidMesh = setFaceMesh(solidMesh, faces?.solids ?? null, body);
      surfaceMesh = setFaceMesh(surfaceMesh, faces?.surfaces ?? null, skin);

      clearCustomPbrMeshes();
      if (batch && batch.instanced.length > 0 && traits.faces !== "none") {
        const tmpMat4 = new Matrix4();
        for (const grp of batch.instanced) {
          const proto = {
            ...grp.prototype,
            at: { x: 0, y: 0 },
            rotation: 0,
            elevation: 0,
            tilt: undefined,
          };
          const pf = buildFaces([proto], {
            tolerance,
            colorOf,
            parts: (e) => drawing.parts3d(e),
            colouredParts,
          });
          if (pf.solids.triangleCount === 0) continue;
          const geom = new BufferGeometry();
          geom.setAttribute("position", new BufferAttribute(pf.solids.positions, 3));
          geom.setAttribute("normal", new BufferAttribute(pf.solids.normals, 3));
          geom.setAttribute("color", new BufferAttribute(srgbToLinearInPlace(pf.solids.colors), 3));
          const im = new InstancedMesh(geom, body, grp.instances.length);
          for (let i = 0; i < grp.instances.length; i++) {
            tmpMat4.fromArray(grp.matrices, i * 16);
            im.setMatrixAt(i, tmpMat4);
          }
          im.instanceMatrix.needsUpdate = true;
          im.castShadow = rig.shadowsEnabled;
          im.receiveShadow = rig.shadowsEnabled;
          scene.add(im);
          instancedMeshes.push(im);
        }
      }
      if (blockRefBatch.instanced.length > 0 && traits.faces !== "none") {
        const tmpMat4 = new Matrix4();
        for (const grp of blockRefBatch.instanced) {
          const pf = buildFaces(grp.prototypeEntities, {
            tolerance,
            colorOf,
            parts: (e) => drawing.parts3d(e),
            colouredParts,
          });
          if (pf.solids.triangleCount === 0) continue;
          const geom = new BufferGeometry();
          geom.setAttribute("position", new BufferAttribute(pf.solids.positions, 3));
          geom.setAttribute("normal", new BufferAttribute(pf.solids.normals, 3));
          geom.setAttribute("color", new BufferAttribute(srgbToLinearInPlace(pf.solids.colors), 3));
          const im = new InstancedMesh(geom, body, grp.instances.length);
          for (let i = 0; i < grp.instances.length; i++) {
            tmpMat4.fromArray(grp.matrices, i * 16);
            im.setMatrixAt(i, tmpMat4);
          }
          im.instanceMatrix.needsUpdate = true;
          im.castShadow = rig.shadowsEnabled;
          im.receiveShadow = rig.shadowsEnabled;
          scene.add(im);
          instancedMeshes.push(im);
        }
      }
      let extent = unionBounds3(
        wire.bounds,
        unionBounds3(faces?.solids.bounds ?? null, faces?.surfaces.bounds ?? null),
      );
      lastSceneBounds = extent;
      if (getLightingState().sectionBox.enabled) {
        lighting.apply(getLightingState());
      }
      syncSectionPoche();

      if (shadePerMat && byMat.size > 0) {
        const defaults = { roughness: rig.defaultRoughness, metalness: rig.defaultMetalness };
        const isBim = documentKindOf(drawing) === "ambd";
        const baseUnit = unitsOf(drawing).baseUnit;
        const sceneDiag = extent
          ? Math.hypot(
              extent.maxX - extent.minX,
              extent.maxY - extent.minY,
              extent.maxZ - extent.minZ,
            )
          : 0;
        const uvScale = uvScaleForBaseUnit(baseUnit, { isBim, extentDiagonal: sceneDiag });
        const addMatMesh = (
          data: FaceMesh,
          pbrMat: MeshStandardMaterial,
        ) => {
          if (data.triangleCount === 0) return;
          const geom = new BufferGeometry();
          geom.setAttribute("position", new BufferAttribute(data.positions, 3));
          geom.setAttribute("normal", new BufferAttribute(data.normals, 3));
          const uvAttr = new BufferAttribute(generateBoxUVs(data.positions, data.normals, uvScale), 2);
          geom.setAttribute("uv", uvAttr);
          geom.setAttribute("uv2", uvAttr);
          const m = new Mesh(geom, pbrMat);
          m.castShadow = rig.shadowsEnabled;
          m.receiveShadow = rig.shadowsEnabled;
          scene.add(m);
          customPbrMeshes.push({ mesh: m, mat: pbrMat });
        };

        for (const { sceneMat, entities } of byMat.values()) {
          const matFaces = buildFaces(entities, {
            tolerance,
            colorOf,
            parts: (e) => drawing.parts3d(e),
            colouredParts,
          });
          extent = unionBounds3(
            extent,
            unionBounds3(matFaces.solids.bounds ?? null, matFaces.surfaces.bounds ?? null),
          );
          const props = extractPbrProps(sceneMat, defaults);
          const matKey = sceneMat.name || sceneMat.id;
          const map = resolveThreeTexture(props.diffuseTex, true, "diffuse", matKey);
          const roughnessMap = resolveThreeTexture(props.roughnessTex, false, "roughness", matKey);
          const metalnessMap = resolveThreeTexture(props.metalnessTex, false, "scalar", matKey);
          const bumpMap = resolveThreeTexture(props.bumpTex, false, "bump", matKey);
          const alphaMap = resolveThreeTexture(props.opacityTex, false, "scalar", matKey);
          const emissiveMap = resolveThreeTexture(props.emissiveTex, true, "diffuse", matKey);
          const aoMap = resolveThreeTexture(props.aoTex, false, "scalar", matKey);

          const diffBlend = props.diffuseTex?.blend ?? 1;
          const baseColor = map
            ? new Color(
                diffBlend + props.color.r * (1 - diffBlend),
                diffBlend + props.color.g * (1 - diffBlend),
                diffBlend + props.color.b * (1 - diffBlend),
              )
            : new Color(props.color.r, props.color.g, props.color.b);
          const emissiveIsZero =
            props.emissive.r === 0 && props.emissive.g === 0 && props.emissive.b === 0;
          const emissiveColor =
            emissiveMap && emissiveIsZero
              ? new Color(1, 1, 1)
              : new Color(props.emissive.r, props.emissive.g, props.emissive.b);

          const makeStdMat = (side: typeof FrontSide | typeof DoubleSide) => {
            const common = {
              color: baseColor,
              emissive: emissiveColor,
              roughness: props.roughness,
              metalness: props.metalness,
              opacity: props.opacity,
              transparent: props.transparent,
              depthWrite: !props.transparent,
              ...(map ? { map } : {}),
              ...(roughnessMap ? { roughnessMap } : {}),
              ...(metalnessMap ? { metalnessMap } : {}),
              ...(bumpMap ? { bumpMap, bumpScale: 0.08 * (props.bumpTex?.blend ?? 1) } : {}),
              ...(alphaMap ? { alphaMap } : {}),
              ...(emissiveMap ? { emissiveMap } : {}),
              ...(aoMap ? { aoMap, aoMapIntensity: props.aoTex?.blend ?? 1 } : {}),
              envMapIntensity: rig.iblEnabled ? rig.iblIntensity : 0,
              clippingPlanes: lighting.getActiveClipPlanes(),
              side,
            };
            return props.clearcoat > 0.001
              ? new MeshPhysicalMaterial({
                  ...common,
                  clearcoat: props.clearcoat,
                  clearcoatRoughness: props.clearcoatRoughness,
                })
              : new MeshStandardMaterial(common);
          };

          if (isLowPower && matFaces.solids.triangleCount > 0 && matFaces.surfaces.triangleCount > 0) {
            const merged = mergeFaceMeshes([matFaces.solids, matFaces.surfaces]);
            if (merged) {
              addMatMesh({ ...merged, bounds: unionBounds3(matFaces.solids.bounds, matFaces.surfaces.bounds) }, makeStdMat(DoubleSide));
            }
          } else {
            if (matFaces.solids.triangleCount > 0) {
              addMatMesh(matFaces.solids, makeStdMat(FrontSide));
            }
            if (matFaces.surfaces.triangleCount > 0) {
              addMatMesh(matFaces.surfaces, makeStdMat(DoubleSide));
            }
          }
        }
      }
      if (!framed && extent) {
        const { w, h } = size();
        frame(orbit, extent, w / h);
        framed = true;
      }
      lighting.markShadowsDirty();
      draw();
    };
    const offSceneProvider = registerRender3DSceneProvider(paneId, () =>
      disposed
        ? null
        : {
            scene,
            camera: fpState?.active ? perspCamera : activeCamera(),
            rig: getLightingState(),
            excludeObjects: new Set([refPlaneGroup, sectionPocheGroup]),
          },
    );
    const offCapture = registerRender3DCapture(paneId, (capW, capH, options) =>
      capture3DViewportPng(
        {
          renderer,
          scene,
          activeCamera,
          getSize: size,
          placeCameras: (capAspect) => {
            place(camera, orbit, capAspect);
            if (getLightingState().projection === "perspective") {
              perspCamera.aspect = capAspect;
              perspCamera.updateProjectionMatrix();
            }
          },
          applyLighting: applyLightingRig,
          applyBookmark: (bm) => {
            const prevOrbit = {
              azimuth: orbit.azimuth,
              elevation: orbit.elevation,
              roll: orbit.roll,
              halfHeight: orbit.halfHeight,
              tx: orbit.target.x,
              ty: orbit.target.y,
              tz: orbit.target.z,
            };
            const prevLig = getLightingState();
            const prevProj = prevLig.projection;
            const prevFov = prevLig.fov;
            orbit.azimuth = bm.orbit.azimuth;
            orbit.elevation = bm.orbit.elevation;
            orbit.roll = bm.orbit.roll;
            orbit.halfHeight = bm.orbit.halfHeight;
            orbit.target.set(bm.orbit.target.x, bm.orbit.target.y, bm.orbit.target.z);
            updateLightingState({ projection: bm.projection, fov: bm.fov });
            applyLightingRig();
            return () => {
              orbit.azimuth = prevOrbit.azimuth;
              orbit.elevation = prevOrbit.elevation;
              orbit.roll = prevOrbit.roll;
              orbit.halfHeight = prevOrbit.halfHeight;
              orbit.target.set(prevOrbit.tx, prevOrbit.ty, prevOrbit.tz);
              updateLightingState({ projection: prevProj, fov: prevFov });
              applyLightingRig();
            };
          },
          applyAzimuthDelta: (deg) => {
            const prevAzimuth = orbit.azimuth;
            orbit.azimuth = prevAzimuth + (deg * Math.PI) / 180;
            return () => {
              orbit.azimuth = prevAzimuth;
            };
          },
          applyCameraPose: (pose) => {
            const prevOrbit = {
              azimuth: orbit.azimuth,
              elevation: orbit.elevation,
              roll: orbit.roll,
              halfHeight: orbit.halfHeight,
              tx: orbit.target.x,
              ty: orbit.target.y,
              tz: orbit.target.z,
            };
            const prevLig = getLightingState();
            const prevProj = prevLig.projection;
            const prevFov = prevLig.fov;
            orbit.azimuth = pose.orbit.azimuth;
            orbit.elevation = pose.orbit.elevation;
            orbit.roll = pose.orbit.roll;
            orbit.halfHeight = pose.orbit.halfHeight;
            orbit.target.set(pose.orbit.target.x, pose.orbit.target.y, pose.orbit.target.z);
            if (pose.projection !== undefined || pose.fov !== undefined) {
              updateLightingState({
                ...(pose.projection !== undefined ? { projection: pose.projection } : {}),
                ...(pose.fov !== undefined ? { fov: pose.fov } : {}),
              });
              applyLightingRig();
            }
            return () => {
              orbit.azimuth = prevOrbit.azimuth;
              orbit.elevation = prevOrbit.elevation;
              orbit.roll = prevOrbit.roll;
              orbit.halfHeight = prevOrbit.halfHeight;
              orbit.target.set(prevOrbit.tx, prevOrbit.ty, prevOrbit.tz);
              updateLightingState({ projection: prevProj, fov: prevFov });
              applyLightingRig();
            };
          },
          applySolarOverride: (solar) => {
            const prevLig = getLightingState();
            const prevAz = prevLig.sunAzimuth;
            const prevEl = prevLig.sunElevation;
            const prevSolarEnabled = prevLig.solar.enabled;
            updateLightingState({
              solar: { enabled: false },
              sunAzimuth: solar.azimuthDeg,
              sunElevation: solar.elevationDeg,
            });
            applyLightingRig();
            return () => {
              updateLightingState({
                solar: { enabled: prevSolarEnabled },
                sunAzimuth: prevAz,
                sunElevation: prevEl,
              });
              applyLightingRig();
            };
          },
          redraw: draw,
          isDisposed: () => disposed,
        },
        capW,
        capH,
        options,
      ),
    );

    const offStyle = bus.on("theme:changed", () => {
      lighting.apply(getLightingState());
      sync();
      draw();
    });
    // §16.7's style is per PANE now, so a rebuild is triggered by the event that
    // names one — and only when it names THIS one. `theme:changed` still rebuilds
    // everything, because a colour change genuinely is everybody's business.
    const offPaneStyle = bus.on("view3d:style", (e) => {
      if (e.paneId === paneId) sync();
    });
    /**
     * §16.6's rubber band follows the SESSION, not this pane's pointer.
     *
     * A command's preview changes for reasons that never touch this pane — a typed
     * coordinate, a keyword, a cursor moved in the 2D one — and the chrome layer has
     * to follow all of them. Subscribing to the same repaint signal the 2D pane
     * subscribes to is what makes the two show the same preview at the same moment.
     */
    const offGhost = bus.on("session:repaint", () => {
      drawOverlay();
      // The GRIP GIZMO changes with no geometry change — a handle armed, the
      // frame toggled, the mode cycled — so its handles follow the repaint.
      if (session.isBusy && gripGizmo()) publishGizmo();
    });
    // The gizmo appears and disappears with the COMMAND (`gizmoAnchor`), and a
    // command starting changes no geometry — so nothing else would redraw it.
    // ⚠ And the SCENE, once per command start/end — which no geometry change
    // announces. It was what greyed a pending pick (§6.1's ruling of
    // 2026-09-29, withdrawn 2026-10-30); the colour no longer depends on it, and
    // the rebuild is kept as the cheap way a busy change reaches the scene.
    let wasBusy = session.isBusy;
    const offBusy = bus.on("session:state", ({ busy }) => {
      publishGizmo();
      if (busy !== wasBusy) {
        wasBusy = busy;
        if (drawing.selected.size) sync();
      }
    });
    const offPropHl = onProposalHighlightChange(() => sync());

    const resize = () => {
      const { w, h } = size();
      // Where this pane sits on screen — "All four" tiles by it (`setPaneRect`).
      setPaneRect(paneId, host.getBoundingClientRect());
      // `updateStyle` must stay TRUE. With it off, three sizes the backing store
      // to w × devicePixelRatio but leaves the canvas's CSS size unset, so the
      // element lays out at its intrinsic pixel size — 2600×1746 inside an
      // 873px-tall pane — and the view is silently clipped to its top-left
      // quadrant. The model then renders correctly and appears off in a corner,
      // which reads as a camera bug and is not one.
      renderer.setSize(w, h);
      draw();
      // The chrome layer is sized from the same numbers; without this it keeps its
      // old backing store and the marker lands a proportional distance away from
      // the geometry it is marking.
      drawOverlay();
    };

    // --- navigation (spec.md §16.5) ----------------------------------------
    let pan: { x: number; y: number } | null = null;
    let turn: { x: number; y: number; free: boolean } | null = null;
    let rightOrbitPending: {
      x: number;
      y: number;
      startX: number;
      startY: number;
      shift: boolean;
      free: boolean;
    } | null = null;
    let gesturePrevScale = 1;
    let lastGestureChangeMs = 0;
    const trackpadDetector = new TrackpadStickyDetector();
    /** An in-progress §16.13 gizmo drag. */
    let drag: {
      handle: GizmoHandle;
      origin: Point3;
      frame: GizmoFrame;
      from: { x: number; y: number };
      before: Entity[];
      /**
       * The subobject being dragged, when there is one. Captured at pointer-down
       * and NOT re-read during the drag: every preview is computed from the
       * body as it stood when the drag began, so a long drag cannot accumulate
       * rounding — the same reason `before` holds the originals.
       */
      sub: SelectedSubobject | null;
    } | null = null;

    /**
     * What the selection looks like part-way through a drag, or null when there
     * is no drag. 2D geometry dragged out of its plane goes onto the plane the
     * turn names, as ALIGN puts it (fix/066-small-five); nothing is refused.
     */
    const previewDrag = (at: { x: number; y: number }): Entity[] | null => {
      if (!drag) return null;
      const m = dragPlacement(
        modeRef.current,
        drag.handle,
        drag.origin,
        projector(),
        drag.from,
        at,
        drag.frame,
      );
      if (drag.sub) {
        // A subobject drag moves POINTS, not bodies — the placement is applied
        // to the selected face's own corners and the rest of the mesh stays
        // where it is, which is what makes the sides of a box follow its top.
        return [
          meshEdit(drag.sub.solid, drag.sub.topo, new Set(drag.sub.points), (p) => placePoint(p, m)),
        ];
      }
      return placeEntities(drag.before, m);
    };

    // --- selection (spec.md §16.6) -----------------------------------------
    /** A left-drag in progress, in pane pixels. Null when not marquee-ing. */
    let marquee: { start: Point; current: Point } | null = null;
    /** Where the last pick landed and what it has already cycled through. */
    let cycle: { at: Point; seen: Set<string> } | null = null;

    /**
     * World → pane pixels, from the camera as it stands.
     *
     * This is the whole of what the engine's picker needs, and the whole of what
     * the pane knows that it does not: three.js projects into clip space, and
     * turning that into pixels and a depth is the one conversion that has to
     * live where the camera does.
     */
    /**
     * §16.13's gizmo sits at the SELECTION's centre, and its handles are a fixed
     * fraction of the view rather than of the model.
     *
     * A gizmo scaled to the body would be unusable on something small and would
     * fill the pane on something large; one scaled to the VIEW is the same size
     * under the hand at every zoom, which is what a manipulator has to be.
     */
    /**
     * **Where the gizmo sits and which way it points**, which §16.13 asks to be
     * two answers rather than one: "it can be repositioned and re-oriented to
     * align with a face or an edge".
     *
     * With a subobject selected it takes that subobject's anchor — a face's
     * centroid with its normal as the third axis, an edge's midpoint with its
     * direction as the first — and with nothing sub-selected it is exactly what
     * it always was, the selection's centre in world axes.
     */
    const gizmoAnchor = (): { origin: Point3; frame: GizmoFrame } | null => {
      // §16.13's GRIP GIZMO: while a solid's grip is hot the gizmo sits AT THE
      // GRIP, in the grip's frame (face, or world/UCS after Tab) — the one case a
      // gizmo is shown mid-command, because the grip IS the command.
      const hot = session.isBusy ? gripGizmo() : null;
      if (hot) return { origin: hot.origin, frame: frameOf(hot) };
      const ids = drawing.selected;
      if (!ids.size) return null;
      /**
       * ⚠⚠ **No gizmo while a command is running.** §16.13 makes the gizmo the
       * 3D pane's GRIPS, and §6.11 shows grips on "selecting an entity with no
       * active command". Without this, a profile picked at EXTRUDE's selection
       * prompt grew a Move gizmo, a click on the profile at the height prompt
       * grabbed a handle, and Space cycled it to ROTATE instead of ending the
       * step — found by driving EXTRUDE in this pane (2026-09-28).
       */
      if (session.isBusy) return null;
      return gizmoAnchorOf(
        drawing,
        [...drawing.modelSpace().all()].filter((e) => ids.has(e.id)),
        toleranceOf(),
      );
    };

    const gizmoSize = () => orbit.halfHeight * 0.28;

    const publishGizmo = () => {
      const anchor = gizmoAnchor();
      publishSubobject();
      if (!anchor) {
        setGizmo(null);
        return;
      }
      const { origin: o, frame } = anchor;
      const project = projector();
      /**
       * ⚠⚠ **The positions come from `gizmoHandlePoints`, which `hitHandle` also
       * uses.** This block used to derive them itself, so the claim below —
       * that what a drafter sees and what a click finds cannot disagree — rested
       * on TWO copies of one formula happening to agree. The projector was
       * always shared; the geometry was not.
       *
       * The array ORDER is the colour convention: the pane paints index `i` as
       * `axis-${i}`, so `tips[a]` is axis `a`'s bar and `corners[n]` is the
       * handle whose NORMAL is `n` — which is why the red square sits between
       * the green and blue bars rather than on the red one.
       */
      const points = gizmoHandlePoints(o, gizmoSize(), frame);
      const hot = session.isBusy ? gripGizmo() : null;
      setGizmo({
        o: project(o),
        tips: points.tips.map(project),
        corners: points.corners.map(project),
        ...(hot
          ? {
              grip: {
                kind: hot.kind,
                // A ROTATE draws a ring about each axis — the ring grabbed is the
                // axis turned about (ruling 3). Sampled in the WORLD and projected,
                // so a ring seen obliquely is the ellipse it is.
                rings:
                  hot.kind === "rotate"
                    ? gizmoRings(hot, gizmoSize() * RING_SCALE).map((ring) => ring.map(project))
                    : [],
                armed: hot.handle,
              },
            }
          : {}),
      });
    };

    /** Outline whatever is sub-selected, in pane pixels. */
    const publishSubobject = () => {
      const sub = resolveSelectedSubobject(drawing);
      if (!sub) {
        setSubHighlight(null);
        return;
      }
      const project = projector();
      const flat = (p: Point3) => {
        const s = project(p);
        return { x: s.x, y: s.y };
      };
      const h = subobjectHighlight(sub.topo, sub.ref.kind, sub.ref.index);
      setSubHighlight({
        kind: sub.ref.kind,
        segments: h.segments.map(([a, b]) => [flat(a), flat(b)]),
        points: h.points.map(flat),
      });
    };

    const projector = (): Projector => {
      const { w, h } = size();
      return paneProjector(activeCamera(), w, h);
    };

    /**
     * The pick RAY through a pane position — §16.6's "a pick is a ray, not a
     * point", and the inverse of the projector above (`paneRay.ts` tests that
     * they are inverses).
     */
    const rayAt = (at: Point) => {
      const { w, h } = size();
      return paneRay(activeCamera(), w, h, at);
    };

    const paneXY = (e: PointerEvent): Point => {
      const r = host.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    /** Everything the pane draws, which is exactly what it can select. */
    const selectable = () => [...drawing.modelSpace().all()].filter((x) => drawing.visible(x));

    /**
     * §2.5's TRACKING acquisitions, in this pane (`track3.ts`).
     *
     * ⚠ Per-pick memory, cleared with the override when a point is committed —
     * the same rule the 2D pane follows, and for the reason it records: an
     * acquisition that outlived its command would offer a track through some
     * later base point with nothing on screen to explain where it came from.
     *
     * ⚠⚠ Held HERE rather than shared with the 2D pane's refs, because they are
     * different quantities: those are directions and endpoints in the pane's
     * PLAN, and these are in the world. A wall's edge has no plan direction worth
     * running parallel to.
     */
    let acquired3: readonly Acquisition3[] = [];
    let parallelRefs3: readonly ParallelRef3[] = [];

    /**
     * §16.3's **Dynamic UCS**: lend the hovered face's plane, or take it back.
     *
     * ⚠⚠ **Called BEFORE `resolvePick`, and the order is the feature.**
     * `resolvePick` reads `drawing.ucs.current` on its first line, so setting
     * the temporary frame first is what makes the ray, the snaps, the grid, the
     * readout and the normal stamped on new geometry all follow the face
     * together. Called after, everything would resolve against the OLD plane and
     * only the next pointer move would catch up — a lag a drafter reads as the
     * feature being broken.
     *
     * **It clears when nothing is hovered**, so moving off the solid returns the
     * drafter to their own frame at once rather than leaving the last face
     * stuck. The session clears it again when the command ends (§16.3's "lasts
     * for that one command"), which is the guarantee this cannot provide: a
     * command can finish without a final pointer move.
     */
    const applyDynamicUcs = (at: Point) => {
      /**
       * ⚠⚠ **Never at a HEIGHT prompt.** A height is measured from a base that
       * was fixed before the prompt opened (`DistanceRequest.height`), and §16.3's
       * borrowed plane would re-measure it from whatever face the cursor crosses:
       * hovering the top of another box to match its height lifted the plane to
       * that top, the snap then stated Z = 0 in the borrowed frame, and EXTRUDE
       * answered "the height cannot be zero" (driven 2026-09-28).
       */
      if (
        !useSettingsStore.getState().drafting.dynamicUcs ||
        session.pendingHeight ||
        // The same reason for a push ALONG a face normal: its origin is fixed.
        session.pendingAlong
      ) {
        drawing.setTemporaryUcs(null);
        return;
      }
      drawing.setTemporaryUcs(
        dynamicUcsAt(selectable(), projector(), at, PICKBOX_PX, toleranceOf()),
      );
    };

    /**
     * Whether THIS pane's style hides a body's back edges — Hidden and the two
     * shaded styles paint opaque faces; Wireframe paints none and X-Ray paints
     * them see-through. An edge pick refuses what is not drawn (`edgePick.ts`).
     */
    const hidesBackEdges = (): boolean => {
      const traits = VISUAL_STYLE_TRAITS[initPaneStyle(paneId, useSettingsStore.getState().drafting.visualStyle)];
      return traits.faces !== "none" && !traits.translucent;
    };

    // --- §16.6's POINT INPUT ------------------------------------------------
    /**
     * What a cursor position MEANS as a coordinate, and the snap it found.
     *
     * §16.6's rules, in the order the section states them and the order §1.2's
     * pipeline requires:
     *
     * 1. "A cursor ray meets the construction plane at exactly one point. That is
     *    the point, unless something below overrides it."
     * 2. "Object snaps override the construction plane and return true 3D points."
     *    Which is why it is tried FIRST in code and wins: §1.2 gives object snap
     *    final say, and that is not configurable in either pane.
     * 5. "Grid snap rounds within the construction plane, as the grid is drawn on
     *    it" — so the rounding happens in UCS coordinates, on the plane, and not
     *    in anything screen-shaped.
     * 3. **Ortho** locks to the UCS X, Y **or Z** axis, judged on the axes' screen
     *    projections (`ortho3d.ts`). It needs the base point the request measures
     *    from, so it is skipped at a prompt that has none — a first point has
     *    nothing to be orthogonal to.
     * 4. **Polar** tracks within the construction plane, which is §2.4's rule
     *    applied in the UCS.
     *
     * §1.2's order is kept exactly: grid first, then ortho or polar, and object
     * snap with FINAL say — which is why the snap is tried first in code and returns
     * immediately.
     *
     * Null when the view looks ALONG the construction plane, which is §16.3's
     * edge-on refusal generalised to an arbitrary camera. The session says so.
     */
    const resolvePick = (
      at: Point,
    ): { pick: PlanePick | null; snap: Snap3dCandidate | null; lock: AxisLock | null } => {
      const d = useSettingsStore.getState().drafting;
      const u = drawing.ucs.current;
      const ray = rayAt(at);
      // §16.13's GRIP GIZMO: the cursor obeys the armed constraint (ruling 1's
      // natural one until a handle is clicked). A Rotate or Scale reads the cursor
      // off its ring or its distance, which a snap has nothing to say about.
      const hotGrip = session.isBusy && session.pickIsAnswer ? gripGizmo() : null;
      if (d.osnap && (!hotGrip || hotGrip.kind === "move")) {
        const snap = findSnap3d(selectable(), projector(), at, d.aperturePx, {
          enabled: d.snaps,
          // §2.5's armed type, forced for this pick and ignoring the toggles above.
          override: currentOverride(),
          ray,
          tolerance: toleranceOf(),
          // Perpendicular and Tangent measure from the command's previous point
          // (§2.5), and this is the same one the 2D pane hands its own engine.
          base: session.pendingBasePoint
            ? placeOnPlane(
                session.pendingBasePoint,
                ucsPlane(u),
                constructionElevation(u, drawing.currentElevation),
              )
            : null,
          // §16.6's DERIVED solids: an extrusion's curves live on its consumed
          // PROFILE, which is in the drawing and deliberately not in
          // `selectable()` — §16.11 hides it. So the engine is given a way to
          // ASK for it rather than a bigger list to walk.
          lookup: (id) => drawing.get(id),
          // §6.10's ARRAY items, on `lookup`'s terms: the sources are in the
          // drawing and the engine has none, so it is given a way to ASK. Without
          // this an array is inert here while the 2D pane snaps to every one of
          // its items.
          items: (e) => (e.type === "array" ? drawing.arrayItems(e) : []),
          // §2.5's tracking snaps — see `acquired3` above.
          acquired: acquired3,
          parallelRefs: parallelRefs3,
        });
        // A true 3D point, Z included — the whole of rule 2. `worldToPlane` states
        // that height as §16.2's Z rather than flattening it onto the plane, which
        // is what the 2D pane is forced to do with the same snap.
        if (snap) {
          // A snap "applies along the constraint" (§16.13): projected onto the
          // armed axis or into the armed plane.
          const p = hotGrip ? constrainPoint(hotGrip, snap.point) : snap.point;
          return { pick: worldToPlane(u, p), snap, lock: null };
        }
      }
      /**
       * An EDGE prompt (`PointRequest.edgePick`): the nearest projected edge of
       * the command's solids within the pickbox, anywhere along it — the
       * ruling of 2026-10-03, as other CAD programs do. After the snap, so a snap still
       * means its own point; before the plane, so a cursor on an edge is never
       * answered with the floor behind it.
       *
       * ⚠ The PANE's pickbox, the one its Ctrl+click picks edges with, so the
       * two ways of naming an edge here agree about how near is near.
       */
      const edgeWanted = hotGrip ? null : session.pendingEdgePick;
      if (edgeWanted) {
        const ids = new Set(edgeWanted.solids);
        const hit = pickSolidEdge(
          selectable().filter((e): e is SolidEntity => e.type === "solid" && ids.has(e.id)),
          projector(),
          at,
          PICKBOX_PX,
          toleranceOf(),
          { occlude: hidesBackEdges() },
        );
        if (hit) return { pick: worldToPlane(u, hit.point), snap: null, lock: null };
      }
      if (hotGrip) {
        const p =
          hotGrip.kind === "rotate"
            ? ringPoint(hotGrip, ray)
            : hotGrip.kind === "scale"
              ? constrainedPoint({ ...hotGrip, handle: { kind: "free" } }, projector(), at)
              : constrainedPoint(hotGrip, projector(), at);
        return { pick: p ? worldToPlane(u, p) : null, snap: null, lock: null };
      }
      /**
       * A HEIGHT prompt tracks the cursor up the UCS Z axis through its base,
       * Ortho or not (`DistanceRequest.height`). The object snap above still wins
       * — that is how a drafter matches the top of the next wall — but an
       * unsnapped cursor landing ON the construction plane would answer a plan
       * distance, and this is the one pane where the height is visible.
       *
       * ⚠ A view looking straight down has no usable Z (the axis points at the
       * camera, `lockToUcsAxis`'s own refusal) and falls through to the plane,
       * where the pick states no Z and is measured as a distance — the 2D pane's
       * rule, which is what a top view is.
       */
      const height = session.pendingHeight;
      if (height) {
        const lock = lockToUcsAxis(u, height.baseZ, height.base, at, projector(), 2);
        if (lock) {
          return {
            pick: { point: lock.point, ...(lock.z === undefined ? {} : { z: lock.z }) },
            snap: null,
            lock,
          };
        }
      }
      /**
       * A push ALONG a world direction — a face's normal (`DistanceRequest.along`)
       * — tracks the cursor along that line the way a height tracks Z: the point
       * on the line nearest the cursor's ray. Stated with its Z, so the session
       * measures it along the direction. A view looking straight down the normal
       * cannot resolve it and falls through to the plane, like the Z case.
       */
      const along = session.pendingAlong;
      if (along) {
        const hit = nearestOnLineToRay(along.origin, along.dir, ray);
        if (hit) return { pick: worldToPlane(u, hit.point), snap: null, lock: null };
      }
      const activeRpId = activeRefPlaneId(drawing.id);
      const activeRp =
        activeRpId && drawing.system
          ? resolveReferencePlanes(drawing.system).find((p) => p.id === activeRpId) ?? null
          : null;
      if (activeRp) {
        const rpHit = snapPointOnReferencePlane(
          activeRp,
          ray,
          d.gridSnap && d.snapSpacing > 0 ? d.snapSpacing : undefined,
        );
        if (rpHit) {
          return { pick: worldToPlane(u, rpHit), snap: null, lock: null };
        }
      }
      const onPlane = rayToPlane(u, drawing.currentElevation, ray);
      if (!onPlane) return { pick: null, snap: null, lock: null };
      let point = onPlane;
      if (d.gridSnap && d.snapSpacing > 0) {
        const inUcs = toUcs(u, onPlane);
        const round = (v: number) => Math.round(v / d.snapSpacing) * d.snapSpacing;
        point = fromUcs(u, { x: round(inUcs.x), y: round(inUcs.y) });
      }
      const base = session.pendingBasePoint;
      if (base) {
        // ⚠ ORTHO is judged from the RAW cursor in pixels, not from the grid-rounded
        // point: the question rule 3 asks is which axis the drafter is visibly
        // dragging along, and that is a fact about the screen. The two constraints
        // are then in conflict by construction — an ortho lock leaves the grid — and
        // §1.2 already settles it, ortho after grid.
        if (d.ortho) {
          const lock = lockToUcsAxis(u, drawing.currentElevation, base, at, projector());
          if (lock) {
            return {
              pick: { point: lock.point, ...(lock.z === undefined ? {} : { z: lock.z }) },
              snap: null,
              lock,
            };
          }
        } else if (d.polar) {
          const r = polarInPlane(u, base, point, d.polarIncrement, d.polarThreshold);
          if (r) point = r.point;
        }
      }
      return { pick: { point }, snap: null, lock: null };
    };

    /**
     * The snap under the cursor, in pane pixels, or null.
     *
     * Kept for the OVERLAY rather than recomputed there: the marker has to sit on
     * the point the pick would commit, and computing it twice is how a marker comes
     * to be drawn somewhere the pick did not land (§2.5 forbids a marker that
     * lies).
     */
    let snapMarker: { at: { x: number; y: number }; kind: Snap3dCandidate["kind"] } | null = null;
    /** The axis Ortho is locking to, in pane pixels — §2.4's tracking vector. */
    let track: AxisLock | null = null;

    /**
     * The RUBBER BAND — a command's own preview, in this pane (spec.md §16.6).
     *
     * `GhostBuffer` holds a command's preview in the CONSTRUCTION PLANE's frame,
     * which is the same frame every point this pane resolves is in — so drawing it
     * here is place, project, stroke, and the geometry a command describes is the
     * geometry both panes show. A command knows nothing about either.
     *
     * On the chrome canvas rather than in the WebGL scene, for the reason the
     * marquee and the gizmo already give: a preview is not part of the model. It is
     * also what makes this cheap — a rebuild of a three.js buffer per pointer move
     * would be the hot path, and this is a stroke.
     *
     * ⚠ Tessellated at the SAME tolerance the pane draws bodies at, so a previewed
     * circle is exactly as round as the one that will be committed. A coarser
     * preview is the sort of thing a drafter reads as the geometry being wrong.
     */
    const drawGhost = (ctx: CanvasRenderingContext2D) => {
      if (session.ghost.isEmpty) return;
      const u = drawing.ucs.current;
      const f = ucsPlane(u);
      const elev = constructionElevation(u, drawing.currentElevation);
      const project = projector();
      const { lines, markers } = session.ghost.paths(toleranceOf());
      const at = (p: Point) => project(placeOnPlane(p, f, elev));

      ctx.save();
      ctx.strokeStyle = cssVar("--accent", "#a78bfa");
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      ctx.beginPath();
      for (const path of lines) {
        if (path.length < 2) continue;
        for (let i = 0; i < path.length; i++) {
          const q = at(path[i]);
          if (i === 0) ctx.moveTo(q.x, q.y);
          else ctx.lineTo(q.x, q.y);
        }
      }
      ctx.stroke();
      // A command's BODY previews (`GhostBuffer.body`) are already in the world
      // — a solid about to be committed — so they are projected, not placed.
      // Stroked at the pane's own tolerance, so the previewed solid is faceted
      // exactly as the committed one will be.
      ctx.beginPath();
      // Toward the viewer, so a body with no creases (a fillet's rounds) is drawn
      // by its silhouette — `GhostBuffer.bodies`.
      const look = new Vector3();
      camera.getWorldDirection(look);
      for (const path of session.ghost.bodies(toleranceOf(), { x: -look.x, y: -look.y, z: -look.z })) {
        for (let i = 0; i < path.length; i++) {
          const q = project(path[i]);
          if (i === 0) ctx.moveTo(q.x, q.y);
          else ctx.lineTo(q.x, q.y);
        }
      }
      ctx.stroke();
      // A marker is a fixed SCREEN size in both panes — a square in world units
      // would be a different size in each, and it marks a position rather than
      // measuring one.
      ctx.lineWidth = 2;
      for (const m of markers) {
        const q = at(m);
        ctx.strokeRect(q.x - 5, q.y - 5, 10, 10);
      }
      ctx.restore();
    };

    /** Repaint the chrome layer — the snap marker, over the WebGL canvas. */
    /** A press on a SOLID's grip, so a drag's release can answer the prompt it opened. */
    let solidGripFrom: Point | null = null;
    /** A press on the GRIP GIZMO's handle — its drag's release answers (§16.13). */
    let gripHandleFrom: Point | null = null;
    /** §6.11's grips on the selected solids — none mid-command (`selectedSolidGrips`). */
    const solidGripsShown = () => selectedSolidGrips(drawing, session.isBusy, false);

    const drawOverlay = () => {
      const { w, h } = size();
      const dpr = window.devicePixelRatio || 1;
      if (overlay.width !== Math.round(w * dpr) || overlay.height !== Math.round(h * dpr)) {
        overlay.width = Math.round(w * dpr);
        overlay.height = Math.round(h * dpr);
        overlay.style.width = `${w}px`;
        overlay.style.height = `${h}px`;
      }
      const ctx = overlay.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (refPlaneVisuals.length > 0) {
        const proj = projector();
        ctx.save();
        ctx.font = "11px system-ui, sans-serif";
        ctx.textBaseline = "middle";
        for (const vis of refPlaneVisuals) {
          const corner2 = proj(vis.corners[2]);
          if (!corner2) continue;
          const label = vis.active ? `* ${vis.name}` : vis.name;
          const tw = ctx.measureText(label).width;
          const px = Math.min(Math.max(8, corner2.x - tw - 12), w - tw - 16);
          const py = Math.min(Math.max(12, corner2.y + 12), h - 14);
          ctx.fillStyle = vis.active ? "rgba(139, 92, 246, 0.22)" : "rgba(24, 28, 36, 0.65)";
          ctx.strokeStyle = vis.active ? cssVar("--accent", "#8b5cf6") : "rgba(124, 134, 150, 0.55)";
          ctx.lineWidth = 1;
          ctx.fillRect(px - 4, py - 8, tw + 8, 16);
          ctx.strokeRect(px - 4, py - 8, tw + 8, 16);
          ctx.fillStyle = vis.active ? "#ffffff" : "#cbd5e1";
          ctx.fillText(label, px, py);
        }
        ctx.restore();
      }
      drawGhost(ctx);
      const livePeers3d = currentPeers();
      if (livePeers3d.length > 0) {
        const project = projector();
        ctx.save();
        ctx.font = "600 10.5px system-ui, -apple-system, sans-serif";
        ctx.textBaseline = "middle";
        for (const peer of livePeers3d) {
          let wx: number | null = null;
          let wy: number | null = null;
          let wz = 0;
          if (peer.presence.cursor) {
            wx = peer.presence.cursor.x;
            wy = peer.presence.cursor.y;
            wz = (peer.presence.cursor.z ?? 0) + 1.5;
          } else if (peer.presence.selection && peer.presence.selection.length > 0) {
            const firstEnt = drawing.get(peer.presence.selection[0]!);
            const b = firstEnt ? drawing.drawnBounds(firstEnt) : null;
            if (b) {
              wx = (b.minX + b.maxX) / 2;
              wy = (b.minY + b.maxY) / 2;
              wz = (firstEnt?.elevation ?? 0) + 1;
            }
          }
          if (wx === null || wy === null) continue;
          const sp = project({ x: wx, y: wy, z: wz });
          if (!sp) continue;
          const label = peer.presence.name;
          const tw = ctx.measureText(label).width;
          const pw = tw + 10;
          const ph = 16;
          ctx.fillStyle = peer.presence.color || "#3b82f6";
          ctx.beginPath();
          ctx.roundRect(sp.x - pw / 2, sp.y - ph / 2, pw, ph, 4);
          ctx.fill();
          ctx.fillStyle = "#ffffff";
          ctx.fillText(label, sp.x - tw / 2, sp.y);
        }
        ctx.restore();
      }
      // §6.11's grips on a selected SOLID: an arrow per face, radius and height,
      // a diamond per corner. The gizmo still moves the whole body; these edit it.
      const { gripSizePx: gripPx, gripStyle, gripLineWidthPx: gripLinePx } = useSettingsStore.getState().drafting;
      paintSolidGrips(
        ctx,
        solidGripsShown(),
        projector(),
        gripColors().grip,
        gizmoSize() * 0.35,
        gripPx,
        gripStyle,
        gripLinePx,
      );
      paintSurfaceCvGrips(
        ctx,
        selectedSurfaceCvGrips(drawing, session.isBusy),
        projector(),
        gripColors().grip,
        cssVar("--text-dim", "#9aa0ab"),
        gripPx,
        gripStyle,
        gripLinePx,
      );
      paintSubdCageGrips(
        ctx,
        selectedSubdCageGrips(drawing, session.isBusy),
        projector(),
        gripColors().grip,
        cssVar("--text-dim", "#9aa0ab"),
        cssVar("--accent", "#a78bfa"),
        gripPx,
        gripStyle,
        gripLinePx,
      );
      if (track) {
        // Drawn UNDER the marker, as the 2D pane does, so a snap glyph is never
        // obscured by the line that led to it. The direction is the axis's
        // PROJECTION — the line the drafter is visibly dragging along, which is the
        // same quantity rule 3 chose the axis by.
        drawTrackingVectorAt(
          ctx,
          track.screenBase,
          track.screenDir,
          snapColor(),
          Math.max(w, h),
        );
      }
      if (snapMarker) {
        // The SAME glyph vocabulary as the 2D pane — a square is an endpoint in
        // both panes or the feedback teaches two alphabets (§2.5).
        //
        // ⚠⚠ **And the same COLOUR, for the same reason.** `SNAPCOLOR` was added
        // to the 2D pane first and this pane kept reading the theme, which would
        // have been a drafter's chosen marker colour in one view and amber in
        // the other — §2.5's "one alphabet" argument applies to the ink as much
        // as to the shapes.
        drawSnapMarkerAt(
          ctx,
          snapMarker.at,
          snapMarker.kind,
          snapColor(),
          true,
          useSettingsStore.getState().drafting.snapMarkerSizePx,
        );
      }
      const guideRig = getLightingState();
      if (guideRig.aspectFrame !== "viewport" || guideRig.compositionGuide !== "none") {
        const { w: ovW, h: ovH } = size();
        const crop = computeAspectCropRect(ovW, ovH, guideRig.aspectFrame);
        ctx.save();
        if (guideRig.aspectFrame !== "viewport") {
          ctx.fillStyle = "rgba(8, 10, 16, 0.48)";
          if (crop.y > 0) {
            ctx.fillRect(0, 0, ovW, crop.y);
            ctx.fillRect(0, crop.y + crop.h, ovW, ovH - (crop.y + crop.h));
          }
          if (crop.x > 0) {
            ctx.fillRect(0, 0, crop.x, ovH);
            ctx.fillRect(crop.x + crop.w, 0, ovW - (crop.x + crop.w), ovH);
          }
          ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
          ctx.lineWidth = 1;
          ctx.strokeRect(crop.x + 0.5, crop.y + 0.5, Math.max(0, crop.w - 1), Math.max(0, crop.h - 1));
        }
        const segs = compositionGuideSegments(crop, guideRig.compositionGuide);
        if (segs.length > 0) {
          ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (const s of segs) {
            ctx.moveTo(s.x1, s.y1);
            ctx.lineTo(s.x2, s.y2);
          }
          ctx.stroke();
        }
        ctx.restore();
      }
      if (guideRig.showGizmos) {
        const proj = projector();
        if (guideRig.sectionBox.enabled && lastSceneBounds) {
          const edges = sectionBoxWireframeEdges(guideRig.sectionBox, lastSceneBounds);
          ctx.save();
          ctx.strokeStyle = cssVar("--accent", "#a78bfa");
          ctx.lineWidth = 1.25;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          for (const [pa, pb] of edges) {
            const sa = proj(pa);
            const sb = proj(pb);
            if (!sa || !sb) continue;
            ctx.moveTo(sa.x, sa.y);
            ctx.lineTo(sb.x, sb.y);
          }
          ctx.stroke();
          ctx.setLineDash([]);
          for (const h of sectionBoxHandles(guideRig.sectionBox, lastSceneBounds)) {
            const sh = proj(h.point);
            if (!sh) continue;
            ctx.fillStyle = h.color;
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(sh.x, sh.y - 6);
            ctx.lineTo(sh.x + 6, sh.y);
            ctx.lineTo(sh.x, sh.y + 6);
            ctx.lineTo(sh.x - 6, sh.y);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
        }
        if (guideRig.sceneLights.length > 0) {
          const lightScale = lastSceneBounds
            ? Math.max(
                0.5,
                Math.hypot(
                  lastSceneBounds.maxX - lastSceneBounds.minX,
                  lastSceneBounds.maxY - lastSceneBounds.minY,
                  lastSceneBounds.maxZ - lastSceneBounds.minZ,
                ) * 0.04,
              )
            : 1;
          ctx.save();
          ctx.font = "600 10px ui-sans-serif, system-ui, sans-serif";
          ctx.textBaseline = "middle";
          for (const light of guideRig.sceneLights) {
            const col = light.enabled ? "#f59e0b" : "#64748b";
            ctx.strokeStyle = col;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            for (const [pa, pb] of sceneLightMarkerSegments(light, lightScale)) {
              const sa = proj(pa);
              const sb = proj(pb);
              if (!sa || !sb) continue;
              ctx.moveTo(sa.x, sa.y);
              ctx.lineTo(sb.x, sb.y);
            }
            ctx.stroke();
            if (light.kind === "spot" && light.enabled) {
              ctx.save();
              ctx.strokeStyle = "rgba(245, 158, 11, 0.45)";
              ctx.setLineDash([4, 4]);
              ctx.lineWidth = 1;
              ctx.beginPath();
              for (const seg of spotLightConeSegments(light)) {
                const sa = proj(seg.a);
                const sb = proj(seg.b);
                if (!sa || !sb) continue;
                ctx.moveTo(sa.x, sa.y);
                ctx.lineTo(sb.x, sb.y);
              }
              ctx.stroke();
              ctx.restore();
              const tx = light.targetX ?? light.x;
              const ty = light.targetY ?? light.y;
              const tz = light.targetZ ?? light.z - Math.max(1000, light.distance * 0.25);
              const st = proj({ x: tx, y: ty, z: tz });
              if (st) {
                ctx.save();
                ctx.fillStyle = "#f59e0b";
                ctx.strokeStyle = "#ffffff";
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.moveTo(st.x, st.y - 6);
                ctx.lineTo(st.x + 6, st.y);
                ctx.lineTo(st.x, st.y + 6);
                ctx.lineTo(st.x - 6, st.y);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
                ctx.restore();
              }
            }
            const sl = proj({ x: light.x, y: light.y, z: light.z });
            if (!sl) continue;
            ctx.fillStyle = col;
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(sl.x, sl.y, 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            const tw = ctx.measureText(light.name).width;
            ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
            ctx.fillRect(sl.x + 8, sl.y - 8, tw + 8, 16);
            ctx.fillStyle = "#f8fafc";
            ctx.fillText(light.name, sl.x + 12, sl.y);
          }
          ctx.restore();
        }
        const bimHandles = getBimCanvasHooks()?.getBim3dHandles?.(drawing, drawing.selected) ?? [];
        if (bimHandles.length > 0) {
          ctx.save();
          ctx.fillStyle = "#06b6d4";
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1.5;
          for (const bh of bimHandles) {
            const sh = proj(bh.at);
            if (!sh) continue;
            ctx.beginPath();
            if (bh.axis === "z") {
              ctx.moveTo(sh.x, sh.y - 6);
              ctx.lineTo(sh.x + 6, sh.y);
              ctx.lineTo(sh.x, sh.y + 6);
              ctx.lineTo(sh.x - 6, sh.y);
              ctx.closePath();
            } else {
              ctx.rect(sh.x - 5, sh.y - 5, 10, 10);
            }
            ctx.fill();
            ctx.stroke();
            const dragActive = renderGizmoDragRef.current;
            if (dragActive?.kind === "bim3d" && dragActive.handleId === bh.id && dragActive.readout) {
              ctx.font = "11px monospace";
              const rw = ctx.measureText(dragActive.readout).width;
              ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
              ctx.fillRect(sh.x + 10, sh.y - 10, rw + 10, 18);
              ctx.fillStyle = "#e0f2fe";
              ctx.fillText(dragActive.readout, sh.x + 15, sh.y + 3);
              ctx.fillStyle = "#06b6d4";
            }
          }
          ctx.restore();
        }
      }
    };

    redrawChrome = drawOverlay;

    /**
     * Answer whatever coordinate request is pending from a cursor position.
     *
     * Snapping is only offered while a command is ASKING for one (§2.5): when the
     * app is idle a click selects, and a marker there would advertise a precision
     * pick that cannot happen.
     */
    const answerPoint = (at: Point) => {
      const { pick } = resolvePick(at);
      // §2.5: the override is consumed by the pick that FOLLOWS it, and here is
      // that pick. Never in `resolvePick`, which runs on every cursor move — that
      // would burn it before the drafter clicked and show the forced type for one
      // frame.
      consumeOverride();
      // §2.5's tracking memory goes at the same moment and for the same reason —
      // see `acquired3`.
      acquired3 = [];
      parallelRefs3 = [];
      // The marker and the tracking vector go with the pick that consumed them.
      snapMarker = null;
      track = null;
      drawOverlay();
      // `hit` is null: it is read only by a SELECTION step, and this branch runs
      // only when a coordinate is wanted.
      session.pointerPick3d(pick, null);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (fpState?.active) {
        host.focus();
        if (e.button === 0 && document.pointerLockElement !== renderer.domElement) {
          try {
            renderer.domElement.requestPointerLock?.();
          } catch {
            // Pointer lock may be unavailable in embedded webviews; right-drag still works.
          }
        }
        if (e.button === 2 || e.button === 0) {
          fpRightDrag = { x: e.clientX, y: e.clientY };
          try {
            host.setPointerCapture(e.pointerId);
          } catch {
            // Ignore
          }
        }
        return;
      }
      /**
       * ⚠⚠ **KEEP THE CARET IN THE COMMAND LINE while a command runs** — the 2D
       * pane's fix (`DrawingView`), which this pane never had. The host has a
       * tabIndex, so a click here took focus off the input and **Enter and Space
       * then did nothing**: EXTRUDE, pick a profile here, Enter, and the prompt
       * sat at "Select closed profiles" (driven 2026-09-28). `preventDefault` on
       * pointerdown suppresses the focus change and nothing else.
       *
       * Only while BUSY: idle, the pane keeps focus so Space can cycle the
       * gizmo (§16.13), and printable keys still reach the command line through
       * §10.1's capture either way.
       */
      if (session.isBusy) e.preventDefault();
      // Option/Alt + Left-drag orbits anywhere (even mid-command) for trackpad & laptop users.
      if (e.button === 0 && e.altKey) {
        e.preventDefault();
        if (e.shiftKey) {
          pan = { x: e.clientX, y: e.clientY };
        } else {
          const free =
            e.ctrlKey || e.metaKey || useSettingsStore.getState().drafting.orbitFree;
          turn = { x: e.clientX, y: e.clientY, free };
        }
        host.setPointerCapture(e.pointerId);
        return;
      }
      // Right-drag (>= 4 px) orbits; plain right-click (< 4 px) still opens the viewport menu.
      if (e.button === 2) {
        rightOrbitPending = {
          x: e.clientX,
          y: e.clientY,
          startX: e.clientX,
          startY: e.clientY,
          shift: e.shiftKey,
          free: e.ctrlKey || e.metaKey || useSettingsStore.getState().drafting.orbitFree,
        };
        try {
          host.setPointerCapture(e.pointerId);
        } catch {
          // Ignore synthetic pointer events
        }
        return;
      }
      if (e.button === 0) {
        const at = paneXY(e);
        // Mid-prompt, a click in this pane is a COORDINATE and nothing else — no
        // gizmo drag, no marquee — which is the precedence the 2D pane already
        // has, asked of the session rather than restated here (`pickIsAnswer`).
        //
        // This is the whole point of §16.6's point input: every §16 command can
        // now be answered from the pane where its geometry is visible. Before it,
        // EXTRUDE's height had to be picked in a top view that shows none of it.
        if (session.pickIsAnswer) {
          /**
           * §16.13's GRIP GIZMO: a click on one of its handles ARMS that
           * constraint rather than answering — an axis, a plane, the free centre —
           * and it holds until another is clicked. The prompt is asked again
           * under it (`CONSTRAINT`). Held down and dragged, the release answers
           * in the same gesture.
           */
          const hot = session.isBusy ? gripGizmo() : null;
          // A Rotate's RINGS first — the ring grabbed is the axis (ruling 3) — then
          // the handles every mode shares.
          const handle = hot
            ? ((hot.kind === "rotate"
                ? hitRing(hot, projector(), gizmoSize() * RING_SCALE, at, PICKBOX_PX)
                : null) ??
              hitHandle(at, hot.origin, gizmoSize(), projector(), PICKBOX_PX, undefined, frameOf(hot)))
            : null;
          if (hot && handle) {
            armHandle(handle);
            gripHandleFrom = at;
            session.answerKeyword(CONSTRAINT);
            return;
          }
          answerPoint(at);
          return;
        }
        // Render Studio 3D light & section-box gizmo drags before solid grips.
        const rigNow = getLightingState();
        if (rigNow.showGizmos) {
          const proj = projector();
          let hitSpot: { id: string; x: number; y: number; z: number } | null = null;
          let bestSpotDist = 12;
          for (const sl of rigNow.sceneLights) {
            if (sl.kind !== "spot" || !sl.enabled) continue;
            const tx = sl.targetX ?? sl.x;
            const ty = sl.targetY ?? sl.y;
            const tz = sl.targetZ ?? sl.z - Math.max(1000, sl.distance * 0.25);
            const sp = proj({ x: tx, y: ty, z: tz });
            if (!sp) continue;
            const d = Math.hypot(sp.x - at.x, sp.y - at.y);
            if (d <= bestSpotDist) {
              bestSpotDist = d;
              hitSpot = { id: sl.id, x: tx, y: ty, z: tz };
            }
          }
          if (hitSpot) {
            e.preventDefault();
            renderGizmoDragRef.current = {
              kind: "spotTarget",
              id: hitSpot.id,
              startX: e.clientX,
              startY: e.clientY,
              startPos: { x: hitSpot.x, y: hitSpot.y, z: hitSpot.z },
            };
            host.setPointerCapture?.(e.pointerId);
            return;
          }
          const lightHit = hitSceneLight(rigNow.sceneLights, proj, at, 14);
          if (lightHit) {
            e.preventDefault();
            renderGizmoDragRef.current = {
              kind: "light",
              id: lightHit.id,
              startX: e.clientX,
              startY: e.clientY,
              startPos: { x: lightHit.x, y: lightHit.y, z: lightHit.z },
            };
            host.setPointerCapture?.(e.pointerId);
            return;
          }
          if (rigNow.sectionBox.enabled && lastSceneBounds) {
            const boxHit = hitScreenHandle(
              sectionBoxHandles(rigNow.sectionBox, lastSceneBounds),
              proj,
              at,
              12,
            );
            if (boxHit) {
              e.preventDefault();
              renderGizmoDragRef.current = {
                kind: "section",
                axis: boxHit.axis,
                sign: boxHit.sign,
                startX: e.clientX,
                startY: e.clientY,
                startBox: rigNow.sectionBox,
              };
              host.setPointerCapture?.(e.pointerId);
              return;
            }
          }
        }
        const bimHandlesDown = getBimCanvasHooks()?.getBim3dHandles?.(drawing, drawing.selected) ?? [];
        if (bimHandlesDown.length > 0) {
          const projNow = projector();
          let bestBim: (typeof bimHandlesDown)[number] | null = null;
          let bestDist = 12;
          for (const bh of bimHandlesDown) {
            const sp = projNow(bh.at);
            if (!sp) continue;
            const d = Math.hypot(sp.x - at.x, sp.y - at.y);
            if (d <= bestDist) {
              bestDist = d;
              bestBim = bh;
            }
          }
          if (bestBim) {
            e.preventDefault();
            renderGizmoDragRef.current = {
              kind: "bim3d",
              handleId: bestBim.id,
              axis: bestBim.axis,
              startX: e.clientX,
              startY: e.clientY,
              startAt: { ...bestBim.at },
            };
            host.setPointerCapture?.(e.pointerId);
            return;
          }
        }
        // A SOLID's grip (§6.11) before the gizmo: it RUNS its edit as a command,
        // so the preview, typed values, snaps and this pane's tracking along the
        // grip's direction are the prompt's own (`solidGripCommand`).
        const hitPx = Math.max(PICKBOX_PX + 2, useSettingsStore.getState().drafting.gripSizePx + 2);
        const solidHit = gripUnder(solidGripsShown(), projector(), at, hitPx);
        if (solidHit) {
          // ⚠ The press must not take focus: the grip is now a PROMPT, and Space
          // (the mode cycle) and a typed distance belong to the command line. The
          // 2D pane's "keep the caret" rule, for the one idle click that starts
          // a command (found driving: Space went to this pane and did nothing).
          e.preventDefault();
          solidGripFrom = at;
          // Caught rather than claimed safe: `session.run` never rejects
          // (sessionRunNeverRejects.test.ts), and a catch is a check where a
          // `void-safe` comment would be one more unverified claim.
          session
            .run(solidGripCommand(solidHit.solidId, solidHit.grip.id))
            .catch((err: unknown) => reportError(err));
          return;
        }
        const cvHit = cvGripUnder(
          selectedSurfaceCvGrips(drawing, false).grips,
          projector(),
          at,
          hitPx,
        );
        if (cvHit) {
          e.preventDefault();
          solidGripFrom = at;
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
        const subdHit = subdGripUnder(
          selectedSubdCageGrips(drawing, false).grips,
          projector(),
          at,
          hitPx,
        );
        if (subdHit) {
          e.preventDefault();
          solidGripFrom = at;
          session
            .run(subdVertexGripCommand(subdHit.surfaceId, subdHit.grip.vertexIndex))
            .catch((err: unknown) => reportError(err));
          return;
        }
        // The GIZMO first, because a handle sits over the body it edits and a
        // click meant for it must not start a marquee across the model.
        const anchor = gizmoAnchor();
        const handle = anchor
          ? hitHandle(
              at,
              anchor.origin,
              gizmoSize(),
              projector(),
              PICKBOX_PX,
              undefined,
              anchor.frame,
            )
          : null;
        if (anchor && handle) {
          const sub = resolveSelectedSubobject(drawing);
          // §16.9's warning, delivered as a NOTE rather than as a question, and
          // that difference is forced rather than chosen: a drag has nowhere to
          // put an answer. It is emitted here, at pointer-down, BEFORE anything
          // has moved — which is what "told before it happens" asks for — and
          // undo is the way back. The typed path (SOLIDEDIT) can ask properly,
          // and does.
          if (sub && hasHistory(sub.solid) && useSettingsStore.getState().drafting.warnOnSever) {
            bus.emit("cli:output", {
              text: severWarning(sub.solid) + t("subobject.warn.severHow"),
              kind: "error",
            });
          }
          drag = {
            handle,
            origin: anchor.origin,
            frame: anchor.frame,
            from: at,
            sub,
            // The ORIGINALS, captured once. Every preview during the drag is
            // computed from these rather than from the last preview, so a long
            // drag cannot accumulate rounding — the same reason §6.11's grip
            // edit keeps the entity it started from.
            //
            // ⚠⚠ With the consumed sources (§16.11), as every typed transform
            // carries them: this read the bare selection until
            // fix/066-move-count-viewports, so a dragged EXTRUDEd solid left
            // its profile behind for the next regenerate to rebuild it from.
            before: sub ? [sub.solid] : gizmoOperands(drawing).entities,
          };
          host.setPointerCapture(e.pointerId);
          return;
        }
        marquee = { start: at, current: at };
        host.setPointerCapture(e.pointerId);
        return;
      }
      if (e.button !== 1) return;
      e.preventDefault();
      // Shift+MMB orbits, plain MMB pans — §2.1's binding kept, orbit added on
      // the one free modifier so the 2D grammar survives intact. Ctrl as well is
      // §16.5's "additional modifier" for FREE orbit, which rolls instead of
      // keeping world +Z up.
      if (e.shiftKey) {
        // The MODIFIER or the MODE. `ORBIT Free` exists because §16.5 asks for
        // both, and because a trackpad with no comfortable Ctrl+Shift+middle
        // chord would otherwise put free orbit out of reach entirely.
        const free =
          e.ctrlKey || e.metaKey || useSettingsStore.getState().drafting.orbitFree;
        turn = { x: e.clientX, y: e.clientY, free };
      }
      else pan = { x: e.clientX, y: e.clientY };
      host.setPointerCapture(e.pointerId);
    };

    /**
     * §16.2's coordinate readout for THIS pane — the status bar had none.
     *
     * ⚠⚠ **The 3D pane published nothing at all until 2026-09-01**, so the
     * readout sat at `—` wherever the cursor was while every other kind of point
     * input worked. `setCursor` has always been called from `DrawingView` only,
     * which is easy to miss because a readout that never updates and a readout
     * that is merely stale look exactly the same — I spent an hour reading it as
     * evidence that this pane was not receiving pointer events at all.
     *
     * ⚠ It publishes the PICK, not the cursor pixel: `x` and `y` in the
     * construction plane's own frame, and §16.2's Z when the pick states one.
     * That is the same pair `answerPoint` composes a coordinate from, so what a
     * drafter reads is what a click would commit — and an ABSENT z keeps §16.2's
     * meaning, "the current elevation", rather than being flattened to a zero
     * this pane has no business inventing.
     */
    const publishReadout = (pick: PlanePick | null) => {
      useAppStore.getState().setCursor3d(
        pick ? { point: { ...pick.point }, ...(pick.z === undefined ? {} : { z: pick.z }) } : null,
      );
    };

    const onPointerMove = (e: PointerEvent) => {
      if (fpState?.active) {
        const sens = 0.0026;
        const inv = fpState.invertY ? -1 : 1;
        if (document.pointerLockElement === renderer.domElement) {
          fpPendingLookYaw += e.movementX * sens;
          fpPendingLookPitch -= e.movementY * sens * inv;
          return;
        }
        if (fpRightDrag) {
          const dx = e.clientX - fpRightDrag.x;
          const dy = e.clientY - fpRightDrag.y;
          fpRightDrag = { x: e.clientX, y: e.clientY };
          fpPendingLookYaw += dx * sens * 1.3;
          fpPendingLookPitch -= dy * sens * 1.3 * inv;
        }
        return;
      }
      if (rightOrbitPending) {
        if (Math.hypot(e.clientX - rightOrbitPending.startX, e.clientY - rightOrbitPending.startY) >= 4) {
          if (rightOrbitPending.shift) {
            pan = { x: rightOrbitPending.x, y: rightOrbitPending.y };
          } else {
            turn = {
              x: rightOrbitPending.x,
              y: rightOrbitPending.y,
              free: rightOrbitPending.free,
            };
          }
          rightOrbitPending = null;
        }
      }
      if (pan || turn) markInteracting();
      if (drag) {
        const next = previewDrag(paneXY(e));
        if (next) for (const x of next) drawing.replace(x);
        return;
      }
      /**
       * NAVIGATION FIRST — a middle-drag is a CAMERA gesture, not a coordinate.
       *
       * ⚠⚠ **These two blocks used to sit at the bottom of this handler, after the
       * `pickIsAnswer` branch below returns — so orbit and pan were dead for as
       * long as any command was asking for a point.** `onPointerDown` started the
       * drag quite happily (its early return is for button 0 only), the middle
       * button went down, and then moving the mouse did nothing at all. Both
       * halves were reported.
       *
       * That is exactly backwards from what the gesture is for: a drafter asked
       * for a point in three dimensions needs to look at the model from somewhere
       * else *while being asked*, which is the whole reason §16.6 put point input
       * in this pane. Picking a height on the far side of a wall means orbiting
       * to see the far side of the wall.
       *
       * They go above `pickIsAnswer` rather than being duplicated inside it,
       * because the question "is a navigation drag in progress" is answered by
       * `turn`/`pan` being set and nothing else — the prompt has no bearing on it.
       *
       * ⚠ **This is the 2D pane's own ruling, not a new one.** `DrawingView`'s
       * `onPointerMove` reads `panRef` as its FIRST statement, above the grip
       * edit, the marquee and the constrained cursor alike — so a middle-drag has
       * always survived a prompt there. The report of the 3D pane's failure
       * named that pane as the comparison: *pan works in 2D*. The two panes now
       * answer the same question the same way, which is what stops this being a
       * second implementation of one behaviour (§0.1).
       *
       * ⚠ Where they differ, deliberately: the 2D pane falls THROUGH after
       * panning and keeps updating its preview, and this one RETURNS. A 2D pan
       * cannot move the camera relative to the geometry's projection in a way
       * that costs anything to redo; an orbit re-projects every candidate in the
       * model, and a snap preview recomputed sixty times through a spin is both
       * expensive and noise. The next ordinary move restores it.
       */
      if (turn || pan) {
        // ⚠ The marker is drawn at a PROJECTED position, so the moment the camera
        // moves it is pointing at a place the geometry has left. Clearing it is
        // the same ruling the `snapMarker || track` branch below makes when the
        // prompt goes: chrome that no longer describes anything comes down.
        if (snapMarker || track) {
          snapMarker = null;
          track = null;
        }
      }
      if (turn) {
        const dx = e.clientX - turn.x;
        const dy = e.clientY - turn.y;
        turn = { ...turn, x: e.clientX, y: e.clientY };
        if (turn.free) {
          // FREE orbit: horizontal rolls, vertical pitches, and nothing is
          // clamped. §16.5 wants a trackball for "the times a model genuinely
          // needs to be looked at from underneath", and the clamp is exactly
          // what stops the camera going over the top.
          orbit.roll -= dx * 0.01;
          orbit.elevation += dy * 0.01;
        } else {
          orbit.azimuth -= dx * 0.01;
          orbit.elevation = clamp(orbit.elevation + dy * 0.01, -Math.PI / 2, Math.PI / 2);
        }
        draw();
        drawOverlay();
        return;
      }
      if (pan) {
        const dx = e.clientX - pan.x;
        const dy = e.clientY - pan.y;
        pan = { x: e.clientX, y: e.clientY };
        const { h } = size();
        const perPixel = (orbit.halfHeight * 2) / h;
        // Pan in the camera's own plane, so the geometry tracks the cursor
        // whatever angle the model is being viewed from.
        const right = new Vector3();
        const up = new Vector3();
        camera.matrixWorld.extractBasis(right, up, new Vector3());
        orbit.target
          .addScaledVector(right, -dx * perPixel)
          .addScaledVector(up, dy * perPixel);
        draw();
        drawOverlay();
        return;
      }
      const rgDrag = renderGizmoDragRef.current;
      if (rgDrag) {
        const dx = e.clientX - rgDrag.startX;
        const dy = e.clientY - rgDrag.startY;
        const { h } = size();
        const perPixel = (orbit.halfHeight * 2) / Math.max(1, h);
        const right = new Vector3();
        const up = new Vector3();
        camera.matrixWorld.extractBasis(right, up, new Vector3());
        const worldShift = right
          .clone()
          .multiplyScalar(dx * perPixel)
          .addScaledVector(up, -dy * perPixel);
        if (rgDrag.kind === "light") {
          const sp = rgDrag.startPos;
          if (e.shiftKey) {
            updateSceneLight(rgDrag.id, { z: Number((sp.z - dy * perPixel).toFixed(2)) });
          } else {
            updateSceneLight(rgDrag.id, {
              x: Number((sp.x + worldShift.x).toFixed(2)),
              y: Number((sp.y + worldShift.y).toFixed(2)),
              z: Number((sp.z + worldShift.z).toFixed(2)),
            });
          }
        } else if (rgDrag.kind === "spotTarget") {
          const sp = rgDrag.startPos;
          updateSceneLight(rgDrag.id, {
            targetX: Number((sp.x + worldShift.x).toFixed(2)),
            targetY: Number((sp.y + worldShift.y).toFixed(2)),
            targetZ: Number((sp.z + worldShift.z).toFixed(2)),
          });
        } else if (rgDrag.kind === "bim3d") {
          const nextWorld =
            rgDrag.axis === "z"
              ? { x: rgDrag.startAt.x, y: rgDrag.startAt.y, z: rgDrag.startAt.z + worldShift.z }
              : { x: rgDrag.startAt.x + worldShift.x, y: rgDrag.startAt.y + worldShift.y, z: rgDrag.startAt.z };
          rgDrag.lastWorld = nextWorld;
          const res = getBimCanvasHooks()?.applyBim3dHandle?.(drawing, rgDrag.handleId, nextWorld, {
            skipSync: true,
          });
          if (res?.readout) rgDrag.readout = res.readout;
        } else if (lastSceneBounds) {
          const axisDelta =
            rgDrag.axis === "x"
              ? worldShift.x
              : rgDrag.axis === "y"
                ? worldShift.y
                : worldShift.z;
          const nextBox = applySectionBoxHandleDrag(
            rgDrag.startBox,
            lastSceneBounds,
            rgDrag.axis,
            rgDrag.sign,
            axisDelta,
          );
          updateLightingState({ sectionBox: nextBox });
        }
        draw();
        drawOverlay();
        return;
      }
      // Mid-prompt the cursor MEANS something: it feeds the command's preview and
      // it shows what a click would snap to (§2.5's feedback). Before the marquee
      // branch, because there is no marquee while a coordinate is wanted.
      if (session.pickIsAnswer) {
        const at = paneXY(e);
        // BEFORE `resolvePick`, which reads the UCS — see `applyDynamicUcs`.
        applyDynamicUcs(at);
        const { pick, snap, lock } = resolvePick(at);
        // §16.2's READOUT. From the resolved pick rather than from the raw ray,
        // so it states the point a click would actually commit — an object snap
        // ten units above the plane reads as ten units above it, which is the
        // whole of §16.6's rule 2 made visible.
        publishReadout(pick);
        /**
         * §2.5's TRACKING acquisitions, on the same two gestures the 2D pane uses.
         *
         * **EXTENSION acquires when an ENDPOINT snap fires**, which is the 2D
         * engine's rule unchanged — and the direction out of the entity is
         * computed here rather than stored, because in three dimensions the way
         * out of an edge is not recoverable from the endpoint alone.
         *
         * **PARALLEL acquires on HOVER**, by ruling: whatever the pickbox is
         * over while a point is wanted. A curve and a curved body decline, which
         * is `direction3At`'s job and the 2D engine's own refusal reused.
         *
         * ⚠ Both are computed only while a point is WANTED — this whole branch
         * is inside `pickIsAnswer` — so hovering an idle pane acquires nothing.
         */
        {
          const dr = useSettingsStore.getState().drafting;
          const ray3 = rayAt(at);
          if (dr.snaps.extension && snap?.kind === "endpoint" && snap.entityId) {
            const owner = drawing.get(snap.entityId);
            const away = owner ? outwardAt(owner, snap.point, toleranceOf()) : null;
            if (away) {
              acquired3 = [
                { at: snap.point, dir: away, entityId: snap.entityId },
                ...acquired3.filter((a) => a.entityId !== snap.entityId),
              ].slice(0, 3);
            }
          }
          if (dr.snaps.parallel) {
            const over = pick3d(selectable(), projector(), at, PICKBOX_PX, toleranceOf(), (e) => drawing.parts3d(e))[0];
            const dir = over
              ? direction3At(over.entity, ray3, projector(), at, toleranceOf())
              : null;
            if (over && dir) {
              parallelRefs3 = [
                { dir, entityId: over.entity.id },
                ...parallelRefs3.filter((r) => r.entityId !== over.entity.id),
              ].slice(0, 2);
            }
          }
        }
        snapMarker = snap ? { at: projector()(snap.point), kind: snap.kind } : null;
        // WHICH axis is locked, said once per change rather than every frame: three
        // axes is one more than a drafter's fingers expect from Ortho, and the
        // tracking vector shows the direction without naming it. Sixty of these a
        // second would bury the prompt.
        if (lock?.axis !== track?.axis) {
          // ⚠ Not for a HEIGHT prompt's tracking: that is the prompt's own
          // meaning rather than Ortho choosing an axis, and "locked to Z" would
          // announce a toggle the drafter never turned on.
          if (lock && !session.pendingHeight) {
            bus.emit("cli:output", {
              // ⚠ `UCS_AXIS_LABEL` is X/Y/Z — axis letters, canonical in every
              // language, so the axis is substituted and only the sentence is keyed.
              text: t("ortho3d.echo.lockedTo", { axis: UCS_AXIS_LABEL[lock.axis] }),
              kind: "info",
            });
          }
        }
        track = lock;
        drawOverlay();
        session.pointerMove3d(pick);
        return;
      }
      if (snapMarker || track) {
        // The prompt has gone: so does the chrome, or it hangs over an idle pane
        // advertising a pick that no longer means anything.
        snapMarker = null;
        track = null;
        drawOverlay();
      }
      // Idle, with nothing asking: the readout still answers "where am I", which
      // is what a drafter checks before typing a coordinate. The CHEAP path —
      // the ray against the construction plane and nothing else — because
      // resolving a snap here would run the whole engine over the model sixty
      // times a second to feed one line of text.
      {
        const u = drawing.ucs.current;
        const onPlane = rayToPlane(u, drawing.currentElevation, rayAt(paneXY(e)));
        publishReadout(onPlane ? { point: onPlane } : null);
      }
      if (marquee) {
        marquee = { start: marquee.start, current: paneXY(e) };
        const dragged = Math.hypot(
          marquee.current.x - marquee.start.x,
          marquee.current.y - marquee.start.y,
        );
        // Below the threshold it is still a click, and drawing a one-pixel box
        // under the cursor reads as a rendering fault rather than a gesture.
        setMarqueeRect(dragged < MARQUEE_MIN_PX ? null : { ...marquee });
        return;
      }
    };

    /**
     * A left-button release: either a click that PICKS, or a marquee that
     * selects a set (spec.md §16.6, §3.1).
     *
     * The drag direction decides which kind of marquee it is, exactly as in 2D:
     * left→right encloses, right→left touches. §16.6 says that grammar must not
     * have to be relearned, and the only thing that changed is that the
     * rectangle now sweeps a frustum rather than bounding a plane.
     */
    /**
     * Commit the drag as ONE undoable step (spec.md §4.5).
     *
     * The live preview is put back first, so the history step's `before` is the
     * state the drafter would return to — without that, undo would restore the
     * last previewed frame rather than where the body started.
     */
    const endGizmoDrag = (e: PointerEvent) => {
      const d = drag;
      if (!d) return;
      drag = null;
      const at = paneXY(e);
      const moved = Math.hypot(at.x - d.from.x, at.y - d.from.y);
      const m = dragPlacement(
        modeRef.current,
        d.handle,
        d.origin,
        projector(),
        d.from,
        at,
        d.frame,
      );
      const next = d.sub
        ? [meshEdit(d.sub.solid, d.sub.topo, new Set(d.sub.points), (p) => placePoint(p, m))]
        : placeEntities(d.before, m);
      for (const x of d.before) drawing.replace(x);
      if (moved < MARQUEE_MIN_PX) return;
      historyFor(drawing).execute(
        new ModifyEntitiesCommand(
          drawing,
          d.before,
          next,
          d.sub
            ? `${GIZMO_MODE_LABEL[modeRef.current]} ${d.sub.ref.kind}`
            : GIZMO_MODE_LABEL[modeRef.current],
        ),
      );
      if (d.sub) keepSubobject(d.sub, (p) => placePoint(p, m));
    };

    /**
     * Keep the subobject selected across the edit that just re-meshed its body.
     *
     * The same exact-lookup `applySubobjectEdit` does for the typed path, and it
     * is what lets a drafter drag a face twice: the indices into the old topology
     * are meaningless once the body is a mesh, but the MOVED POINTS are the very
     * numbers the edit wrote, so the same face is found rather than guessed at.
     */
    const keepSubobject = (sub: SelectedSubobject, move: (p: Point3) => Point3) => {
      const wanted = sub.points.map((i) => move(sub.topo.points[i]));
      const stored = drawing.get(sub.ref.entity);
      if (!stored || stored.type !== "solid") {
        setSubobjectSelection(null);
        return;
      }
      const found = refindSubobject(
        solidTopology(stored, sub.ref.tolerance),
        sub.ref.kind,
        wanted,
      );
      setSubobjectSelection(found === null ? null : { ...sub.ref, index: found });
    };

    /** Where the last Ctrl+click landed and what its cycle has offered. */
    let subCycle: { at: Point; seen: Set<string> } | null = null;

    /**
     * §16.13's Ctrl+click: select a FACE, EDGE or VERTEX of a solid, cycling
     * where they overlap.
     *
     * **Ctrl is what §16.13 names**, and taking it costs the 3D pane its
     * Ctrl-click-to-ADD on solids — which is stated here rather than left to be
     * discovered. One modifier cannot mean both things about the same body, the
     * spec named this one, and a marquee (§3.1, unchanged) still selects several
     * solids at once. Ctrl+click on anything that is NOT a solid, or on empty
     * space, falls through to adding, so nothing else changed.
     *
     * The candidates from every solid are merged and sorted TOGETHER rather than
     * per body, because "where they overlap" is a question about the scene: a
     * near body's face and a far body's edge under one cursor are one stack.
     */
    const pickSubobject = (at: Point, project: Projector): boolean => {
      const tolerance = toleranceOf();
      const candidates: {
        entity: string;
        kind: SubobjectKind;
        index: number;
        depth: number;
      }[] = [];
      for (const s of selectable()) {
        if (s.type !== "solid") continue;
        const topo = solidTopology(s as SolidEntity, tolerance);
        for (const h of pickSubobjects(topo, project, at, PICKBOX_PX)) {
          candidates.push({ entity: s.id, ...h });
        }
      }
      if (!candidates.length) return false;
      candidates.sort(compareSubobjectHits);

      const same = subCycle && Math.hypot(at.x - subCycle.at.x, at.y - subCycle.at.y) <= PICKBOX_PX;
      const seen = same ? subCycle!.seen : new Set<string>();
      const key = (c: (typeof candidates)[number]) => `${c.entity}/${subobjectKey(c)}`;
      const next = cycleSubobject(candidates, seen, key);
      if (!next) return false;

      subCycle = same
        ? { at: subCycle!.at, seen: new Set([...seen, key(next)]) }
        : { at, seen: new Set([key(next)]) };
      setSubobjectSelection({
        entity: next.entity,
        kind: next.kind,
        index: next.index,
        // The tolerance travels WITH the reference. A cylinder faceted for a
        // distant view and one faceted for a close view do not have the same
        // faces, so an index alone would mean a different face after a zoom.
        tolerance,
      });
      // The BODY is selected as well, and that is what makes the sub-selection
      // legible: a face on its own draws no outline a drafter can relate to a
      // solid, and every command that acts on the subobject acts on that solid.
      drawing.setSelection([next.entity]);
      bus.emit("cli:output", {
        // ⚠⚠ REWORDED so the kind is a PARENTHETICAL (rule 1). It used to open
        // the sentence with `kind.charAt(0).toUpperCase()` — an English noun,
        // capitalised by hand, governing everything after it.
        text: t("subobject.echo.subSelected", {
          entity: next.entity,
          kind: t(SUBOBJECT_KIND[next.kind]),
        }),
        kind: "info",
      });
      return true;
    };

    /** A plain pick or a marquee ends the sub-selection — it named the old body. */
    const clearSubobject = () => {
      subCycle = null;
      setSubobjectSelection(null);
    };

    const endSelect = (e: PointerEvent) => {
      const m = marquee;
      marquee = null;
      setMarqueeRect(null);
      if (!m) return;
      const project = projector();
      const dragged = Math.hypot(m.current.x - m.start.x, m.current.y - m.start.y);

      if (dragged < MARQUEE_MIN_PX) {
        // A click. Cycling (§3.2) walks the stack in DEPTH order rather than
        // draw order, which is meaningless once geometry overlaps because of
        // where the camera is.
        const at = m.start;
        // §16.13's Ctrl+click, tried FIRST and falling through when it finds
        // nothing to sub-select — so Ctrl+click on a line, or on empty space,
        // still adds to the selection exactly as it did.
        if ((e.ctrlKey || e.metaKey) && pickSubobject(at, project)) return;
        const same = cycle && Math.hypot(at.x - cycle.at.x, at.y - cycle.at.y) <= PICKBOX_PX;
        const hits = pick3d(selectable(), project, at, PICKBOX_PX, toleranceOf(), (e) => drawing.parts3d(e));
        const next = cycle3d(hits, same ? cycle!.seen : new Set());
        if (!next) {
          cycle = null;
          clearSubobject();
          drawing.clearSelection();
          return;
        }
        cycle = same
          ? { at: cycle!.at, seen: new Set([...cycle!.seen, next.id]) }
          : { at, seen: new Set([next.id]) };
        // Mid-`getSelection` a pick belongs to the COMMAND, not to the drawing.
        //
        // This pane used to mutate `drawing.selected` directly whatever was
        // running, which looks identical on screen and is not the same thing: a
        // command is handed the ids the SESSION collected, so a drafter who typed
        // ERASE and then picked here got "0 found" over a highlighted object. It
        // was invisible because noun-verb works — select first, then type — so the
        // broken half was the one nobody drives from this pane.
        //
        // Through the session, §3.3's filter refusal and §7.7's group expansion
        // arrive with it, neither of which this pane had.
        if (session.pendingKind === "selection") {
          session.pointerPick3d(null, next.id);
          return;
        }
        if (e.ctrlKey || e.metaKey) drawing.addToSelection([next.id]);
        else {
          clearSubobject();
          drawing.setSelection([next.id]);
        }
        return;
      }

      cycle = null;
      clearSubobject();
      const rect = {
        minX: Math.min(m.start.x, m.current.x),
        minY: Math.min(m.start.y, m.current.y),
        maxX: Math.max(m.start.x, m.current.x),
        maxY: Math.max(m.start.y, m.current.y),
      };
      const crossing = m.current.x < m.start.x;
      const caught = pickWindow3d(selectable(), project, rect, crossing, toleranceOf(), (e) => drawing.parts3d(e));
      const ids = caught.map((x) => x.id);
      /**
       * A marquee mid-`getSelection`, for the reason the click above gives — and
       * it hands over the WINDOW now, which is §16.6's last item.
       *
       * §6.6's STRETCH moves the vertices that fall inside the window. What this
       * pane dragged is a rectangle in PIXELS sweeping a FRUSTUM, which is not a
       * world box and never can be — handing it over as one would move the wrong
       * vertices with great confidence, which is why this used to pass nothing
       * and STRETCH from here stretched nothing. What it passes instead is the
       * TEST: does this world point project inside that rectangle. That is the
       * frustum exactly, it is the same question `pickWindow3d` just answered,
       * and `stretch.ts` takes a predicate for precisely this reason.
       *
       * ⚠ **The projector is FROZEN**, on a cloned camera. STRETCH asks for a
       * base point and a displacement AFTER the selection, and a drafter can
       * orbit in between — a live projector would silently re-decide which
       * vertices the window caught, in a view the window was never dragged in.
       */
      const frozen = frozenProjector(camera, size().w, size().h);
      const swept: SelectionWindow = {
        crossing,
        worldCapture: (p) => {
          const q = frozen(p);
          return q.x >= rect.minX && q.x <= rect.maxX && q.y >= rect.minY && q.y <= rect.maxY;
        },
      };
      if (session.pendingKind === "selection") {
        if (e.shiftKey) session.pointerUnpickMany(ids);
        else session.pointerPickMany(ids, swept);
        return;
      }
      // ⚠ The window is kept with an idle selection too, so a STRETCH typed next
      // stretches by what was dragged here (§6.6's noun-verb half).
      if (e.ctrlKey || e.metaKey) drawing.addToSelection(ids, [swept]);
      else drawing.setSelection(ids, [swept]);
    };

    const endDrag = (e: PointerEvent) => {
      fpRightDrag = null;
      const pendingRight = rightOrbitPending;
      rightOrbitPending = null;
      if (pendingRight && e.button === 2 && !fpState?.active) {
        if (pendingRight.shift) {
          setSnapMenu({ x: e.clientX, y: e.clientY });
        } else {
          setVpMenu({ x: e.clientX, y: e.clientY });
        }
      }
      if (marquee) endSelect(e);
      pan = null;
      turn = null;
      if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId);
    };

    const applyCursorZoom = (factor: number, clientX: number, clientY: number) => {
      markInteracting();
      const before = orbit.halfHeight;
      orbit.halfHeight = clamp(before * factor, MIN_HALF_HEIGHT, MAX_HALF_HEIGHT);
      const { w, h } = size();
      const r = host.getBoundingClientRect();
      const dx = clientX - r.left - w / 2;
      const dy = clientY - r.top - h / 2;
      // `perPixel` before minus after — zero when the clamp refused the notch,
      // which is exactly when nothing should move.
      const shift = ((before - orbit.halfHeight) * 2) / Math.max(1, h);
      const right = new Vector3();
      const up = new Vector3();
      // ⚠ The camera's OWN basis, as the pan handler uses: the anchor has to
      // hold whatever angle the model is being orbited from, and world axes
      // would only be right in plan.
      camera.matrixWorld.extractBasis(right, up, new Vector3());
      orbit.target.addScaledVector(right, dx * shift).addScaledVector(up, -dy * shift);
      draw();
    };

    /**
     * Wheel zoom, **anchored on the CURSOR** (`docs/keymap.md`: *"Wheel — Zoom,
     * cursor-anchored"*).
     *
     * ⚠ **It scaled `halfHeight` alone until 2026-07-31, which zooms about the
     * TARGET** — the middle of the view — so the thing under the pointer slid
     * away as you zoomed in and had to be chased with a pan. The 2D pane has
     * been cursor-anchored since it was written (`camera.ts`'s `zoomAt`), and
     * both panes' `docs/keymap.md` row has always claimed it.
     *
     * The world point under the cursor is
     * `target + right·(dx·perPixel) − up·(dy·perPixel)`, with `dx`/`dy` measured
     * from the view CENTRE and screen-y pointing down. Holding that point still
     * while `perPixel` changes gives the target shift below.
     *
     * ⚠ **Computed from the CLAMPED half-height, not from `factor`.** At either
     * end of the zoom range the clamp makes the effective factor smaller than
     * the requested one, and using the requested one would drift the model
     * sideways on every notch that did nothing — the same trap `zoomAt` records
     * with *"`k` may differ from `factor` when clamped"*.
     */
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const navMode = useSettingsStore.getState().drafting.trackpadNav3d;
      const gesture = trackpadDetector.classify(e, navMode);
      if (fpState?.active) {
        if (gesture.kind === "orbit") {
          const inv = fpState.invertY ? -1 : 1;
          fpPendingLookYaw -= gesture.dx * 0.0045;
          fpPendingLookPitch += gesture.dy * 0.0045 * inv;
          return;
        }
        const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
        const scale = unitsPerMeter(unitsOf(drawing).baseUnit);
        const nextSpeed = clamp(fpState.speed * factor, 0.3 * scale, 40 * scale);
        fpState = { ...fpState, speed: nextSpeed };
        setWalkHud((h) => ({ ...h, speedMps: Math.round((nextSpeed / scale) * 10) / 10 }));
        return;
      }
      if (gesture.kind === "orbit") {
        markInteracting();
        if (snapMarker || track) {
          snapMarker = null;
          track = null;
        }
        const { dAzimuth, dElevation } = trackpadOrbitDeltas(gesture.dx, gesture.dy);
        if (useSettingsStore.getState().drafting.orbitFree) {
          orbit.roll += dAzimuth;
          orbit.elevation += dElevation;
        } else {
          orbit.azimuth += dAzimuth;
          orbit.elevation = clamp(orbit.elevation + dElevation, -Math.PI / 2, Math.PI / 2);
        }
        draw();
        drawOverlay();
        return;
      }
      if (gesture.kind === "pan") {
        markInteracting();
        if (snapMarker || track) {
          snapMarker = null;
          track = null;
        }
        const { h } = size();
        const perPixel = (orbit.halfHeight * 2) / Math.max(1, h);
        const right = new Vector3();
        const up = new Vector3();
        camera.matrixWorld.extractBasis(right, up, new Vector3());
        orbit.target
          .addScaledVector(right, gesture.dx * perPixel)
          .addScaledVector(up, -gesture.dy * perPixel);
        draw();
        drawOverlay();
        return;
      }
      if (gesture.kind === "pinchZoom") {
        if (shouldIgnoreCtrlWheelForSafariGesture(performance.now(), lastGestureChangeMs)) {
          return;
        }
        applyCursorZoom(
          pinchZoomFactor(e.deltaY, useSettingsStore.getState().drafting.zoomSpeed),
          e.clientX,
          e.clientY,
        );
        return;
      }
      /**
       * ⚠ **INVERTED against the 2D pane, and that is not a mistake.** There the
       * factor multiplies a SCALE, here it multiplies `halfHeight` — how much
       * world the frustum sees — so zooming in makes this number smaller. One
       * shared function answers "how far did the drafter scroll"; each pane
       * applies it to the quantity it actually holds.
       */
      const factor =
        1 / wheelZoomFactor(e.deltaY, e.deltaMode, useSettingsStore.getState().drafting.zoomSpeed);
      applyCursorZoom(factor, e.clientX, e.clientY);
    };

    type WebKitGestureEvent = Event & { scale?: number; clientX?: number; clientY?: number };
    const onGestureStart = (e: WebKitGestureEvent) => {
      e.preventDefault();
      gesturePrevScale = typeof e.scale === "number" && e.scale > 0 ? e.scale : 1;
    };
    const onGestureChange = (e: WebKitGestureEvent) => {
      e.preventDefault();
      lastGestureChangeMs = performance.now();
      if (fpState?.active) return;
      const nextScale = typeof e.scale === "number" && e.scale > 0 ? e.scale : gesturePrevScale;
      const factor = clamp(gesturePrevScale / nextScale, 0.5, 2.0);
      gesturePrevScale = nextScale;
      const r = host.getBoundingClientRect();
      applyCursorZoom(
        factor,
        typeof e.clientX === "number" ? e.clientX : r.left + r.width / 2,
        typeof e.clientY === "number" ? e.clientY : r.top + r.height / 2,
      );
    };
    const onGestureEnd = (e: WebKitGestureEvent) => {
      e.preventDefault();
      gesturePrevScale = 1;
    };

    /**
     * Zoom Extents (spec.md §2.2, §16.5).
     *
     * NOT gated on `e.button === 1`: a `dblclick` event always reports button 0
     * regardless of which button produced it, so that check could never pass
     * and the gesture silently did nothing. The 3D pane has no other meaning
     * for a double-click, so any of them reframes.
     */
    const onDblClick = () => {
      framed = false;
      sync();
    };

    /**
     * ⛔⛔ **Is this pane one a view command is FOR?** One document pane per open
     * drawing, each with its corner view, and dockview keeps a background tab's
     * MOUNTED — so before 2026-10-03 `VIEW Front`, a named view, PLAN or `ORBIT
     * Level` in one tab turned the 3D panes of every open drawing. A pane id
     * narrows to one pane; this narrows "every pane" to the active drawing's
     * (`paneViewGate.ts`, `activeDocumentOnly`). EVERY camera listener below goes
     * through `gated`, and `paneViewGate.test.ts` reads this file to hold that.
     */
    const gated = activeDocumentOnly(drawing.id, activeDocumentId);

    /** Snap to a preset view (spec.md §16.4), keeping the target and zoom. */
    const applyPreset = (p: { view: PresetView; paneId?: string }) => {
      // An event with no pane id means every pane OF THIS DRAWING — which is
      // what a COMMAND means; `gated` has already turned away other drawings'. One with an id is a widget click in a particular pane, and with
      // §16.18's four-up open, letting that reach all three would turn the whole
      // window to face front.
      if (p.paneId !== undefined && p.paneId !== paneId) return;
      orbit.azimuth = PRESET_VIEWS[p.view].azimuth;
      orbit.elevation = PRESET_VIEWS[p.view].elevation;
      // A preset is an UPRIGHT view. Leaving a roll in place would mean `VIEW
      // Top` after a free orbit gave a top view that was not the top view.
      orbit.roll = 0;
      draw();
    };
    const offPreset = bus.on("view3d:preset", gated(applyPreset));

    /**
     * Restore a named view (spec.md §16.4).
     *
     * EASED, because §16.4 says so and gives the reason: an instantaneous jump
     * between two 3D orientations costs a drafter their bearings and they have
     * to orbit to recover them. The duration is a setting and **zero is legal**,
     * in which case this is the same jump the 2D pane makes.
     *
     * The azimuth is eased the SHORT way round. Interpolating the raw angles
     * would send a camera at 350° to one at 10° the long way — 340° of swing to
     * arrive 20° along, which reads as the model spinning rather than as the
     * view settling.
     */
    let transition = 0;
    const restore = (v: NamedView) => {
      const ms = useSettingsStore.getState().drafting.viewTransitionMs;
      const from = { ...orbit, target: orbit.target.clone() };
      const to = {
        azimuth: orbit.azimuth + shortestTurn(orbit.azimuth, v.azimuth),
        elevation: v.elevation,
        // Absent means UPRIGHT, which is what every view saved before §16.5's
        // free orbit existed meant — so an old named view still restores level.
        roll: orbit.roll + shortestTurn(orbit.roll, v.roll ?? 0),
        halfHeight: v.halfHeight,
        target: new Vector3(v.target.x, v.target.y, v.target.z),
      };
      framed = true; // a restored view is a chosen one; do not re-frame over it
      if (transition) cancelAnimationFrame(transition);
      if (!(ms > 0)) {
        Object.assign(orbit, to);
        draw();
        return;
      }
      const started = performance.now();
      const step = () => {
        // ⚠ NOT `t` — that is the translator, and this file resolves keys now.
        const at = Math.min(1, (performance.now() - started) / ms);
        // Smoothstep: zero velocity at both ends, so the view settles rather
        // than stopping dead.
        const k = at * at * (3 - 2 * at);
        orbit.azimuth = from.azimuth + (to.azimuth - from.azimuth) * k;
        orbit.elevation = from.elevation + (to.elevation - from.elevation) * k;
        orbit.roll = from.roll + (to.roll - from.roll) * k;
        orbit.halfHeight = from.halfHeight + (to.halfHeight - from.halfHeight) * k;
        orbit.target.lerpVectors(from.target, to.target, k);
        draw();
        transition = at < 1 ? requestAnimationFrame(step) : 0;
      };
      transition = requestAnimationFrame(step);
    };
    const offRestore = bus.on("view:restore", gated(restore));

    /**
     * §16.5's cube: snap to a direction, with §16.4's SAME eased transition.
     *
     * Expressed as a `restore` of the current camera with new angles, rather
     * than as a second easing loop. A cube click and a named view are the same
     * gesture with a different source, and two easings would be two places for
     * "the short way round" to be got wrong.
     */
    const offGlide = bus.on("view3d:glide", gated((g) => {
      if (g.paneId !== undefined && g.paneId !== paneId) return;
      restore({
        name: "",
        azimuth: g.azimuth,
        elevation: g.elevation,
        roll: g.roll ?? 0,
        halfHeight: g.halfHeight ?? orbit.halfHeight,
        target: g.target ? { ...g.target } : { x: orbit.target.x, y: orbit.target.y, z: orbit.target.z },
        visualStyle: initPaneStyle(paneId, useSettingsStore.getState().drafting.visualStyle),
        ucs: drawing.ucs.current,
        space: drawing.activeSpace,
      });
    }));

    /** Dragging the cube orbits — the same clamp the Shift+MMB drag uses. */
    const offCubeOrbit = bus.on("view3d:orbit", gated((o) => {
      if (o.paneId !== undefined && o.paneId !== paneId) return;
      orbit.azimuth += o.dAzimuth;
      orbit.elevation = clamp(orbit.elevation + o.dElevation, -Math.PI / 2, Math.PI / 2);
      draw();
    }));
    const offLighting = bus.on(
      "view3d:lighting",
      gated(() => {
        applyLightingRig();
        scheduleSync();
      }),
    );
    const offFocusCamera = bus.on(
      "view3d:focusCamera",
      gated((cam) => {
        const dx = cam.eye.x - cam.target.x;
        const dy = cam.eye.y - cam.target.y;
        const dz = cam.eye.z - cam.target.z;
        const horiz = Math.hypot(dx, dy);
        const dist = Math.max(100, Math.hypot(dx, dy, dz));
        const azimuth = Math.atan2(dx, -dy);
        const elevation = clamp(Math.atan2(dz, Math.max(1e-3, horiz)), -Math.PI / 2, Math.PI / 2);
        const fovRad = ((cam.fov ?? 60) * Math.PI) / 180;
        const halfHeight = Math.max(50, dist * Math.tan(fovRad / 2) * 0.6);
        restore({
          name: "",
          azimuth,
          elevation,
          roll: 0,
          halfHeight,
          target: { x: cam.target.x, y: cam.target.y, z: cam.target.z },
          visualStyle: initPaneStyle(paneId, useSettingsStore.getState().drafting.visualStyle),
          ucs: drawing.ucs.current,
          space: drawing.activeSpace,
        });
      }),
    );

    /**
     * ⚠ **BOTH, and the gizmo commit REPLACED one with the other.**
     *
     * `pointerup` was bound to `endGizmoDrag` alone from the moment the gizmo
     * landed, while the cleanup went on removing `endDrag` — a listener that had
     * never been added. So a left-drag marquee never ended (the blue rectangle
     * stayed on screen and selected nothing), a click never picked, and `pan`
     * and `turn` were never cleared: releasing the middle button left the pane
     * panning with every mouse move afterwards.
     *
     * Nothing in the suite could see it — the pane's handlers need a DOM and a
     * WebGL context — and it took driving a Ctrl+click to find. That is the
     * eighth instance in this project of a source and a listener not matching,
     * and the first where the listener was replaced rather than missing.
     */
    const onPointerUp = (e: PointerEvent) => {
      // A GRIP GIZMO handle dragged: the release answers under the armed constraint.
      if (gripHandleFrom) {
        const at = paneXY(e);
        const from = gripHandleFrom;
        gripHandleFrom = null;
        if (Math.hypot(at.x - from.x, at.y - from.y) >= 4 && session.pickIsAnswer) answerPoint(at);
      }
      // A solid grip DRAGGED: the release answers the prompt the press opened.
      if (solidGripFrom) {
        const at = paneXY(e);
        const from = solidGripFrom;
        solidGripFrom = null;
        if (Math.hypot(at.x - from.x, at.y - from.y) >= 4 && session.pickIsAnswer) answerPoint(at);
      }
      if (renderGizmoDragRef.current) {
        const done = renderGizmoDragRef.current;
        renderGizmoDragRef.current = null;
        if (done.kind === "bim3d" && done.lastWorld) {
          getBimCanvasHooks()?.applyBim3dHandle?.(drawing, done.handleId, done.lastWorld, {
            skipSync: false,
            undoName: "Edit3DHandle",
          });
          draw();
          drawOverlay();
        }
        return;
      }
      endGizmoDrag(e);
      endDrag(e);
    };
    // ⚠ The readout belongs to whichever pane the cursor is IN. Off the canvas
    // there is no point to report, and leaving the last one there would have the
    // status bar describing a position the drafter is no longer pointing at.
    const onPointerLeave = () => publishReadout(null);
    host.addEventListener("pointerdown", onPointerDown);
    host.addEventListener("pointerup", onPointerUp);
    host.addEventListener("pointermove", onPointerMove);
    host.addEventListener("pointerleave", onPointerLeave);

    /**
     * Space cycles the gizmo's mode (§16.13), which is §6.11's gesture for a hot
     * grip — a drafter who has learned that Space changes what a drag MEANS
     * should not have to learn a second answer in the other pane.
     *
     * Only while something is selected, or Space would be stolen from the
     * command line for nothing.
     */
    const collectWalkGeometry = () => {
      const boxes: { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number }[] = [];
      const floors: WalkFloorSurface[] = [];
      const scale = unitsPerMeter(unitsOf(drawing).baseUnit);
      const maxFloorThickness = 0.55 * scale;
      for (const e of drawing.modelSpace().all()) {
        if (!drawing.visible(e) || e.type !== "solid") continue;
        const b = solidPlanBounds(e.at, e.rotation, e.primitive);
        const minZ = e.elevation ?? 0;
        const primH =
          "height" in e.primitive && typeof e.primitive.height === "number"
            ? Math.abs(e.primitive.height)
            : 3000;
        const maxZ = minZ + Math.max(primH, 50);
        const spanX = b.maxX - b.minX;
        const spanY = b.maxY - b.minY;
        // Treat thin wide horizontal solids (slabs, landings, stair treads) as walkable floors.
        if (primH <= maxFloorThickness && Math.max(spanX, spanY) >= 0.4 * scale) {
          floors.push({ minX: b.minX, minY: b.minY, maxX: b.maxX, maxY: b.maxY, topZ: minZ + primH });
        }
        boxes.push({ minX: b.minX, minY: b.minY, minZ, maxX: b.maxX, maxY: b.maxY, maxZ });
      }
      return { boxes, floors };
    };

    const captureWalkShot = () => {
      if (!fpState?.active) return;
      fpShotCounter += 1;
      const label = "WalkShot " + String(fpShotCounter);
      const fov = getLightingState().fov || 55;
      saveCameraBookmark(drawing.id, fpStateToCameraBookmark(fpState, label, fov));
      bus.emit("cli:output", { text: t("walkthrough.echo.shotSaved", { name: label }), kind: "info" });
    };

    const syncKeyframeUi = () => {
      const source = fpLastRecorded.length > 0 ? fpLastRecorded : listCameraBookmarks(drawing.id);
      setWalkKeyframes(
        source.map((bm) => ({
          id: bm.name,
          name: bm.name,
          durationSec: walkDurationsRef.current[bm.name] ?? 2.2,
        })),
      );
    };

    const flushWalkRecorder = () => {
      if (!fpRecorder) return;
      const saved = fpRecorder.frames;
      fpRecorder = null;
      if (saved.length > 0) fpLastRecorded = saved.slice();
      for (let i = 0; i < saved.length; i++) {
        saveCameraBookmark(drawing.id, saved[i]!);
      }
      if (saved.length > 0) {
        syncKeyframeUi();
        bus.emit("cli:output", {
          text: t("walkthrough.echo.pathSaved", { count: String(saved.length) }),
          kind: "info",
        });
      }
    };

    const stopWalkPlayback = () => {
      if (fpPlayRaf) {
        cancelAnimationFrame(fpPlayRaf);
        fpPlayRaf = 0;
      }
    };

    const publishWalkHud = (st: FpWalkState | null) => {
      if (!st || !st.active) {
        setWalkHud((h) => ({ ...h, active: false, pointerLocked: false, recording: false, recordedCount: 0, playing: false }));
        return;
      }
      const scale = unitsPerMeter(unitsOf(drawing).baseUnit);
      const levels = getBimCanvasHooks()?.getBimLevels?.(drawing) ?? [];
      const openClashes = getCoordinationStudioState(drawing).clashes.filter(
        (c) => c.status === "open",
      );
      const clashBoxes = openClashes.map((c) => ({
        minX: c.center.x - 150,
        minY: c.center.y - 150,
        minZ: c.center.z - 150,
        maxX: c.center.x + 150,
        maxY: c.center.y + 150,
        maxZ: c.center.z + 150,
      }));
      setWalkHud({
        active: true,
        mode: st.mode,
        collision: st.collisionEnabled,
        speedMps: Math.round((st.speed * walkSettingsRef.current.speedMultiplier / scale) * 10) / 10,
        gamepadLabel: st.gamepadLabel,
        pointerLocked: document.pointerLockElement === renderer.domElement,
        recording: Boolean(fpRecorder),
        recordedCount: fpRecorder ? fpRecorder.frames.length : 0,
        playing: fpPlayRaf !== 0,
        levels,
        minimapPose: projectMinimapPose(st.position, st.yaw, lastSceneBounds),
        minimapRects: projectMinimapRects(fpObstacles, lastSceneBounds),
        clashRects: projectMinimapRects(clashBoxes, lastSceneBounds, 40),
      });
    };

    const startWalkPlayback = () => {
      const source = fpLastRecorded.length >= 2 ? fpLastRecorded : listCameraBookmarks(drawing.id);
      if (source.length < 2) {
        bus.emit("cli:output", { text: t("walkthrough.echo.needBookmarks"), kind: "info" });
        return;
      }
      stopWalkPlayback();
      fpPlayStart = typeof performance !== "undefined" ? performance.now() : Date.now();
      const tickPlay = (now: number) => {
        if (disposed || !fpState?.active) {
          stopWalkPlayback();
          return;
        }
        const elapsedSec = Math.max(0, (now - fpPlayStart) / 1000);
        const segDurs = source.slice(0, -1).map((bm) => walkDurationsRef.current[bm.name] ?? 2.2);
        const frame = sampleWalkPath(
          source,
          elapsedSec,
          2.2,
          walkSettingsRef.current.playbackMode,
          segDurs,
        );
        if (!frame) {
          stopWalkPlayback();
          publishWalkHud(fpState);
          return;
        }
        const dist = Math.max(frame.orbit.halfHeight / Math.tan((frame.fov * Math.PI) / 360), 10);
        const eye = {
          x: frame.orbit.target.x + Math.cos(frame.orbit.elevation) * Math.sin(frame.orbit.azimuth) * dist,
          y: frame.orbit.target.y + Math.cos(frame.orbit.elevation) * Math.cos(frame.orbit.azimuth) * dist,
          z: frame.orbit.target.z + Math.sin(frame.orbit.elevation) * dist,
        };
        fpState = {
          ...fpState,
          position: eye,
          yaw: Math.atan2(frame.orbit.target.x - eye.x, frame.orbit.target.y - eye.y),
          pitch: clamp(-frame.orbit.elevation, -1.45, 1.45),
        };
        draw();
        if (frame.done) {
          stopWalkPlayback();
          publishWalkHud(fpState);
          return;
        }
        fpPlayRaf = requestAnimationFrame(tickPlay);
      };
      fpPlayRaf = requestAnimationFrame(tickPlay);
      publishWalkHud(fpState);
    };

    const stopWalkthrough = () => {
      if (!fpState?.active) return;
      stopWalkPlayback();
      flushWalkRecorder();
      const st = fpState;
      fpState = null;
      fpKeys.clear();
      fpRightDrag = null;
      if (fpRafId) {
        cancelAnimationFrame(fpRafId);
        fpRafId = 0;
      }
      if (document.pointerLockElement === renderer.domElement) {
        try {
          document.exitPointerLock?.();
        } catch {
          // Ignore
        }
      }
      // Sync final first-person pose cleanly back to orbit camera so view doesn't jump.
      const fwd = fpForwardVector(st.yaw, st.pitch);
      const lookDist = Math.max(st.eyeHeight * 2.5, orbit.halfHeight);
      orbit.target.set(
        st.position.x + fwd.x * lookDist,
        st.position.y + fwd.y * lookDist,
        st.position.z + fwd.z * lookDist,
      );
      orbit.azimuth = Math.atan2(-fwd.x, -fwd.y);
      orbit.elevation = clamp(-st.pitch, -1.45, 1.45);
      if (fpPrevProjection && fpPrevProjection !== getLightingState().projection) {
        updateLightingState({ projection: fpPrevProjection });
        applyLightingRig();
      }
      fpPrevProjection = null;
      syncPerformanceDpr(false);
      publishWalkHud(null);
      draw();
    };

    const tickWalkthrough = (now: number) => {
      if (!fpState?.active || disposed) {
        fpRafId = 0;
        return;
      }
      const dtSec = fpLastTime > 0 ? Math.min(0.08, Math.max(0.001, (now - fpLastTime) / 1000)) : 1 / 60;
      fpLastTime = now;

      const kbForward =
        (fpKeys.has("KeyW") || fpKeys.has("ArrowUp") ? 1 : 0) -
        (fpKeys.has("KeyS") || fpKeys.has("ArrowDown") ? 1 : 0);
      const kbStrafe =
        (fpKeys.has("KeyD") || fpKeys.has("ArrowRight") ? 1 : 0) -
        (fpKeys.has("KeyA") || fpKeys.has("ArrowLeft") ? 1 : 0);
      const kbVert =
        (fpKeys.has("KeyE") || fpKeys.has("Space") ? 1 : 0) -
        (fpKeys.has("KeyQ") || fpKeys.has("KeyC") || fpKeys.has("ControlLeft") ? 1 : 0);
      const kbSprint = fpKeys.has("ShiftLeft") || fpKeys.has("ShiftRight");

      const pads = typeof navigator !== "undefined" && typeof navigator.getGamepads === "function"
        ? navigator.getGamepads()
        : [];
      const padList = Array.from(pads ?? []);
      const activePad = padList.find((g): g is Gamepad => Boolean(g && g.connected)) ?? null;
      const gp = sampleGamepads(padList, fpGamepadEdge, {
        deadzone: walkSettingsRef.current.deadzone,
        invertY: fpState.invertY || walkSettingsRef.current.invertY,
        dtSec,
      });
      fpGamepadEdge = gp.nextEdgeState;

      let stateChangedHud = false;
      if (gp.label !== fpState.gamepadLabel) {
        fpState = { ...fpState, gamepadLabel: gp.label };
        stateChangedHud = true;
      }
      if (gp.toggleModePressed) {
        fpState = { ...fpState, mode: fpState.mode === "walk" ? "fly" : "walk" };
        if (walkSettingsRef.current.rumbleEnabled) triggerGamepadRumble(activePad, 0.25, 65);
        stateChangedHud = true;
      }
      if (gp.captureBookmarkPressed) {
        captureWalkShot();
        if (walkSettingsRef.current.rumbleEnabled) triggerGamepadRumble(activePad, 0.4, 90);
      }
      if (gp.speedUpPressed || gp.speedDownPressed) {
        const scale = unitsPerMeter(unitsOf(drawing).baseUnit);
        const factor = gp.speedUpPressed ? 1.25 : 1 / 1.25;
        fpState = { ...fpState, speed: clamp(fpState.speed * factor, 0.3 * scale, 40 * scale) };
        stateChangedHud = true;
      }
      if (Math.abs(gp.sunDeltaDeg) > 0.01) {
        const rig = getLightingState();
        updateLightingState({ sunAzimuth: (rig.sunAzimuth + gp.sunDeltaDeg + 360) % 360 });
        applyLightingRig();
      }
      if (gp.prevBookmarkPressed || gp.nextBookmarkPressed) {
        const bms = listCameraBookmarks(drawing.id);
        if (bms.length > 0) {
          fpBookmarkIndex = gp.nextBookmarkPressed
            ? (fpBookmarkIndex + 1) % bms.length
            : (fpBookmarkIndex - 1 + bms.length) % bms.length;
          const bm = bms[fpBookmarkIndex]!;
          const dist = Math.max(bm.orbit.halfHeight / Math.tan(((bm.fov || 45) * Math.PI) / 360), 10);
          const eye = {
            x: bm.orbit.target.x + Math.cos(bm.orbit.elevation) * Math.sin(bm.orbit.azimuth) * dist,
            y: bm.orbit.target.y + Math.cos(bm.orbit.elevation) * Math.cos(bm.orbit.azimuth) * dist,
            z: bm.orbit.target.z + Math.sin(bm.orbit.elevation) * dist,
          };
          fpState = createFpWalkState({
            eye,
            target: bm.orbit.target,
            unit: unitsOf(drawing).baseUnit,
            sceneBounds: lastSceneBounds,
            mode: fpState.mode,
          });
          fpState = { ...fpState, gamepadLabel: gp.label };
          stateChangedHud = true;
        }
      }

      const lookYawDelta = fpPendingLookYaw * walkSettingsRef.current.lookSensitivity;
      const lookPitchDelta =
        fpPendingLookPitch *
        walkSettingsRef.current.lookSensitivity *
        (walkSettingsRef.current.invertY ? -1 : 1);
      fpPendingLookYaw = 0;
      fpPendingLookPitch = 0;

      const forward = clamp(kbForward + gp.forward, -1, 1);
      const strafe = clamp(kbStrafe + gp.strafe, -1, 1);
      const vertical = clamp(kbVert + gp.vertical, -1, 1);
      const moved =
        Math.abs(forward) > 1e-4 ||
        Math.abs(strafe) > 1e-4 ||
        Math.abs(vertical) > 1e-4 ||
        Math.abs(lookYawDelta) > 1e-5 ||
        Math.abs(lookPitchDelta) > 1e-5 ||
        Math.abs(gp.lookYawRate) > 1e-4 ||
        Math.abs(gp.lookPitchRate) > 1e-4;

      if (moved && fpPlayRaf === 0) {
        const effState = {
          ...fpState,
          speed: fpState.speed * walkSettingsRef.current.speedMultiplier,
        };
        const stepped = stepFpWalkthrough(
          effState,
          {
            forward,
            strafe,
            vertical,
            lookYawDelta,
            lookPitchDelta,
            lookYawRate: gp.lookYawRate * walkSettingsRef.current.lookSensitivity,
            lookPitchRate: gp.lookPitchRate * walkSettingsRef.current.lookSensitivity,
            sprint: kbSprint || gp.sprint,
          },
          dtSec,
          fpObstacles,
          fpFloors,
        );
        fpState = { ...stepped, speed: fpState.speed };
        if (fpRecorder && recordWalkSample(fpRecorder, fpState, getLightingState().fov || 55)) {
          stateChangedHud = true;
        }
        stateChangedHud = true;
        draw();
      }
      if (stateChangedHud) publishWalkHud(fpState);
      fpRafId = requestAnimationFrame(tickWalkthrough);
    };

    const startWalkthrough = (requestedMode?: FpWalkMode) => {
      if (transition) {
        cancelAnimationFrame(transition);
        transition = 0;
      }
      const { w, h } = size();
      place(camera, orbit, h > 0 ? w / h : 1);
      const rig = getLightingState();
      fpPrevProjection = rig.projection;
      if (rig.projection !== "perspective") {
        updateLightingState({ projection: "perspective" });
        applyLightingRig();
      }
      const dist = Math.max(orbit.halfHeight / Math.tan((rig.fov * Math.PI) / 360), 10);
      const dir = camera.position.clone().sub(orbit.target);
      if (dir.lengthSq() > 0) dir.normalize();
      else dir.set(0, -1, 0.3).normalize();
      const eye = {
        x: orbit.target.x + dir.x * dist,
        y: orbit.target.y + dir.y * dist,
        z: orbit.target.z + dir.z * dist,
      };
      const geom = collectWalkGeometry();
      fpObstacles = geom.boxes;
      fpFloors = geom.floors;
      fpRecorder = null;
      fpState = createFpWalkState({
        eye,
        target: { x: orbit.target.x, y: orbit.target.y, z: orbit.target.z },
        unit: unitsOf(drawing).baseUnit,
        sceneBounds: lastSceneBounds,
        mode: requestedMode ?? "walk",
      });
      fpKeys.clear();
      fpPendingLookYaw = 0;
      fpPendingLookPitch = 0;
      fpLastTime = 0;
      syncPerformanceDpr(true);
      publishWalkHud(fpState);
      host.focus();
      draw();
      if (typeof requestAnimationFrame === "function") {
        fpRafId = requestAnimationFrame(tickWalkthrough);
      }
    };

    walkApiRef.current = {
      toggle: (mode?: FpWalkMode) => {
        if (fpState?.active) stopWalkthrough();
        else startWalkthrough(mode);
      },
      stop: stopWalkthrough,
      setMode: (mode: FpWalkMode) => {
        if (!fpState?.active) return;
        fpState = { ...fpState, mode };
        publishWalkHud(fpState);
        draw();
      },
      toggleCollision: () => {
        if (!fpState?.active) return;
        fpState = { ...fpState, collisionEnabled: !fpState.collisionEnabled };
        publishWalkHud(fpState);
      },
      requestLock: () => {
        try {
          renderer.domElement.requestPointerLock?.();
        } catch {
          // Ignore
        }
      },
      captureShot: captureWalkShot,
      toggleRecord: () => {
        if (!fpState?.active) return;
        if (fpRecorder) {
          flushWalkRecorder();
        } else {
          fpRecorder = createWalkRecorder("WalkPath");
          recordWalkSample(fpRecorder, fpState, getLightingState().fov || 55, 0, 0);
        }
        publishWalkHud(fpState);
      },
      togglePlay: () => {
        if (!fpState?.active) return;
        if (fpPlayRaf !== 0) {
          stopWalkPlayback();
          publishWalkHud(fpState);
        } else {
          startWalkPlayback();
        }
      },
      exportFrames: async () => {
        if (!fpState?.active) return;
        const source = fpLastRecorded.length >= 2 ? fpLastRecorded : listCameraBookmarks(drawing.id);
        if (source.length < 2) {
          bus.emit("cli:output", { text: t("walkthrough.echo.needBookmarks"), kind: "info" });
          return;
        }
        const savedState = fpState;
        const frameCount = Math.min(24, Math.max(8, (source.length - 1) * 6));
        const totalDur = (source.length - 1) * 2.2;
        const entries: ZipEntry[] = [];
        for (let i = 0; i < frameCount; i++) {
          const sample = sampleWalkPath(source, (i / Math.max(1, frameCount - 1)) * totalDur);
          if (!sample) continue;
          const dist = Math.max(sample.orbit.halfHeight / Math.tan((sample.fov * Math.PI) / 360), 10);
          const eye = {
            x: sample.orbit.target.x + Math.cos(sample.orbit.elevation) * Math.sin(sample.orbit.azimuth) * dist,
            y: sample.orbit.target.y + Math.cos(sample.orbit.elevation) * Math.cos(sample.orbit.azimuth) * dist,
            z: sample.orbit.target.z + Math.sin(sample.orbit.elevation) * dist,
          };
          fpState = {
            ...savedState,
            position: eye,
            yaw: Math.atan2(sample.orbit.target.x - eye.x, sample.orbit.target.y - eye.y),
            pitch: clamp(-sample.orbit.elevation, -1.45, 1.45),
          };
          draw();
          const dataUrl = renderer.domElement.toDataURL("image/png");
          const b64 = dataUrl.split(",")[1] ?? "";
          if (!b64) continue;
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let j = 0; j < bin.length; j++) bytes[j] = bin.charCodeAt(j);
          entries.push({ name: "frame-" + String(i + 1).padStart(3, "0") + ".png", bytes });
        }
        fpState = savedState;
        draw();
        if (entries.length > 0 && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
          const zip = zipStore(entries);
          const copy = new Uint8Array(zip.byteLength);
          copy.set(zip);
          const blob = new Blob([copy], { type: "application/zip" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = "walkthrough-frames.zip";
          a.click();
          URL.revokeObjectURL(url);
          bus.emit("cli:output", {
            text: t("walkthrough.echo.framesExported", { count: String(entries.length) }),
            kind: "info",
          });
        }
      },
      jumpLevel: (elevation: number) => {
        if (!fpState?.active) return;
        fpState = jumpToFloor(fpState, elevation);
        publishWalkHud(fpState);
        draw();
      },
      syncKeyframes: syncKeyframeUi,
      moveKeyframe: (index: number, dir: -1 | 1) => {
        const base = fpLastRecorded.length > 0 ? fpLastRecorded : listCameraBookmarks(drawing.id);
        fpLastRecorded = moveWalkKeyframe(base, index, dir);
        syncKeyframeUi();
      },
      removeKeyframe: (index: number) => {
        const base = fpLastRecorded.length > 0 ? fpLastRecorded : listCameraBookmarks(drawing.id);
        fpLastRecorded = removeWalkKeyframe(base, index);
        syncKeyframeUi();
      },
    };

    const offWalkthrough = bus.on("view3d:walkthrough", gated((ev) => {
      if (ev.paneId && ev.paneId !== paneId) return;
      if (ev.active === false) {
        stopWalkthrough();
      } else if (ev.active === true) {
        if (!fpState?.active) startWalkthrough(ev.mode);
        else if (ev.mode && fpState.mode !== ev.mode) {
          fpState = { ...fpState, mode: ev.mode };
          publishWalkHud(fpState);
        }
      } else {
        if (fpState?.active) stopWalkthrough();
        else startWalkthrough(ev.mode);
      }
    }));

    const onWalkKeyDown = (ev: KeyboardEvent) => {
      if (!fpState?.active || isImeComposing(ev)) return;
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        stopWalkthrough();
        return;
      }
      if (ev.code === "KeyG") {
        ev.preventDefault();
        ev.stopPropagation();
        fpState = { ...fpState, mode: fpState.mode === "walk" ? "fly" : "walk" };
        publishWalkHud(fpState);
        return;
      }
      if (
        ev.code === "KeyW" || ev.code === "KeyA" || ev.code === "KeyS" || ev.code === "KeyD" ||
        ev.code === "KeyQ" || ev.code === "KeyE" || ev.code === "KeyC" ||
        ev.code === "ArrowUp" || ev.code === "ArrowDown" || ev.code === "ArrowLeft" || ev.code === "ArrowRight" ||
        ev.code === "Space" || ev.code === "ShiftLeft" || ev.code === "ShiftRight" || ev.code === "ControlLeft"
      ) {
        ev.preventDefault();
        ev.stopPropagation();
        fpKeys.add(ev.code);
      }
    };
    const onWalkKeyUp = (ev: KeyboardEvent) => {
      fpKeys.delete(ev.code);
    };
    const onPointerLockChange = () => {
      if (fpState?.active) publishWalkHud(fpState);
    };
    const onWindowBlur = () => {
      fpKeys.clear();
      fpRightDrag = null;
    };
    window.addEventListener("keydown", onWalkKeyDown, true);
    window.addEventListener("keyup", onWalkKeyUp, true);
    window.addEventListener("blur", onWindowBlur);
    document.addEventListener("pointerlockchange", onPointerLockChange);

    let lastPerfMode = useSettingsStore.getState().drafting.performanceMode;
    const offPerfSetting = useSettingsStore.subscribe((st) => {
      const next = st.drafting.performanceMode;
      if (next !== lastPerfMode) {
        lastPerfMode = next;
        syncPerformanceDpr(interacting || Boolean(fpState?.active));
        applyLightingRig();
        draw();
      }
    });

    const onKey = (ev: KeyboardEvent) => {
      if (isImeComposing(ev)) return;
      // ⚠ Not while a command runs: there Space is Enter (§4.2), and the gizmo it
      // would cycle is not shown (`gizmoAnchor`).
      if (ev.key !== " " || !drawing.selected.size || session.isBusy) return;
      ev.preventDefault();
      ev.stopPropagation();
      // The next mode is computed from the REF, not inside the state updater.
      // An updater is a pure function React may call more than once — StrictMode
      // does exactly that in development — and an echo inside one reports every
      // mode change twice. Driving it is what showed the doubled line.
      const next = nextGizmoMode(modeRef.current);
      modeRef.current = next;
      setGizmoMode(next);
      bus.emit("cli:output", { text: `** ${GIZMO_MODE_LABEL[next].toUpperCase()} **`, kind: "info" });
    };
    host.addEventListener("keydown", onKey);
    host.tabIndex = 0;

    host.addEventListener("wheel", onWheel, { passive: false });
    host.addEventListener("gesturestart", onGestureStart as EventListener, { passive: false });
    host.addEventListener("gesturechange", onGestureChange as EventListener, { passive: false });
    host.addEventListener("gestureend", onGestureEnd as EventListener, { passive: false });
    /**
     * Suppress the native context menu on right-button press because `contextmenu`
     * fires on `mousedown` on Linux/macOS before we know whether the user is
     * clicking or right-drag orbiting (`>= 4 px`). Plain right-clicks (`< 4 px`)
     * open `snapMenu` / `vpMenu` cleanly on `pointerup` in `endDrag`.
     */
    const onContextMenu = (e: MouseEvent) => {
      if (!suppressesNativeMenu(e.target as unknown as { closest(s: string): unknown } | null)) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
    };
    host.addEventListener("contextmenu", onContextMenu);
    host.addEventListener("dblclick", onDblClick);
    /*
      ⛔ fix/122: NO blanket `preventDefault` on a plain right-click any more. It
      only hid the webview's menu, which `nativeContextMenu.ts` already does at the
      document — and it made every right-click here look CLAIMED, so the corner
      3D window could never tell "nothing here wants it" and open its own menu.
      The Shift+right override menu above still claims its event.
    */

    const observer = new ResizeObserver(resize);
    observer.observe(host);
    const unsubscribe = drawing.subscribe(() => {
      scheduleSync();
      if (currentPeers().length > 0 || drawing.selected.size > 0) {
        publishLocalPresence(undefined, [...drawing.selected]);
      }
    });
    const offActiveRefPlane = onActiveRefPlaneChange(() => {
      syncRefPlanes();
      draw();
    });
    let lastClean3d = Boolean(getLightingState().clean3dPresentation);
    const offRenderGizmoLight = subscribeLightingState(() => {
      const nextClean3d = Boolean(getLightingState().clean3dPresentation);
      if (nextClean3d !== lastClean3d) {
        lastClean3d = nextClean3d;
        scheduleSync();
      }
      drawOverlay();
    });

    dropMaterialRef.current = (clientX: number, clientY: number, matId: string) => {
      const mat = drawing.material(matId);
      if (!mat) return;
      const rect = host.getBoundingClientRect();
      const at = { x: clientX - rect.left, y: clientY - rect.top };
      const hits = pick3d(selectable(), projector(), at, PICKBOX_PX * 2, toleranceOf(), (e) => drawing.parts3d(e));
      const target = hits[0]?.entity;
      if (!target) return;
      const next = { ...target, material: matId };
      historyFor(drawing).execute(
        new ModifyEntitiesCommand(drawing, [target], [next], t("materialsPanel.btn.assign")),
      );
      bus.emit("cli:output", { text: materialAssignMessage(1, mat.name), kind: "info" });
    };

    resize();
    sync();
    // ⚠ A single pane is ACTIVE from its first draw: registration inside `draw`
    // notifies `useActiveViewport` (a freshly opened pane once showed no cube
    // until it was clicked, because this was read once at mount).

    return () => {
      if (interactSettleTimer) {
        clearTimeout(interactSettleTimer);
        interactSettleTimer = null;
      }
      stopWalkthrough();
      walkApiRef.current = null;
      offWalkthrough();
      offPerfSetting();
      window.removeEventListener("keydown", onWalkKeyDown, true);
      window.removeEventListener("keyup", onWalkKeyUp, true);
      window.removeEventListener("blur", onWindowBlur);
      document.removeEventListener("pointerlockchange", onPointerLockChange);
      if (syncRafId) {
        cancelAnimationFrame(syncRafId);
        syncRafId = 0;
      }
      unsubscribe();
      offActiveRefPlane();
      offRenderGizmoLight();
      clearRefPlanes();
      offPreset();
      offRestore();
      offGlide();
      offCubeOrbit();
      if (transition) cancelAnimationFrame(transition);
      // The pane is gone, so its camera is no longer what anything is looking
      // at: §16.4's Save falls back to the 2D window rather than recording an
      // orientation from a pane that closed some time ago.
      setCurrentView(null, paneId);
      setPaneAspect(paneId, null);
      setPaneRect(paneId, null);
      // And its style goes with it, so a pane that is closed and reopened starts
      // from the app default rather than from what it happened to be showing
      // three layouts ago (§16.7).
      forgetPaneStyle(paneId);
      observer.disconnect();
      host.removeEventListener("pointerdown", onPointerDown);
      host.removeEventListener("pointermove", onPointerMove);
      host.removeEventListener("pointerleave", onPointerLeave);
      // ⚠⚠ On UNMOUNT too, which is the case the leave handler cannot cover: the
      // pane is swapped away by the `3D` command with the pointer still over it,
      // and a stale 3D reading would then sit in the status bar while the 2D
      // pane is showing — the readout would be describing a pane that is gone.
      publishReadout(null);
      host.removeEventListener("pointerup", onPointerUp);
      host.removeEventListener("keydown", onKey);
      host.removeEventListener("wheel", onWheel);
      host.removeEventListener("gesturestart", onGestureStart as EventListener);
      host.removeEventListener("gesturechange", onGestureChange as EventListener);
      host.removeEventListener("gestureend", onGestureEnd as EventListener);
      host.removeEventListener("contextmenu", onContextMenu);
      host.removeEventListener("dblclick", onDblClick);
      offStyle();
      offPaneStyle();
      offCapture();
      offSceneProvider();
      offCamPreview();
      offPeers3d();
      disposePeerMarkers();
      disposeFdmGroup();
      dropMaterialRef.current = null;
      disposeCamSimGroup();
      aoHandle?.composer.dispose?.();
      aoHandle = null;
      offLighting();
      offFocusCamera();
      offGhost();
      if (silhouetteTimer) clearTimeout(silhouetteTimer);
      clearSilhouettes();
      offBusy();
      offPropHl();
      clearEdges();
      clearSectionPoche();
      clearCustomPbrMeshes();
      disposed = true;
      for (const tex of textureCache.values()) tex.dispose();
      textureCache.clear();
      solidMesh?.geometry.dispose();
      surfaceMesh?.geometry.dispose();
      solidShade.dispose();
      solidPbr.dispose();
      surfaceShade.dispose();
      surfacePbr.dispose();
      occlude.dispose();
      xray.dispose();
      lighting.dispose();
      renderer.dispose();
      (renderer as unknown as { forceContextLoss?: () => void }).forceContextLoss?.();
      renderer.domElement.remove();
      overlay.remove();
    };
  }, [drawing]);

  /**
   * The preset-view widget (spec.md §16.4).
   *
   * NOT the ViewCube §16.5 describes — that is a cube you can also drag to
   * orbit, whose corners and edges are clickable, carrying a compass ring. This
   * is the part of it that earns its keep first: the ten presets, one click
   * each. The cube proper is recorded as remaining rather than half-drawn.
   */
  /**
   * §16.18: only the ACTIVE pane shows its preset widget.
   *
   * Found by driving the four-up — four widgets in four quarter-sized panes
   * cover most of the geometry, and three of them are for panes the drafter is
   * not working in. With a single pane it is always active, so this changes
   * nothing about what shipped before.
   */
  const presets: PresetView[] = [
    "top",
    "front",
    "right",
    "sw",
    "se",
    "ne",
    "nw",
    "back",
    "left",
    "bottom",
  ];

  // THIS pane's style, seeded from the app default the first time the pane opens
  // and followed by the bus event that names a pane (§16.18). It used to read the
  // settings store directly, which was right while there could only be one pane
  // and is the singleton §16.18 recorded.
  const defaultStyle = useSettingsStore((s) => s.drafting.visualStyle);
  const [visualStyle, setVisualStyle] = useState<VisualStyle>(() =>
    initPaneStyle(paneId, defaultStyle),
  );
  const [lightingPreset, setLightingPreset] = useState<LightingPresetId>(() => getLightingState().preset);
  const [aoEnabled, setAoEnabled] = useState<boolean>(() => getLightingState().aoEnabled);
  const [shadowMapSize, setShadowMapSize] = useState<ShadowMapSize>(() => getLightingState().shadowMapSize ?? 1024);
  useEffect(() => {
    const gated = activeDocumentOnly(drawing.id, activeDocumentId);
    return bus.on(
      "view3d:lighting",
      gated((rig) => {
        setLightingPreset(rig.preset);
        setAoEnabled(rig.aoEnabled);
        setShadowMapSize(rig.shadowMapSize ?? 1024);
      }),
    );
  }, [drawing.id]);
  useEffect(
    () =>
      bus.on("view3d:style", (e) => {
        if (e.paneId === paneId) setVisualStyle(e.style);
      }),
    [paneId],
  );
  // §16.5: it can be shown or hidden, and since 2026-08-31 it is hidden BY
  // DEFAULT — the preset grid below offers the same ten views. This line used to
  // quote the spec sentence "It can be hidden." verbatim, which stopped being the
  // whole of that sentence the moment the default moved; a quotation is a copy,
  // and a copy rots.
  const showCube = useSettingsStore((s) => s.drafting.showViewCube);
  const navMode = useSettingsStore((s) => s.drafting.view3dNavMode);
  const cubeHome = useSettingsStore((s) => s.drafting.viewCubeHome);
  const [navMenu, setNavMenu] = useState<{ x: number; y: number } | null>(null);
  const onNavContextMenu: React.MouseEventHandler<HTMLElement> = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setNavMenu({ x: e.clientX, y: e.clientY });
  };
  const showCubeControl = navMode !== "list" || (navMode === "list" && showCube);
  const showListControl = navMode !== "cube";

  return (
    <div
      style={{ position: "absolute", inset: 0, overflow: "hidden", background: "#14161a" }}
      // §16.18: pointing at a pane makes it ACTIVE, and the border below is what
      // makes that acceptable rather than a coin flip — §16.4 rejected following
      // focus because the thing followed was INVISIBLE, not because it was focus.
      // Capture, so it fires whatever the canvas does with the event.
      onPointerDownCapture={() => {
        // ⚠ ONE record, per drawing — the border, the camera VIEW Save
        // records and a model plot's "Current viewport" all read it.
        setActivePane(paneId, drawing.id);
        bus.emit("vports:active", paneId);
      }}
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes("application/x-amalgative-material")) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }
      }}
      onDrop={(e) => {
        const matId = e.dataTransfer?.getData("application/x-amalgative-material");
        if (!matId) return;
        e.preventDefault();
        dropMaterialRef.current?.(e.clientX, e.clientY, matId);
      }}
    >
      <div ref={hostRef} style={{ position: "absolute", inset: 0 }} />
      {isActive && (
        <div
          aria-label={t("view3d.aria.activeViewport")}
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            // Inset rather than a border, so the pane's own size never changes
            // when it becomes active — a layout that shifts under the pointer is
            // worse than no indicator at all.
            boxShadow: "inset 0 0 0 2px var(--accent, #a78bfa)",
          }}
        />
      )}
      {/* §16.13's SUB-SELECTION. Drawn under the gizmo, since the gizmo is what
          a drafter reaches for and the outline is what tells them what it will
          move. A face shows its OUTLINE rather than every facet edge inside it:
          a merged face drawn with its seams showing is the tessellation
          appearing in the one place the grouping exists to hide it. */}
      {subHighlight && (
        <svg className="gizmo" aria-hidden="true">
          {subHighlight.segments.map(([a, b], i) => (
            <line
              key={i}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke="var(--selection, #a78bfa)"
              strokeWidth={3}
              strokeLinecap="round"
            />
          ))}
          {subHighlight.points.map((p, i) => (
            <circle
              key={`v${i}`}
              cx={p.x}
              cy={p.y}
              r={4.5}
              fill="var(--selection, #a78bfa)"
              stroke="#fff"
              strokeWidth={1}
            />
          ))}
        </svg>
      )}
      {/* §16.13's gizmo. SVG chrome over the canvas, positioned from the same
          projector the hit-test uses — so what a drafter sees and what a click
          finds cannot disagree. `pointer-events: none`, because the pane's own
          pointer handlers own the drag: a handle that swallowed the event would
          need its own copy of the marquee and orbit logic. */}
      {gizmo && (
        <svg className="gizmo" aria-hidden="true">
          {/* §16.13's GRIP GIZMO: the ARMED handle is drawn heavier, so the
              constraint a drag is held to is visible before it moves. */}
          {gizmo.tips.map((tip, i) => (
            <line
              key={i}
              className={`gizmo-axis axis-${i}`}
              x1={gizmo.o.x}
              y1={gizmo.o.y}
              x2={tip.x}
              y2={tip.y}
              style={
                gizmo.grip?.armed.kind === "axis" && gizmo.grip.armed.axis === i
                  ? { strokeWidth: 5 }
                  : undefined
              }
            />
          ))}
          {gizmo.grip?.rings.map((ring, i) => (
            <polyline
              key={`r${i}`}
              className={`gizmo-axis axis-${i}`}
              points={ring.map((p) => `${p.x},${p.y}`).join(" ")}
              fill="none"
              style={
                gizmo.grip?.armed.kind === "axis" && gizmo.grip.armed.axis === i
                  ? { strokeWidth: 4 }
                  : undefined
              }
            />
          ))}
          {gizmo.tips.map((tip, i) =>
            // Arrows' tips for a move; a scale's CUBE at each tip.
            gizmo.grip?.kind === "scale" ? (
              <rect key={`t${i}`} className={`gizmo-plane axis-${i}`} x={tip.x - 5} y={tip.y - 5} width={10} height={10} />
            ) : (
              <circle key={`t${i}`} className={`gizmo-tip axis-${i}`} cx={tip.x} cy={tip.y} r={4} />
            ),
          )}
          {gizmo.corners.map((c, i) => (
            <rect
              key={`c${i}`}
              className={`gizmo-plane axis-${i}`}
              x={c.x - 5}
              y={c.y - 5}
              width={10}
              height={10}
              style={
                gizmo.grip?.armed.kind === "plane" && gizmo.grip.armed.normal === i
                  ? { strokeWidth: 3 }
                  : undefined
              }
            />
          ))}
          <circle
            className="gizmo-centre"
            cx={gizmo.o.x}
            cy={gizmo.o.y}
            r={gizmo.grip?.armed.kind === "free" ? 8 : 6}
          />
          <text className="gizmo-mode" x={gizmo.o.x + 10} y={gizmo.o.y - 10}>
            {GIZMO_MODE_LABEL[gizmo.grip?.kind ?? gizmoMode]}
          </text>
        </svg>
      )}
      {marqueeRect && (
        <div
          // A DOM rectangle rather than something drawn into the WebGL scene:
          // the marquee is CHROME, in screen space, and belongs in the same
          // layer the preset widget does. Drawing it in the 3D scene would mean
          // unprojecting a screen box onto some arbitrary depth plane.
          style={{
            position: "absolute",
            pointerEvents: "none",
            left: Math.min(marqueeRect.start.x, marqueeRect.current.x),
            top: Math.min(marqueeRect.start.y, marqueeRect.current.y),
            width: Math.abs(marqueeRect.current.x - marqueeRect.start.x),
            height: Math.abs(marqueeRect.current.y - marqueeRect.start.y),
            // §3.1's conventions unchanged, which is the point: left→right is a
            // solid-edged Window, right→left a dashed Crossing, and a drafter
            // must not have to relearn a gesture because the pane is 3D.
            border:
              marqueeRect.current.x < marqueeRect.start.x
                ? "1px dashed var(--selection, #a78bfa)"
                : "1px solid var(--selection, #a78bfa)",
            background:
              marqueeRect.current.x < marqueeRect.start.x
                ? "rgba(0,162,255,0.10)"
                : "rgba(0,162,255,0.06)",
          }}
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
            // ⚠ An ARRAY, not a template string. `label` is a `ReactNode`, so
            // this renders identically — and a `${...}${...}` puts the row in the
            // drafter-facing census tail, because the classifier cannot see
            // through a template that `item.label` is already keyed. This line
            // WAS in that tail; `Corner3D`'s menu was written the same way, hit
            // the ceiling, and the fix applies here for free.
            label: [item.checked ? "✓ " : "\u2002\u2002", item.label],
            disabled: item.disabled,
            separatorBefore: item.separatorBefore,
            onClick: () => {
              armOverride(item.kind);
              setSnapMenu(null);
            },
          }))}
        />
      )}
      {/* ⛔ fix/122: one box for both overlays, scaled from the top-right corner. */}
      <div
        data-view3d-overlays
        // ⚠ The box (and its z-index) is `.view3d-overlays-scaled` in tokens.css;
        //   only the scale itself is inline, because only it varies.
        className={overlayScale === 1 ? undefined : "view3d-overlays-scaled"}
        style={overlayScale === 1 ? { display: "contents" } : { transform: `scale(${overlayScale})` }}
      >
      {showsControls && showCubeControl && (
        <ViewCube
          view={cubeAngles}
          onView={(angles, label) => {
            bus.emit("view3d:glide", { ...angles, paneId });
            bus.emit("cli:output", { text: `${label}.`, kind: "info" });
          }}
          onOrbit={(dAzimuth, dElevation) =>
            bus.emit("view3d:orbit", { dAzimuth, dElevation, paneId })
          }
          home={cubeHome}
          onContextMenu={onNavContextMenu}
        />
      )}
      {showsControls && showListControl && (
      <div
        // fix/125: on the always-dark drawing — the canvas's text colour (tokens.css).
        className="view3d-presets"
        onContextMenu={onNavContextMenu}
        style={{
          position: "absolute",
          // Below the cube WHEN BOTH ARE UP, which is no longer the default
          // case: §16.5's cube is off for a fresh profile, so this widget is
          // ordinarily the only one here and sits at the top itself. The offset
          // is what keeps the two from overlapping for anyone who turns the cube
          // back on with VIEWCUBE, which is the whole reason it stays a ternary.
          top: showCubeControl ? 120 : 8,
          right: 8,
          display: "grid",
          gridTemplateColumns: "repeat(2, auto)",
          gap: 3,
          padding: 5,
          borderRadius: 5,
          background: "var(--hud-bg)",
          border: "1px solid var(--hud-border)",
          boxShadow: "var(--hud-shadow)",
          backdropFilter: "blur(6px)",
        }}
      >
        {presets.map((v) => (
          <button
            key={v}
            type="button"
            title={presetLabel(v)}
            onClick={() => bus.emit("view3d:preset", { view: v, paneId })}
            style={{
              font: "600 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace",
              padding: "3px 6px",
              borderRadius: 3,
              border: "1px solid transparent",
              background: "transparent",
              color: "var(--canvas-text)",
              cursor: "pointer",
              textAlign: "left",
            }}
          >
            {v.length <= 2 ? v.toUpperCase() : presetLabel(v)}
          </button>
        ))}
        {/* ⚠ Draft's own dropdown. This was the last native `<select>` in the
            app: the platform draws that popup and cannot theme it, so it opened
            as a light list over a dark 3D pane — the same defect the Properties
            bar's dropdowns were converted for. The grid placement lives on a
            wrapper because `Select` styles its own button. */}
        <div style={{ gridColumn: "1 / -1", marginTop: 2, display: "flex", flexDirection: "column", gap: 3 }}>
          <Select
            ariaLabel={t("view3d.aria.visualStyle")}
            title={t("view3d.tip.visualStyle")}
            className="vs-sel"
            value={visualStyle}
            options={VISUAL_STYLES.map((s) => ({ value: s, label: visualStyleLabel(s) }))}
            onChange={(v: string) => {
              // Through VS's own setter, naming THIS pane. This used to repeat
              // both of its lines with a comment saying "the same signal VS
              // sends", which is an admission of being a copy — and a copy of
              // the setter is exactly what left a restored view showing Shaded
              // over a wireframe once.
              applyVisualStyle(v as VisualStyle, paneId);
            }}
          />
          <Select
            ariaLabel={t("view3d.aria.lightingPreset")}
            title={t("view3d.tip.lightingPreset")}
            className="vs-sel"
            value={lightingPreset}
            options={LIGHTING_PRESET_IDS.map((id) => ({ value: id, label: lightingPresetLabel(id) }))}
            onChange={(v: string) => {
              const id = v as LightingPresetId;
              applyLightingPreset(id);
              useSettingsStore.getState().setDrafting({ lightingPreset: id });
            }}
          />
          <div style={{ display: "flex", gap: 3 }}>
            <button
              type="button"
              data-testid="view3d-ao-btn"
              title={t("view3d.tip.ao")}
              aria-pressed={aoEnabled}
              onClick={() => updateLightingState({ aoEnabled: !aoEnabled })}
              style={{
                flex: "0 0 auto",
                font: "600 10px/1.2 ui-sans-serif, system-ui, sans-serif",
                padding: "3px 6px",
                borderRadius: 4,
                border: aoEnabled ? "1px solid var(--accent)" : "1px solid var(--border)",
                background: aoEnabled ? "var(--accent)" : "var(--hud-control-bg)",
                color: aoEnabled ? "#ffffff" : "var(--canvas-text)",
                cursor: "pointer",
              }}
            >
              {t("view3d.btn.ao")}
            </button>
            <Select
              ariaLabel={t("view3d.aria.shadowRes")}
              className="vs-sel"
              value={String(shadowMapSize)}
              options={SHADOW_MAP_SIZES.map((sz) => ({ value: String(sz), label: `${sz}px` }))}
              onChange={(v: string) => updateLightingState({ shadowMapSize: Number(v) as ShadowMapSize })}
            />
          </div>
          <button
            type="button"
            data-testid="view3d-walk-btn"
            title={t("view3d.tip.walkthrough")}
            onClick={() => walkApiRef.current?.toggle()}
            style={{
              font: "600 11px/1.2 ui-sans-serif, system-ui, sans-serif",
              padding: "4px 6px",
              borderRadius: 4,
              border: walkHud.active ? "1px solid var(--accent)" : "1px solid var(--border)",
              background: walkHud.active ? "var(--accent)" : "var(--hud-control-bg)",
              color: walkHud.active ? "#ffffff" : "var(--canvas-text)",
              cursor: "pointer",
            }}
          >
            {walkHud.active ? t("view3d.btn.exitWalk") : t("view3d.btn.walk")}
          </button>
        </div>
      </div>
      )}
      {showsControls && !showListControl && (
        <div
          className="view3d-style-only"
          onContextMenu={onNavContextMenu}
          style={{
            position: "absolute",
            top: 120,
            right: 8,
            padding: 5,
            minWidth: 102,
            borderRadius: 5,
            background: "var(--hud-bg)",
            border: "1px solid var(--hud-border)",
            boxShadow: "var(--hud-shadow)",
            backdropFilter: "blur(6px)",
            display: "flex",
            flexDirection: "column",
            gap: 3,
          }}
        >
          <Select
            ariaLabel={t("view3d.aria.visualStyle")}
            title={t("view3d.tip.visualStyle")}
            className="vs-sel"
            value={visualStyle}
            options={VISUAL_STYLES.map((s) => ({ value: s, label: visualStyleLabel(s) }))}
            onChange={(v: string) => applyVisualStyle(v as VisualStyle, paneId)}
          />
          <Select
            ariaLabel={t("view3d.aria.lightingPreset")}
            title={t("view3d.tip.lightingPreset")}
            className="vs-sel"
            value={lightingPreset}
            options={LIGHTING_PRESET_IDS.map((id) => ({ value: id, label: lightingPresetLabel(id) }))}
            onChange={(v: string) => {
              const id = v as LightingPresetId;
              applyLightingPreset(id);
              useSettingsStore.getState().setDrafting({ lightingPreset: id });
            }}
          />
          <div style={{ display: "flex", gap: 3 }}>
            <button
              type="button"
              data-testid="view3d-ao-btn"
              title={t("view3d.tip.ao")}
              aria-pressed={aoEnabled}
              onClick={() => updateLightingState({ aoEnabled: !aoEnabled })}
              style={{
                flex: "0 0 auto",
                font: "600 10px/1.2 ui-sans-serif, system-ui, sans-serif",
                padding: "3px 6px",
                borderRadius: 4,
                border: aoEnabled ? "1px solid var(--accent)" : "1px solid var(--border)",
                background: aoEnabled ? "var(--accent)" : "var(--hud-control-bg)",
                color: aoEnabled ? "#ffffff" : "var(--canvas-text)",
                cursor: "pointer",
              }}
            >
              {t("view3d.btn.ao")}
            </button>
            <Select
              ariaLabel={t("view3d.aria.shadowRes")}
              className="vs-sel"
              value={String(shadowMapSize)}
              options={SHADOW_MAP_SIZES.map((sz) => ({ value: String(sz), label: `${sz}px` }))}
              onChange={(v: string) => updateLightingState({ shadowMapSize: Number(v) as ShadowMapSize })}
            />
          </div>
          <button
            type="button"
            data-testid="view3d-walk-btn"
            title={t("view3d.tip.walkthrough")}
            onClick={() => walkApiRef.current?.toggle()}
            style={{
              font: "600 11px/1.2 ui-sans-serif, system-ui, sans-serif",
              padding: "4px 6px",
              borderRadius: 4,
              border: walkHud.active ? "1px solid var(--accent)" : "1px solid var(--border)",
              background: walkHud.active ? "var(--accent)" : "var(--hud-control-bg)",
              color: walkHud.active ? "#ffffff" : "var(--canvas-text)",
              cursor: "pointer",
            }}
          >
            {walkHud.active ? t("view3d.btn.exitWalk") : t("view3d.btn.walk")}
          </button>
        </div>
      )}
      {walkHud.active && (
        <div
          data-testid="view3d-walk-hud"
          style={{
            position: "absolute",
            bottom: 12,
            left: "50%",
            transform: "translateX(-50%)",
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "6px 10px",
            borderRadius: 8,
            background: "var(--hud-bg)",
            border: "1px solid var(--hud-border)",
            boxShadow: "var(--hud-shadow)",
            backdropFilter: "blur(8px)",
            color: "var(--canvas-text)",
            fontSize: 11,
            whiteSpace: "nowrap",
          }}
        >
          <strong>{t("walkthrough.hud.title")}</strong>
          <button
            type="button"
            onClick={() => walkApiRef.current?.setMode(walkHud.mode === "walk" ? "fly" : "walk")}
            style={{
              padding: "2px 7px",
              borderRadius: 4,
              border: "1px solid var(--border)",
              background: "var(--hud-control-bg)",
              color: "var(--canvas-text)",
              cursor: "pointer",
              fontSize: 11,
            }}
          >
            {walkHud.mode === "walk" ? t("walkthrough.hud.modeWalk") : t("walkthrough.hud.modeFly")}
          </button>
          {walkHud.mode === "walk" && (
            <button
              type="button"
              onClick={() => walkApiRef.current?.toggleCollision()}
              style={{
                padding: "2px 7px",
                borderRadius: 4,
                border: "1px solid var(--border)",
                background: walkHud.collision ? "color-mix(in srgb, var(--accent) 20%, transparent)" : "var(--hud-control-bg)",
                color: "var(--canvas-text)",
                cursor: "pointer",
                fontSize: 11,
              }}
            >
              {walkHud.collision ? t("walkthrough.hud.collisionOn") : t("walkthrough.hud.collisionOff")}
            </button>
          )}
          <span style={{ opacity: 0.85 }}>{t("walkthrough.hud.speed", { speed: String(walkHud.speedMps) })}</span>
          {walkHud.levels.length > 1 && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
              {walkHud.levels.slice(0, 5).map((lvl) => (
                <button
                  key={lvl.id}
                  type="button"
                  data-testid={"view3d-walk-level-" + lvl.id}
                  onClick={() => walkApiRef.current?.jumpLevel(lvl.elevation)}
                  style={{
                    padding: "2px 6px",
                    borderRadius: 4,
                    border: "1px solid var(--border)",
                    background: "var(--hud-control-bg)",
                    color: "var(--canvas-text)",
                    cursor: "pointer",
                    fontSize: 10.5,
                  }}
                >
                  {lvl.name}
                </button>
              ))}
            </span>
          )}
          <button
            type="button"
            data-testid="view3d-walk-shot-btn"
            onClick={() => walkApiRef.current?.captureShot()}
            style={{
              padding: "2px 7px",
              borderRadius: 4,
              border: "1px solid var(--border)",
              background: "var(--hud-control-bg)",
              color: "var(--canvas-text)",
              cursor: "pointer",
              fontSize: 11,
            }}
          >
            {t("walkthrough.hud.shot")}
          </button>
          <button
            type="button"
            data-testid="view3d-walk-rec-btn"
            onClick={() => walkApiRef.current?.toggleRecord()}
            style={{
              padding: "2px 7px",
              borderRadius: 4,
              border: walkHud.recording ? "1px solid #ef4444" : "1px solid var(--border)",
              background: walkHud.recording ? "rgba(239,68,68,0.22)" : "var(--hud-control-bg)",
              color: "var(--canvas-text)",
              cursor: "pointer",
              fontSize: 11,
            }}
          >
            {walkHud.recording
              ? t("walkthrough.hud.stopRec", { count: String(walkHud.recordedCount) })
              : t("walkthrough.hud.record")}
          </button>
          <button
            type="button"
            data-testid="view3d-walk-play-btn"
            onClick={() => walkApiRef.current?.togglePlay()}
            style={{
              padding: "2px 7px",
              borderRadius: 4,
              border: walkHud.playing ? "1px solid var(--accent)" : "1px solid var(--border)",
              background: walkHud.playing ? "color-mix(in srgb, var(--accent) 22%, transparent)" : "var(--hud-control-bg)",
              color: "var(--canvas-text)",
              cursor: "pointer",
              fontSize: 11,
            }}
          >
            {walkHud.playing ? t("walkthrough.hud.stopPlay") : t("walkthrough.hud.play")}
          </button>
          <button
            type="button"
            data-testid="view3d-walk-export-btn"
            onClick={() => void walkApiRef.current?.exportFrames().catch(() => {})}
            style={{
              padding: "2px 7px",
              borderRadius: 4,
              border: "1px solid var(--border)",
              background: "var(--hud-control-bg)",
              color: "var(--canvas-text)",
              cursor: "pointer",
              fontSize: 11,
            }}
          >
            {t("walkthrough.hud.export")}
          </button>
          <button
            type="button"
            data-testid="view3d-walk-settings-btn"
            aria-expanded={walkSettingsOpen}
            onClick={() =>
              setWalkSettingsOpen((v) => {
                const next = !v;
                if (next) walkApiRef.current?.syncKeyframes();
                return next;
              })
            }
            style={{
              padding: "2px 7px",
              borderRadius: 4,
              border: walkSettingsOpen ? "1px solid var(--accent)" : "1px solid var(--border)",
              background: "var(--hud-control-bg)",
              color: "var(--canvas-text)",
              cursor: "pointer",
              fontSize: 11,
            }}
          >
            {t("walkthrough.hud.settings")}
          </button>
          <button
            type="button"
            data-testid="view3d-walk-lowpower-btn"
            aria-pressed={perfModeSetting === "lowPower"}
            onClick={() =>
              useSettingsStore.getState().setDrafting({
                performanceMode: perfModeSetting === "lowPower" ? "auto" : "lowPower",
              })
            }
            style={{
              padding: "2px 7px",
              borderRadius: 4,
              border: perfModeSetting === "lowPower" ? "1px solid var(--accent)" : "1px solid var(--border)",
              background:
                perfModeSetting === "lowPower"
                  ? "color-mix(in srgb, var(--accent) 20%, transparent)"
                  : "var(--hud-control-bg)",
              color: "var(--canvas-text)",
              cursor: "pointer",
              fontSize: 11,
            }}
          >
            {t("3d.perfMode.lowPower")}
          </button>
          <span
            data-testid="view3d-walk-controller"
            style={{
              padding: "1px 6px",
              borderRadius: 4,
              background: walkHud.gamepadLabel ? "rgba(34,197,94,0.18)" : "rgba(148,163,184,0.16)",
              color: "var(--canvas-text)",
            }}
          >
            {walkHud.gamepadLabel
              ? t("walkthrough.hud.gamepad", { name: walkHud.gamepadLabel })
              : t("walkthrough.hud.wasdHint")}
          </span>
          <button
            type="button"
            onClick={() => walkApiRef.current?.stop()}
            style={{
              padding: "2px 7px",
              borderRadius: 4,
              border: "1px solid var(--border)",
              background: "var(--hud-control-bg)",
              color: "var(--canvas-text)",
              cursor: "pointer",
              fontSize: 11,
            }}
          >
            {t("walkthrough.hud.exit")}
          </button>
        </div>
      )}
      {walkHud.active && walkSettingsOpen && (
        <div
          data-testid="view3d-walk-settings-popover"
          style={{
            position: "absolute",
            bottom: 52,
            left: "50%",
            transform: "translateX(-50%)",
            display: "flex",
            flexDirection: "column",
            gap: 6,
            padding: "8px 12px",
            borderRadius: 8,
            background: "var(--hud-bg)",
            border: "1px solid var(--hud-border)",
            boxShadow: "var(--hud-shadow)",
            backdropFilter: "blur(8px)",
            color: "var(--canvas-text)",
            fontSize: 11,
            minWidth: 230,
          }}
        >
          <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span>{t("walkthrough.settings.speed", { value: walkSettings.speedMultiplier.toFixed(1) })}</span>
            <input
              type="range"
              min={0.5}
              max={3}
              step={0.1}
              value={walkSettings.speedMultiplier}
              onChange={(e) => setWalkSettings((s) => ({ ...s, speedMultiplier: Number(e.target.value) }))}
            />
          </label>
          <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span>{t("walkthrough.settings.sensitivity", { value: walkSettings.lookSensitivity.toFixed(1) })}</span>
            <input
              type="range"
              min={0.5}
              max={2.5}
              step={0.1}
              value={walkSettings.lookSensitivity}
              onChange={(e) => setWalkSettings((s) => ({ ...s, lookSensitivity: Number(e.target.value) }))}
            />
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={walkSettings.invertY}
              onChange={(e) => setWalkSettings((s) => ({ ...s, invertY: e.target.checked }))}
            />
            <span>{t("walkthrough.settings.invertY")}</span>
          </label>
          <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span>{t("walkthrough.settings.deadzone", { value: walkSettings.deadzone.toFixed(2) })}</span>
            <input
              type="range"
              min={0.04}
              max={0.35}
              step={0.01}
              value={walkSettings.deadzone}
              onChange={(e) => setWalkSettings((s) => ({ ...s, deadzone: Number(e.target.value) }))}
            />
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={walkSettings.rumbleEnabled}
              onChange={(e) => setWalkSettings((s) => ({ ...s, rumbleEnabled: e.target.checked }))}
            />
            <span>{t("walkthrough.settings.rumble")}</span>
          </label>
          <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span>{t("walkthrough.settings.playbackMode")}</span>
            <Select
              ariaLabel={t("walkthrough.settings.playbackMode")}
              value={walkSettings.playbackMode}
              options={[
                { value: "once", label: t("walkthrough.settings.modeOnce") },
                { value: "loop", label: t("walkthrough.settings.modeLoop") },
                { value: "pingpong", label: t("walkthrough.settings.modePingPong") },
              ]}
              onChange={(v: string) => setWalkSettings((s) => ({ ...s, playbackMode: v as WalkPlaybackMode }))}
            />
          </label>
          {walkKeyframes.length > 0 && (
            <div
              data-testid="view3d-walk-keyframes"
              style={{ borderTop: "1px solid var(--border)", paddingTop: 4, maxHeight: 110, overflowY: "auto", display: "flex", flexDirection: "column", gap: 3 }}
            >
              <div style={{ fontSize: 10, fontWeight: 600, opacity: 0.85 }}>
                {t("walkthrough.settings.keyframes", { count: String(walkKeyframes.length) })}
              </div>
              {walkKeyframes.slice(0, 12).map((kf, idx) => (
                <div key={kf.id} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10 }}>
                  <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{kf.name}</span>
                  <input
                    type="number"
                    min={0.3}
                    max={20}
                    step={0.5}
                    value={kf.durationSec}
                    onChange={(e) => {
                      const d = Math.max(0.3, Math.min(20, Number(e.target.value) || 2.2));
                      walkDurationsRef.current[kf.id] = d;
                      setWalkKeyframes((prev) => prev.map((it) => (it.id === kf.id ? { ...it, durationSec: d } : it)));
                    }}
                    style={{ width: 42, fontSize: 10, padding: "1px 3px" }}
                  />
                  <button type="button" onClick={() => walkApiRef.current?.moveKeyframe(idx, -1)} style={{ fontSize: 9, padding: "0 3px", cursor: "pointer" }}>↑</button>
                  <button type="button" onClick={() => walkApiRef.current?.moveKeyframe(idx, 1)} style={{ fontSize: 9, padding: "0 3px", cursor: "pointer" }}>↓</button>
                  <button type="button" onClick={() => walkApiRef.current?.removeKeyframe(idx)} style={{ fontSize: 9, padding: "0 3px", cursor: "pointer" }}>×</button>
                </div>
              ))}
            </div>
          )}
          <div style={{ fontSize: 10, opacity: 0.78, borderTop: "1px solid var(--border)", paddingTop: 4 }}>
            {t("walkthrough.settings.legend")}
          </div>
        </div>
      )}
      {walkHud.active && (
        <svg
          data-testid="view3d-walk-minimap"
          width={112}
          height={112}
          viewBox="0 0 100 100"
          style={{
            position: "absolute",
            bottom: perfBadge && (perfModeSetting !== "auto" || walkHud.active) ? 40 : 12,
            left: 12,
            borderRadius: 6,
            background: "var(--hud-bg)",
            border: "1px solid var(--hud-border)",
            boxShadow: "var(--hud-shadow)",
            pointerEvents: "none",
          }}
        >
          {walkHud.minimapRects.map((r, i) => (
            <rect
              key={i}
              x={r.x * 100}
              y={r.y * 100}
              width={r.w * 100}
              height={r.h * 100}
              fill="rgba(148,163,184,0.38)"
            />
          ))}
          {walkHud.clashRects.map((r, i) => (
            <circle
              key={"c" + String(i)}
              cx={(r.x + r.w / 2) * 100}
              cy={(r.y + r.h / 2) * 100}
              r={2.8}
              fill="#ef4444"
              fillOpacity={0.9}
            />
          ))}
          {(() => {
            const cx = walkHud.minimapPose.nx * 100;
            const cy = walkHud.minimapPose.ny * 100;
            const h = walkHud.minimapPose.headingRad;
            const len = 14;
            const tx = cx + Math.sin(h) * len;
            const ty = cy - Math.cos(h) * len;
            const lx = cx + Math.sin(h - 0.55) * (len * 0.7);
            const ly = cy - Math.cos(h - 0.55) * (len * 0.7);
            const rx = cx + Math.sin(h + 0.55) * (len * 0.7);
            const ry = cy - Math.cos(h + 0.55) * (len * 0.7);
            return (
              <>
                <polygon
                  points={`${cx},${cy} ${lx},${ly} ${tx},${ty} ${rx},${ry}`}
                  fill="color-mix(in srgb, var(--accent) 40%, transparent)"
                />
                <circle cx={cx} cy={cy} r={3.2} fill="var(--accent)" />
              </>
            );
          })()}
        </svg>
      )}
      {perfBadge && (perfModeSetting !== "auto" || walkHud.active) && (
        <div
          data-testid="view3d-perf-badge"
          style={{
            position: "absolute",
            bottom: 12,
            left: 12,
            padding: "2px 7px",
            borderRadius: 5,
            background: "var(--hud-bg)",
            border: "1px solid var(--hud-border)",
            boxShadow: "var(--hud-shadow)",
            color: "var(--canvas-text)",
            font: "600 10.5px/1.3 ui-monospace, SFMono-Regular, Menlo, monospace",
            pointerEvents: "none",
          }}
        >
          {t("view3d.perfBadge", {
            fps: String(perfBadge.fps),
            calls: String(perfBadge.drawCalls),
          })}
        </div>
      )}
      {showLowPowerHint && perfModeSetting === "auto" && (
        <div
          data-testid="view3d-lowpower-hint"
          style={{
            position: "absolute",
            top: 12,
            left: 12,
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "5px 10px",
            borderRadius: 6,
            background: "var(--hud-bg)",
            border: "1px solid #d97706",
            boxShadow: "var(--hud-shadow)",
            color: "var(--canvas-text)",
            fontSize: 11,
          }}
        >
          <span>{t("view3d.lowPowerHint.text")}</span>
          <button
            type="button"
            data-testid="view3d-lowpower-enable"
            onClick={() => {
              useSettingsStore.getState().setDrafting({ performanceMode: "lowPower" });
              setShowLowPowerHint(false);
            }}
            style={{
              padding: "2px 7px",
              borderRadius: 4,
              border: "1px solid var(--accent)",
              background: "var(--accent)",
              color: "#ffffff",
              cursor: "pointer",
              fontSize: 10.5,
            }}
          >
            {t("view3d.lowPowerHint.enable")}
          </button>
          <button
            type="button"
            onClick={() => {
              fpsMonitorRef.current.dismiss();
              setShowLowPowerHint(false);
            }}
            style={{
              padding: "2px 6px",
              borderRadius: 4,
              border: "1px solid var(--border)",
              background: "var(--hud-control-bg)",
              color: "var(--canvas-text)",
              cursor: "pointer",
              fontSize: 10.5,
            }}
          >
            {t("view3d.lowPowerHint.dismiss")}
          </button>
        </div>
      )}
      {documentKindOf(drawing) === "ambd" &&
        drawing.selected.size > 0 &&
        (() => {
          const hooks = getBimCanvasHooks();
          const badge = hooks?.getSelectedBimBadge?.(drawing, drawing.selected);
          if (!badge) return null;
          const flips = hooks?.getSelectedBimOpeningFlip?.(drawing, drawing.selected) ?? null;
          return (
            <div
              data-testid="view3d-bim-badge"
              style={{
                position: "absolute",
                bottom: perfBadge && (perfModeSetting !== "auto" || walkHud.active) ? 40 : 10,
                left: 10,
                display: "flex",
                alignItems: "center",
                gap: 6,
                padding: "4px 9px",
                borderRadius: 5,
                background: "var(--hud-bg)",
                border: "1px solid var(--accent)",
                color: "var(--hud-text)",
                boxShadow: "var(--hud-shadow)",
                fontSize: 11,
                fontFamily: '"IBM Plex Mono", ui-monospace, monospace',
                pointerEvents: flips ? "auto" : "none",
              }}
            >
              <span>{badge}</span>
              {flips && (
                <>
                  <button
                    type="button"
                    data-testid="view3d-bim-flip-hand"
                    onClick={flips.flipHand}
                    style={{
                      padding: "1px 6px",
                      borderRadius: 3,
                      border: "1px solid var(--border)",
                      background: "var(--hud-control-bg)",
                      color: "var(--canvas-text)",
                      fontSize: 10,
                      cursor: "pointer",
                    }}
                  >
                    {t("bim.bulk.flipHand")}
                  </button>
                  <button
                    type="button"
                    data-testid="view3d-bim-flip-facing"
                    onClick={flips.flipFacing}
                    style={{
                      padding: "1px 6px",
                      borderRadius: 3,
                      border: "1px solid var(--border)",
                      background: "var(--hud-control-bg)",
                      color: "var(--canvas-text)",
                      fontSize: 10,
                      cursor: "pointer",
                    }}
                  >
                    {t("bim.bulk.flipFacing")}
                  </button>
                </>
              )}
            </div>
          );
        })()}
      <ParametricHudOverlay drawing={drawing} session={session} rightOffset={132} />
      {vpMenu && (
        <ContextMenu
          hideTail
          x={vpMenu.x}
          y={vpMenu.y}
          onClose={() => setVpMenu(null)}
          items={[
            {
              label: t("vpMenu.sunVisual"),
              onClick: () => {
                setVpMenu(null);
                bus.emit("dialog:sunVisual", undefined);
              },
            },
            {
              label: t("vpMenu.visualStyle"),
              separatorBefore: true,
              onClick: () => {},
              choices: VISUAL_STYLES.map((s) => ({
                label: visualStyleLabel(s),
                checked: visualStyle === s,
                onClick: () => {
                  applyVisualStyle(s, paneId);
                  bus.emit("theme:changed", undefined);
                },
              })),
            },
            {
              label: t("vpMenu.projection"),
              onClick: () => {},
              choices: [
                {
                  label: t("vpMenu.orthographic"),
                  checked: getLightingState().projection === "orthographic",
                  onClick: () => updateLightingState({ projection: "orthographic" }),
                },
                {
                  label: t("vpMenu.perspective"),
                  checked: getLightingState().projection === "perspective",
                  onClick: () => updateLightingState({ projection: "perspective" }),
                },
              ],
            },
            {
              label: t("vpMenu.presetViews"),
              separatorBefore: true,
              onClick: () => {},
              choices: (["top", "front", "right", "se", "sw"] as const).map((pv) => ({
                label: presetLabel(pv),
                checked: false,
                onClick: () => bus.emit("view3d:preset", { view: pv, paneId }),
              })),
            },
            {
              label: t("vpMenu.toggleGrid3d"),
              separatorBefore: true,
              onClick: () => {
                const st = useSettingsStore.getState();
                st.setDrafting({ grid3dVisible: !st.drafting.grid3dVisible });
                bus.emit("theme:changed", undefined);
                setVpMenu(null);
              },
            },
            {
              label: t("vpMenu.toggleAxes"),
              onClick: () => {
                const st = useSettingsStore.getState();
                st.setDrafting({ axesVisible: !st.drafting.axesVisible });
                bus.emit("theme:changed", undefined);
                setVpMenu(null);
              },
            },
            {
              label: t("vpMenu.viewportColors"),
              separatorBefore: true,
              onClick: () => {
                setVpMenu(null);
                bus.emit("settings:open", { group: "Interface" });
              },
            },
            ...(drawing.selected.size > 0
              ? [
                  ...(documentKindOf(drawing) === "ambd"
                    ? (getBimCanvasHooks()?.getBimContextActions?.(drawing, drawing.selected, session) ?? []).map(
                        (act) => ({
                          label: act.label,
                          separatorBefore: act.separatorBefore,
                          onClick: () => {
                            setVpMenu(null);
                            act.run();
                          },
                        }),
                      )
                    : []),
                  {
                    label: t("vpMenu.assignNodeGraph"),
                    separatorBefore: true,
                    onClick: () => {
                      setVpMenu(null);
                      void assignSelectionToNodeGraph(drawing, session).catch(() => {});
                    },
                  },
                  ...([...drawing.selected].some((id) => {
                    const ent = drawing.get(id);
                    return ent && !ent.generatedBy;
                  })
                    ? [
                        {
                          label: t("vpMenu.parameterizeSelection"),
                          onClick: () => {
                            setVpMenu(null);
                            void runGesture(session, nodeParameterizeCommand, []).catch(() => {});
                          },
                        },
                      ]
                    : []),
                  ...(documentKindOf(drawing) !== "ambd"
                    ? [
                        ...getBlockSelectionContextActions(drawing, session).map((act) => ({
                          label: act.label,
                          separatorBefore: act.separatorBefore,
                          onClick: () => {
                            setVpMenu(null);
                            act.onClick();
                          },
                        })),
                        {
                          label: t("bim.familyCanvas.exportSelectionBtn"),
                          onClick: () => {
                            setVpMenu(null);
                            void exportSelectionAsAmfam(drawing).catch(() => {});
                          },
                        },
                      ]
                    : []),
                ]
              : []),
          ]}
        />
      )}
      {navMenu && (
        <ContextMenu
          x={navMenu.x}
          y={navMenu.y}
          onClose={() => setNavMenu(null)}
          items={[
            {
              label: t("view3d.nav.menuLabel"),
              onClick: () => {},
              choices: [
                {
                  label: t("3d.navMode.list"),
                  checked: navMode === "list",
                  onClick: () => useSettingsStore.getState().setDrafting({ view3dNavMode: "list" }),
                },
                {
                  label: t("3d.navMode.cube"),
                  checked: navMode === "cube",
                  onClick: () => useSettingsStore.getState().setDrafting({ view3dNavMode: "cube" }),
                },
                {
                  label: t("3d.navMode.both"),
                  checked: navMode === "both",
                  onClick: () => useSettingsStore.getState().setDrafting({ view3dNavMode: "both" }),
                },
              ],
            },
          ]}
        />
      )}
      </div>
    </div>
  );
}
