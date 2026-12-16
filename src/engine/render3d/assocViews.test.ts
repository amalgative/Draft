import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE, type BlockRefEntity, type SolidEntity } from "../scene/entity";
import { makeBlockRefFields, type BlockDefinition } from "../scene/block";
import { PRESET_VIEWS } from "./views";
import { deserialize, serialize } from "../../io/amdr";
import {
  clipHlrToCircle,
  fitCurvedHlrEdges,
  generateAssocViewEntities,
  refreshAssocViews,
  sectionSolidsByPlane,
  setAutoUpdateAssocViewsEnabled,
} from "./assocViews";

function makeBox(id: string, length: number, width: number, height: number): SolidEntity {
  return {
    id,
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    elevation: 0,
    at: { x: 0, y: 0 },
    rotation: 0,
    primitive: { kind: "box", length, width, height },
  };
}

function makeCylinder(id: string, radius: number, height: number): SolidEntity {
  return {
    id,
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    elevation: 0,
    at: { x: 0, y: 0 },
    rotation: 0,
    primitive: { kind: "cylinder", radius, height },
  };
}

describe("Live associative 2D views & curved HLR", () => {
  it("reconstructs exact Circle and Arc primitives via curved HLR fitting", () => {
    const d = new Drawing("d", "D");
    d.add(makeCylinder("cyl-1", 5, 8));

    const res = generateAssocViewEntities(
      d,
      { kind: "base", view: PRESET_VIEWS.top, scale: 1, curvedHlr: true },
      () => d.nextId(),
    );
    const visibleCurves = res.entities.filter(
      (e) => e.layerId === "FLATSHOT" && (e.type === "circle" || e.type === "arc"),
    );
    const visibleLines = res.entities.filter(
      (e) => e.layerId === "FLATSHOT" && e.type === "line",
    );
    expect(visibleCurves).toHaveLength(1);
    expect(visibleLines).toHaveLength(0);
    const curve = visibleCurves[0]!;
    if (curve.type === "circle" || curve.type === "arc") {
      expect(curve.radius).toBeCloseTo(5, 2);
      expect(curve.center.x).toBeCloseTo(0, 2);
      expect(curve.center.y).toBeCloseTo(0, 2);
    }

    // Closed 36-segment circle chain fits an exact analytical Circle
    const circleEdges = Array.from({ length: 36 }, (_, k) => {
      const a0 = (k / 36) * 2 * Math.PI;
      const a1 = ((k + 1) / 36) * 2 * Math.PI;
      return {
        a: { x: 1 + 5 * Math.cos(a0), y: -2 + 5 * Math.sin(a0) },
        b: { x: 1 + 5 * Math.cos(a1), y: -2 + 5 * Math.sin(a1) },
      };
    });
    const circlePrims = fitCurvedHlrEdges(circleEdges);
    expect(circlePrims).toHaveLength(1);
    expect(circlePrims[0]!.kind).toBe("circle");
    if (circlePrims[0]!.kind === "circle") {
      expect(circlePrims[0]!.radius).toBeCloseTo(5, 3);
      expect(circlePrims[0]!.center.x).toBeCloseTo(1, 3);
      expect(circlePrims[0]!.center.y).toBeCloseTo(-2, 3);
    }

    // Open semi-circle chain should fit an Arc
    const arcEdges = Array.from({ length: 12 }, (_, k) => {
      const a0 = (k / 12) * Math.PI;
      const a1 = ((k + 1) / 12) * Math.PI;
      return {
        a: { x: 4 + 3 * Math.cos(a0), y: 2 + 3 * Math.sin(a0) },
        b: { x: 4 + 3 * Math.cos(a1), y: 2 + 3 * Math.sin(a1) },
      };
    });
    const prims = fitCurvedHlrEdges(arcEdges);
    expect(prims).toHaveLength(1);
    expect(prims[0]!.kind).toBe("arc");
    if (prims[0]!.kind === "arc") {
      expect(prims[0]!.radius).toBeCloseTo(3, 3);
      expect(prims[0]!.center.x).toBeCloseTo(4, 3);
      expect(prims[0]!.center.y).toBeCloseTo(2, 3);
    }
  });

  it("slices solids across arbitrary 3D section planes and clips detail edges to a circle", () => {
    const box = makeBox("b1", 10, 6, 4);
    const vertLoops = sectionSolidsByPlane([box], {
      normal: { x: 1, y: 0, z: 0 },
      offset: 2,
    });
    expect(vertLoops.length).toBeGreaterThanOrEqual(1);

    const clipped = clipHlrToCircle(
      [{ a: { x: -10, y: 0 }, b: { x: 10, y: 0 } }],
      { x: 0, y: 0 },
      3,
    );
    expect(clipped).toHaveLength(1);
    expect(clipped[0]!.a.x).toBeCloseTo(-3, 5);
    expect(clipped[0]!.b.x).toBeCloseTo(3, 5);
  });

  it("automatically updates associative VIEWBASE blocks when 3D solids change and persists assocView in .amdr", () => {
    const d = new Drawing("d", "D");
    const box = makeBox("b1", 10, 4, 6);
    d.add(box);

    const spec = { kind: "base" as const, view: PRESET_VIEWS.front, scale: 1, curvedHlr: true };
    const init = generateAssocViewEntities(d, spec, () => d.nextId());
    const def: BlockDefinition = {
      id: "VIEW-FRONT",
      name: "VIEW-FRONT",
      basePoint: init.basePoint,
      entities: init.entities,
      assocView: spec,
    };
    d.setBlock(def);
    const ref: BlockRefEntity = {
      id: d.nextId(),
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields(def.id, { x: 50, y: 0 }),
    };
    d.add(ref);

    const xsBefore = d
      .block("VIEW-FRONT")!
      .entities.flatMap((e) => (e.type === "line" ? [e.a.x, e.b.x] : []));
    expect(Math.max(...xsBefore) - Math.min(...xsBefore)).toBeCloseTo(10, 2);

    // Modify the 3D box length 10 -> 24 -> Drawing.propagate automatically refreshes VIEW-FRONT!
    d.replace({
      ...box,
      primitive: { kind: "box", length: 24, width: 4, height: 6 },
    });

    const xsAfter = d
      .block("VIEW-FRONT")!
      .entities.flatMap((e) => (e.type === "line" ? [e.a.x, e.b.x] : []));
    expect(Math.max(...xsAfter) - Math.min(...xsAfter)).toBeCloseTo(24, 2);

    // .amdr round-trip keeps assocView metadata intact
    const dto = serialize(d);
    const loaded = deserialize(dto, "d-loaded").drawing;
    expect(loaded.block("VIEW-FRONT")?.assocView).toEqual(spec);

    // Pausing autoUpdateAssocViews defers regeneration for section/detail views until manual refresh
    const secInit = generateAssocViewEntities(
      d,
      { kind: "section", view: { azimuth: 0, elevation: Math.PI / 2 }, scale: 1, sectionPlane: { normal: { x: 0, y: 0, z: 1 }, offset: 3 } },
      () => d.nextId(),
    );
    d.setBlock({
      id: "VIEW-SEC",
      name: "VIEW-SEC",
      basePoint: secInit.basePoint,
      entities: secInit.entities,
      assocView: {
        kind: "section",
        view: { azimuth: 0, elevation: Math.PI / 2 },
        scale: 1,
        sectionPlane: { normal: { x: 0, y: 0, z: 1 }, offset: 3 },
      },
    });
    const detInit = generateAssocViewEntities(
      d,
      { kind: "detail", view: { azimuth: 0, elevation: Math.PI / 2 }, scale: 2, detail: { center: { x: 0, y: 0 }, radius: 10 } },
      () => d.nextId(),
    );
    d.setBlock({
      id: "VIEW-DET",
      name: "VIEW-DET",
      basePoint: detInit.basePoint,
      entities: detInit.entities,
      assocView: {
        kind: "detail",
        view: { azimuth: 0, elevation: Math.PI / 2 },
        scale: 2,
        detail: { center: { x: 0, y: 0 }, radius: 10 },
      },
    });

    setAutoUpdateAssocViewsEnabled(false);
    try {
      d.replace({
        ...box,
        primitive: { kind: "box", length: 40, width: 4, height: 6 },
      });
      const xsPaused = d
        .block("VIEW-FRONT")!
        .entities.flatMap((e) => (e.type === "line" ? [e.a.x, e.b.x] : []));
      expect(Math.max(...xsPaused) - Math.min(...xsPaused)).toBeCloseTo(24, 2);

      const refreshed = refreshAssocViews(d);
      expect(refreshed).toBe(3);
      const xsNow = d
        .block("VIEW-FRONT")!
        .entities.flatMap((e) => (e.type === "line" ? [e.a.x, e.b.x] : []));
      expect(Math.max(...xsNow) - Math.min(...xsNow)).toBeCloseTo(40, 2);
    } finally {
      setAutoUpdateAssocViewsEnabled(true);
    }
  });
});
