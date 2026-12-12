import { describe, expect, it } from "vitest";
import { GhostBuffer } from "./ghost";
import { pt } from "../engine/geometry/vec";

/**
 * The preview as GEOMETRY (spec.md §16.6, §16.1).
 *
 * The 3D pane has no 2D camera to paint a command's rubber band through — it has a
 * projector and a construction plane — so what crosses the boundary is polylines
 * rather than drawing calls. These are the claims that make that safe: the shapes
 * come back in the plane's own frame, curves are tessellated to the tolerance the
 * caller asks for, and the two shapes that are NOT geometry are handled as what
 * they are.
 */
const TOL = 0.01;

/** Total drawn length, which is what a tessellation has to preserve. */
const length = (path: readonly { x: number; y: number }[]): number => {
  let total = 0;
  for (let i = 0; i + 1 < path.length; i++) {
    total += Math.hypot(path[i + 1].x - path[i].x, path[i + 1].y - path[i].y);
  }
  return total;
};

describe("what comes back", () => {
  it("gives a line its two points, unchanged", () => {
    const g = new GhostBuffer();
    g.line(pt(1, 2), pt(4, 6));
    expect(g.paths(TOL).lines).toEqual([[pt(1, 2), pt(4, 6)]]);
  });

  it("CLOSES a closed polyline, so the last segment is drawn", () => {
    // A closed polyline is three points and four segments. The canvas path says so
    // with `closePath`; a list of points has to say it by repeating the first, or
    // the shape a drafter sees in the 3D pane is missing one side.
    const g = new GhostBuffer();
    g.polyline([pt(0, 0), pt(10, 0), pt(10, 10)], true);
    const [path] = g.paths(TOL).lines;
    expect(path).toHaveLength(4);
    expect(path[3]).toEqual(pt(0, 0));
  });

  it("leaves an OPEN polyline open", () => {
    const g = new GhostBuffer();
    g.polyline([pt(0, 0), pt(10, 0), pt(10, 10)]);
    expect(g.paths(TOL).lines[0]).toHaveLength(3);
  });

  it("tessellates a circle to the tolerance asked for", () => {
    const g = new GhostBuffer();
    g.circle(pt(0, 0), 10);
    const fine = g.paths(0.001).lines[0];
    const coarse = g.paths(1).lines[0];
    // Finer means more segments, and both approximate 2πr from BELOW — a chord is
    // shorter than its arc, which is the property that tells a tessellation from a
    // scaling mistake.
    expect(fine.length).toBeGreaterThan(coarse.length);
    expect(length(fine)).toBeLessThan(2 * Math.PI * 10);
    expect(length(fine)).toBeCloseTo(2 * Math.PI * 10, 2);
    expect(length(coarse)).toBeLessThan(length(fine));
  });

  it("tessellates an ARC over its own sweep, not the whole circle", () => {
    const g = new GhostBuffer();
    g.arc({ center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 });
    const [path] = g.paths(0.001).lines;
    // A quarter of the circumference, and it starts and ends on the axes — a full
    // circle would come back four times as long and closed.
    expect(length(path)).toBeCloseTo((2 * Math.PI * 10) / 4, 2);
    expect(path[0].x).toBeCloseTo(10, 9);
    expect(path[path.length - 1].y).toBeCloseTo(10, 9);
  });

  it("tessellates an ellipse, which a circle's path cannot stand in for", () => {
    const g = new GhostBuffer();
    g.ellipse({ center: pt(0, 0), major: { x: 20, y: 0 }, ratio: 0.5 });
    const [path] = g.paths(0.001).lines;
    // Ramanujan's approximation for a 20 × 10 ellipse is about 96.9. What matters
    // here is that it is neither circle: 2π·20 = 125.7 nor 2π·10 = 62.8.
    expect(length(path)).toBeGreaterThan(90);
    expect(length(path)).toBeLessThan(100);
  });
});

describe("the two shapes that are not geometry", () => {
  it("returns a MARKER separately, as a position", () => {
    // The caller draws its own glyph: a marker is a fixed SCREEN size in both panes,
    // and a square in world units would be a different size in each.
    const g = new GhostBuffer();
    g.marker(pt(3, 4));
    const { lines, markers } = g.paths(TOL);
    expect(markers).toEqual([pt(3, 4)]);
    expect(lines).toEqual([]);
  });

  it("SKIPS a marquee rectangle, which is a screen gesture in PLAN", () => {
    // The `rect` shape's own note read back: it is the one shape in plan rather
    // than on the construction plane, because it is a gesture the pane emits rather
    // than geometry a command is placing. Placed onto a tilted plane it would be
    // somewhere nobody dragged, and the 3D pane draws its own marquee as chrome.
    const g = new GhostBuffer();
    g.rect(pt(0, 0), pt(10, 10), "window");
    expect(g.paths(TOL)).toEqual({ lines: [], markers: [] });
  });

  it("keeps everything else when a marquee is among them", () => {
    // The vacuity guard: skipping the rect must not skip its neighbours.
    const g = new GhostBuffer();
    g.line(pt(0, 0), pt(1, 1));
    g.rect(pt(0, 0), pt(10, 10), "crossing");
    g.marker(pt(5, 5));
    const { lines, markers } = g.paths(TOL);
    expect(lines).toHaveLength(1);
    expect(markers).toHaveLength(1);
  });
});
