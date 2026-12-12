// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DrawingView } from "./DrawingView";
import { CommandSession } from "../commands/session";
import { mviewCommand } from "../commands/layout/layoutCommands";
import { Drawing } from "../engine/scene/drawing";
import { gripPoints, makeLine, type ViewportEntity } from "../engine/scene/entity";
import { viewportRect, type Layout } from "../engine/scene/layout";
import { pt, type Point } from "../engine/geometry/vec";
import { worldToScreen } from "../engine/viewport/camera";
import { bus } from "../ipc/bus";
import { useAppStore } from "../state/appStore";
import { useSettingsStore } from "../state/settingsStore";
import { activeDocumentId, addDocument, resetDocuments, setActiveDocument, type DraftDocument } from "../state/documents";
import { resetViewHistories } from "../engine/viewport/viewHistory";
import { resetCurrentView } from "../engine/render3d/currentView";
import { historyFor } from "../engine/commands/historyFor";

/**
 * ⛔ **A viewport is picked by its FRAME on the sheet, and its grips resize and move it**
 * (drive of 2026-10-19: "a viewport drew no frame of its own", so nobody could tell where to
 * click; `viewportFrameVisible.test.ts` is the drawing half).
 *
 * The REAL `DrawingView`, mounted, with pointer events on its host — the rig
 * `pointerReliability.test.tsx` uses — on a sheet holding a window `MVIEW Fit` made:
 *
 * - a click ON the frame selects the viewport, and a click INSIDE the window does not (the
 *   interior is how the model it shows is reached, §9);
 * - selected, it has §6.11's five grips: four corners and the centre;
 * - dragging a CORNER resizes it about the opposite corner, and dragging the CENTRE moves it
 *   without changing its size — `gripEdit.ts`'s viewport case, reached through the pane;
 * - each is ONE undo step, and the edited window stays on the SHEET.
 */

type Pane = { frame: HTMLDivElement; root: Root };

const observers: { cb: ResizeObserverCallback; el: Element }[] = [];
let panes: Pane[] = [];

const realRaf = window.requestAnimationFrame;
const realCaf = window.cancelAnimationFrame;
const realRO = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
const widthDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
const heightDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
const realCapture = {
  set: proto.setPointerCapture,
  release: proto.releasePointerCapture,
  has: proto.hasPointerCapture,
};

const sized = (el: HTMLElement, key: "w" | "h"): number => {
  if (!el.isConnected) return 0;
  for (let n: HTMLElement | null = el; n; n = n.parentElement) {
    if (n.dataset[key] !== undefined) return Number(n.dataset[key]);
  }
  return 0;
};

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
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

const settle = () => new Promise((r) => setTimeout(r, 0));

const fire = (host: Element, type: string, at: Point) =>
  act(() => {
    host.dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: at.x, clientY: at.y, detail: 1 }),
    );
  });
const press = (host: Element, at: Point) => fire(host, "pointerdown", at);
const move = (host: Element, at: Point) => fire(host, "pointermove", at);
const release = (host: Element, at: Point) => fire(host, "pointerup", at);
const click = (host: Element, at: Point) => {
  press(host, at);
  release(host, at);
};
const drag = (host: Element, from: Point, to: Point) => {
  press(host, from);
  move(host, { x: from.x + 12, y: from.y - 9 });
  move(host, to);
  release(host, to);
};

let doc: DraftDocument;
let layout: Layout;
let host: HTMLElement;
const osnapWas = useSettingsStore.getState().drafting.osnap;

const cam = () => useAppStore.getState().cameras[activeDocumentId()!]!;
const screen = (w: Point) => worldToScreen(cam(), w.x, w.y);
const viewport = (): ViewportEntity =>
  [...layout.space.all()].find((e): e is ViewportEntity => e.type === "viewport")!;
const sel = () => [...doc.drawing.selected];
/**
 * A point on the window's LEFT edge, half way up — and 2 px INSIDE it, as a hand lands. ⚠ Exactly
 * on the edge, a pick test with no tolerance at all still passed (a mutation survived).
 */
const onFrame = (r: ReturnType<typeof viewportRect>): Point => {
  const p = screen(pt(r.minX, (r.minY + r.maxY) / 2));
  return { x: p.x + 2, y: p.y };
};

beforeEach(async () => {
  resetDocuments();
  resetViewHistories();
  resetCurrentView();
  // No object snap: a release near the sheet's own corner would snap onto it.
  useSettingsStore.getState().setDrafting({ osnap: false });
  const drawing = new Drawing("vpgrips", "vpgrips");
  const session: CommandSession = new CommandSession(drawing, {
    onRepaint: () => bus.emit("session:repaint", undefined),
    onPromptChange: () => queueMicrotask(() => bus.emit("session:state", { busy: session.isBusy })),
    onEcho: () => {},
  });
  doc = { drawing, session };
  drawing.add(makeLine(drawing.nextId(), pt(200, 100), pt(300, 150), drawing.activeLayer));
  layout = drawing.addLayout("Sheet1", { width: 11, height: 8.5 });
  drawing.setActiveSpace(layout.id);
  // The window the drive made: MVIEW Fit, through the command.
  const running = session.run(mviewCommand);
  await settle();
  session.submitText("Fit");
  await settle();
  session.cancel();
  await running;
  historyFor(drawing).clear();
  addDocument(doc);
  act(() => setActiveDocument("vpgrips"));
  const frame = document.createElement("div");
  frame.dataset.w = "1000";
  frame.dataset.h = "800";
  document.body.appendChild(frame);
  const root = createRoot(frame);
  act(() => root.render(<DrawingView drawing={doc.drawing} session={doc.session} />));
  panes.push({ frame, root });
  act(() => {
    for (const o of [...observers]) o.cb([], {} as ResizeObserver);
  });
  act(() => bus.emit("view:command", "extents"));
  host = frame.firstElementChild as HTMLElement;
});

afterEach(async () => {
  doc.session.cancel();
  await act(async () => {
    await settle();
  });
  for (const p of panes) {
    act(() => p.root.unmount());
    p.frame.remove();
  }
  panes = [];
  observers.length = 0;
  resetDocuments();
  useSettingsStore.getState().setDrafting({ osnap: osnapWas });
});

describe("the rig", () => {
  it("frames the sheet, and the window is there", () => {
    expect(viewport(), "MVIEW Fit made no viewport").toBeDefined();
    const r = viewportRect(viewport());
    const a = screen(pt(r.minX, r.minY));
    const b = screen(pt(r.maxX, r.maxY));
    expect(b.x - a.x, "the window is too small on screen to click its frame").toBeGreaterThan(200);
  });
});

describe("⛔ a click on the frame selects the viewport", () => {
  it("on the left edge: selected; inside the window: not", () => {
    const v = viewport();
    const r = viewportRect(v);
    // ⚠ Inside FIRST and off-centre: once it is selected, the centre is a grip.
    click(host, screen(pt(r.minX + (r.maxX - r.minX) / 4, (r.minY + r.maxY) / 2)));
    expect(sel(), "a click inside the window picked the window").toEqual([]);
    click(host, onFrame(r));
    expect(sel()).toEqual([v.id]);
  });

  it("selected, it shows its five grips: four corners and the centre", () => {
    const v = viewport();
    const r = viewportRect(v);
    expect(gripPoints(v)).toEqual([
      { x: r.minX, y: r.minY },
      { x: r.maxX, y: r.minY },
      { x: r.maxX, y: r.maxY },
      { x: r.minX, y: r.maxY },
      v.center,
    ]);
  });
});

describe("⛔ its grips, dragged in the pane", () => {
  it("a CORNER resizes it about the opposite corner, in one undo step", () => {
    const before = viewportRect(viewport());
    click(host, onFrame(before));
    expect(sel()).toEqual([viewport().id]);
    // The top-right corner, in to (8, 6).
    drag(host, screen(pt(before.maxX, before.maxY)), screen(pt(8, 6)));
    const after = viewportRect(viewport());
    expect(after.minX, "the opposite corner moved").toBeCloseTo(before.minX, 6);
    expect(after.minY, "the opposite corner moved").toBeCloseTo(before.minY, 6);
    expect(after.maxX).toBeCloseTo(8, 6);
    expect(after.maxY).toBeCloseTo(6, 6);
    expect(layout.space.get(viewport().id), "the window left the sheet").toBeDefined();
    act(() => historyFor(doc.drawing).undo());
    expect(viewportRect(viewport())).toEqual(before);
  });

  it("every corner anchors its OWN opposite corner", () => {
    // ⚠ Each corner, not one: a mutation swapping two corners' opposites survived the
    // top-right test above alone.
    const corners = (r: ReturnType<typeof viewportRect>) => [
      pt(r.minX, r.minY),
      pt(r.maxX, r.minY),
      pt(r.maxX, r.maxY),
      pt(r.minX, r.maxY),
    ];
    for (let i = 0; i < 4; i++) {
      const before = viewportRect(viewport());
      click(host, onFrame(before));
      const grab = corners(before)[i]!;
      const anchor = corners(before)[(i + 2) % 4]!;
      // A quarter of the way in towards the opposite corner.
      const to = pt(grab.x + (anchor.x - grab.x) / 4, grab.y + (anchor.y - grab.y) / 4);
      drag(host, screen(grab), screen(to));
      const after = corners(viewportRect(viewport()));
      expect(after[(i + 2) % 4]!.x, `corner ${i}: its opposite moved`).toBeCloseTo(anchor.x, 6);
      expect(after[(i + 2) % 4]!.y, `corner ${i}: its opposite moved`).toBeCloseTo(anchor.y, 6);
      expect(after[i]!.x, `corner ${i} did not go where it was dragged`).toBeCloseTo(to.x, 6);
      expect(after[i]!.y, `corner ${i} did not go where it was dragged`).toBeCloseTo(to.y, 6);
      act(() => historyFor(doc.drawing).undo());
      act(() => doc.drawing.clearSelection());
    }
  });

  it("the CENTRE moves it and keeps its size", () => {
    const v = viewport();
    const before = viewportRect(v);
    click(host, onFrame(before));
    drag(host, screen(v.center), screen(pt(v.center.x + 1, v.center.y - 0.5)));
    const after = viewportRect(viewport());
    expect(after.maxX - after.minX).toBeCloseTo(before.maxX - before.minX, 9);
    expect(after.maxY - after.minY).toBeCloseTo(before.maxY - before.minY, 9);
    expect(viewport().center.x).toBeCloseTo(v.center.x + 1, 6);
    expect(viewport().center.y).toBeCloseTo(v.center.y - 0.5, 6);
  });
});
