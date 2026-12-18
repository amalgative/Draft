/**
 * §1.2's protection around a type edit.
 *
 * ⚠ **The thing under test is that the choice is THREE-WAY.** §1.2 offers *"change this type,
 * or make a new one from it?"* — and a drafter who pushed one wall's face almost never means
 * "and also the other forty-six". A yes/no would force them to damage the building or abandon
 * the gesture.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { ElementModel } from "./model";
import { IdMinter } from "./ids";
import { applyTypeEdit, offerFor } from "./typeEdit";
import { LAYERS_PARAMETER, readLayers, writeLayers } from "./wallType";
import type { Element } from "./element";

const P = (x: number, y: number) => ({ x, y });

let model: ElementModel;
let levelId: string;
let typeId: string;

beforeEach(() => {
  model = new ElementModel(new IdMinter("typ"));
  levelId = "typ-L";
  model.addLevel({ id: levelId, name: "L0", elevation: 0, story: true, generatesPlan: true });
  typeId = "typ-T";
  model.addType({
    id: typeId,
    category: "wall",
    name: "200 blockwork",
    parameters: [],
    values: { [LAYERS_PARAMETER]: writeLayers([{ material: "Block", thickness: 200, function: "structure" }]) },
  });
});

function wall(id: string, y = 0) {
  const e: Element = {
    id,
    category: "wall",
    typeId,
    host: { kind: "level", id: levelId },
    level: levelId,
    location: { kind: "line", start: P(0, y), end: P(5000, y) },
    parameters: {},
  };
  const refusal = model.addElement(e);
  if (refusal) throw new Error(refusal);
  return e;
}

const thicknessOf = (id: string) =>
  readLayers(model.type(id)!.values[LAYERS_PARAMETER] ?? null).layers[0].thickness;

const setThickness = (t: number) => (type: { values: Record<string, unknown> }) => {
  const { layers } = readLayers((type.values[LAYERS_PARAMETER] as string) ?? null);
  type.values[LAYERS_PARAMETER] = writeLayers([{ ...layers[0], thickness: t }]);
};

describe("when §1.2's question is asked at all", () => {
  it("⚠ says nothing for a type with ONE instance", () => {
    // Not an optimisation: §1.2 protects against changing things you cannot see, and a type
    // placed once has none. A confirmation here is the dialog that teaches people to dismiss
    // dialogs.
    wall("w1");
    expect(offerFor(model, typeId)).toBeNull();
  });

  it("says nothing for a type with NO instances", () => {
    expect(offerFor(model, typeId)).toBeNull();
  });

  it("asks, with the count, from two instances up", () => {
    wall("w1");
    wall("w2", 1000);
    wall("w3", 2000);
    const offer = offerFor(model, typeId)!;
    expect(offer.instances).toBe(3);
    expect(offer.question).toContain("3 instances");
    expect(offer.question).toContain("200 blockwork");
  });

  it("⚠ offers THREE answers, not two", () => {
    wall("w1");
    wall("w2", 1000);
    expect(offerFor(model, typeId)!.keywords).toEqual(["Type", "Duplicate", "Cancel"]);
  });
});

describe("answering `type` changes every instance", () => {
  it("changes the shared type in place", () => {
    wall("w1");
    wall("w2", 1000);
    const result = applyTypeEdit(model, typeId, setThickness(300), "type", "w1");
    expect("refused" in result).toBe(false);
    if ("refused" in result) return;

    expect(result.duplicated).toBe(false);
    expect(result.typeId).toBe(typeId);
    expect(thicknessOf(typeId)).toBe(300);
    // Both walls still on it, both now 300.
    expect(model.element("w1")!.typeId).toBe(typeId);
    expect(model.element("w2")!.typeId).toBe(typeId);
    expect(result.message).toContain("2 instances updated");
  });
});

describe("answering `duplicate` moves ONLY the edited element", () => {
  it("makes a new type and leaves the others alone", () => {
    wall("w1");
    wall("w2", 1000);
    const result = applyTypeEdit(model, typeId, setThickness(300), "duplicate", "w1");
    if ("refused" in result) throw new Error(result.refused);

    expect(result.duplicated).toBe(true);
    expect(result.typeId).not.toBe(typeId);

    // ⚠ The point of "make a new one from it": w2 is untouched. A duplicate that moved every
    // instance would be a rename, which is a different operation with a different name.
    expect(model.element("w1")!.typeId).toBe(result.typeId);
    expect(model.element("w2")!.typeId).toBe(typeId);
    expect(thicknessOf(result.typeId)).toBe(300);
    expect(thicknessOf(typeId)).toBe(200);
  });

  it("names the copy by number, not 'copy of'", () => {
    // A type name is read in a schedule (§14.2) and in a tag (§13.3), where "copy of copy of
    // 200 blockwork" is what a real project ends up with.
    wall("w1");
    wall("w2", 1000);
    const first = applyTypeEdit(model, typeId, setThickness(300), "duplicate", "w1");
    if ("refused" in first) throw new Error(first.refused);
    expect(model.type(first.typeId)!.name).toBe("200 blockwork 2");

    wall("w3", 2000);
    const second = applyTypeEdit(model, typeId, setThickness(400), "duplicate", "w3");
    if ("refused" in second) throw new Error(second.refused);
    // Not "200 blockwork 2 2".
    expect(model.type(second.typeId)!.name).toBe("200 blockwork 3");
  });

  it("refuses when it does not know which element to move", () => {
    wall("w1");
    wall("w2", 1000);
    const result = applyTypeEdit(model, typeId, setThickness(300), "duplicate");
    expect("refused" in result).toBe(true);
    if ("refused" in result) expect(result.refused).toContain("which element");
  });
});

describe("answering `cancel` changes nothing", () => {
  it("leaves the type exactly as it was", () => {
    wall("w1");
    wall("w2", 1000);
    const before = JSON.stringify(model.type(typeId)!.values);
    const result = applyTypeEdit(model, typeId, setThickness(300), "cancel", "w1");
    expect("refused" in result).toBe(true);
    expect(JSON.stringify(model.type(typeId)!.values)).toBe(before);
    expect(model.types()).toHaveLength(1);
  });
});
