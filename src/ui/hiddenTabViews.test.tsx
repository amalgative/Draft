// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DrawingView } from "./DrawingView";
import { StatusBar } from "./StatusBar";
import { CommandSession } from "../commands/session";
import { Drawing } from "../engine/scene/drawing";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import { bus } from "../ipc/bus";
import { useAppStore } from "../state/appStore";
import {
  activeDocumentId,
  addDocument,
  resetDocuments,
  setActiveDocument,
  type DraftDocument,
} from "../state/documents";
import { resetViewHistories, viewHistoryFor } from "../engine/viewport/viewHistory";
import { MODEL_SPACE } from "../engine/scene/layout";
import { currentCamera, resetCurrentView } from "../engine/render3d/currentView";
import { viewWindow, worldToScreen } from "../engine/viewport/camera";

/**
 * ⛔⛔ **A HIDDEN TAB'S PANE APPLIED EVERY VIEW COMMAND** — found by the PM driving
 * the built app on 2026-10-03, the day IMPORT began opening a tab per file.
 *
 * IMPORT doors, IMPORT hatch-plan, click back to doors: an EMPTY view, and the
 * readout said hatch-plan's 0.64×. ZOOM E on doors framed it and the readout said
 * 0×. Every mounted `DrawingView` subscribed to the global `view:*` events, and
 * dockview keeps a background tab's React tree MOUNTED with its element detached
 * (`renderer: 'onlyWhenVisible'` removes the node, not the component) — so the
 * hidden pane fitted the active tab's ZOOM into zero pixels and then wrote the
 * result into the ONE store camera the status bar reads.
 *
 * ⚠⚠ **This mounts the real `DrawingView` — two of them, as the shell does —
 * because the defect was in the WIRING.** A pure gate tested alone would pass
 * with the gate deleted from the component (`testingIngredientsNotWiring`); the
 * gate's own unit tests are in `paneViewGate.test.ts`, and the source guard that
 * every `view:` listener goes through it is beside them.
 *
 * The rig, and why each stub is the minimum:
 * - **Size** — `CanvasStack.cssSize` is the host's `clientWidth`/`clientHeight`,
 *   which jsdom reports as 0. The stub answers the `data-w`/`data-h` of the
 *   nearest sized ancestor, and **0 for a DETACHED element**, which is exactly
 *   what the browser does and what a hidden dockview tab is.
 * - **ResizeObserver** — absent from jsdom; held so a test fires it when the
 *   real one would (a tab coming back into view).
 * - **requestAnimationFrame** — never runs. Painting is not under test, and
 *   jsdom has no 2D context to paint into.
 */

type Pane = { doc: DraftDocument; frame: HTMLDivElement; root: Root };

const observers: { cb: ResizeObserverCallback; el: Element }[] = [];
let panes: Pane[] = [];

const realRaf = window.requestAnimationFrame;
const realCaf = window.cancelAnimationFrame;
const realRO = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
const widthDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
const heightDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");

const sized = (el: HTMLElement, key: "w" | "h"): number => {
  if (!el.isConnected) return 0;
  for (let n: HTMLElement | null = el; n; n = n.parentElement) {
    if (n.dataset[key] !== undefined) return Number(n.dataset[key]);
  }
  return 0;
};

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get(this: HTMLElement) {
      return sized(this, "w");
    },
  });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get(this: HTMLElement) {
      return sized(this, "h");
    },
  });
  window.requestAnimationFrame = () => 1;
  window.cancelAnimationFrame = () => {};
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    private el: Element | null = null;
    constructor(private readonly cb: ResizeObserverCallback) {}
    observe(el: Element) {
      this.el = el;
      observers.push({ cb: this.cb, el });
    }
    unobserve() {}
    disconnect() {
      const i = observers.findIndex((o) => o.el === this.el && o.cb === this.cb);
      if (i >= 0) observers.splice(i, 1);
    }
  };
});

afterAll(() => {
  if (widthDesc) Object.defineProperty(HTMLElement.prototype, "clientWidth", widthDesc);
  if (heightDesc) Object.defineProperty(HTMLElement.prototype, "clientHeight", heightDesc);
  window.requestAnimationFrame = realRaf;
  window.cancelAnimationFrame = realCaf;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = realRO;
});

/** Fire every ResizeObserver, as a layout pass after a tab switch would. */
const layout = () => {
  act(() => {
    for (const o of [...observers]) o.cb([], {} as ResizeObserver);
  });
};

/**
 * A document with geometry far from the origin — so a camera fitted into zero
 * pixels is distinguishable from a right one by SCALE and by CENTRE, and so the
 * two drawings' extents differ by a factor no fit could confuse.
 */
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

/** Mount a pane for `doc` the way dockview does: a sized frame in the document. */
const mount = (doc: DraftDocument, w = 800, h = 600): Pane => {
  const frame = document.createElement("div");
  frame.dataset.w = String(w);
  frame.dataset.h = String(h);
  document.body.appendChild(frame);
  const root = createRoot(frame);
  act(() => root.render(<DrawingView drawing={doc.drawing} session={doc.session} />));
  const pane = { doc, frame, root };
  panes.push(pane);
  return pane;
};

/** What dockview does to a background tab: the node leaves, the component stays. */
const hide = (p: Pane) => p.frame.remove();
const show = (p: Pane) => document.body.appendChild(p.frame);

/** The ACTIVE drawing's camera — the one the status bar's readout shows. */
const readout = () => useAppStore.getState().cameras[activeDocumentId()!]!;

/** The view the status bar's readout should show for an 800 x 600 pane. */
const extentsScaleFor = (width: number, height: number) =>
  Math.min((800 - 48) / width, (600 - 48) / height);

let doors: DraftDocument;
let hatch: DraftDocument;

beforeEach(() => {
  resetDocuments();
  resetViewHistories();
  resetCurrentView();
  // The store outlives a test; a camera left by the last one is not this one's.
  useAppStore.setState({ cameras: {} });
  // doors: 40 x 30 units, so the fit is ~17×; hatch-plan: 1200 x 900, ~0.6×.
  doors = documentWith("doors", [1000, 1000], [1040, 1030]);
  hatch = documentWith("hatch-plan", [-5000, 2000], [-3800, 2900]);
});

afterEach(() => {
  for (const p of panes) {
    act(() => p.root.unmount());
    p.frame.remove();
  }
  panes = [];
  observers.length = 0;
  resetDocuments();
});

/** The PM's drive, step for step: IMPORT doors, IMPORT hatch-plan, ZOOM E each. */
const twoImports = () => {
  addDocument(doors);
  const a = mount(doors);
  layout();
  act(() => bus.emit("view:command", "extents"));
  addDocument(hatch);
  hide(a);
  const b = mount(hatch);
  layout();
  act(() => bus.emit("view:command", "extents"));
  return { a, b };
};

describe("a view command reaches only the ACTIVE document's pane", () => {
  it("the second import's ZOOM E leaves the hidden first tab framed where it was", () => {
    const { a, b } = twoImports();
    const doorsView = doors.drawing.savedView;
    expect(doorsView, "doors' own ZOOM E recorded its view").not.toBeNull();

    // Back to doors, as the drafter clicked it.
    hide(b);
    show(a);
    act(() => setActiveDocument("doors"));
    layout();

    // ⛔ Was: a camera fitted into 0 x 0, so scale ~1/1040 and the line off-screen.
    expect(readout().scale).toBeCloseTo(extentsScaleFor(40, 30), 6);
    // ⛔⛔ And the RESIZE recorded that broken camera as the view SAVE writes.
    expect(doors.drawing.savedView).toEqual(doorsView);
  });

  it("the readout follows the tab the drafter switches to, before any view command", () => {
    const { a, b } = twoImports();
    expect(readout().scale).toBeCloseTo(extentsScaleFor(1200, 900), 6);

    hide(b);
    show(a);
    act(() => setActiveDocument("doors"));
    // ⚠ No layout pass: the publish is the tab switch's, not the resize's.
    expect(readout().scale).toBeCloseTo(extentsScaleFor(40, 30), 6);

    hide(a);
    show(b);
    act(() => setActiveDocument("hatch-plan"));
    expect(readout().scale).toBeCloseTo(extentsScaleFor(1200, 900), 6);
  });

  it("ZOOM E and ZOOM 2X on the active tab are what the readout shows", () => {
    const { a, b } = twoImports();
    hide(b);
    show(a);
    act(() => setActiveDocument("doors"));
    layout();

    act(() => bus.emit("view:command", "extents"));
    // ⛔ Was 0×: the hidden hatch-plan pane subscribed LATER, so its zero-pixel
    // fit was the last write to the store.
    expect(readout().scale).toBeCloseTo(extentsScaleFor(40, 30), 6);
    act(() => bus.emit("view:zoomBy", 2));
    expect(readout().scale).toBeCloseTo(2 * extentsScaleFor(40, 30), 6);
  });

  it("a hidden tab records nothing for ZOOM Previous and saves no view", () => {
    const { a, b } = twoImports();
    hide(b);
    show(a);
    act(() => setActiveDocument("doors"));
    layout();
    const hatchView = hatch.drawing.savedView;
    const hatchDepth = viewHistoryFor("hatch-plan").depth(MODEL_SPACE);

    for (const send of [
      () => bus.emit("view:command", "extents"),
      () => bus.emit("view:command", "zoomIn"),
      () => bus.emit("view:zoomBy", 2),
      () => bus.emit("view:setZoom", 3),
      () => bus.emit("view:panBy", { dx: 5, dy: 5 }),
      () => bus.emit("view:fitBounds", { minX: 0, minY: 0, maxX: 10, maxY: 10 }),
      () => bus.emit("view:zoomWindow", { minX: 0, minY: 0, maxX: 10, maxY: 10 }),
      () => bus.emit("view:zoomCenter", { centre: { x: 0, y: 0 }, mag: { kind: "scale", value: 1 } } as never),
    ]) {
      act(send);
    }
    expect(viewHistoryFor("hatch-plan").depth(MODEL_SPACE)).toBe(hatchDepth);

    // And coming back to it shows — and keeps — the view it was left at.
    hide(a);
    show(b);
    act(() => setActiveDocument("hatch-plan"));
    layout();
    expect(hatch.drawing.savedView).toEqual(hatchView);
    expect(readout().scale).toBeCloseTo(extentsScaleFor(1200, 900), 6);
  });

  it("ZOOM Previous and a named view are not held by a hidden tab for its return", () => {
    const { a, b } = twoImports();
    hide(b);
    show(a);
    act(() => setActiveDocument("doors"));
    layout();
    const hatchView = hatch.drawing.savedView;

    // ⛔ A hidden pane HELD these for a size (`pendingShow`, `pendingWindow`) and
    // applied doors' view to hatch-plan the moment its tab came back.
    act(() => bus.emit("view:showView", { centre: { x: 1020, y: 1015 }, halfHeight: 5 }));
    act(() =>
      bus.emit("view:restore", {
        name: "v",
        target: { x: 1020, y: 1015, z: 0 },
        halfHeight: 5,
        azimuth: 0,
        elevation: 90,
      } as never),
    );

    hide(a);
    show(b);
    act(() => setActiveDocument("hatch-plan"));
    layout();
    expect(hatch.drawing.savedView).toEqual(hatchView);
    expect(readout().scale).toBeCloseTo(extentsScaleFor(1200, 900), 6);
  });

  it("the active tab's view waits for its pane to have a size, then lands", () => {
    addDocument(doors);
    const a = mount(doors);
    layout();
    // The active pane before dockview has laid it out: no pixels yet.
    hide(a);
    act(() => bus.emit("view:setZoom", 5));
    act(() => bus.emit("view:command", "extents"));
    show(a);
    layout();
    expect(readout().scale).toBeCloseTo(extentsScaleFor(40, 30), 6);
    expect(doors.drawing.savedView).not.toBeNull();
  });

  it("a tab fronted before dockview has laid it out publishes when it gets a size", () => {
    const { a, b } = twoImports();
    // ⚠ The switch first and the pixels after — so the switch's own publish had
    // nothing to measure. ⚠ Since 2026-10-18 the readout is kept PER DRAWING, so
    // doors shows the camera it was left at even before its pane has a size;
    // this used to assert hatch-plan's value here, which was the 3D-tab defect
    // (the describe below) seen from a 2D tab.
    act(() => setActiveDocument("doors"));
    expect(readout().scale, "doors' own camera, not hatch-plan's").toBeCloseTo(extentsScaleFor(40, 30), 6);
    hide(b);
    show(a);
    layout();
    expect(readout().scale).toBeCloseTo(extentsScaleFor(40, 30), 6);
  });

  it("side by side, the readout and VIEW's window are the ACTIVE pane's, at its own size", () => {
    addDocument(doors);
    mount(doors);
    layout();
    act(() => bus.emit("view:command", "extents"));
    addDocument(hatch);
    // ⚠ Both visible — a tab dragged out beside the other — at different sizes,
    // so a window measured through the wrong pane's dimensions is a different one.
    mount(hatch, 400, 300);
    layout();
    act(() => setActiveDocument("doors"));
    act(() => bus.emit("view:zoomBy", 2));
    const cam = readout();
    expect(cam.scale).toBeCloseTo(2 * extentsScaleFor(40, 30), 6);
    const want = viewWindow(cam, 800, 600);
    const got = currentCamera();
    expect(got.halfHeight).toBeCloseTo(want.halfHeight, 9);
    expect(got.target.x).toBeCloseTo(want.centre.x, 9);
    expect(got.target.y).toBeCloseTo(want.centre.y, 9);
  });
});

/**
 * ⛔⛔ **THE ZOOM READOUT ON A TAB WHOSE PANE IS IN 3D** — the loose end of the
 * fix above, found driving it on 2026-10-03: back to a tab showing 3D, the
 * readout still said the OTHER tab's zoom (7.75× against its own 5.17×).
 *
 * In 3D mode App renders `View3D` INSTEAD of the tab's `DrawingView`, so there
 * is no 2D pane of the active drawing to publish on the switch. The readout
 * held one camera for the whole app — whichever pane wrote last — and the last
 * writer was the tab the drafter had just left.
 *
 * ⚠ This renders the real `StatusBar` and reads its TEXT, so it asks what the
 * drafter reads rather than what the store holds.
 */
describe("⛔ the zoom readout follows the active document when its pane is in 3D", () => {
  let barHost: HTMLDivElement;
  let barRoot: Root;
  beforeEach(() => {
    barHost = document.createElement("div");
    document.body.appendChild(barHost);
    barRoot = createRoot(barHost);
  });
  afterEach(() => {
    act(() => barRoot.unmount());
    barHost.remove();
  });
  /** App renders the bar for the ACTIVE document; so does this. */
  const bar = (doc: DraftDocument) => act(() => barRoot.render(<StatusBar drawing={doc.drawing} session={doc.session} />));
  const zoomText = () => barHost.querySelector('[data-testid="status-zoom"]')?.textContent;
  const shown = (scale: number) => `${Math.round(scale * 100) / 100}×`;

  it("switching to a tab showing 3D shows THAT tab's zoom, not the one just left", () => {
    // hatch-plan, framed in 2D and then swapped to 3D: App unmounts its 2D pane.
    addDocument(hatch);
    const b = mount(hatch);
    layout();
    act(() => bus.emit("view:command", "extents"));
    act(() => b.root.unmount());
    b.frame.remove();
    panes = panes.filter((p) => p !== b);

    // doors, in 2D, in front.
    addDocument(doors);
    mount(doors);
    layout();
    act(() => bus.emit("view:command", "extents"));
    bar(doors);
    // ⚠ CONTROL — the rig shows the 2D tab's own zoom, and the two differ.
    expect(zoomText()).toBe(shown(extentsScaleFor(40, 30)));
    expect(shown(extentsScaleFor(40, 30))).not.toBe(shown(extentsScaleFor(1200, 900)));

    // Back to hatch-plan, whose pane is in 3D.
    act(() => setActiveDocument("hatch-plan"));
    bar(hatch);
    // ⛔ Was doors' 18.4× — the readout kept the tab the drafter had left.
    expect(zoomText()).toBe(shown(extentsScaleFor(1200, 900)));

    // And back again: doors' own.
    act(() => setActiveDocument("doors"));
    bar(doors);
    expect(zoomText()).toBe(shown(extentsScaleFor(40, 30)));
  });

  it("a tab that has never been shown in 2D says nothing rather than borrowing a zoom", () => {
    addDocument(doors);
    mount(doors);
    layout();
    act(() => bus.emit("view:command", "extents"));
    // hatch-plan opened straight into 3D — a layout restored in 3D mode.
    addDocument(hatch);
    bar(hatch);
    expect(zoomText()).toBe("—");
  });
});

describe("a background tab's pane does not answer the keyboard for its grips", () => {
  const press = (key: string): KeyboardEvent => {
    const ev = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    act(() => {
      document.body.dispatchEvent(ev);
    });
    return ev;
  };
  const pointer = (host: Element, type: string, x: number, y: number) =>
    act(() => {
      host.dispatchEvent(
        new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y }),
      );
    });

  beforeAll(() => {
    // jsdom has no pointer capture; the pane only needs the calls to exist.
    const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
    proto.setPointerCapture ??= () => {};
    proto.releasePointerCapture ??= () => {};
    proto.hasPointerCapture ??= () => false;
  });

  it("Enter with a grip left hot in a hidden tab is not stolen from the tab in front", () => {
    addDocument(doors);
    const a = mount(doors);
    layout();
    act(() => bus.emit("view:command", "extents"));
    const line = [...doors.drawing.all()][0]!;
    act(() => doors.drawing.setSelection([line.id]));
    // Click-to-heat the line's start grip (press and release without moving).
    const at = worldToScreen(readout(), 1000, 1000);
    const host = a.frame.firstElementChild!;
    pointer(host, "pointerdown", at.x, at.y);
    pointer(host, "pointerup", at.x, at.y);
    // The control: in its OWN tab a hot grip takes Enter, by design (§6.11).
    expect(press("Enter").defaultPrevented, "the grip did not heat — the rig is blind").toBe(true);

    addDocument(hatch);
    hide(a);
    mount(hatch);
    layout();
    // ⛔ Was: the hidden doors pane cycled ITS grip's mode and swallowed the
    // Enter meant for hatch-plan's command line.
    expect(press("Enter").defaultPrevented).toBe(false);
  });
});
