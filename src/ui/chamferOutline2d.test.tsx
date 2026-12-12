// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DrawingView } from "./DrawingView";
import { CommandSession } from "../commands/session";
import { chamferSolidCommand } from "../commands/draw3d/chamferCommand";
import { Drawing } from "../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../engine/scene/entity";
import type { SolidPrimitive } from "../engine/scene/solid";
import { pt } from "../engine/geometry/vec";
import { bus } from "../ipc/bus";
import { t } from "../i18n/t";
import { useAppStore } from "../state/appStore";
import { addDocument, resetDocuments, setActiveDocument, type DraftDocument } from "../state/documents";
import { resetViewHistories } from "../engine/viewport/viewHistory";
import { resetCurrentView } from "../engine/render3d/currentView";
import { worldToScreen } from "../engine/viewport/camera";
import { setSubobjectSelection } from "../engine/render3d/subobjectSelection";
import { setChamferDistances } from "../commands/modify/filletCommands";

/**
 * CHAMFERSOLID's base-surface outline in the **2D** pane — the other half of
 * `chamferOutline3d.test.tsx`, asked by the PM: "does it draw the outline
 * (path3 seen from above)?"
 *
 * It does, and did before the fix: the 2D pane repaints its overlay on
 * `session:state` as well as `session:repaint`, so the outline written before
 * the surface prompt reached it through the prompt change. Seen from above, a
 * world line is drawn as its PLAN (`GhostBuffer.paint`'s `path3` case): the TOP
 * face's outline is the 40 × 30 rectangle, and the +x face's is the one line
 * x = 40 (its two vertical edges are points and draw nothing visible).
 *
 * Mounts the real `DrawingView` with a recording 2D context and a queued
 * `requestAnimationFrame` that the test flushes, and projects through the camera
 * the pane publishes to the status bar (`useAppStore.camera`).
 */

type Seg = { a: { x: number; y: number }; b: { x: number; y: number } };

/** Every segment stroked on a canvas since it was last cleared. */
class Recorder {
  visible: Seg[] = [];
  private path: { x: number; y: number }[][] = [];
  clearRect() {
    this.visible = [];
  }
  beginPath() {
    this.path = [];
  }
  moveTo(x: number, y: number) {
    this.path.push([{ x, y }]);
  }
  lineTo(x: number, y: number) {
    const sub = this.path[this.path.length - 1];
    if (sub) sub.push({ x, y });
    else this.path.push([{ x, y }]);
  }
  closePath() {
    const sub = this.path[this.path.length - 1];
    if (sub && sub.length) sub.push(sub[0]);
  }
  stroke() {
    for (const sub of this.path) {
      for (let i = 1; i < sub.length; i++) this.visible.push({ a: sub[i - 1], b: sub[i] });
    }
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

const BOX = { kind: "box", length: 40, width: 30, height: 20 } as SolidPrimitive;
let doc: DraftDocument;
let mounted: { frame: HTMLDivElement; root: Root } | null = null;

beforeEach(() => {
  resetDocuments();
  resetViewHistories();
  resetCurrentView();
  const drawing = new Drawing("box2d", "box2d");
  const solid: SolidEntity = {
    id: drawing.nextId(),
    type: "solid",
    layerId: drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    at: pt(20, 15),
    rotation: 0,
    primitive: BOX,
  };
  drawing.add(solid);
  // ⚠ App's wiring, as `App.tsx` builds it.
  const session: CommandSession = new CommandSession(drawing, {
    onRepaint: () => bus.emit("session:repaint", undefined),
    onPromptChange: () => queueMicrotask(() => bus.emit("session:state", { busy: session.isBusy })),
    onEcho: () => {},
  });
  doc = { drawing, session };
  addDocument(doc);
  act(() => setActiveDocument("box2d"));
  const frame = document.createElement("div");
  document.body.appendChild(frame);
  const root = createRoot(frame);
  act(() => root.render(<DrawingView drawing={doc.drawing} session={doc.session} />));
  mounted = { frame, root };
  act(() => {
    for (const o of [...observers]) o.cb([], {} as ResizeObserver);
  });
  act(() => bus.emit("view:command", "extents"));
  flush();
});

afterEach(async () => {
  doc.session.cancel();
  await settle();
  if (mounted) {
    const m = mounted;
    act(() => m.root.unmount());
    m.frame.remove();
  }
  mounted = null;
  observers.length = 0;
  frames.length = 0;
  resetDocuments();
  setSubobjectSelection(null);
  setChamferDistances(0, 0);
});

const settle = () => new Promise((r) => setTimeout(r, 0));

/**
 * What is on the INTERACTION layer — the ghost's canvas (`CanvasStack`, z 3).
 * ⚠ Only that one: the box's own plan is the same rectangle on the static layer,
 * and counting it would pass with no outline drawn at all.
 */
const chrome = (): Seg[] =>
  [...(mounted?.frame.querySelectorAll("canvas") ?? [])]
    .filter((c) => c.style.zIndex === "3")
    .flatMap((c) => recorders.get(c)?.visible ?? []);

const close = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) < 0.5;

/** Whether some canvas of the pane shows the PLAN segment `a`–`b`, either way round. */
function shows(a: [number, number], b: [number, number]): boolean {
  const cam = useAppStore.getState().cameras["box2d"]!;
  const pa = worldToScreen(cam, a[0], a[1]);
  const pb = worldToScreen(cam, b[0], b[1]);
  return chrome().some((s) => (close(s.a, pa) && close(s.b, pb)) || (close(s.a, pb) && close(s.b, pa)));
}

async function type(line: string) {
  await act(async () => {
    doc.session.submitText(line);
    await settle();
  });
  flush();
}

describe("CHAMFERSOLID's highlight in the 2D pane", () => {
  it("the base surface's PLAN is drawn while the surface prompt is pending, and Next moves it", async () => {
    await act(async () => {
      void doc.session.run(chamferSolidCommand);
      await settle();
    });
    flush();
    expect(useAppStore.getState().cameras["box2d"]!.scale, "rig: the pane fitted the box").toBeGreaterThan(1);
    expect(shows([40, 0], [40, 30]), "rig: nothing on the interaction layer before the edge").toBe(false);

    await type("40,15,20");
    expect(doc.session.prompt).toContain(t("chamferSolid.prompt.surface"));
    // The +x face from above: the line x = 40, and nothing of the top's far side.
    expect(shows([40, 0], [40, 30]), "the +x face's plan").toBe(true);
    expect(shows([0, 0], [0, 30])).toBe(false);

    await type("Next");
    // The top face from above: the whole 40 × 30 rectangle.
    for (const [a, b] of [
      [[0, 0], [40, 0]],
      [[40, 0], [40, 30]],
      [[40, 30], [0, 30]],
      [[0, 30], [0, 0]],
    ] as [[number, number], [number, number]][]) {
      expect(shows(a, b), `top plan ${JSON.stringify([a, b])}`).toBe(true);
    }
  });
});
