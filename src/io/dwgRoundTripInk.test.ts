import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { DEFAULT_LINEWEIGHT, makeLayer } from "../engine/scene/layer";
import {
  BY_BLOCK,
  DEFAULT_APPEARANCE,
  makeArc,
  makeCircle,
  makeEllipse,
  makeLine,
  makePolyline,
  makeSpline,
  makeText,
  type Entity,
  type EntityId,
  type SolidEntity,
} from "../engine/scene/entity";
import { makeHatchFields } from "../engine/scene/hatch";
import { exportDwg } from "./dwgExport";
import { importDwg } from "./dwgImport";

const WHEN = new Date(Date.UTC(2026, 9, 15, 12, 0, 0));

describe("DWG 2018 round-trip per-entity ink and layer lineweight fidelity", () => {
  it("preserves exact ACI color, 24-bit truecolor, ByBlock color, entity lineweights, and layer lineweights", () => {
    const drawing = new Drawing("d1", "InkTest");

    const lThin = makeLayer("Thin", "#ff0000");
    lThin.lineweight = 0.25;
    drawing.addLayer(lThin);

    const lMed = makeLayer("Med", "#00ff00");
    lMed.lineweight = 0.5;
    drawing.addLayer(lMed);

    const lThick = makeLayer("Thick", "#0000ff");
    lThick.lineweight = 1.0;
    drawing.addLayer(lThick);

    drawing.add({
      ...makeLine("e1" as EntityId, { x: 0, y: 0 }, { x: 20, y: 0 }, lThin.id),
      color: "#ff0000", // exact ACI 1
      lineweight: 0.18,
    });
    drawing.add({
      ...makeCircle("e2" as EntityId, { x: 30, y: 10 }, 5, lMed.id),
      color: "#4a7c59", // 24-bit truecolor (not on ACI palette)
      lineweight: 0.35,
    });
    drawing.add({
      ...makeArc(
        "e3" as EntityId,
        { center: { x: 50, y: 10 }, radius: 6, startAngle: 0, endAngle: Math.PI / 2 },
        lThick.id,
      ),
      color: BY_BLOCK,
      lineweight: BY_BLOCK,
    });
    drawing.add({
      ...makePolyline(
        "e4" as EntityId,
        [
          { x: 0, y: 20, bulge: 0 },
          { x: 15, y: 20, bulge: 0 },
          { x: 15, y: 30, bulge: 0 },
        ],
        false,
        lThin.id,
      ),
      color: "#4a7c59",
      lineweight: 0.7,
    });
    drawing.add({
      ...makeText("e5" as EntityId, { x: 25, y: 25 }, "Label", 3, lMed.id),
      color: "#00ff00",
      lineweight: 0.18,
    });
    drawing.add({
      ...makeEllipse(
        "e6" as EntityId,
        { center: { x: 60, y: 25 }, major: { x: 8, y: 0 }, ratio: 0.5 },
        lThick.id,
      ),
      color: "#4a7c59",
      lineweight: 0.35,
    });
    drawing.add({
      ...makeSpline(
        "e7" as EntityId,
        { points: [{ x: 0, y: 40 }, { x: 10, y: 45 }, { x: 20, y: 40 }], closed: false },
        lThin.id,
      ),
      color: "#ff0000",
      lineweight: 0.7,
    });
    drawing.add({
      id: "e8" as EntityId,
      layerId: lMed.id,
      ...DEFAULT_APPEARANCE,
      ...makeHatchFields(
        [],
        [[{ x: 30, y: 40 }, { x: 40, y: 40 }, { x: 40, y: 50 }, { x: 30, y: 50 }]],
        { patternName: "SOLID" },
      ),
      color: "#4a7c59",
      lineweight: 0.18,
    } as Entity);
    const solid: SolidEntity = {
      id: "e9" as EntityId,
      type: "solid",
      layerId: lThick.id,
      ...DEFAULT_APPEARANCE,
      at: { x: 0, y: 0 },
      rotation: 0,
      primitive: { kind: "box", length: 8, width: 8, height: 6 },
      color: "#4a7c59",
      lineweight: 0.35,
    };
    drawing.add(solid);

    const out = exportDwg(drawing, { now: WHEN });
    expect(out.approximated.get("entityColor")).toBeUndefined();
    expect(out.approximated.get("entityLineweight")).toBeUndefined();
    expect(out.approximated.get("layerLineweight")).toBeUndefined();
    expect(out.bytes).not.toBeNull();

    let n = 0;
    const back = importDwg(out.bytes!, () => `b${++n}` as EntityId);
    expect(back).not.toBeNull();

    const layerByName = new Map(back!.layers.map((l) => [l.name, l]));
    expect(layerByName.get("0")?.lineweight).toBe(DEFAULT_LINEWEIGHT);
    expect(layerByName.get("Thin")?.lineweight).toBe(0.25);
    expect(layerByName.get("Med")?.lineweight).toBe(0.5);
    expect(layerByName.get("Thick")?.lineweight).toBe(1.0);

    const find = (type: string) => back!.entities.find((e) => e.type === type)!;
    expect(find("line").color).toBe("#ff0000");
    expect(find("line").lineweight).toBe(0.18);

    expect(find("circle").color).toBe("#4a7c59");
    expect(find("circle").lineweight).toBe(0.35);

    expect(find("arc").color).toBe(BY_BLOCK);
    expect(find("arc").lineweight).toBe(BY_BLOCK);

    expect(find("polyline").color).toBe("#4a7c59");
    expect(find("polyline").lineweight).toBe(0.7);

    expect(find("text").color).toBe("#00ff00");
    expect(find("text").lineweight).toBe(0.18);

    expect(find("ellipse").color).toBe("#4a7c59");
    expect(find("ellipse").lineweight).toBe(0.35);

    expect(find("spline").color).toBe("#ff0000");
    expect(find("spline").lineweight).toBe(0.7);

    expect(find("hatch").color).toBe("#4a7c59");
    expect(find("hatch").lineweight).toBe(0.18);

    expect(find("solid").color).toBe("#4a7c59");
    expect(find("solid").lineweight).toBe(0.35);
  });
});
