// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { View3D } from "./View3D";
import { DrawingView } from "./DrawingView";
import { t } from "../i18n/t";
import { CommandSession } from "../commands/session";
import { viewPresetCommand } from "../commands/view/viewPreset";
import { Drawing } from "../engine/scene/drawing";
import { makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import { addDocument, resetDocuments, setActiveDocument, type DraftDocument } from "../state/documents";
import {
  DRAWING_PANE,
  activeViewport,
  drawingPaneRectKey,
  paneCamera,
  paneRect,
  pointedPane,
  resetCurrentView,
  setCurrentWindow,
} from "../engine/render3d/currentView";
import { resetPaneStyles } from "../engine/render3d/paneStyle";
import { PRESET_VIEWS } from "../engine/render3d/views";
import { useSettingsStore } from "../state/settingsStore";

/**
 * ⚠⚠ **THE 2D PANE TAKES THE ACTIVE-VIEWPORT BORDER** (decided 2026-10-06), and
 * the border, VIEW Save and a model plot's "Current viewport" are ONE record.
 *
 * Measured on the RENDERED panes — which one carries the border element —
 * because a record that is right while the picture shows another pane framed is
 * §16.4's coin flip with a frame drawn round the wrong answer.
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
const realRect = HTMLElement.prototype.getBoundingClientRect;
const observers: ResizeObserverCallback[] = [];

beforeAll(() => {
  window.requestAnimationFrame = () => 1;
  window.cancelAnimationFrame = () => {};
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
  // jsdom has no pointer capture; the 2D pane's handler takes it on a press.
  (HTMLElement.prototype as { setPointerCapture?: unknown }).setPointerCapture ??= () => {};
  (HTMLElement.prototype as { releasePointerCapture?: unknown }).releasePointerCapture ??= () => {};
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    constructor(private readonly cb: ResizeObserverCallback) {}
    observe() {
      observers.push(this.cb);
    }
    unobserve() {}
    disconnect() {
      const i = observers.indexOf(this.cb);
      if (i >= 0) observers.splice(i, 1);
    }
  };
  /**
   * Where a pane sits: from the nearest frame's `data-rect` — the rig's screen.
   * ⚠ jsdom lays nothing out, so every rectangle would otherwise be zero and a
   * pane that never published would look identical to one that published nothing.
   */
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    for (let n: HTMLElement | null = this; n; n = n.parentElement) {
      if (n.dataset.rect) {
        const [left, top, width, height] = n.dataset.rect.split(",").map(Number) as [number, number, number, number];
        return { left, top, width, height, x: left, y: top, right: left + width, bottom: top + height, toJSON() {} } as DOMRect;
      }
    }
    return realRect.call(this);
  };
  transitionMs = useSettingsStore.getState().drafting.viewTransitionMs;
  useSettingsStore.getState().setDrafting({ viewTransitionMs: 0 });
});

afterAll(() => {
  window.requestAnimationFrame = realRaf;
  window.cancelAnimationFrame = realCaf;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = realRO;
  HTMLCanvasElement.prototype.getContext = realGetContext;
  HTMLElement.prototype.getBoundingClientRect = realRect;
  useSettingsStore.getState().setDrafting({ viewTransitionMs: transitionMs });
});

const FRONT = "view3d:bottomLeft";
const ISO = "view3d:topRight";

let doc: DraftDocument;
let frames: { drawing: HTMLDivElement; front: HTMLDivElement; iso: HTMLDivElement };

function mountInto(el: React.ReactElement, rect: string): HTMLDivElement {
  const frame = document.createElement("div");
  frame.dataset.rect = rect;
  document.body.appendChild(frame);
  const root = createRoot(frame);
  act(() => root.render(el));
  mounted.push({ frame, root });
  return frame;
}

/** Let the panes' deferred registration notices land. */
const settle = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

const bordered = (frame: HTMLElement): boolean =>
  !!frame.querySelector(`[aria-label="${t("view3d.aria.activeViewport")}"]`);

const point = async (el: Element) => {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 5, clientY: 5 }));
  });
  await settle();
};

beforeEach(async () => {
  resetDocuments();
  resetCurrentView();
  resetPaneStyles();
  const drawing = new Drawing("plan", "plan");
  drawing.add(makeLine(drawing.nextId(), pt(0, 0), pt(40, 30), drawing.activeLayer));
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  } as never);
  doc = { drawing, session };
  addDocument(doc);
  act(() => setActiveDocument("plan"));
  frames = {
    // An UNEQUAL split, as a drafter leaves it after dragging the sashes.
    drawing: mountInto(<DrawingView drawing={drawing} session={session} />, "0,0,900,300"),
    front: mountInto(<View3D drawing={drawing} session={session} paneId={FRONT} initialView="front" />, "0,300,900,500"),
    iso: mountInto(<View3D drawing={drawing} session={session} paneId={ISO} initialView="se" />, "900,0,300,300"),
  };
  // dockview's first layout pass.
  act(() => {
    for (const cb of [...observers]) cb([], {} as ResizeObserver);
  });
  await settle();
});

afterEach(() => {
  for (const p of mounted) {
    act(() => p.root.unmount());
    p.frame.remove();
  }
  mounted = [];
  observers.length = 0;
});

describe("⚠⚠ the panes PUBLISH where they sit — what All4 tiles by (decided 2026-10-06)", () => {
  it("the 2D pane and each 3D pane, at their on-screen rectangles", () => {
    expect(paneRect(drawingPaneRectKey("plan"))).toEqual({ left: 0, top: 0, width: 900, height: 300 });
    expect(paneRect(FRONT)).toEqual({ left: 0, top: 300, width: 900, height: 500 });
    expect(paneRect(ISO)).toEqual({ left: 900, top: 0, width: 300, height: 300 });
  });

  it("⚠ and withdraw it when they close, so a closed pane cannot shape a page", () => {
    for (const p of mounted) act(() => p.root.unmount());
    expect(paneRect(drawingPaneRectKey("plan"))).toBeNull();
    expect(paneRect(FRONT)).toBeNull();
    expect(paneRect(ISO)).toBeNull();
  });
});

describe("⚠⚠ one pane has the border, and it is the one everything reads", () => {
  it("before any click: the first 3D pane, as it always was — and the 2D pane is NOT framed", () => {
    expect(activeViewport("plan")).toBe(FRONT);
    expect(bordered(frames.front)).toBe(true);
    expect(bordered(frames.iso)).toBe(false);
    expect(bordered(frames.drawing)).toBe(false);
  });

  it("⚠⚠ pointing at the 2D pane moves the border TO it, and off every 3D pane", async () => {
    await point(frames.drawing.firstElementChild!);
    expect(activeViewport("plan")).toBe(DRAWING_PANE);
    expect(bordered(frames.drawing), "the 2D pane is active and shows no border").toBe(true);
    expect(bordered(frames.front)).toBe(false);
    expect(bordered(frames.iso)).toBe(false);
    // ⚠ A model plot's "Current viewport" is the SAME answer.
    expect(pointedPane("plan")).toBe(DRAWING_PANE);
  });

  it("pointing at a 3D pane takes it back", async () => {
    await point(frames.drawing.firstElementChild!);
    await point(frames.iso.firstElementChild!);
    expect(activeViewport("plan")).toBe(ISO);
    expect(bordered(frames.iso)).toBe(true);
    expect(bordered(frames.drawing)).toBe(false);
    expect(pointedPane("plan")).toBe(ISO);
  });
});

describe("⛔⛔ VIEW Save records the pane with the border", () => {
  async function save(name: string) {
    const running = doc.session.run(viewPresetCommand);
    await act(async () => {
      await Promise.resolve();
      doc.session.submitText("Save");
      await Promise.resolve();
      await Promise.resolve();
      doc.session.submitText(name);
      await Promise.resolve();
      await Promise.resolve();
    });
    doc.session.cancel();
    await running;
    return doc.drawing.views.get(name)!;
  }

  it("⚠⚠ with the 2D pane framed, the 2D WINDOW — not the 3D pane clicked before it", async () => {
    await point(frames.front.firstElementChild!);
    await point(frames.drawing.firstElementChild!);
    setCurrentWindow({ centre: { x: 20, y: 15 }, halfHeight: 25, aspect: 1.5 });
    const v = await save("Plan");
    expect(v.elevation).toBeCloseTo(PRESET_VIEWS.top.elevation, 9);
    expect(v.target).toEqual({ x: 20, y: 15, z: 0 });
    expect(v.halfHeight).toBe(25);
  });

  it("with a 3D pane framed, that pane's camera", async () => {
    await point(frames.drawing.firstElementChild!);
    await point(frames.front.firstElementChild!);
    const v = await save("Front");
    const cam = paneCamera(FRONT)!;
    expect(v.azimuth).toBeCloseTo(cam.azimuth, 9);
    expect(v.elevation).toBeCloseTo(cam.elevation, 9);
    expect(v.halfHeight).toBe(cam.halfHeight);
  });
});
