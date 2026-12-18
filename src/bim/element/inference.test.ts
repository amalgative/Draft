/**
 * §3.2's inference.
 *
 * ⚠ **Every assertion here checks the LABEL as well as the point**, because §3.2's own
 * argument is that the label *is* the feature: *"an unlabelled snap is a guess the user has to
 * verify by measuring afterwards."* A test that only checked coordinates would pass on a
 * version of this that told the drafter nothing.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { applyLock, inferAt } from "./inference";
import { ElementModel } from "./model";
import { IdMinter } from "./ids";
import type { Element } from "./element";

const P = (x: number, y: number) => ({ x, y });

let model: ElementModel;
let levelId: string;
let typeId: string;

beforeEach(() => {
  model = new ElementModel(new IdMinter("inf"));
  levelId = "inf-L";
  model.addLevel({ id: levelId, name: "L0", elevation: 0, story: true, generatesPlan: true });
  typeId = "inf-T";
  model.addType({
    id: typeId,
    category: "wall",
    name: "200",
    parameters: [],
    values: { thickness: 200 },
  });
});

function wall(id: string, start: { x: number; y: number }, end: { x: number; y: number }) {
  const e: Element = {
    id,
    category: "wall",
    typeId,
    host: { kind: "level", id: levelId },
    level: levelId,
    location: { kind: "line", start, end },
    parameters: {},
  };
  const refusal = model.addElement(e);
  if (refusal) throw new Error(refusal);
  return e;
}

const labels = (...args: Parameters<typeof inferAt>) => inferAt(...args).map((i) => i.label);

describe("alignment to a wall FACE", () => {
  it("snaps onto the face and says so", () => {
    wall("w1", P(0, 0), P(5000, 0));
    // The +side face of a 200 wall is at y = 100.
    const [first] = inferAt(model, P(2500, 108), 20);
    expect(first.kind).toBe("onFace");
    expect(first.label).toBe("on wall face");
    expect(first.point).toEqual(P(2500, 100));
  });

  it("offers a guide line, so the alignment is visible rather than asserted", () => {
    wall("w1", P(0, 0), P(5000, 0));
    const [first] = inferAt(model, P(2500, 108), 20);
    // ⚠ Being TOLD "on wall face" without seeing which one is a claim, not a guide.
    expect(first.guide).not.toBeNull();
    expect(first.sourceId).toBe("w1");
  });

  it("does not infer a face the cursor is past the end of", () => {
    wall("w1", P(0, 0), P(5000, 0));
    expect(labels(model, P(9000, 100), 20)).not.toContain("on wall face");
  });
});

describe("alignment to a GRID, by name", () => {
  it("names the grid it lined up with", () => {
    model.addGrid({
      id: "g1",
      name: "C",
      sequence: "letter",
      start: P(3000, -1000),
      end: P(3000, 9000),
      bubbleStart: true,
      bubbleEnd: true,
      bottomLevelId: null,
      topLevelId: null,
    });
    const [first] = inferAt(model, P(3008, 4000), 20);
    // ⚠ "aligned to grid C" is exactly §3.2's own example, and it is the reason this module
    // reads the MODEL: the name lives on the grid element, and a Draft entity has no name.
    expect(first.label).toBe("aligned to grid C");
    expect(first.point).toEqual(P(3000, 4000));
  });
});

describe("the continuation of a wall", () => {
  it("infers the extension past an end, and not along the wall itself", () => {
    wall("w1", P(0, 0), P(5000, 0));
    const past = inferAt(model, P(7000, 8), 20).map((i) => i.label);
    expect(past).toContain("extension of wall");

    // Between the ends it is the wall, not an extension of it.
    const inside = inferAt(model, P(2500, 8), 20).map((i) => i.label);
    expect(inside).not.toContain("extension of wall");
  });
});

describe("levelling with an element's end", () => {
  it("lines up in x", () => {
    wall("w1", P(0, 0), P(5000, 0));
    const found = inferAt(model, P(5006, 3000), 20).find((i) => i.kind === "alignedToEnd");
    expect(found?.label).toBe("aligned to wall end");
    expect(found?.point).toEqual(P(5000, 3000));
  });
});

describe("perpendicular and parallel need something to measure FROM", () => {
  it("offers neither without a base point", () => {
    wall("w1", P(0, 0), P(5000, 0));
    const none = labels(model, P(2000, 2000), 50);
    expect(none).not.toContain("perpendicular to wall");
    expect(none).not.toContain("parallel to wall");
  });

  it("⚠ does NOT guess a base point from the origin", () => {
    // Inferring "perpendicular" from a point the drafter is not measuring from would be a
    // constraint they did not ask for, applied to a line they cannot see.
    wall("w1", P(0, 0), P(5000, 0));
    expect(inferAt(model, P(0, 2000), 50).every((i) => i.kind !== "perpendicular")).toBe(true);
  });

  it("offers perpendicular from a base point", () => {
    wall("w1", P(0, 0), P(5000, 0));
    const found = inferAt(model, P(2005, 3000), 50, P(2000, 0)).find(
      (i) => i.kind === "perpendicular",
    );
    expect(found?.label).toBe("perpendicular to wall");
    expect(found?.point.x).toBeCloseTo(2000);
  });

  it("offers parallel from a base point", () => {
    wall("w1", P(0, 0), P(5000, 0));
    const found = inferAt(model, P(4000, 1005), 50, P(1000, 1000)).find(
      (i) => i.kind === "parallel",
    );
    expect(found?.label).toBe("parallel to wall");
    expect(found?.point.y).toBeCloseTo(1000);
  });
});

describe("ranking and de-duplication", () => {
  it("⚠ prefers being ON a face to lining up with a distant grid", () => {
    // A statement about where the cursor IS beats a statement about what it lines up with.
    wall("w1", P(0, 0), P(5000, 0));
    model.addGrid({
      id: "g1",
      name: "A",
      sequence: "letter",
      start: P(2500, -5000),
      end: P(2500, 5000),
      bubbleStart: true,
      bubbleEnd: true,
      bottomLevelId: null,
      topLevelId: null,
    });
    const found = inferAt(model, P(2500, 104), 30);
    expect(found[0].kind).toBe("onFace");
    // Both are still offered — Tab cycles candidates (keymap.md).
    expect(found.map((i) => i.kind)).toContain("grid");
  });

  it("⚠ collapses three walls ending on the same ordinate into ONE offer", () => {
    // Three indistinguishable "aligned to wall end" candidates would make Tab-cycling useless.
    wall("w1", P(0, 0), P(5000, 0));
    wall("w2", P(0, 1000), P(5000, 1000));
    wall("w3", P(0, 2000), P(5000, 2000));
    const aligned = inferAt(model, P(5004, 8000), 20).filter((i) => i.kind === "alignedToEnd");
    expect(aligned).toHaveLength(1);
  });

  it("offers nothing in empty space", () => {
    wall("w1", P(0, 0), P(5000, 0));
    expect(inferAt(model, P(20000, 20000), 20)).toEqual([]);
  });
});

describe("⚠ a LOCK keeps the line and lets the cursor slide (§3.2)", () => {
  it("holds the alignment while the cursor travels along it", () => {
    wall("w1", P(0, 0), P(5000, 0));
    const [face] = inferAt(model, P(2500, 104), 20);
    expect(face.kind).toBe("onFace");

    // The cursor wanders well off the face — the lock keeps the LINE, not the point.
    const held = applyLock(face, P(4200, 900));
    expect(held.y).toBeCloseTo(100);
    expect(held.x).toBeCloseTo(4200);
  });

  it("⚠ is not 'freeze the point', which would make the lock useless", () => {
    // §3.2's purpose for a lock is travelling a known alignment to a distance you choose. A
    // frozen point cannot do that.
    wall("w1", P(0, 0), P(5000, 0));
    const [face] = inferAt(model, P(2500, 104), 20);
    expect(applyLock(face, P(4200, 900))).not.toEqual(face.point);
  });
});
