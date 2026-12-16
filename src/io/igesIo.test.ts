import { describe, expect, it } from "vitest";
import { nurbsSurface, v3 } from "@amalgative/geometry-kernel";
import { pt } from "../engine/geometry/vec";
import {
  DEFAULT_APPEARANCE,
  makeArc,
  makeCircle,
  makeLine,
  makePoint,
  makePolyline,
  type SplineEntity,
  type SurfaceEntity,
} from "../engine/scene/entity";
import { defaultNurbsTol, makeNurbsSurfaceEntity } from "../engine/nurbs/surfaceOps";
import { exportIges, readIges } from "./igesIo";
import { sniff } from "./convert/sniff";

describe("IGES 5.3 parser, writer, and format sniff", () => {
  it("round-trips 2D/3D curves, B-spline curves (126), and NURBS surfaces (128)", () => {
    const tol = defaultNurbsTol();
    const sRes = nurbsSurface(
      {
        degreeU: 1,
        degreeV: 1,
        knotsU: [0, 0, 1, 1],
        knotsV: [0, 0, 1, 1],
        controls: [
          [v3(0, 0, 0), v3(0, 10, 0)],
          [v3(10, 0, 0), v3(10, 10, 4)],
        ],
      },
      tol,
    );
    expect(sRes.ok).toBe(true);
    if (!sRes.ok) return;
    const surfEnt = makeNurbsSurfaceEntity("s1", [sRes.value], "Patch", "0", tol);
    expect(surfEnt.ok).toBe(true);
    if (!surfEnt.ok) return;

    const spline: SplineEntity = {
      id: "sp1",
      type: "spline",
      points: [pt(0, 0), pt(5, 8), pt(10, 0)],
      closed: false,
      nurbs: {
        degree: 2,
        controls: [pt(0, 0), pt(5, 8), pt(10, 0)],
        knots: [0, 0, 0, 1, 1, 1],
      },
      layerId: "0",
      ...DEFAULT_APPEARANCE,
    };

    const source = [
      makeLine("l1", pt(0, 0), pt(10, 5), "0"),
      makeCircle("c1", pt(5, 5), 3, "0"),
      makeArc("a1", { center: pt(0, 0), radius: 4, startAngle: 0, endAngle: Math.PI / 2 }, "0"),
      makePoint("p1", pt(2, 3), "0"),
      makePolyline(
        "pl1",
        [
          { x: 0, y: 0, bulge: 0 },
          { x: 4, y: 0, bulge: 0 },
          { x: 4, y: 4, bulge: 0 },
        ],
        false,
        "0",
      ),
      spline,
      surfEnt.value,
    ];

    const igesText = exportIges(source, "MM");
    for (const line of igesText.trimEnd().split("\n")) {
      expect(line).toHaveLength(80);
    }

    const sniffed = sniff(new TextEncoder().encode(igesText));
    expect(sniffed.format).toBe("iges");

    let n = 0;
    const imported = readIges(igesText, () => `imp_${++n}`, "0");
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    const types = imported.entities.map((e) => e.type);
    expect(types).toEqual([
      "line",
      "circle",
      "arc",
      "point",
      "polyline",
      "spline",
      "surface",
    ]);

    const impSurf = imported.entities[6] as SurfaceEntity;
    expect(impSurf.faces).toHaveLength(1);
    expect(impSurf.faces[0]!.mesh.tris.length).toBeGreaterThan(0);
  });

  it("refuses non-IGES input cleanly", () => {
    const res = readIges("not iges at all\n", () => "id1", "0");
    expect(res).toEqual({ ok: false, refusal: "notIges" });
  });
});
