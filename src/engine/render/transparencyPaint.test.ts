import { describe, expect, it } from "vitest";
import { drawEntities } from "./entityRenderer";
import { Drawing } from "../scene/drawing";
import {
  BY_BLOCK,
  DEFAULT_APPEARANCE,
  makeLine,
  type Entity,
  type EntityId,
} from "../scene/entity";
import { makeBlockRefFields } from "../scene/block";
import { makeLayer } from "../scene/layer";
import { makeViewportFields } from "../scene/layout";
import { pt } from "../geometry/vec";
import type { CameraState } from "../viewport/camera";

/**
 * §7.1's TRANSPARENCY on the SCREEN — the link the whole chain exists for.
 *
 * ⚠⚠ **Reading it, storing it and writing it back are worth nothing if the
 * canvas does not dim.** A drafter opening a drawing with a half-transparent
 * `NOT FOR CONSTRUCTION` stamp sees an opaque one, and every other guard in
 * this change passes while they do.
 *
 * ⚠ The alpha is snapshotted AT THE STROKE rather than read at the end, for
 * `plotCanvas.test.ts`'s reason: the final value is a claim about the last
 * primitive and about nothing else.
 */

interface Painted {
  alpha: number;
  color: string;
}

function recordingContext(): { ctx: CanvasRenderingContext2D; painted: Painted[] } {
  const painted: Painted[] = [];
  const noop = () => {};
  const stack: number[] = [];
  const fake = {
    strokeStyle: "",
    fillStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    canvas: { width: 800, height: 600 },
    // ⚠ `save`/`restore` model the ALPHA only, which is the state under test.
    // Modelling nothing would let a `ctx.save()`-based fix pass without
    // restoring, and modelling everything would be a second canvas.
    save: () => void stack.push(fake.globalAlpha),
    restore: () => void (fake.globalAlpha = stack.pop() ?? 1),
    stroke: () => void painted.push({ alpha: fake.globalAlpha, color: fake.strokeStyle }),
    fill: () => void painted.push({ alpha: fake.globalAlpha, color: fake.fillStyle }),
    fillText: () => void painted.push({ alpha: fake.globalAlpha, color: fake.fillStyle }),
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    rect: noop,
    arc: noop,
    ellipse: noop,
    bezierCurveTo: noop,
    quadraticCurveTo: noop,
    arcTo: noop,
    roundRect: noop,
    setLineDash: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    transform: noop,
    setTransform: noop,
    resetTransform: noop,
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    clip: noop,
    drawImage: noop,
    strokeText: noop,
    strokeRect: noop,
    fillRect: noop,
    clearRect: noop,
    createPattern: () => null,
    createLinearGradient: () => ({ addColorStop: noop }),
    measureText: (s: string) => ({ width: s.length }),
  };
  return { ctx: fake as unknown as CanvasRenderingContext2D, painted };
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
  gripHot: "#ff0000", gripHover: "#ff0000",
  selection: "#00a0ff",
};

const paint = (d: Drawing): Painted[] => {
  const { ctx, painted } = recordingContext();
  drawEntities(ctx, CAM, d, VIEW, COLORS);
  return painted;
};

const line = (id: string, layerId: string, over: Partial<Entity> = {}): Entity =>
  ({ ...makeLine(id as EntityId, pt(0, 0), pt(10, 0), layerId), ...over }) as Entity;

/** One entity inside one reference, both on a layer at 0.5 transparency. */
function withBlockContent(inner: Entity): Painted[] {
  const d = new Drawing("d", "D");
  d.addLayer({ ...makeLayer("SYM"), transparency: 0.5 });
  d.setBlocks([{ id: "DOOR", name: "DOOR", basePoint: pt(0, 0), entities: [inner] }]);
  d.add({
    id: "ref" as EntityId,
    layerId: "SYM",
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields("DOOR", pt(0, 0)),
  } as Entity);
  return paint(d);
}

describe("transparency on the canvas", () => {
  it("⚠⚠ a LAYER's transparency dims the geometry on it", () => {
    // The whole corpus reaches the screen this way: every entity-level 440 in
    // the real drawings is ByBlock, which resolves back to the layer.
    const d = new Drawing("d", "D");
    d.addLayer({ ...makeLayer("GLAZING"), transparency: 0.5 });
    d.add(line("a", "GLAZING"));
    expect(paint(d).map((p) => p.alpha)).toEqual([0.5]);
  });

  it("⚠ an OPAQUE layer still paints at full alpha", () => {
    // Non-vacuity for the test above: a renderer that halved everything would
    // satisfy it and would be obviously wrong here.
    const d = new Drawing("d", "D");
    d.addLayer(makeLayer("WALLS"));
    d.add(line("a", "WALLS"));
    expect(paint(d).map((p) => p.alpha)).toEqual([1]);
  });

  it("⚠ the next ENTITY is not dimmed", () => {
    const d = new Drawing("d", "D");
    d.addLayer({ ...makeLayer("GLAZING"), transparency: 0.5 });
    d.addLayer(makeLayer("WALLS"));
    d.add(line("a", "GLAZING"));
    d.add(line("b", "WALLS"));
    expect(paint(d).map((p) => p.alpha)).toEqual([0.5, 1]);
  });

  it("⚠⚠ nor is a VIEWPORT FRAME, which is where the leak is actually visible", () => {
    /**
     * ⚠⚠ **THIS TEST EXISTS BECAUSE THE OBVIOUS ONE DOES NOT CATCH THE LEAK.**
     * Removing `strokeEntity`'s `finally` restore SURVIVED the test above, and
     * the reason is worth more than the guard: every entity ASSIGNS its own
     * alpha, so the next entity overwrites the leak before it can be seen. *A
     * mutant that kills nothing may mean the guard is watching the wrong
     * thing.*
     *
     * ⚠ A VIEWPORT is the case that can see it: `drawEntities`' loop hands one
     * to `drawViewport` instead of to `strokeEntity`, so its frame is stroked
     * with whatever alpha the previous entity left behind. A sheet whose
     * title-block layer is transparent had every viewport border downstream of
     * it drawn faint.
     */
    const d = new Drawing("d", "D");
    d.addLayer({ ...makeLayer("GLAZING"), transparency: 0.5 });
    const layout = d.addLayout("Sheet 1", { width: 420, height: 297 });
    d.setActiveSpace(layout.id);
    d.add(line("a", "GLAZING"));
    d.add({
      id: "vp" as EntityId,
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeViewportFields(pt(200, 150), 100, 80),
    } as Entity);
    const alphas = paint(d).map((p) => p.alpha);
    // ⚠ Non-vacuity: the transparent line must have been drawn, and drawn
    // BEFORE the frame, or this measures nothing.
    expect(alphas[0]).toBe(0.5);
    expect(alphas.length).toBeGreaterThan(1);
    expect(alphas.slice(1).every((a) => a === 1)).toBe(true);
  });

  it("⚠⚠ a transparent BLOCK REFERENCE does not SQUARE its contents", () => {
    /**
     * ⚠⚠ **The first version of this multiplied into the alpha already set**,
     * reasoning that a reference should dim what it contains. It does — but the
     * inheritance has already happened in `resolveAppearance`, so the parts
     * inside resolve ByBlock to the reference's own 0.5 and the canvas landed
     * at 0.25. **Both numbers are plausible and only one is the file's.**
     */
    expect(withBlockContent(line("inner", "SYM")).map((p) => p.alpha)).toEqual([0.5]);
  });

  it("⚠ an entity that OVERRIDES its reference keeps its own value", () => {
    // The case assignment exists for: an explicit value beats what it sits in,
    // which is what an override means.
    expect(withBlockContent(line("inner", "SYM", { transparency: 0 })).map((p) => p.alpha)).toEqual([
      1,
    ]);
  });

  it("⚠ an entity's own transparency beats an opaque layer", () => {
    const d = new Drawing("d", "D");
    d.addLayer(makeLayer("WALLS"));
    d.add(line("a", "WALLS", { transparency: 0.75 }));
    expect(paint(d).map((p) => p.alpha)).toEqual([0.25]);
  });

  it("⚠ ByBlock at TOP LEVEL falls back to the layer rather than to opaque", () => {
    // 836 of `basement_v1.dxf`'s objects are ByBlock and most of them sit
    // outside any reference. Treating that as "no transparency" would make the
    // whole feature inert on the drawings it was built for.
    const d = new Drawing("d", "D");
    d.addLayer({ ...makeLayer("GLAZING"), transparency: 0.5 });
    d.add(line("a", "GLAZING", { transparency: BY_BLOCK }));
    expect(paint(d).map((p) => p.alpha)).toEqual([0.5]);
  });
});
