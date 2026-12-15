import { describe, expect, it } from "vitest";
import { pt } from "../geometry/vec";
import type { Constraint2D } from "../constraints/types";
import { makeCircle, makeLine, type CircleEntity, type LineEntity } from "./entity";
import type { BlockDefinition } from "./block";
import { componentContents, declaredParameters } from "./component";
import { constraintParameters, constraintsForEntities } from "./componentConstraints";
import { declareParameter, redeclareParameters, undeclareParameter } from "./componentRedeclare";
import { captureEdit, liftConstraintsForEditing } from "./blockEdit";

function constrainedBoxDef(over: Partial<BlockDefinition> = {}): BlockDefinition {
  // Parametric rectangle + circle hole with width, height, and radius constraints.
  const bottom = makeLine("b", pt(0, 0), pt(10, 0), "0");
  const right = makeLine("r", pt(10, 0), pt(10, 6), "0");
  const top = makeLine("t", pt(10, 6), pt(0, 6), "0");
  const left = makeLine("l", pt(0, 6), pt(0, 0), "0");
  const hole = makeCircle("c", pt(5, 3), 1, "0");

  const constraints: Constraint2D[] = [
    { id: "c1", kind: "fix", point: { entityId: "b", part: "start" }, x: 0, y: 0 },
    { id: "c2", kind: "horizontal", a: { entityId: "b", part: "start" }, b: { entityId: "b", part: "end" } },
    { id: "c3", kind: "horizontal", a: { entityId: "t", part: "start" }, b: { entityId: "t", part: "end" } },
    { id: "c4", kind: "vertical", a: { entityId: "r", part: "start" }, b: { entityId: "r", part: "end" } },
    { id: "c5", kind: "vertical", a: { entityId: "l", part: "start" }, b: { entityId: "l", part: "end" } },
    { id: "c6", kind: "coincident", a: { entityId: "b", part: "end" }, b: { entityId: "r", part: "start" } },
    { id: "c7", kind: "coincident", a: { entityId: "r", part: "end" }, b: { entityId: "t", part: "start" } },
    { id: "c8", kind: "coincident", a: { entityId: "t", part: "end" }, b: { entityId: "l", part: "start" } },
    { id: "c9", kind: "coincident", a: { entityId: "l", part: "end" }, b: { entityId: "b", part: "start" } },
    { id: "c10", kind: "distance", a: { entityId: "b", part: "start" }, b: { entityId: "b", part: "end" }, value: 10, parameterId: "Width" },
    { id: "c11", kind: "distance", a: { entityId: "r", part: "start" }, b: { entityId: "r", part: "end" }, value: 6, parameterId: "Height" },
    { id: "c12", kind: "radius", entityId: "c", value: 1, parameterId: "HoleR" },
  ];

  const base: BlockDefinition = {
    id: "Plate",
    name: "Plate",
    basePoint: pt(0, 0),
    entities: [bottom, right, top, left, hole],
    constraints,
    ...over,
  };
  return redeclareParameters(base, undefined, base.constraints);
}

describe("2D-constrained parametric blocks and components", () => {
  it("flexes two instances of the same constrained block independently without mutating definition entities", () => {
    const def = constrainedBoxDef();
    expect(Object.keys(def.params ?? {})).toEqual(["Width", "Height", "HoleR"]);
    expect(declaredParameters(def).map((p) => [p.id, p.kind, p.default])).toEqual([
      ["Width", "length", 10],
      ["Height", "length", 6],
      ["HoleR", "length", 1],
    ]);

    const small = componentContents(def, { params: { Width: 20, Height: 8, HoleR: 2 } });
    const large = componentContents(def, { params: { Width: 40, Height: 14, HoleR: 4 } });

    expect((small[0] as LineEntity).b.x).toBeCloseTo(20, 4);
    expect((small[1] as LineEntity).b.y).toBeCloseTo(8, 4);
    expect((small[4] as CircleEntity).radius).toBeCloseTo(2, 4);

    expect((large[0] as LineEntity).b.x).toBeCloseTo(40, 4);
    expect((large[1] as LineEntity).b.y).toBeCloseTo(14, 4);
    expect((large[4] as CircleEntity).radius).toBeCloseTo(4, 4);

    // Definition default geometry remains at 10x6, r=1.
    expect((def.entities[0] as LineEntity).b.x).toBeCloseTo(10, 6);
    expect((def.entities[4] as CircleEntity).radius).toBeCloseTo(1, 6);
  });

  it("handles angle dimensional constraints in degrees across params and radians in solver", () => {
    const l1 = makeLine("a1", pt(0, 0), pt(10, 0), "0");
    const l2 = makeLine("a2", pt(0, 0), pt(10, 10), "0");
    const constraints: Constraint2D[] = [
      { id: "f1", kind: "fix", point: { entityId: "a1", part: "start" }, x: 0, y: 0 },
      { id: "f2", kind: "fix", point: { entityId: "a1", part: "end" }, x: 10, y: 0 },
      { id: "co", kind: "coincident", a: { entityId: "a1", part: "start" }, b: { entityId: "a2", part: "start" } },
      { id: "len", kind: "distance", a: { entityId: "a2", part: "start" }, b: { entityId: "a2", part: "end" }, value: 10, parameterId: "Arm" },
      { id: "ang", kind: "angle", lineA: "a1", lineB: "a2", value: Math.PI / 4, parameterId: "Tilt" },
    ];
    const def = redeclareParameters(
      { id: "Hinge", name: "Hinge", basePoint: pt(0, 0), entities: [l1, l2], constraints },
      undefined,
      constraints,
    );
    expect(def.params?.Tilt).toBeCloseTo(45, 6);
    expect(def.paramSchema?.Tilt?.kind).toBe("angle");

    const flexed = componentContents(def, { params: { Tilt: 90 } });
    const arm = flexed[1] as LineEntity;
    expect(arm.b.x).toBeCloseTo(0, 4);
    expect(arm.b.y).toBeCloseTo(10, 4);
  });

  it("evaluates formula-driven parameters and named configurations on constrained components", () => {
    const def = constrainedBoxDef({
      paramSchema: {
        Width: { name: "Width", kind: "length" },
        Height: { name: "Height", kind: "length", formula: "Width / 2" },
        HoleR: { name: "HoleR", kind: "length" },
      },
      configurations: [
        { name: "Medium", params: { Width: 30, HoleR: 3 } },
      ],
    });

    const fromState = componentContents(def, { state: "Medium" });
    expect((fromState[0] as LineEntity).b.x).toBeCloseTo(30, 4);
    expect((fromState[1] as LineEntity).b.y).toBeCloseTo(15, 4);
    expect((fromState[4] as CircleEntity).radius).toBeCloseTo(3, 4);
  });

  it("falls back safely to stored entities when constraints become unsolvable and supports COMPPARAM Add/Remove + BEDIT capture", () => {
    const def = constrainedBoxDef();
    // Contradictory / degenerate negative distance falls back safely instead of erasing geometry.
    const invalid = componentContents(def, { params: { Width: -5 } });
    expect(invalid).toHaveLength(5);

    // Filter only self-contained constraints when selecting a subset of entities.
    const extraLine = makeLine("outside", pt(50, 0), pt(60, 0), "0");
    const extraConstraint: Constraint2D = {
      id: "ext",
      kind: "coincident",
      a: { entityId: "b", part: "end" },
      b: { entityId: "outside", part: "start" },
    };
    const internal = constraintsForEntities(def.entities, [...(def.constraints ?? []), extraConstraint, extraLine.type === "line" ? extraConstraint : extraConstraint]);
    expect(internal.every((c) => c.id !== "ext")).toBe(true);

    // Undeclare + re-declare parameter updates underlying constraint default.
    const removed = undeclareParameter(def, "HoleR");
    expect("HoleR" in (removed.params ?? {})).toBe(false);
    expect(constraintParameters(removed.constraints).HoleR).toBe(1);

    const added = declareParameter(removed, "HoleR", 3, { name: "HoleR", kind: "length" });
    expect(added.params?.HoleR).toBe(3);
    expect((added.entities[4] as CircleEntity).radius).toBeCloseTo(3, 4);

    // Lift & capture via blockEdit preserves updated constraints cleanly.
    const liftedC = liftConstraintsForEditing(added);
    expect(liftedC).toHaveLength(added.constraints!.length);
    const captured = captureEdit(added, added.entities, undefined, liftedC);
    expect(captured.params?.Width).toBe(10);
  });
});
