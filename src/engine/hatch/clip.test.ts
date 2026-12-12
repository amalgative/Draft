import { describe, expect, test } from "vitest";
import { applyDashes, clipLine, islandLoops, loopDepths, pointInLoop, type Loop } from "./clip";
import { generateLines, patternByName, STANDARD_PATTERNS } from "./pattern";
import { pt } from "../geometry/vec";
import type { GeneratedLine } from "./pattern";

/** A horizontal line at height y, running east. */
const scan = (y: number, dashes: number[] = []): GeneratedLine => ({
  from: pt(-1000, y),
  dir: pt(1, 0),
  dashes,
});

/** Distance along `scan` at which world x is reached. */
const at = (x: number) => x + 1000;

const square = (x0: number, y0: number, x1: number, y1: number): Loop => [
  pt(x0, y0),
  pt(x1, y0),
  pt(x1, y1),
  pt(x0, y1),
];

const outer = square(0, 0, 100, 100);

describe("clipping a pattern line to a boundary", () => {
  test("a line crossing the boundary draws exactly the inside span", () => {
    const spans = clipLine(scan(50), [outer], "normal");
    expect(spans).toHaveLength(1);
    expect(spans[0].start).toBeCloseTo(at(0));
    expect(spans[0].end).toBeCloseTo(at(100));
  });

  test("a line entirely outside draws nothing", () => {
    expect(clipLine(scan(150), [outer], "normal")).toEqual([]);
    expect(clipLine(scan(-10), [outer], "normal")).toEqual([]);
  });

  test("a crossing exactly at a VERTEX is counted once, not twice", () => {
    const diamond: Loop = [pt(50, 0), pt(100, 50), pt(50, 100), pt(0, 50)];
    const spans = clipLine(scan(50), [diamond], "normal");
    expect(spans).toHaveLength(1);
    expect(spans[0].start).toBeCloseTo(at(0));
    expect(spans[0].end).toBeCloseTo(at(100));
  });

  test("an edge lying ALONG the scan line does not extend the fill past it", () => {
    // The case that separates a half-open crossing rule from a naive sign flip.
    // This step's region at y=50 is x ∈ [0,50]; a rule that attributes an
    // on-line vertex to the wrong edge hatches all the way to x=100, straight
    // across empty space. Both rules agree on a simple diamond, which is why
    // that test alone does not pin this down.
    const step: Loop = [
      pt(0, 0),
      pt(100, 0),
      pt(100, 50),
      pt(50, 50),
      pt(50, 100),
      pt(0, 100),
    ];
    const spans = clipLine(scan(50), [step], "normal");
    expect(spans).toHaveLength(1);
    expect(spans[0].start).toBeCloseTo(at(0));
    expect(spans[0].end).toBeCloseTo(at(50));
  });

  test("a line grazing a horizontal edge does not invert the fill", () => {
    // The edge lies ALONG the line: it neither enters nor leaves, so it must
    // contribute no crossing at all.
    const spans = clipLine(scan(0), [outer], "normal");
    for (const s of spans) expect(s.end).toBeGreaterThan(s.start);
  });

  test("a concave shape produces two spans on the line that crosses its notch", () => {
    // A U: the scan crosses four edges, so it draws the two arms and skips the gap.
    const u: Loop = [
      pt(0, 0),
      pt(100, 0),
      pt(100, 100),
      pt(70, 100),
      pt(70, 30),
      pt(30, 30),
      pt(30, 100),
      pt(0, 100),
    ];
    const spans = clipLine(scan(60), [u], "normal");
    expect(spans).toHaveLength(2);
    expect(spans[0].end - spans[0].start).toBeCloseTo(30);
    expect(spans[1].end - spans[1].start).toBeCloseTo(30);
  });
});

describe("island modes (§7.6)", () => {
  const island = square(40, 40, 60, 60);
  const inner = square(45, 45, 55, 55);

  test("normal alternates hatched and unhatched, outermost inward", () => {
    const spans = clipLine(scan(50), [outer, island], "normal");
    expect(spans).toHaveLength(2);
    expect(spans[0].end).toBeCloseTo(at(40));
    expect(spans[1].start).toBeCloseTo(at(60));
  });

  test("normal keeps alternating through a NESTED island", () => {
    // Outer hatched, island blank, inner island hatched again. Even-odd gives
    // this for free; a "skip every island" rule would leave the middle blank.
    const spans = clipLine(scan(50), [outer, island, inner], "normal");
    expect(spans).toHaveLength(3);
    expect(spans[1].start).toBeCloseTo(at(45));
    expect(spans[1].end).toBeCloseTo(at(55));
  });

  test("ignore hatches straight through everything", () => {
    const spans = clipLine(scan(50), [outer, island, inner], "ignore");
    expect(spans).toHaveLength(1);
    expect(spans[0].start).toBeCloseTo(at(0));
    expect(spans[0].end).toBeCloseTo(at(100));
  });

  test("outer stops at the FIRST island and resumes past the last", () => {
    // Not alternating: everything from the first island inward is left blank,
    // whatever is nested in there.
    const spans = clipLine(scan(50), [outer, island, inner], "outer");
    expect(spans).toHaveLength(2);
    expect(spans[0].end).toBeCloseTo(at(40));
    expect(spans[1].start).toBeCloseTo(at(60));
  });

  test("a line missing every island is unaffected by the mode", () => {
    for (const mode of ["normal", "outer", "ignore"] as const) {
      const spans = clipLine(scan(10), [outer, island], mode);
      expect(spans, mode).toHaveLength(1);
      expect(spans[0].end - spans[0].start).toBeCloseTo(100);
    }
  });

  test("an island's DIRECTION does not matter", () => {
    // Even-odd rather than winding, precisely so a drafter never has to know
    // which way round a boundary polyline happened to be drawn.
    const reversed = [...island].reverse();
    const a = clipLine(scan(50), [outer, island], "normal");
    const b = clipLine(scan(50), [outer, reversed], "normal");
    expect(b).toEqual(a);
  });

  /**
   * ⛔⛔ The loop ORDER a real file uses. `6200-004 GUEST ROOM.dxf` lists the
   * islands before the boundary on most of its multi-loop hatches, and several
   * separate regions in one hatch on others — 40 of 42, all `outer`. Reading
   * `loops[0]` as the boundary hatched only the inside of the first island.
   */
  test("⛔ outer: the islands listed BEFORE their boundary still cut holes", () => {
    const spans = clipLine(scan(50), [island, outer], "outer");
    expect(spans).toHaveLength(2);
    expect(spans[0].start).toBeCloseTo(at(0));
    expect(spans[0].end).toBeCloseTo(at(40));
    expect(spans[1].start).toBeCloseTo(at(60));
    expect(spans[1].end).toBeCloseTo(at(100));
  });

  test("⛔ outer and ignore hatch EVERY separate region, not only the first", () => {
    const second = square(200, 0, 300, 100);
    for (const mode of ["outer", "ignore"] as const) {
      const spans = clipLine(scan(50), [outer, second], mode);
      expect(spans, mode).toHaveLength(2);
      expect(spans[1].start, mode).toBeCloseTo(at(200));
      expect(spans[1].end, mode).toBeCloseTo(at(300));
    }
  });

  test("⛔ outer hatches the gap BETWEEN two sibling islands — it is outermost-level area", () => {
    const left = square(20, 40, 30, 60);
    const right = square(70, 40, 80, 60);
    const spans = clipLine(scan(50), [outer, left, right], "outer");
    expect(spans.map((s) => [s.start - 1000, s.end - 1000].map(Math.round))).toEqual([
      [0, 20],
      [30, 70],
      [80, 100],
    ]);
  });

  test("⛔ two regions SHARING an edge are both boundaries — not one inside the other", () => {
    // `6200-004`'s shape: the second region's vertices lie ON the first's
    // edge, where a point-in-polygon answer is decided by rounding. Four of
    // these six vertices test "inside" the first region.
    const a = square(10, 0, 20, 10);
    const b: Loop = [pt(10, 2), pt(10, 4), pt(10, 6), pt(10, 8), pt(6, 8), pt(6, 2)];
    expect(loopDepths([a, b])).toEqual([0, 0]);
    expect(islandLoops([a, b], "ignore")).toEqual([a, b]);
  });

  test("islandLoops keeps depth ≤ 1 for outer, depth 0 for ignore, all for normal", () => {
    const loops = [inner, outer, island];
    expect(loopDepths(loops)).toEqual([2, 0, 1]);
    expect(islandLoops(loops, "normal")).toEqual(loops);
    expect(islandLoops(loops, "outer")).toEqual([outer, island]);
    expect(islandLoops(loops, "ignore")).toEqual([outer]);
  });
});

describe("dashed patterns", () => {
  test("a continuous line stays one span", () => {
    expect(applyDashes({ start: 0, end: 10 }, [])).toEqual([{ start: 0, end: 10 }]);
  });

  test("dashes alternate, and gaps are skipped", () => {
    const out = applyDashes({ start: 0, end: 10 }, [2, -2]);
    expect(out).toHaveLength(3); // 0-2, 4-6, 8-10
    expect(out[0]).toEqual({ start: 0, end: 2 });
    expect(out[1]).toEqual({ start: 4, end: 6 });
  });

  test("the pattern stays in PHASE across a gap", () => {
    // Restarting per span makes the dashes visibly jump either side of an island.
    const left = applyDashes({ start: 0, end: 4 }, [2, -2]);
    const right = applyDashes({ start: 8, end: 12 }, [2, -2]);
    expect(left[0].start % 4).toBeCloseTo(0);
    expect(right[0].start % 4).toBeCloseTo(0);
  });

  test("a zero-length dash becomes a paintable hairline, not nothing", () => {
    const out = applyDashes({ start: 0, end: 10 }, [0, -2]);
    expect(out.length).toBeGreaterThan(0);
    for (const s of out) expect(s.end).toBeGreaterThan(s.start);
  });
});

describe("generateLines", () => {
  const region = { minX: 0, minY: 0, maxX: 100, maxY: 100 };

  test("SOLID has no line families — it is a filled region", () => {
    expect(patternByName("SOLID")!.lines).toEqual([]);
    expect(generateLines(patternByName("SOLID")!, region, {
      scale: 1,
      angle: 0,
      origin: pt(0, 0),
    }).lines).toEqual([]);
  });

  test("lines are indexed from the REGION, not the world origin", () => {
    // A hatch far from the origin must not cost anything extra, AND must land on
    // the region. Counting lines alone does not check the second part: indexing
    // from the origin generates the same number of lines, all of them a million
    // units away from what they are supposed to fill.
    // OFF the diagonal, deliberately: a region at (1e6, 1e6) sits on the path of
    // the 45° family drawn from the world origin, so it would be reached even by
    // an implementation that ignores the region entirely.
    const farRegion = { minX: 1e6, minY: 0, maxX: 1e6 + 100, maxY: 100 };
    const far = generateLines(patternByName("ANSI31")!, farRegion, {
      scale: 1,
      angle: 0,
      origin: pt(0, 0),
    });
    expect(far.truncated).toBe(false);
    expect(far.lines.length).toBe(
      generateLines(patternByName("ANSI31")!, region, {
        scale: 1,
        angle: 0,
        origin: pt(0, 0),
      }).lines.length,
    );

    // At least one generated line actually crosses the far region.
    const reaches = far.lines.some((l) => {
      const spans = clipLine(l, [
        [
          pt(farRegion.minX, farRegion.minY),
          pt(farRegion.maxX, farRegion.minY),
          pt(farRegion.maxX, farRegion.maxY),
          pt(farRegion.minX, farRegion.maxY),
        ],
      ], "normal");
      return spans.length > 0;
    });
    expect(reaches).toBe(true);
  });

  test("scale multiplies the spacing, so fewer lines cover the same area", () => {
    const tight = generateLines(patternByName("ANSI31")!, region, {
      scale: 1,
      angle: 0,
      origin: pt(0, 0),
    });
    const loose = generateLines(patternByName("ANSI31")!, region, {
      scale: 4,
      angle: 0,
      origin: pt(0, 0),
    });
    expect(loose.lines.length).toBeLessThan(tight.lines.length);
  });

  test("a crosshatch generates BOTH families", () => {
    const one = generateLines(patternByName("ANSI31")!, region, {
      scale: 1,
      angle: 0,
      origin: pt(0, 0),
    }).lines.length;
    const two = generateLines(patternByName("ANSI37")!, region, {
      scale: 1,
      angle: 0,
      origin: pt(0, 0),
    }).lines.length;
    expect(two).toBeCloseTo(one * 2, -1);
  });

  test("an absurd scale TRUNCATES rather than hanging", () => {
    // A pattern scaled to near zero would generate until the browser dies.
    // Reaching the cap means the scale is wrong, and saying so beats freezing.
    const r = generateLines(
      patternByName("ANSI31")!,
      region,
      { scale: 1e-6, angle: 0, origin: pt(0, 0) },
      500,
    );
    expect(r.truncated).toBe(true);
    expect(r.lines.length).toBeLessThanOrEqual(500);
  });

  test("every shipped pattern generates something over a normal region", () => {
    for (const p of STANDARD_PATTERNS) {
      const r = generateLines(p, region, { scale: 1, angle: 0, origin: pt(0, 0) });
      expect(r.truncated, p.name).toBe(false);
      if (p.name !== "SOLID") expect(r.lines.length, p.name).toBeGreaterThan(0);
    }
  });
});

describe("pointInLoop", () => {
  test("distinguishes inside from outside", () => {
    expect(pointInLoop(pt(50, 50), outer)).toBe(true);
    expect(pointInLoop(pt(150, 50), outer)).toBe(false);
  });

  test("a point in a concave notch is OUTSIDE", () => {
    const u: Loop = [
      pt(0, 0),
      pt(100, 0),
      pt(100, 100),
      pt(70, 100),
      pt(70, 30),
      pt(30, 30),
      pt(30, 100),
      pt(0, 100),
    ];
    expect(pointInLoop(pt(50, 60), u)).toBe(false);
    expect(pointInLoop(pt(50, 10), u)).toBe(true);
  });
});
