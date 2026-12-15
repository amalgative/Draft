import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { makeLine, type LineEntity } from "../scene/entity";
import { gripToPointRef, solveConstrainedGripDrag } from "./gripSolve";

describe("live 2D constraint grip drag solver", () => {
  it("maps entity grip indices accurately to PointRefs", () => {
    const line = makeLine("l1", { x: 0, y: 0 }, { x: 10, y: 0 }, "0");
    expect(gripToPointRef(line, 0)).toEqual({ entityId: "l1", part: "start" });
    expect(gripToPointRef(line, 1)).toBeNull(); // midpoint moves whole line
    expect(gripToPointRef(line, 2)).toEqual({ entityId: "l1", part: "end" });
  });

  it("returns null for unconstrained entities and solves linked chains under soft DragTarget", () => {
    const d = new Drawing("d", "Linkage");
    const l1 = makeLine("l1", { x: 0, y: 0 }, { x: 10, y: 0 }, "0");
    const l2 = makeLine("l2", { x: 10, y: 0 }, { x: 10, y: 8 }, "0");
    const free = makeLine("free", { x: 30, y: 0 }, { x: 40, y: 0 }, "0");
    d.addMany([l1, l2, free]);
    d.setConstraints([
      { id: "gc1", kind: "fix", point: { entityId: "l1", part: "start" }, x: 0, y: 0 },
      { id: "gc2", kind: "horizontal", a: { entityId: "l1", part: "start" }, b: { entityId: "l1", part: "end" } },
      {
        id: "gc3",
        kind: "coincident",
        a: { entityId: "l1", part: "end" },
        b: { entityId: "l2", part: "start" },
      },
      { id: "gc4", kind: "vertical", a: { entityId: "l2", part: "start" }, b: { entityId: "l2", part: "end" } },
    ]);

    expect(solveConstrainedGripDrag(d, free, 2, { x: 50, y: 5 })).toBeNull();

    // Pull l1's end grip (index 2) to (18, 7): l1 must stay horizontal (y=0) and l2 must slide to x≈18
    const solved = solveConstrainedGripDrag(d, l1, 2, { x: 18, y: 7 })!;
    expect(solved).not.toBeNull();
    const afterL1 = solved.after.find((e) => e.id === "l1") as LineEntity;
    const afterL2 = solved.after.find((e) => e.id === "l2") as LineEntity;
    expect(afterL1.b.x).toBeCloseTo(18, 4);
    expect(afterL1.b.y).toBeCloseTo(0, 4);
    expect(afterL2.a.x).toBeCloseTo(18, 4);
    expect(afterL2.a.y).toBeCloseTo(0, 4);
    expect(afterL2.b.x).toBeCloseTo(18, 4);
  });
});
