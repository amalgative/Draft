import { describe, expect, it } from "vitest";
import { acquireOtrack, findOtrack, MAX_OTRACK_POINTS } from "./otrack";

describe("acquireOtrack", () => {
  it("deduplicates near-identical points, promotes re-acquired points, and caps length", () => {
    let pts = acquireOtrack([], { at: { x: 0, y: 0 }, entityId: "a" });
    pts = acquireOtrack(pts, { at: { x: 10, y: 0 }, entityId: "b" });
    pts = acquireOtrack(pts, { at: { x: 20, y: 0 }, entityId: "c" });
    pts = acquireOtrack(pts, { at: { x: 30, y: 0 }, entityId: "d" });
    expect(pts).toHaveLength(MAX_OTRACK_POINTS);
    expect(pts.map((p) => p.entityId)).toEqual(["d", "c", "b"]);

    pts = acquireOtrack(pts, { at: { x: 10, y: 0 }, entityId: "b2" });
    expect(pts).toHaveLength(MAX_OTRACK_POINTS);
    expect(pts[0]!.entityId).toBe("b2");
  });
});

describe("findOtrack", () => {
  const baseOpts = {
    aperture: 0.5,
    polar: false,
    polarIncrement: 30,
    polarThreshold: 5,
  };

  it("tracks horizontally and vertically from a single acquired point", () => {
    const h = findOtrack({ x: 12, y: 4.2 }, [{ at: { x: 2, y: 4 } }], baseOpts);
    expect(h).not.toBeNull();
    expect(h!.point.x).toBeCloseTo(12);
    expect(h!.point.y).toBeCloseTo(4);
    expect(h!.rays).toHaveLength(1);
    expect(h!.rays[0]!.angle).toBeCloseTo(0);

    const v = findOtrack({ x: 2.25, y: 15 }, [{ at: { x: 2, y: 4 } }], baseOpts);
    expect(v).not.toBeNull();
    expect(v!.point.x).toBeCloseTo(2);
    expect(v!.point.y).toBeCloseTo(15);
    expect(v!.rays[0]!.angle).toBeCloseTo(Math.PI / 2);
  });

  it("returns null outside aperture", () => {
    const res = findOtrack({ x: 5, y: 5 }, [{ at: { x: 0, y: 0 } }], baseOpts);
    expect(res).toBeNull();
  });

  it("tracks along polar increments when polar is active", () => {
    const angle = Math.PI / 6; // 30 deg
    const res = findOtrack(
      { x: 10 * Math.cos(angle) + 0.1, y: 10 * Math.sin(angle) - 0.1 },
      [{ at: { x: 0, y: 0 } }],
      { ...baseOpts, polar: true, polarIncrement: 30 },
    );
    expect(res).not.toBeNull();
    expect(res!.rays[0]!.angle).toBeCloseTo(angle);
  });

  it("tracks isometric axes (30/90/150 deg) when isometric is enabled", () => {
    const angle = (150 * Math.PI) / 180;
    const res = findOtrack(
      { x: 10 * Math.cos(angle), y: 10 * Math.sin(angle) + 0.1 },
      [{ at: { x: 0, y: 0 } }],
      { ...baseOpts, isometric: true },
    );
    expect(res).not.toBeNull();
    expect(res!.rays[0]!.angle).toBeCloseTo(angle);
  });

  it("finds the intersection corner of two orthogonal acquired points", () => {
    const pts = [{ at: { x: 10, y: 2 } }, { at: { x: 3, y: 8 } }];
    const res = findOtrack({ x: 10.2, y: 7.8 }, pts, baseOpts);
    expect(res).not.toBeNull();
    expect(res!.rays).toHaveLength(2);
    expect(res!.point.x).toBeCloseTo(10);
    expect(res!.point.y).toBeCloseTo(8);
  });
});
