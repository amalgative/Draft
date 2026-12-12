import { describe, expect, it } from "vitest";
import { drawEntities } from "./entityRenderer";
import { rasterContext } from "./__fixtures__/rasterContext";
import { Drawing } from "../scene/drawing";
import {
  BY_BLOCK,
  DEFAULT_APPEARANCE,
  makeCircle,
  makeLine,
  makeText,
  type Entity,
  type EntityId,
} from "../scene/entity";
import { makeBlockRefFields, type BlockDefinition } from "../scene/block";
import { makeLayer } from "../scene/layer";
import { pt } from "../geometry/vec";
import type { CameraState } from "../viewport/camera";

/**
 * What a block reference PAINTS — measured in pixels, not in calls (spec.md §7.4).
 *
 * ⚠⚠ **Both defects here make the same canvas calls as the correct answer.** A
 * circle under `{x:2, y:1}` drawn as a 2×2 circle is one `arc` call either way,
 * and a layer-0 part drawn in layer 0's colour is one `stroke` either way. Only
 * the painted pixels — how wide, how tall, which colour — can tell them apart,
 * so that is what every assertion below reads.
 *
 * ⚠ The camera is 10 px per unit with the origin at (400, 300), so a world
 * length `L` paints `10·L` pixels. Every fixture is placed off the origin and
 * with UNEQUAL factors, because an equal pair is the one input where the wrong
 * answer and the right one agree.
 */

const CAM: CameraState = { scale: 10, offsetX: 400, offsetY: 300 };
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

const RED = "#ff0000";
const GREEN = "#00ff00";
const BLUE = "#0000ff";
const PINK = "#ff00ff";

function paint(d: Drawing) {
  const r = rasterContext();
  drawEntities(r.ctx, CAM, d, VIEW, COLORS);
  return r;
}

const ref = (
  id: string,
  definitionId: string,
  at: { x: number; y: number },
  over: Partial<Entity> & { scale?: number | { x: number; y: number }; rotation?: number } = {},
): Entity => {
  const { scale, rotation, ...rest } = over as { scale?: never; rotation?: number };
  return {
    id: id as EntityId,
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields(definitionId, pt(at.x, at.y), {
      ...(scale !== undefined ? { scale } : {}),
      ...(rotation !== undefined ? { rotation } : {}),
    }),
    ...rest,
  } as Entity;
};

const w = (b: { minX: number; maxX: number } | null) => (b ? b.maxX - b.minX : NaN);
const h = (b: { minY: number; maxY: number } | null) => (b ? b.maxY - b.minY : NaN);

describe("a NON-UNIFORMLY scaled reference paints its real proportions", () => {
  /** A unit circle on its own layer, so the colour identifies it. */
  function circleIn(scale: { x: number; y: number }, rotation = 0) {
    const d = new Drawing("d", "D");
    d.addLayer(makeLayer("INK", GREEN));
    const def: BlockDefinition = {
      id: "C",
      name: "C",
      basePoint: pt(0, 0),
      entities: [makeCircle("c" as EntityId, pt(0, 0), 1, "INK")],
    };
    d.setBlocks([def]);
    d.add(ref("r", "C", { x: 3, y: -2 }, { scale, rotation }));
    return paint(d);
  }

  it("⚠⚠ a circle under {x:2, y:1} paints 40 px wide and 20 px tall — an ellipse", () => {
    // The defect as measured: `transformEntityBy` took `Math.hypot(a, b)` as a
    // UNIFORM factor, so this painted 40 × 40. The height is what separates the
    // answers; the width agrees with both.
    const b = circleIn({ x: 2, y: 1 }).box(GREEN);
    expect(w(b)).toBeGreaterThanOrEqual(39);
    expect(w(b)).toBeLessThanOrEqual(41);
    expect(h(b)).toBeGreaterThanOrEqual(19);
    expect(h(b)).toBeLessThanOrEqual(21);
  });

  it("⚠ and {x:1, y:3} the other way, so the rule is not 'take the smaller'", () => {
    const b = circleIn({ x: 1, y: 3 }).box(GREEN);
    expect(w(b)).toBeGreaterThanOrEqual(19);
    expect(w(b)).toBeLessThanOrEqual(21);
    expect(h(b)).toBeGreaterThanOrEqual(59);
    expect(h(b)).toBeLessThanOrEqual(61);
  });

  it("⚠ turned a quarter, the stretch turns with the reference: 20 wide, 40 tall", () => {
    // Scale is applied in the DEFINITION's frame, then the rotation — so the
    // long axis of a {2,1} reference rotated 90° is vertical on screen.
    const b = circleIn({ x: 2, y: 1 }, Math.PI / 2).box(GREEN);
    expect(w(b)).toBeGreaterThanOrEqual(19);
    expect(w(b)).toBeLessThanOrEqual(21);
    expect(h(b)).toBeGreaterThanOrEqual(39);
    expect(h(b)).toBeLessThanOrEqual(41);
  });

  it("a UNIFORM reference is unchanged: 40 × 40", () => {
    const b = circleIn({ x: 2, y: 2 }).box(GREEN);
    expect(w(b)).toBeGreaterThanOrEqual(39);
    expect(w(b)).toBeLessThanOrEqual(41);
    expect(h(b)).toBeGreaterThanOrEqual(39);
    expect(h(b)).toBeLessThanOrEqual(41);
  });

  it("⚠⚠ a NESTED rotated reference under a stretched parent paints the shear", () => {
    /**
     * The case no TRS reference can hold: an inner square turned 45° inside an
     * outer reference scaled {x:2, y:1}. The composite is a SHEAR — the square
     * becomes a rhombus 2√2·2 wide and 2√2 tall (a 4:… ratio of 2:1), where a
     * walk that re-decomposed the inner reference drew a square 2√2·2 on a side.
     */
    const d = new Drawing("d", "D");
    d.addLayer(makeLayer("INK", GREEN));
    const sq = (id: string, a: [number, number], b: [number, number]) =>
      makeLine(id as EntityId, pt(...a), pt(...b), "INK");
    d.setBlocks([
      {
        id: "SQ",
        name: "SQ",
        basePoint: pt(0, 0),
        entities: [
          sq("s1", [-1, -1], [1, -1]),
          sq("s2", [1, -1], [1, 1]),
          sq("s3", [1, 1], [-1, 1]),
          sq("s4", [-1, 1], [-1, -1]),
        ],
      },
      {
        id: "OUT",
        name: "OUT",
        basePoint: pt(0, 0),
        entities: [ref("inner", "SQ", { x: 0, y: 0 }, { rotation: Math.PI / 4 })],
      },
    ]);
    d.add(ref("r", "OUT", { x: 0, y: 0 }, { scale: { x: 2, y: 1 } }));
    const b = paint(d).box(GREEN);
    // Corners of the turned square are at distance √2 on the axes; stretched by
    // 2 across and 1 up: 2·2√2 ≈ 5.66 wide, 2√2 ≈ 2.83 tall → 57 × 28 px.
    expect(w(b)).toBeGreaterThanOrEqual(55);
    expect(w(b)).toBeLessThanOrEqual(58);
    expect(h(b)).toBeGreaterThanOrEqual(27);
    expect(h(b)).toBeLessThanOrEqual(30);
  });

  it("⚠ a TEXT under {x:2, y:1} paints twice as wide at the same height", () => {
    /**
     * Text cannot become an ellipse; what it becomes is a width factor. The
     * glyph box is measured against the SAME text in a uniform reference, so
     * the fixture's font metrics cancel and only the stretch remains.
     */
    const boxAt = (scale: { x: number; y: number }) => {
      const d = new Drawing("d", "D");
      d.addLayer(makeLayer("INK", GREEN));
      d.setBlocks([
        {
          id: "T",
          name: "T",
          basePoint: pt(0, 0),
          entities: [makeText("t" as EntityId, pt(0, 0), "ABCD", 1, "INK")],
        },
      ]);
      d.add(ref("r", "T", { x: 2, y: 3 }, { scale }));
      return paint(d).box(GREEN);
    };
    const one = boxAt({ x: 1, y: 1 });
    const wide = boxAt({ x: 2, y: 1 });
    expect(w(wide) / w(one)).toBeGreaterThan(1.9);
    expect(w(wide) / w(one)).toBeLessThan(2.1);
    expect(Math.abs(h(wide) - h(one))).toBeLessThanOrEqual(1);
  });
});

describe("§7.4's LAYER-0 rule and ByBlock paint through the reference", () => {
  /**
   * One definition with three parts, each on its own row so each can be found:
   * a line on layer 0, a line ByBlock-coloured on its own layer, and a line on
   * its own layer with its own colour.
   */
  function threeParts(): BlockDefinition {
    return {
      id: "P",
      name: "P",
      basePoint: pt(0, 0),
      entities: [
        makeLine("zero" as EntityId, pt(0, 0), pt(10, 0), "0"),
        { ...makeLine("byblock" as EntityId, pt(0, 2), pt(10, 2), "OWN"), color: BY_BLOCK },
        makeLine("own" as EntityId, pt(0, 4), pt(10, 4), "OWN"),
      ],
    };
  }

  function drawing() {
    const d = new Drawing("d", "D");
    d.addLayer(makeLayer("RED", RED));
    d.addLayer(makeLayer("OWN", BLUE));
    d.setBlocks([threeParts()]);
    return d;
  }

  /** The colour painted on screen row `y` (world) at x = 5, or null. */
  const colourAt = (r: ReturnType<typeof paint>, worldY: number): string | null => {
    const key = `${400 + 50},${300 - worldY * 10}`;
    for (const c of r.colors()) if (r.pixels.get(c)!.has(key)) return c;
    return null;
  };

  it("⚠⚠ a layer-0 part takes the INSERT's layer colour, not layer 0's", () => {
    // Measured before the fix: `#d8dce3` — layer 0's ByBackground default —
    // where the reference application draws the reference's layer colour.
    const d = drawing();
    d.add(ref("r", "P", { x: 0, y: 0 }, { layerId: "RED" }));
    const r = paint(d);
    expect(colourAt(r, 0)).toBe(RED);
  });

  it("⚠ a ByBlock part on its OWN layer takes the reference's (ByLayer) colour", () => {
    const d = drawing();
    d.add(ref("r", "P", { x: 0, y: 0 }, { layerId: "RED" }));
    expect(colourAt(paint(d), 2)).toBe(RED);
  });

  it("a part with its own layer and ByLayer colour keeps its own layer's colour", () => {
    // Non-vacuity: a renderer that painted every part in the reference's colour
    // passes both tests above and fails here.
    const d = drawing();
    d.add(ref("r", "P", { x: 0, y: 0 }, { layerId: "RED" }));
    expect(colourAt(paint(d), 4)).toBe(BLUE);
  });

  it("⚠⚠ NESTED: a layer-0 part inside a layer-0 reference reaches the OUTER insert's layer", () => {
    /**
     * `IN` holds the three parts; `OUT` holds a reference to `IN` on layer 0
     * with a PINK colour. Placed on RED:
     *
     * - the layer-0 line is on layer 0 inside a reference that is itself on
     *   layer 0 inside a reference on RED → RED;
     * - the ByBlock line inherits the INNER reference's own colour → PINK,
     *   where a walk that only knew the outermost reference painted RED.
     */
    const d = drawing();
    d.setBlocks([
      threeParts(),
      {
        id: "OUT",
        name: "OUT",
        basePoint: pt(0, 0),
        entities: [ref("inner", "P", { x: 0, y: 0 }, { color: PINK })],
      },
    ]);
    d.add(ref("r", "OUT", { x: 0, y: 0 }, { layerId: "RED" }));
    const r = paint(d);
    expect(colourAt(r, 0)).toBe(RED);
    expect(colourAt(r, 2)).toBe(PINK);
    expect(colourAt(r, 4)).toBe(BLUE);
  });

  it("⚠ a layer-0 part stays visible when layer 0 is OFF but its reference's layer is on", () => {
    // §7.1 / §7.4: the part is drawn AS IF on the insert's layer, so layer 0's
    // own on/off state no longer decides it.
    const d = drawing();
    d.updateLayer("0", { on: false });
    d.add(ref("r", "P", { x: 0, y: 0 }, { layerId: "RED" }));
    expect(colourAt(paint(d), 0)).toBe(RED);
  });

  it("⚠ a part on a FROZEN layer inside a reference is not painted", () => {
    // §7.1's table: frozen means not visible, and a part of a block is an
    // entity on a layer like any other. The two other rows still paint.
    const d = drawing();
    d.updateLayer("OWN", { frozen: true });
    d.add(ref("r", "P", { x: 0, y: 0 }, { layerId: "RED" }));
    const r = paint(d);
    expect(colourAt(r, 0)).toBe(RED);
    expect(colourAt(r, 4)).toBe(null);
  });
});
