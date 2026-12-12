// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { View3D } from "./View3D";
import { CommandSession } from "../commands/session";
import { chamferSolidCommand } from "../commands/draw3d/chamferCommand";
import { Drawing } from "../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../engine/scene/entity";
import type { SolidPrimitive } from "../engine/scene/solid";
import type { Point3 } from "../engine/render3d/wireframe";
import { pt } from "../engine/geometry/vec";
import { bus } from "../ipc/bus";
import { t } from "../i18n/t";
import { useSettingsStore } from "../state/settingsStore";
import { addDocument, resetDocuments, setActiveDocument, type DraftDocument } from "../state/documents";
import { paneCamera, resetCurrentView, type ViewCamera } from "../engine/render3d/currentView";
import { resetPaneStyles } from "../engine/render3d/paneStyle";
import { setSubobjectSelection } from "../engine/render3d/subobjectSelection";
import { setChamferDistances } from "../commands/modify/filletCommands";
import { applyVisualStyle } from "../commands/view/visualStyleCommands";

/**
 * ⛔⛔ **CHAMFERSOLID'S BASE-SURFACE OUTLINE WAS NEVER DRAWN IN THE 3D PANE** —
 * found by the PM driving the built app (2026-10-03): BOX, 3D, CHAMFERSOLID,
 * the edge typed as `40,15,20`; the prompt asked "Enter surface selection
 * option" and no accent line was anywhere on the box, before or after moving
 * the mouse over the pane.
 *
 * **The break, measured here:** the command writes the outline into
 * `session.ghost` and then asks a STRING question (Next/OK). `getString` posted
 * the prompt and emitted no repaint, and the 3D pane repaints its chrome canvas
 * only on `session:repaint` — and on a pointer move only while a POINT is
 * wanted, which a keyword prompt is not. So the buffer held the outline and no
 * pane was told to draw it. (The 2D pane also repaints on `session:state`, so
 * there it appeared.) The earlier tests asserted the BUFFER and never a pane,
 * which is exactly the gap: `testingIngredientsNotWiring`.
 *
 * ⚠⚠ **This mounts the real `View3D`** with a RECORDING 2D context on its
 * chrome canvas, and asserts strokes at the PROJECTED positions of the face's
 * corners — projected here by an orthographic camera rebuilt from the camera the
 * pane publishes (`paneCamera`), not by the pane's own projector.
 *
 * The wiring of `onRepaint` and `onPromptChange` is `App.tsx`'s, copied: a
 * repaint is a `session:repaint`, a prompt change a `session:state` one
 * microtask later.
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

const W = 800;
const H = 600;

/** A segment some canvas stroked, in CSS px, since that canvas was last cleared. */
type Seg = { a: { x: number; y: number }; b: { x: number; y: number } };

/**
 * A 2D context that remembers what is ON the canvas: every stroked segment since
 * the last `clearRect`, in the coordinates the pane passed — CSS px. The pane's
 * `setTransform` is its devicePixelRatio, 1 in jsdom, and falls to the no-op.
 */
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
  const rec = r;
  // Everything the pane calls that is not recorded is a no-op; `measureText`
  // answers a width so a label path does not throw.
  return new Proxy(rec, {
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

const realRaf = window.requestAnimationFrame;
const realCaf = window.cancelAnimationFrame;
const realRO = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
const realGetContext = HTMLCanvasElement.prototype.getContext;
const realCW = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
const realCH = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
let transitionMs = 0;
const stubbed: string[] = [];

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom has no pointer capture; the pane's pointerup asks for it. Absent, the
  // release threw AFTER the click had answered — an unhandled error, not a fail.
  const proto = Element.prototype as unknown as Record<string, unknown>;
  for (const [k, f] of [
    ["hasPointerCapture", () => false],
    ["setPointerCapture", () => {}],
    ["releasePointerCapture", () => {}],
  ] as const) {
    if (proto[k] === undefined) {
      proto[k] = f;
      stubbed.push(k);
    }
  }
  window.requestAnimationFrame = () => 1;
  window.cancelAnimationFrame = () => {};
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string) {
    return kind === "2d" ? contextFor(this) : null;
  } as never;
  // A real size, so the projection spreads the box over the pane rather than
  // into the one pixel `size()`'s floor would give.
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => W });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => H });
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  transitionMs = useSettingsStore.getState().drafting.viewTransitionMs;
  useSettingsStore.getState().setDrafting({ viewTransitionMs: 0 });
});

afterAll(() => {
  for (const k of stubbed.splice(0)) delete (Element.prototype as unknown as Record<string, unknown>)[k];
  window.requestAnimationFrame = realRaf;
  window.cancelAnimationFrame = realCaf;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = realRO;
  HTMLCanvasElement.prototype.getContext = realGetContext;
  if (realCW) Object.defineProperty(HTMLElement.prototype, "clientWidth", realCW);
  if (realCH) Object.defineProperty(HTMLElement.prototype, "clientHeight", realCH);
  useSettingsStore.getState().setDrafting({ viewTransitionMs: transitionMs });
});

const PANE = "drawing3d:box";
let doc: DraftDocument;
let mounted: { frame: HTMLDivElement; root: Root } | null = null;
let echoes: string[] = [];
let osnapWas = true;
let styleWas = useSettingsStore.getState().drafting.visualStyle;

/** The PM's box: BOX `0,0,0`, `40,30`, height 20 — its base centred at (20,15). */
const BOX = { kind: "box", length: 40, width: 30, height: 20 } as SolidPrimitive;

beforeEach(() => {
  osnapWas = useSettingsStore.getState().drafting.osnap;
  styleWas = useSettingsStore.getState().drafting.visualStyle;
  resetDocuments();
  resetCurrentView();
  resetPaneStyles();
  echoes = [];
  const drawing = new Drawing("box", "box");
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
    onEcho: (text) => echoes.push(text),
  });
  doc = { drawing, session };
  addDocument(doc);
  act(() => setActiveDocument("box"));
  const frame = document.createElement("div");
  document.body.appendChild(frame);
  const root = createRoot(frame);
  act(() => root.render(<View3D drawing={doc.drawing} session={doc.session} paneId={PANE} />));
  mounted = { frame, root };
});

afterEach(async () => {
  doc.session.cancel();
  await settle();
  useSettingsStore.getState().setDrafting({ osnap: osnapWas, visualStyle: styleWas });
  if (mounted) {
    const m = mounted;
    act(() => m.root.unmount());
    m.frame.remove();
  }
  mounted = null;
  resetDocuments();
  setSubobjectSelection(null);
  setChamferDistances(0, 0);
});

const settle = () => new Promise((r) => setTimeout(r, 0));

/**
 * World → pane px, from the camera the pane PUBLISHES — an orthographic camera
 * looking at `target` from (azimuth, elevation), world +Z up, no roll; the
 * frustum `halfHeight` tall and `halfHeight × W/H` wide.
 */
function projectorOf(c: ViewCamera): (p: Point3) => { x: number; y: number } {
  if (c.roll) throw new Error("rig: this projector has no roll");
  const ce = Math.cos(c.elevation);
  // Camera → target.
  const d = { x: -ce * Math.cos(c.azimuth), y: -ce * Math.sin(c.azimuth), z: -Math.sin(c.elevation) };
  // right = d × up, up = right × d.
  const rx = d.y * 1 - d.z * 0;
  const ry = d.z * 0 - d.x * 1;
  const rl = Math.hypot(rx, ry);
  const right = { x: rx / rl, y: ry / rl, z: 0 };
  const up = {
    x: right.y * d.z - right.z * d.y,
    y: right.z * d.x - right.x * d.z,
    z: right.x * d.y - right.y * d.x,
  };
  const halfW = c.halfHeight * (W / H);
  return (p) => {
    const v = { x: p.x - c.target.x, y: p.y - c.target.y, z: p.z - c.target.z };
    const sx = (v.x * right.x + v.y * right.y + v.z * right.z) / halfW;
    const sy = (v.x * up.x + v.y * up.y + v.z * up.z) / c.halfHeight;
    return { x: ((sx + 1) / 2) * W, y: ((1 - sy) / 2) * H };
  };
}

/** What is on the 3D pane's chrome canvas now. */
function chrome(): Seg[] {
  const canvases = [...(mounted?.frame.querySelectorAll("canvas") ?? [])];
  return canvases.flatMap((c) => recorders.get(c)?.visible ?? []);
}

const close = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) < 0.5;

/** Whether the pane's chrome shows the world segment `a`–`b`, in either direction. */
function shows(a: Point3, b: Point3): boolean {
  const c = paneCamera(PANE);
  if (!c) throw new Error("the pane published no camera — the rig is blind");
  const pr = projectorOf(c);
  const pa = pr(a);
  const pb = pr(b);
  return chrome().some((s) => (close(s.a, pa) && close(s.b, pb)) || (close(s.a, pb) && close(s.b, pa)));
}

const P = (x: number, y: number, z: number): Point3 => ({ x, y, z });
/** The +x face (x = 40) — the kernel's first face of the +x+z edge. */
const PLUS_X: [Point3, Point3][] = [
  [P(40, 0, 0), P(40, 30, 0)],
  [P(40, 30, 0), P(40, 30, 20)],
  [P(40, 30, 20), P(40, 0, 20)],
  [P(40, 0, 20), P(40, 0, 0)],
];
/** The top face (z = 20) — Next's. */
const TOP: [Point3, Point3][] = [
  [P(0, 0, 20), P(40, 0, 20)],
  [P(40, 0, 20), P(40, 30, 20)],
  [P(40, 30, 20), P(0, 30, 20)],
  [P(0, 30, 20), P(0, 0, 20)],
];

async function type(line: string) {
  await act(async () => {
    doc.session.submitText(line);
    await settle();
  });
}

async function startChamfer() {
  await act(async () => {
    void doc.session.run(chamferSolidCommand);
    await settle();
  });
}

type Px = { x: number; y: number };
/** Where a WORLD point is on the pane, by this file's own projector. */
const px = (q: Point3): Px => projectorOf(paneCamera(PANE)!)(q);
const asPx = (q: Point3 | Px): Px => ("z" in q ? px(q) : q);

/** Move the cursor over the pane to a pixel, or to where a WORLD point projects. */
async function hover(q: Point3 | Px) {
  const at = asPx(q);
  const host = mounted!.frame.firstElementChild as HTMLElement;
  const target = host.querySelector("canvas")?.parentElement ?? host;
  await act(async () => {
    target.dispatchEvent(new MouseEvent("pointermove", { clientX: at.x, clientY: at.y, bubbles: true }));
    await settle();
  });
}

/** A left click there — down and up, with no travel. */
async function click(q: Point3 | Px) {
  const at = asPx(q);
  const host = mounted!.frame.firstElementChild as HTMLElement;
  const target = host.querySelector("canvas")?.parentElement ?? host;
  await act(async () => {
    target.dispatchEvent(new MouseEvent("pointerdown", { clientX: at.x, clientY: at.y, button: 0, bubbles: true }));
    target.dispatchEvent(new MouseEvent("pointerup", { clientX: at.x, clientY: at.y, button: 0, bubbles: true }));
    await settle();
  });
}

describe("CHAMFERSOLID's highlight is DRAWN by the 3D pane", () => {

  it("rig: the pane's chrome and this projector agree — the edge under the cursor is drawn where it is projected", async () => {
    // ⚠ The control. A POINT prompt's preview on a pointer move was always
    // repainted; if this fails, every assertion below is the rig's.
    await startChamfer();
    // The +x+z edge's MIDPOINT — a midpoint snap fires, so the pick is 3D.
    await hover(P(40, 15, 20));
    expect(shows(P(40, 0, 20), P(40, 30, 20)), "the edge-under-cursor preview").toBe(true);
    // A vertical edge's midpoint too.
    await hover(P(40, 0, 10));
    expect(shows(P(40, 0, 0), P(40, 0, 20))).toBe(true);
  });

  it("⛔ between snap points the hover previews the edge — and a click there TAKES it (decided 2026-10-03)", async () => {
    /**
     * ⛔ Was, measured 2026-10-03 and pinned here: the edge prompt's preview ran
     * only for a pick with a Z, and the 3D pane's pick had one only when an
     * object snap fired. A quarter of the way along an edge no default snap
     * fires (Nearest is off), so nothing was drawn and a click was refused with
     * "No edge of a solid there". The pickbox was chosen: an edge prompt now
     * resolves the cursor to the nearest projected edge within it
     * (`PointRequest.edgePick`, `render3d/edgePick.ts`).
     *
     * Both edges of the +x face a quarter of the way along: the top one, which
     * the SW view sees, and the bottom one, a BACK edge — drawn in Wireframe,
     * the pane's default style, so pickable there.
     */
    for (const [q, a, b] of [
      [P(40, 7.5, 20), P(40, 0, 20), P(40, 30, 20)],
      [P(40, 7.5, 0), P(40, 0, 0), P(40, 30, 0)],
    ] as const) {
      await startChamfer();
      await hover(q);
      expect(shows(a, b), `hover at ${JSON.stringify(q)} draws its edge`).toBe(true);
      // ONLY that edge: the hover is one segment, not the box.
      expect(chrome(), `hover at ${JSON.stringify(q)}`).toHaveLength(1);
      await click(q);
      expect(doc.session.prompt, `click at ${JSON.stringify(q)}`).toContain(t("chamferSolid.prompt.surface"));
      expect(shows(a, b), `the taken edge at ${JSON.stringify(q)}`).toBe(true);
      await act(async () => {
        doc.session.cancel();
        await settle();
      });
    }
  });

  it("⛔ the base surface is outlined while the surface prompt is pending — and Next moves it", async () => {
    await startChamfer();
    await type("40,15,20");
    expect(doc.session.prompt).toContain(t("chamferSolid.prompt.surface"));
    // The buffer had it all along — the half the old tests asserted.
    expect(doc.session.ghost.isEmpty).toBe(false);
    // ⛔ Was: nothing on the chrome canvas at all.
    for (const [a, b] of PLUS_X) expect(shows(a, b), `+x outline ${JSON.stringify([a, b])}`).toBe(true);
    // Only the +x face: the top's far edge is not drawn.
    expect(shows(P(0, 0, 20), P(0, 30, 20))).toBe(false);

    await type("Next");
    for (const [a, b] of TOP) expect(shows(a, b), `top outline ${JSON.stringify([a, b])}`).toBe(true);
    // The +x face's bottom edge went with it.
    expect(shows(P(40, 0, 0), P(40, 30, 0))).toBe(false);
  });

  it("⛔ the chosen edges stay drawn at 'Select an edge or [Loop]', with no cursor ever over a pane", async () => {
    await startChamfer();
    for (const l of ["40,15,20", "Next", "", "3", "5"]) await type(l);
    expect(doc.session.prompt).toContain(t("chamferSolid.prompt.edges"));
    // The base surface (top) is outlined and the chosen edge drawn.
    for (const [a, b] of TOP) expect(shows(a, b), `top outline ${JSON.stringify([a, b])}`).toBe(true);
  });
});

describe("CHAMFERSOLID picks an edge ANYWHERE along it in the 3D pane (decided 2026-10-03)", () => {
  /** The +x+z edge — top of the +x face — which an SW view sees as a silhouette. */
  const EDGE = [P(40, 0, 20), P(40, 30, 20)] as const;

  /** `d` pixels off the projected edge a–b at parameter t, on the side AWAY from the box's centre. */
  function outward(a: Point3, b: Point3, t: number, d: number): Px {
    const sa = px(a);
    const sb = px(b);
    const len = Math.hypot(sb.x - sa.x, sb.y - sa.y);
    const n = { x: -(sb.y - sa.y) / len, y: (sb.x - sa.x) / len };
    const foot = { x: sa.x + (sb.x - sa.x) * t, y: sa.y + (sb.y - sa.y) * t };
    const c = px(P(20, 15, 10));
    const sign = (foot.x - c.x) * n.x + (foot.y - c.y) * n.y > 0 ? 1 : -1;
    return { x: foot.x + n.x * d * sign, y: foot.y + n.y * d * sign };
  }

  it("the PICKBOX bounds it: 4 px off the edge takes it, 9 px off takes nothing", async () => {
    await startChamfer();
    const far = outward(EDGE[0], EDGE[1], 0.25, 9);
    await hover(far);
    expect(chrome(), "9 px off: no edge under the cursor").toEqual([]);
    const before = echoes.length;
    await click(far);
    expect(echoes.slice(before)).toContain(t("chamferSolid.refuse.noEdgeThere"));
    expect(doc.session.prompt).toContain(t("chamferSolid.prompt.edge"));

    const near = outward(EDGE[0], EDGE[1], 0.25, 4);
    await hover(near);
    expect(shows(EDGE[0], EDGE[1]), "4 px off: the edge is drawn").toBe(true);
    await click(near);
    expect(doc.session.prompt).toContain(t("chamferSolid.prompt.surface"));
  });

  it("a click in EMPTY space is refused, and the hover there draws nothing", async () => {
    await startChamfer();
    // The pane's corner, far from the box.
    const empty = { x: 15, y: 15 };
    for (const corner of [P(0, 0, 0), P(40, 30, 20)]) {
      const c = px(corner);
      expect(Math.hypot(c.x - empty.x, c.y - empty.y), "rig: the corner is far from the box").toBeGreaterThan(100);
    }
    await hover(empty);
    expect(chrome()).toEqual([]);
    const before = echoes.length;
    await click(empty);
    expect(echoes.slice(before)).toContain(t("chamferSolid.refuse.noEdgeThere"));
    expect(doc.session.prompt).toContain(t("chamferSolid.prompt.edge"));
  });

  it("of two edges near each other, the NEARER one wins — on either side", async () => {
    // A second box just past the +x face, its -x+z edge parallel to EDGE and
    // about 8 px from it on screen: both inside the 6 px pickbox from between.
    const perUnit = Math.hypot(px(P(41, 7.5, 20)).x - px(P(40, 7.5, 20)).x, px(P(41, 7.5, 20)).y - px(P(40, 7.5, 20)).y);
    const sa = px(EDGE[0]);
    const sb = px(EDGE[1]);
    const len = Math.hypot(sb.x - sa.x, sb.y - sa.y);
    const nrm = { x: -(sb.y - sa.y) / len, y: (sb.x - sa.x) / len };
    // How far one unit of x moves a point ACROSS the edge's projection.
    const across = Math.abs((px(P(41, 7.5, 20)).x - px(P(40, 7.5, 20)).x) * nrm.x + (px(P(41, 7.5, 20)).y - px(P(40, 7.5, 20)).y) * nrm.y);
    expect(perUnit, "rig: the pane has a real scale").toBeGreaterThan(1);
    const gap = 8 / across;
    const x2 = 40 + gap;
    const other: SolidEntity = {
      id: doc.drawing.nextId(),
      type: "solid",
      layerId: doc.drawing.activeLayer,
      ...DEFAULT_APPEARANCE,
      at: pt(x2 + 10, 15),
      rotation: 0,
      primitive: { kind: "box", length: 20, width: 30, height: 20 } as SolidPrimitive,
    };
    await act(async () => {
      doc.drawing.add(other);
      await settle();
    });
    const OTHER = [P(x2, 0, 20), P(x2, 30, 20)] as const;
    const between = (f: number): Px => {
      const a = px(P(40, 7.5, 20));
      const b = px(P(x2, 7.5, 20));
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    };
    const distTo = (at: Px, e: readonly [Point3, Point3]) => {
      const a = px(e[0]);
      const b = px(e[1]);
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      return Math.abs((at.x - a.x) * -(b.y - a.y) / l + (at.y - a.y) * (b.x - a.x) / l);
    };
    for (const [f, mine, theirs] of [
      [0.35, EDGE, OTHER],
      [0.65, OTHER, EDGE],
    ] as const) {
      const at = between(f);
      // ⚠ The fixture's claim, measured: BOTH edges are in the pickbox, so the
      // rule deciding between them is nearest-wins and not the pickbox.
      expect(distTo(at, mine), "rig: the nearer edge").toBeLessThan(distTo(at, theirs));
      expect(distTo(at, theirs), "rig: the farther edge is inside the pickbox too").toBeLessThan(6);
      await startChamfer();
      await hover(at);
      expect(shows(mine[0], mine[1]), `hover at ${f}: the nearer edge`).toBe(true);
      expect(shows(theirs[0], theirs[1]), `hover at ${f}: not the farther one`).toBe(false);
      await click(at);
      expect(doc.session.prompt).toContain(t("chamferSolid.prompt.surface"));
      expect(shows(mine[0], mine[1]), `click at ${f}: the nearer edge was taken`).toBe(true);
      expect(shows(theirs[0], theirs[1]), `click at ${f}`).toBe(false);
      await act(async () => {
        doc.session.cancel();
        await settle();
      });
    }
  });

  it("in Hidden, a BACK edge is not taken through the face in front of it — in Wireframe it is", async () => {
    // The +x face's bottom edge: the +x face and the bottom both turn away from
    // an SW view, so the box's own front faces hide it.
    const BACK = [P(40, 0, 0), P(40, 30, 0)] as const;
    const q = P(40, 7.5, 0);
    await act(async () => {
      applyVisualStyle("hidden", PANE);
      await settle();
    });
    await startChamfer();
    await hover(q);
    expect(chrome(), "Hidden: no edge drawn under the cursor").toEqual([]);
    const before = echoes.length;
    await click(q);
    expect(echoes.slice(before)).toContain(t("chamferSolid.refuse.noEdgeThere"));
    expect(doc.session.prompt).toContain(t("chamferSolid.prompt.edge"));
    // A VISIBLE edge is still taken in Hidden — the occlusion is not a blanket refusal.
    await hover(P(40, 7.5, 20));
    expect(shows(EDGE[0], EDGE[1])).toBe(true);

    // The control: the same pixel in Wireframe takes the back edge.
    await act(async () => {
      doc.session.cancel();
      applyVisualStyle("wireframe", PANE);
      await settle();
    });
    await startChamfer();
    await hover(q);
    expect(shows(BACK[0], BACK[1]), "Wireframe: the back edge is drawn, so it is pickable").toBe(true);
  });

  it("an object SNAP still wins where it fires: 9 px from a corner is that corner, not a point on the edge", async () => {
    // 9 px along the edge from its (40,0,20) end: inside the 12 px snap aperture.
    const a = px(EDGE[0]);
    const b = px(EDGE[1]);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const at = { x: a.x + ((b.x - a.x) / len) * 9, y: a.y + ((b.y - a.y) / len) * 9 };
    expect(useSettingsStore.getState().drafting.aperturePx, "rig: the aperture reaches 9 px").toBeGreaterThan(9);
    await startChamfer();
    const before = echoes.length;
    await click(at);
    // The ENDPOINT snap answered, and a corner is two edges: refused as one.
    expect(echoes.slice(before)).toContain(t("chamferSolid.refuse.corner"));
    expect(doc.session.prompt).toContain(t("chamferSolid.prompt.edge"));

    // The control: with object snap OFF, the same pixel is a point ON the edge.
    useSettingsStore.getState().setDrafting({ osnap: false });
    await click(at);
    expect(doc.session.prompt).toContain(t("chamferSolid.prompt.surface"));
    expect(shows(EDGE[0], EDGE[1])).toBe(true);
  });

  it("a TYPED point still names the edge", async () => {
    await startChamfer();
    await type("40,7.5,20");
    expect(doc.session.prompt).toContain(t("chamferSolid.prompt.surface"));
    expect(shows(EDGE[0], EDGE[1])).toBe(true);
  });

  it("the second prompt — more edges — picks along an edge too, on THIS solid", async () => {
    await startChamfer();
    for (const l of ["40,15,20", "", "3", "5"]) await type(l);
    expect(doc.session.prompt).toContain(t("chamferSolid.prompt.edges"));
    // The base is the +x face (OK took the first), so a second edge must border
    // it: its vertical front edge, a quarter of the way up — no snap there.
    const VERT = [P(40, 0, 0), P(40, 0, 20)] as const;
    const q = P(40, 0, 5);
    await hover(q);
    expect(shows(VERT[0], VERT[1]), "a quarter of the way up the edge").toBe(true);
    const before = echoes.length;
    await click(q);
    expect(echoes.slice(before).filter((e) => e === t("chamferSolid.refuse.noEdgeThere"))).toEqual([]);
    expect(doc.session.prompt).toContain(t("chamferSolid.prompt.edges"));
    // Enter finishes with TWO edges bevelled.
    await type("");
    expect(echoes.some((e) => e === t("chamferSolid.refuse.noEdgeThere"))).toBe(false);
    const bodies = [...doc.drawing.all()].filter((e) => e.type === "solid" && !(e as SolidEntity).consumedBy) as SolidEntity[];
    expect(bodies).toHaveLength(1);
    expect(bodies[0].primitive.kind).toBe("chamfer");
    expect((bodies[0].primitive as { edges: string[] }).edges).toHaveLength(2);
  });
});
