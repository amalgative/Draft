// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DrawingView } from "./DrawingView";
import { CommandSession } from "../commands/session";
import { zoomCommand } from "../commands/view/zoom";
import { textEditCommand } from "../commands/draw/textCommands";
import { Drawing } from "../engine/scene/drawing";
import { makeLine, makeText, type LineEntity, type TextEntity } from "../engine/scene/entity";
import { pt, type Point } from "../engine/geometry/vec";
import { bus } from "../ipc/bus";
import { useAppStore } from "../state/appStore";
import { useSettingsStore } from "../state/settingsStore";
import {
  activeDocumentId,
  addDocument,
  resetDocuments,
  setActiveDocument,
  type DraftDocument,
} from "../state/documents";
import { resetViewHistories } from "../engine/viewport/viewHistory";
import { resetCurrentView } from "../engine/render3d/currentView";
import { worldToScreen } from "../engine/viewport/camera";

/**
 * ⛔⛔ **SELECTING AND GRIP EDITING WERE UNRELIABLE IN BOTH DIRECTIONS** (reported
 * 2026-10-07, on 0.6.5): *sometimes a click or a grip drag does nothing;
 * sometimes an object gets selected or a grip edit starts when the drafter did
 * not intend it.*
 *
 * Each `describe` below is one mechanism, and each was RED on the code it fixes:
 *
 * 1. **An off-centre click on a grip was a STRETCH, not a heat.** The release was
 *    measured from the grip's CENTRE, and the grip answers 8 px around it while
 *    a click is anything under 4 — so a motionless click 4–8 px off-centre moved
 *    the grip to the cursor and cooled it.
 * 2. **A drag the platform cancelled stayed a drag for ever.** Nothing but
 *    `pointerup` ended a grip drag, so a `pointercancel`, a lost capture or the
 *    window losing focus left it `dragging`: the next click on empty space did
 *    nothing and the ghost followed the cursor.
 * 3. **A real-time ZOOM could outlive its command** in a pane whose document was
 *    not the active one when the command ended — the end event is gated to the
 *    active document's pane — and every later left press there was a zoom.
 * 4. **The grip grabbed was the first SELECTED, not the nearest**, and every
 *    endpoint within 8 px of the cursor joined it — so two different lines'
 *    ends a few pixels apart were welded together by one drag.
 * 5. **Clicking away from the in-place text editor did not finish it.** The
 *    caret rule's `preventDefault` stops the textarea's blur, which is what
 *    commits, and the click was then consumed by "closing" an editor that stayed
 *    open. ⚠ jsdom has no default actions at all, so here the red shows only
 *    that the PANE never commits; that WebKitGTK's blur is suppressed rests on
 *    the caret rule's own measured claim, and is the PM's to drive.
 * 6. **Selection cycling outlived the selection it made**: click, Esc, click at
 *    the same spot selected the entity UNDER the one just picked.
 * 7. **Cycling stepped to anything within the pickbox**, so a repeat click on a
 *    selected line near a crossing selected the OTHER line. §3.2 says "exactly
 *    overlapping", and it was ruled to mean that (`overlapsExactlyAt`).
 *
 * ⚠ The REAL `DrawingView`, mounted, with pointer events dispatched on its host,
 * because every one of these was in the WIRING between handlers. The rig is
 * `hiddenTabViews.test.tsx`'s: a size stub that answers 0 for a detached node
 * (a background tab), a held ResizeObserver, and no animation frames.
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
  // jsdom has no pointer capture; the pane only needs the calls to exist.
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

const layout = () => {
  act(() => {
    for (const o of [...observers]) o.cb([], {} as ResizeObserver);
  });
};

const settle = () => new Promise((r) => setTimeout(r, 0));

/** A document wired as `App.tsx` wires one: repaint and state go on the bus. */
const documentNamed = (id: string): DraftDocument => {
  const drawing = new Drawing(id, id);
  const session: CommandSession = new CommandSession(drawing, {
    onRepaint: () => bus.emit("session:repaint", undefined),
    onPromptChange: () => queueMicrotask(() => bus.emit("session:state", { busy: session.isBusy })),
    onEcho: () => {},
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
const hide = (p: Pane) => p.frame.remove();
const show = (p: Pane) => document.body.appendChild(p.frame);
const hostOf = (p: Pane) => p.frame.firstElementChild as HTMLElement;

/** The ACTIVE drawing's camera — the one the readout shows. */
const cam = () => useAppStore.getState().cameras[activeDocumentId()!]!;
const screen = (w: Point) => worldToScreen(cam(), w.x, w.y);

type Mods = { shiftKey?: boolean; ctrlKey?: boolean; detail?: number };
const fire = (host: Element, type: string, at: Point, mods: Mods = {}) =>
  act(() => {
    host.dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: at.x,
        clientY: at.y,
        detail: mods.detail ?? 1,
        shiftKey: mods.shiftKey ?? false,
        ctrlKey: mods.ctrlKey ?? false,
      }),
    );
  });
const press = (host: Element, at: Point, mods?: Mods) => fire(host, "pointerdown", at, mods);
const move = (host: Element, at: Point, mods?: Mods) => fire(host, "pointermove", at, mods);
const release = (host: Element, at: Point, mods?: Mods) => fire(host, "pointerup", at, mods);
const click = (host: Element, at: Point, mods?: Mods) => {
  press(host, at, mods);
  release(host, at, mods);
};
const off = (p: Point, dx: number, dy = 0): Point => ({ x: p.x + dx, y: p.y + dy });

const key = (k: string): KeyboardEvent => {
  const ev = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true });
  act(() => {
    document.body.dispatchEvent(ev);
  });
  return ev;
};
/** Whether a grip is HOT: §6.11's Enter cycles its mode, and nothing else here takes Enter. */
const gripIsHot = () => key("Enter").defaultPrevented;

let doc: DraftDocument;
let pane: Pane;
let line: LineEntity;
const osnapWas = useSettingsStore.getState().drafting.osnap;

const lineNow = (id = line.id) => doc.drawing.get(id) as LineEntity;
const sel = () => [...doc.drawing.selected].sort();

beforeEach(() => {
  resetDocuments();
  resetViewHistories();
  resetCurrentView();
  // ⚠ No object snap: a release near a line's own end would snap back ONTO it,
  // and a stretch to where the grip already was is invisible to a geometry check.
  useSettingsStore.getState().setDrafting({ osnap: false });
  doc = documentNamed("grips");
  line = makeLine(doc.drawing.nextId(), pt(0, 0), pt(100, 0), doc.drawing.activeLayer);
  doc.drawing.add(line);
  // A second line far off, so EXTENTS frames a box rather than a sliver.
  doc.drawing.add(makeLine(doc.drawing.nextId(), pt(0, 60), pt(100, 60), doc.drawing.activeLayer));
  addDocument(doc);
  act(() => setActiveDocument("grips"));
  pane = mount(doc);
  layout();
  act(() => bus.emit("view:command", "extents"));
});

afterEach(async () => {
  for (const p of panes) {
    p.doc.session.cancel();
  }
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
  it("frames the drawing, so a world point has a screen point", () => {
    expect(cam().scale).toBeGreaterThan(2);
    const a = screen(pt(0, 0));
    const b = screen(pt(100, 0));
    expect(b.x - a.x).toBeGreaterThan(200);
  });
});

describe("selection still works (regressions)", () => {
  it("a plain click on a line selects it, and a click on empty space clears it", () => {
    const host = hostOf(pane);
    click(host, screen(pt(50, 0)));
    expect(sel()).toEqual([line.id]);
    click(host, screen(pt(50, 30)));
    expect(sel()).toEqual([]);
  });

  it("Ctrl adds and Shift removes", () => {
    const host = hostOf(pane);
    const other = [...doc.drawing.all()].find((e) => e.id !== line.id)!;
    click(host, screen(pt(50, 0)));
    click(host, screen(pt(50, 60)), { ctrlKey: true });
    expect(sel()).toEqual([line.id, other.id].sort());
    click(host, screen(pt(30, 0)), { shiftKey: true });
    expect(sel()).toEqual([other.id]);
  });

  it("a left-to-right window selects what it encloses, and only that", () => {
    const host = hostOf(pane);
    const from = screen(pt(-10, -10));
    const to = screen(pt(110, 10));
    press(host, from);
    move(host, off(from, 20, -5));
    move(host, to);
    release(host, to);
    expect(sel()).toEqual([line.id]);
  });
});

describe("6. selection cycling resumes only from the selection it made", () => {
  /** A second line lying exactly on `line` — the duplicate an import leaves. */
  const twin = () => {
    const d = makeLine(doc.drawing.nextId(), pt(0, 0), pt(100, 0), doc.drawing.activeLayer);
    act(() => doc.drawing.add(d));
    return d;
  };

  it("the control: repeated clicks at one spot walk through exactly overlapping lines (§3.2)", () => {
    const host = hostOf(pane);
    const d = twin();
    click(host, screen(pt(30, 0)));
    const first = sel();
    click(host, screen(pt(30, 0)));
    expect(sel()).not.toEqual(first);
    expect([...first, ...sel()].sort()).toEqual([line.id, d.id].sort());
  });

  it("⛔ after Esc clears the set, a click at the same spot picks the TOP one again", () => {
    const host = hostOf(pane);
    twin();
    click(host, screen(pt(30, 0)));
    const first = sel();
    // App's Esc: the selection is cleared outside this pane.
    act(() => doc.drawing.clearSelection());
    click(host, screen(pt(30, 0)));
    // ⛔ Was: the cycle remembered the first pick and skipped it, so the click
    // selected the line UNDER the one the drafter had just been looking at.
    expect(sel()).toEqual(first);
  });
});

/**
 * §3.2: cycling steps ONLY through objects that EXACTLY overlap (the ruling of
 * 2026-10-07). The definition is `overlapsExactlyAt`'s — one lies on the other
 * throughout the pickbox — and these drive it through real clicks.
 */
describe("7. a repeat click cycles only through EXACTLY overlapping objects", () => {
  const add = (a: Point, b: Point) => {
    const e = makeLine(doc.drawing.nextId(), a, b, doc.drawing.activeLayer);
    act(() => doc.drawing.add(e));
    return e;
  };
  /** Three clicks at one screen point; the selection after each. */
  const thrice = (at: Point) => {
    const host = hostOf(pane);
    const out: string[][] = [];
    for (let i = 0; i < 3; i++) {
      click(host, at);
      out.push(sel());
    }
    return out;
  };

  /**
   * ⚠ Every crossing here is at x = 30, well clear of every GRIP: a selected
   * line's grips win a click within 8 px, and the first draft of these tests
   * crossed at x = 50 — both lines' MIDPOINT grips — so the repeat click heated
   * a grip, the selection never changed, and the tests passed with the old
   * cycling restored. The mutation run is what showed it.
   */
  const crossing = () => add(pt(30, -30), pt(30, 50));

  it("⛔ crossing lines: a repeat click on the crossing KEEPS the line it picked", () => {
    crossing();
    const [a, b, c] = thrice(screen(pt(30, 0)));
    expect(a).toHaveLength(1);
    // ⛔ Was: the second click selected the OTHER line.
    expect(b).toEqual(a);
    expect(c).toEqual(a);
  });

  it("⛔ a click 3 px from the crossing keeps the line clicked, on every click", () => {
    const cross = crossing();
    // On the vertical line, 3 px above the horizontal one: both within the pickbox.
    const [a, b, c] = thrice(off(screen(pt(30, 0)), 0, -3));
    expect(a).toEqual([cross.id]);
    expect(b).toEqual([cross.id]);
    expect(c).toEqual([cross.id]);
  });

  it("⛔ a repeat click that drifts TOWARDS the crossing keeps the line first clicked", () => {
    crossing();
    const host = hostOf(pane);
    // 7 px along the horizontal from the crossing: only it is under the pickbox.
    click(host, off(screen(pt(30, 0)), 7, 0));
    expect(sel()).toEqual([line.id]);
    // 3 px nearer — still the same spot to the cycle, and now the vertical line
    // is under the pickbox too, and on top in draw order.
    click(host, off(screen(pt(30, 0)), 4, 0));
    expect(sel()).toEqual([line.id]);
  });

  it("duplicates: the repeat click steps to the twin, and the third comes back round", () => {
    const d = add(pt(0, 0), pt(100, 0));
    const [a, b, c] = thrice(screen(pt(30, 0)));
    expect([...a, ...b].sort()).toEqual([line.id, d.id].sort());
    expect(c).toEqual(a);
  });

  it("duplicates with a line CROSSING them between, in draw order: the cycle skips the crossing line", () => {
    // Draw order: `line`, then the crossing line, then the duplicate — so the
    // pick stack under the crossing point holds the crossing line between them.
    const cross = crossing();
    const d = add(pt(0, 0), pt(100, 0));
    // 2 px along the horizontal from the crossing, so it is still under the pickbox.
    const at = off(screen(pt(30, 0)), 2, 0);
    const seen = thrice(at).flat();
    expect(new Set(seen)).toEqual(new Set([line.id, d.id]));
    expect(seen).not.toContain(cross.id);
  });

  it("a partial collinear overlap cycles inside the shared span", () => {
    // `line` is 0..100; this one runs on from 60 to 160.
    const tail = add(pt(60, 0), pt(160, 0));
    const [a, b] = thrice(screen(pt(80, 0)));
    expect([...a, ...b].sort()).toEqual([line.id, tail.id].sort());
  });

  it("a short line lying on a long one is reached by cycling", () => {
    // ⚠ Clicked well clear of every grip: once a line is selected, a click
    // within 8 px of one of its grips heats the grip instead of picking — which
    // is how this test first failed, and is right. Near its own END the rule is
    // pinned in `exactOverlap.test.ts`.
    const short = add(pt(40, 0), pt(60, 0));
    const seen = thrice(screen(pt(56, 0))).flat();
    expect(seen).toContain(short.id);
    expect(seen).toContain(line.id);
  });
});

describe("1. a click on a grip HEATS it, wherever inside the grip it lands", () => {
  const end = () => screen(pt(100, 0));

  it("a centre click heats; the next click places it there", () => {
    const host = hostOf(pane);
    act(() => doc.drawing.setSelection([line.id]));
    click(host, end());
    expect(lineNow().b).toEqual(pt(100, 0));
    expect(gripIsHot(), "a centre click heats the grip").toBe(true);
    // Enter cycled the mode; cycle it back round to Stretch (five modes).
    for (let i = 0; i < 4; i++) key("Enter");
    const dest = screen(pt(120, 20));
    click(host, dest);
    expect(lineNow().b.x).toBeCloseTo(120, 6);
    expect(lineNow().b.y).toBeCloseTo(20, 6);
  });

  it("⛔ a motionless click 6 px off-centre heats the grip and moves NOTHING", () => {
    const host = hostOf(pane);
    act(() => doc.drawing.setSelection([line.id]));
    // Inside the grip's 8 px hit radius, beyond the 4 px click threshold.
    const at = off(end(), 6, 0);
    click(host, at);
    // ⛔ Was: the line's end moved to the cursor — a stretch nobody dragged.
    expect(lineNow().b).toEqual(pt(100, 0));
    expect(gripIsHot(), "the click heated the grip").toBe(true);
  });

  it("a press off-centre that then DRAGS still stretches to the release", () => {
    const host = hostOf(pane);
    act(() => doc.drawing.setSelection([line.id]));
    const at = off(end(), 6, 0);
    const dest = screen(pt(130, 25));
    press(host, at);
    move(host, off(at, 10, -10));
    move(host, dest);
    release(host, dest);
    expect(lineNow().b.x).toBeCloseTo(130, 6);
    expect(lineNow().b.y).toBeCloseTo(25, 6);
    expect(gripIsHot(), "a committed drag leaves nothing hot").toBe(false);
  });
});

describe("2. a drag the platform ends without a release does not stay a drag", () => {
  const startDrag = () => {
    const host = hostOf(pane);
    act(() => doc.drawing.setSelection([line.id]));
    const g = screen(pt(100, 0));
    press(host, g);
    move(host, off(g, 30, -30));
    return host;
  };
  /** Afterwards the pane must behave as if idle: nothing edited, clicks select. */
  const expectIdle = (host: HTMLElement) => {
    expect(lineNow().b, "nothing was edited").toEqual(pt(100, 0));
    expect(gripIsHot(), "no grip left hot").toBe(false);
    // ⛔ Was: `if (gripEditRef.current) return;` — a click on empty space did
    // nothing at all, and the selection could not be cleared.
    click(host, screen(pt(50, 30)));
    expect(sel()).toEqual([]);
    click(host, screen(pt(50, 0)));
    expect(sel()).toEqual([line.id]);
  };

  it("pointercancel", () => {
    const host = startDrag();
    fire(host, "pointercancel", screen(pt(110, 10)));
    expectIdle(host);
  });

  it("lostpointercapture with no pointerup", () => {
    const host = startDrag();
    fire(host, "lostpointercapture", screen(pt(110, 10)));
    expectIdle(host);
  });

  it("the window losing focus mid-drag", () => {
    const host = startDrag();
    act(() => {
      window.dispatchEvent(new FocusEvent("blur"));
    });
    expectIdle(host);
  });

  it("lostpointercapture AFTER a release changes nothing the release decided", () => {
    // The browser fires it after every pointerup that held capture, so it must
    // not cool a grip a click has just heated.
    const host = hostOf(pane);
    act(() => doc.drawing.setSelection([line.id]));
    const g = screen(pt(100, 0));
    click(host, g);
    fire(host, "lostpointercapture", g);
    expect(gripIsHot()).toBe(true);
  });

  it("a marquee cancelled by the platform selects nothing, and the next one works", () => {
    const host = hostOf(pane);
    const from = screen(pt(-10, -10));
    press(host, from);
    move(host, screen(pt(110, 10)));
    fire(host, "pointercancel", screen(pt(110, 10)));
    // A release arriving late must not complete the abandoned window.
    release(host, screen(pt(110, 10)));
    expect(sel()).toEqual([]);
    press(host, from);
    move(host, screen(pt(110, 10)));
    release(host, screen(pt(110, 10)));
    expect(sel()).toEqual([line.id]);
  });

  it("Esc during a window selection abandons it", () => {
    const host = hostOf(pane);
    const from = screen(pt(-10, -10));
    press(host, from);
    move(host, screen(pt(110, 10)));
    key("Escape");
    release(host, screen(pt(110, 10)));
    expect(sel()).toEqual([]);
  });

  it("a release that never arrived AT ALL — no cancel either — is healed by the next press", () => {
    // Whatever swallowed the release, the next left press proves the button
    // went up in between, so the drag it interrupts is over.
    const host = startDrag();
    click(host, screen(pt(50, 30)));
    expectIdle(host);
  });

  it("Esc during a grip DRAG abandons the edit; the release edits nothing", () => {
    const host = startDrag();
    key("Escape");
    release(host, screen(pt(130, 30)));
    expect(lineNow().b).toEqual(pt(100, 0));
    expect(gripIsHot()).toBe(false);
  });
});

describe("4. the grip grabbed is the NEAREST, and only coincident grips join it", () => {
  it("⛔ two lines' ends 6 px apart: the one under the cursor moves, the other stays", () => {
    const host = hostOf(pane);
    const gapWorld = 6 / cam().scale;
    // `near` ends 6 px to the RIGHT of `line`'s end; `line` is first in the
    // selection, which is the order the candidates are built in.
    const near = makeLine(doc.drawing.nextId(), pt(100 + gapWorld, 40), pt(100 + gapWorld, 0), doc.drawing.activeLayer);
    act(() => doc.drawing.add(near));
    act(() => doc.drawing.setSelection([line.id, near.id]));
    const nearEnd = screen(pt(100 + gapWorld, 0));
    // 1 px from `near`'s end, 5 px from `line`'s: both within the 8 px radius.
    const at = off(nearEnd, 1, 0);
    const dest = screen(pt(140, -20));
    press(host, at);
    move(host, off(at, 15, 15));
    move(host, dest);
    release(host, dest);
    const moved = doc.drawing.get(near.id) as LineEntity;
    expect(moved.b.x, "the nearer end moved").toBeCloseTo(140, 6);
    // ⛔ Was: `line`'s end was the primary, and both ends were welded at the drop.
    expect(lineNow().b, "the other line's end stayed").toEqual(pt(100, 0));
  });

  it("a shared corner still moves BOTH lines (the reason grips join at all)", () => {
    const host = hostOf(pane);
    const leg = makeLine(doc.drawing.nextId(), pt(100, 0), pt(100, 40), doc.drawing.activeLayer);
    act(() => doc.drawing.add(leg));
    act(() => doc.drawing.setSelection([line.id, leg.id]));
    const corner = screen(pt(100, 0));
    const dest = screen(pt(120, -10));
    press(host, off(corner, 2, 1));
    move(host, off(corner, 20, 20));
    move(host, dest);
    release(host, dest);
    expect(lineNow().b.x).toBeCloseTo(120, 6);
    const legNow = doc.drawing.get(leg.id) as LineEntity;
    expect(legNow.a.x).toBeCloseTo(120, 6);
    expect(legNow.a.y).toBeCloseTo(-10, 6);
  });
});

describe("3. a real-time ZOOM never outlives its command in a pane", () => {
  const startRealtime = async (d: DraftDocument) => {
    const running = d.session.run(zoomCommand);
    await act(async () => {
      await settle();
    });
    await act(async () => {
      d.session.submitText("");
      await settle();
    });
    // ⚠ Boxed: an async function returning the bare promise would ADOPT it, and
    // the caller would wait for the whole command instead of its first prompt.
    return { running };
  };
  const drag = (host: Element) => {
    const a = screen(pt(50, 30));
    press(host, a);
    move(host, off(a, 0, -40));
    move(host, off(a, 0, -80));
    release(host, off(a, 0, -80));
  };

  it("the control: in its own tab the mode zooms on a drag, and Esc ends it", async () => {
    const { running } = await startRealtime(doc);
    const host = hostOf(pane);
    const before = cam().scale;
    drag(host);
    expect(cam().scale, "rig: real-time zoom is on").not.toBeCloseTo(before, 6);
    await act(async () => {
      doc.session.cancel();
      await settle();
    });
    await running;
    expect(cam().scale, "Esc went back").toBeCloseTo(before, 9);
    const back = cam().scale;
    drag(host);
    expect(cam().scale, "a drag after the mode ends is not a zoom").toBeCloseTo(back, 9);
  });

  it("⛔ ended while ANOTHER tab was in front, the mode does not survive in its own pane", async () => {
    const other = documentNamed("other");
    other.drawing.add(makeLine(other.drawing.nextId(), pt(0, 0), pt(10, 10), other.drawing.activeLayer));
    const { running } = await startRealtime(doc);
    // ⚠ Opened AFTER the mode began — `addDocument` fronts the new tab, and a
    // ZOOM started with another tab in front never reaches this pane at all.
    addDocument(other);

    // To the other tab, with the ZOOM still running in this one.
    hide(pane);
    act(() => setActiveDocument("other"));
    const b = mount(other);
    layout();
    // This drawing's ZOOM ends while it is NOT the active document: anything
    // that cancels a background tab's session (a driver, or this pane's own
    // right-click Cancel if a split beside it kept the active tab — not yet
    // driven) sends the end event to a pane the gate tells to ignore it.
    await act(async () => {
      doc.session.cancel();
      await settle();
    });
    await running;
    expect(doc.session.isBusy, "rig: the command is over").toBe(false);

    // Back.
    hide(b);
    show(pane);
    act(() => setActiveDocument("grips"));
    layout();
    const before = cam().scale;
    const host = hostOf(pane);
    // ⛔ Was: the left press started a zoom drag, for ever, with no command
    // running to end it.
    drag(host);
    expect(cam().scale).toBeCloseTo(before, 9);
    // And a click selects again.
    click(host, screen(pt(50, 0)));
    expect(sel()).toEqual([line.id]);
  });

  it("switching tabs with the ZOOM STILL RUNNING keeps the mode for the return", async () => {
    // ⚠ Deliberately NOT ended by a tab switch: the command is per document and
    // still holds its real-time prompt in this tab, so ending the pane's half
    // would leave a prompt promising a drag that does nothing.
    const other = documentNamed("other");
    other.drawing.add(makeLine(other.drawing.nextId(), pt(0, 0), pt(10, 10), other.drawing.activeLayer));
    const { running } = await startRealtime(doc);
    // ⚠ Opened AFTER the mode began — `addDocument` fronts the new tab, and a
    // ZOOM started with another tab in front never reaches this pane at all.
    addDocument(other);
    hide(pane);
    act(() => setActiveDocument("other"));
    const b = mount(other);
    layout();
    hide(b);
    show(pane);
    act(() => setActiveDocument("grips"));
    layout();
    const before = cam().scale;
    drag(hostOf(pane));
    expect(cam().scale).not.toBeCloseTo(before, 6);
    await act(async () => {
      doc.session.submitText("");
      await settle();
    });
    await running;
  });
});

describe("5. clicking away from the in-place text editor finishes it", () => {
  it("⛔ the click commits what was typed, and the editor closes", async () => {
    const text = makeText(doc.drawing.nextId(), pt(10, 30), "OLD", 5, doc.drawing.activeLayer) as TextEntity;
    doc.drawing.add(text);
    act(() => doc.drawing.setSelection([text.id]));
    const running = doc.session.run(textEditCommand);
    await act(async () => {
      await settle();
    });
    const area = pane.frame.querySelector("textarea");
    expect(area, "rig: the editor opened").not.toBeNull();
    // Typed into, as a drafter would — through React's own value setter.
    act(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      set.call(area, "NEW");
      area!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(document.activeElement, "rig: the editor has the caret").toBe(area);

    // Click the canvas, well away from the text.
    await act(async () => {
      click(hostOf(pane), screen(pt(80, 50)));
      await settle();
    });
    // ⛔ Was: the caret rule's preventDefault kept focus in the textarea, so it
    // never blurred, nothing committed, and the click was spent "closing" an
    // editor that was still open.
    expect((doc.drawing.get(text.id) as TextEntity).content).toBe("NEW");
    expect(pane.frame.querySelector("textarea")).toBeNull();
    expect(doc.session.isBusy).toBe(false);
    await running;
  });
});
