import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { splineCommand, clampedUniform } from "./spline";
import { bsplineOf, gripPoints, type SplineEntity } from "../../engine/scene/entity";
import { bsplinePointAt, bsplineRefusal, domainOf } from "../../engine/geometry/bspline";
import { pt } from "../../engine/geometry/vec";

/**
 * §5.8's SECOND METHOD — picks that steer the curve from off it.
 *
 * ⚠⚠ **§5.8 argued against this and the argument is still correct**: a control
 * point is not on the curve, so its grips sit in empty space and a drafter has
 * to think about a net rather than a shape. The refusal was reversed on a
 * measurement — **99.84% of the splines in the real drawings arrive as NURBS** —
 * and the reasoning that follows is that a drafter who can read those curves but
 * not author one is holding half a tool. `Fit` is still the default and still
 * first in the prompt.
 */
function harness() {
  const drawing = new Drawing("d1", "Drawing1");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  return { drawing, session, log };
}
const settle = () => new Promise((r) => setTimeout(r, 0));
async function drive(session: CommandSession, script: string[]) {
  for (const line of script) {
    await settle();
    session.submitText(line);
  }
  await settle();
}
const splines = (d: Drawing) => [...d.all()].filter((e): e is SplineEntity => e.type === "spline");

describe("⛔ the knot vector a control net gets", () => {
  it("⚠⚠ is CLAMPED — the curve starts and ends ON the outer controls", () => {
    /**
     * The two picks a drafter is most certain about are the first and the last,
     * and clamping is what honours them exactly. An unclamped vector would start
     * the curve somewhere inside the net, which is the single most confusing
     * thing a control-vertex tool can do.
     */
    const controls = [pt(0, 0), pt(10, 20), pt(30, -10), pt(40, 0)];
    const n = clampedUniform(controls);
    const b = bsplineOf(n);
    expect(bsplineRefusal(b)).toBeNull();
    const [lo, hi] = domainOf(b);
    const start = bsplinePointAt(b, lo);
    const end = bsplinePointAt(b, hi);
    expect(start.x).toBeCloseTo(0, 9);
    expect(start.y).toBeCloseTo(0, 9);
    expect(end.x).toBeCloseTo(40, 9);
    expect(end.y).toBeCloseTo(0, 9);
  });

  it("⚠ and the curve does NOT pass through the interior controls", () => {
    // The defining difference from §5.8's fit-point curve, asserted so nobody
    // later "fixes" one method into the other.
    const b = bsplineOf(clampedUniform([pt(0, 0), pt(10, 20), pt(30, -10), pt(40, 0)]));
    const [lo, hi] = domainOf(b);
    let nearest = Infinity;
    for (let i = 0; i <= 400; i++) {
      const p = bsplinePointAt(b, lo + ((hi - lo) * i) / 400);
      nearest = Math.min(nearest, Math.hypot(p.x - 10, p.y - 20));
    }
    expect(nearest).toBeGreaterThan(5);
  });

  it("⚠ degree follows the pick count and stops at 3", () => {
    expect(clampedUniform([pt(0, 0), pt(1, 1)]).degree).toBe(1);
    expect(clampedUniform([pt(0, 0), pt(1, 1), pt(2, 0)]).degree).toBe(2);
    expect(clampedUniform([pt(0, 0), pt(1, 1), pt(2, 0), pt(3, 1)]).degree).toBe(3);
    expect(clampedUniform([pt(0, 0), pt(1, 1), pt(2, 0), pt(3, 1), pt(4, 0)]).degree).toBe(3);
  });

  it("⚠⚠ every net it produces is one `bsplineRefusal` accepts", () => {
    // The knot arithmetic is the easiest thing here to get subtly wrong, and a
    // vector one entry short is not visible until a curve evaluates to nothing.
    for (let n = 2; n <= 12; n++) {
      const controls = Array.from({ length: n }, (_, i) => pt(i, i % 2));
      const k = clampedUniform(controls);
      expect(k.knots.length, `${n} controls`).toBe(controls.length + k.degree + 1);
      expect(bsplineRefusal(bsplineOf(k)), `${n} controls`).toBeNull();
    }
  });
});

describe("⛔ SPLINE Method CV, driven", () => {
  it("⚠⚠ draws a control-vertex spline, and it carries its net", async () => {
    const { drawing, session } = harness();
    const running = session.run(splineCommand);
    await drive(session, ["Method", "CV", "0,0", "10,20", "30,-10", "40,0"]);
    session.cancel();
    await running;

    const [s] = splines(drawing);
    expect(s, "no spline was committed").toBeDefined();
    expect(s.nurbs, "the control net was not stored").toBeDefined();
    expect(s.nurbs!.controls).toHaveLength(4);
    expect(s.nurbs!.degree).toBe(3);
    // The grips are the controls a drafter placed, at the positions they typed.
    expect(gripPoints(s)).toHaveLength(4);
    expect(gripPoints(s)[0].x).toBeCloseTo(0, 9);
    expect(gripPoints(s)[3].x).toBeCloseTo(40, 9);
  });

  it("⚠ Fit is still the default, and still makes a fit-point spline", async () => {
    const { drawing, session } = harness();
    const running = session.run(splineCommand);
    await drive(session, ["0,0", "10,20", "30,-10", "40,0"]);
    session.cancel();
    await running;

    const [s] = splines(drawing);
    expect(s.nurbs, "a plain SPLINE must not become a control-vertex curve").toBeUndefined();
    expect(s.points).toHaveLength(4);
  });

  it("⚠ one control point is not a curve, and commits nothing", async () => {
    const { drawing, session } = harness();
    const running = session.run(splineCommand);
    await drive(session, ["Method", "CV", "5,5"]);
    session.cancel();
    await running;
    expect(splines(drawing)).toHaveLength(0);
  });
});
