import { afterEach, describe, expect, it } from "vitest";
import { drawEntities } from "./entityRenderer";
import { setUnderlayPainter, type PagePaint } from "./underlayRaster";
import { createDrawing } from "../scene/drawing";
import { worldToScreen, type CameraState } from "../viewport/camera";
import type { UnderlayEntity } from "../scene/entity";
import type { Point } from "../geometry/vec";

/**
 * §7.5b's underlay has to be VISIBLE, and nothing else in the build says so.
 *
 * ⚠⚠ **THIS TEST WAS WRITTEN BEFORE THE FEATURE, ON PURPOSE.** Adding `underlay`
 * to the `Entity` union makes `tsc` name **34 errors across 16 files** — bounds,
 * hit-testing, grips, snapping, transforms, DXF, the plot — and
 * `entityRenderer.ts` is **not among them**, because its switch returns void and
 * a missing case is silently nothing drawn. That is exactly how every SOLID was
 * invisible from the BOX commit until 2026-07-25, and exactly how §5.14's REGION
 * shipped drawing nothing with 7,130 tests green.
 *
 * ⚠⚠ **The file already warned about this TWICE — in `tracePath`'s note and in
 * the `table` branch's — and REGION still shipped invisible after both were
 * written.** A comment is not a guard. `rendererCensus.test.ts` is the guard;
 * this is the one that says what the picture should be.
 *
 * ⚠ It asserts the PLACEMENT and not merely that something was drawn, because
 * "it draws" and "it draws the right way up" are different claims and the second
 * is the one a mirror defect defeats.
 */

/** A 2D affine, accumulated exactly as the canvas would. */
type M = { a: number; b: number; c: number; d: number; e: number; f: number };
const ID: M = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
const mul = (m: M, n: M): M => ({
  a: m.a * n.a + m.c * n.b,
  b: m.b * n.a + m.d * n.b,
  c: m.a * n.c + m.c * n.d,
  d: m.b * n.c + m.d * n.d,
  e: m.a * n.e + m.c * n.f + m.e,
  f: m.b * n.e + m.d * n.f + m.f,
});
const apply = (m: M, p: Point): Point => ({
  x: m.a * p.x + m.c * p.y + m.e,
  y: m.b * p.x + m.d * p.y + m.f,
});

/** The stroke state in force each time `stroke()` was called. */
interface Stroke {
  width: number;
  dash: readonly number[];
}

interface Blit {
  /** The image's own four corners, mapped through the transform in force. */
  corners: Point[];
  alpha: number;
}

function recordingContext(): {
  ctx: CanvasRenderingContext2D;
  blits: Blit[];
  path: string[];
  strokes: Stroke[];
} {
  const blits: Blit[] = [];
  const strokes: Stroke[] = [];
  const path: string[] = [];
  let dash: readonly number[] = [];
  let m: M = { ...ID };
  const stack: M[] = [];
  const noop = () => {};
  const ctx = {
    save: () => void stack.push({ ...m }),
    restore: () => void (m = stack.pop() ?? { ...ID }),
    translate: (x: number, y: number) => void (m = mul(m, { ...ID, e: x, f: y })),
    rotate: (r: number) =>
      void (m = mul(m, { a: Math.cos(r), b: Math.sin(r), c: -Math.sin(r), d: Math.cos(r), e: 0, f: 0 })),
    scale: (x: number, y: number) => void (m = mul(m, { ...ID, a: x, d: y })),
    transform: (a: number, b: number, c: number, d: number, e: number, f: number) =>
      void (m = mul(m, { a, b, c, d, e, f })),
    setTransform: (a: number, b: number, c: number, d: number, e: number, f: number) =>
      void (m = { a, b, c, d, e, f }),
    resetTransform: () => void (m = { ...ID }),
    getTransform: () => ({ ...m }),
    drawImage: (_img: unknown, ...rest: number[]) => {
      // The two-argument and four-argument forms both appear in canvas code; the
      // width and height are the image's own unless given.
      const [dx, dy, dw, dh] =
        rest.length >= 4 ? rest.slice(-4) : [rest[0] ?? 0, rest[1] ?? 0, PAGE_PX, PAGE_PX];
      blits.push({
        alpha: ctx.globalAlpha,
        corners: [
          { x: dx, y: dy },
          { x: dx + dw, y: dy },
          { x: dx + dw, y: dy + dh },
          { x: dx, y: dy + dh },
        ].map((p) => apply(m, p)),
      });
    },
    beginPath: () => void path.push("begin"),
    closePath: () => void path.push("close"),
    moveTo: (x: number, y: number) => void path.push(`M${Math.round(x)},${Math.round(y)}`),
    lineTo: (x: number, y: number) => void path.push(`L${Math.round(x)},${Math.round(y)}`),
    rect: (x: number, y: number, w: number, h: number) => void path.push(`R${Math.round(x)},${Math.round(y)},${Math.round(w)},${Math.round(h)}`),
    arc: noop,
    ellipse: noop,
    bezierCurveTo: noop,
    quadraticCurveTo: noop,
    setLineDash: (d: number[]) => void (dash = d),
    stroke: () => void strokes.push({ width: ctx.lineWidth, dash: [...dash] }),
    clip: noop,
    strokeText: noop,
    strokeRect: noop,
    roundRect: noop,
    arcTo: noop,
    createPattern: () => null,
    fillText: noop,
    createLinearGradient: () => ({ addColorStop: noop }),
    fill: noop,
    fillRect: noop,
    measureText: (s: string) => ({ width: s.length }),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    canvas: { width: 800, height: 600 },
  } as unknown as CanvasRenderingContext2D & { globalAlpha: number };
  return { ctx, blits, path, strokes };
}

const CAM: CameraState = { scale: 10, offsetX: 0, offsetY: 0 };
const VIEW = { minX: -1e4, minY: -1e4, maxX: 1e4, maxY: 1e4 };
const COLORS = {
  defaultStroke: "#d8dce3",
  canvasBackground: "#14161a",
  sheet: "#ffffff",
  sheetEdge: "#000000",
  sheetShadow: "rgba(0,0,0,0.35)",
  sheetMargin: "rgba(0,0,0,0.30)",
  sheetInk: "#000000",
  grip: "#ffffff",
  gripHot: "#ff0000",
};

/** The stub page's pixel size. Deliberately not square — a square cannot see a swap. */
const PAGE_PX = 256;

const stubPaint = (): PagePaint =>
  ({ width: PAGE_PX, height: PAGE_PX / 2 }) as unknown as PagePaint;

/**
 * ⚠ 40 wide by 20 high, and NOT square, for the reason a fixture is chosen at
 * all: a square page cannot distinguish width from height, and the swap is the
 * defect a placement test exists to catch.
 */
const underlay: UnderlayEntity = {
  id: "u",
  layerId: "0",
  color: "#ffffff",
  lineweight: 0.25,
  linetype: "Continuous",
  type: "underlay",
  source: { path: "/plans/A-101.pdf", page: 3 },
  at: { x: 5, y: 7 },
  rotation: 0,
  scale: 1,
  size: { width: 40, height: 20 },
  fade: 0.5,
};

/**
 * ⚠ The entity is CLONED per call, and that is not incidental. The raster cache
 * is a `WeakMap` keyed on the entity object — which is exactly right in the app,
 * where one entity persists across frames and a pan costs a blit — so a fixture
 * shared between cases would serve the FIRST case's paint to every later one.
 * Two tests here failed that way before the clone: "no painter registered" got a
 * cached page, and "asks the painter" found it had not needed to ask.
 */
function draw(e: UnderlayEntity): ReturnType<typeof recordingContext> {
  const d = createDrawing();
  d.add({ ...e } as never);
  const r = recordingContext();
  drawEntities(r.ctx, CAM, d, VIEW, COLORS as never);
  return r;
}

afterEach(() => setUnderlayPainter(null));

/** The page's four world corners under its placement, in screen coordinates. */
function expectedCorners(e: UnderlayEntity): Point[] {
  const w = e.size.width * e.scale;
  const h = e.size.height * e.scale;
  const c = Math.cos(e.rotation);
  const s = Math.sin(e.rotation);
  return [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ]
    .map((p) => ({ x: e.at.x + p.x * c - p.y * s, y: e.at.y + p.x * s + p.y * c }))
    .map((p) => worldToScreen(CAM, p.x, p.y));
}

/** Corner sets compared as SETS — the blit may start at any corner. */
function sameCorners(got: Point[], want: Point[]): boolean {
  if (got.length !== want.length) return false;
  return want.every((w) => got.some((g) => Math.hypot(g.x - w.x, g.y - w.y) < 0.5));
}

describe("§7.5b an underlay is drawn", () => {
  it("⚠⚠ blits at all — the defect this pre-empts is that it blits nothing", () => {
    setUnderlayPainter(() => stubPaint());
    expect(draw(underlay).blits).toHaveLength(1);
  });

  it("⚠ covers the page's own four corners — its EXTENT, and only that", () => {
    setUnderlayPainter(() => stubPaint());
    const { blits } = draw(underlay);
    // Not "something was drawn": a blit at the wrong place or the wrong size
    // passes every count-based check and is wrong on screen. Compared against
    // corners derived from the PLACEMENT rather than from the renderer.
    //
    // ⚠⚠ **This says nothing about ORIENTATION and its name used to claim it
    // did** — it read "right way up". `sameCorners` compares SETS, and a set is
    // identical under a vertical flip, a horizontal flip and a 180° turn.
    // Measured: with the content flipped inside the same extent, this test
    // passes and only the one below fails. **A test name that claims more than
    // the assertion is worse than a missing test, because it stops anyone
    // writing the real one.**
    expect(sameCorners(blits[0].corners, expectedCorners(underlay))).toBe(true);
  });

  it("⚠⚠ is the RIGHT WAY UP — image top-left lands on the page's top-left", () => {
    // ⚠⚠ **A HOLE IN THE TWO TESTS ABOVE, found by asking what they cannot
    // see.** `sameCorners` compares corner SETS, and a set is identical under a
    // vertical flip, a horizontal flip and a 180° turn. **An underlay drawn
    // upside down would pass every other assertion in this file** — and an
    // upside-down page is the exact class of defect a corner check looks like it
    // rules out.
    //
    // Canvas y grows DOWNWARD and page y grows UPWARD, so the image's top row is
    // the page's HIGH y. `drawUnderlay` translates to page (0, height) for that
    // reason, and this is the assertion that says so.
    setUnderlayPainter(() => stubPaint());
    const { blits } = draw(underlay);
    const { width: w, height: h } = underlay.size;
    // In the order `drawImage` lays them out: TL, TR, BR, BL in IMAGE space.
    const wantPage: Point[] = [
      { x: 0, y: h },
      { x: w, y: h },
      { x: w, y: 0 },
      { x: 0, y: 0 },
    ];
    wantPage.forEach((p, i) => {
      const world = {
        x: underlay.at.x + p.x * underlay.scale,
        y: underlay.at.y + p.y * underlay.scale,
      };
      const want = worldToScreen(CAM, world.x, world.y);
      const got = blits[0].corners[i];
      expect(
        Math.hypot(got.x - want.x, got.y - want.y),
        `image corner ${i} landed at ${JSON.stringify(got)}, not ${JSON.stringify(want)}`,
      ).toBeLessThan(0.5);
    });
  });

  it("⚠ honours ROTATION, which a corner set at 0 degrees cannot see", () => {
    setUnderlayPainter(() => stubPaint());
    const turned = { ...underlay, rotation: Math.PI / 6 };
    const { blits } = draw(turned);
    expect(sameCorners(blits[0].corners, expectedCorners(turned))).toBe(true);
    // And it is genuinely turned — the guard above would pass on a renderer that
    // ignored rotation if `expectedCorners` did too.
    expect(sameCorners(blits[0].corners, expectedCorners(underlay))).toBe(false);
  });

  it("⚠ honours SCALE independently of the page size", () => {
    setUnderlayPainter(() => stubPaint());
    const big = { ...underlay, scale: 2.5 };
    const { blits } = draw(big);
    expect(sameCorners(blits[0].corners, expectedCorners(big))).toBe(true);
  });

  it("⚠⚠ draws at its FADE, because a recessive background is the point", () => {
    setUnderlayPainter(() => stubPaint());
    expect(draw(underlay).blits[0].alpha).toBeCloseTo(0.5, 10);
    expect(draw({ ...underlay, fade: 0.2 }).blits[0].alpha).toBeCloseTo(0.2, 10);
  });

  it("⚠⚠ restores alpha afterwards — a leaked fade greys the whole drawing", () => {
    setUnderlayPainter(() => stubPaint());
    const d = createDrawing();
    d.add(underlay as never);
    const r = recordingContext();
    drawEntities(r.ctx, CAM, d, VIEW, COLORS as never);
    expect((r.ctx as unknown as { globalAlpha: number }).globalAlpha).toBe(1);
  });

  it("⚠⚠ a page that CANNOT BE PAINTED draws a placeholder, not nothing", () => {
    // §7.5b: a drawing whose reference server is down does not rearrange itself.
    // Drawing nothing would make a missing file indistinguishable from a
    // detached one, and would leave nothing on screen to select in order to fix
    // the path.
    //
    // ⚠ The painter answering null IS the missing-file case. There is no stored
    // `status` to consult — see `UnderlaySource` — so this is the only signal
    // there is, and it is the one the renderer must act on.
    setUnderlayPainter(() => null);
    const r = draw(underlay);
    expect(r.blits).toHaveLength(0);
    expect(r.path.filter((c) => /^[MLR]/.test(c)).length).toBeGreaterThan(0);
  });

  it("⚠⚠ the placeholder sets its OWN weight and dash, inheriting neither", () => {
    // The canvas carries `lineWidth` and the dash pattern from whatever drew
    // last, so a placeholder that set neither looked different depending on
    // DRAW ORDER — heavy behind a heavy line, dashed behind a dashed one, and
    // different again alone on the sheet. A frame that changes weight with its
    // neighbours reads as a rendering fault rather than as a stand-in.
    const d = createDrawing();
    // ⚠ CLONED, like `draw()` does and for the same reason: the raster cache is
    // a WeakMap keyed on the entity, so adding the shared fixture directly is
    // served an earlier case's paint and blits instead of drawing a placeholder.
    // This test failed with "the placeholder never stroked" until it cloned.
    d.add({ ...underlay } as never);
    const r = recordingContext();
    // Left dirty on purpose, the way a previous entity would leave it.
    (r.ctx as unknown as { lineWidth: number }).lineWidth = 9;
    r.ctx.setLineDash([1, 1, 1]);
    drawEntities(r.ctx, CAM, d, VIEW, COLORS as never);
    expect(r.strokes.length, "the placeholder never stroked").toBeGreaterThan(0);
    const s = r.strokes[r.strokes.length - 1];
    expect(s.width, "inherited the previous entity's lineweight").toBe(1);
    expect(s.dash, "inherited the previous entity's dash").toEqual([4, 3]);
  });

  it("⚠ with NO painter registered it still draws the placeholder", () => {
    // Every headless test and every build without a PDF reader sees this. It is
    // not an error state, and it must not throw.
    const r = draw(underlay);
    expect(r.blits).toHaveLength(0);
    expect(r.path.filter((c) => /^[MLR]/.test(c)).length).toBeGreaterThan(0);
  });

  it("⚠ asks the painter for a scale in PIXELS PER PAGE UNIT", () => {
    // The resolution has to follow the zoom, or §7.5b's whole trade is inverted:
    // a painter asked for a fixed size gives a blur at high zoom, which is the
    // "fixed bitmap at import" shape the spec rules out.
    const asked: number[] = [];
    setUnderlayPainter((_s, scale) => {
      asked.push(scale);
      return stubPaint();
    });
    draw(underlay);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toBeCloseTo(CAM.scale * underlay.scale, 6);
  });
});
