/**
 * §3.3's direct gestures, and §0.2's promise that each one is a parameter edit.
 *
 * ⚠ **The claim under test is not "the drag works". It is that the drag changed a PARAMETER**
 * — and that when it cannot, the gesture is refused with a reason rather than moving geometry.
 * `plan.md` §4.4: *"a tool that lets you push any face produces a model that is a mesh wearing
 * a wall's name, and every schedule, section and quantity taken off it afterwards is fiction."*
 */

import { beforeEach, describe, expect, it } from "vitest";
import { dist } from "../../engine/geometry/vec";
import { ElementModel } from "./model";
import { IdMinter } from "./ids";
import { dragWallEnd, grabAt, pushWallFace } from "./gesture";
import { regenerate } from "./solve";
import { LAYERS_PARAMETER, writeLayers } from "./wallType";
import type { Element } from "./element";

const P = (x: number, y: number) => ({ x, y });

let model: ElementModel;
let levelId: string;
let typeId: string;

beforeEach(() => {
  model = new ElementModel(new IdMinter("ges"));
  levelId = "ges-L";
  model.addLevel({ id: levelId, name: "L0", elevation: 0, story: true, generatesPlan: true });
  typeId = "ges-T";
  model.addType({
    id: typeId,
    category: "wall",
    name: "Generic 200",
    parameters: [],
    values: { thickness: 200 },
  });
});

function wall(id: string, start = P(0, 0), end = P(5000, 0)): Element {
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

describe("what the cursor has hold of", () => {
  it("finds an endpoint", () => {
    wall("w1");
    expect(grabAt(model, P(5010, 5), 50)).toEqual({ kind: "end", elementId: "w1", at: "end" });
  });

  it("finds a face", () => {
    wall("w1");
    // The +side face of a 200-thick centred wall is at y = +100.
    expect(grabAt(model, P(2500, 100), 20)).toEqual({ kind: "face", elementId: "w1", side: 1 });
  });

  it("⚠ prefers the END when both are in range, and the order is the behaviour", () => {
    // At every corner an end and a face are within a wall thickness of each other. Dragging a
    // wall's end is far commoner than re-thicknessing a building, so getting this backwards
    // would mean every attempt to lengthen a wall proposed changing every wall of its type.
    wall("w1");
    expect(grabAt(model, P(4995, 95), 200)).toMatchObject({ kind: "end" });
  });

  it("finds nothing in empty space", () => {
    wall("w1");
    expect(grabAt(model, P(2500, 900), 20)).toBeNull();
  });
});

describe("dragging a wall END is an INSTANCE edit (spec.md §3.3)", () => {
  it("moves the location line, not the geometry", () => {
    const w = wall("w1");
    const result = dragWallEnd(model, { kind: "end", elementId: "w1", at: "end" }, P(7000, 0));
    expect("feedback" in result).toBe(true);

    // ⚠ The parameter changed; the geometry is a consequence. `location` is the input.
    const loc = model.element("w1")!.location!;
    if (loc.kind !== "line") throw new Error("not a line");
    expect(loc.end).toEqual(P(7000, 0));
    expect(dist(loc.start, loc.end)).toBe(7000);
    expect(w.id).toBe("w1");
  });

  it("says which parameter it changed, with both values (§3.3)", () => {
    wall("w1");
    const result = dragWallEnd(model, { kind: "end", elementId: "w1", at: "end" }, P(7000, 0));
    if (!("feedback" in result)) throw new Error("refused");
    expect(result.feedback.label).toBe("wall length 5000 → 7000");
    // An instance edit changes nobody else — no warning.
    expect(result.feedback.typeWarning).toBeNull();
  });

  it("re-solves the join with whatever it NOW meets (§3.3)", () => {
    // The clause that makes this a model edit rather than a line edit.
    wall("w1", P(0, 0), P(5000, 0));
    wall("w2", P(9000, 0), P(9000, 4000));
    expect(regenerate(model).issues).toEqual([]);

    // Drag w1's end onto w2's start: a corner appears where there was none.
    dragWallEnd(model, { kind: "end", elementId: "w1", at: "end" }, P(9000, 0));
    const after = regenerate(model);

    // Mitred — the outer corner of the new L is now in the geometry.
    const pts = after.entities.flatMap((e) => (e.type === "line" ? [e.a, e.b] : []));
    expect(pts.some((p) => dist(p, P(9100, -100)) < 1e-6)).toBe(true);
  });

  it("refuses a drag that would make a zero-length wall, with the reason", () => {
    wall("w1");
    const result = dragWallEnd(model, { kind: "end", elementId: "w1", at: "end" }, P(0, 0));
    expect("refused" in result).toBe(true);
    if ("refused" in result) expect(result.refused).toContain("cannot end where it starts");
  });
});

describe("pushing a wall FACE is a TYPE edit, and §1.2 must be told first", () => {
  it("changes the thickness, doubling the drag for a centred wall (§4.1)", () => {
    wall("w1");
    const result = pushWallFace(model, { kind: "face", elementId: "w1", side: 1 }, P(2500, 120));
    if (!("feedback" in result)) throw new Error("refused");
    // Centre-aligned: the face sits at half the thickness, so 120 across means 240 thick.
    expect(result.thickness).toBe(240);
    expect(result.feedback.label).toBe("wall thickness 200 → 240");
  });

  it("⚠ carries §1.2's count, because it changes every instance of the type", () => {
    wall("w1");
    wall("w2", P(0, 1000), P(5000, 1000));
    wall("w3", P(0, 2000), P(5000, 2000));
    const result = pushWallFace(model, { kind: "face", elementId: "w1", side: 1 }, P(2500, 120), {
      preview: true,
    });
    if (!("feedback" in result)) throw new Error("refused");
    // ⚠ The whole point of routing this through `typeEditWarning`: a caller that applies
    // without showing this has skipped the one protection §1.2 exists for.
    expect(result.feedback.typeWarning).toContain("3 instances");
    expect(result.feedback.typeWarning).toContain("continue?");
  });

  it("PREVIEWS without writing, so a live drag can show the number before committing", () => {
    wall("w1");
    pushWallFace(model, { kind: "face", elementId: "w1", side: 1 }, P(2500, 120), { preview: true });
    // Untouched.
    expect(model.type(typeId)!.values["thickness"]).toBe(200);
  });

  it("actually changes the type when not previewing", () => {
    wall("w1");
    pushWallFace(model, { kind: "face", elementId: "w1", side: 1 }, P(2500, 150));
    const emitted = regenerate(model).entities.filter((e) => e.type === "line");
    const ys = emitted.map((e) => (e.type === "line" ? e.a.y : NaN)).sort((a, b) => a - b);
    expect(ys).toEqual([-150, 150]);
  });
});

describe("⚠ the REFUSAL is the feature (spec.md §3.5, plan.md §4.4)", () => {
  it("refuses to push a face produced by a LAYER STRUCTURE, and names the way out", () => {
    // The case `plan.md` §4.4 names exactly: no single number describes the drag, so pushing
    // would give "a shape the wall type cannot describe".
    model.type(typeId)!.values[LAYERS_PARAMETER] = writeLayers([
      { material: "Brick", thickness: 100, function: "finish" },
      { material: "Block", thickness: 100, function: "structure" },
    ]);
    wall("w1");

    const result = pushWallFace(model, { kind: "face", elementId: "w1", side: 1 }, P(2500, 150));
    expect("refused" in result).toBe(true);
    if ("refused" in result) {
      expect(result.refused).toContain("2 layers");
      expect(result.refused).toContain("Edit the type's layers");
      // ⚠ §3.5 requires the way out to be NAMED, not implied.
      expect(result.refused).toContain("DETACH");
    }
  });

  it("changes nothing when it refuses", () => {
    model.type(typeId)!.values[LAYERS_PARAMETER] = writeLayers([
      { material: "Brick", thickness: 100, function: "finish" },
      { material: "Block", thickness: 100, function: "structure" },
    ]);
    wall("w1");
    const before = JSON.stringify(model.type(typeId)!.values);
    pushWallFace(model, { kind: "face", elementId: "w1", side: 1 }, P(2500, 150));
    expect(JSON.stringify(model.type(typeId)!.values)).toBe(before);
  });
});
