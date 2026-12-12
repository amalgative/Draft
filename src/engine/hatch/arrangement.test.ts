import { describe, expect, it } from "vitest";
import { buildArrangement, faces, signedArea, type Segment } from "./arrangement";
import { boundaryAtPoint, MAX_BOUNDARY_EDGES } from "./boundary";
import { pointInLoop, type Loop } from "./clip";
import { pt, type Point } from "../geometry/vec";

/**
 * §7.6's boundary by pick point, at the level it is decided: segments in, closed
 * loops out.
 *
 * The fixtures are deliberately built from SEPARATE segments that no entity
 * describes, because that is the case the feature exists for — "four separate
 * lines that form a rectangle" — and a fixture built from one closed polyline
 * would pass through the old boundary-by-selection path unchanged.
 */
const seg = (a: Point, b: Point): Segment => ({ a, b });

/** Four unrelated lines that happen to enclose a square from (0,0) to (10,10). */
const square = (x = 0, y = 0, s = 10): Segment[] => [
  seg(pt(x, y), pt(x + s, y)),
  seg(pt(x + s, y), pt(x + s, y + s)),
  seg(pt(x + s, y + s), pt(x, y + s)),
  seg(pt(x, y + s), pt(x, y)),
];

const area = (l: Loop) => Math.abs(signedArea(l));

describe("the arrangement", () => {
  it("splits a crossing into four edges and five nodes", () => {
    // The X: two segments crossing at their middles. Nothing here is a face —
    // it is the split itself being checked, because everything downstream
    // assumes edges meet only at nodes.
    const arr = buildArrangement([seg(pt(-1, 0), pt(1, 0)), seg(pt(0, -1), pt(0, 1))]);
    expect(arr.nodes).toHaveLength(5);
    expect(arr.edges).toHaveLength(4);
  });

  it("does not split at a shared ENDPOINT — the weld is what joins those", () => {
    const arr = buildArrangement([seg(pt(0, 0), pt(1, 0)), seg(pt(1, 0), pt(1, 1))]);
    expect(arr.nodes).toHaveLength(3);
    expect(arr.edges).toHaveLength(2);
  });

  it("WELDS ends that nearly meet, which is §7.6's gap tolerance", () => {
    // The two halves of the same corner, a hundredth apart. With no tolerance
    // they are four nodes and no face; with one they are three and a corner.
    const nearly: Segment[] = [seg(pt(0, 0), pt(1, 0)), seg(pt(1.01, 0), pt(1.01, 1))];
    expect(buildArrangement(nearly).nodes).toHaveLength(4);
    expect(buildArrangement(nearly, 0.05).nodes).toHaveLength(3);
  });
});

describe("faces", () => {
  it("finds the square four separate lines enclose", () => {
    const found = faces(buildArrangement(square()));
    expect(found).toHaveLength(1);
    expect(area(found[0])).toBeCloseTo(100, 9);
  });

  it("returns every face COUNTER-CLOCKWISE, so the unbounded one is dropped", () => {
    // The clockwise traversals are the same faces seen from outside plus the
    // unbounded face. Keeping them would double every answer, and the
    // orientation is the whole test that tells them apart.
    for (const f of faces(buildArrangement(square()))) {
      expect(signedArea(f)).toBeGreaterThan(0);
    }
  });

  it("finds BOTH cells of a square divided by a wall", () => {
    // The case a single-entity boundary cannot express at all: one square, one
    // line across it, two rooms.
    const found = faces(buildArrangement([...square(), seg(pt(0, 4), pt(10, 4))]));
    expect(found).toHaveLength(2);
    expect(found.map(area).sort((a, b) => a - b)).toEqual([40, 60]);
  });

  it("walks a DANGLING edge down and back rather than inventing a face", () => {
    // A line with a free end inside the square. It contributes zero area and no
    // spurious loop, and that falls out of the clockwise rule rather than
    // needing a special case: at a node with one edge, the only way on is back.
    const found = faces(buildArrangement([...square(), seg(pt(5, 5), pt(8, 5))]));
    expect(found).toHaveLength(1);
    expect(area(found[0])).toBeCloseTo(100, 9);
  });

  it("finds nothing in an OPEN shape", () => {
    expect(faces(buildArrangement(square().slice(0, 3)))).toHaveLength(0);
  });
});

describe("boundary by pick point (spec.md §7.6)", () => {
  it("takes the SMALLEST loop containing the point, which is §7.6's own words", () => {
    // A square inside a square, and a click between them takes the outer; a
    // click in the middle takes the inner. Nesting is exactly what "smallest
    // containing" has to get right, and it is why no ray cast is needed.
    const nested = [...square(0, 0, 10), ...square(3, 3, 4)];
    const between = boundaryAtPoint(nested, pt(1, 1));
    const middle = boundaryAtPoint(nested, pt(5, 5));
    expect("loops" in between && area(between.loops[0])).toBeCloseTo(100, 9);
    expect("loops" in middle && area(middle.loops[0])).toBeCloseTo(16, 9);
  });

  it("reports the inner square as an ISLAND of the outer", () => {
    const r = boundaryAtPoint([...square(0, 0, 10), ...square(3, 3, 4)], pt(1, 1));
    expect("loops" in r).toBe(true);
    if (!("loops" in r)) return;
    expect(r.loops).toHaveLength(2);
    expect(area(r.loops[1])).toBeCloseTo(16, 9);
  });

  it("takes only the MAXIMAL islands, because faces nest", () => {
    // Three squares inside each other. Clicking in the outermost ring gives one
    // island — the middle square — and NOT the innermost as well, which is
    // inside the island rather than inside the REGION. (A hatch still needs the
    // innermost — it comes back as `nested`, below.)
    const r = boundaryAtPoint(
      [...square(0, 0, 20), ...square(4, 4, 12), ...square(8, 8, 4)],
      pt(1, 1),
    );
    expect("loops" in r).toBe(true);
    if (!("loops" in r)) return;
    expect(r.loops).toHaveLength(2);
    expect(area(r.loops[1])).toBeCloseTo(144, 9);
  });

  it("⛔⛔ hands back what is INSIDE the islands too, at EVERY depth — a hatch's style reads them (D3)", () => {
    // `loops` is the REGION clicked in, and the innermost square is not part of
    // that; but a `Normal` hatch fills it, so the search must not throw it away.
    // Four squares deep, so "every depth" is two levels past the island and
    // not one — a rule that went exactly one level further would pass three.
    const r = boundaryAtPoint(
      [...square(0, 0, 40), ...square(4, 4, 32), ...square(8, 8, 24), ...square(12, 12, 16)],
      pt(1, 1),
    );
    expect("loops" in r).toBe(true);
    if (!("loops" in r)) return;
    expect(r.loops.map(area)).toEqual([1600, 1024]);
    expect(r.nested.map(area).sort((a, b) => b - a)).toEqual([576, 256]);
  });

  it("nests nothing when the islands are empty, and nothing inside a pick in the innermost face", () => {
    const one = boundaryAtPoint([...square(0, 0, 20), ...square(4, 4, 12)], pt(1, 1));
    const core = boundaryAtPoint([...square(0, 0, 20), ...square(4, 4, 12), ...square(8, 8, 4)], pt(10, 10));
    expect("loops" in one && one.nested).toEqual([]);
    expect("loops" in core && core.loops.map(area)).toEqual([16]);
    expect("loops" in core && core.nested).toEqual([]);
  });

  it("does NOT take a separate room as an island of the one clicked in", () => {
    // Two rooms side by side. The other one is a bounded face, and it does not
    // contain the pick — so without the "inside the outer loop" test it would be
    // listed as an island and punch a hole in the fill where a different room
    // is. A mutation pass found this: every earlier fixture had its islands
    // genuinely inside, so the test could not tell the filter from its absence.
    const r = boundaryAtPoint([...square(0, 0, 10), ...square(20, 0, 10)], pt(5, 5));
    expect("loops" in r).toBe(true);
    if (!("loops" in r)) return;
    expect(r.loops).toHaveLength(1);
    expect(area(r.loops[0])).toBeCloseTo(100, 9);
  });

  it("refuses a point with nothing enclosing it, and names the gap tolerance", () => {
    const r = boundaryAtPoint(square(), pt(50, 50));
    expect("refusal" in r).toBe(true);
    if ("refusal" in r) expect(r.refusal).toMatch(/HPGAPTOL/);
  });

  it("refuses an OPEN boundary, and closes it once the gap tolerance reaches", () => {
    // The same three-sided square with a fourth side that stops a unit short.
    // Refused at zero tolerance and hatched at one that spans the gap, which is
    // §7.6's "virtually extends them to force a closed loop".
    const gapped: Segment[] = [
      seg(pt(0, 0), pt(10, 0)),
      seg(pt(10, 0), pt(10, 10)),
      seg(pt(10, 10), pt(0, 10)),
      seg(pt(0, 10), pt(0, 1)),
    ];
    expect("refusal" in boundaryAtPoint(gapped, pt(5, 5))).toBe(true);
    const closed = boundaryAtPoint(gapped, pt(5, 5), 1.5);
    expect("loops" in closed).toBe(true);
    if ("loops" in closed) expect(pointInLoop(pt(5, 5), closed.loops[0])).toBe(true);
  });

  it("REFUSES rather than truncating when there is too much geometry", () => {
    // A silent cap would find a plausible loop from half the drawing's edges,
    // in the wrong place. Being told to select the boundary instead is the
    // better failure.
    const many: Segment[] = [];
    for (let i = 0; i <= MAX_BOUNDARY_EDGES; i++) many.push(seg(pt(i, 0), pt(i, 1)));
    const r = boundaryAtPoint(many, pt(0.5, 0.5));
    expect("refusal" in r).toBe(true);
    if ("refusal" in r) expect(r.refusal).toMatch(/Select the boundary objects/);
  });
});
