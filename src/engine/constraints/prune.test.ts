import { describe, expect, it } from "vitest";
import { Drawing } from "../scene/drawing";
import { makeLine } from "../scene/entity";
import { DeleteEntitiesCommand, ModifyEntitiesCommand } from "../commands/entityCommands";
import { pruneConstraintsForEntities, restorablePrunedConstraints } from "./prune";

describe("2D constraint pruning on erase and modify", () => {
  it("prunes only constraints touching removed entities and checks restorability", () => {
    const d = new Drawing("d", "Test");
    const l1 = makeLine("l1", { x: 0, y: 0 }, { x: 10, y: 0 }, "0");
    const l2 = makeLine("l2", { x: 0, y: 0 }, { x: 0, y: 10 }, "0");
    const l3 = makeLine("l3", { x: 20, y: 0 }, { x: 30, y: 0 }, "0");
    d.addMany([l1, l2, l3]);
    d.setConstraints([
      { id: "gc1", kind: "horizontal", a: { entityId: "l1", part: "start" }, b: { entityId: "l1", part: "end" } },
      { id: "gc2", kind: "perpendicular", lineA: "l1", lineB: "l2" },
      { id: "gc3", kind: "horizontal", a: { entityId: "l3", part: "start" }, b: { entityId: "l3", part: "end" } },
    ]);

    const kept = pruneConstraintsForEntities(d.constraints(), new Set(["l1"]));
    expect(kept.map((c) => c.id)).toEqual(["gc3"]);

    expect(restorablePrunedConstraints(d.constraints(), (id) => d.get(id)).map((c) => c.id)).toEqual([
      "gc1",
      "gc2",
      "gc3",
    ]);
  });

  it("DeleteEntitiesCommand prunes orphaned constraints on do and restores them on undo", () => {
    const d = new Drawing("d", "Test");
    const l1 = makeLine("l1", { x: 0, y: 0 }, { x: 10, y: 0 }, "0");
    const l2 = makeLine("l2", { x: 20, y: 0 }, { x: 30, y: 0 }, "0");
    d.addMany([l1, l2]);
    d.setConstraints([
      { id: "gc1", kind: "horizontal", a: { entityId: "l1", part: "start" }, b: { entityId: "l1", part: "end" } },
      { id: "gc2", kind: "horizontal", a: { entityId: "l2", part: "start" }, b: { entityId: "l2", part: "end" } },
    ]);

    const cmd = new DeleteEntitiesCommand(d, ["l1"]);
    cmd.do();
    expect(d.get("l1")).toBeUndefined();
    expect(d.constraints().map((c) => c.id)).toEqual(["gc2"]);

    cmd.undo();
    expect(d.get("l1")).toBeDefined();
    expect(d.constraints().map((c) => c.id)).toEqual(["gc1", "gc2"]);
  });

  it("ModifyEntitiesCommand prunes constraints whose entity id is dropped and restores them on undo", () => {
    const d = new Drawing("d", "Test");
    const l1 = makeLine("l1", { x: 0, y: 0 }, { x: 10, y: 0 }, "0");
    const l2 = makeLine("l2", { x: 20, y: 0 }, { x: 30, y: 0 }, "0");
    d.addMany([l1, l2]);
    d.setConstraints([
      { id: "gc1", kind: "horizontal", a: { entityId: "l1", part: "start" }, b: { entityId: "l1", part: "end" } },
      { id: "gc2", kind: "horizontal", a: { entityId: "l2", part: "start" }, b: { entityId: "l2", part: "end" } },
    ]);

    const rep = makeLine("rep", { x: 0, y: 0 }, { x: 5, y: 0 }, "0");
    const cmd = new ModifyEntitiesCommand(d, [l1], [rep], "Split");
    cmd.do();
    expect(d.constraints().map((c) => c.id)).toEqual(["gc2"]);

    cmd.undo();
    expect(d.constraints().map((c) => c.id)).toEqual(["gc1", "gc2"]);
  });
});
