// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DrawingView } from "./DrawingView";
import { CommandSession } from "../commands/session";
import { submitLine } from "../commands/submitLine";
import { Drawing } from "../engine/scene/drawing";
import { DEFAULT_APPEARANCE, gripPoints, makeLine, type DimensionEntity, type Entity, type LineEntity } from "../engine/scene/entity";
import { makeDimensionFields } from "../engine/scene/dimension";
import { historyFor } from "../engine/commands/historyFor";
import { pt, type Point } from "../engine/geometry/vec";
import { bus } from "../ipc/bus";
import { useAppStore } from "../state/appStore";
import { useSettingsStore } from "../state/settingsStore";
import { activeDocumentId, addDocument, resetDocuments, setActiveDocument, type DraftDocument } from "../state/documents";
import { resetViewHistories } from "../engine/viewport/viewHistory";
import { resetCurrentView } from "../engine/render3d/currentView";
import { worldToScreen } from "../engine/viewport/camera";

/**
 * A line TYPED at a hot 2D grip (spec.md §6.11), through the real pane and the
 * real command line's rule (`submitLine`).
 *
 * Reported 2026-10-30: *"when I'm grip editing in MOVE mode, if I input the
 * dimensions of where I want the object to move, it doesn't work."* It did not
 * work in ANY mode: a typed `@10,0` was looked up as a command name.
 *
 * The harness is `pointerReliability.test.tsx`'s: jsdom with a sized frame, a
 * camera framed on the drawing, pointer events at screen positions.
 */

type Pane = { doc: DraftDocument; frame: HTMLDivElement; root: Root };
const observers: { cb: ResizeObserverCallback; el: Element }[] = [];
let panes: Pane[] = [];
const realRaf = window.requestAnimationFrame;
const realCaf = window.cancelAnimationFrame;
const realRO = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
const widthDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
const heightDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
const realCapture = { set: proto.setPointerCapture, release: proto.releasePointerCapture, has: proto.hasPointerCapture };

const sized = (el: HTMLElement, key: "w" | "h"): number => {
  if (!el.isConnected) return 0;
  for (let n: HTMLElement | null = el; n; n = n.parentElement) {
    if (n.dataset[key] !== undefined) return Number(n.dataset[key]);
  }
  return 0;
};

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get(this: HTMLElement) { return sized(this, "w"); } });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get(this: HTMLElement) { return sized(this, "h"); } });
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
  proto.setPointerCapture = () => {};
  proto.releasePointerCapture = () => {};
  proto.hasPointerCapture = () => false;
});

afterAll(() => {
  if (widthDesc) Object.defineProperty(HTMLElement.prototype, "clientWidth", widthDesc);
  if (heightDesc) Object.defineProperty(HTMLElement.prototype, "clientHeight", heightDesc);
  window.requestAnimationFrame = realRaf;
  window.cancelAnimationFrame = realCaf;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = realRO;
  proto.setPointerCapture = realCapture.set;
  proto.releasePointerCapture = realCapture.release;
  proto.hasPointerCapture = realCapture.has;
});

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

const echoes: string[] = [];
const documentNamed = (id: string): DraftDocument => {
  const drawing = new Drawing(id, id);
  const session: CommandSession = new CommandSession(drawing, {
    onRepaint: () => bus.emit("session:repaint", undefined),
    onPromptChange: () => queueMicrotask(() => bus.emit("session:state", { busy: session.isBusy })),
    onEcho: (text) => void echoes.push(text),
  });
  return { drawing, session };
};

const mount = (doc: DraftDocument): Pane => {
  const frame = document.createElement("div");
  frame.dataset.w = "800";
  frame.dataset.h = "600";
  document.body.appendChild(frame);
  const root = createRoot(frame);
  act(() => root.render(<DrawingView drawing={doc.drawing} session={doc.session} />));
  const pane = { doc, frame, root };
  panes.push(pane);
  return pane;
};
const hostOf = (p: Pane) => p.frame.firstElementChild as HTMLElement;
const cam = () => useAppStore.getState().cameras[activeDocumentId()!]!;
const screen = (w: Point) => worldToScreen(cam(), w.x, w.y);
const fire = (host: Element, type: string, at: Point) =>
  act(() => {
    host.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: at.x, clientY: at.y, detail: 1 }));
  });
const click = (host: Element, at: Point) => {
  fire(host, "pointerdown", at);
  fire(host, "pointerup", at);
};
const key = (k: string): KeyboardEvent => {
  const ev = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true });
  act(() => void document.body.dispatchEvent(ev));
  return ev;
};

let doc: DraftDocument;
let pane: Pane;
let line: LineEntity;
const osnapWas = useSettingsStore.getState().drafting.osnap;
const lineNow = () => doc.drawing.get(line.id) as LineEntity;

beforeEach(() => {
  resetDocuments();
  resetViewHistories();
  resetCurrentView();
  echoes.length = 0;
  // ⚠ No object snap and no ortho: a typed answer is exact, and a test of it
  // must not be able to pass by a snap landing on the expected point.
  useSettingsStore.getState().setDrafting({ osnap: false });
  doc = documentNamed("typed");
  line = makeLine(doc.drawing.nextId(), pt(0, 0), pt(100, 0), doc.drawing.activeLayer);
  doc.drawing.add(line);
  doc.drawing.add(makeLine(doc.drawing.nextId(), pt(0, 60), pt(100, 60), doc.drawing.activeLayer));
  addDocument(doc);
  act(() => setActiveDocument("typed"));
  pane = mount(doc);
  act(() => {
    for (const o of [...observers]) o.cb([], {} as ResizeObserver);
  });
  act(() => bus.emit("view:command", "extents"));
});

afterEach(async () => {
  for (const p of panes) p.doc.session.cancel();
  await settle();
  for (const p of panes) {
    act(() => p.root.unmount());
    p.frame.remove();
  }
  panes = [];
  observers.length = 0;
  resetDocuments();
  useSettingsStore.getState().setDrafting({ osnap: osnapWas });
});

/** Select the line, heat its END grip (100, 0), and cycle to `presses` modes on. */
function heatEnd(presses: number): void {
  act(() => doc.drawing.setSelection([line.id]));
  click(hostOf(pane), screen(pt(100, 0)));
  for (let i = 0; i < presses; i++) key(" ");
}

async function type(text: string): Promise<void> {
  act(() => submitLine(doc.session, text));
  await settle();
}

const near = (a: Point, b: Point) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-9);

describe("MOVE at a hot grip takes a typed point, as MOVE's second point does", () => {
  it("⛔ `@10,0` moves the object 10 to the right — one undo step", async () => {
    heatEnd(1);
    const depth = historyFor(doc.drawing).canUndo();
    await type("@10,0");
    near(lineNow().a, pt(10, 0));
    near(lineNow().b, pt(110, 0));
    // ⛔ What it did: "Unknown command".
    expect(echoes.some((e) => /unknown command/i.test(e))).toBe(false);
    expect(depth).toBe(false);
    act(() => historyFor(doc.drawing).undo());
    near(lineNow().a, pt(0, 0));
    near(lineNow().b, pt(100, 0));
    expect(historyFor(doc.drawing).canUndo(), "more than one step to undo").toBe(false);
  });

  it("`@10<90` moves it 10 along 90°", async () => {
    heatEnd(1);
    await type("@10<90");
    near(lineNow().a, pt(0, 10));
    near(lineNow().b, pt(100, 10));
  });

  it("an absolute `200,50` puts the hot grip there", async () => {
    heatEnd(1);
    await type("200,50");
    near(lineNow().b, pt(200, 50));
    near(lineNow().a, pt(100, 50));
  });

  it("a bare `10` is direct distance, toward the cursor", async () => {
    heatEnd(1);
    // The cursor straight up from the hot grip.
    fire(hostOf(pane), "pointermove", screen(pt(100, 40)));
    await type("10");
    near(lineNow().a, pt(0, 10));
    near(lineNow().b, pt(100, 10));
  });

  it("⚠ Enter on an empty line afterwards repeats the drafter's last COMMAND, not the grip", async () => {
    // MOVE run and abandoned: it is the command Enter repeats.
    await type("MOVE");
    act(() => doc.session.cancel());
    await settle();
    heatEnd(1);
    await type("@10,0");
    near(lineNow().b, pt(110, 0));
    act(() => submitLine(doc.session, ""));
    await settle();
    expect(doc.session.activeCommand?.id).toBe("modify.move");
  });

  it("the grip is cool afterwards", async () => {
    heatEnd(1);
    await type("@10,0");
    // Enter would cycle a HOT grip and be swallowed; it reaches nothing now.
    expect(key("Enter").defaultPrevented).toBe(false);
  });

  it("⚠ a command NAME typed at a hot grip runs the command (§6.11), and the grip is untouched", async () => {
    heatEnd(1);
    // The grip IS hot — Enter is taken to cycle its mode (now Rotate).
    expect(key("Enter").defaultPrevented, "the grip did not heat").toBe(true);
    await type("MOVE");
    expect(doc.session.activeCommand?.id).toBe("modify.move");
    near(lineNow().a, pt(0, 0));
    near(lineNow().b, pt(100, 0));
  });
});

describe("the other modes take their own typed answers", () => {
  it("STRETCH: `@0,5` moves the hot end only", async () => {
    heatEnd(0);
    await type("@0,5");
    near(lineNow().a, pt(0, 0));
    near(lineNow().b, pt(100, 5));
  });

  it("ROTATE: `90` turns it 90° about the hot grip", async () => {
    heatEnd(2);
    await type("90");
    near(lineNow().b, pt(100, 0));
    near(lineNow().a, pt(100, -100));
  });

  it("SCALE: `0.5` halves it about the hot grip", async () => {
    heatEnd(3);
    await type("0.5");
    near(lineNow().b, pt(100, 0));
    near(lineNow().a, pt(50, 0));
  });

  it("MIRROR: `@0,10` mirrors it in the vertical through the hot grip", async () => {
    heatEnd(4);
    await type("@0,10");
    near(lineNow().b, pt(100, 0));
    near(lineNow().a, pt(200, 0));
  });
});

describe("a DIMENSION's grips drag as one undo step each", () => {
  it("dragging the text grip moves the text, and one Undo puts it back", async () => {
    const id = doc.drawing.nextId();
    act(() =>
      doc.drawing.add({
        id,
        layerId: doc.drawing.activeLayer,
        ...DEFAULT_APPEARANCE,
        ...makeDimensionFields("linear", pt(0, 0), pt(100, 0), pt(40, 30), { axis: "horizontal" }),
      } as Entity),
    );
    const dim = () => doc.drawing.get(id) as DimensionEntity;
    act(() => doc.drawing.setSelection([id]));
    const text = gripPoints(dim())[4];
    const host = hostOf(pane);
    // Heat the text grip, then place it 20 to the right.
    click(host, screen(text));
    click(host, screen({ x: text.x + 20, y: text.y }));
    expect(dim().textAlong).toBeCloseTo(0.7, 6);
    act(() => historyFor(doc.drawing).undo());
    expect(dim().textAlong).toBeUndefined();
    expect(historyFor(doc.drawing).canUndo()).toBe(false);
  });
});
