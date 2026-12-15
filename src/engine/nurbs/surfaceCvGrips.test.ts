import { describe, expect, it } from "vitest";
import { nurbsCurve, nurbsSurface, v3 } from "@amalgative/geometry-kernel";
import { defaultNurbsTol, makeNurbsSurfaceEntity, surfExtrude } from "./surfaceOps";
import { surfaceCvData } from "./surfaceCvGrips";

function unwrap<T>(r: { ok: true; value: T } | { ok: false; reason?: string; refusal?: { key: string } }): T {
  if (!r.ok) throw new Error(r.reason ?? r.refusal?.key ?? "failed");
  return r.value;
}

describe("NURBS surface CV grips", () => {
  const tol = defaultNurbsTol();

  it("extracts world-space CV grips and control-polygon edges respecting entity placement", () => {
    const c = unwrap(
      nurbsCurve(
        { degree: 2, controls: [v3(0, 0, 0), v3(2, 0, 1), v3(4, 0, 0)], knots: [0, 0, 0, 1, 1, 1] },
        tol,
      ),
    );
    const s = unwrap(surfExtrude(c, v3(0, 5, 0), tol));
    const ent = unwrap(makeNurbsSurfaceEntity("s1", [s], "Sheet", "0", tol));
    const placed = { ...ent, at: { x: 10, y: 20 }, rotation: Math.PI / 2 };

    const data = surfaceCvData(placed);
    // 3x2 grid -> 6 grips, edges: (3-1)*2 + 3*(2-1) = 4 + 3 = 7 edges
    expect(data.grips).toHaveLength(6);
    expect(data.edges).toHaveLength(7);

    // Original CV (4, 0, 0) rotated 90° around Z -> (0, 4, 0), translated by (10, 20) -> (10, 24, 0)
    const g20 = data.grips.find((g) => g.uIndex === 2 && g.vIndex === 0)!;
    expect(g20.at.x).toBeCloseTo(10, 5);
    expect(g20.at.y).toBeCloseTo(24, 5);
    expect(g20.at.z).toBeCloseTo(0, 5);
  });

  it("skips CV overlay when total control vertices exceed MAX_CVS_PER_SURFACE (64)", () => {
    const controls: ReturnType<typeof v3>[][] = [];
    for (let i = 0; i < 9; i++) {
      const row: ReturnType<typeof v3>[] = [];
      for (let j = 0; j < 9; j++) row.push(v3(i, j, 0));
      controls.push(row);
    }
    const knots = [0, 0, 1 / 8, 2 / 8, 3 / 8, 4 / 8, 5 / 8, 6 / 8, 7 / 8, 1, 1];
    const dense = unwrap(
      nurbsSurface({ degreeU: 1, degreeV: 1, knotsU: knots, knotsV: knots, controls }, tol),
    );
    const ent = unwrap(makeNurbsSurfaceEntity("dense", [dense], "Dense", "0", tol));
    const data = surfaceCvData(ent);
    expect(data.grips).toEqual([]);
    expect(data.edges).toEqual([]);
  });
});
