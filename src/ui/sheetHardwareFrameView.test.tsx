// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DrawingView } from "./DrawingView";
import { CommandSession } from "../commands/session";
import { Drawing } from "../engine/scene/drawing";
import { bus } from "../ipc/bus";
import { useAppStore } from "../state/appStore";
import { useSettingsStore } from "../state/settingsStore";
import { addDocument, resetDocuments, setActiveDocument } from "../state/documents";
import { resetViewHistories } from "../engine/viewport/viewHistory";
import { resetCurrentView } from "../engine/render3d/currentView";

/**
 * The 2D pane passes the drawing's UNIT to the sheet it draws, so the dashed
 * hardware frame is a quarter INCH in (fix/066-small-five).
 *
 * ⚠ The renderer test (`sheetHardwareFrame.test.ts`) proves `drawSheet` and
 * `drawEntities` convert when told the unit. Only this one proves the pane TELLS
 * them: with the unit dropped at the pane, every renderer test still passed and
 * the frame on a millimetre sheet was a quarter of a millimetre again.
 *
 * Mounts the real `DrawingView` with a recording 2D context (the rig
 * `chamferOutline2d.test.tsx` uses) and reads the frame off the camera the pane
 * publishes.
 */

interface Rect { x: number; y: number; w: number; h: number }

class Recorder {
  dash: number[] = [];
  frames: Rect[] = [];
  setLineDash(d: number[]) {
    this.dash = d;
  }
  strokeRect(x: number, y: number, w: number, h: number) {
    if (this.dash[0] === 4 && this.dash[1] === 4) this.frames.push({ x, y, w, h });
  }
  clearRect() {
    this.frames = [];
  }
}

const recorders = new WeakMap<HTMLCanvasElement, Recorder>();
const contextFor = (canvas: HTMLCanvasElement): CanvasRenderingContext2D => {
  let r = recorders.get(canvas);
  if (!r) {
    r = new Recorder();
    recorders.set(canvas, r);
  }
  return new Proxy(r, {
    get(target, key) {
      const own = (target as unknown as Record<string | symbol, unknown>)[key];
      if (typeof own === "function") return (own as (...a: unknown[]) => unknown).bind(target);
      if (own !== undefined) return own;
      if (key === "getTransform") return () => ({ a: 1, d: 1 });
      return () => ({ width: 0 });
    },
    set(target, key, value) {
      (target as unknown as Record<string | symbol, unknown>)[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
};

const frames: FrameRequestCallback[] = [];
const flush = () => {
  for (let i = 0; i < 10 && frames.length; i++) {
    const now = frames.splice(0);
    act(() => {
      for (const f of now) f(0);
    });
  }
};

const observers: { cb: ResizeObserverCallback; el: Element }[] = [];
const realRaf = window.requestAnimationFrame;
const realCaf = window.cancelAnimationFrame;
const realRO = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
const realGetContext = HTMLCanvasElement.prototype.getContext;
const widthDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
const heightDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
const shippedUnits = useSettingsStore.getState().units;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get(this: HTMLElement) {
      return this.isConnected ? 800 : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get(this: HTMLElement) {
      return this.isConnected ? 600 : 0;
    },
  });
  window.requestAnimationFrame = (f) => {
    frames.push(f);
    return frames.length;
  };
  window.cancelAnimationFrame = () => {};
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string) {
    return kind === "2d" ? contextFor(this) : null;
  } as never;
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
  HTMLCanvasElement.prototype.getContext = realGetContext;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = realRO;
});

let mounted: { frame: HTMLDivElement; root: Root } | null = null;

afterEach(() => {
  if (mounted) {
    const m = mounted;
    act(() => m.root.unmount());
    m.frame.remove();
  }
  mounted = null;
  observers.length = 0;
  frames.length = 0;
  resetDocuments();
  useSettingsStore.getState().setUnits(shippedUnits);
});

/** Mount the pane on an A3 sheet in a drawing of `unit`, and return the dashed frame. */
function frameOn(unit: "millimeters" | "inches"): Rect {
  resetDocuments();
  resetViewHistories();
  resetCurrentView();
  useSettingsStore.getState().setUnits({ baseUnit: unit });
  const drawing = new Drawing("sheetframe", "sheetframe");
  const sheet = drawing.addLayout("Sheet1", { width: 420, height: 297 });
  drawing.setActiveSpace(sheet.id);
  const session = new CommandSession(drawing, {
    onRepaint: () => bus.emit("session:repaint", undefined),
    onPromptChange: () => {},
    onEcho: () => {},
  });
  addDocument({ drawing, session });
  act(() => setActiveDocument("sheetframe"));
  const frame = document.createElement("div");
  document.body.appendChild(frame);
  const root = createRoot(frame);
  act(() => root.render(<DrawingView drawing={drawing} session={session} />));
  mounted = { frame, root };
  act(() => {
    for (const o of [...observers]) o.cb([], {} as ResizeObserver);
  });
  act(() => bus.emit("view:command", "extents"));
  flush();
  const found = [...frame.querySelectorAll("canvas")].flatMap((c) => recorders.get(c)?.frames ?? []);
  expect(found.length, "rig: no dashed frame was drawn on any canvas").toBeGreaterThan(0);
  return found[found.length - 1];
}

describe("⛔ the 2D pane draws a sheet's hardware frame a quarter INCH in", () => {
  it("on a millimetre drawing: 6.35 mm in from the paper's edge", () => {
    const f = frameOn("millimeters");
    const scale = useAppStore.getState().cameras["sheetframe"]!.scale;
    expect(scale, "rig: the pane fitted the sheet").toBeGreaterThan(0.5);
    // `strokeRect`'s width is the paper less the frame on both sides.
    expect(f.w / scale).toBeCloseTo(420 - 2 * 6.35, 6);
    expect(f.h / scale).toBeCloseTo(297 - 2 * 6.35, 6);
  });

  it("on an inch drawing: 0.25 of the sheet's units, as it always was", () => {
    const f = frameOn("inches");
    const scale = useAppStore.getState().cameras["sheetframe"]!.scale;
    expect(f.w / scale).toBeCloseTo(420 - 2 * 0.25, 6);
  });

  it("⚠ and REDRAWS when the unit changes, with nothing else touched", () => {
    frameOn("inches");
    act(() => useSettingsStore.getState().setUnits({ baseUnit: "millimeters" }));
    flush();
    const found = [...mounted!.frame.querySelectorAll("canvas")].flatMap((c) => recorders.get(c)?.frames ?? []);
    const f = found[found.length - 1];
    const scale = useAppStore.getState().cameras["sheetframe"]!.scale;
    expect(f.w / scale).toBeCloseTo(420 - 2 * 6.35, 6);
  });
});
