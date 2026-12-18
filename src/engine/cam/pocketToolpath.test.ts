import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { makeCircle, makeLine, makePolyline } from "../scene/entity";
import { exactLoopArea } from "../scene/regionArea";
import { pt } from "../geometry/vec";
import { planProfileExport } from "./profileExport";
import { generatePocketToolpath } from "./pocketToolpath";

describe("generatePocketToolpath", () => {
  it("generates monotonic shrinking inward rings for closed rectangular pockets in inside-out & outside-in order", () => {
    const d = new Drawing("p", "Pocket");
    const l0 = d.activeLayer;
    d.add(
      makePolyline(
        "box",
        [
          { x: 0, y: 0, bulge: 0 },
          { x: 60, y: 0, bulge: 0 },
          { x: 60, y: 40, bulge: 0 },
          { x: 0, y: 40, bulge: 0 },
        ],
        true,
        l0,
      ),
    );
    const plan = planProfileExport([...d.all()], {
      block: (id) => d.block(id),
      arrayItems: (e) => d.arrayItems(e),
    });

    const insideOut = generatePocketToolpath(plan, {
      toolDiameter: 6,
      stepover: 0.5,
      direction: "inside-out",
    });
    expect(insideOut.ringCount).toBeGreaterThan(3);
    expect(insideOut.skippedOpenCount).toBe(0);
    expect(insideOut.totalLength).toBeGreaterThan(0);

    // Inside-out emits deepest inner rings first (non-decreasing area along ring index).
    const areasIn = insideOut.rings.map((r) => Math.abs(exactLoopArea(r.vertices)));
    for (let i = 1; i < areasIn.length; i++) {
      expect(areasIn[i]!).toBeGreaterThanOrEqual(areasIn[i - 1]! - 1e-4);
    }
    // Outer-most boundary ring must stay strictly inside the 60x40 stock rectangle.
    expect(areasIn[areasIn.length - 1]!).toBeLessThan(60 * 40);

    const outsideIn = generatePocketToolpath(plan, {
      toolDiameter: 6,
      stepover: 0.5,
      direction: "outside-in",
    });
    expect(outsideIn.ringCount).toBe(insideOut.ringCount);
    const areasOut = outsideIn.rings.map((r) => Math.abs(exactLoopArea(r.vertices)));
    for (let i = 1; i < areasOut.length; i++) {
      expect(areasOut[i]!).toBeLessThanOrEqual(areasOut[i - 1]! + 1e-4);
    }
  });

  it("preserves circular arc bulges inside circular pockets and skips open lines cleanly", () => {
    const d = new Drawing("c", "CircPocket");
    const l0 = d.activeLayer;
    d.add(makeCircle("circ", pt(25, 25), 20, l0));
    d.add(makeLine("open1", pt(100, 0), pt(130, 0), l0));

    const plan = planProfileExport([...d.all()], {
      block: (id) => d.block(id),
      arrayItems: (e) => d.arrayItems(e),
    });
    const res = generatePocketToolpath(plan, {
      toolDiameter: 5,
      stepover: 0.5,
    });
    expect(res.ringCount).toBeGreaterThan(2);
    expect(res.skippedOpenCount).toBe(1);
    const hasArcBulges = res.rings.some((r) => r.vertices.some((v) => Math.abs(v.bulge) > 1e-3));
    expect(hasArcBulges).toBe(true);
  });

  it("respects inner island hole clearance and rejects non-positive cutter diameters", () => {
    const d = new Drawing("h", "IslandPocket");
    const l0 = d.activeLayer;
    d.add(makeCircle("outer", pt(0, 0), 30, l0));
    d.add(makeCircle("island", pt(0, 0), 12, l0));
    const plan = planProfileExport([...d.all()], {
      block: (id) => d.block(id),
      arrayItems: (e) => d.arrayItems(e),
    });

    const pocket = generatePocketToolpath(plan, {
      toolDiameter: 6,
      stepover: 0.5,
    });
    expect(pocket.ringCount).toBeGreaterThan(0);
    // Every emitted ring vertex must stay outside or clear of the 12-radius island.
    for (const r of pocket.rings) {
      for (const v of r.vertices) {
        expect(Math.hypot(v.x, v.y)).toBeGreaterThanOrEqual(12 + 3 * 0.85 - 1e-3);
      }
    }

    // Rectangular pocket with an off-center hole intersecting only the straight side of inner rings
    const dRect = new Drawing("h-rect", "RectWithEdgeHole");
    const lRect = dRect.activeLayer;
    dRect.add(
      makePolyline(
        "rect-part",
        [
          { x: 0, y: 0, bulge: 0 },
          { x: 100, y: 0, bulge: 0 },
          { x: 100, y: 60, bulge: 0 },
          { x: 0, y: 60, bulge: 0 },
        ],
        true,
        lRect,
      ),
    );
    dRect.add(makeCircle("edge-hole", pt(50, 42), 5, lRect));
    const rectPlan = planProfileExport([...dRect.all()], {
      block: (id) => dRect.block(id),
      arrayItems: (e) => dRect.arrayItems(e),
    });
    const rectPocket = generatePocketToolpath(rectPlan, { toolDiameter: 6, stepover: 0.5 });
    expect(rectPocket.ringCount).toBeGreaterThan(0);
    for (const r of rectPocket.rings) {
      for (let i = 0; i < r.vertices.length; i++) {
        const a = r.vertices[i]!;
        const b = r.vertices[(i + 1) % r.vertices.length]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const lenSq = dx * dx + dy * dy;
        const t = lenSq > 0 ? Math.max(0, Math.min(1, ((50 - a.x) * dx + (42 - a.y) * dy) / lenSq)) : 0;
        const dCenter = Math.hypot(50 - (a.x + t * dx), 42 - (a.y + t * dy));
        expect(dCenter).toBeGreaterThan(5 + 3 * 0.85 - 0.5);
      }
    }

    expect(() => generatePocketToolpath(plan, { toolDiameter: 0 })).toThrow();
  });
});
