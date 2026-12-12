import { describe, expect, test } from "vitest";
import { Drawing } from "../scene/drawing";
import { drawSelection } from "./entityRenderer";
import { defaultLayers } from "../scene/layer";
import { DEFAULT_APPEARANCE, makeLine, type ArrayEntity } from "../scene/entity";
import { pt } from "../geometry/vec";

/**
 * §6.10's parameter grips, ON THE CANVAS.
 *
 * The shape is not decoration: every other grip goes where it is dropped and
 * these change a number instead, so a drafter who cannot tell them apart BEFORE
 * dragging finds out by dragging, which is the one way to learn it that costs an
 * undo. That makes "they are drawn differently" a claim about behaviour, and
 * nothing but the renderer can check it.
 */
type Op = { op: string; args: number[] };

function recordingContext(): { ctx: CanvasRenderingContext2D; ops: Op[] } {
  const ops: Op[] = [];
  const ctx: Record<string, unknown> = {
    strokeStyle: "", fillStyle: "", lineWidth: 1, font: "", textAlign: "left",
    textBaseline: "alphabetic", globalAlpha: 1,
    canvas: { width: 800, height: 600 },
    measureText: (s: string) => ({ width: s.length }),
    getTransform: () => ({ a: 1, d: 1 }),
  };
  for (const op of [
    "save", "restore", "translate", "rotate", "scale", "transform", "beginPath",
    "moveTo", "lineTo", "closePath", "arc", "ellipse", "rect", "clip", "fill",
    "stroke", "fillText", "strokeText", "fillRect", "strokeRect", "clearRect",
    "setLineDash", "bezierCurveTo", "quadraticCurveTo",
  ]) {
    ctx[op] = (...args: number[]) => void ops.push({ op, args });
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
}

const CAM = { scale: 1, offsetX: 0, offsetY: 0 };
const COLORS = {
  defaultStroke: "#fff", selection: "#0af", grip: "#0af", gripHot: "#f00", gripHover: "#f00",
};

/**
 * A 4×3 grid at the origin: one base grip and four parameter grips.
 *
 * ⚠ **The source is centred on the ORIGIN**, and that is not tidiness: adding an
 * array re-derives `at` from its sources' bounds centre, so a source running
 * (0, 0) → (1, 0) puts the base at x = 0.5 and moves every handle with it. The
 * first version of this fixture did exactly that and every screen coordinate
 * below came out half a unit along.
 */
function drawingWithArray(): Drawing {
  const d = new Drawing("d", "D");
  d.setLayers(defaultLayers());
  d.add(makeLine("S", pt(-1, 0), pt(1, 0), "0"));
  const a: ArrayEntity = {
    id: "A", type: "array", layerId: "0", ...DEFAULT_APPEARANCE,
    at: pt(0, 0),
    sourceIds: ["S"],
    params: {
      kind: "rectangular", columns: 4, rows: 3,
      columnSpacing: 5, rowSpacing: 2, angle: 0,
    },
    placements: [{ offset: pt(0, 0), turn: 0 }],
  };
  d.add(a);
  d.setSelection([a.id]);
  return d;
}

function paint(d: Drawing): Op[] {
  const { ctx, ops } = recordingContext();
  drawSelection(ctx, CAM, d, COLORS);
  return ops;
}

/** Closed four-point paths that were FILLED — the diamond. */
function diamonds(ops: Op[]): { x: number; y: number }[][] {
  const out: { x: number; y: number }[][] = [];
  let current: { x: number; y: number }[] = [];
  let closed = false;
  for (const o of ops) {
    if (o.op === "beginPath") { current = []; closed = false; }
    else if (o.op === "moveTo" || o.op === "lineTo") current.push({ x: o.args[0], y: o.args[1] });
    else if (o.op === "closePath") closed = true;
    else if (o.op === "fill" && closed && current.length === 4) out.push(current);
  }
  return out;
}

describe("a parameter grip is drawn as a DIAMOND", () => {
  test("four diamonds and one square, for four parameters and one base", () => {
    const ops = paint(drawingWithArray());
    expect(diamonds(ops)).toHaveLength(4);
    // ⚠ The paired half: exactly ONE `fillRect`, so this is "the parameter grips
    // changed shape" rather than "every grip did". Without it a build that drew
    // five diamonds passes the assertion above.
    expect(ops.filter((o) => o.op === "fillRect")).toHaveLength(1);
  });

  test("each diamond is a diamond, centred on its own handle", () => {
    // ⚠ **All four vertices, not a centre derived from two of them.** The first
    // version averaged d[1]/d[3] for x and d[0]/d[2] for y — which never reads
    // d[0].x or d[1].y at all, so a mutation that slid the top vertex sideways
    // survived. A shape assertion has to name every point of the shape.
    const r = 8 * 0.72;
    const shape = (cx: number, cy: number) => [
      { x: cx, y: cy - r },
      { x: cx + r, y: cy },
      { x: cx, y: cy + r },
      { x: cx - r, y: cy },
    ];
    // Screen y runs the other way, so the grid's row handles are at negative y.
    const drawn = diamonds(paint(drawingWithArray())).sort(
      (a, b) => a[0].x - b[0].x || a[0].y - b[0].y,
    );
    expect(drawn).toEqual([
      shape(0, -6), // row count: 2 × 3 up
      shape(0, -2), // row spacing
      shape(5, 0), // column spacing
      shape(20, 0), // column count: 5 × 4 along
    ]);
    // And the square is at the base point, which is what the diamonds are not.
    const square = paint(drawingWithArray()).find((o) => o.op === "fillRect")!;
    expect([square.args[0], square.args[1]]).toEqual([-4, -4]); // 8px, centred on (0, 0)
  });

  test("an entity with no parameter grips draws no diamond at all", () => {
    // The control: a LINE has three grips and none of them is a parameter, so a
    // build that drew diamonds unconditionally would be caught here rather than
    // by looking at an array.
    const d = new Drawing("d", "D");
    d.setLayers(defaultLayers());
    d.add(makeLine("L", pt(0, 0), pt(10, 0), "0"));
    d.setSelection(["L"]);
    const ops = paint(d);
    expect(diamonds(ops)).toHaveLength(0);
    expect(ops.filter((o) => o.op === "fillRect")).toHaveLength(3);
  });
});

/**
 * §6.11: grips appear on "selecting an entity with NO ACTIVE COMMAND".
 *
 * ⚠ Found by driving EXTRUDE (2026-09-28): the profile picked at its selection
 * prompt drew grips, and a click on one at the height prompt made it HOT — a grip
 * STRETCH of the outline being extruded, in the middle of the command.
 */
describe("`hidden` — no grips while a command runs", () => {
  test("the highlight still draws; no grip is filled", () => {
    const d = new Drawing("d", "D");
    d.setLayers(defaultLayers());
    d.add(makeLine("L", pt(0, 0), pt(10, 0), "0"));
    d.setSelection(["L"]);
    const shown = recordingContext();
    drawSelection(shown.ctx, CAM, d, COLORS, { hover: null, hot: null });
    const hidden = recordingContext();
    drawSelection(hidden.ctx, CAM, d, COLORS, { hover: null, hot: null, hidden: true });
    const fills = (ops: Op[]) => ops.filter((o) => o.op === "fillRect").length;
    expect(fills(shown.ops)).toBe(3); // two ends and a midpoint
    expect(fills(hidden.ops)).toBe(0);
    // The highlight is unchanged — a selection a drafter cannot see is worse.
    const strokes = (ops: Op[]) => ops.filter((o) => o.op === "stroke").length;
    expect(strokes(hidden.ops)).toBe(strokes(shown.ops));
    expect(strokes(hidden.ops)).toBeGreaterThan(0);
  });
});

/**
 * §6.1: a command's PENDING pick looks exactly like a noun-verb selection —
 * owner, 2026-10-30, reversing the 2026-09-29 grey: "when I select an item for,
 * say, the MOVE command, can you make it more apparent that it is selected?
 * Currently it is just slightly gray." The one difference left is §6.11's: no
 * grips while a command runs.
 */
describe("a PENDING pick is highlighted as a noun-verb selection is", () => {
  test("mid-command and idle, the highlight is the selection colour", () => {
    const d = new Drawing("d", "D");
    d.setLayers(defaultLayers());
    d.add(makeLine("L", pt(0, 0), pt(10, 0), "0"));
    d.setSelection(["L"]);
    const colours = COLORS;
    const strokeStyles = (hidden: boolean) => {
      const styles: string[] = [];
      const { ctx } = recordingContext();
      const rec = ctx as unknown as Record<string, unknown>;
      rec.stroke = () => void styles.push(String(rec.strokeStyle));
      // ⚠ A real canvas RESTORES its stroke style; the recording context does
      // not, and without this the annotative-ghost pass's save/restore would
      // leak its colour into the assertion.
      const stack: unknown[] = [];
      rec.save = () => void stack.push(rec.strokeStyle);
      rec.restore = () => void (rec.strokeStyle = stack.pop());
      drawSelection(ctx, CAM, d, colours, { hover: null, hot: null, hidden });
      return styles;
    };
    expect(strokeStyles(false)).toEqual(["#0af"]);
    expect(strokeStyles(true)).toEqual(["#0af"]);
  });
});
