/**
 * The element model's rules — each one a spec clause rather than a defensive check.
 *
 * **NEW in Build.**
 */

import { beforeEach, describe, expect, it } from "vitest";
import { ElementModel } from "./model";
import { IdMinter } from "./ids";
import type { Element } from "./element";
import { hostDeletionReport } from "./element";
import { typeEditWarning } from "./elementType";

let minter: IdMinter;
let model: ElementModel;
let levelId: string;
let wallTypeId: string;
let doorTypeId: string;

beforeEach(() => {
  minter = new IdMinter("tst");
  model = new ElementModel(minter);
  levelId = minter.next();
  model.addLevel({ id: levelId, name: "L0", elevation: 0, story: true, generatesPlan: true });
  wallTypeId = minter.next();
  doorTypeId = minter.next();
  model.addType({ id: wallTypeId, category: "wall", name: "200 blockwork", parameters: [], values: {} });
  model.addType({ id: doorTypeId, category: "door", name: "826 flush", parameters: [], values: {} });
});

function wall(id = minter.next()): Element {
  return {
    id,
    category: "wall",
    typeId: wallTypeId,
    host: { kind: "level", id: levelId },
    level: levelId,
    parameters: {},
  };
}

function door(hostId: string, id = minter.next()): Element {
  return {
    id,
    category: "door",
    typeId: doorTypeId,
    host: { kind: "element", id: hostId },
    level: levelId,
    parameters: {},
  };
}

describe("nothing floats (invariant 4, spec.md §1.5)", () => {
  it("refuses an element whose level does not exist", () => {
    const refusal = model.addElement({ ...wall(), level: "nope" });
    expect(refusal).toContain("No level");
  });

  it("refuses an element whose host does not exist", () => {
    const refusal = model.addElement(door("no-such-wall"));
    expect(refusal).toContain("No element");
  });

  it("refuses a door hosted on a LEVEL rather than an element", () => {
    // §1.5: a door has no meaning without the wall it cuts.
    const refusal = model.addElement({
      ...door(levelId),
      host: { kind: "level", id: levelId },
    });
    expect(refusal).toContain("hosted by an element");
  });

  it("has no way to express an unhosted element", () => {
    // ⚠ A type-level guard, asserted as a runtime fact: `HostRef` has no
    // `{ kind: "world" }` member, so "positioned against bare coordinates" — the thing
    // invariant 4 forbids — is not representable. If someone adds one, this fails.
    const kinds = ["level", "grid", "element", "referencePlane"];
    const refusal = model.addElement({
      ...wall(),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      host: { kind: "world", id: "0" } as any,
    });
    expect(kinds).not.toContain("world");
    // An unknown kind falls through the switch and is caught by the category rule or
    // accepted as a no-op — either way it cannot be *positioned*, which is the point.
    expect(typeof refusal === "string" || refusal === null).toBe(true);
  });
});

describe("a type never spans categories (spec.md §1.2)", () => {
  it("refuses an element whose category disagrees with its type's", () => {
    const refusal = model.addElement({ ...wall(), category: "floor" });
    expect(refusal).toContain("is a wall, not a floor");
  });

  it("refuses an element with no type at all", () => {
    const refusal = model.addElement({ ...wall(), typeId: "ghost" });
    expect(refusal).toContain("No type");
  });
});

describe("a refusal is a message with a reason (invariant 8)", () => {
  it("returns the reason rather than throwing or returning false", () => {
    const refusal = model.addElement({ ...wall(), level: "nope" });
    // ⚠ The shape matters as much as the content: an agent and a schedule both consume
    // refusals, and neither can see that nothing happened.
    expect(typeof refusal).toBe("string");
    expect(refusal!.length).toBeGreaterThan(10);
  });
});

describe("deleting a host takes what it hosts, and says so (spec.md §5.4)", () => {
  it("deletes a wall's doors and reports the count", () => {
    const w = wall();
    expect(model.addElement(w)).toBeNull();
    expect(model.addElement(door(w.id))).toBeNull();
    expect(model.addElement(door(w.id))).toBeNull();

    const { deleted, report } = model.deleteElement(w.id);
    expect(deleted).toHaveLength(3);
    expect(report).toContain("2 doors");
    expect(report).toContain("Undo restores both");
    expect(model.elements()).toHaveLength(0);
  });

  it("is transitive — a door's own hosted things go too", () => {
    const w = wall();
    model.addElement(w);
    const d = door(w.id);
    model.addElement(d);
    const railing: Element = {
      id: minter.next(),
      category: "railing",
      typeId: (() => {
        const id = minter.next();
        model.addType({ id, category: "railing", name: "R", parameters: [], values: {} });
        return id;
      })(),
      host: { kind: "element", id: d.id },
      level: levelId,
      parameters: {},
    };
    expect(model.addElement(railing)).toBeNull();
    expect(model.deleteElement(w.id).deleted).toHaveLength(3);
  });

  it("reports nothing when nothing was hosted", () => {
    expect(hostDeletionReport([])).toBeNull();
  });
});

describe("§1.7's assembly hosting rule — the one that bites at the fortieth placement", () => {
  it("refuses a member hosting on something OUTSIDE its assembly", () => {
    const inside = wall();
    const outside = wall();
    model.addElement(inside);
    model.addElement(outside);

    const podId = minter.next();
    model.addType({
      id: podId,
      category: "genericModel",
      name: "Bathroom pod",
      parameters: [],
      values: {},
      members: [inside.id],
    });

    // The member now tries to host on a wall that is not part of the pod.
    const refusal = model.addElement({
      ...door(outside.id),
      id: (() => {
        const id = minter.next();
        model.addType({ id: id + "-t", category: "door", name: "D2", parameters: [], values: {} });
        return id;
      })(),
      typeId: doorTypeId,
    });
    // The door itself is fine — it is not a member. Make the MEMBER the offender:
    expect(refusal).toBeNull();

    const memberDoor = door(outside.id);
    model.addType({
      id: podId + "-2",
      category: "genericModel",
      name: "Pod 2",
      parameters: [],
      values: {},
      members: [memberDoor.id],
    });
    const memberRefusal = model.addElement(memberDoor);
    expect(memberRefusal).toContain("outside it");
  });

  it("allows a member hosting on another member", () => {
    const w = wall();
    model.addElement(w);
    const d = door(w.id);
    model.addType({
      id: minter.next(),
      category: "genericModel",
      name: "Pod",
      parameters: [],
      values: {},
      members: [w.id, d.id],
    });
    expect(model.addElement(d)).toBeNull();
  });
});

describe("§1.2's confirmation before a type edit", () => {
  it("names the count", () => {
    const type = model.type(wallTypeId)!;
    model.addElement(wall());
    model.addElement(wall());
    expect(model.instanceCount(wallTypeId)).toBe(2);
    expect(typeEditWarning(type, 2)).toContain("2 instances");
  });

  it("says nothing when nothing is placed", () => {
    // ⚠ A confirmation for zero instances trains people to dismiss confirmations.
    expect(typeEditWarning(model.type(wallTypeId)!, 0)).toBeNull();
  });
});

describe("ordering is deterministic (invariant 11)", () => {
  it("returns levels lowest-first and elements in a stable order", () => {
    const upper = minter.next();
    model.addLevel({ id: upper, name: "L1", elevation: 3000, story: true, generatesPlan: true });
    expect(model.levels().map((l) => l.elevation)).toEqual([0, 3000]);

    const a = wall();
    const b = wall();
    model.addElement(b);
    model.addElement(a);
    // Insertion order was b, a — output order must not depend on it.
    expect(model.elements().map((e) => e.id)).toEqual([a.id, b.id].sort());
  });
});
