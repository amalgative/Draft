import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import { deserialize, serialize } from "../../io/amdr";
import { makeCircle, makeLine, type Entity } from "./entity";
import { defaultLayers } from "./layer";
import {
  generatedGroupName,
  groupNames,
  isGrouped,
  membersOf,
  regroupCopies,
  ungrouped,
  withGroupMembers,
} from "./group";

/**
 * §7.7's groups, at the level where the decisions live.
 *
 * ⚠ **The fixtures are deliberately ASYMMETRIC in what is under test.** A group
 * of two objects cannot tell "the whole group came" from "one more object came",
 * and a drawing whose only group is the whole drawing cannot tell expansion from
 * `ALL`. Every fixture here has THREE objects in the group and at least one
 * outside it, so the count 3 is a statement.
 */
const P = (x: number, y: number) => ({ x, y });

function drawing(): Drawing {
  const d = new Drawing("test", "Test");
  d.setLayers(defaultLayers());
  return d;
}

/** Four lines: three in "Stair", one loose. */
function stair(d: Drawing): Entity[] {
  const made: Entity[] = [
    { ...makeLine("a", P(0, 0), P(1, 0), "0"), group: "Stair" },
    { ...makeLine("b", P(0, 1), P(1, 1), "0"), group: "Stair" },
    { ...makeLine("c", P(0, 2), P(1, 2), "0"), group: "Stair" },
    makeLine("loose", P(9, 9), P(10, 10), "0"),
  ];
  d.addMany(made);
  return made;
}

describe("what a group IS", () => {
  it("is the set of objects naming it, and the name is case-insensitive", () => {
    const d = drawing();
    stair(d);
    d.add({ ...makeCircle("d", P(5, 5), 1, "0"), group: "STAIR" });

    expect(membersOf(d.all(), "stair").map((e) => e.id)).toEqual(["a", "b", "c", "d"]);
    // One group, under the spelling that reached the drawing first.
    expect(groupNames(d.all())).toEqual(["Stair"]);
  });

  it("counts an empty or blank name as no group at all", () => {
    expect(isGrouped(makeLine("x", P(0, 0), P(1, 1), "0"))).toBe(false);
    expect(isGrouped({ ...makeLine("x", P(0, 0), P(1, 1), "0"), group: "  " })).toBe(false);
    expect(isGrouped({ ...makeLine("x", P(0, 0), P(1, 1), "0"), group: "Stair" })).toBe(true);
  });

  it("REMOVES the field rather than setting it to undefined", () => {
    const e = { ...makeLine("x", P(0, 0), P(1, 1), "0"), group: "Stair" };
    // `toEqual` treats a property set to undefined as absent, so the keys are
    // what has to be asserted — a drawing carrying `group: undefined` on every
    // object would serialise it and would not be sparse at all.
    expect(Object.keys(ungrouped(e))).not.toContain("group");
  });

  it("generates the FIRST free name, not one past the highest", () => {
    const d = drawing();
    d.add({ ...makeLine("a", P(0, 0), P(1, 0), "0"), group: "Group1" });
    d.add({ ...makeLine("b", P(0, 1), P(1, 1), "0"), group: "Group3" });
    expect(generatedGroupName(d.all())).toBe("Group2");
  });
});

describe("expansion", () => {
  it("brings the whole group from ONE member, and nothing else", () => {
    const d = drawing();
    stair(d);
    expect(d.withGroups(["b"])).toEqual(["b", "a", "c"]);
    // The loose line is in the drawing and stays out of it.
    expect(d.withGroups(["loose"])).toEqual(["loose"]);
  });

  it("puts each group's members after the member that pulled them in", () => {
    const d = drawing();
    stair(d);
    d.addMany([
      { ...makeLine("p", P(3, 0), P(4, 0), "0"), group: "Rail" },
      { ...makeLine("q", P(3, 1), P(4, 1), "0"), group: "Rail" },
    ]);
    expect(d.withGroups(["p", "loose", "a"])).toEqual(["p", "q", "loose", "a", "b", "c"]);
  });

  it("is idempotent, which is what lets the session and the drawing both apply it", () => {
    const d = drawing();
    stair(d);
    expect(d.withGroups(d.withGroups(["a"]))).toEqual(d.withGroups(["a"]));
  });

  it("does nothing at all while PICKSTYLE is off", () => {
    const d = drawing();
    stair(d);
    d.setGroupSelection(false);
    expect(d.withGroups(["b"])).toEqual(["b"]);
    d.setGroupSelection(true);
    expect(d.withGroups(["b"])).toHaveLength(3);
  });

  it("reaches the SELECTION through every mutator", () => {
    const d = drawing();
    stair(d);

    d.setSelection(["a"]);
    expect([...d.selected]).toEqual(["a", "b", "c"]);

    d.clearSelection();
    d.addToSelection(["c"]);
    expect([...d.selected]).toEqual(["c", "a", "b"]);

    // Removal expands too: shift-clicking one member must not leave the other
    // two selected and about to be moved.
    d.removeFromSelection(["a"]);
    expect([...d.selected]).toEqual([]);
  });

  it("leaves a member on a LOCKED layer out, and takes the rest", () => {
    const d = drawing();
    stair(d);
    const locked = { ...defaultLayers()[0], id: "L", name: "L", locked: true };
    d.setLayers([...defaultLayers(), locked]);
    d.replace({ ...d.get("c")!, layerId: "L" });

    // §7.7: the absolute rules of §3.3 still apply per member, so a group
    // spanning a locked layer arrives PARTIAL.
    //
    // ⚠ Asserted on the EXPANSION, not only on `selected`. `selected` filters
    // unselectable ids on read whatever expansion did, so it passes either way
    // — a mutation run caught exactly that, and the difference is not cosmetic:
    // a command is handed the SESSION's list, so a locked member added here
    // would reach MOVE having never been highlighted.
    expect(d.withGroups(["a"])).toEqual(["a", "b"]);
    d.setSelection(["a"]);
    expect([...d.selected]).toEqual(["a", "b"]);
  });

  it("skips the walk when nothing picked is grouped", () => {
    // The fast path is a performance decision (selection runs on every click),
    // so what is asserted is that it produces the same answer — not that it is
    // fast, which a test cannot say honestly.
    const d = drawing();
    stair(d);
    let walked = 0;
    const all = () => {
      walked++;
      return d.all();
    };
    expect(withGroupMembers(["loose"], (id) => d.get(id), all)).toEqual(["loose"]);
    expect(walked).toBe(0);
    expect(withGroupMembers(["a"], (id) => d.get(id), all)).toHaveLength(3);
    expect(walked).toBe(1);
  });
});

describe("the file", () => {
  it("carries membership through a save and a load", () => {
    const d = drawing();
    stair(d);
    const { drawing: back } = deserialize(JSON.parse(JSON.stringify(serialize(d))), "again");

    expect(back.groupMembers("Stair").map((e) => e.id)).toEqual(["a", "b", "c"]);
    expect(back.get("loose")!.group).toBeUndefined();
    // §7.7 asked for nothing in the FORMAT, and this is what that claim means:
    // membership rides in the entity blob every other sparse field rides in, so
    // there is no group row, no schema version, and nothing to keep in step.
    expect(Object.keys(serialize(d))).not.toContain("groups");
  });

  it("is a mode, so it is NOT saved — a drawing reopens with groups on", () => {
    const d = drawing();
    stair(d);
    d.setGroupSelection(false);
    const { drawing: back } = deserialize(JSON.parse(JSON.stringify(serialize(d))), "again");
    expect(back.groupSelection).toBe(true);
  });
});

describe("what a COPY belongs to (§7.7)", () => {
  const clonesOf = (originals: Entity[], suffix: string): Entity[] =>
    originals.map((e) => ({ ...e, id: `${e.id}${suffix}` }));

  it("makes a copy of a WHOLE group a group of its own", () => {
    const d = drawing();
    const made = stair(d);
    const originals = made.filter(isGrouped);
    const copies = regroupCopies(originals, clonesOf(originals, "'"), d.all());

    const names = new Set(copies.map((e) => e.group));
    expect(names.size).toBe(1);
    const name = [...names][0]!;
    // A group of its OWN — picking a copy must not select the original stair.
    expect(name).not.toBe("Stair");
    expect(copies).toHaveLength(3);
  });

  it("leaves a PARTIAL copy loose", () => {
    const d = drawing();
    const made = stair(d);
    const two = made.filter(isGrouped).slice(0, 2);
    const copies = regroupCopies(two, clonesOf(two, "'"), d.all());
    expect(copies.every((e) => !isGrouped(e))).toBe(true);
    expect(Object.keys(copies[0])).not.toContain("group");
  });

  it("gives two groups copied at once two DIFFERENT names", () => {
    const d = drawing();
    const made = stair(d);
    const rail: Entity[] = [
      { ...makeLine("p", P(3, 0), P(4, 0), "0"), group: "Rail" },
      { ...makeLine("q", P(3, 1), P(4, 1), "0"), group: "Rail" },
    ];
    d.addMany(rail);

    const originals = [...made.filter(isGrouped), ...rail];
    const copies = regroupCopies(originals, clonesOf(originals, "'"), d.all());
    const names = [...new Set(copies.map((e) => e.group))];
    expect(names).toHaveLength(2);
    expect(new Set(names)).not.toContain("Stair");
    // Generated against the drawing AND against each other: minting each from
    // the drawing alone hands both copies `Group1`, which silently welds two
    // assemblies into one.
    expect(names[0]).not.toBe(names[1]);
  });

  it("touches nothing when no original was in a group", () => {
    const d = drawing();
    stair(d);
    const loose = [d.get("loose")!];
    expect(regroupCopies(loose, clonesOf(loose, "'"), d.all())[0]).toEqual({
      ...loose[0],
      id: "loose'",
    });
  });
});
