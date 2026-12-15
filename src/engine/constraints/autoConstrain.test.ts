import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { makeCircle, makeLine } from "../scene/entity";
import { solveConstraints } from "./solver";
import { inferAutoConstraints } from "./autoConstrain";

describe("AUTOCONSTRAIN constraint inference", () => {
  it("infers coincident corners and non-redundant horizontal/vertical constraints on a near-orthogonal rectangle", () => {
    const d = new Drawing("d", "Rect");
    // Slightly tilted 4-line rectangle (+/- 0.05 in ~ 0.3 deg)
    const l1 = makeLine("l1", { x: 0, y: 0 }, { x: 10, y: 0.05 }, "0");
    const l2 = makeLine("l2", { x: 10, y: 0.05 }, { x: 10.05, y: 6 }, "0");
    const l3 = makeLine("l3", { x: 10.05, y: 6 }, { x: 0, y: 5.98 }, "0");
    const l4 = makeLine("l4", { x: 0, y: 5.98 }, { x: 0, y: 0 }, "0");
    d.addMany([l1, l2, l3, l4]);

    const added = inferAutoConstraints([l1, l2, l3, l4], [], (id) => d.get(id));
    expect(added.filter((c) => c.kind === "coincident")).toHaveLength(4);
    expect(added.some((c) => c.kind === "horizontal")).toBe(true);
    expect(added.some((c) => c.kind === "vertical")).toBe(true);

    const solved = solveConstraints(added, (id) => d.get(id));
    expect(solved.ok).toBe(true);
    expect(solved.diagnostics.redundantIds).toEqual([]);
    expect(solved.diagnostics.conflictingIds).toEqual([]);

    // Re-running on already constrained entities yields 0 duplicates
    const second = inferAutoConstraints([l1, l2, l3, l4], added, (id) => d.get(id));
    expect(second).toEqual([]);
  });

  it("infers concentric circles and perpendicular angled lines", () => {
    const d = new Drawing("d", "Angled");
    const c1 = makeCircle("c1", { x: 5, y: 5 }, 3, "0");
    const c2 = makeCircle("c2", { x: 5.0002, y: 4.9999 }, 8, "0");
    const l1 = makeLine("l1", { x: 0, y: 0 }, { x: 10, y: 10 }, "0"); // 45 deg
    const l2 = makeLine("l2", { x: 15, y: 0 }, { x: 5, y: 10 }, "0"); // 135 deg -> perpendicular
    d.addMany([c1, c2, l1, l2]);

    const added = inferAutoConstraints([c1, c2, l1, l2], [], (id) => d.get(id));
    expect(added.some((c) => c.kind === "concentric")).toBe(true);
    expect(added.some((c) => c.kind === "perpendicular")).toBe(true);
  });
});
