import { describe, expect, it } from "vitest";
import { buildWireframe, rgbOf } from "./wireframe";
import {
  DEFAULT_APPEARANCE,
  makeCircle,
  makeLine,
  makePolyline,
  makeText,
  type Entity,
} from "../scene/entity";
import { pt } from "../geometry/vec";

const opts = { tolerance: 0.1, colorOf: () => "#ffffff" };

/** The z of the nth vertex in the flat XYZ array. */
const zAt = (w: { positions: Float32Array }, n: number) => w.positions[n * 3 + 2];

describe("buildWireframe", () => {
  it("turns a line into exactly one segment", () => {
    const w = buildWireframe([makeLine("1", pt(0, 0), pt(10, 0), "0")], opts);
    expect(w.segmentCount).toBe(1);
    expect(Array.from(w.positions)).toEqual([0, 0, 0, 10, 0, 0]);
  });

  it("puts a flat entity on z = 0", () => {
    const w = buildWireframe([makeLine("1", pt(0, 0), pt(1, 0), "0")], opts);
    expect(zAt(w, 0)).toBe(0);
    expect(zAt(w, 1)).toBe(0);
  });

  it("LIFTS an elevated entity to its z — where 4.0 finally becomes visible", () => {
    const line = { ...makeLine("1", pt(0, 0), pt(1, 0), "0"), elevation: 12.5 };
    const w = buildWireframe([line], opts);
    expect(zAt(w, 0)).toBe(12.5);
    expect(zAt(w, 1)).toBe(12.5);
  });

  it("keeps a planar entity planar — both ends share one z", () => {
    // An entity holds a distance from a plane, not a z per vertex (§16.1).
    const c = { ...makeCircle("1", pt(0, 0), 5, "0"), elevation: -3 };
    const w = buildWireframe([c], opts);
    const zs = new Set<number>();
    for (let i = 0; i < w.segmentCount * 2; i++) zs.add(zAt(w, i));
    expect([...zs]).toEqual([-3]);
  });

  it("tessellates a circle rather than special-casing it", () => {
    // Reusing `flatten` is what stops the 2D and 3D panes disagreeing about how
    // round a circle is.
    const w = buildWireframe([makeCircle("1", pt(0, 0), 10, "0")], opts);
    expect(w.segmentCount).toBeGreaterThan(8);
  });

  it("facets more finely at a tighter tolerance", () => {
    const circle = makeCircle("1", pt(0, 0), 10, "0");
    const coarse = buildWireframe([circle], { ...opts, tolerance: 1 });
    const fine = buildWireframe([circle], { ...opts, tolerance: 0.01 });
    expect(fine.segmentCount).toBeGreaterThan(coarse.segmentCount);
  });

  it("carries one colour per vertex, resolved by the caller", () => {
    const w = buildWireframe([makeLine("1", pt(0, 0), pt(1, 0), "0")], {
      ...opts,
      colorOf: () => "#ff0000",
    });
    expect(Array.from(w.colors)).toEqual([1, 0, 0, 1, 0, 0]);
  });

  it("gives colours and positions the same vertex count", () => {
    const w = buildWireframe(
      [makeLine("1", pt(0, 0), pt(1, 0), "0"), makeCircle("2", pt(0, 0), 3, "0")],
      opts,
    );
    // A mismatch here renders as garbage colour, or crashes the GPU upload.
    expect(w.colors.length).toBe(w.positions.length);
  });

  it("skips entities that offer no path, like text", () => {
    // `flatten` returns nothing for annotation on purpose — it must not become
    // geometry that TRIM or a 3D view treats as line work.
    const text = makeText("1", pt(0, 0), "hello", 2.5, "0") as Entity;
    const w = buildWireframe([text], opts);
    expect(w.segmentCount).toBe(0);
  });

  it("reports null bounds for an empty drawing", () => {
    // Not a degenerate box at the origin, which would drag a zoom-extents across
    // the whole world.
    expect(buildWireframe([], opts).bounds).toBeNull();
  });

  it("bounds span all three axes", () => {
    const flat = makeLine("1", pt(0, 0), pt(10, 4), "0");
    const high = { ...makeLine("2", pt(-2, 0), pt(0, 0), "0"), elevation: 6 };
    const b = buildWireframe([flat, high], opts).bounds!;
    expect(b.minX).toBe(-2);
    expect(b.maxX).toBe(10);
    expect(b.maxY).toBe(4);
    expect(b.minZ).toBe(0);
    expect(b.maxZ).toBe(6);
  });
});

describe("rgbOf", () => {
  it("parses six-digit hex", () => {
    expect(rgbOf("#ff0000")).toEqual([1, 0, 0]);
  });

  it("expands three-digit hex", () => {
    expect(rgbOf("#f00")).toEqual([1, 0, 0]);
  });

  it("falls back to WHITE, not black, for an unparseable colour", () => {
    // Against a dark 3D background, black reads as missing geometry. White reads
    // as the wrong colour — which is the truth, and is noticeable.
    expect(rgbOf("rebeccapurple")).toEqual([1, 1, 1]);
  });
});

describe("thickness sweeps an entity into a surface (spec.md §16.8)", () => {
  const line = () => makeLine("1", pt(0, 0), pt(10, 0), "0");

  it("draws only the base when thickness is absent", () => {
    expect(buildWireframe([line()], opts).segmentCount).toBe(1);
  });

  it("draws base, swept top and a vertical at each end", () => {
    // One segment becomes four: bottom, top, and two verticals.
    const w = buildWireframe([{ ...line(), thickness: 5 }], opts);
    expect(w.segmentCount).toBe(4);
  });

  it("puts the swept copy exactly `thickness` above the base", () => {
    const w = buildWireframe([{ ...line(), thickness: 5 }], opts);
    const zs = [...new Set(Array.from(w.positions).filter((_, i) => i % 3 === 2))].sort(
      (a, b) => a - b,
    );
    expect(zs).toEqual([0, 5]);
  });

  it("sweeps from the ELEVATION, not from zero", () => {
    // The two stack: a wall on a raised slab starts at the slab.
    const w = buildWireframe([{ ...line(), elevation: 12, thickness: 3 }], opts);
    const zs = [...new Set(Array.from(w.positions).filter((_, i) => i % 3 === 2))].sort(
      (a, b) => a - b,
    );
    expect(zs).toEqual([12, 15]);
  });

  it("extrudes DOWNWARD for a negative thickness", () => {
    // A footing below its datum (§16.8).
    const w = buildWireframe([{ ...line(), elevation: 0, thickness: -4 }], opts);
    const b = w.bounds!;
    expect(b.minZ).toBe(-4);
    expect(b.maxZ).toBe(0);
  });

  it("includes the swept height in the bounds, so ZOOM EXTENTS frames it", () => {
    const b = buildWireframe([{ ...line(), thickness: 7 }], opts).bounds!;
    expect(b.maxZ).toBe(7);

    // HONEST NOTE: `seg` updates the bounds from BOTH endpoints, and no test
    // here can prove the second one is needed — verified by mutation,
    // 2026-07-25. The only segments whose endpoints differ in z are the
    // verticals, and their top z is always also the top profile's z, so the
    // first endpoint already covers it. The line stays because a bounds helper
    // that considered one endpoint would be a bug the moment a segment kind
    // with differing z arrives without a matching profile — a 3D polyline
    // (§16.1) being the obvious one. Do not delete it on the strength of
    // coverage.
  });

  it("closes the far end of an open path", () => {
    // Without the closing vertical, an open run has a top and a bottom that
    // never meet and the surface reads as two floating lines.
    const w = buildWireframe([{ ...line(), thickness: 5 }], opts);
    const segs: string[] = [];
    for (let s = 0; s < w.segmentCount; s++) {
      const o = s * 6;
      segs.push(
        [0, 1, 2, 3, 4, 5].map((k) => w.positions[o + k]).join(","),
      );
    }
    // A vertical at x = 10 (the far end) must exist.
    expect(segs.some((s) => s === "10,0,0,10,0,5")).toBe(true);
  });

  it("sweeps every span of a polyline, not just the first", () => {
    const poly = makePolyline(
      "1",
      [
        { x: 0, y: 0, bulge: 0 },
        { x: 10, y: 0, bulge: 0 },
        { x: 10, y: 10, bulge: 0 },
      ],
      false,
      "0",
    );
    const flat = buildWireframe([poly], opts).segmentCount;
    const swept = buildWireframe([{ ...poly, thickness: 3 }], opts).segmentCount;
    // Two spans: 2 base + 2 top + 3 verticals.
    expect(flat).toBe(2);
    expect(swept).toBe(7);
  });

  it("leaves annotation flat — text has no path to sweep", () => {
    const text = { ...makeText("1", pt(0, 0), "x", 2.5, "0"), thickness: 9 } as Entity;
    expect(buildWireframe([text], opts).segmentCount).toBe(0);
  });
});

describe("edge filtering for §16.7's shaded styles", () => {
  const solidEnt: Entity = {
    id: "s",
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    at: { x: 0, y: 0 },
    rotation: 0,
    primitive: { kind: "box", length: 10, width: 6, height: 4 },
  };
  const lineEnt: Entity = {
    id: "l",
    type: "line",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    a: { x: 0, y: 0 },
    b: { x: 5, y: 5 },
  };
  const opts = { tolerance: 0.1, colorOf: () => "#ffffff" };

  it("includes everything when no filter is given", () => {
    const w = buildWireframe([solidEnt, lineEnt], opts);
    expect(w.segmentCount).toBe(13); // a box's twelve edges, plus the line
  });

  it("keeps FACELESS geometry when a shaded style drops the rest", () => {
    // The whole point of the option. Suppressing every entity's edges in Shaded
    // deletes a drawing's lines and arcs from the 3D pane, and none of §16.7's
    // rows say that — only the edges of things that shade go away.
    const w = buildWireframe([solidEnt, lineEnt], {
      ...opts,
      include: (e) => e.type !== "solid",
    });
    expect(w.segmentCount).toBe(1);
  });

  it("reports bounds over what it actually EMITTED", () => {
    // Not over everything it was offered. The pane unions these with the face
    // extent to frame the model, and bounds covering filtered-out geometry
    // would make that union a no-op and hide the bug.
    const w = buildWireframe([solidEnt, lineEnt], {
      ...opts,
      include: (e) => e.type !== "solid",
    });
    expect(w.bounds).toEqual({ minX: 0, minY: 0, minZ: 0, maxX: 5, maxY: 5, maxZ: 0 });
  });

  it("builds nothing at all when the filter excludes everything", () => {
    const w = buildWireframe([solidEnt, lineEnt], { ...opts, include: () => false });
    expect(w.segmentCount).toBe(0);
    expect(w.bounds).toBeNull();
  });
});
