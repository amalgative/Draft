import { describe, expect, it } from "vitest";
import { newBimModel } from "../state/bimDocumentStore";
import { routeMepWithAStar, sizeMepConduitOrDuct } from "./mepAutoRouter";

describe("mepAutoRouter (MEPROUTE, MEPSIZE & Penetration Sleeves)", () => {
  it("sizes HVAC ducts, water pipes, and sloped sanitary drains cleanly", () => {
    const duct = sizeMepConduitOrDuct("supply_air", 450);
    expect(duct.shape).toBe("rect");
    expect(duct.widthMm).toBeGreaterThanOrEqual(250);
    expect(duct.heightMm).toBeGreaterThanOrEqual(150);

    const san = sizeMepConduitOrDuct("sanitary", 12);
    expect(san.shape).toBe("round");
    expect(san.diameterMm).toBe(80);
    expect(san.slopePct).toBe(2.0);
  });

  it("routes around a structural column obstacle and places a sleeve when crossing a wall", () => {
    const model = newBimModel();
    const levelId = model.levels()[0]!.id;

    // Wall type + dividing wall across x=5000
    model.addType({
      id: "wt1",
      category: "wall",
      name: "Partition 150",
      parameters: [{ name: "thickness", kind: "length", binding: "type" }],
      values: { thickness: 150 },
    });
    model.addElement({
      id: "w1",
      category: "wall",
      typeId: "wt1",
      host: { kind: "level", id: levelId },
      level: levelId,
      location: { kind: "line", start: { x: 5000, y: -3000 }, end: { x: 5000, y: 3000 } },
      parameters: {},
    });

    // Column blocking direct line at (2500, 0)
    model.addType({
      id: "ct1",
      category: "column",
      name: "Col 500",
      parameters: [{ name: "width", kind: "length", binding: "type" }],
      values: { width: 500 },
    });
    model.addElement({
      id: "c1",
      category: "column",
      typeId: "ct1",
      host: { kind: "level", id: levelId },
      level: levelId,
      location: { kind: "line", start: { x: 2500, y: 0 }, end: { x: 2500, y: 0 } },
      parameters: {},
    });

    const res = routeMepWithAStar(model, {
      start: { x: 0, y: 0 },
      end: { x: 8000, y: 0 },
      levelId,
      system: "supply_air",
      loadValue: 400,
    });

    expect(res.runsCreated).toBeGreaterThanOrEqual(3); // detoured around column
    expect(res.bendsCount).toBeGreaterThanOrEqual(2);
    expect(res.sleevesCreated).toBe(1);
    expect(res.totalLengthM).toBeGreaterThan(8);
  });
});
