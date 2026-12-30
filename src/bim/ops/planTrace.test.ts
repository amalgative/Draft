import { describe, expect, it } from "vitest";
import { DEFAULT_APPEARANCE, type ArcEntity, type LineEntity } from "../../engine/scene/entity";
import { newBimModel } from "../state/bimDocumentStore";
import { tracePlanToBim } from "./planTrace";

function line(id: string, x1: number, y1: number, x2: number, y2: number): LineEntity {
  return {
    id,
    type: "line",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    a: { x: x1, y: y1 },
    b: { x: x2, y: y2 },
  };
}

function arc(id: string, cx: number, cy: number, radius: number): ArcEntity {
  return {
    id,
    type: "arc",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    center: { x: cx, y: cy },
    radius,
    startAngle: 0,
    endAngle: Math.PI / 2,
  };
}

describe("tracePlanToBim (2D Sketch / Underlay -> Native BIM)", () => {
  it("pairs double-line walls, detects a door gap + swing arc and window gap, and creates enclosed rooms", () => {
    const model = newBimModel();
    const levelId = model.levels()[0]!.id;

    // 6000 x 4000 room with double-line south wall (200mm thick), door gap on west wall (900mm + swing arc),
    // and window gap on north wall (1400mm).
    const entities = [
      // South wall (double line, 200mm thick)
      line("s1", 0, -100, 6000, -100),
      line("s2", 0, 100, 6000, 100),
      // East wall (single centerline)
      line("e1", 6000, 0, 6000, 4000),
      // North wall with 1400mm window opening (x=2300..3700)
      line("n1", 0, 4000, 2300, 4000),
      line("n2", 3700, 4000, 6000, 4000),
      // West wall with 900mm door opening (y=1500..2400) + door swing arc
      line("w1", 0, 0, 0, 1500),
      line("w2", 0, 2400, 0, 4000),
      arc("doorArc", 0, 1500, 900),
    ];

    const res = tracePlanToBim(model, entities, levelId);
    expect(res.wallsAdded).toBe(4);
    expect(res.doorsAdded).toBe(1);
    expect(res.windowsAdded).toBe(1);
    expect(res.roomsAdded).toBe(1);

    expect(model.elementsOfCategory("wall")).toHaveLength(4);
    expect(model.elementsOfCategory("door")).toHaveLength(1);
    expect(model.elementsOfCategory("window")).toHaveLength(1);
    expect(model.elementsOfCategory("room")).toHaveLength(1);
  });
});
