// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { View3D } from "./View3D";
import { Corner3D } from "./Corner3D";
import { t } from "../i18n/t";
import { CommandSession } from "../commands/session";
import { viewPresetCommand } from "../commands/view/viewPreset";
import { planCommand } from "../commands/view/planCommand";
import { orbitCommand } from "../commands/view/orbitCommand";
import { ucsCommand } from "../commands/view/ucsCommand";
import { visualStyleCommand } from "../commands/view/visualStyleCommands";
import type { CommandDef } from "../commands/types";
import { Drawing } from "../engine/scene/drawing";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import { bus } from "../ipc/bus";
import { useSettingsStore } from "../state/settingsStore";
import {
  addDocument,
  resetDocuments,
  setActiveDocument,
  type DraftDocument,
} from "../state/documents";
import {
  currentCamera,
  currentView,
  paneCamera,
  resetCurrentView,
  setActivePane,
  type ViewCamera,
} from "../engine/render3d/currentView";
import { paneStyle, resetPaneStyles, styleTarget } from "../engine/render3d/paneStyle";
import { PRESET_VIEWS, viewDirection } from "../engine/render3d/views";

/**
 * ⛔⛔ **A HIDDEN TAB'S 3D PANES TURNED WITH THE TAB IN FRONT** — the 3D sibling
 * of `hiddenTabViews.test.tsx`, reported by that fix's agent and fixed here
 * (2026-10-03).
 *
 * Every mounted `View3D` answered `view3d:preset`, `view:restore`,
 * `view3d:glide` and `view3d:orbit`. A preset or glide with no pane id means
 * "every 3D pane" by design (§16.18), and `view:restore` had no filter at all —
 * so `VIEW Front`, a named view, PLAN or `ORBIT Level` in one tab re-aimed the
 * document panes and corner views of every other open drawing. dockview keeps a
 * background tab's pane MOUNTED, so they were all listening.
 *
 * ⛔ **And the camera is SAVED** — not by the pane, but by `VIEW Save`, which
 * records `currentCamera()` into the drawing's named views, which go into its
 * file. The active 3D pane stayed active after its tab went to the back, so a
 * view saved in the tab in front recorded a camera of a drawing in ANOTHER tab.
 *
 * ⚠⚠ **This mounts the real `View3D`, because the defect was in the WIRING**
 * (`testingIngredientsNotWiring`): the gate alone is tested in
 * `paneViewGate.test.ts`, and the source guard there holds every camera
 * listener in this component to it.
 *
 * The rig, and why each stub is the minimum:
 * - **WebGLRenderer** — jsdom has no WebGL. A stand-in with a canvas and no-op
 *   drawing; the pane's CAMERA is plain arithmetic on `Orbit` and is what is
 *   under test, read back through `paneCamera` — what the pane publishes.
 * - **ResizeObserver** — absent from jsdom, and never fired: a 3D camera is
 *   world quantities, so nothing here depends on a size.
 * - **getContext** — null, as jsdom's is; the chrome layer then draws nothing.
 * - **requestAnimationFrame** — never runs; `viewTransitionMs` is 0, so a
 *   restore lands at once, the jump §16.4 makes legal.
 */

vi.mock("three", async (importOriginal) => {
  const real = await importOriginal<typeof import("three")>();
  class WebGLRenderer {
    domElement = document.createElement("canvas");
    setPixelRatio() {}
    setSize() {}
    setClearColor() {}
    render() {}
    dispose() {}
    getPixelRatio() {
      return 1;
    }
  }
  return { ...real, WebGLRenderer };
});

type Pane = { frame: HTMLDivElement; root: Root };
let mounted: Pane[] = [];

const realRaf = window.requestAnimationFrame;
const realCaf = window.cancelAnimationFrame;
const realRO = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
const realGetContext = HTMLCanvasElement.prototype.getContext;
let transitionMs = 0;

beforeAll(() => {
  window.requestAnimationFrame = () => 1;
  window.cancelAnimationFrame = () => {};
  // jsdom has no 2D context either, and says so once per paint; the pane already
  // copes with null (the chrome layer simply does not draw).
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  transitionMs = useSettingsStore.getState().drafting.viewTransitionMs;
  useSettingsStore.getState().setDrafting({ viewTransitionMs: 0 });
});

afterAll(() => {
  window.requestAnimationFrame = realRaf;
  window.cancelAnimationFrame = realCaf;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = realRO;
  HTMLCanvasElement.prototype.getContext = realGetContext;
  useSettingsStore.getState().setDrafting({ viewTransitionMs: transitionMs });
});

/** A document whose geometry is far from the other's, so a target says whose it is. */
const documentWith = (id: string, from: [number, number], to: [number, number]): DraftDocument => {
  const drawing = new Drawing(id, id);
  drawing.add(makeLine(drawing.nextId(), pt(...from), pt(...to), drawing.activeLayer));
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  } as never);
  return { drawing, session };
};

/** Mount a 3D pane for `doc` under `paneId`, as `App` and `Corner3D` do. */
const mount3d = (doc: DraftDocument, paneId: string): void => {
  const frame = document.createElement("div");
  document.body.appendChild(frame);
  const root = createRoot(frame);
  act(() => root.render(<View3D drawing={doc.drawing} session={doc.session} paneId={paneId} />));
  mounted.push({ frame, root });
};

const cam = (paneId: string): ViewCamera => {
  const c = paneCamera(paneId);
  if (!c) throw new Error(`${paneId} published no camera — the rig is blind`);
  return c;
};

const DOORS_3D = "drawing3d:doors";
const DOORS_CORNER = "corner3d:doors";
const HATCH_3D = "drawing3d:hatch-plan";

let doors: DraftDocument;
let hatch: DraftDocument;

beforeEach(() => {
  resetDocuments();
  resetCurrentView();
  resetPaneStyles();
  doors = documentWith("doors", [1000, 1000], [1040, 1030]);
  hatch = documentWith("hatch-plan", [-5000, 2000], [-3800, 2900]);
  // doors in 3D with its corner view open; hatch-plan in 3D, in front.
  addDocument(doors);
  mount3d(doors, DOORS_3D);
  mount3d(doors, DOORS_CORNER);
  addDocument(hatch);
  mount3d(hatch, HATCH_3D);
  act(() => setActiveDocument("hatch-plan"));
});

afterEach(() => {
  for (const p of mounted) {
    act(() => p.root.unmount());
    p.frame.remove();
  }
  mounted = [];
  resetDocuments();
});

describe("a 3D view command reaches only the ACTIVE drawing's panes", () => {
  it("the rig sees the panes: each framed its own drawing", () => {
    // The control: without it every "unchanged" below could be a pane that
    // never published at all, or two that published the same thing.
    expect(cam(DOORS_3D).target.x).toBeCloseTo(1020, 6);
    expect(cam(DOORS_CORNER).target.x).toBeCloseTo(1020, 6);
    expect(cam(HATCH_3D).target.x).toBeCloseTo(-4400, 6);
  });

  it("VIEW Front in one tab leaves another drawing's panes where they were", () => {
    const doorsBefore = cam(DOORS_3D);
    const cornerBefore = cam(DOORS_CORNER);
    act(() => bus.emit("view3d:preset", { view: "front" }));
    expect(cam(HATCH_3D).azimuth).toBeCloseTo(PRESET_VIEWS.front.azimuth, 9);
    expect(cam(HATCH_3D).elevation).toBeCloseTo(PRESET_VIEWS.front.elevation, 9);
    // ⛔ Was: both of doors' panes turned to face front as well.
    expect(cam(DOORS_3D)).toEqual(doorsBefore);
    expect(cam(DOORS_CORNER)).toEqual(cornerBefore);
  });

  it("a preset with no pane id still turns EVERY 3D pane of the drawing it was typed into", () => {
    act(() => setActiveDocument("doors"));
    const hatchBefore = cam(HATCH_3D);
    act(() => bus.emit("view3d:preset", { view: "right" }));
    for (const id of [DOORS_3D, DOORS_CORNER]) {
      expect(cam(id).azimuth, id).toBeCloseTo(PRESET_VIEWS.right.azimuth, 9);
      expect(cam(id).elevation, id).toBeCloseTo(PRESET_VIEWS.right.elevation, 9);
    }
    expect(cam(HATCH_3D)).toEqual(hatchBefore);
  });

  it("a preset clicked in one pane still turns only that pane", () => {
    act(() => setActiveDocument("doors"));
    const cornerBefore = cam(DOORS_CORNER);
    act(() => bus.emit("view3d:preset", { view: "back", paneId: DOORS_3D }));
    expect(cam(DOORS_3D).azimuth).toBeCloseTo(PRESET_VIEWS.back.azimuth, 9);
    expect(cam(DOORS_CORNER)).toEqual(cornerBefore);
  });

  it("a named view restored in one tab does not move another drawing's panes", () => {
    const doorsBefore = cam(DOORS_3D);
    const cornerBefore = cam(DOORS_CORNER);
    act(() =>
      bus.emit("view:restore", {
        name: "v",
        target: { x: -4400, y: 2450, z: 0 },
        halfHeight: 7,
        azimuth: PRESET_VIEWS.ne.azimuth,
        elevation: PRESET_VIEWS.ne.elevation,
      } as never),
    );
    expect(cam(HATCH_3D).halfHeight).toBeCloseTo(7, 9);
    expect(cam(HATCH_3D).target.x).toBeCloseTo(-4400, 9);
    // ⛔ Was: doors' panes flew to hatch-plan's coordinates — 5,000 units off
    // their own geometry — and showed nothing.
    expect(cam(DOORS_3D)).toEqual(doorsBefore);
    expect(cam(DOORS_CORNER)).toEqual(cornerBefore);
  });

  it("ORBIT Level's glide and a cube orbit with no pane id stay in their drawing", () => {
    const doorsBefore = cam(DOORS_3D);
    act(() => bus.emit("view3d:glide", { azimuth: 0.3, elevation: 0.2, roll: 0 }));
    act(() => bus.emit("view3d:orbit", { dAzimuth: 0.1, dElevation: 0.1 }));
    expect(cam(HATCH_3D).azimuth).toBeCloseTo(0.4, 9);
    expect(cam(DOORS_3D)).toEqual(doorsBefore);
  });
});

describe("a command reads the camera of ITS drawing's 3D pane", () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it("VIEW Save records this drawing's camera when the active pane is in another tab", async () => {
    // The drafter last clicked doors' pane, then went to the hatch-plan tab.
    act(() => setActivePane(DOORS_3D));
    act(() => bus.emit("view3d:preset", { view: "front" }));
    const hatchCam = cam(HATCH_3D);
    expect(hatchCam.target.x, "rig: the panes are distinguishable").not.toBeCloseTo(
      cam(DOORS_3D).target.x,
      0,
    );

    const running = hatch.session.run(viewPresetCommand);
    for (const line of ["Save", "Elev"]) {
      await settle();
      hatch.session.submitText(line);
    }
    await settle();
    await running;

    const saved = hatch.drawing.views.get("Elev")!;
    // ⛔ Was doors' camera — target x 1020, the default SE direction — written
    // into hatch-plan's named views, and so into hatch-plan's FILE.
    expect(saved.target.x).toBeCloseTo(hatchCam.target.x, 9);
    expect(saved.halfHeight).toBeCloseTo(hatchCam.halfHeight, 9);
    expect(saved.azimuth).toBeCloseTo(PRESET_VIEWS.front.azimuth, 9);
  });

  /** Run `cmd` in `doc`'s session, answering its prompts with `lines`. */
  const drive = async (doc: DraftDocument, cmd: CommandDef, lines: string[]) => {
    const running = doc.session.run(cmd);
    for (const line of lines) {
      await settle();
      doc.session.submitText(line);
    }
    await settle();
    await running;
  };

  it("PLAN keeps this drawing's target and zoom, not the active pane's", async () => {
    act(() => setActivePane(DOORS_3D));
    const before = cam(HATCH_3D);
    await act(() => drive(hatch, planCommand, ["World"]));
    // ⛔ Was: hatch-plan's pane restored to doors' target, 5,400 units away.
    expect(cam(HATCH_3D).target).toEqual(before.target);
    expect(cam(HATCH_3D).halfHeight).toBeCloseTo(before.halfHeight, 9);
    expect(cam(HATCH_3D).elevation).toBeCloseTo(PRESET_VIEWS.top.elevation, 9);
  });

  it("ORBIT Level levels this drawing's pane, judged by its own roll", async () => {
    act(() => bus.emit("view3d:glide", { azimuth: 0.3, elevation: 0.2, roll: 0.5 }));
    act(() => setActivePane(DOORS_3D));
    expect(cam(DOORS_3D).roll ?? 0, "rig: doors is level").toBe(0);
    await act(() => drive(hatch, orbitCommand, ["Level"]));
    // ⛔ Was: it read doors' camera, said "already level", and did nothing.
    expect(cam(HATCH_3D).roll).toBeCloseTo(0, 9);
    expect(cam(HATCH_3D).azimuth).toBeCloseTo(0.3, 9);
  });

  it("UCS View faces this drawing's view, not the active pane's", async () => {
    act(() => bus.emit("view3d:preset", { view: "front" }));
    act(() => setActivePane(DOORS_3D));
    const want = viewDirection(cam(HATCH_3D));
    const other = viewDirection(cam(DOORS_3D));
    expect(Math.abs(want.x - other.x) + Math.abs(want.y - other.y), "rig").toBeGreaterThan(0.5);
    await act(() => drive(hatch, ucsCommand, ["View"]));
    const n = hatch.drawing.ucs.current.normal;
    expect(n.x).toBeCloseTo(want.x, 9);
    expect(n.y).toBeCloseTo(want.y, 9);
    expect(n.z).toBeCloseTo(want.z, 9);
  });

  it("VS restyles this drawing's pane, not the active pane in another tab", async () => {
    act(() => setActivePane(DOORS_3D));
    const doorsStyle = paneStyle(DOORS_3D);
    await act(() => drive(hatch, visualStyleCommand, ["Xray"]));
    expect(paneStyle(HATCH_3D)).toBe("xray");
    expect(paneStyle(DOORS_3D)).toBe(doorsStyle);
  });

  it("currentCamera, currentView and styleTarget answer by drawing", () => {
    act(() => setActivePane(DOORS_3D));
    act(() => bus.emit("view3d:preset", { view: "front" }));
    expect(currentCamera("hatch-plan").target.x).toBeCloseTo(-4400, 6);
    expect(currentCamera("doors").target.x).toBeCloseTo(1020, 6);
    // ⚠ FLATSHOT's direction is "whichever pane moved LAST" — so the last mover
    // must be the OTHER drawing's, or a reading of the unscoped value passes.
    act(() => setActiveDocument("doors"));
    act(() => bus.emit("view3d:preset", { view: "right" }));
    act(() => setActiveDocument("hatch-plan"));
    expect(currentView().azimuth, "rig: doors moved last").toBeCloseTo(PRESET_VIEWS.right.azimuth, 9);
    expect(currentView("hatch-plan").azimuth).toBeCloseTo(PRESET_VIEWS.front.azimuth, 9);
    expect(currentView("hatch-plan").elevation).toBeCloseTo(PRESET_VIEWS.front.elevation, 9);
    expect(styleTarget("hatch-plan")).toBe(HATCH_3D);
    expect(styleTarget("doors")).toBe(DOORS_3D);
    // And with no drawing named, the answer every caller had before: the active pane.
    expect(currentCamera().target.x).toBeCloseTo(1020, 6);
  });
});

describe("`3D` opens the corner view of the drawing in front only", () => {
  const mountCorner = (doc: DraftDocument): HTMLDivElement => {
    const frame = document.createElement("div");
    document.body.appendChild(frame);
    const root = createRoot(frame);
    act(() => root.render(<Corner3D drawing={doc.drawing} session={doc.session} mode="2d" />));
    mounted.push({ frame, root });
    return frame;
  };
  const isOpen = (frame: HTMLElement) =>
    frame.querySelector(`[aria-label="${t("corner3d.aria.close")}"]`) !== null;

  it("the corner of a drawing in another tab stays closed", () => {
    const d = mountCorner(doors);
    const h = mountCorner(hatch);
    expect(isOpen(d) || isOpen(h), "rig: a corner started open").toBe(false);
    act(() => bus.emit("pane:open3d", undefined));
    expect(isOpen(h)).toBe(true);
    expect(isOpen(d)).toBe(false);
  });
});
